import {
  EVERYAYAH_FOLDERS,
  JALIL_CONFIG,
  LETTER_NAME_SOUNDS,
  MP3QURAN_TIMING,
  QURAN_API,
  QURAN_COM_SEG_RECITERS,
} from '../data/quranData';
import type { AudioTiming, QuranWord } from '../types/quran';
import { arabicToKurdishTokens } from './kurdishPhonetics';
import { fetchCachedJson, pad3 } from './storage';

let playToken = 0;

export function getAudioToken(): number {
  return playToken;
}

export function nextAudioToken(): number {
  return ++playToken;
}

export interface SegItem {
  i: number;
  s: number;
  e: number;
}

export interface ActiveAudioHandle {
  _wa: boolean;
  src?: string;
  readonly currentTime: number;
  readonly duration: number;
  readonly ended: boolean;
  pause: () => void;
}

interface AudioState {
  ctx: AudioContext | null;
  bufs: Map<string, AudioBuffer>;
}

const audioState: AudioState = {
  ctx: null,
  bufs: new Map(),
};

let activeSource: AudioBufferSourceNode | null = null;
let activeGain: GainNode | null = null;
let activeHandle: ActiveAudioHandle | null = null;

const elA = typeof Audio !== 'undefined' ? new Audio() : null;
const elB = typeof Audio !== 'undefined' ? new Audio() : null;

export function ensureAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioState.ctx) {
    try {
      audioState.ctx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      return null;
    }
  }
  return audioState.ctx;
}

export function unlockAudio(): void {
  const ctx = ensureAudioCtx();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

export function getActiveAudioHandle(): ActiveAudioHandle | null {
  return activeHandle;
}

function stopRawAudio(): void {
  if (activeSource) {
    const src = activeSource;
    activeSource = null;
    try {
      src.onended = null;
      src.stop();
      src.disconnect();
    } catch {
      // ignore
    }
  }
  if (activeGain) {
    try {
      activeGain.disconnect();
    } catch {
      // ignore
    }
    activeGain = null;
  }
  for (const el of [elA, elB]) {
    if (!el) continue;
    el.onloadedmetadata = el.onended = el.onerror = el.ontimeupdate = null;
    try {
      el.pause();
      el.volume = 1;
      el.removeAttribute('src');
    } catch {
      // ignore
    }
  }
  activeHandle = null;
}

export function stopAllAudio(): number {
  const tok = nextAudioToken();
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    }
  } catch {
    // ignore
  }
  stopRawAudio();
  return tok;
}

async function decodeUrlBuffer(key: string, url: string): Promise<AudioBuffer> {
  const cached = audioState.bufs.get(key);
  if (cached) return cached;
  const ctx = ensureAudioCtx();
  if (!ctx) throw new Error('noctx');
  if (ctx.state === 'suspended') {
    await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 150))]);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error('fetch');
  const ab = await res.arrayBuffer();
  const decoded = await ctx.decodeAudioData(ab.slice(0));
  if (audioState.bufs.size > 200) {
    const firstKey = audioState.bufs.keys().next().value;
    if (firstKey !== undefined) audioState.bufs.delete(firstKey);
  }
  audioState.bufs.set(key, decoded);
  return decoded;
}

function playDecodedSegment(
  buf: AudioBuffer,
  sMs: number,
  eMs: number | undefined,
  rate: number,
  srcUrl?: string,
  onStarted?: (handle: ActiveAudioHandle) => void
): Promise<boolean> {
  const ctx = ensureAudioCtx();
  if (!ctx) return Promise.resolve(false);
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  stopRawAudio();

  const startSec = Math.max(0, (sMs || 0) / 1000);
  const endSec = eMs ? Math.min(buf.duration, eMs / 1000) : buf.duration;
  const dur = Math.max(0.03, endSec - startSec);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;

  const gain = ctx.createGain();
  const now = ctx.currentTime;
  const realDur = dur / rate;
  const fadeIn = Math.min(0.015, realDur * 0.2);
  const fadeOut = Math.min(0.03, realDur * 0.25);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(1, now + fadeIn);
  if (realDur > fadeIn + fadeOut) {
    gain.gain.setValueAtTime(1, now + realDur - fadeOut);
    gain.gain.linearRampToValueAtTime(0.001, now + realDur);
  }

  // Direct pure output: BufferSource -> Gain -> Destination (zero distortion/static)
  src.connect(gain);
  gain.connect(ctx.destination);
  activeSource = src;
  activeGain = gain;

  const startCtxTime = now;
  const handle: ActiveAudioHandle = {
    _wa: true,
    src: srcUrl,
    get currentTime() {
      return startSec + (ctx.currentTime - startCtxTime) * rate;
    },
    get duration() {
      return buf.duration;
    },
    get ended() {
      return activeSource !== src;
    },
    pause() {
      stopRawAudio();
    },
  };
  activeHandle = handle;
  onStarted?.(handle);

  return new Promise((resolve) => {
    src.onended = () => {
      if (activeSource === src) {
        activeSource = null;
        activeGain = null;
        activeHandle = null;
      }
      resolve(true);
    };
    src.start(0, startSec, dur);
  });
}

async function playElementUrl(url: string, token: number, rate = 1): Promise<boolean> {
  const run = (useSecond: boolean) =>
    new Promise<boolean>((resolve) => {
      stopRawAudio();
      const el = useSecond ? elB : elA;
      if (!el) return resolve(false);
      // Never route HTMLMediaElement through createMediaElementSource/compressor (avoids Android static)
      el.removeAttribute('crossorigin');
      el.preservesPitch = true;
      el.playbackRate = rate;
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        el.onended = null;
        el.onerror = null;
        if (activeHandle === handle) activeHandle = null;
        resolve(ok);
      };
      const handle: ActiveAudioHandle = {
        _wa: false,
        src: url,
        get currentTime() {
          return el.currentTime;
        },
        get duration() {
          return el.duration;
        },
        get ended() {
          return el.ended;
        },
        pause() {
          stopRawAudio();
        },
      };
      activeHandle = handle;
      el.onended = () => finish(true);
      el.onerror = () => finish(false);
      el.src = url;
      if (token !== playToken) return finish(false);
      el.play().catch(() => finish(false));
    });

  if (await run(false)) return true;
  if (token !== playToken) return false;
  return run(true);
}

export async function playDecodedOrElementUrl(
  cacheKey: string,
  url: string,
  token: number,
  rate = 1
): Promise<boolean> {
  try {
    const buf = await decodeUrlBuffer(cacheKey, url);
    if (token !== playToken) return false;
    return await playDecodedSegment(buf, 0, undefined, rate, url);
  } catch {
    if (token !== playToken) return false;
    return await playElementUrl(url, token, rate);
  }
}

// Recorded human clips (fatha / kasra / damma) for each letter, cut from the teacher's audio.
// Files live in public/audio/harakat/NN-a|i|u.mp3 where NN = index in LETTERS (hamza has none).
export async function playHarakahClip(letterIdx: number, key: 'a' | 'i' | 'u', rate = 1): Promise<boolean> {
  if (letterIdx < 0 || letterIdx > 27) return false;
  const token = nextAudioToken();
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/';
  const url = `${base}audio/harakat/${String(letterIdx).padStart(2, '0')}-${key}.mp3`;
  return playDecodedOrElementUrl(`hk:${letterIdx}${key}`, url, token, rate);
}

export async function playLetterNameAudio(letterIdx: number, rate = 1): Promise<boolean> {
  const token = nextAudioToken();
  const url = LETTER_NAME_SOUNDS[letterIdx];
  if (!url) return false;
  return playDecodedOrElementUrl(`ln:${letterIdx}`, url, token, rate);
}

export function getEveryAyahUrl(reciterId: number, surah: number, ayah: number): string {
  const folder = EVERYAYAH_FOLDERS[reciterId];
  return folder ? `https://everyayah.com/data/${folder}/${pad3(surah)}${pad3(ayah)}.mp3` : '';
}

function normalizeVerseUrl(url: string): string {
  if (url.startsWith('http')) return url;
  if (url.startsWith('//')) return `https:${url}`;
  return `https://verses.quran.com/${url.replace(/^\/+/, '')}`;
}

export async function fetchAyahAudioTiming(reciterId: number, surah: number, ayah: number): Promise<AudioTiming> {
  if (reciterId === 996) {
    try {
      const list = await fetchCachedJson<{ ayah: number; start_time: number; end_time: number }[]>(
        `${MP3QURAN_TIMING}?surah=${surah}&read=${JALIL_CONFIG.id}`
      );
      const hit = list.find((x) => Number(x.ayah) === ayah);
      if (hit && Number(hit.end_time) > Number(hit.start_time)) {
        return {
          url: `${JALIL_CONFIG.folder_url.replace(/\/?$/, '/')}${pad3(surah)}.mp3`,
          seg: [],
          s: Number(hit.start_time),
          e: Number(hit.end_time),
          stream: true,
        };
      }
    } catch {
      // fallback
    }
    return { url: getEveryAyahUrl(12, surah, ayah), seg: [] };
  }

  if (QURAN_COM_SEG_RECITERS.includes(reciterId)) {
    try {
      const data = await fetchCachedJson<{ audio_files: { url: string; segments?: (number | string)[][] }[] }>(
        `${QURAN_API}/recitations/${reciterId}/by_ayah/${surah}:${ayah}?fields=segments`
      );
      const file = data.audio_files?.[0];
      if (file?.url) {
        return {
          url: normalizeVerseUrl(file.url),
          seg: file.segments || [],
          fallbackUrl: getEveryAyahUrl(reciterId, surah, ayah),
        };
      }
    } catch {
      // fallback
    }
  }
  return { url: getEveryAyahUrl(reciterId, surah, ayah), seg: [] };
}

/** Warm the caches for an ayah that will play soon (timing JSON + decoded audio) so switching is instant. */
export async function prefetchAyahAudio(reciterId: number, surah: number, ayah: number): Promise<void> {
  try {
    const timing = await fetchAyahAudioTiming(reciterId, surah, ayah);
    if (timing.stream || !timing.url) return;
    await decodeUrlBuffer(`url:${timing.url}`, timing.url);
  } catch {
    // best effort only
  }
}

export function parseSegments(raw: (number | string)[][]): SegItem[] {
  const mapped = raw
    .map((x) => ({
      i: (x.length > 3 ? Number(x[1]) : Number(x[0])) - 1,
      s: Number(x[x.length - 2]),
      e: Number(x[x.length - 1]),
    }))
    .filter((x) => x.i >= 0 && x.e > x.s);
  const byIdx = new Map<number, SegItem>();
  for (const item of mapped) {
    const prev = byIdx.get(item.i);
    if (prev) {
      prev.s = Math.min(prev.s, item.s);
      prev.e = Math.max(prev.e, item.e);
    } else {
      byIdx.set(item.i, { ...item });
    }
  }
  return [...byIdx.values()].sort((a, b) => a.i - b.i || a.s - b.s);
}

/** Raw segments in time order, repeats kept (the reciter may repeat a word; the mark must repeat too). */
export function parseSegmentsRaw(raw: (number | string)[][]): SegItem[] {
  return raw
    .map((x) => ({
      i: (x.length > 3 ? Number(x[1]) : Number(x[0])) - 1,
      s: Number(x[x.length - 2]),
      e: Number(x[x.length - 1]),
    }))
    .filter((x) => x.i >= 0 && Number.isFinite(x.s) && x.e > x.s)
    .sort((a, b) => a.s - b.s);
}

const energyCache: Record<string, { fr: Float32Array; dur: number } | null> = {};

async function getEnergyEnvelope(url: string) {
  if (energyCache[url] !== undefined) return energyCache[url];
  try {
    const buf = await decodeUrlBuffer(`url:${url}`, url);
    const ch = buf.getChannelData(0);
    const win = Math.max(1, Math.round(buf.sampleRate * 0.01));
    const count = Math.floor(ch.length / win);
    const fr = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      let sum = 0;
      const offset = i * win;
      for (let j = 0; j < win; j++) {
        const s = ch[offset + j];
        sum += s * s;
      }
      fr[i] = Math.sqrt(sum / win);
    }
    energyCache[url] = { fr, dur: buf.duration * 1000 };
    return energyCache[url];
  } catch {
    energyCache[url] = null;
    return null;
  }
}

function findQuietPoint(env: { fr: Float32Array; dur: number }, minMs: number, maxMs: number): number {
  const fr = env.fr;
  const start = Math.max(1, Math.floor(minMs / 10));
  const end = Math.min(fr.length - 2, Math.ceil(maxMs / 10));
  if (end <= start) return (minMs + maxMs) / 2;
  let best = start;
  let bestScore = 1e9;
  for (let i = start; i <= end; i++) {
    const avg = (fr[i - 1] + fr[i] + fr[i + 1]) / 3;
    if (avg < bestScore - 1e-9) {
      bestScore = avg;
      best = i;
    }
  }
  return best * 10 + 5;
}

/**
 * Pure helper: given a 10ms-frame energy envelope of ONE ayah recording and the
 * expected relative length (weight) of each word, find the start time (ms) of
 * every word by looking at where the reciter actually pauses / dips in volume.
 * It picks the sequence of dips whose spacing best matches the expected word
 * lengths (dynamic programming), so errors do not pile up over long ayahs.
 */
export function computeWordOnsets(env: { fr: Float32Array; dur: number }, weights: number[]): number[] | null {
  const fr = env.fr;
  const n = fr.length;
  const words = weights.length;
  if (!words || n < 10) return null;
  let peak = 0;
  for (let i = 0; i < n; i++) if (fr[i] > peak) peak = fr[i];
  if (!(peak > 0)) return null;

  // smooth (5 frames = 50ms)
  const sm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let c = 0;
    for (let k = -2; k <= 2; k++) {
      const j = i + k;
      if (j >= 0 && j < n) {
        sum += fr[j];
        c++;
      }
    }
    sm[i] = sum / c;
  }

  const thresh = peak * 0.07;
  let sIdx = 0;
  while (sIdx < n && sm[sIdx] < thresh) sIdx++;
  let eIdx = n - 1;
  while (eIdx > sIdx && sm[eIdx] < thresh) eIdx--;
  const startMs = sIdx * 10;
  const endMs = (eIdx + 1) * 10;
  const span = Math.max(300, endMs - startMs);
  if (words === 1) return [startMs];

  const totalW = weights.reduce((a, b) => a + b, 0) || 1;
  const unit = span / totalW;

  // ---- candidate boundaries = local volume minima (dips) ----
  type Cand = { pos: number; bonus: number };
  const cands: Cand[] = [];
  const minGap = 7; // 70ms between candidates
  for (let i = sIdx + 3; i < eIdx - 3; i++) {
    if (!(sm[i] <= sm[i - 1] && sm[i] < sm[i + 1])) continue;
    // local maximum around (±250ms) to measure how deep the dip is
    let localMax = 0;
    for (let k = Math.max(0, i - 25); k <= Math.min(n - 1, i + 25); k++) if (sm[k] > localMax) localMax = sm[k];
    if (!(localMax > 0)) continue;
    const depth = 1 - sm[i] / localMax; // 0..1
    if (depth < 0.12) continue;
    // length of the quiet run around the dip
    const quiet = Math.max(thresh, sm[i] * 1.6 + 1e-9);
    let l = i;
    let r = i;
    while (l > 0 && sm[l - 1] <= quiet) l--;
    while (r < n - 1 && sm[r + 1] <= quiet) r++;
    const quietMs = (r - l + 1) * 10;
    const bonus = 0.7 * depth + 0.7 * Math.min(1, quietMs / 160);
    const pos = ((l + r) / 2) * 10 + 5;
    const last = cands[cands.length - 1];
    if (last && (pos - last.pos) / 10 < minGap) {
      if (bonus > last.bonus) cands[cands.length - 1] = { pos, bonus };
      continue;
    }
    cands.push({ pos, bonus });
  }
  if (cands.length < words - 1) return null;

  const K = cands.length;
  const intervalCost = (len: number, w: number) => {
    const exp = Math.max(1, w * unit);
    const err = Math.abs(len - exp) / Math.max(exp, 160);
    return Math.min(err, 2);
  };

  // dp[i][j]: best cost with boundary i (1..words-1) placed at candidate j
  const INF = 1e18;
  const dp: Float64Array[] = [];
  const from: Int32Array[] = [];
  for (let i = 0; i < words; i++) {
    dp.push(new Float64Array(K).fill(INF));
    from.push(new Int32Array(K).fill(-1));
  }
  for (let j = 0; j < K; j++) {
    const len = cands[j].pos - startMs;
    if (len < 70) continue;
    dp[1][j] = intervalCost(len, weights[0]) - cands[j].bonus;
  }
  for (let i = 2; i < words; i++) {
    const maxLen = Math.max(1, weights[i - 1] * unit) * 3.5 + 800;
    for (let j = 0; j < K; j++) {
      for (let k = j - 1; k >= 0; k--) {
        const len = cands[j].pos - cands[k].pos;
        if (len > maxLen) break;
        if (len < 70 || dp[i - 1][k] >= INF) continue;
        const c = dp[i - 1][k] + intervalCost(len, weights[i - 1]) - cands[j].bonus;
        if (c < dp[i][j]) {
          dp[i][j] = c;
          from[i][j] = k;
        }
      }
    }
  }
  let best = -1;
  let bestC = INF;
  for (let j = 0; j < K; j++) {
    if (dp[words - 1][j] >= INF) continue;
    const len = endMs - cands[j].pos;
    if (len < 70) continue;
    const c = dp[words - 1][j] + intervalCost(len, weights[words - 1]);
    if (c < bestC) {
      bestC = c;
      best = j;
    }
  }
  if (best < 0) return null;
  const starts: number[] = new Array(words).fill(0);
  starts[0] = startMs;
  let j = best;
  for (let i = words - 1; i >= 1; i--) {
    starts[i] = cands[j].pos;
    j = from[i][j];
    if (i > 1 && j < 0) return null;
  }
  return starts;
}

export async function detectWordOnsets(url: string, weights: number[]): Promise<number[] | null> {
  const env = await getEnergyEnvelope(url);
  if (!env || !weights.length) return null;
  const smart = computeWordOnsets(env, weights);
  if (smart) return smart;

  // Fallback: proportional split snapped to the quietest nearby point
  const fr = env.fr;
  const n = fr.length;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    if (fr[i] > peak) peak = fr[i];
  }
  if (!(peak > 0)) return null;
  const thresh = peak * 0.08;
  let sIdx = 0;
  while (sIdx < n && fr[sIdx] < thresh) sIdx++;
  let eIdx = n - 1;
  while (eIdx > sIdx && fr[eIdx] < thresh) eIdx--;
  const startMs = sIdx * 10;
  const endMs = (eIdx + 1) * 10;
  const span = Math.max(300, endMs - startMs);
  const totalW = weights.reduce((a, b) => a + b, 0) || 1;
  const starts: number[] = [];
  let acc = 0;
  for (let i = 0; i < weights.length; i++) {
    starts.push(startMs + (acc / totalW) * span);
    acc += weights[i];
  }
  const win = Math.min(260, (span / weights.length) * 0.4);
  for (let i = 1; i < starts.length; i++) {
    starts[i] = findQuietPoint(env, starts[i] - win, starts[i] + win);
    if (starts[i] < starts[i - 1] + 70) starts[i] = starts[i - 1] + 70;
  }
  return starts;
}

/**
 * Safe version for Husary (Muallim): uses the real pauses of the audio, but never lets a word
 * start much EARLIER than its proportional place in the actual speech span, so the mark can
 * not run ahead of the reciter. It may only trail a little behind.
 */
export async function detectWordOnsetsSafe(url: string, weights: number[]): Promise<number[] | null> {
  const env = await getEnergyEnvelope(url);
  if (!env || !weights.length) return null;
  const fr = env.fr;
  const n = fr.length;
  let peak = 0;
  for (let i = 0; i < n; i++) if (fr[i] > peak) peak = fr[i];
  if (!(peak > 0)) return null;
  const thresh = peak * 0.07;
  let sIdx = 0;
  while (sIdx < n && fr[sIdx] < thresh) sIdx++;
  let eIdx = n - 1;
  while (eIdx > sIdx && fr[eIdx] < thresh) eIdx--;
  const startMs = sIdx * 10;
  const endMs = (eIdx + 1) * 10;
  const span = Math.max(300, endMs - startMs);
  const totalW = weights.reduce((a, b) => a + b, 0) || 1;
  const prop: number[] = [];
  let acc = 0;
  for (const w of weights) {
    prop.push(startMs + (acc / totalW) * span);
    acc += w;
  }
  const det = computeWordOnsets(env, weights);
  if (!det || det.length !== weights.length) return prop;
  const out: number[] = [];
  for (let i = 0; i < weights.length; i++) {
    const wordLen = (Math.max(weights[Math.max(0, i - 1)], weights[i]) / totalW) * span;
    const lo = prop[i] - 0.15 * wordLen; // may not run ahead
    const hi = prop[i] + 0.45 * wordLen; // may trail a bit
    let v = Math.min(hi, Math.max(lo, det[i]));
    if (i > 0 && v < out[i - 1] + 60) v = out[i - 1] + 60;
    out.push(v);
  }
  out[0] = startMs;
  return out;
}

/**
 * Husary (Muallim): the downloaded word times only cover the FIRST reading. In the long silences
 * between them (and after the last word) the recording often contains the reciter repeating the
 * phrase. Find those spoken bursts in the audio and return extra events that sweep the previous
 * phrase's words across each burst, so the mark repeats together with the reciter.
 */
export async function buildRepeatEvents(url: string, segs: SegItem[], weights: number[]): Promise<SegItem[]> {
  const env = await getEnergyEnvelope(url);
  if (!env || !segs.length) return [];
  const fr = env.fr;
  const n = fr.length;
  let peak = 0;
  for (let i = 0; i < n; i++) if (fr[i] > peak) peak = fr[i];
  if (!(peak > 0)) return [];
  const sm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let c = 0;
    for (let k = -2; k <= 2; k++) {
      const j = i + k;
      if (j >= 0 && j < n) {
        sum += fr[j];
        c++;
      }
    }
    sm[i] = sum / c;
  }
  const thr = peak * 0.08;
  const GAP_MIN = 1500;
  const MERGE = 500;
  const MIN_RUN = 500;
  const out: SegItem[] = [];
  let groupStart = 0;
  for (let k = 0; k < segs.length; k++) {
    const gapS = segs[k].e;
    const gapE = k + 1 < segs.length ? segs[k + 1].s : env.dur;
    if (gapE - gapS < GAP_MIN) continue;
    // speech runs inside the gap
    const a = Math.floor((gapS + 150) / 10);
    const b = Math.min(n - 1, Math.floor((gapE - 100) / 10));
    const runs: [number, number][] = [];
    let rs = -1;
    let lastActive = -1;
    for (let f = a; f <= b; f++) {
      if (sm[f] >= thr) {
        if (rs < 0) rs = f;
        else if ((f - lastActive) * 10 > MERGE) {
          runs.push([rs, lastActive]);
          rs = f;
        }
        lastActive = f;
      }
    }
    if (rs >= 0) runs.push([rs, lastActive]);
    const group = segs.slice(groupStart, k + 1);
    const gw = group.map((sg) => weights[sg.i] || 1);
    const tw = gw.reduce((x, y) => x + y, 0) || 1;
    for (const [r0, r1] of runs) {
      const t0 = r0 * 10;
      const t1 = (r1 + 1) * 10;
      if (t1 - t0 < MIN_RUN) continue;
      let acc = 0;
      for (let g = 0; g < group.length; g++) {
        const st = t0 + (acc / tw) * (t1 - t0);
        acc += gw[g];
        const en = t0 + (acc / tw) * (t1 - t0);
        out.push({ i: group[g].i, s: st, e: en });
      }
    }
    groupStart = k + 1;
  }
  return out;
}

export function estimateWordWeights(words: string[]): number[] {
  if (!words.length) return [1];
  try {
    return arabicToKurdishTokens(words).map(
      (toks) => toks.reduce((sum, tk) => sum + tk.t.length + (tk.c === 'md' ? 3 : tk.c === 'gh' ? 1 : 0), 0) || 1
    );
  } catch {
    return words.map((w) => Math.max(1, w.length));
  }
}

export async function playAyahAudio(
  timing: AudioTiming,
  token: number,
  rate: number,
  onStart?: (handle: ActiveAudioHandle, segs: SegItem[]) => void,
  startAtMs?: number
): Promise<boolean> {
  const segs = parseSegments(timing.seg || []);

  // Try decoded Web Audio first for clean non-stream MP3s (sample-accurate word tracking & zero jitter)
  if (!timing.stream) {
    try {
      const buf = await decodeUrlBuffer(`url:${timing.url}`, timing.url);
      if (token !== playToken) return false;
      return await playDecodedSegment(buf, startAtMs ?? 0, undefined, rate, timing.url, (handle) => {
        onStart?.(handle, segs);
      });
    } catch {
      if (token !== playToken) return false;
    }
  }

  // Fallback / stream element playback WITHOUT createMediaElementSource/compressor
  const startEl = (useSecond: boolean, urlToPlay: string) =>
    new Promise<boolean>((resolve) => {
      stopRawAudio();
      const el = useSecond ? elB : elA;
      if (!el) return resolve(false);
      el.removeAttribute('crossorigin');
      el.preservesPitch = true;
      el.playbackRate = rate;
      let finished = false;
      let rafId = 0;

      const handle: ActiveAudioHandle = {
        _wa: false,
        src: urlToPlay,
        get currentTime() {
          return el.currentTime;
        },
        get duration() {
          return el.duration;
        },
        get ended() {
          return el.ended || finished;
        },
        pause() {
          stopRawAudio();
        },
      };

      const done = (ok: boolean) => {
        if (finished) return;
        finished = true;
        cancelAnimationFrame(rafId);
        el.onloadedmetadata = el.onended = el.onerror = null;
        if (activeHandle === handle) activeHandle = null;
        try {
          el.pause();
          el.volume = 1;
        } catch {
          // ignore
        }
        resolve(ok);
      };

      const startPlayback = () => {
        if (token !== playToken) return done(false);
        if (startAtMs !== undefined) {
          // Resume from an exact position (absolute time inside the audio file)
          el.currentTime = Math.max(0, startAtMs / 1000);
        } else if (timing.stream && timing.s !== undefined) {
          el.currentTime = Math.max(0, timing.s / 1000);
        }
        activeHandle = handle;
        onStart?.(handle, segs);
        el.play()
          .then(() => {
            if (timing.stream && timing.e !== undefined) {
              const tick = () => {
                if (finished || token !== playToken) return;
                if (el.currentTime * 1000 >= timing.e!) {
                  done(true);
                  return;
                }
                rafId = requestAnimationFrame(tick);
              };
              rafId = requestAnimationFrame(tick);
            }
          })
          .catch(() => done(false));
      };

      el.onerror = () => done(false);
      el.onended = () => done(true);
      el.onloadedmetadata = startPlayback;
      el.src = urlToPlay;
      if (el.readyState >= 1) startPlayback();
    });

  if (await startEl(false, timing.url)) return true;
  if (token !== playToken) return false;
  if (await startEl(true, timing.url)) return true;
  if (token !== playToken) return false;
  if (timing.fallbackUrl) return startEl(true, timing.fallbackUrl);
  return false;
}

export async function playQuranWordAudio(params: {
  wordIdx?: number;
  wordKey?: string;
  position?: number;
  surah?: number;
  ayah?: number;
  wordText: string;
  words?: QuranWord[];
  wbwUrl?: string;
  reciterId: number;
  token: number;
  rate: number;
}): Promise<boolean> {
  const { wordKey, position, surah, ayah, wordText, words, wbwUrl, reciterId, token, rate } = params;
  const sNum = surah ?? (wordKey ? Number(wordKey.split(':')[0]) : undefined);
  const aNum = ayah ?? (wordKey ? Number(wordKey.split(':')[1]) : undefined);
  const posIdx = params.wordIdx ?? (position ? position - 1 : 0);

  if (sNum && aNum && words && words.length > 0) {
    try {
      const timing = await fetchAyahAudioTiming(reciterId, sNum, aNum);
      if (token !== playToken) return false;
      const wordTexts = words.map((w) => w.text_uthmani || w.text || '');
      const segs = parseSegments(timing.seg || []);
      let target = segs.find((s) => s.i === posIdx);

      if (!target) {
        const w = estimateWordWeights(wordTexts);
        const totalW = w.reduce((a, b) => a + b, 0) || 1;
        const env = timing.stream ? null : await getEnergyEnvelope(timing.url);
        if (token !== playToken) return false;
        const durMs = env ? env.dur : 0;
        if (durMs > 120) {
          let acc = 0;
          for (let i = 0; i < posIdx; i++) acc += w[i] || 1;
          const s = (acc / totalW) * durMs;
          const e = ((acc + (w[posIdx] || 1)) / totalW) * durMs;
          const sClean = Math.max(0, env ? findQuietPoint(env, Math.max(0, s - 90), Math.max(40, s + 90)) : s);
          const eClean = Math.min(
            durMs,
            env ? findQuietPoint(env, Math.max(sClean + 80, e - 90), Math.min(durMs, e + 90)) : e
          );
          target = {
            i: posIdx,
            s: sClean,
            e: Math.max(sClean + 90, eClean),
          };
        }
      } else if (segs.length > 0) {
        const env = timing.stream ? null : await getEnergyEnvelope(timing.url);
        const prev = segs.filter((s) => s.i < posIdx).pop();
        const next = segs.find((s) => s.i > posIdx);
        const sMs = prev ? Math.max(0, (prev.e + target.s) / 2 - 20) : Math.max(0, target.s - 35);
        const eMs = next ? (target.e + next.s) / 2 + 25 : target.e + 220;
        if (env) {
          const sClean = prev
            ? findQuietPoint(env, Math.max(prev.s + 40, sMs - 60), Math.min(target.e - 40, sMs + 60))
            : Math.max(0, target.s - 35);
          const eClean = next
            ? findQuietPoint(env, Math.max(target.s + 60, eMs - 60), Math.min(next.e - 40, eMs + 60))
            : Math.min(env.dur, target.e + 220);
          target = {
            i: posIdx,
            s: sClean,
            e: Math.max(sClean + 90, eClean),
          };
        } else {
          target = { i: posIdx, s: sMs, e: Math.max(sMs + 90, eMs) };
        }
      }

      if (target && !timing.stream) {
        const buf = await decodeUrlBuffer(`url:${timing.url}`, timing.url);
        if (token !== playToken) return false;
        return await playDecodedSegment(buf, target.s, target.e, rate, timing.url);
      }
    } catch {
      // fall through to wbwUrl
    }
  }

  // Direct word-by-word Quran audio fallback
  if (wbwUrl) {
    const fullWbw = wbwUrl.startsWith('http') ? wbwUrl : `https://audio.qurancdn.com/${wbwUrl.replace(/^\/+/, '')}`;
    return await playDecodedOrElementUrl(`wbw:${fullWbw}`, fullWbw, token, rate);
  }

  void wordText;
  return false;
}
