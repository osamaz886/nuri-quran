import React, { useEffect, useState } from 'react';
import type { Lang, SurahChapter } from '../types/quran';
import { T } from '../utils/i18n';

// Chrome on Android fires this once; keep it so the install button works whenever the menu opens
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
let deferredInstallPrompt: InstallPromptEvent | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as InstallPromptEvent;
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
  });
}

const isIOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);
const isStandalone =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true);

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
  const [canInstall, setCanInstall] = useState(Boolean(deferredInstallPrompt));
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCanInstall(Boolean(deferredInstallPrompt));
    const onPrompt = () => setCanInstall(true);
    const onInstalled = () => setCanInstall(false);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [open]);

  const installNow = async () => {
    const ev = deferredInstallPrompt;
    if (!ev) return;
    try {
      await ev.prompt();
      await ev.userChoice;
    } catch {
      // ignore
    }
    deferredInstallPrompt = null;
    setCanInstall(false);
  };

  const shareApp = async () => {
    const url = window.location.origin;
    const title = 'نووری قورئان';
    const text = T('ئەپی نووری قورئان - فێربوونی قورئان بە ئاسانی', lang);
    try {
      if (navigator.share) {
        await navigator.share({ title, text, url });
        return;
      }
    } catch {
      // user closed the share sheet: nothing to do
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt(title, url);
    }
  };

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

        {/* Install on home screen */}
        {!isStandalone && (
          <>
            <div className="mt-3 mb-2 flex items-center gap-2 font-extrabold text-[#1e40af]">
              <span>📲</span>
              <span>{T('دامەزراندن لەسەر شاشەی مۆبایل', lang)}</span>
            </div>

            {canInstall && (
              <button
                type="button"
                onClick={installNow}
                className="mb-2 min-h-[48px] w-full cursor-pointer rounded-2xl border-0 bg-[var(--em)] p-3 text-sm font-extrabold text-white"
              >
                {T('دامەزراندنی ئەپەکە', lang)}
              </button>
            )}

            <details
              open={!isIOS}
              className="mb-2 rounded-2xl border border-slate-200 bg-white p-3 text-sm font-bold leading-[1.9] text-[var(--ink)]"
            >
              <summary className="cursor-pointer font-extrabold">🤖 {T('ئەندرۆید (Chrome)', lang)}</summary>
              <ol className="mt-2 mr-5 list-decimal p-0">
                <li>{T('ئەم لینکە لە Chrome بکەرەوە.', lang)}</li>
                <li>{T('دوگمەی ⋮ (سێ نوقتە، لای سەرەوە) دابگرە.', lang)}</li>
                <li>
                  {T('هەڵبژێرە', lang)}: <b>Install app</b> {T('یان', lang)} <b>Add to Home screen</b>
                </li>
                <li>
                  <b>Install</b> {T('یان', lang)} <b>Add</b> {T('دابگرە.', lang)}
                </li>
                <li>{T('ئایکۆنی ئەپەکە دەکەوێتە سەر شاشەی مۆبایلەکەت.', lang)}</li>
              </ol>
            </details>

            <details
              open={isIOS}
              className="mb-3 rounded-2xl border border-slate-200 bg-white p-3 text-sm font-bold leading-[1.9] text-[var(--ink)]"
            >
              <summary className="cursor-pointer font-extrabold">🍎 {T('ئایفۆن (Safari)', lang)}</summary>
              <ol className="mt-2 mr-5 list-decimal p-0">
                <li>{T('ئەم لینکە لە Safari بکەرەوە.', lang)}</li>
                <li>{T('دوگمەی Share (چوارگۆشەی تیرەکەی) دابگرە.', lang)}</li>
                <li>
                  <b>Add to Home Screen</b> {T('هەڵبژێرە.', lang)}
                </li>
                <li>
                  <b>Add</b> {T('دابگرە.', lang)}
                </li>
              </ol>
            </details>
          </>
        )}

        {/* Share the app */}
        <button
          type="button"
          onClick={shareApp}
          className="mb-3 flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl border-0 bg-[var(--em)] p-3 text-sm font-extrabold text-white"
        >
          <svg viewBox="0 0 24 24" className="h-6 w-6 flex-none fill-none stroke-white stroke-2" aria-hidden="true">
            <circle cx="18" cy="5" r="3" />
            <circle cx="6" cy="12" r="3" />
            <circle cx="18" cy="19" r="3" />
            <path d="M8.6 10.5l6.8-4M8.6 13.5l6.8 4" strokeLinecap="round" />
          </svg>
          <span>{copied ? T('لینکەکە کۆپی کرا', lang) : T('ئەپەکە شێر بکە', lang)}</span>
        </button>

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
