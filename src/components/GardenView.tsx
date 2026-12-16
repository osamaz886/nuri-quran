import React from 'react';
import { GARDEN_FLOWERS } from '../data/quranData';
import type { Lang, StreakData } from '../types/quran';
import { T } from '../utils/i18n';
import { toKurdishNum } from '../utils/storage';

interface GardenViewProps {
  done: Record<string, number>;
  streak: StreakData;
  lang: Lang;
  onResetProgress: () => void;
}

export const GardenView: React.FC<GardenViewProps> = ({ done, streak, lang, onResetProgress }) => {
  const keys = Object.keys(done);
  const count = keys.length;

  return (
    <section>
      <div className="mb-3.5 rounded-[24px] bg-[var(--card)] p-5 text-center shadow-[0_10px_30px_rgba(10,30,90,0.22)]">
        <h2 className="m-0 mb-1 text-xl font-extrabold">{T('باخچەکەم', lang)}</h2>
        <div className="font-extrabold text-[var(--mut)]">
          {count > 0
            ? `${toKurdishNum(count)}${T(' ئایەت گەشەی کرد', lang)} 🌟`
            : T('ئایەتێک تەواو بکە بۆ چاندنی یەکەم تۆو', lang)}
        </div>

        <div className="my-4 grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-[#eff6ff] p-3">
            <div className="text-2xl font-extrabold text-[#1e40af]">{toKurdishNum(streak.n || 0)}</div>
            <div className="text-xs font-bold text-[var(--mut)]">{T('ڕۆژ لەسەریەک', lang)}</div>
          </div>
          <div className="rounded-2xl bg-[#ecfdf5] p-3">
            <div className="text-2xl font-extrabold text-[#047857]">{toKurdishNum(count)}</div>
            <div className="text-xs font-bold text-[var(--mut)]">{T('ئایەتی تەواوکراو', lang)}</div>
          </div>
          <div className="rounded-2xl bg-[#fff7ed] p-3">
            <div className="text-2xl font-extrabold text-[#b45309]">٦٢٣٦</div>
            <div className="text-xs font-bold text-[var(--mut)]">{T('لە قورئان', lang)}</div>
          </div>
        </div>

        {count > 0 && (
          <div className="mt-3 flex flex-wrap justify-center gap-2 rounded-2xl bg-[#f0fdf4] p-4 text-3xl">
            {keys.slice(0, 60).map((k, idx) => (
              <span key={k} title={k}>
                {GARDEN_FLOWERS[idx % GARDEN_FLOWERS.length]}
              </span>
            ))}
          </div>
        )}

        {count > 0 && (
          <button
            type="button"
            onClick={onResetProgress}
            className="mt-4 min-h-[44px] cursor-pointer rounded-full border border-rose-200 bg-rose-50 px-5 py-2 text-sm font-extrabold text-rose-800"
          >
            {T('سڕینەوەی پێشکەوتن', lang)}
          </button>
        )}
      </div>
    </section>
  );
};
