import React, { useMemo, useState } from 'react';
import type { Lang, SurahChapter } from '../types/quran';
import { T } from '../utils/i18n';
import { toKurdishNum } from '../utils/storage';

interface HomeViewProps {
  chaps: SurahChapter[];
  loading: boolean;
  error: boolean;
  done: Record<string, number>;
  lang: Lang;
  onOpenSurah: (surahId: number) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  chaps,
  loading,
  error,
  done,
  lang,
  onOpenSurah,
}) => {
  const [query, setQuery] = useState('');

  // Beginner order: الفاتحة, then the very short surahs (114 → 93), then the rest in normal order
  const ordered = useMemo(() => {
    const rank = (id: number) => (id === 1 ? 0 : id >= 93 ? 1 + (114 - id) : 100 + id);
    return [...chaps].sort((x, y) => rank(x.id) - rank(y.id));
  }, [chaps]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ordered;
    return ordered.filter(
      (c) =>
        String(c.id).includes(q) ||
        c.name_arabic.includes(q) ||
        c.name_simple.toLowerCase().includes(q)
    );
  }, [ordered, query]);

  return (
    <section>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={T('گەڕان بۆ سورەت…', lang)}
        className="mb-3 w-full rounded-full border-0 bg-white px-4 py-3 text-base font-bold text-[var(--ink)] shadow-sm outline-none"
      />

      {loading ? (
        <div className="rounded-[22px] bg-[var(--card)] p-6 text-center font-bold text-[var(--mut)] shadow">
          {T('چاوەڕێ بکە…', lang)}
        </div>
      ) : error ? (
        <div className="rounded-[22px] bg-[var(--card)] p-6 text-center font-bold text-rose-700 shadow">
          {T('سورەتەکان بارنەبوون. ئینتەرنێتەکەت بپشکنە.', lang)}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {filtered.map((chap) => {
            let count = 0;
            for (let v = 1; v <= chap.verses_count; v++) {
              if (done[`${chap.id}:${v}`]) count++;
            }
            const pct = Math.min(100, (count / chap.verses_count) * 100);
            return (
              <button
                key={chap.id}
                type="button"
                onClick={() => onOpenSurah(chap.id)}
                className="flex min-h-[72px] w-full cursor-pointer items-center justify-between gap-3 rounded-[20px] border-0 bg-[var(--card)] px-4 py-3 text-right shadow-[0_4px_14px_rgba(10,30,90,0.14)] transition active:scale-[0.98]"
              >
                <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-[#dbeafe] text-sm font-extrabold text-[#1e40af]">
                  {toKurdishNum(chap.id)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="ar-name min-w-0 py-1 text-xl leading-[2.4] text-[var(--ink)]">{chap.name_arabic}</span>
                    <span className="text-xs font-extrabold text-[var(--mut)]">
                      {toKurdishNum(count)}/{toKurdishNum(chap.verses_count)}
                    </span>
                  </div>
                  {chap.id === 9 && (
                    <div className="mt-1">
                      <small className="inline-block rounded-lg bg-[#fef3c7] px-2 py-0.5 font-extrabold text-[#92400e]">
                        {T('بێ بەسمەلە - تەنها سورەت', lang)}
                      </small>
                    </div>
                  )}
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#dbeafe]">
                    <i
                      className="block h-full bg-[var(--em)] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
