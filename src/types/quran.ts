export type Lang = 'so' | 'bd';

export type TabId = 'home' | 'practice' | 'read' | 'letters' | 'silent' | 'garden' | 'guide';

export type HarakahKey = 'a' | 'i' | 'u' | 's' | 'x';
export type ShaddaVowel = 'َ' | 'ِ' | 'ُ';
export type ReadingMethod = 'qaida' | 'phonetic' | 'rhythm' | 'quiz';

export interface SurahChapter {
  id: number;
  name_arabic: string;
  name_simple: string;
  verses_count: number;
  revelation_place?: string;
}

export interface QuranWord {
  id?: number;
  position?: number;
  char_type_name?: string;
  text_uthmani?: string;
  text?: string;
  audio_url?: string;
}

export interface KurdishToken {
  t: string;
  c: '' | 'md' | 'gh' | 'ql';
  as?: number;
}

export interface StreakData {
  d: string;
  n: number;
}

export interface AudioTiming {
  url: string;
  seg: (number | string)[][];
  fallbackUrl?: string;
  stream?: boolean;
  s?: number;
  e?: number;
}

export interface SilentRule {
  c: string;
  h: string;
  w: string;
  t: string;
  sil: number[];
  r: string;
  s: number;
  a: number;
  q?: number;
}

export interface ArticulatoryProfile {
  manner: 'stop' | 'fricative' | 'affricate' | 'nasal' | 'liquid' | 'glide' | 'glottal';
  voiced: boolean;
  emphatic: boolean;
  qalqalah: boolean;
  makhrajSo: string;
  makhrajBd: string;
  kurdishBase: string;
  kurdishKasraBase?: string;
  f0Shift?: number;
  burstHz?: number;
  fricationHz?: number;
  fricationQ?: number;
  f2Locus: number;
  durationScale?: number;
}
