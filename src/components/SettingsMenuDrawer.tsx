import React, { useEffect, useState } from 'react';
import { QURAN_API } from '../data/quranData';
import type { Lang, SurahChapter } from '../types/quran';
import { fetchAyahAudioTiming } from '../utils/audioEngine';
import { T } from '../utils/i18n';
import { fetchCachedJson, store, toKurdishNum } from '../utils/storage';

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
  chaps,
  reciter,
}) => {
  const [textCacheStatus, setTextCacheStatus] = useState('');
  const [audioTarget, setAudioTarget] = useState('short');
  const [audioCacheStatus, setAudioCacheStatus] = useState('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!chaps.length) return;
    const offv = store.get<Record<number, number>>('offv', {});
    const cachedCount = chaps.reduce((sum, c) => sum + (offv[c.id] ? c.verses_count : 0), 0);
    const totalCount = chaps.reduce((sum, c) => sum + c.verses_count, 0);
    if (totalCount > 0 && cachedCount >= totalCount) {
      setTextCacheStatus(T('هەموو ئایەتەکان داگیراون.', lang));
    }
  }, [chaps, lang]);

  if (!open) return null;

  const downloadOfflineText = async () => {
    if (!chaps.length || !navigator.onLine) {
      setTextCacheStatus(T('ئینتەرنێتەکەت بپشکنە و دووبارە هەوڵ بدەرەوە.', lang));
      return;
    }
    const offv = store.get<Record<number, number>>('offv', {});
    let count = 0;
    for (const c of chaps) {
      if (offv[c.id]) {
        count += c.verses_count;
        continue;
      }
      setTextCacheStatus(`${T('داگیراوە', lang)}: ${toKurdishNum(count)} / ٦٢٣٦`);
      try {
        await fetchCachedJson(`${QURAN_API}/verses/by_chapter/${c.id}?fields=text_uthmani&per_page=300`);
        offv[c.id] = 1;
        store.set('offv', offv);
        count += c.verses_count;
      } catch {
        setTextCacheStatus(T('ئینتەرنێتەکەت بپشکنە و دووبارە هەوڵ بدەرەوە.', lang));
        return;
      }
    }
    setTextCacheStatus(T('هەموو ئایەتەکان داگیراون.', lang));
  };

  const downloadOfflineAudio = async () => {
    if (downloading) return;
    if (!chaps.length || !navigator.onLine) {
      setAudioCacheStatus(T('ئینتەرنێتەکەت بپشکنە و دووبارە هەوڵ بدەرەوە.', lang));
      return;
    }
    if (!('caches' in window)) {
      setAudioCacheStatus('Cache API بەردەست نییە');
      return;
    }
    const list =
      audioTarget === 'all'
        ? chaps
        : audioTarget === 'short'
          ? chaps.filter((c) => c.id >= 93)
          : chaps.filter((c) => c.id === Number(audioTarget));

    const total = list.reduce((acc, c) => acc + c.verses_count, 0);
    const offa = store.get<Record<string, number>>('offa2', {});
    let doneCount = 0;
    let totalMb = 0;
    setDownloading(true);
    const fmtMb = (n: number) => toKurdishNum((Math.round(n * 10) / 10).toFixed(1));

    try {
      const cache = await caches.open('noori-audio-v1');
      for (const chap of list) {
        const key = `${reciter}:${chap.id}`;
        if (offa[key]) {
          doneCount += chap.verses_count;
          totalMb += Number(offa[key]) || 0;
          setAudioCacheStatus(`${T('داگیراوە', lang)}: ${toKurdishNum(doneCount)} / ${toKurdishNum(total)} — ${fmtMb(totalMb)} MB`);
          continue;
        }
        let chapMb = 0;
        for (let a = 1; a <= chap.verses_count; a += 3) {
          await Promise.all(
            [a, a + 1, a + 2]
              .filter((x) => x <= chap.verses_count)
              .map(async (x) => {
                const timing = await fetchAyahAudioTiming(reciter, chap.id, x);
                if (await caches.match(timing.url, { ignoreVary: true })) return;
                const res = await fetch(timing.url);
                if (!res.ok) throw new Error('fetch');
                const copy = res.clone();
                const ab = await res.arrayBuffer();
                if (!ab.byteLength) throw new Error('empty');
                await cache.put(timing.url, copy);
                chapMb += ab.byteLength / 1048576;
              })
          );
          setAudioCacheStatus(
            `${T('داگیراوە', lang)}: ${toKurdishNum(doneCount + Math.min(a + 2, chap.verses_count))} / ${toKurdishNum(total)} — ${fmtMb(totalMb + chapMb)} MB`
          );
        }
        offa[key] = Math.max(chapMb, 0.01);
        store.set('offa2', offa);
        doneCount += chap.verses_count;
        totalMb += chapMb;
      }
      setAudioCacheStatus(`${T('هەموو ئایەتەکان داگیراون.', lang)} (${fmtMb(totalMb)} MB)`);
    } catch {
      setAudioCacheStatus(T('ئینتەرنێتەکەت بپشکنە و دووبارە هەوڵ بدەرەوە.', lang));
    }
    setDownloading(false);
  };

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

        {/* Offline Text */}
        <button
          type="button"
          onClick={downloadOfflineText}
          className="mb-2 flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl border-2 border-[#bfdbfe] bg-white p-3 text-sm font-extrabold text-[var(--ink)]"
        >
          <span>📶</span>
          <span>{T('داگرتنی هەموو ئایەتەکان بۆ بێ ئینتەرنێت', lang)}</span>
        </button>
        {textCacheStatus && (
          <div className="mb-3 text-center text-xs font-bold text-[var(--mut)]">{textCacheStatus}</div>
        )}

        {/* Offline Audio */}
        <div className="mt-3 mb-2 flex items-center gap-2 font-extrabold text-[#1e40af]">
          <span>🎧</span>
          <span>{T('دەنگ بۆ بێ ئینتەرنێت', lang)}</span>
        </div>
        <select
          value={audioTarget}
          onChange={(e) => setAudioTarget(e.target.value)}
          className="mb-2 min-h-[46px] w-full rounded-2xl border-2 border-[#bfdbfe] bg-white px-3 py-2 text-sm font-extrabold text-[var(--ink)]"
        >
          <option value="short">{T('سورەتە کورتەکان (٩٣–١١٤)', lang)}</option>
          <option value="all">{T('هەموو قورئان (گەورەیە)', lang)}</option>
          {chaps.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.id}. {c.name_arabic}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={downloadOfflineAudio}
          className="mb-2 flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2.5 rounded-2xl border-2 border-[#bfdbfe] bg-white p-3 text-sm font-extrabold text-[var(--ink)]"
        >
          <span>🎧</span>
          <span>{T('داگرتنی دەنگ', lang)}</span>
        </button>
        {audioCacheStatus && (
          <div className="mb-3 text-center text-xs font-bold text-[var(--mut)]">{audioCacheStatus}</div>
        )}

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
