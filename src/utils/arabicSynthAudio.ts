import { LETTERS, LETTER_ARTICULATION } from '../data/quranData';
import type { HarakahKey, ShaddaVowel } from '../types/quran';
import { getAudioToken, nextAudioToken, playDecodedOrElementUrl, playHarakahClip } from './audioEngine';

export const ALL_HARAKAT_ORDER: HarakahKey[] = ['a', 'i', 'u', 's', 'x'];

const MARK_TO_KEY: Record<string, 'a' | 'i' | 'u'> = { 'َ': 'a', 'ِ': 'i', 'ُ': 'u' };

export async function playRecordedHarakah(letter: string, mark: string, rate = 1): Promise<boolean> {
  const key = MARK_TO_KEY[mark];
  if (!key) return false;
  const idx = LETTERS.indexOf(letter === 'ا' ? 'أ' : letter);
  if (idx < 0) return false;
  return playHarakahClip(idx, key, rate);
}

export function buildTtsTextForSyllable(letter: string, mark: string): string {
  const isAlif = letter === 'أ' || letter === 'ا';
  const isHamza = letter === 'ء';

  if (mark === 'َ') return isAlif || isHamza ? 'أَ' : `${letter}َ`;
  if (mark === 'ِ') return isAlif || isHamza ? 'إِ' : `${letter}ِ`;
  if (mark === 'ُ') return isAlif || isHamza ? 'أُ' : `${letter}ُ`;
  if (mark === 'ْ') return `أَ${isAlif ? 'ءْ' : `${letter}ْ`}`;
  if (mark.includes('ّ')) {
    const v = mark.includes('ِ') ? 'ِ' : mark.includes('ُ') ? 'ُ' : 'َ';
    return `أَ${isAlif ? 'ءّ' : `${letter}ّ`}${v}`;
  }
  if (mark === 'ًا' || mark === 'اً' || mark === 'ً') {
    return isAlif || isHamza ? 'أً' : `${letter}ًا`;
  }
  if (mark === 'ٍ') return isAlif || isHamza ? 'إٍ' : `${letter}ٍ`;
  if (mark === 'ٌ') return isAlif || isHamza ? 'أٌ' : `${letter}ٌ`;
  if (mark === 'َا') return isAlif || isHamza ? 'آ' : `${letter}َا`;
  if (mark === 'ِي') return isAlif || isHamza ? 'إِي' : `${letter}ِي`;
  if (mark === 'ُو') return isAlif || isHamza ? 'أُو' : `${letter}ُو`;
  return `${letter}${mark}`;
}

export function speakArabicNativeIfAvailable(text: string, rate = 0.8): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return resolve(false);
    const voices = window.speechSynthesis.getVoices().filter((v) => /^ar/i.test(v.lang));
    if (!voices.length) return resolve(false);
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      utt.lang = voices[0].lang || 'ar-SA';
      utt.voice = voices[0];
      utt.rate = rate;
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), 3200);
      utt.onend = () => {
        clearTimeout(timer);
        finish(true);
      };
      utt.onerror = () => {
        clearTimeout(timer);
        finish(false);
      };
      window.speechSynthesis.speak(utt);
    } catch {
      resolve(false);
    }
  });
}

// Recorded human voice for syllables that the TTS engine mispronounces (files in public/)
const RECORDED_SYLLABLES: Record<string, string> = {
  '\u062C\u064E': '/ja.mp3', // جَ
  '\u0628\u064F\u0648': '/buu.mp3', // بُو
  '\u063A\u064F\u0648': '/ghuu.mp3', // غُو
  '\u063A\u064E\u0627': '/ghaa.mp3', // غَا
  '\u062C\u064E\u0627': '/jaa.mp3', // جَا
  '\u062C\u0650\u064A': '/jii.mp3', // جِي
  '\u062C\u064F\u0648': '/juu.mp3', // جُو
  '\u062C\u064B\u0627': '/jan.mp3', // جًا
  '\u062C\u064D': '/jin.mp3', // جٍ
  '\u062C\u064C': '/jun.mp3', // جٌ
  '\u0623\u064E\u062C\u0651\u064E': '/jjsh.mp3', // أَجَّ
  '\u0622': '/aa.mp3', // آ (ئا) — long alif, TTS read it as the letter name
};

const MADD_MARKS: Record<string, string> = { '\u064E\u0627': 'aa', '\u0650\u064A': 'ii', '\u064F\u0648': 'uu' };

// Long vowels (letter + fatha+alif / kasra+ya / damma+waw) from stretched recorded clips, so TTS never adds extra words
function getMaddClipUrl(text: string): string | null {
  const chars = Array.from(text);
  if (chars.length !== 3) return null;
  const kind = MADD_MARKS[chars[1] + chars[2]];
  if (!kind) return null;
  const idx = LETTERS.indexOf(chars[0] === '\u0627' ? '\u0623' : chars[0]);
  if (idx < 0) return null;
  return `/audio/madd/${String(idx).padStart(2, '0')}-${kind}.mp3`;
}

export async function playCleanArabicText(text: string, rate = 0.92): Promise<boolean> {
  const token = nextAudioToken();
  const recorded = RECORDED_SYLLABLES[text];
  if (recorded) {
    if (await playDecodedOrElementUrl(`rec:${text}`, recorded, token, 1)) return true;
    if (token !== getAudioToken()) return false;
  }
  const maddUrl = getMaddClipUrl(text);
  if (maddUrl) {
    if (await playDecodedOrElementUrl(`madd:${text}`, maddUrl, token, 1)) return true;
    if (token !== getAudioToken()) return false;
  }
  const ttsUrl = `/api/tts?q=${encodeURIComponent(text)}`;
  const ok = await playDecodedOrElementUrl(`tts:${text}`, ttsUrl, token, rate);
  if (ok) return true;
  if (token !== getAudioToken()) return false;
  return speakArabicNativeIfAvailable(text, rate * 0.85);
}

export async function speakHarakahSynth(options: {
  letter: string;
  harakah: HarakahKey;
  shaddaVowel?: ShaddaVowel;
  rate?: number;
}): Promise<boolean> {
  const { letter, harakah, shaddaVowel = 'َ', rate = 0.92 } = options;
  const mark =
    harakah === 'a'
      ? 'َ'
      : harakah === 'i'
        ? 'ِ'
        : harakah === 'u'
          ? 'ُ'
          : harakah === 's'
            ? 'ْ'
            : `ّ${shaddaVowel}`;
  if (await playRecordedHarakah(letter, mark, 1)) return true;
  const query = buildTtsTextForSyllable(letter, mark);
  return playCleanArabicText(query, rate);
}

export function getKurdishReadingForHarakah(
  letter: string,
  harakah: HarakahKey,
  shaddaVowel: ShaddaVowel = 'َ'
): { arabic: string; kurdish: string } {
  const disp = letter === 'أ' ? 'ا' : letter;
  const isHamza = letter === 'أ' || letter === 'ء';
  const profile = LETTER_ARTICULATION[letter] || LETTER_ARTICULATION['ب'];
  const kBase = isHamza ? 'ئ' : profile.kurdishBase;
  const kKasra = isHamza ? 'ئ' : profile.kurdishKasraBase || profile.kurdishBase;

  if (harakah === 'a') return { arabic: `${disp}َ`, kurdish: `${kBase}ە` };
  if (harakah === 'i') return { arabic: `${disp}ِ`, kurdish: `${kKasra}ی` };
  if (harakah === 'u') return { arabic: `${disp}ُ`, kurdish: `${kBase}و` };
  if (harakah === 's') {
    const sRead = isHamza ? 'ئەئـ' : `ئە${kBase}`;
    return { arabic: `أَ${letter === 'أ' ? 'ءْ' : `${disp}ْ`}`, kurdish: sRead };
  }
  const vKurdish = shaddaVowel === 'ِ' ? 'ی' : shaddaVowel === 'ُ' ? 'و' : 'ە';
  const cMid = shaddaVowel === 'ِ' ? kKasra : kBase;
  const shAr = `أَ${disp}ّ${shaddaVowel}`;
  const shRead = isHamza ? `ئەئـئ${vKurdish}` : `ئە${kBase}${cMid}${vKurdish}`;
  return { arabic: shAr, kurdish: shRead };
}
