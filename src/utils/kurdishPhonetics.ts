import type { KurdishToken } from '../types/quran';

interface ParsedChar {
  c: string;
  v: '' | 'a' | 'i' | 'u';
  sh: number;
  md: number;
  sk?: number;
  tn?: number;
  da?: number;
  sil?: number;
  sm?: boolean;
  long?: 'a' | 'i' | 'u';
  silah?: boolean;
  one?: number;
  alef?: number;
  w?: number;
  i?: number;
}

const CHAR_TO_KURDISH: Record<string, string> = {
  ء: 'ئ',
  أ: 'ئ',
  إ: 'ئ',
  ؤ: 'ئ',
  ئ: 'ئ',
  ب: 'ب',
  ت: 'ت',
  ث: 'ث',
  ج: 'ج',
  ح: 'ح',
  خ: 'خ',
  د: 'د',
  ذ: 'ذ',
  ر: 'ر',
  ز: 'ز',
  س: 'س',
  ش: 'ش',
  ص: 'ص',
  ض: 'ض',
  ط: 'ط',
  ظ: 'ظ',
  ع: 'ع',
  غ: 'غ',
  ف: 'ف',
  ق: 'ق',
  ك: 'ک',
  ک: 'ک',
  ل: 'ل',
  م: 'م',
  ن: 'ن',
  ه: 'ھ',
  و: 'و',
  ي: 'ی',
  ی: 'ی',
  ى: 'ی',
  ة: 'ت',
};

const MUQATTAAT: Record<string, string> = {
  الم: 'ئەلیف لاـم میـم',
  المص: 'ئەلیف لاـم میـم صاـد',
  الر: 'ئەلیف لاـم ڕا',
  المر: 'ئەلیف لاـم میـم ڕا',
  كهيعص: 'کاـف ھا یا عەیـن صاـد',
  طه: 'طا ھا',
  طسم: 'طا سیـم میـم',
  طس: 'طا سیـن',
  يس: 'یا سیـن',
  ص: 'صاـد',
  حم: 'حا میـم',
  عسق: 'عەیـن سیـن قاـف',
  ق: 'قاـف',
  ن: 'نوـن',
};

function parseArabicWord(word: string): ParsedChar[] {
  const out: ParsedChar[] = [];
  for (const ch of word || '') {
    const code = ch.charCodeAt(0);
    const prev = out[out.length - 1];
    if (code === 1570) {
      if (prev && prev.v === 'a') {
        out.push({ c: 'ا', v: '', sh: 0, md: 1 });
        continue;
      }
      out.push({ c: 'آ', v: '', sh: 0, md: 0 });
    } else if (
      (code >= 1569 && code <= 1594) ||
      (code >= 1601 && code <= 1610) ||
      code === 1649 ||
      code === 1705 ||
      code === 1740
    ) {
      out.push({ c: ch, v: '', sh: 0, md: 0 });
    } else if (code === 1620) {
      if (prev && !prev.v && 'اوىيی'.includes(prev.c)) prev.c = 'ء';
      else out.push({ c: 'ء', v: '', sh: 0, md: 0 });
    } else if (code === 1765 || code === 1766 || code === 1767) {
      out.push({ c: code === 1765 ? 'ۥ' : 'ۦ', v: '', sh: 0, md: 0, sm: code !== 1767 });
    } else if (code === 1768) {
      out.push({ c: 'ن', v: '', sh: 0, md: 0 });
    } else if (prev) {
      if (code === 1614) prev.v = 'a';
      else if (code === 1616) prev.v = 'i';
      else if (code === 1615) prev.v = 'u';
      else if (code === 1611 || code === 2288 || code === 1623) {
        prev.v = 'a';
        prev.tn = 1;
      } else if (code === 1612 || code === 2289 || code === 1630) {
        prev.v = 'u';
        prev.tn = 1;
      } else if (code === 1613 || code === 2290 || code === 1622) {
        prev.v = 'i';
        prev.tn = 1;
      } else if (code === 1617) prev.sh = 1;
      else if (code === 1618 || code === 1761) prev.sk = 1;
      else if (code === 1619 || code === 1764) prev.md = 1;
      else if (code === 1648) prev.da = 1;
      else if (code === 1759 || code === 1760) prev.sil = 1;
      else if ((code === 1762 || code === 1773) && prev.c !== 'ن' && prev.v) prev.tn = 1;
    }
  }
  return out;
}

function isAllahLam(arr: ParsedChar[], idx: number): boolean {
  const cur = arr[idx];
  const next = arr[idx + 1];
  const prev = arr[idx - 1];
  if (!cur || !next) return false;
  if (cur.c === 'ل' && cur.sh && prev && prev.c === 'ل' && next.c === 'ه' && (cur.v === 'a' || cur.long === 'a')) {
    return true;
  }
  return cur.c === 'ل' && !cur.sh && next.c === 'ل' && isAllahLam(arr, idx + 1);
}

function isHeavyAllahLam(arr: ParsedChar[], idx: number, prevVowel: string): boolean {
  return isAllahLam(arr, idx) && prevVowel !== 'i' && prevVowel !== 'ی';
}

export function arabicToKurdishTokens(words: string[]): KurdishToken[][] {
  const parsedWords = words.map(parseArabicWord);
  const flat: ParsedChar[] = [];
  let muqattaah: string | null = null;

  if (parsedWords[0]) {
    const bare = parsedWords[0].map((e) => e.c).join('').replace(/[أ]/g, 'ا');
    if (MUQATTAAT[bare] && parsedWords[0].every((e) => !e.v && !e.sk && !e.sh)) {
      muqattaah = MUQATTAAT[bare];
    }
  }

  parsedWords.forEach((w, wi) => {
    if (wi === 0 && muqattaah) return;
    w.forEach((ch, ci) => {
      ch.w = wi;
      ch.i = ci;
      flat.push(ch);
    });
  });

  const result: KurdishToken[][] = words.map(() => []);
  if (muqattaah && result[0]) {
    result[0].push({ t: muqattaah, c: 'md' });
  }

  const pushTok = (wi: number, text: string, color: KurdishToken['c'] = '') => {
    if (text && result[wi]) result[wi].push({ t: text, c: color });
  };
  const markAssim = (wi: number) => {
    const arr = result[wi];
    const last = arr?.[arr.length - 1];
    if (last) last.as = 1;
  };

  const merged: ParsedChar[] = [];
  for (let i = 0; i < flat.length; i++) {
    const cur = flat[i];
    const prev = merged[merged.length - 1];
    const next = flat[i + 1];
    if (cur.sil) continue;

    const extendPrev = (v: 'a' | 'i' | 'u', md?: number) => {
      prev.v = '';
      prev.long = v;
      prev.md = md || prev.md;
    };

    if (prev && prev.w === cur.w) {
      if (cur.c === 'ا' && !cur.v && !cur.sh) {
        if (prev.tn) {
          prev.alef = 1;
          continue;
        }
        if (prev.v === 'a') {
          extendPrev('a', cur.md);
          continue;
        }
        if (prev.long) {
          prev.md = prev.md || cur.md;
          continue;
        }
        if (
          (prev.c === 'و' && !prev.v && merged[merged.length - 2]?.long === 'u') ||
          (prev.long === undefined && prev.c === 'و' && next === undefined)
        ) {
          continue;
        }
      }
      if ((cur.c === 'ى' || cur.c === 'و' || cur.c === 'ي' || cur.c === 'ی') && cur.da && !cur.v && !cur.sh && prev.v === 'a') {
        extendPrev('a', cur.md);
        continue;
      }
      if (cur.c === 'ى' && !cur.v && !cur.sh && !cur.sk) {
        if (prev.tn) {
          prev.alef = 1;
          continue;
        }
        if (prev.v === 'a') {
          extendPrev('a', cur.md);
          continue;
        }
        if (prev.v === 'i') {
          extendPrev('i', cur.md);
          continue;
        }
        if (prev.long) {
          prev.md = prev.md || cur.md;
          continue;
        }
      }
      if ((cur.c === 'ي' || cur.c === 'ی') && !cur.v && !cur.sh && !cur.sk && prev.v === 'i') {
        extendPrev('i', cur.md);
        continue;
      }
      if (cur.c === 'و' && !cur.v && !cur.sh && !cur.sk && prev.v === 'u') {
        extendPrev('u', cur.md);
        continue;
      }
      if (cur.c === 'ۥ') {
        extendPrev('u', cur.md);
        prev.silah = cur.sm;
        continue;
      }
      if (cur.c === 'ۦ') {
        extendPrev('i', cur.md);
        prev.silah = cur.sm;
        continue;
      }
    }

    if (cur.da && !cur.long) {
      if (cur.v === 'a') {
        cur.v = '';
        cur.long = 'a';
      } else if (!cur.v && prev) {
        prev.v = '';
        prev.long = 'a';
        prev.md = prev.md || cur.md;
        continue;
      }
    }
    if (cur.c === 'آ') {
      cur.c = 'ء';
      cur.long = 'a';
    }
    merged.push(cur);
  }

  let prevVowel = 'a';
  for (let i = 0; i < merged.length; i++) {
    const cur = merged[i];
    const next = merged[i + 1];
    const prev = merged[i - 1];
    const wi = cur.w || 0;
    const isLast = !next;
    const isWordStart = !prev || prev.w !== wi;

    if (cur.c === 'ٱ' || (cur.c === 'ا' && isWordStart && !cur.v && next && next.c === 'ل' && !cur.long)) {
      if (!prev && !muqattaah) {
        const isDef = next && next.c === 'ل';
        const afterNext = merged[i + 2];
        const vCh = isDef ? 'ە' : afterNext && afterNext.v === 'u' ? 'و' : 'ی';
        pushTok(wi, 'ئ' + vCh);
        prevVowel = isDef ? 'a' : vCh === 'و' ? 'u' : 'i';
      }
      continue;
    }

    let shortV = cur.v;
    let longV = cur.long;
    let tanween = cur.tn;
    const hasMd = cur.md;
    let baseCh = CHAR_TO_KURDISH[cur.c] || cur.c;
    let tokColor: KurdishToken['c'] = '';

    if (isLast) {
      if (tanween) {
        if (shortV === 'a' && cur.c !== 'ة') longV = 'a';
        shortV = '';
        tanween = 0;
      } else {
        shortV = '';
        if (cur.silah) longV = undefined;
      }
      if (cur.c === 'ة') baseCh = 'ھ';
    }

    const hasWaslNext = Boolean(next && next.c === 'ٱ');
    const effNext = hasWaslNext ? merged[i + 2] : next;

    if (
      (cur.c === 'ل' && !cur.v && !cur.sk && !cur.sh && !longV && next && next.sh && prev && prev.c === 'ٱ') ||
      (cur.c === 'ل' && !cur.v && !cur.sk && !longV && next && next.sh && prev && prev.c === 'ا' && !prev.v)
    ) {
      const heavyLam = isHeavyAllahLam(merged, i + 1, prevVowel);
      const outCh =
        next.c === 'ل'
          ? heavyLam
            ? 'ڵ'
            : 'ل'
          : next.c === 'ر'
            ? next.v === 'i'
              ? 'ر'
              : 'ڕ'
            : CHAR_TO_KURDISH[next.c] || next.c;
      const outColor: KurdishToken['c'] = next.c === 'ن' || next.c === 'م' ? 'gh' : '';
      const targetWi = prev.c !== undefined && merged[i - 2] ? merged[i - 2].w || 0 : wi;
      pushTok(targetWi, outCh, outColor);
      markAssim(targetWi);
      next.one = 1;
      continue;
    }

    if (cur.c === 'ل' && cur.sk && prev && prev.c === 'ٱ' && merged[i - 2]) {
      pushTok(merged[i - 2].w || 0, 'ل');
      continue;
    }

    if (cur.c === 'ر') {
      baseCh = shortV === 'i' || (!shortV && !longV && prevVowel === 'i') ? 'ر' : 'ڕ';
    }
    if (cur.c === 'ل' && (cur.sh || !cur.v) && isAllahLam(merged, i) && isHeavyAllahLam(merged, i, prevVowel)) {
      baseCh = 'ڵ';
    }
    if (cur.sh && isAllahLam(merged, i)) {
      longV = 'a';
      shortV = '';
    }

    let doShadda = !(!cur.sh || cur.one || (isWordStart && prev));
    const nextChar = effNext && effNext.c;
    const crossWord = Boolean(effNext && effNext.w !== wi);

    const resolveNoonRule = (): [string, KurdishToken['c']] => {
      if (!effNext || hasWaslNext) return ['ن', ''];
      if (nextChar === 'ب') return ['م', 'gh'];
      if ('يینمو'.includes(nextChar || '') && (crossWord || nextChar === 'ن' || nextChar === 'م')) {
        effNext!.one = 1;
        return [CHAR_TO_KURDISH[nextChar!] || nextChar!, 'gh'];
      }
      if (nextChar === 'ل' || nextChar === 'ر') {
        effNext!.one = 1;
        return [nextChar === 'ر' ? 'ڕ' : 'ل', ''];
      }
      if ('ءأإؤئهعحغخ'.includes(nextChar || '') || 'يینمو'.includes(nextChar || '')) {
        return ['ن', ''];
      }
      return ['ں', 'gh'];
    };

    if (doShadda && prev && prev.c === 'ٱ' && merged[i - 2]) {
      const targetWi = merged[i - 2].w || 0;
      pushTok(targetWi, baseCh, tokColor);
      markAssim(targetWi);
      doShadda = false;
    }

    if (cur.c === 'ن' && !shortV && !longV && !cur.sh && !isLast) {
      const [nCh, nCol] = resolveNoonRule();
      baseCh = nCh;
      tokColor = nCol;
    } else if (cur.c === 'م' && !shortV && !longV && !cur.sh && effNext && (nextChar === 'ب' || nextChar === 'م')) {
      tokColor = 'gh';
      if (nextChar === 'م') effNext.one = 1;
    } else if (!shortV && !longV && !cur.sh && !tanween && isWordStart === false && next && next.sh && next.w !== wi && CHAR_TO_KURDISH[next.c]) {
      baseCh = CHAR_TO_KURDISH[next.c];
      next.one = 1;
    }

    if ((cur.c === 'ن' || cur.c === 'م') && cur.sh) tokColor = 'gh';
    if (!shortV && !longV && !tokColor && 'قطبجد'.includes(cur.c)) tokColor = 'ql';

    if (doShadda) {
      if (prev && prev.w === wi) {
        const arr = result[wi];
        const prevTok = arr[arr.length - 1];
        if (prevTok && ((baseCh === 'ی' && prevTok.t === 'ی' && prev.v === 'i') || (baseCh === 'و' && prevTok.t === 'و' && prev.v === 'u'))) {
          arr.pop();
        }
      }
      pushTok(wi, baseCh + 'ّ', tokColor);
    } else {
      pushTok(wi, baseCh, tokColor);
      if (effNext && effNext.one && effNext.w !== wi && (cur.c === 'ن' || cur.c === 'م' || (next && next.one))) {
        markAssim(wi);
      }
    }

    if (longV) {
      const stopLong = !(!next || merged[i + 2] || next.sh || (next.tn && next.v === 'a' && next.c !== 'ة') || next.long);
      const isMadd = Boolean(hasMd || stopLong);
      const isWasl = Boolean(hasWaslNext);
      const outLong = longV === 'a' ? (isWasl ? 'ە' : 'ا') : longV === 'i' ? 'ی' : isWasl ? 'و' : 'وو';
      pushTok(wi, isMadd && !isWasl ? outLong + 'ـ' : outLong, isMadd && !isWasl ? 'md' : '');
      prevVowel = longV;
    } else if (shortV) {
      pushTok(wi, shortV === 'a' ? 'ە' : shortV === 'i' ? 'ی' : 'و');
      prevVowel = shortV;
    }

    if (tanween) {
      const [nCh, nCol] = resolveNoonRule();
      pushTok(wi, nCh, nCol);
      if (effNext && effNext.one && effNext.w !== wi) markAssim(wi);
      if (hasWaslNext) {
        pushTok(wi, 'ی');
        prevVowel = 'i';
      }
    }
  }

  for (let i = 0; i < result.length - 1; i++) {
    const last = result[i][result[i].length - 1];
    const first = result[i + 1][0];
    if (last && first && last.as && first.t.replace('ّ', '') === last.t) {
      result[i].pop();
      if (!first.t.includes('ّ')) first.t += 'ّ';
      first.c = first.c || last.c;
    }
  }

  result.forEach((arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      if (arr[i - 1].as && arr[i].t.replace('ّ', '') === arr[i - 1].t) {
        arr[i].t = arr[i - 1].t + 'ّ';
        arr[i].c = arr[i].c || arr[i - 1].c;
        arr.splice(i - 1, 1);
      }
    }
  });

  return result;
}

export function splitWordTokens(word: string): string[] {
  return word.match(/[\u0621-\u064A\u0671-\u06D3][\u064B-\u065F\u0670\u06D6-\u06ED\u200D]*/g) || [];
}

export function stripArabic(text = ''): string {
  return text
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u200D]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ئ/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/[ىی]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ک/g, 'ك');
}

export function letterClassRegex(ch: string): string {
  if (ch === 'أ' || ch === 'إ' || ch === 'ء') return '[ءأإؤئ]';
  if (ch === 'ا') return '[اأإآٱ]';
  if (ch === 'ك') return '[كک]';
  if (ch === 'ي') return '[يی]';
  if (ch === 'ه') return '[هة]';
  return ch;
}

export function buildMatchRegex(letter: string, mark: string, pos?: string | null): RegExp | null {
  const cls = letterClassRegex(letter);
  if (mark === '' && pos) {
    const map: Record<string, string> = {
      start: `^${cls}[\\u064B-\\u0652\\u06E1\\u0670]?`,
      mid: `\\S${cls}[\\u064B-\\u0652\\u06E1\\u0670]?\\S`,
      end: `${cls}[\\u064B-\\u0652\\u06E1\\u0670]*$`,
    };
    if (map[pos]) return new RegExp(map[pos]);
  }
  const byMark: Record<string, string> = {
    '': `${cls}[\\u064B-\\u0652\\u06E1]?`,
    'َ': `${cls}َ(?!\\u0670|[اأإآى])`,
    'ِ': `${cls}ِ(?![يی](?![ً-ْۡ]))`,
    'ُ': `${cls}ُ(?!و(?![ً-ْۡ]))`,
    'ْ': `${cls}[ْۡ]`,
    'َّ': `${cls}(َّ|َّ)`,
    'ِّ': `${cls}(ِّ|ِّ)`,
    'ُّ': `${cls}(ُّ|ُّ)`,
    'ًا': `${cls}ّ?[ًࣰ]`,
    'ٍ': `${cls}ّ?[ٍࣲ]`,
    'ٌ': `${cls}ّ?[ٌࣱ]`,
    'َا': `${cls}َا`,
    'ِي': `${cls}ِ[يی](?![ً-ْۡ])`,
    'ُو': `${cls}ُو(?![ً-ْۡ])`,
  };
  return byMark[mark] ? new RegExp(byMark[mark]) : null;
}

export interface WordLetterSpan {
  s: number;
  e: number;
  base: string;
  full: string;
}

export function parseWordSpans(word: string): WordLetterSpan[] {
  const spans: WordLetterSpan[] = [];
  const letterRe = /[\u0621-\u063A\u0641-\u064A\u0671-\u06D3]/;
  const markRe = /[\u064B-\u065F\u06D6-\u06ED\u08F0-\u08F2]/;
  for (let i = 0; i < word.length; ) {
    if (letterRe.test(word[i])) {
      const base = word[i];
      let end = i + 1;
      while (end < word.length && markRe.test(word[end])) end++;
      spans.push({ s: i, e: end, base, full: word.slice(i, end) });
      i = end;
    } else {
      i++;
    }
  }
  return spans;
}

export function findLetterHit(
  word: string,
  letter: string,
  mark: string,
  pos?: string | null,
  re?: RegExp | null
): [number, number] | null {
  const spans = parseWordSpans(word);
  if (!spans.length) return null;
  const baseRe = new RegExp(`^${letterClassRegex(letter)}$`);
  if (mark === '' && pos) {
    if (pos === 'start' && baseRe.test(spans[0].base)) return [spans[0].s, spans[0].e];
    if (pos === 'end' && baseRe.test(spans[spans.length - 1].base)) {
      return [spans[spans.length - 1].s, spans[spans.length - 1].e];
    }
    if (pos === 'mid') {
      const hit = spans.slice(1, -1).find((x) => baseRe.test(x.base));
      if (hit) return [hit.s, hit.e];
    }
    const fallback = (pos === 'end' ? [...spans].reverse() : spans).find((x) => baseRe.test(x.base));
    if (fallback) return [fallback.s, fallback.e];
  }
  if (mark === 'َا' || mark === 'ِي' || mark === 'ُو') {
    for (let i = 0; i < spans.length - 1; i++) {
      if (baseRe.test(spans[i].base) && re && re.test(word.slice(spans[i].s, spans[i + 1].e))) {
        return [spans[i].s, spans[i + 1].e];
      }
    }
  }
  const exact = spans.find((x) => baseRe.test(x.base) && (!re || re.test(x.full)));
  if (exact) return [exact.s, exact.e];
  const any = spans.find((x) => baseRe.test(x.base));
  return any ? [any.s, any.e] : null;
}

export function splitShaddaSegments(text: string): { text: string; isShadda: boolean }[] {
  const out: { text: string; isShadda: boolean }[] = [];
  const re = /(.)\u0651/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIdx) {
      out.push({ text: text.slice(lastIdx, match.index), isShadda: false });
    }
    out.push({ text: match[0], isShadda: true });
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < text.length) {
    out.push({ text: text.slice(lastIdx), isShadda: false });
  }
  return out;
}
