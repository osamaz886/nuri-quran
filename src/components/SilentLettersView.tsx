import React, { useEffect, useState } from 'react';
import { QURAN_API, SILENT_RULES } from '../data/quranData';
import type { Lang, QuranWord } from '../types/quran';
import {
  fetchAyahAudioTiming,
  getAudioToken,
  nextAudioToken,
  playAyahAudio,
  playQuranWordAudio,
  unlockAudio,
} from '../utils/audioEngine';
import { T } from '../utils/i18n';
import { splitWordTokens, stripArabic } from '../utils/kurdishPhonetics';
import { fetchCachedJson, toKurdishNum } from '../utils/storage';

interface SilentContext {
  k: number;
  n: number;
  pre: string;
  post: string;
  words: QuranWord[];
}

const silentContextCache: Record<number, SilentContext | null> = {};

async function loadSilentContext(idx: number): Promise<SilentContext | null> {
  if (silentContextCache[idx] !== undefined) return silentContextCache[idx];
  const rule = SILENT_RULES[idx];
  try {
    const data = await fetchCachedJson<{ verse?: { words?: QuranWord[] } }>(
      `${QURAN_API}/verses/by_key/${rule.s}:${rule.a}?words=true&word_fields=text_uthmani`
    );
    const words = (data.verse?.words || []).filter((w) => w.char_type_name === 'word');
    const texts = words.map((w) => w.text_uthmani || w.text || '');
    const targetBare = stripArabic(rule.t);
    let k = texts.findIndex((t) => stripArabic(t) === targetBare);
    if (k < 0) k = texts.findIndex((t) => stripArabic(t).includes(targetBare));
    if (k < 0) throw new Error('missing');
    silentContextCache[idx] = {
      k,
      n: words.length,
      pre: texts[k - 1] || '',
      post: texts[k + 1] || '',
      words,
    };
    return silentContextCache[idx];
  } catch {
    silentContextCache[idx] = null;
    return null;
  }
}

interface SilentLettersViewProps {
  reciter: number;
  lang: Lang;
  onToast: (msg: string) => void;
  active: boolean;
}

export const SilentLettersView: React.FC<SilentLettersViewProps> = ({
  reciter,
  lang,
  onToast,
  active,
}) => {
  const [contexts, setContexts] = useState<Record<number, SilentContext | null>>({});
  const quizIndices = SILENT_RULES.map((r, idx) => (r.q ? idx : -1)).filter((i) => i >= 0);
  const [quizIdx, setQuizIdx] = useState<number>(quizIndices[0] || 0);
  const [guesses, setGuesses] = useState<Record<number, 'good' | 'bad'>>({});
  const [quizMsg, setQuizMsg] = useState('');

  useEffect(() => {
    if (!active) return;
    SILENT_RULES.forEach((_, idx) => {
      loadSilentContext(idx).then((ctx) => {
        setContexts((prev) => ({ ...prev, [idx]: ctx }));
      });
    });
  }, [active]);

  const playRuleAudio = async (idx: number, slow: boolean, singleWordOnly: boolean) => {
    unlockAudio();
    const tok = nextAudioToken();
    const rule = SILENT_RULES[idx];
    const rate = slow ? 0.75 : 1;
    try {
      const ctx = await loadSilentContext(idx);
      if (!ctx || tok !== getAudioToken()) throw new Error('noctx');
      if (singleWordOnly) {
        const ok = await playQuranWordAudio({
          wordIdx: ctx.k,
          surah: rule.s,
          ayah: rule.a,
          wordText: rule.t,
          words: ctx.words,
          wbwUrl: ctx.words[ctx.k]?.audio_url,
          reciterId: reciter,
          token: tok,
          rate,
        });
        if (!ok && tok === getAudioToken()) throw new Error('fail');
        return;
      }
      const from = Math.max(0, ctx.k - 1);
      const to = Math.min(ctx.n - 1, ctx.k + 1);
      for (let i = from; i <= to; i++) {
        if (tok !== getAudioToken()) return;
        const ok = await playQuranWordAudio({
          wordIdx: i,
          surah: rule.s,
          ayah: rule.a,
          wordText: ctx.words[i]?.text_uthmani || rule.t,
          words: ctx.words,
          wbwUrl: ctx.words[i]?.audio_url,
          reciterId: reciter,
          token: tok,
          rate,
        });
        if (!ok && tok === getAudioToken()) throw new Error('fail');
      }
    } catch {
      if (tok !== getAudioToken()) return;
      try {
        const timing = await fetchAyahAudioTiming(reciter, rule.s, rule.a);
        const ok = await playAyahAudio(timing, tok, rate);
        if (!ok && tok === getAudioToken()) onToast(T('بۆ ئەم دەنگە ئینتەرنێت پێویستە', lang));
      } catch {
        if (tok === getAudioToken()) onToast(T('بۆ ئەم دەنگە ئینتەرنێت پێویستە', lang));
      }
    }
  };

  const nextQuiz = () => {
    let pick = quizIdx;
    if (quizIndices.length > 1) {
      do {
        pick = quizIndices[Math.floor(Math.random() * quizIndices.length)];
      } while (pick === quizIdx);
    }
    setQuizIdx(pick);
    setGuesses({});
    setQuizMsg('');
  };

  const quizRule = SILENT_RULES[quizIdx];
  const quizTokens = splitWordTokens(quizRule.t);
  const quizCtx = contexts[quizIdx];

  return (
    <section id="v-silent">
      <div className="mb-3 rounded-2xl bg-[#fff7ed] px-3.5 py-2.5 text-[13px] leading-[1.9] font-semibold text-[#7c2d12]">
        {T(
          'پیتی خۆڵەمێشی لە قورئاندا دەنووسرێت، بەڵام ناخوێنرێتەوە. هەر کارتێک تەنها ٣ وشەی تێدایە: وشەی پێشوو، وشەکە (لە ناوەڕاست)، و وشەی دواتر. یەکەم جار گوێ بگرە، پاشان بخوێنەوە.',
          lang
        )}
      </div>

      {SILENT_RULES.map((rule, idx) => {
        const tokens = splitWordTokens(rule.t);
        const ctx = contexts[idx];
        return (
          <div
            key={rule.h}
            style={{ borderRightColor: rule.c }}
            className="mb-3 rounded-[22px] border-r-8 bg-[var(--card)] p-4 shadow-[0_6px_18px_rgba(10,30,90,0.16)]"
          >
            <h3 className="m-0 mb-1 text-[17px] font-extrabold" style={{ color: rule.c }}>
              {toKurdishNum(idx + 1)}. {T(rule.h, lang)}
            </h3>
            <p className="m-0 mb-1.5 text-sm leading-[1.9] font-semibold">{T(rule.w, lang)}</p>

            <div dir="rtl" className="my-1.5 flex flex-wrap items-center justify-center gap-2.5 leading-[1.9]">
              <span className="ar min-w-[10px] text-[28px] text-slate-400">{ctx?.pre || ''}</span>
              <span className="ar rounded-[14px] bg-[#eff6ff] px-3 text-[44px] text-[var(--ink)] sm:text-5xl">
                {tokens.map((tok, ti) =>
                  rule.sil.includes(ti) ? (
                    <span key={ti} className="rounded-lg bg-[#eef2f7] text-slate-400">
                      {tok}
                    </span>
                  ) : (
                    <React.Fragment key={ti}>{tok}</React.Fragment>
                  )
                )}
              </span>
              <span className="ar min-w-[10px] text-[28px] text-slate-400">{ctx?.post || ''}</span>
            </div>

            {rule.r && (
              <div className="my-1 mb-2 text-center font-extrabold text-[var(--g1)]">
                {rule.sil.length > 0 ? `${T('دەخوێنرێتەوە:', lang)} ` : ''}
                {rule.r}
              </div>
            )}

            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => playRuleAudio(idx, false, false)}
                className="min-h-[44px] cursor-pointer rounded-full border-0 bg-[#d1fae5] px-4 py-2 text-sm font-extrabold text-[#047857]"
              >
                🔊 {T('٣ وشەکە', lang)}
              </button>
              <button
                type="button"
                onClick={() => playRuleAudio(idx, false, true)}
                className="min-h-[44px] cursor-pointer rounded-full border-0 bg-[#d1fae5] px-4 py-2 text-sm font-extrabold text-[#047857]"
              >
                🔈 {T('تەنها ئەم وشەیە', lang)}
              </button>
              <button
                type="button"
                onClick={() => playRuleAudio(idx, true, false)}
                className="min-h-[44px] cursor-pointer rounded-full border-0 bg-[#e0f2fe] px-4 py-2 text-sm font-extrabold text-[#075985]"
              >
                🐢 {T('هێواش', lang)}
              </button>
            </div>
          </div>
        );
      })}

      {/* Silent Letters Mini Quiz */}
      <div className="mb-3 rounded-[22px] border border-slate-200 bg-[var(--card)] p-4 text-center shadow">
        <h3 className="m-0 mb-1 text-lg font-extrabold text-[var(--g1)]">
          {T('خۆت تاقی بکەرەوە', lang)}
        </h3>
        <p className="m-0 mb-2 text-sm font-bold text-[var(--mut)]">
          {T('پیتێک دابگرە کە ناخوێنرێتەوە.', lang)}
        </p>

        <div className="my-2 flex flex-wrap items-center justify-center gap-2">
          <span className="ar text-2xl text-slate-400">{quizCtx?.pre || ''}</span>
          <div className="flex flex-wrap justify-center gap-1.5 rounded-2xl bg-[#eff6ff] px-3 py-2">
            {quizTokens.map((tok, ti) => {
              const st = guesses[ti];
              return (
                <button
                  key={ti}
                  type="button"
                  onClick={() => {
                    const isSilent = quizRule.sil.includes(ti);
                    setGuesses((prev) => ({ ...prev, [ti]: isSilent ? 'good' : 'bad' }));
                    setQuizMsg(
                      isSilent
                        ? `✓ ${T('ئافەرین! ئەم پیتە ناخوێنرێتەوە.', lang)}`
                        : T('نەخێر، دووبارە هەوڵ بدەرەوە.', lang)
                    );
                  }}
                  className={`ar min-h-[52px] min-w-[44px] cursor-pointer rounded-xl border-2 px-2.5 text-4xl transition ${
                    st === 'good'
                      ? 'border-emerald-500 bg-emerald-100 text-emerald-900'
                      : st === 'bad'
                        ? 'border-rose-400 bg-rose-50 text-rose-800'
                        : 'border-slate-200 bg-white text-[var(--ink)]'
                  }`}
                >
                  {tok}
                </button>
              );
            })}
          </div>
          <span className="ar text-2xl text-slate-400">{quizCtx?.post || ''}</span>
        </div>

        {quizMsg && <div className="my-2 text-sm font-extrabold text-[var(--ink)]">{quizMsg}</div>}

        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => playRuleAudio(quizIdx, false, true)}
            className="min-h-[44px] cursor-pointer rounded-full border-0 bg-[#1e40af] px-4 py-2 text-sm font-extrabold text-white"
          >
            🔊 {T('تەنها ئەم وشەیە', lang)}
          </button>
          <button
            type="button"
            onClick={nextQuiz}
            className="min-h-[44px] cursor-pointer rounded-full border-0 bg-[#d1fae5] px-4 py-2 text-sm font-extrabold text-[#047857]"
          >
            {T('وشەی دواتر', lang)} ←
          </button>
        </div>
      </div>
    </section>
  );
};
