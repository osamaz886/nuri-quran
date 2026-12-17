import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ARABIC_LETTER_NAMES,
  KURDISH_LETTER_NAMES,
  LETTER_ARTICULATION,
  LETTERS,
  QURAN_API,
  SHORT_SURAHS,
} from '../data/quranData';
import type { HarakahKey, Lang, QuranWord } from '../types/quran';
import {
  ALL_HARAKAT_ORDER,
  buildTtsTextForSyllable,
  getKurdishReadingForHarakah,
  playCleanArabicText,
  playRecordedHarakah,
  speakHarakahSynth,
} from '../utils/arabicSynthAudio';
import {
  getAudioToken,
  nextAudioToken,
  playLetterNameAudio,
  playQuranWordAudio,
  stopAllAudio,
  unlockAudio,
} from '../utils/audioEngine';
import { T } from '../utils/i18n';
import { arabicToKurdishTokens, buildMatchRegex, findLetterHit } from '../utils/kurdishPhonetics';
import { pad3 } from '../utils/storage';
import { KurdishRichText } from './KurdishRichText';

interface WordMatch {
  t: string;
  k: string;
  p: number;
  u: string;
}

const wordBankCache: Record<number, WordMatch[]> = {};

async function findQuranExample(
  re: RegExp,
  letter: string,
  mark: string,
  pos?: string | null
): Promise<WordMatch | null> {
  for (const surahId of SHORT_SURAHS) {
    if (!wordBankCache[surahId]) {
      const res = await fetch(
        `${QURAN_API}/verses/by_chapter/${surahId}?words=true&word_fields=text_uthmani&per_page=50`
      );
      if (!res.ok) throw new Error('fetch');
      const data = await res.json();
      wordBankCache[surahId] = (data.verses || []).flatMap(
        (v: { verse_key: string; words?: QuranWord[] }) =>
          (v.words || [])
            .filter((w) => w.char_type_name === 'word')
            .map((w) => {
              const [s, a] = v.verse_key.split(':');
              const posNum = w.position || 1;
              return {
                t: w.text_uthmani || w.text || '',
                k: v.verse_key,
                p: posNum,
                u: w.audio_url || `wbw/${pad3(s)}_${pad3(a)}_${pad3(posNum)}.mp3`,
              };
            })
      );
    }
    const matches = wordBankCache[surahId].filter((w) => re.test(w.t));
    if (matches.length) {
      matches.sort((a, b) => {
        const hitA = findLetterHit(a.t, letter, mark, pos, re);
        const hitB = findLetterHit(b.t, letter, mark, pos, re);
        const edgeA = hitA && (hitA[0] === 0 || hitA[1] >= a.t.length - 1) ? -5 : 0;
        const edgeB = hitB && (hitB[0] === 0 || hitB[1] >= b.t.length - 1) ? -5 : 0;
        return a.t.length + edgeA - (b.t.length + edgeB);
      });
      return matches[0];
    }
  }
  return null;
}

const SIMPLE_HARAKAT: {
  key: HarakahKey;
  title: string;
  mark: string;
  color: string;
}[] = [
  { key: 'a', title: 'فەتحە', mark: 'َ', color: '#dc2626' },
  { key: 'i', title: 'کەسرە', mark: 'ِ', color: '#2563eb' },
  { key: 'u', title: 'زەممە', mark: 'ُ', color: '#16a34a' },
  { key: 's', title: 'سکوون', mark: 'ْ', color: '#0891b2' },
  { key: 'x', title: 'شەددە', mark: 'َّ', color: '#9333ea' },
];

interface LettersViewProps {
  reciter: number;
  lang: Lang;
  li: number;
  onSelectLetter: (idx: number) => void;
  onOpenWritingBoard: () => void;
  onToast: (msg: string) => void;
  showAllLettersModal: boolean;
  onSetAllLettersModal: (open: boolean) => void;
  active: boolean;
}

export const LettersView: React.FC<LettersViewProps> = ({
  reciter,
  lang,
  li,
  onSelectLetter,
  onOpenWritingBoard,
  onToast,
  showAllLettersModal,
  onSetAllLettersModal,
  active,
}) => {
  const [activeBtn, setActiveBtn] = useState<string | null>(null);
  const [exmOpen, setExmOpen] = useState<boolean>(false);
  const [exmInfo, setExmInfo] = useState<{
    t: string;
    L: string;
    m: string;
    pos?: string | null;
    re: RegExp | null;
  } | null>(null);
  const [exmMatch, setExmMatch] = useState<WordMatch | null>(null);
  const [exmKurdish, setExmKurdish] = useState<{ t: string; c: '' | 'md' | 'gh' | 'ql' }[]>([]);
  const [exmVerseLabel, setExmVerseLabel] = useState<string>('');
  const [exmStatus, setExmStatus] = useState<string>('');
  const [exmLoading, setExmLoading] = useState<boolean>(false);
  const [exmSpeaking, setExmSpeaking] = useState<boolean>(false);
  const [ringStyle, setRingStyle] = useState<React.CSSProperties>({ display: 'none' });

  const detailCardRef = useRef<HTMLDivElement>(null);
  const exmBoxRef = useRef<HTMLDivElement>(null);
  const exmWordRef = useRef<HTMLSpanElement>(null);
  const seqAbortRef = useRef<boolean>(false);

  const rawLetter = LETTERS[li];
  const dispLetter = rawLetter === 'أ' ? 'ا' : rawLetter;
  const joinLetter = rawLetter === 'أ' ? 'أ' : rawLetter;
  const letterName = KURDISH_LETTER_NAMES[lang === 'bd' ? 'bd' : 'so'][li];
  const arabicName = ARABIC_LETTER_NAMES[li];
  const profile = LETTER_ARTICULATION[rawLetter] || LETTER_ARTICULATION['ب'];
  const kBase = rawLetter === 'أ' || rawLetter === 'ء' ? 'ئ' : profile.kurdishBase;
  const kKasra = rawLetter === 'أ' || rawLetter === 'ء' ? 'ئ' : profile.kurdishKasraBase || profile.kurdishBase;

  useEffect(() => {
    if (!active) {
      seqAbortRef.current = true;
      setExmOpen(false);
    }
  }, [active]);

  const handlePlayLetterName = useCallback(async (idx: number, key = 'hero') => {
    unlockAudio();
    seqAbortRef.current = true;
    setActiveBtn(key);
    const ok = await playLetterNameAudio(idx, 1);
    if (!ok) {
      await playCleanArabicText(ARABIC_LETTER_NAMES[idx], 0.9);
    }
    setActiveBtn((cur) => (cur === key ? null : cur));
  }, []);

  const handlePlayHarakah = useCallback(
    async (hKey: HarakahKey, cardId: string) => {
      unlockAudio();
      seqAbortRef.current = true;
      setActiveBtn(cardId);
      const ok = await speakHarakahSynth({
        letter: rawLetter,
        harakah: hKey,
        shaddaVowel: 'َ',
        rate: 0.9,
      });
      setActiveBtn((cur) => (cur === cardId ? null : cur));
      if (!ok) onToast(T('بۆ ئەم دەنگە ئینتەرنێت پێویستە', lang));
    },
    [lang, onToast, rawLetter]
  );

  const handlePlayAllFive = useCallback(async () => {
    unlockAudio();
    seqAbortRef.current = false;
    for (const hKey of ALL_HARAKAT_ORDER) {
      if (seqAbortRef.current) break;
      setActiveBtn(`har-${hKey}`);
      const ok = await speakHarakahSynth({
        letter: rawLetter,
        harakah: hKey,
        shaddaVowel: 'َ',
        rate: 0.9,
      });
      if (!ok || seqAbortRef.current) break;
      await new Promise((r) => setTimeout(r, 220));
    }
    setActiveBtn(null);
  }, [rawLetter]);

  const handlePlaySyllable = useCallback(
    async (mark: string, cardId: string) => {
      unlockAudio();
      seqAbortRef.current = true;
      setActiveBtn(cardId);
      const text = buildTtsTextForSyllable(rawLetter, mark);
      const ok = (await playRecordedHarakah(rawLetter, mark, 1)) || (await playCleanArabicText(text, 0.9));
      setActiveBtn((cur) => (cur === cardId ? null : cur));
      if (!ok) onToast(T('بۆ ئەم دەنگە ئینتەرنێت پێویستە', lang));
    },
    [lang, onToast, rawLetter]
  );

  const updateRingPosition = useCallback(() => {
    const wordEl = exmWordRef.current;
    const boxEl = exmBoxRef.current;
    if (!wordEl || !boxEl || !exmInfo || !exmOpen) {
      setRingStyle({ display: 'none' });
      return;
    }
    const hitEl = wordEl.querySelector('.exm-hit');
    const hitRect = hitEl ? hitEl.getBoundingClientRect() : null;
    const boxRect = boxEl.getBoundingClientRect();
    if (!hitRect || (!hitRect.width && !hitRect.height)) {
      setRingStyle({ display: 'none' });
      return;
    }
    const cx = hitRect.left - boxRect.left + hitRect.width / 2;
    const cy = hitRect.top - boxRect.top + hitRect.height / 2;
    const size = Math.max(46, Math.min(72, Math.max(hitRect.width + 24, 52)));
    setRingStyle({
      display: 'block',
      left: `${cx - size / 2}px`,
      top: `${cy - size / 2}px`,
      width: `${size}px`,
      height: `${size}px`,
    });
  }, [exmInfo, exmOpen]);

  useEffect(() => {
    if (!exmOpen || !exmInfo) return;
    requestAnimationFrame(updateRingPosition);
    const t = setTimeout(updateRingPosition, 250);
    window.addEventListener('resize', updateRingPosition);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', updateRingPosition);
    };
  }, [exmOpen, exmInfo, updateRingPosition]);

  const openQuranExample = async (letterChar: string, mark: string, titleLabel: string, pos?: string | null) => {
    unlockAudio();
    seqAbortRef.current = true;
    const re = buildMatchRegex(letterChar, mark, pos);
    if (!re) {
      onToast(T('وشەی نموونە نەدۆزرایەوە', lang));
      return;
    }
    const tok = nextAudioToken();
    setExmInfo({ t: `${letterChar}${mark}`, L: letterChar, m: mark, pos, re });
    setExmMatch(null);
    setExmKurdish([]);
    setExmVerseLabel(titleLabel);
    setExmStatus(T('چاوەڕێ بکە…', lang));
    setExmLoading(true);
    setExmSpeaking(false);
    setRingStyle({ display: 'none' });
    setExmOpen(true);

    try {
      const hit = await findQuranExample(re, letterChar, mark, pos);
      if (tok !== getAudioToken()) return;
      setExmLoading(false);
      if (!hit) {
        setExmStatus(T('وشەی نموونە نەدۆزرایەوە', lang));
        return;
      }
      setExmMatch(hit);
      const tokens = arabicToKurdishTokens([hit.t]);
      setExmKurdish(tokens[0] || []);
      const [sNum, aNum] = hit.k.split(':');
      setExmVerseLabel(`${titleLabel} — ${sNum}:${aNum}`);
      setExmStatus(`🔊 ${T('گوێ بگرە…', lang)}`);
      const ok = await playQuranWordAudio({
        wordKey: hit.k,
        position: hit.p,
        wordText: hit.t,
        wbwUrl: hit.u,
        reciterId: reciter,
        token: tok,
        rate: 0.9,
      });
      if (tok !== getAudioToken()) return;
      setExmStatus(ok ? '' : T('بۆ ئەم دەنگە ئینتەرنێت پێویستە', lang));
    } catch {
      if (tok === getAudioToken()) {
        setExmLoading(false);
        setExmStatus(T('بۆ ئەم دەنگە ئینتەرنێت پێویستە', lang));
      }
    }
  };

  const playIsolatedFromModal = async () => {
    if (!exmInfo) return;
    unlockAudio();
    setExmSpeaking(true);
    const q = exmInfo.m ? buildTtsTextForSyllable(exmInfo.L, exmInfo.m) : ARABIC_LETTER_NAMES[li];
    const rec = exmInfo.m ? await playRecordedHarakah(exmInfo.L, exmInfo.m, 1) : false;
    if (!rec) await playCleanArabicText(q, 0.9);
    setExmSpeaking(false);
  };

  const shapeForms: [string, string, string][] = [
    [T('تەنها', lang), dispLetter, 'isolated'],
    [T('سەرەتا', lang), `${joinLetter}\u200D`, 'start'],
    [T('ناوەڕاست', lang), `\u200D${joinLetter}\u200D`, 'mid'],
    [T('کۆتایی', lang), `\u200D${joinLetter}`, 'end'],
  ];

  const extraGroups = [
    {
      title: T('تەنوین', lang),
      items: [
        [T('تەنوینی فەتحە', lang), dispLetter === 'ا' || dispLetter === 'ء' ? 'اً' : dispLetter === 'ة' ? 'ةً' : `${dispLetter}اً`, dispLetter === 'ظ' ? 'زەن' : `${kBase}ەن`, 'ًا'],
        [T('تەنوینی کەسرە', lang), `${joinLetter}ٍ`, dispLetter === 'ظ' ? 'زین' : `${kKasra}ین`, 'ٍ'],
        [T('تەنوینی زەممە', lang), `${dispLetter}ٌ`, dispLetter === 'ظ' ? 'زوون' : `${kBase}ون`, 'ٌ'],
      ] as [string, string, string, string][],
    },
    {
      title: T('مەدی درێژ', lang),
      items: [
        [T('فەتحەی درێژ (ئەلیف)', lang), `${dispLetter}َا`, dispLetter === 'ظ' ? 'زااا' : `${kBase}ا`, 'َا'],
        [T('کەسرەی درێژ (یا)', lang), `${joinLetter}ِي`, dispLetter === 'ظ' ? 'زییی' : `${kKasra}ی`, 'ِي'],
        [T('زەممەی درێژ (واو)', lang), `${dispLetter}ُو`, dispLetter === 'ظ' ? 'زووو' : `${kBase}وو`, 'ُو'],
      ] as [string, string, string, string][],
    },
  ];

  return (
    <section>
      {/* Top All Letters Button */}
      <button
        type="button"
        onClick={() => onSetAllLettersModal(true)}
        className="mx-auto mb-3 block min-h-[46px] cursor-pointer rounded-full border-0 bg-[var(--em)] px-6 py-2.5 text-[16px] font-extrabold text-white shadow transition active:scale-[0.98]"
      >
        ▦ {T('هەموو پیتەکان', lang)}
      </button>

      {/* Simple Harakat Color Legend */}
      <div id="lgl" dir="rtl" className="mb-3 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
        {[
          ['#dc2626', 'فەتحە', 'دەنگی «ـە»'],
          ['#2563eb', 'کەسرە', 'دەنگی «ـی»'],
          ['#16a34a', 'زەممە', 'دەنگی «ـو»'],
          ['#0891b2', 'سکوون', 'بێ بزوێن'],
          ['#9333ea', 'شەددە', 'دووجار دەخوێنرێت'],
        ].map(([color, name, desc]) => (
          <div key={name} className="rounded-[14px] bg-[var(--card)] px-2.5 py-2 text-right text-xs font-extrabold text-[var(--mut)]">
            <b className="text-[14px]" style={{ color }}>
              {T(name, lang)}
            </b>
            <br />
            {T(desc, lang)}
          </div>
        ))}
      </div>

      {/* 29 Arabic Letters Grid */}
      <div id="lgd" dir="rtl" className="mb-3 grid grid-cols-7 gap-1.5 sm:grid-cols-10">
        {LETTERS.map((ltr, idx) => (
          <button
            key={ltr + idx}
            type="button"
            onClick={() => {
              onSelectLetter(idx);
              handlePlayLetterName(idx, `lgd-${idx}`);
              detailCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className={`ar flex h-[54px] cursor-pointer items-center justify-center overflow-hidden rounded-[14px] border-0 pb-2 text-[25px] leading-[1.5] text-[var(--ink)] transition active:scale-[0.95] ${
              idx === li
                ? 'bg-[#d1fae5] ring-2 ring-[var(--em)]'
                : activeBtn === `lgd-${idx}`
                  ? 'bg-[#d1fae5]'
                  : 'bg-[var(--card)] hover:bg-white'
            }`}
          >
            {ltr === 'أ' ? 'ا' : ltr}
          </button>
        ))}
      </div>

      {/* Selected Letter Card */}
      <div
        id="lp"
        ref={detailCardRef}
        className="mb-3.5 rounded-[24px] bg-[var(--card)] p-5 shadow-[0_10px_30px_rgba(10,30,90,0.22)]"
      >
        <div className="text-center">
          <button
            type="button"
            onClick={() => handlePlayLetterName(li, 'hero')}
            aria-label={arabicName}
            className={`inline-flex min-w-[128px] cursor-pointer flex-col items-center justify-center rounded-3xl border-0 px-5 pt-2 pb-4 transition active:scale-[0.97] ${
              activeBtn === 'hero' ? 'bg-[#d1fae5] ring-2 ring-[var(--em)]' : 'bg-transparent'
            }`}
          >
            <div className="ar pt-1 pb-4 text-[76px] leading-[1.4] text-[var(--ink)]">{dispLetter}</div>
            <h2 className="nt m-0 text-xl font-extrabold text-[var(--ink)]">{letterName}</h2>
            <span className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-[#e0f2fe] px-3 py-1 text-xs font-extrabold text-[#1e40af]">
              {T('🔊 ناوی پیتەکە', lang)}
            </span>
          </button>

          <div className="mt-1 text-xs font-bold text-[var(--mut)]">
            {T('🔊 پەنجە بنێ بە هەر یەکێک بۆ گوێگرتن', lang)}
          </div>

          <button
            type="button"
            onClick={onOpenWritingBoard}
            className="mx-auto mt-2.5 block min-h-[44px] cursor-pointer rounded-full border-0 bg-[#1e40af] px-6 py-2.5 text-[16px] font-extrabold text-white"
          >
            ✍️ {T('نووسین', lang)}
          </button>
        </div>

        {/* Simple Shapes Row */}
        <div className="mt-4 mb-2 flex items-center justify-between border-r-[5px] border-[var(--em)] pr-2.5 text-[15px] font-extrabold text-[var(--g1)]">
          <span>{T('شێوەکانی پیت', lang)}</span>
        </div>
        <div className="mt-2 rounded-[18px] bg-[#f1f5f9] px-1 py-2">
          <div dir="rtl" className="my-1 flex justify-around gap-1.5">
            {shapeForms.map(([label, form, pos]) => (
              <button
                key={label}
                type="button"
                onClick={() =>
                  pos === 'isolated'
                    ? handlePlayLetterName(li, 'shape-iso')
                    : openQuranExample(dispLetter, '', label, pos)
                }
                className="min-h-[64px] min-w-0 flex-1 cursor-pointer rounded-[14px] border-0 bg-transparent px-1 py-1.5 text-center transition active:scale-[0.97] active:bg-[#d1fae5]"
              >
                <span className="ar block pt-0.5 pb-2 text-4xl leading-[1.7] text-[var(--ink)]">{form}</span>
                <small className="block text-[11px] font-bold text-[var(--mut)]">{label}</small>
              </button>
            ))}
          </div>
        </div>

        {/* Simple 5 Harakat Section (Fatha, Kasra, Damma, Sukoon, Shadda) */}
        <div className="mt-4 mb-2 flex items-center justify-between gap-2 border-r-[5px] border-[var(--em)] pr-2.5 text-[15px] font-extrabold text-[var(--g1)]">
          <span>{T('حەرەکەکان', lang)}</span>
          <button
            type="button"
            onClick={handlePlayAllFive}
            className="min-h-[36px] cursor-pointer rounded-full border-0 bg-[#e0f2fe] px-3.5 py-1 text-xs font-extrabold text-[#1e40af] transition active:scale-[0.96]"
          >
            🔊 هەمووی
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {SIMPLE_HARAKAT.map((h) => {
            const rd = getKurdishReadingForHarakah(rawLetter, h.key, 'َ');
            const cardId = `har-${h.key}`;
            const isPlaying = activeBtn === cardId;
            return (
              <div
                key={h.key}
                className={`relative flex min-h-[118px] flex-col items-center justify-between overflow-hidden rounded-2xl border bg-white px-2 py-2.5 text-center shadow-[0_2px_8px_rgba(10,30,90,0.1)] transition ${
                  isPlaying ? 'border-[var(--em)] bg-[#d1fae5] ring-2 ring-[var(--em)]' : 'border-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => openQuranExample(rawLetter, h.mark, T(h.title, lang))}
                  title={T('📖 نموونەی قورئان', lang)}
                  aria-label={T('📖 نموونەی قورئان', lang)}
                  className="absolute top-1.5 left-1.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 bg-slate-100 text-xs transition hover:bg-sky-100"
                >
                  📖
                </button>

                <button
                  type="button"
                  onClick={() => handlePlayHarakah(h.key, cardId)}
                  className="flex h-full w-full cursor-pointer flex-col items-center justify-between border-0 bg-transparent p-0 text-center active:scale-[0.96]"
                >
                  <b className="text-xs leading-[1.4]" style={{ color: h.color }}>
                    {T(h.title, lang)}
                  </b>
                  <span className="ar pt-1 pb-2 text-[36px] leading-[1.45] text-[var(--ink)]">{rd.arabic}</span>
                  <span className="text-[13px] font-extrabold text-[var(--g1)]">{rd.kurdish}</span>
                </button>
              </div>
            );
          })}
        </div>

        {/* Tanween & Long Madd */}
        {extraGroups.map((grp) => (
          <React.Fragment key={grp.title}>
            <div className="mt-4 mb-2 flex items-center justify-between gap-2 border-r-[5px] border-[var(--em)] pr-2.5 text-[15px] font-extrabold text-[var(--g1)]">
              <span>{grp.title}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {grp.items.map(([label, arForm, kReading, markCode]) => {
                const cardId = `ext-${markCode}`;
                const isPlaying = activeBtn === cardId;
                return (
                  <div
                    key={label}
                    className={`relative flex min-h-[112px] flex-col items-center justify-between overflow-hidden rounded-2xl border bg-white px-1 py-2.5 text-center shadow-[0_2px_8px_rgba(10,30,90,0.1)] transition ${
                      isPlaying ? 'border-[var(--em)] bg-[#d1fae5] ring-2 ring-[var(--em)]' : 'border-slate-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => openQuranExample(rawLetter === 'أ' ? 'أ' : dispLetter, markCode, label, null)}
                      title={T('📖 نموونەی قورئان', lang)}
                      aria-label={T('📖 نموونەی قورئان', lang)}
                      className="absolute top-1.5 left-1.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 bg-slate-100 text-xs transition hover:bg-sky-100"
                    >
                      📖
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePlaySyllable(markCode, cardId)}
                      className="flex h-full w-full cursor-pointer flex-col items-center justify-between border-0 bg-transparent p-0 text-center active:scale-[0.96]"
                    >
                      <b className="text-xs leading-[1.4] text-[var(--mut)]">{label}</b>
                      <span className="ar pt-0.5 pb-2 text-[34px] leading-[1.5] text-[var(--ink)]">{arForm}</span>
                      <span className="text-[13px] font-extrabold text-[var(--g1)]">{kReading}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </React.Fragment>
        ))}
      </div>

      {/* All 29 Letters Modal */}
      {showAllLettersModal && (
        <div className="fixed inset-0 z-[1000] flex flex-col gap-2.5 overflow-y-auto bg-[#eff6ff] p-3">
          <div className="flex items-center justify-between text-lg font-extrabold text-[#1e40af]">
            <button
              type="button"
              onClick={() => onSetAllLettersModal(false)}
              className="min-h-[44px] cursor-pointer rounded-[14px] border-0 bg-white px-3.5 py-2 text-sm font-extrabold shadow"
            >
              → {T('گەڕانەوە', lang)}
            </button>
            <span>{T('هەموو پیتەکان', lang)}</span>
            <span className="w-[70px]" />
          </div>
          <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-6">
            {LETTERS.map((ltr, idx) => (
              <button
                key={ltr + idx}
                type="button"
                onClick={() => {
                  onSelectLetter(idx);
                  onSetAllLettersModal(false);
                  handlePlayLetterName(idx, 'hero');
                  detailCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className="flex min-h-[108px] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[18px] border-0 bg-white px-0.5 py-2 text-xs font-extrabold text-[#1e40af] shadow-[0_3px_10px_rgba(10,30,90,0.15)] active:bg-[#d1fae5]"
              >
                <i className="ar mb-1 flex h-[64px] w-full items-center justify-center pb-1 text-[38px] leading-[1.4] not-italic">
                  {ltr === 'أ' ? 'ا' : ltr}
                </i>
                {KURDISH_LETTER_NAMES[lang === 'bd' ? 'bd' : 'so'][idx]}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Quranic Word Example Modal */}
      {exmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              stopAllAudio();
              setExmOpen(false);
            }
          }}
          className="fixed inset-0 z-[1100] flex items-center justify-center bg-[rgba(10,30,90,0.62)] p-4 backdrop-blur-xs"
        >
          <div className="relative w-full max-w-[420px] rounded-[28px] border-t-[6px] border-[var(--em)] bg-gradient-to-b from-white to-[#f8fafc] px-[18px] pt-5 pb-[22px] text-center shadow-[0_24px_60px_rgba(10,30,90,0.42)]">
            <button
              type="button"
              onClick={() => {
                stopAllAudio();
                setExmOpen(false);
              }}
              aria-label={T('داخستن', lang)}
              className="absolute top-3.5 left-3.5 z-[2] grid h-[44px] w-[44px] cursor-pointer place-items-center rounded-full border-2 border-[#cbd5e1] bg-[#f8fafc] text-xl font-extrabold text-[#0f2a5c]"
            >
              ✕
            </button>

            <div className="mx-11 mt-1 mb-3 text-[17px] font-extrabold text-[#0f2a5c]">
              {T('نموونە لە قورئانی پیرۆز', lang)}
            </div>

            <button
              type="button"
              onClick={playIsolatedFromModal}
              aria-label={exmInfo?.t || ''}
              className={`ar relative mx-auto mt-0.5 mb-2 flex h-[124px] w-[124px] cursor-pointer items-center justify-center rounded-full border-[3.5px] border-[#10b981] bg-[radial-gradient(circle_at_30%_25%,#ffffff_0%,#ecfdf5_62%,#d1fae5_100%)] pb-2.5 text-[62px] leading-[1.35] text-[#064e3b] transition active:scale-[0.95] ${
                exmSpeaking
                  ? 'scale-[1.04] shadow-[0_0_0_8px_rgba(16,185,129,0.28),0_12px_30px_rgba(16,185,129,0.35)]'
                  : 'shadow-[0_12px_30px_rgba(16,185,129,0.24),0_0_0_6px_rgba(209,250,229,0.75)]'
              }`}
            >
              <span>{exmInfo?.t || ''}</span>
              <span
                aria-hidden="true"
                className="nt absolute -bottom-2 left-1/2 flex h-7 w-7 -translate-x-1/2 items-center justify-center rounded-full border-2 border-white bg-[#10b981] text-xs text-white shadow"
              >
                🔊
              </span>
            </button>

            <div className="mb-1 text-[11px] font-bold text-[#047857]">
              {T('پەنجە بنێ بە بازنەکەدا بۆ بیستنی پیتەکە تەنها', lang)}
            </div>

            <div className="mb-2.5 text-sm font-extrabold text-[#1e40af]">{exmVerseLabel}</div>

            <div
              ref={exmBoxRef}
              className="ar relative mt-1 mb-2.5 flex min-h-[104px] flex-wrap items-center justify-center gap-2 rounded-[22px] border-2 border-[#bae6fd] bg-gradient-to-b from-[#f0f9ff] to-[#e0f2fe] px-3.5 py-2.5 text-5xl leading-[2] text-[#0f2a5c]"
            >
              <span className="select-none text-[42px] leading-none text-[#059669]">﴿</span>
              <span ref={exmWordRef}>
                {!exmInfo ? (
                  '…'
                ) : !exmMatch ? (
                  exmLoading ? '…' : exmInfo.t
                ) : (
                  (() => {
                    const hit = findLetterHit(exmMatch.t, exmInfo.L, exmInfo.m, exmInfo.pos, exmInfo.re);
                    if (!hit) return exmMatch.t;
                    return (
                      <>
                        {hit[0] > 0 && exmMatch.t.slice(0, hit[0])}
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            playIsolatedFromModal();
                          }}
                          onKeyDown={(ev) => {
                            if (ev.key === 'Enter' || ev.key === ' ') {
                              ev.preventDefault();
                              playIsolatedFromModal();
                            }
                          }}
                          className="exm-hit cursor-pointer text-[#b45309] transition active:opacity-75"
                        >
                          {exmMatch.t.slice(hit[0], hit[1])}
                        </span>
                        {hit[1] < exmMatch.t.length && exmMatch.t.slice(hit[1])}
                      </>
                    );
                  })()
                )}
              </span>
              <span className="select-none text-[42px] leading-none text-[#059669]">﴾</span>
              <button
                type="button"
                aria-label={exmInfo?.t || ''}
                onClick={playIsolatedFromModal}
                style={ringStyle}
                className="exm-ring-anim absolute z-[2] cursor-pointer rounded-full border-[3px] border-[#f59e0b] bg-[rgba(251,191,36,0.18)] p-0 shadow-[0_0_0_4px_rgba(245,158,11,0.22)] transition active:scale-[0.95]"
              />
            </div>

            <div dir="rtl" className="mb-1 min-h-[32px] text-[22px] leading-[1.7] font-extrabold text-[#1e40af]">
              <KurdishRichText tokens={exmKurdish} />
            </div>

            <div className="mb-2 min-h-[20px] text-[13px] font-bold text-[#5b6f95]">
              {exmMatch ? `${T('ئایەتی', lang)} ${exmMatch.k}` : ''}
            </div>

            <div className="mb-3 min-h-[22px] text-[13px] font-extrabold text-[#047857]">{exmStatus}</div>

            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                disabled={exmLoading || !exmMatch}
                onClick={async () => {
                  if (!exmMatch) return;
                  const tok = nextAudioToken();
                  setExmStatus(`🔊 ${T('گوێ بگرە…', lang)}`);
                  const ok = await playQuranWordAudio({
                    wordKey: exmMatch.k,
                    position: exmMatch.p,
                    wordText: exmMatch.t,
                    wbwUrl: exmMatch.u,
                    reciterId: reciter,
                    token: tok,
                    rate: 1,
                  });
                  if (tok === getAudioToken()) {
                    setExmStatus(ok ? '' : T('دەنگی قاری بۆ ئەم وشەیە بارنەبوو - جارێکی تر هەوڵ بدەرەوە', lang));
                  }
                }}
                className="min-h-[44px] cursor-pointer rounded-full border-0 bg-[#10b981] px-[18px] py-2 text-sm font-extrabold text-white shadow-[0_4px_12px_rgba(16,185,129,0.35)] disabled:opacity-50"
              >
                {T('🔊 دووبارە گوێ بگرە', lang)}
              </button>
              <button
                type="button"
                disabled={exmLoading || !exmMatch}
                onClick={async () => {
                  if (!exmMatch) return;
                  const tok = nextAudioToken();
                  setExmStatus(`🐢 ${T('گوێ بگرە…', lang)}`);
                  const ok = await playQuranWordAudio({
                    wordKey: exmMatch.k,
                    position: exmMatch.p,
                    wordText: exmMatch.t,
                    wbwUrl: exmMatch.u,
                    reciterId: reciter,
                    token: tok,
                    rate: 0.65,
                  });
                  if (tok === getAudioToken()) {
                    setExmStatus(ok ? '' : T('دەنگی قاری بۆ ئەم وشەیە بارنەبوو - جارێکی تر هەوڵ بدەرەوە', lang));
                  }
                }}
                className="min-h-[44px] cursor-pointer rounded-full border-0 bg-[#e0f2fe] px-[18px] py-2 text-sm font-extrabold text-[#075985] disabled:opacity-50"
              >
                {T('🐢 هێواش', lang)}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
