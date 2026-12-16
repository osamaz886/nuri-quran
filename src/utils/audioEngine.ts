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

export async function detectWordOnsets(url: string, weights: number[]): Promise<number[] | null> {
  const env = await getEnergyEnvelope(url);
  if (!env || !weights.length) return null;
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
  onStart?: (handle: ActiveAudioHandle, segs: SegItem[]) => void
): Promise<boolean> {
  const segs = parseSegments(timing.seg || []);

  // Try decoded Web Audio first for clean non-stream MP3s (sample-accurate word tracking & zero jitter)
  if (!timing.stream) {
    try {
      const buf = await decodeUrlBuffer(`url:${timing.url}`, timing.url);
      if (token !== playToken) return false;
      return await playDecodedSegment(buf, 0, undefined, rate, timing.url, (handle) => {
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
        if (timing.stream && timing.s !== undefined) {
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
