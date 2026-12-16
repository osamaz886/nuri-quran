import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  KURDISH_LETTER_NAMES,
  LETTER_STROKE_PATHS,
  LETTERS,
  STROKE_BASE_MAP,
  WRITING_HARAKAT,
} from '../data/quranData';
import type { HarakahKey, Lang } from '../types/quran';
import { speakHarakahSynth } from '../utils/arabicSynthAudio';
import { playLetterNameAudio, stopAllAudio, unlockAudio } from '../utils/audioEngine';
import { T } from '../utils/i18n';

const parsePath = (p: string) => p.split(' ').map((pt) => pt.split(',').map((n) => Number(n) / 100));

function rasterizeGlyph(glyph: string, font: string, yBaseline: number): Uint8Array {
  const cvs = document.createElement('canvas');
  cvs.width = 800;
  cvs.height = 900;
  const ctx = cvs.getContext('2d');
  if (!ctx) return new Uint8Array(45000);
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.font = font;
  ctx.fillText(glyph, 400, yBaseline);
  const data = ctx.getImageData(0, 0, 800, 900).data;
  const mask = new Uint8Array(45000);
  for (let y = 0; y < 225; y++) {
    for (let x = 0; x < 200; x++) {
      mask[y * 200 + x] = data[((y * 4 + 2) * 800 + x * 4 + 2) * 4 + 3] > 128 ? 1 : 0;
    }
  }
  return mask;
}

function findConnectedBlobs(mask: Uint8Array) {
  const seen = new Uint8Array(mask.length);
  const blobs: { n: number; x0: number; y0: number; x1: number; y1: number; set: number[] }[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue;
    const stack = [i];
    const blob = { n: 0, x0: 999, y0: 999, x1: 0, y1: 0, set: [] as number[] };
    seen[i] = 1;
    while (stack.length) {
      const idx = stack.pop()!;
      const x = idx % 200;
      const y = (idx / 200) | 0;
      blob.n++;
      blob.set.push(idx);
      blob.x0 = Math.min(blob.x0, x);
      blob.x1 = Math.max(blob.x1, x);
      blob.y0 = Math.min(blob.y0, y);
      blob.y1 = Math.max(blob.y1, y);
      for (const nb of [idx - 1, idx + 1, idx - 200, idx + 200, idx - 201, idx - 199, idx + 199, idx + 201]) {
        if (nb >= 0 && nb < mask.length && mask[nb] && !seen[nb]) {
          seen[nb] = 1;
          stack.push(nb);
        }
      }
    }
    if (blob.n > 6) blobs.push(blob);
  }
  return blobs.sort((a, b) => b.n - a.n);
}

function buildGuideStrokes(baseChar: string, fullChar: string, font: string, yBaseline: number) {
  const baseMask = rasterizeGlyph(baseChar, font, yBaseline);
  const blobs = findConnectedBlobs(baseMask);
  if (!blobs.length) return [];
  const mainBlob = blobs[0];
  const pixelSet = new Set(mainBlob.set);

  const snap = ([sx, sy]: [number, number]): [number, number] => {
    let cx = sx;
    let cy = sy;
    for (let iter = 0; iter < 3; iter++) {
      let ax = 0;
      let ay = 0;
      let cnt = 0;
      for (let dy = -11; dy <= 11; dy++) {
        for (let dx = -11; dx <= 11; dx++) {
          if (dx * dx + dy * dy > 121) continue;
          const rx = Math.round(cx + dx);
          const ry = Math.round(cy + dy);
          if (pixelSet.has(ry * 200 + rx)) {
            ax += rx;
            ay += ry;
            cnt++;
          }
        }
      }
      if (cnt) {
        cx = ax / cnt;
        cy = ay / cnt;
      } else {
        let bestDist = 1e9;
        let bx = cx;
        let by = cy;
        for (const px of mainBlob.set) {
          const d = (px % 200 - cx) ** 2 + (((px / 200) | 0) - cy) ** 2;
          if (d < bestDist) {
            bestDist = d;
            bx = px % 200;
            by = (px / 200) | 0;
          }
        }
        cx = bx;
        cy = by;
      }
    }
    return [cx * 4, cy * 4];
  };

  const strokes = (LETTER_STROKE_PATHS[STROKE_BASE_MAP[baseChar] || baseChar] || []).map((path) => {
    const pts = parsePath(path).map(([px, py]) => [
      mainBlob.x0 + px * (mainBlob.x1 - mainBlob.x0),
      mainBlob.y0 + py * (mainBlob.y1 - mainBlob.y0),
    ]);
    const sampled: [number, number][] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      for (let k = 0; k < 8; k++) {
        sampled.push(
          snap([
            pts[i][0] + ((pts[i + 1][0] - pts[i][0]) * k) / 8,
            pts[i][1] + ((pts[i + 1][1] - pts[i][1]) * k) / 8,
          ])
        );
      }
    }
    sampled.push(snap(pts[pts.length - 1] as [number, number]));
    return sampled;
  });

  const makeDotStroke = (b: { x0: number; x1: number; y0: number; y1: number }) => {
    const pt: [number, number] = [(b.x0 + b.x1) * 2, (b.y0 + b.y1) * 2];
    return Array.from({ length: 14 }, () => pt);
  };

  blobs
    .slice(1)
    .sort((a, b) => b.x0 - a.x0)
    .forEach((b) => strokes.push(makeDotStroke(b)));

  if (fullChar !== baseChar) {
    const fullMask = rasterizeGlyph(fullChar, font, yBaseline);
    const diffMask = new Uint8Array(fullMask.length);
    for (let i = 0; i < fullMask.length; i++) {
      diffMask[i] = fullMask[i] && !baseMask[i] ? 1 : 0;
    }
    findConnectedBlobs(diffMask)
      .filter((b) => b.n > 12)
      .slice(0, 3)
      .forEach((b) => strokes.push(makeDotStroke(b)));
  }

  return strokes;
}

interface WritingBoardModalProps {
  open: boolean;
  li: number;
  lang: Lang;
  onClose: () => void;
  onChangeLetter: (idx: number) => void;
  onOpenAllLetters: () => void;
}

export const WritingBoardModal: React.FC<WritingBoardModalProps> = ({
  open,
  li,
  lang,
  onClose,
  onChangeLetter,
  onOpenAllLetters,
}) => {
  const [hIdx, setHIdx] = useState(0);
  const [penColor, setPenColor] = useState('#000000');
  const [eraser, setEraser] = useState(false);
  const [penSize, setPenSize] = useState(28);

  const previewRef = useRef<HTMLCanvasElement>(null);
  const previewAnimRef = useRef<HTMLCanvasElement>(null);
  const guideRef = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef<HTMLCanvasElement>(null);
  const handRef = useRef<HTMLCanvasElement>(null);
  const drawStateRef = useRef<{ down: boolean; prev: [number, number] | null }>({ down: false, prev: null });
  const showGuideAnimRef = useRef(true);
  const rafRef = useRef(0);
  const guideMetaRef = useRef<{ L: string; t: string; font: string; y: number } | null>(null);
  const previewMetaRef = useRef<{ n: number; y: number } | null>(null);

  const stopGuideAnim = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    for (const cvs of [handRef.current, previewAnimRef.current]) {
      cvs?.getContext('2d')?.clearRect(0, 0, cvs.width, cvs.height);
    }
  }, []);

  const playGuideAnim = useCallback(() => {
    stopGuideAnim();
    showGuideAnimRef.current = true;
    const gMeta = guideMetaRef.current;
    const pMeta = previewMetaRef.current;
    if (!gMeta || !pMeta) return;

    const strokes = buildGuideStrokes(gMeta.L, gMeta.t, gMeta.font, gMeta.y);
    const seq: { p: [number, number]; first: boolean }[] = [];
    strokes.forEach((s) => s.forEach((p, idx) => seq.push({ p, first: idx === 0 })));
    if (!seq.length) return;

    const scale = pMeta.n / parseFloat(gMeta.font);
    const mapPreview = (pt: [number, number]): [number, number] => [
      400 + (pt[0] - 400) * scale,
      pMeta.y + (pt[1] - gMeta.y) * scale,
    ];

    const renderStrokeFrame = (
      cvs: HTMLCanvasElement | null,
      mapper: (pt: [number, number]) => [number, number],
      upto: number,
      wScale: number,
      iconSize: number,
      cursorIdx: number,
      isPen: boolean
    ) => {
      if (!cvs) return;
      const ctx = cvs.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 14 * wScale;
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i <= upto; i++) {
        const pt = mapper(seq[i].p);
        if (seq[i].first) ctx.moveTo(...pt);
        else ctx.lineTo(...pt);
      }
      ctx.stroke();

      ctx.fillStyle = '#16a34a';
      ctx.beginPath();
      ctx.arc(...mapper(seq[0].p), 20 * wScale, 0, Math.PI * 2);
      ctx.fill();

      const curPt = mapper(seq[cursorIdx].p);
      ctx.fillStyle = '#000';
      ctx.font = `${iconSize}px system-ui`;
      if (isPen) {
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText('✍️', curPt[0] - iconSize * 0.12, curPt[1] + iconSize * 0.12);
      } else {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText('👆', curPt[0] + iconSize * 0.07, curPt[1] - iconSize * 0.05);
      }
    };

    let t0: number | null = null;
    const step = (ts: number) => {
      if (t0 === null) t0 = ts;
      const idx = Math.max(0, Math.floor((ts - t0 - 900) / 120));
      if (idx >= seq.length + 24) {
        handRef.current?.getContext('2d')?.clearRect(0, 0, 800, 900);
        renderStrokeFrame(previewAnimRef.current, mapPreview, 0, 0.6, 90, 0, false);
        return;
      }
      const clamped = Math.min(idx, seq.length - 1);
      renderStrokeFrame(previewAnimRef.current, mapPreview, clamped, 0.6, 90, clamped, false);
      if (showGuideAnimRef.current) {
        renderStrokeFrame(handRef.current, (p) => p, clamped, 1, 110, clamped, true);
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  }, [stopGuideAnim]);

  const drawBackgroundLayers = useCallback(() => {
    const base = LETTERS[li] === 'أ' ? 'ا' : LETTERS[li];
    const mark = WRITING_HARAKAT[hIdx][1];
    const markColor = WRITING_HARAKAT[hIdx][2];
    const full = base + mark;

    const pCvs = previewRef.current;
    if (pCvs) {
      const ctx = pCvs.getContext('2d');
      if (ctx) {
        const w = pCvs.width;
        const h = pCvs.height;
        ctx.clearRect(0, 0, w, h);
        ctx.direction = 'rtl';
        ctx.textAlign = 'center';
        let fs = 250;
        let metrics: TextMetrics;
        do {
          ctx.font = `${fs}px 'Noto Naskh Arabic','Geeza Pro','Droid Arabic Naskh',serif`;
          metrics = ctx.measureText(full);
          if (metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent < h * 0.85 || fs < 60) break;
          fs -= 8;
        } while (fs >= 60);
        const y = h / 2 + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
        if (mark) {
          ctx.fillStyle = markColor;
          ctx.fillText(full, w / 2, y);
        }
        ctx.fillStyle = '#000';
        ctx.fillText(base, w / 2, y);
        previewMetaRef.current = { n: fs, y };
      }
    }

    const gCvs = guideRef.current;
    if (gCvs) {
      const ctx = gCvs.getContext('2d');
      if (ctx) {
        const w = gCvs.width;
        const h = gCvs.height;
        ctx.clearRect(0, 0, w, h);
        ctx.strokeStyle = '#bfdbfe';
        ctx.lineWidth = 2;
        for (const r of [0.25, 0.68]) {
          ctx.beginPath();
          ctx.moveTo(20, h * r);
          ctx.lineTo(w - 20, h * r);
          ctx.stroke();
        }
        ctx.direction = 'rtl';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        let fs = w * 0.78;
        let metrics: TextMetrics;
        do {
          ctx.font = `${fs}px 'Noto Naskh Arabic','Geeza Pro','Droid Arabic Naskh',serif`;
          metrics = ctx.measureText(full);
          if (
            (metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent < h * 0.8 &&
              metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight < w * 0.85) ||
            fs < 60
          ) {
            break;
          }
          fs -= 10;
        } while (fs >= 60);
        const y = h / 2 + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;

        const makeDotted = (color: string) => {
          const tile = document.createElement('canvas');
          tile.width = tile.height = 11;
          const tc = tile.getContext('2d');
          if (tc) {
            tc.fillStyle = color;
            tc.beginPath();
            tc.arc(5.5, 5.5, 3.2, 0, Math.PI * 2);
            tc.fill();
          }
          return ctx.createPattern(tile, 'repeat') || color;
        };

        if (mark) {
          ctx.fillStyle = makeDotted(markColor);
          ctx.fillText(full, w / 2, y);
        }
        ctx.fillStyle = makeDotted('#b6c0cf');
        ctx.fillText(base, w / 2, y);
        guideMetaRef.current = { L: base, t: full, font: ctx.font, y };
      }
    }
  }, [hIdx, li]);

  const clearDrawing = useCallback(() => {
    const cvs = drawRef.current;
    cvs?.getContext('2d')?.clearRect(0, 0, cvs.width, cvs.height);
  }, []);

  const playCurrentSound = useCallback(async () => {
    unlockAudio();
    const code = WRITING_HARAKAT[hIdx][3] || (hIdx === 4 ? 's' : 'x');
    if (code === 'n') {
      const ok = await playLetterNameAudio(li, 1);
      if (!ok) await speakHarakahSynth({ letter: LETTERS[li], harakah: 'a', rate: 1 });
      return;
    }
    await speakHarakahSynth({
      letter: LETTERS[li],
      harakah: code as HarakahKey,
      rate: 1,
    });
  }, [hIdx, li]);

  useEffect(() => {
    if (open) {
      drawBackgroundLayers();
      playGuideAnim();
      document.fonts?.ready?.then(drawBackgroundLayers);
    } else {
      stopGuideAnim();
    }
  }, [open, li, hIdx, drawBackgroundLayers, playGuideAnim, stopGuideAnim]);

  useEffect(() => {
    if (open) {
      clearDrawing();
      setHIdx(0);
      setPenColor('#000000');
      setEraser(false);
    }
  }, [open, li, clearDrawing]);

  if (!open) return null;

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const cvs = drawRef.current!;
    const rect = cvs.getBoundingClientRect();
    return [((e.clientX - rect.left) * cvs.width) / rect.width, ((e.clientY - rect.top) * cvs.height) / rect.height];
  };

  const drawSegment = (a: [number, number], b: [number, number]) => {
    const ctx = drawRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.globalCompositeOperation = eraser ? 'destination-out' : 'source-over';
    ctx.strokeStyle = eraser ? '#000' : penColor;
    ctx.lineWidth = eraser ? penSize * 1.6 : penSize;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.stroke();
  };

  const paintCursor = (pt: [number, number] | null) => {
    const ctx = handRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 800, 900);
    if (pt && !eraser) {
      ctx.font = '110px system-ui';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#000';
      ctx.fillText('✍️', pt[0] - 13, pt[1] + 13);
    }
  };

  const kName = KURDISH_LETTER_NAMES[lang === 'bd' ? 'bd' : 'so'][li];

  return (
    <div dir="rtl" className="fixed inset-0 z-[999] mx-auto flex max-w-[600px] flex-col gap-2 bg-[#eff6ff] p-2.5">
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            stopGuideAnim();
            stopAllAudio();
            onClose();
          }}
          className="min-h-[44px] min-w-[44px] cursor-pointer rounded-[14px] border-0 bg-white px-3 py-2 text-sm font-extrabold shadow"
        >
          ✕
        </button>
        <button
          type="button"
          onClick={() => onChangeLetter((li - 1 + LETTERS.length) % LETTERS.length)}
          className="min-h-[44px] cursor-pointer rounded-[14px] border-0 bg-white px-3 py-2 text-sm font-extrabold shadow"
        >
          → پێشوو
        </button>
        <b className="flex-1 text-center text-xl text-[#1e40af]">{kName}</b>
        <button
          type="button"
          onClick={() => onChangeLetter((li + 1) % LETTERS.length)}
          className="min-h-[44px] cursor-pointer rounded-[14px] border-0 bg-white px-3 py-2 text-sm font-extrabold shadow"
        >
          دواتر ←
        </button>
        <button
          type="button"
          onClick={onOpenAllLetters}
          className="min-h-[44px] cursor-pointer rounded-[14px] border-0 bg-white px-3 py-2 text-sm font-extrabold shadow"
        >
          ▦
        </button>
      </div>

      {/* Top Preview & Sound */}
      <div className="flex items-center justify-between gap-2 rounded-2xl bg-white px-3 py-1.5 shadow-sm">
        <div className="relative h-[86px] w-[86px] flex-none">
          <canvas ref={previewRef} width={800} height={900} className="h-full w-full" />
          <canvas ref={previewAnimRef} width={800} height={900} className="pointer-events-none absolute inset-0 h-full w-full" />
        </div>

        <div className="flex flex-1 flex-wrap justify-center gap-1.5">
          {WRITING_HARAKAT.map(([label, , col], idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setHIdx(idx)}
              style={{ color: idx === hIdx ? '#fff' : col, backgroundColor: idx === hIdx ? col : '#f8fafc' }}
              className="min-h-[36px] cursor-pointer rounded-xl border border-slate-200 px-2.5 py-1 text-xs font-extrabold transition"
            >
              {T(label, lang)}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={playCurrentSound}
          className="min-h-[44px] min-w-[44px] cursor-pointer rounded-full border-0 bg-[var(--em)] text-lg text-white shadow"
          aria-label="دەنگ"
        >
          🔊
        </button>
      </div>

      {/* Main Tracing Canvas */}
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-[22px] border-2 border-[#bfdbfe] bg-white shadow-inner">
        <canvas ref={guideRef} width={800} height={900} className="pointer-events-none absolute inset-0 h-full w-full" />
        <canvas
          ref={drawRef}
          width={800}
          height={900}
          onPointerDown={(e) => {
            showGuideAnimRef.current = false;
            stopGuideAnim();
            e.currentTarget.setPointerCapture(e.pointerId);
            const pt = getPos(e);
            drawStateRef.current = { down: true, prev: pt };
            paintCursor(pt);
          }}
          onPointerMove={(e) => {
            if (!drawStateRef.current.down || !drawStateRef.current.prev) return;
            const pt = getPos(e);
            drawSegment(drawStateRef.current.prev, pt);
            drawStateRef.current.prev = pt;
            paintCursor(pt);
          }}
          onPointerUp={() => {
            drawStateRef.current = { down: false, prev: null };
            paintCursor(null);
          }}
          onPointerCancel={() => {
            drawStateRef.current = { down: false, prev: null };
            paintCursor(null);
          }}
          className="absolute inset-0 h-full w-full touch-none"
        />
        <canvas ref={handRef} width={800} height={900} className="pointer-events-none absolute inset-0 h-full w-full" />
      </div>

      {/* Tools Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white px-3 py-2 shadow-sm">
        <div className="flex items-center gap-1.5">
          {['#000000', '#1e40af', '#dc2626', '#16a34a'].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setEraser(false);
                setPenColor(c);
              }}
              style={{ backgroundColor: c }}
              className={`h-8 w-8 cursor-pointer rounded-full border-2 ${
                !eraser && penColor === c ? 'border-amber-400 scale-110' : 'border-white'
              }`}
              aria-label={c}
            />
          ))}
          <button
            type="button"
            onClick={() => setEraser((e) => !e)}
            className={`min-h-[38px] cursor-pointer rounded-xl border px-3 text-xs font-extrabold ${
              eraser ? 'border-rose-500 bg-rose-50 text-rose-800' : 'border-slate-200 bg-slate-50 text-[var(--ink)]'
            }`}
          >
            سڕینەوە
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPenSize((s) => (s === 28 ? 42 : s === 42 ? 16 : 28))}
            className="min-h-[38px] cursor-pointer rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-extrabold text-[var(--ink)]"
          >
            قەڵەم: {penSize}
          </button>
          <button
            type="button"
            onClick={playGuideAnim}
            className="min-h-[38px] cursor-pointer rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-extrabold text-emerald-800"
          >
            ▶ نیشاندان
          </button>
          <button
            type="button"
            onClick={clearDrawing}
            className="min-h-[38px] cursor-pointer rounded-xl border border-slate-200 bg-slate-100 px-3 text-xs font-extrabold text-[var(--ink)]"
          >
            پاککردنەوە
          </button>
        </div>
      </div>
    </div>
  );
};
