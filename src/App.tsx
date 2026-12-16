import React, { useCallback, useEffect, useState } from 'react';
import { GardenView } from './components/GardenView';
import { GuideView } from './components/GuideView';
import { HomeView } from './components/HomeView';
import { LettersView } from './components/LettersView';
import { PracticeView } from './components/PracticeView';
import { ReadView } from './components/ReadView';
import { SettingsMenuDrawer } from './components/SettingsMenuDrawer';
import { SilentLettersView } from './components/SilentLettersView';
import { WritingBoardModal } from './components/WritingBoardModal';
import { QURAN_API } from './data/quranData';
import type { Lang, StreakData, SurahChapter, TabId } from './types/quran';
import { stopAllAudio } from './utils/audioEngine';
import { T } from './utils/i18n';
import { fetchCachedJson, store } from './utils/storage';

export default function App() {
  const [tab, setTab] = useState<TabId>('home');
  const [lang, setLang] = useState<Lang>(() => store.get<Lang>('lang', 'so'));
  const [title, setTitle] = useState('نووری قورئان');

  const [chaps, setChaps] = useState<SurahChapter[]>([]);
  const [chapsLoading, setChapsLoading] = useState(true);
  const [chapsError, setChapsError] = useState(false);

  const [surah, setSurah] = useState(1);
  const [ayah, setAyah] = useState(1);
  const [reciter, setReciter] = useState<number>(() => store.get<number>('rc', 12));
  const [li, setLi] = useState(0);

  const [done, setDone] = useState<Record<string, number>>(() => store.get<Record<string, number>>('done', {}));
  const [streak, setStreak] = useState<StreakData>(() => store.get<StreakData>('streak', { d: '', n: 0 }));

  const [menuOpen, setMenuOpen] = useState(false);
  const [wbOpen, setWbOpen] = useState(false);
  const [allLettersOpen, setAllLettersOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [fromRead, setFromRead] = useState<{ s: number; a: number; y: number } | null>(null);
  const [restorePos, setRestorePos] = useState<{ s: number; a: number } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(''), 2600);
    return () => clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    setChapsLoading(true);
    fetchCachedJson<{ chapters: SurahChapter[] }>(`${QURAN_API}/chapters?language=en`)
      .then((res) => {
        setChaps(res.chapters || []);
        setChapsLoading(false);
      })
      .catch(() => {
        setChapsError(true);
        setChapsLoading(false);
      });
  }, []);

  const updateTitleForTab = useCallback((nextTab: TabId, l: Lang) => {
    if (nextTab === 'home') setTitle('نووری قورئان');
    else if (nextTab === 'guide') setTitle(T('ڕێبەری قورئانخوێن', l));
    else if (nextTab === 'letters') setTitle(T('پیتەکانی قورئان', l));
    else if (nextTab === 'garden') setTitle(T('باخچەکەم', l));
    else if (nextTab === 'silent') setTitle(T('پیتە ناخوێنراوەکان', l));
    else if (nextTab === 'practice') setTitle(T('ڕاهێنان', l));
    else if (nextTab === 'read') setTitle(T('خوێندنەوە', l));
  }, []);

  const switchTab = useCallback(
    (nextTab: TabId) => {
      stopAllAudio();
      setWbOpen(false);
      setAllLettersOpen(false);
      if (nextTab !== 'practice' && nextTab !== 'read') setFromRead(null);
      setTab(nextTab);
      updateTitleForTab(nextTab, lang);
    },
    [lang, updateTitleForTab]
  );

  const openSurahFromHome = (surahId: number) => {
    const chap = chaps[surahId - 1];
    let firstUnread = 1;
    if (chap) {
      while (done[`${surahId}:${firstUnread}`] && firstUnread < chap.verses_count) {
        firstUnread++;
      }
    }
    setSurah(surahId);
    setAyah(firstUnread);
    switchTab('practice');
  };

  const jumpFromReadToPractice = (s: number, a: number, y: number) => {
    setSurah(s);
    setAyah(a);
    setFromRead({ s, a, y });
    switchTab('practice');
  };

  const returnToRead = () => {
    const prev = fromRead;
    setFromRead(null);
    switchTab('read');
    if (prev) setRestorePos({ s: prev.s, a: prev.a });
  };

  const markDone = (s: number, a: number) => {
    const key = `${s}:${a}`;
    if (!done[key]) {
      const nextDone = { ...done, [key]: 1 };
      setDone(nextDone);
      store.set('done', nextDone);
      const today = new Date().toDateString();
      const yesterday = new Date(Date.now() - 86400000).toDateString();
      if (streak.d !== today) {
        const nextStreak = { d: today, n: streak.d === yesterday ? streak.n + 1 : 1 };
        setStreak(nextStreak);
        store.set('streak', nextStreak);
      }
    }
  };

  const handleResetProgress = () => {
    setDone({});
    setStreak({ d: '', n: 0 });
    store.set('done', {});
    store.set('streak', { d: '', n: 0 });
    showToast('✓');
  };

  const changeLang = (l: Lang) => {
    setLang(l);
    store.set('lang', l);
    updateTitleForTab(tab, l);
  };

  const navItems: { id: TabId; label: string; icon: React.ReactNode }[] = [
    {
      id: 'home',
      label: T('سەرەتا', lang),
      icon: (
        <svg viewBox="0 0 24 24" className="mx-auto mb-0.5 block h-5 w-5 fill-none stroke-current stroke-[1.8]">
          <path d="M3 11l9-7 9 7" />
          <path d="M5 10v10h14V10" />
          <path d="M10 20v-6h4v6" />
        </svg>
      ),
    },
    {
      id: 'practice',
      label: T('ڕاهێنان', lang),
      icon: (
        <svg viewBox="0 0 24 24" className="mx-auto mb-0.5 block h-5 w-5 fill-none stroke-current stroke-[1.8]">
          <path d="M4 15v-3a8 8 0 0116 0v3" />
          <rect x="3" y="14" width="4" height="6" rx="1.5" />
          <rect x="17" y="14" width="4" height="6" rx="1.5" />
        </svg>
      ),
    },
    {
      id: 'read',
      label: T('خوێندنەوە', lang),
      icon: (
        <svg viewBox="0 0 24 24" className="mx-auto mb-0.5 block h-5 w-5 fill-none stroke-current stroke-[1.8]">
          <path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2z" />
          <path d="M12 6v14" />
        </svg>
      ),
    },
    {
      id: 'letters',
      label: T('پیتەکان', lang),
      icon: (
        <svg viewBox="0 0 24 24" className="mx-auto mb-0.5 block h-5 w-5 fill-none stroke-current stroke-[1.8]">
          <path d="M5 20L12 4l7 16M8 14h8" />
        </svg>
      ),
    },
    {
      id: 'silent',
      label: T('ناخوێنراو', lang),
      icon: (
        <svg viewBox="0 0 24 24" className="mx-auto mb-0.5 block h-5 w-5 fill-none stroke-current stroke-[1.8]">
          <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          <path d="M4 4l16 16" />
        </svg>
      ),
    },
    {
      id: 'garden',
      label: T('باخچەکەم', lang),
      icon: (
        <svg viewBox="0 0 24 24" className="mx-auto mb-0.5 block h-5 w-5 fill-none stroke-current stroke-[1.8]">
          <path d="M12 21v-9" />
          <path d="M12 12c0-4 3-6 7-6 0 4-3 6-7 6z" />
          <path d="M12 15c0-3-2-5-6-5 0 3 2 5 6 5z" />
        </svg>
      ),
    },
    {
      id: 'guide',
      label: T('ڕێبەر', lang),
      icon: (
        <svg viewBox="0 0 24 24" className="mx-auto mb-0.5 block h-5 w-5 fill-none stroke-current stroke-[1.8]">
          <path d="M6 3h12v18H6z" />
          <path d="M9 8h6M9 12h6M9 16h4" />
        </svg>
      ),
    },
  ];

  return (
    <div dir="rtl" className="mx-auto flex h-full max-w-4xl flex-col">
      {/* Header */}
      <header className="flex items-center justify-between gap-2 px-4 pt-3 pb-2 text-white">
        <button
          type="button"
          onClick={() => (fromRead && tab === 'practice' ? returnToRead() : switchTab('home'))}
          aria-label={T('گەڕانەوە', lang)}
          className="h-[44px] w-[44px] cursor-pointer rounded-full border-0 bg-white/20 text-xl text-white transition active:scale-[0.96]"
        >
          →
        </button>

        <svg
          className="h-[38px] w-[38px] flex-none rounded-[10px] shadow-[0_2px_8px_rgba(0,0,0,0.25)]"
          viewBox="0 0 40 40"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <rect width="40" height="40" rx="10" fill="#0B3D2E" />
          <path
            d="M20 11c-2.5-1.8-6-2.4-9.5-2.4v17.2c3.5 0 7 .6 9.5 2.4 2.5-1.8 6-2.4 9.5-2.4V8.6c-3.5 0-7 .6-9.5 2.4z"
            fill="none"
            stroke="#FBBF24"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path d="M20 11v17.2" stroke="#FBBF24" strokeWidth="2" />
        </svg>

        <h1 className="m-0 flex-1 text-center text-lg font-extrabold">{title}</h1>

        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Menu"
          className="grid h-[44px] w-[44px] cursor-pointer place-items-center rounded-full border-0 bg-white/20 text-xl text-white transition active:scale-[0.96]"
        >
          <svg viewBox="0 0 24 24" className="h-[22px] w-[22px] fill-none stroke-white stroke-2 [stroke-linecap:round]" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
      </header>

      {!online && (
        <div className="mx-4 mb-1.5 rounded-xl bg-amber-100 px-3 py-1.5 text-center text-xs font-extrabold text-amber-900 shadow">
          📡 بێ ئینتەرنێت
        </div>
      )}

      {toastMsg && (
        <div className="pointer-events-none fixed top-16 left-1/2 z-[1200] w-max max-w-[90%] -translate-x-1/2 rounded-[18px] bg-[var(--em)] px-[18px] py-3 text-center text-sm font-extrabold text-white shadow-[0_8px_24px_rgba(0,0,0,0.25)]">
          {toastMsg}
        </div>
      )}

      {/* Main Content */}
      <main className="min-h-0 flex-1 overflow-y-auto px-3.5 pb-24 sm:px-5">
        {tab === 'home' && (
          <HomeView
            chaps={chaps}
            loading={chapsLoading}
            error={chapsError}
            done={done}
            lang={lang}
            onOpenSurah={openSurahFromHome}
          />
        )}
        {tab === 'practice' && (
          <PracticeView
            chaps={chaps}
            surah={surah}
            ayah={ayah}
            reciter={reciter}
            lang={lang}
            done={done}
            active={tab === 'practice'}
            onSelectSurah={setSurah}
            onSelectAyah={setAyah}
            onSelectReciter={(r) => {
              setReciter(r);
              store.set('rc', r);
            }}
            onMarkDone={markDone}
            onToast={showToast}
          />
        )}
        {tab === 'read' && (
          <ReadView
            chaps={chaps}
            lang={lang}
            active={tab === 'read'}
            onJumpToPractice={jumpFromReadToPractice}
            restoreScrollPos={restorePos}
          />
        )}
        {tab === 'letters' && (
          <LettersView
            reciter={reciter}
            lang={lang}
            li={li}
            onSelectLetter={setLi}
            onOpenWritingBoard={() => setWbOpen(true)}
            onToast={showToast}
            showAllLettersModal={allLettersOpen}
            onSetAllLettersModal={setAllLettersOpen}
            active={tab === 'letters'}
          />
        )}
        {tab === 'silent' && (
          <SilentLettersView reciter={reciter} lang={lang} onToast={showToast} active={tab === 'silent'} />
        )}
        {tab === 'garden' && (
          <GardenView done={done} streak={streak} lang={lang} onResetProgress={handleResetProgress} />
        )}
        {tab === 'guide' && <GuideView lang={lang} />}
      </main>

      {/* Bottom Tab Navigation */}
      <nav className="fixed right-0 bottom-0 left-0 z-40 mx-auto max-w-4xl border-t border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="grid grid-cols-7 items-center px-1 py-1">
          {navItems.map((item) => {
            const activeTab = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`flex min-h-[52px] cursor-pointer flex-col items-center justify-center rounded-xl border-0 bg-transparent px-0.5 py-1 text-[10px] font-extrabold transition ${
                  activeTab ? 'bg-[#ecfdf5] text-[#059669]' : 'text-[var(--mut)] hover:text-[var(--ink)]'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <WritingBoardModal
        open={wbOpen}
        li={li}
        lang={lang}
        onClose={() => setWbOpen(false)}
        onChangeLetter={setLi}
        onOpenAllLetters={() => {
          setWbOpen(false);
          setAllLettersOpen(true);
        }}
      />

      <SettingsMenuDrawer
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        lang={lang}
        onChangeLang={changeLang}
        chaps={chaps}
        reciter={reciter}
      />
    </div>
  );
}
