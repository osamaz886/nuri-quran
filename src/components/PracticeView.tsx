import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QURAN_API, RECITERS } from '../data/quranData';
import type { KurdishToken, Lang, QuranWord, SurahChapter } from '../types/quran';
import {
  type ActiveAudioHandle,
  type SegItem,
  detectWordOnsetsSafe,
  parseSegmentsRaw,
  buildRepeatEvents,
  prefetchAyahAudio,
  estimateWordWeights,
  fetchAyahAudioTiming,
  getActiveAudioHandle,
  getAudioToken,
  getEveryAyahUrl,
  nextAudioToken,
  playAyahAudio,
  playQuranWordAudio,
  stopAllAudio,
  unlockAudio,
} from '../utils/audioEngine';
import { T } from '../utils/i18n';
import { arabicToKurdishTokens } from '../utils/kurdishPhonetics';
import { fetchCachedJson, toKurdishNum } from '../utils/storage';
import { KurdishRichText } from './KurdishRichText';

const RepeatIcon: React.FC<{ mode: number }> = ({ mode }) =>
  mode < 3 ? (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m17 2 4 4-4 4" />
      <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
      <path d="m7 22-4-4 4-4" />
      <path d="M21 13v1a4 4 0 0 1-4 4H3" />
      {mode > 0 && (
        <text
          x="12"
          y="15.5"
          textAnchor="middle"
          fontSize="10"
          fontWeight="800"
          fill="currentColor"
          stroke="none"
        >
          {mode === 1 ? '2' : '3'}
        </text>
      )}
    </svg>
  ) : (
    <span className="text-lg font-extrabold">∞</span>
  );

interface PracticeViewProps {
  chaps: SurahChapter[];
  surah: number;
  ayah: number;
  reciter: number;
  lang: Lang;
  done: Record<string, number>;
  active: boolean;
  onSelectSurah: (s: number) => void;
  onSelectAyah: (a: number) => void;
  onSelectReciter: (r: number) => void;
  onMarkDone: (s: number, a: number) => void;
  onToast: (msg: string) => void;
}

export const PracticeView: React.FC<PracticeViewProps> = ({
  chaps,
  surah,
  ayah,
  reciter,
  lang,
  done,
  active,
  onSelectSurah,
  onSelectAyah,
  onSelectReciter,
  onMarkDone,
  onToast,
}) => {
  const [words, setWords] = useState<QuranWord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [activeWordIdx, setActiveWordIdx] = useState<number | null>(null);
  // position used only for auto-scrolling (works for every reciter, even when no mark is shown)
  const [scrollWordIdx, setScrollWordIdx] = useState<number | null>(null);
  const [repeatMode, setRepeatMode] = useState(3); // 0=1x, 1=2x, 2=3x, 3=continuous (default)
  const [wordByWord, setWordByWord] = useState(false);
  const [speed, setSpeed] = useState<1 | 0.75>(1);
  const [statusMsg, setStatusMsg] = useState('');
  const [isDoneBanner, setIsDoneBanner] = useState(false);

  const ayahRef = useRef<HTMLDivElement>(null);
  const trRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);

  const speedRef = useRef(speed);
  speedRef.current = speed;
  const repeatRef = useRef(repeatMode);
  repeatRef.current = repeatMode;
  const wbwRef = useRef(wordByWord);
  wbwRef.current = wordByWord;
  const reciterRef = useRef(reciter);
  reciterRef.current = reciter;

  const playingRef = useRef(playing);
  playingRef.current = playing;
  // handle of the main ayah recitation (not the basmala / single words)
  const mainHandleRef = useRef<ActiveAudioHandle | null>(null);
  // where the reciter was when the user tapped a word, so recitation can continue from there
  const resumeRef = useRef<{ surah: number; ayah: number; reciter: number; ms: number } | null>(null);
  const userScrollUntil = useRef(0);
  const lastScrollIdx = useRef(-1);
  const pausedRef = useRef<{ surah: number; ayah: number; reciter: number; ms: number } | null>(null);
  const playFullAyahRef = useRef<(rec?: number, startAtMs?: number) => Promise<void>>(async () => {});

  const autoContinueRef = useRef<{ surah: number; ayah: number; pending: boolean }>({
    surah,
    ayah,
    pending: false,
  });

  const chap = useMemo(() => chaps.find((c) => c.id === surah), [chaps, surah]);
  const totalAyahs = chap?.verses_count || 7;

  useEffect(() => {
    setIsDoneBanner(Boolean(done[`${surah}:${ayah}`]));
  }, [done, surah, ayah]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setLoading(true);
    setError(false);
    setWords([]);
    setActiveWordIdx(null);
    resumeRef.current = null;
    pausedRef.current = null;
    fetchCachedJson<{ verse?: { words?: QuranWord[] } }>(
      `${QURAN_API}/verses/by_key/${surah}:${ayah}?words=true&word_fields=text_uthmani`
    )
      .then((data) => {
        if (cancelled) return;
        const wList = (data.verse?.words || []).filter((w) => w.char_type_name === 'word');
        setWords(wList);
        setLoading(false);
        if (ayahRef.current) ayahRef.current.scrollTop = 0;
        if (trRef.current) trRef.current.scrollTop = 0;
      })
      .catch(() => {
        if (!cancelled) {
          setError(true);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [active, surah, ayah]);

  useEffect(() => {
    if (!active) {
      cancelAnimationFrame(rafRef.current);
      autoContinueRef.current.pending = false;
      setPlaying(false);
      setActiveWordIdx(null);
    }
  }, [active]);

  // If the student scrolls by hand, leave the scroll alone for a few seconds (never fight the finger)
  useEffect(() => {
    const mark = () => {
      userScrollUntil.current = Date.now() + 4000;
    };
    window.addEventListener('touchmove', mark, { passive: true, capture: true });
    window.addEventListener('wheel', mark, { passive: true, capture: true });
    return () => {
      window.removeEventListener('touchmove', mark, { capture: true } as EventListenerOptions);
      window.removeEventListener('wheel', mark, { capture: true } as EventListenerOptions);
    };
  }, []);

  // Pre-load the NEXT ayah (text + audio) so moving on is instant
  useEffect(() => {
    if (!active || loading || !words.length) return;
    let nS = surah;
    let nA = ayah + 1;
    if (ayah >= totalAyahs) {
      if (surah >= 114) return;
      nS = surah + 1;
      nA = 1;
    }
    const t = setTimeout(() => {
      fetchCachedJson(`${QURAN_API}/verses/by_key/${nS}:${nA}?words=true&word_fields=text_uthmani`).catch(() => {});
      prefetchAyahAudio(reciterRef.current, nS, nA);
    }, 600);
    return () => clearTimeout(t);
  }, [active, loading, words, surah, ayah, totalAyahs, reciter]);

  // Auto-scroll both Arabic ayah and Kurdish transliteration to follow the reciter
  // (uses the hidden scroll position, so it also works for reciters without a mark)
  useEffect(() => {
    const cur = scrollWordIdx !== null ? scrollWordIdx : activeWordIdx;
    if (cur === null || cur < 0) return;
    // The reciter started again from the beginning (repeat / new loop): only then may the text go back up
    const restart = cur < lastScrollIdx.current - 1;
    lastScrollIdx.current = cur;
    if (Date.now() < userScrollUntil.current) return;
    // Look one word ahead so the text is already in view when the reciter reaches it
    const idx = Math.min(cur + 1, Math.max(0, words.length - 1));
    let pageScrolled = false;
    for (const container of [ayahRef.current, trRef.current]) {
      if (!container) continue;
      const el = container.querySelector<HTMLElement>(`[data-i="${idx}"]`);
      if (!el) continue;
      if (container.scrollHeight > container.clientHeight + 4) {
        const cr = container.getBoundingClientRect();
        const er = el.getBoundingClientRect();
        const target = container.scrollTop + (er.top - cr.top) - container.clientHeight * 0.35;
        // Only ever move DOWN with the reciter; never pull the student back up after they scrolled ahead
        if (target > container.scrollTop + 2 || restart) {
          container.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
        }
      } else if (!pageScrolled) {
        // The text is not scrolling inside its box: scroll the whole page if the word left the screen
        const r = el.getBoundingClientRect();
        if (r.bottom > window.innerHeight - 130 || (restart && r.top < 190)) {
          pageScrolled = true;
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    }
  }, [scrollWordIdx, activeWordIdx, words.length]);

  useEffect(() => {
    if (!playing) {
      setScrollWordIdx(null);
      lastScrollIdx.current = -1;
    }
  }, [playing]);

  const kurdishTokens: KurdishToken[][] = useMemo(() => {
    if (!words.length) return [];
    return arabicToKurdishTokens(words.map((w) => w.text_uthmani || w.text || ''));
  }, [words]);

  const showBasmalaHeader = useMemo(() => {
    if (surah === 9 || surah === 1 || ayah !== 1 || !words.length) return false;
    const first = (words[0]?.text_uthmani || words[0]?.text || '').replace(/\s/g, '');
    return !first.startsWith('بِسْمِ');
  }, [ayah, surah, words]);

  const stopPlayback = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    autoContinueRef.current.pending = false;
    resumeRef.current = null;
    stopAllAudio();
    setPlaying(false);
    setActiveWordIdx(null);
    setStatusMsg('');
  }, []);

  const handleNextAyah = useCallback(() => {
    stopPlayback();
    if (ayah < totalAyahs) {
      onSelectAyah(ayah + 1);
    } else if (surah < 114) {
      onSelectSurah(surah + 1);
      onSelectAyah(1);
    }
  }, [ayah, onSelectAyah, onSelectSurah, stopPlayback, surah, totalAyahs]);

  const handlePrevAyah = useCallback(() => {
    stopPlayback();
    if (ayah > 1) {
      onSelectAyah(ayah - 1);
    } else if (surah > 1) {
      const prevChap = chaps.find((c) => c.id === surah - 1);
      onSelectSurah(surah - 1);
      onSelectAyah(prevChap?.verses_count || 1);
    }
  }, [ayah, chaps, onSelectAyah, onSelectSurah, stopPlayback, surah]);

  const startWordTracker = useCallback(
    (
      handle: ActiveAudioHandle,
      segs: SegItem[],
      token: number,
      wordList: QuranWord[],
      kToks: KurdishToken[][],
      streamRange?: { s: number; e: number },
      showMark = true,
      rawSegs: SegItem[] = []
    ) => {
      cancelAnimationFrame(rafRef.current);
      if (!wordList.length) return;

      const weights =
        kToks.length === wordList.length
          ? kToks.map(
              (toks) => toks.reduce((sum, tk) => sum + tk.t.length + (tk.c === 'md' ? 3 : tk.c === 'gh' ? 1 : 0), 0) || 1
            )
          : estimateWordWeights(wordList.map((w) => w.text_uthmani || w.text || ''));
      const totalW = weights.reduce((a, b) => a + b, 0) || 1;

      const buildProportional = (startMs: number, endMs: number): number[] => {
        let acc = 0;
        return weights.map((w) => {
          const t = startMs + (acc / totalW) * (endMs - startMs);
          acc += w;
          return t;
        });
      };

      const buildFromSegments = (durationMs: number): number[] => {
        const n = weights.length;
        const starts: (number | null)[] = Array(n).fill(null);
        for (const seg of segs) {
          if (seg.i >= 0 && seg.i < n) {
            if (starts[seg.i] === null || seg.s < starts[seg.i]!) {
              starts[seg.i] = seg.s;
            }
          }
        }
        if (starts[0] === null) starts[0] = 0;
        for (let i = 1; i < n; i++) {
          if (starts[i] !== null && starts[i]! > starts[i - 1]!) continue;
          let j = i + 1;
          while (j < n && !(starts[j] !== null && starts[j]! > starts[i - 1]!)) j++;
          const targetEnd = j < n ? starts[j]! : Math.max(durationMs || 0, starts[i - 1]! + 600 * (n - i + 1));
          let subW = 0;
          for (let k = i - 1; k < j; k++) subW += weights[k];
          let acc = weights[i - 1];
          for (let k = i; k < j; k++) {
            starts[k] = starts[i - 1]! + ((targetEnd - starts[i - 1]!) * acc) / (subW || 1);
            acc += weights[k];
          }
          i = j - 1;
        }
        const ends: (number | null)[] = Array(n).fill(null);
        for (const seg of segs) {
          if (seg.i >= 0 && seg.i < n && (ends[seg.i] === null || seg.e > ends[seg.i]!)) {
            ends[seg.i] = seg.e;
          }
        }
        const resolved = starts.map((v) => v ?? 0);
        for (let i = 1; i < n; i++) {
          const prevEnd = ends[i - 1];
          if (prevEnd !== null && prevEnd > resolved[i] && prevEnd - resolved[i] < 900) {
            resolved[i] = prevEnd;
          }
          if (resolved[i] < resolved[i - 1]) resolved[i] = resolved[i - 1];
        }
        return resolved;
      };

      let timeline: number[] | null = null;
      let events: SegItem[] | null = null;
      let probingOnsets = false;
      let lastIdx = -1;
      const markIdx = (i: number) => {
        setScrollWordIdx(i);
        if (showMark) setActiveWordIdx(i);
      };
      let latencyMs = handle._wa ? 35 : 210;

      const tick = () => {
        if (token !== getAudioToken() || getActiveAudioHandle() !== handle || handle.ended) return;
        const curMs = handle.currentTime * 1000;
        if (streamRange && curMs > streamRange.e + 400) {
          // Past the expected end of this ayah: keep the loop alive (do NOT stop the
          // highlight) and park it on the last word until the audio really ends.
          if (timeline && lastIdx !== timeline.length - 1) {
            lastIdx = timeline.length - 1;
            markIdx(lastIdx);
          }
          rafRef.current = requestAnimationFrame(tick);
          return;
        }

        if (!events && !timeline && !probingOnsets && Number.isFinite(handle.duration) && handle.duration > 0) {
          if (false && rawSegs.length > 0) {
            const dMs = handle.duration * 1000;
            let mx = 0;
            for (const sg of rawSegs) if (sg.e > mx) mx = sg.e;
            const cov = new Set(rawSegs.map((sg) => sg.i)).size;
            if (cov >= wordList.length * 0.8 && mx <= dMs + 500) {
              events = rawSegs;
              if (handle.src) {
                buildRepeatEvents(handle.src, rawSegs, weights)
                  .then((extra) => {
                    if (extra.length && token === getAudioToken() && getActiveAudioHandle() === handle) {
                      events = [...rawSegs, ...extra].sort((x, y) => x.s - y.s);
                    }
                  })
                  .catch(() => {});
              }
            }
          }
        }

        if (events && curMs > 0) {
          const tAdj = curMs - latencyMs;
          let idx = events[0].i;
          for (let k = 0; k < events.length; k++) {
            if (events[k].s <= tAdj) idx = events[k].i;
            else break;
          }
          idx = Math.min(idx, wordList.length - 1);
          if (idx !== lastIdx) {
            lastIdx = idx;
            markIdx(idx);
          }
          rafRef.current = requestAnimationFrame(tick);
          return;
        }

        if (!events && !timeline && !probingOnsets && Number.isFinite(handle.duration) && handle.duration > 0) {
          // Only trust the downloaded word timings if they really match this recording
          // (right number of words, and they end near the end of the audio).
          const durMs = handle.duration * 1000;
          let maxEnd = 0;
          for (const sg of segs) if (sg.e > maxEnd) maxEnd = sg.e;
          const covered = new Set(segs.map((sg) => sg.i)).size;
          const segsTrusted =
            segs.length > 0 &&
            covered >= wordList.length * 0.8 &&
            maxEnd <= durMs + 500 &&
            maxEnd >= durMs * 0.45;
          // Husary (Muallim): the downloaded word timings drift in the middle of the ayah,
          // so follow the real pauses of the audio that is playing instead.
          const preferAudio = false;
          const safeFallback = () => (segsTrusted ? buildFromSegments(durMs) : buildProportional(0, durMs));
          if (segsTrusted && !preferAudio) {
            timeline = buildFromSegments(durMs);
          } else if (streamRange) {
            timeline = buildProportional(streamRange.s, streamRange.e);
          } else if (handle.src) {
            probingOnsets = true;
            latencyMs += 120; // mark trails the reciter slightly, never leads
            detectWordOnsetsSafe(handle.src, weights)
              .then((detected) => {
                timeline = detected || safeFallback();
              })
              .catch(() => {
                timeline = safeFallback();
              });
          } else {
            timeline = buildProportional(0, handle.duration * 1000);
          }
        }

        if (timeline && curMs > 0) {
          const tAdj = curMs - latencyMs;
          let idx = 0;
          while (idx < timeline.length - 1 && tAdj >= timeline[idx + 1]) idx++;
          if (idx !== lastIdx) {
            lastIdx = lastIdx >= 0 && idx > lastIdx + 1 ? lastIdx + 1 : idx;
            markIdx(lastIdx);
          }
        }

        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    },
    []
  );

  const playBasmalaIfNeeded = useCallback(async (recId: number, token: number, rate: number) => {
    try {
      const timing = await fetchAyahAudioTiming(recId, 1, 1);
      if (token !== getAudioToken()) return;
      const ok = await playAyahAudio(timing, token, rate);
      if (ok || token !== getAudioToken()) return;
      const fb = getEveryAyahUrl(7, 1, 1);
      if (fb && fb !== timing.url) {
        await playAyahAudio({ url: fb, seg: [] }, token, rate);
      }
    } catch {
      // ignore basmalah fetch failure
    }
  }, []);

  const playWordAt = useCallback(
    async (idx: number) => {
      if (!words[idx]) return;
      unlockAudio();
      cancelAnimationFrame(rafRef.current);
      autoContinueRef.current.pending = false;
      // If the reciter was reading the ayah, remember the position so it can carry on from there
      if (playingRef.current && !wbwRef.current) {
        const h = getActiveAudioHandle();
        if (h && h === mainHandleRef.current && !h.ended) {
          const pos = h.currentTime * 1000;
          const durMs = Number.isFinite(h.duration) ? h.duration * 1000 : Infinity;
          resumeRef.current =
            pos < durMs - 250
              ? { surah, ayah, reciter: reciterRef.current, ms: Math.max(0, pos - 300) }
              : null;
        }
      }
      const tok = nextAudioToken();
      const loops = repeatRef.current === 1 ? 2 : repeatRef.current === 2 ? 3 : 1;
      setPlaying(false);
      setActiveWordIdx(idx);
      const recName = RECITERS.find(([id]) => id === reciterRef.current)?.[1] || '';
      setStatusMsg(`🔊 ${recName}`);
      const w = words[idx];
      for (let r = 0; r < loops; r++) {
        if (tok !== getAudioToken()) return;
        setActiveWordIdx(idx);
        const ok = await playQuranWordAudio({
          wordIdx: idx,
          surah,
          ayah,
          wordText: w.text_uthmani || w.text || '',
          words,
          wbwUrl: w.audio_url,
          reciterId: reciterRef.current,
          token: tok,
          rate: speedRef.current,
        });
        if (tok !== getAudioToken()) return;
        if (!ok) {
          setActiveWordIdx(null);
          setStatusMsg(T('دەنگی ئەم وشەیە بارنەبوو — ئینتەرنێتەکەت بپشکنە', lang));
          return;
        }
        if (loops > 1 && r < loops - 1) {
          await new Promise((res) => setTimeout(res, 450));
        }
      }
      if (tok !== getAudioToken()) return;
      setActiveWordIdx(null);
      setStatusMsg('');
      // Continue the recitation from where the reciter was (not from the beginning)
      const resume = resumeRef.current;
      resumeRef.current = null;
      if (resume && resume.surah === surah && resume.ayah === ayah) {
        await playFullAyahRef.current(resume.reciter, resume.ms);
      }
    },
    [ayah, lang, surah, words]
  );

  const playFullAyah = useCallback(
    async (overrideReciter?: number, startAtMs?: number) => {
      unlockAudio();
      cancelAnimationFrame(rafRef.current);
      autoContinueRef.current.pending = false;
      resumeRef.current = null;
      const resuming = startAtMs !== undefined;
      const rec = overrideReciter ?? reciterRef.current;
      const tok = nextAudioToken();
      setPlaying(true);
      setStatusMsg(`🔊 ${T('گوێ بگرە…', lang)}`);
      const loops = repeatRef.current === 1 ? 2 : repeatRef.current === 2 ? 3 : 1;

      if (showBasmalaHeader && !resuming) {
        await playBasmalaIfNeeded(rec, tok, speedRef.current);
        if (tok !== getAudioToken()) return;
        await new Promise((r) => setTimeout(r, 350));
        if (tok !== getAudioToken()) return;
      }

      if (wbwRef.current && words.length > 0 && !resuming) {
        for (let r = 0; r < loops; r++) {
          for (let i = 0; i < words.length; i++) {
            if (tok !== getAudioToken()) return;
            setActiveWordIdx(i);
            const w = words[i];
            const ok = await playQuranWordAudio({
              wordIdx: i,
              surah,
              ayah,
              wordText: w.text_uthmani || w.text || '',
              words,
              wbwUrl: w.audio_url,
              reciterId: rec,
              token: tok,
              rate: speedRef.current,
            });
            if (!ok || tok !== getAudioToken()) {
              setPlaying(false);
              setActiveWordIdx(null);
              if (!ok && tok === getAudioToken()) {
                setStatusMsg(T('دەنگی ئەم وشەیە بارنەبوو — ئینتەرنێتەکەت بپشکنە', lang));
              }
              return;
            }
          }
        }
        setPlaying(false);
        setActiveWordIdx(null);
        setStatusMsg('');
        if (repeatRef.current === 3 && tok === getAudioToken()) {
          if (ayah < totalAyahs) {
            autoContinueRef.current = { surah, ayah: ayah + 1, pending: true };
            onSelectAyah(ayah + 1);
          } else {
            onToast(T('کۆتایی سورەت — بەردەوام تەواو بوو ✓', lang));
          }
        }
        return;
      }

      try {
        const timing = await fetchAyahAudioTiming(rec, surah, ayah);
        for (let r = 0; r < loops; r++) {
          if (tok !== getAudioToken()) return;
          const resumeHere = resuming && r === 0;
          if (!resumeHere) {
            setActiveWordIdx(null);
            setScrollWordIdx(0);
          }
          const streamRange =
            timing.stream && timing.s !== undefined && timing.e !== undefined
              ? { s: timing.s, e: timing.e }
              : undefined;
          const startAt = resumeHere ? Math.max(startAtMs!, timing.s ?? 0) : undefined;
          const ok = await playAyahAudio(
            timing,
            tok,
            speedRef.current,
            (handle, segs) => {
              mainHandleRef.current = handle;
              // No automatic mark for any reciter (tap a word to hear it); every reciter still auto-scrolls.
              startWordTracker(handle, segs, tok, words, kurdishTokens, streamRange, false, []);
            },
            startAt
          );
          cancelAnimationFrame(rafRef.current);
          if (!ok || tok !== getAudioToken()) {
            setPlaying(false);
            setActiveWordIdx(null);
            if (!ok && tok === getAudioToken()) {
              setStatusMsg('');
              onToast(T('دەنگی ئەم قاریە بارنەبوو', lang));
            }
            return;
          }
          if (loops > 1 && r < loops - 1) {
            await new Promise((res) => setTimeout(res, 450));
          }
        }
        setPlaying(false);
        setActiveWordIdx(null);
        setStatusMsg('');
        if (repeatRef.current === 3 && tok === getAudioToken()) {
          if (ayah < totalAyahs) {
            autoContinueRef.current = { surah, ayah: ayah + 1, pending: true };
            onSelectAyah(ayah + 1);
          } else {
            onToast(T('کۆتایی سورەت — بەردەوام تەواو بوو ✓', lang));
          }
        }
      } catch {
        if (tok === getAudioToken()) {
          setPlaying(false);
          setActiveWordIdx(null);
          setStatusMsg('');
          onToast(T('بارنەبوو. ئینتەرنێتەکەت بپشکنە.', lang));
        }
      }
    },
    [
      ayah,
      kurdishTokens,
      lang,
      onSelectAyah,
      onToast,
      playBasmalaIfNeeded,
      showBasmalaHeader,
      startWordTracker,
      surah,
      totalAyahs,
      words,
    ]
  );

  playFullAyahRef.current = playFullAyah;

  // Trigger continuous playback only once the next ayah's words have finished loading
  useEffect(() => {
    const pending = autoContinueRef.current;
    if (
      active &&
      pending.pending &&
      pending.surah === surah &&
      pending.ayah === ayah &&
      !loading &&
      words.length > 0 &&
      repeatRef.current === 3
    ) {
      autoContinueRef.current.pending = false;
      playFullAyah();
    }
  }, [active, ayah, loading, playFullAyah, surah, words]);

  const cycleRepeat = () => {
    const next = (repeatMode + 1) % 4;
    setRepeatMode(next);
    if (next === 0) onToast(T('دووبارەکردنەوە کوژایەوە', lang));
    else if (next === 1) onToast(T('هەر وشە یان ئایەتێک دوو جار دەخوێنرێت', lang));
    else if (next === 2) onToast(T('هەر وشە یان ئایەتێک سێ جار دەخوێنرێت', lang));
    else onToast(T('خوێندنەوەی بەردەوام: ئایەت بە دوای ئایەتدا هەتا کۆتایی سورەت', lang));
  };

  const handleMarkDone = () => {
    onMarkDone(surah, ayah);
    setIsDoneBanner(true);
    onToast(`${T('✓ ئافەرین!', lang)} (${surah}:${ayah})`);
  };

  return (
    <section>
      {/* Surah + Ayah Selectors */}
      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <select
          value={surah}
          onChange={(e) => {
            stopPlayback();
            onSelectSurah(Number(e.target.value));
            onSelectAyah(1);
          }}
          aria-label="Surah"
          className="min-h-[46px] w-full rounded-full border-0 bg-white px-4 py-2.5 text-sm font-bold text-[#0f2a5c] shadow-sm outline-none"
        >
          {chaps.map((c) => (
            <option key={c.id} value={c.id}>
              {toKurdishNum(c.id)}. {c.name_arabic} ({c.name_simple})
            </option>
          ))}
        </select>

        <select
          value={ayah}
          onChange={(e) => {
            stopPlayback();
            onSelectAyah(Number(e.target.value));
          }}
          aria-label="Ayah"
          className="min-h-[46px] w-full rounded-full border-0 bg-white px-4 py-2.5 text-sm font-bold text-[#0f2a5c] shadow-sm outline-none"
        >
          {Array.from({ length: totalAyahs }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {T('ئایەتی', lang)} {toKurdishNum(n)} / {toKurdishNum(totalAyahs)}
            </option>
          ))}
        </select>
      </div>

      {/* Ayah Card */}
      <div className="mb-3 rounded-[24px] bg-[var(--card)] p-4 shadow-[0_10px_30px_rgba(10,30,90,0.22)] sm:p-5">
        {showBasmalaHeader && (
          <div className="ar mb-2 text-center text-[30px] leading-[1.9] text-[#1e40af]">
            بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
          </div>
        )}

        {surah === 9 && ayah === 1 && (
          <div className="mb-3 rounded-[14px] border border-[#f59e0b] bg-[#fef3c7] px-3 py-2.5 text-center text-sm leading-[1.7] font-extrabold text-[#92400e]">
            ⚠️ ئەم سورەتە بەسمەلەی نییە
            <br />
            <span className="text-xs font-semibold">
              تەنها سورەتە کە بەسمەلەی نییە - بە بَرَاءَةٌ دەست پێدەکات
            </span>
          </div>
        )}

        <div
          id="ayah"
          ref={ayahRef}
          className="ar flex max-h-[34dvh] flex-wrap content-start justify-center gap-x-1.5 gap-y-0.5 overflow-y-auto overscroll-contain text-center text-[34px] leading-[2.3] sm:text-[38px]"
        >
          {loading ? (
            <span className="nt py-6 text-base font-bold text-[var(--mut)]">{T('چاوەڕێ بکە…', lang)}</span>
          ) : error ? (
            <span className="nt py-6 text-base font-bold text-rose-700">
              {T('بارنەبوو. ئینتەرنێتەکەت بپشکنە.', lang)}
            </span>
          ) : (
            <>
              {words.map((w, idx) => {
                const txt = w.text_uthmani || w.text || '';
                const badge = (idx > 0 && /^ٱ/.test(txt) ? '↪' : '') + (idx === words.length - 1 ? '⏸' : '');
                return (
                  <span
                    key={idx}
                    data-i={idx}
                    data-f={badge || undefined}
                    onClick={() => playWordAt(idx)}
                    className={`w-token touch-manipulation ${activeWordIdx === idx ? 'on' : ''}`}
                  >
                    {txt}
                  </span>
                );
              })}
              {words.length > 0 && (
                <span className="inline-flex items-center">
                  <b className="mk">
                    <i>{toKurdishNum(ayah)}</i>
                  </b>
                </span>
              )}
            </>
          )}
        </div>

        {/* Kurdish Transliteration */}
        <div
          id="tr"
          ref={trRef}
          dir="rtl"
          className="mt-2 max-h-[16dvh] min-h-[34px] overflow-y-auto overscroll-contain border-t-2 border-dashed border-[#dbe4f5] pt-2 text-center text-2xl leading-[2] font-extrabold text-[var(--g1)]"
        >
          {kurdishTokens.map((toks, idx) => (
            <React.Fragment key={idx}>
              <span
                data-i={idx}
                onClick={() => playWordAt(idx)}
                className={`inline-block cursor-pointer touch-manipulation rounded-lg px-1.5 transition ${
                  activeWordIdx === idx ? 'bg-[#cffafe] ring-2 ring-[var(--hl)]' : ''
                }`}
              >
                <KurdishRichText tokens={toks} />
              </span>{' '}
            </React.Fragment>
          ))}
        </div>

        {statusMsg && (
          <div className="mt-1.5 flex min-h-[28px] items-center justify-center gap-2 font-extrabold text-[var(--mut)]">
            {statusMsg}
          </div>
        )}

        <div dir="rtl" className="mt-2 text-center text-xs font-bold text-[var(--mut)]">
          <span className="text-[#16a34a]">● غونە (ں)</span> &nbsp;
          <span className="text-[#f97316]">● مەد (ـ)</span> &nbsp;
          <span className="text-[#7c3aed]">● قەڵقەڵە</span> &nbsp;
          <span>
            <span className="sd">&nbsp;پّ&nbsp;</span> {T('= پیتەکە توند بخوێنە', lang)}
          </span>
        </div>

        {isDoneBanner && (
          <div className="mt-3 text-center">
            <span className="inline-block rounded-xl bg-[#d1fae5] px-4 py-1.5 text-sm font-extrabold text-[#047857]">
              {T('✓ ئافەرین!', lang)}
            </span>
            <button
              type="button"
              onClick={handleNextAyah}
              className="mx-auto mt-2 block min-h-[44px] cursor-pointer rounded-full border-0 bg-[var(--em)] px-6 py-2.5 text-[16px] font-extrabold text-white"
            >
              {T('ئایەتی دواتر ←', lang)}
            </button>
          </div>
        )}
      </div>

      {/* Player Controls */}
      <div className="mt-2 flex items-center justify-around">
        <button
          type="button"
          onClick={cycleRepeat}
          aria-pressed={repeatMode > 0}
          aria-label="دووبارەکردنەوە"
          className={`grid h-[50px] w-[50px] cursor-pointer place-items-center rounded-full border-0 text-xl text-[var(--ink)] ${
            repeatMode > 0 ? 'bg-[#cffafe] outline-2 outline-[var(--hl)]' : 'bg-[#fef08a]'
          }`}
        >
          <RepeatIcon mode={repeatMode} />
        </button>

        <button
          type="button"
          onClick={handlePrevAyah}
          aria-label="ئایەتی پێشوو"
          className="h-[50px] w-[50px] cursor-pointer rounded-full border-0 bg-[#fbcfe8] text-xl text-[var(--ink)]"
        >
          ⏭
        </button>

        <button
          type="button"
          onClick={() => {
            if (playing) {
              // Remember where the reciter was so ▶ carries on from there, not from the start
              const h = getActiveAudioHandle();
              pausedRef.current = null;
              if (h && h === mainHandleRef.current && !h.ended && !wbwRef.current) {
                const pos = h.currentTime * 1000;
                const durMs = Number.isFinite(h.duration) ? h.duration * 1000 : Infinity;
                if (pos > 400 && pos < durMs - 400) {
                  pausedRef.current = { surah, ayah, reciter: reciterRef.current, ms: Math.max(0, pos - 150) };
                }
              }
              const keep = pausedRef.current;
              stopPlayback();
              pausedRef.current = keep;
            } else {
              const p = pausedRef.current;
              pausedRef.current = null;
              if (p && p.surah === surah && p.ayah === ayah && p.reciter === reciterRef.current) {
                playFullAyah(p.reciter, p.ms);
              } else {
                playFullAyah();
              }
            }
          }}
          aria-label="Play or pause"
          className="h-[72px] w-[72px] cursor-pointer rounded-full border-0 bg-[var(--em)] text-3xl text-white shadow-[0_8px_20px_rgba(16,185,129,0.5)]"
        >
          {playing ? '⏸' : '▶'}
        </button>

        <button
          type="button"
          onClick={handleNextAyah}
          aria-label="ئایەتی دواتر"
          className="h-[50px] w-[50px] cursor-pointer rounded-full border-0 bg-[#bbf7d0] text-xl text-[var(--ink)]"
        >
          ⏮
        </button>
      </div>

      {/* Reciter Picker */}
      <select
        value={reciter}
        onChange={(e) => {
          const next = Number(e.target.value);
          onSelectReciter(next);
          if (playing) setTimeout(() => playFullAyah(next), 30);
        }}
        aria-label="Reciter"
        className="mt-3.5 mb-3 min-h-[46px] w-full rounded-full border-0 bg-white px-4 py-2.5 text-sm font-bold text-[#0f2a5c] shadow-sm outline-none"
      >
        {RECITERS.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>

      {/* Practice Utility Row */}
      <div className="flex flex-wrap items-center justify-around gap-2">
        <button
          type="button"
          onClick={() => setWordByWord((w) => !w)}
          className={`min-h-[44px] cursor-pointer rounded-full border-0 px-4 text-sm font-extrabold text-[var(--ink)] ${
            wordByWord ? 'bg-[#cffafe] outline-2 outline-[var(--hl)]' : 'bg-[#ddd6fe]'
          }`}
        >
          {T('وشە بە وشە: ', lang)}
          {T(wordByWord ? 'بەڵێ' : 'نا', lang)}
        </button>

        <button
          type="button"
          onClick={() => setSpeed((s) => (s === 1 ? 0.75 : 1))}
          className="min-h-[44px] cursor-pointer rounded-full border-0 bg-[#fed7aa] px-4 text-sm font-extrabold text-[var(--ink)]"
        >
          {T('خێرایی ', lang)}
          {speed}x
        </button>

        <button
          type="button"
          onClick={handleMarkDone}
          className="min-h-[44px] cursor-pointer rounded-full border-0 bg-[#bfdbfe] px-4 text-sm font-extrabold text-[var(--ink)]"
        >
          {T('خوێندم ✓', lang)}
        </button>
      </div>
    </section>
  );
};
