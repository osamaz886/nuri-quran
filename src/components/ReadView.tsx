import React, { useEffect, useRef, useState } from 'react';
import { QURAN_API } from '../data/quranData';
import type { Lang, SurahChapter } from '../types/quran';
import { T } from '../utils/i18n';
import { fetchCachedJson, toKurdishNum } from '../utils/storage';

interface ReadViewProps {
  chaps: SurahChapter[];
  lang: Lang;
  active: boolean;
  onJumpToPractice: (surahId: number, ayahNum: number, scrollY: number) => void;
  restoreScrollPos?: { s: number; a: number } | null;
}

interface VerseItem {
  verse_key: string;
  text_uthmani: string;
}

export const ReadView: React.FC<ReadViewProps> = ({
  chaps,
  lang,
  active,
  onJumpToPractice,
  restoreScrollPos,
}) => {
  const [selected, setSelected] = useState<string>('0');
  const [blocks, setBlocks] = useState<{ chap: SurahChapter; verses: VerseItem[] }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active || !chaps.length) return;
    let cancelled = false;
    setLoading(true);
    setError(false);

    const targets = selected === 'all' ? chaps.filter((c) => c.id >= 93) : [chaps[Number(selected)]].filter(Boolean);
    Promise.all(
      targets.map(async (chap) => {
        const res = await fetchCachedJson<{ verses: VerseItem[] }>(
          `${QURAN_API}/verses/by_chapter/${chap.id}?fields=text_uthmani&per_page=300`
        );
        return { chap, verses: res.verses || [] };
      })
    )
      .then((res) => {
        if (!cancelled) {
          setBlocks(res);
          setLoading(false);
        }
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
  }, [active, chaps, selected]);

  useEffect(() => {
    if (restoreScrollPos && !loading && containerRef.current) {
      const el = containerRef.current.querySelector(
        `[data-s="${restoreScrollPos.s}"][data-a="${restoreScrollPos.a}"]`
      );
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [restoreScrollPos, loading]);

  return (
    <section>
      <select
        value={selected}
        onChange={(e) => setSelected(e.target.value)}
        aria-label={T('سورەتە کورتەکان', lang)}
        className="mb-3 min-h-[46px] w-full rounded-full border-0 bg-white px-4 py-2.5 text-sm font-bold text-[#0f2a5c] shadow-sm outline-none"
      >
        <option value="all">{T('سورەتە کورتەکان — هەمووی', lang)}</option>
        {chaps.map((c) => (
          <option key={c.id} value={String(c.id - 1)}>
            {toKurdishNum(c.id)}. {c.name_arabic} ({c.name_simple})
          </option>
        ))}
      </select>

      <div className="mb-3.5 rounded-[24px] bg-[var(--card)] p-5 shadow-[0_10px_30px_rgba(10,30,90,0.22)]">
        <div
          id="rd"
          ref={containerRef}
          className="ar text-justify text-[28px] leading-[2.4] [text-align-last:center] sm:text-[32px]"
        >
          {loading ? (
            <div className="nt py-6 text-center text-base font-bold text-[var(--mut)]">
              {T('چاوەڕێ بکە…', lang)}
            </div>
          ) : error ? (
            <div className="nt py-6 text-center text-base font-bold text-rose-700">
              {T('بارنەبوو. ئینتەرنێتەکەت بپشکنە.', lang)}
            </div>
          ) : (
            blocks.map(({ chap, verses }) => {
              const hasBasmala = (verses[0]?.text_uthmani || '').replace(/\s/g, '').startsWith('بِسْمِاللَّهِ');
              return (
                <React.Fragment key={chap.id}>
                  {selected === 'all' && (
                    <b className="ar mt-4 mb-1 block text-center text-[32px] text-[var(--g1)]">
                      {chap.name_arabic}
                    </b>
                  )}
                  {chap.id === 9 ? (
                    <div
                      dir="rtl"
                      className="nt my-2 rounded-xl border border-[#f59e0b] bg-[#fef3c7] p-2 text-center text-[13px] font-extrabold text-[#92400e]"
                    >
                      ⚠️ ئەم سورەتە بەسمەلەی نییە - بە بَرَاءَةٌ دەست پێدەکات
                    </div>
                  ) : hasBasmala ? null : (
                    <div className="my-2 text-center text-[30px] leading-[2] text-[#1e40af]">
                      بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
                    </div>
                  )}

                  {verses.map((v, idx) => (
                    <span
                      key={v.verse_key}
                      data-s={chap.id}
                      data-a={idx + 1}
                      onClick={() => onJumpToPractice(chap.id, idx + 1, window.scrollY)}
                      className="cursor-pointer rounded-lg transition hover:bg-[#cffafe]"
                    >
                      {v.text_uthmani}{' '}
                      <b className="mk">
                        <i>{toKurdishNum(idx + 1)}</i>
                      </b>{' '}
                    </span>
                  ))}
                </React.Fragment>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
};
