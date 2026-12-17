import React from 'react';
import type { Lang, SurahChapter } from '../types/quran';
import { T } from '../utils/i18n';

interface SettingsMenuDrawerProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  chaps: SurahChapter[];
  reciter: number;
}

export const SettingsMenuDrawer: React.FC<SettingsMenuDrawerProps> = ({
  open,
  onClose,
  lang,
  onChangeLang,
}) => {
  if (!open) return null;

  return (
    <div
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[1050] flex items-end justify-center bg-[rgba(10,30,90,0.55)] backdrop-blur-xs sm:items-center"
    >
      <div className="drawer-anim max-h-[88dvh] w-full max-w-[520px] overflow-y-auto rounded-t-[28px] bg-[#eff6ff] p-5 shadow-2xl sm:rounded-[28px]">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="m-0 text-xl font-extrabold text-[var(--ink)]">{T('مینو', lang)}</h2>
          <button
            type="button"
            onClick={onClose}
            className="grid h-[44px] w-[44px] cursor-pointer place-items-center rounded-full border-0 bg-white text-lg font-extrabold text-[var(--ink)] shadow"
            aria-label={T('داخستن', lang)}
          >
            ✕
          </button>
        </div>

        {/* Language Toggle */}
        <div className="mb-2 flex items-center gap-2 font-extrabold text-[#1e40af]">
          <span>🌐</span>
          <span>{T('زمان', lang)}</span>
        </div>
        <div className="mb-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onChangeLang('so')}
            className={`flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 text-sm font-extrabold ${
              lang === 'so' ? 'border-[var(--em)] bg-[#d1fae5] text-[#065f46]' : 'border-[#bfdbfe] bg-white text-[var(--ink)]'
            }`}
          >
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#1e40af] text-xs text-white">س</span>
            سۆرانی
          </button>
          <button
            type="button"
            onClick={() => onChangeLang('bd')}
            className={`flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 text-sm font-extrabold ${
              lang === 'bd' ? 'border-[var(--em)] bg-[#d1fae5] text-[#065f46]' : 'border-[#bfdbfe] bg-white text-[var(--ink)]'
            }`}
          >
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#059669] text-xs text-white">ب</span>
            بادینی
          </button>
        </div>

        {/* Contact & Review */}
        <div className="mt-3 mb-2 flex items-center gap-2 font-extrabold text-[#1e40af]">
          <span>💬</span>
          <span>{T('پەیوەندی', lang)}</span>
        </div>
        <a
          href="https://t.me/osamanzeermustafa"
          target="_blank"
          rel="noopener noreferrer"
          className="mb-3 flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#229ED9] p-3 text-sm font-extrabold text-white no-underline"
        >
          <svg viewBox="0 0 24 24" className="h-6 w-6 flex-none fill-white" aria-hidden="true">
            <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
          </svg>
          <span>{T('پەیوەندیمان پێوە بکە لە تێلێگرام', lang)}</span>
        </a>

        <div className="rounded-2xl border border-slate-200 bg-white p-3 text-center text-xs font-extrabold text-[var(--mut)]">
          <div>{T('پێداچوونەوە', lang)}: Armanj Kamal Mustafa</div>
        </div>
      </div>
    </div>
  );
};
