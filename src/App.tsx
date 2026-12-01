import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Crop,
  Download,
  ImagePlus,
  Move,
  Palette,
  Pipette,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { formatDateInput, getCalendarDayInfo } from './calendarData';
import { buildPersonEmphasizedCanvas } from './personSegment';
import RitualOverlay from './RitualOverlay';
import {
  AspectRatio,
  CalendarStyle,
  EXPORT_DIMENSIONS,
  PREVIEW_DIMENSIONS,
  extractSmartInkPalette,
  renderCalendarToCanvas,
} from './renderCalendar';

const PRESET_INKS = ['#1A5C3A', '#C42E38', '#222422'];
const BASE = import.meta.env.BASE_URL;
const DEFAULT_SAMPLE_PHOTOS = [
  `${BASE}assets/sample-saltlake.jpg`,
  `${BASE}assets/sample-alpine.jpg`,
  `${BASE}assets/sample-bg-1.jpg`,
  `${BASE}assets/sample-bg-2.jpg`,
  `${BASE}assets/sample-bg-3.jpg`,
  `${BASE}assets/sample-bg-4.jpg`,
  `${BASE}assets/sample-bg-5.jpg`,
];
const RITUAL_SEEN_KEY = 'daily_calendar_ritual_seen_date';

function shouldShowDailyRitual(todayStr: string): boolean {
  try {
    return window.localStorage.getItem(RITUAL_SEEN_KEY) !== todayStr;
  } catch {
    return true;
  }
}

function markDailyRitualSeen(todayStr: string): void {
  try {
    window.localStorage.setItem(RITUAL_SEEN_KEY, todayStr);
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export default function App() {
  const todayStr = useMemo(() => formatDateInput(new Date()), []);
  const [showRitual, setShowRitual] = useState(() => shouldShowDailyRitual(todayStr));
  const [showFortunePill, setShowFortunePill] = useState(false);
  const [style, setStyle] = useState<CalendarStyle>('almanac');
  const [dateStr, setDateStr] = useState(todayStr);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('3:4');
  const [autoDominant, setAutoDominant] = useState('#22475D');
  const [autoAccent, setAutoAccent] = useState('#B53228');
  const [inkColor, setInkColor] = useState('#22475D');
  const [pickingColor, setPickingColor] = useState(false);

  // Calibrated frosted vellum (图1) + cinematic motion blur (图4/图5) defaults
  const [blur, setBlur] = useState(2);
  const [noise, setNoise] = useState(0.78);
  const [motionBlur, setMotionBlur] = useState(24);
  const [scratchSeed, setScratchSeed] = useState(101);

  const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
  const [isCustomPhoto, setIsCustomPhoto] = useState(false);
  const [emphasizedPhoto, setEmphasizedPhoto] = useState<HTMLCanvasElement | null>(null);
  const [personOnlyPhoto, setPersonOnlyPhoto] = useState<HTMLCanvasElement | null>(null);
  const [segmenting, setSegmenting] = useState(false);

  const [photoOffsetX, setPhotoOffsetX] = useState(0);
  const [photoOffsetY, setPhotoOffsetY] = useState(0);
  const [photoScale, setPhotoScale] = useState(1.25);
  const [showGestureHint, setShowGestureHint] = useState(false);
  const [showTransformHud, setShowTransformHud] = useState(false);
  const [mobileTool, setMobileTool] = useState<'photo' | 'ink' | 'effect' | 'ratio' | 'date'>(
    'photo'
  );
  const [mobileEffect, setMobileEffect] = useState<'blur' | 'noise' | 'motion'>('blur');

  const [noiseTexture, setNoiseTexture] = useState<HTMLImageElement | null>(null);
  const [bindingTexture, setBindingTexture] = useState<HTMLImageElement | null>(null);
  const [rivetTexture, setRivetTexture] = useState<HTMLImageElement | null>(null);
  const [hintTexture, setHintTexture] = useState<HTMLImageElement | null>(null);
  const [fontsReady, setFontsReady] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; scale: number } | null>(null);
  const hintTimerRef = useRef<number | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const hintShownOnceRef = useRef(false);

  const triggerGestureHint = () => {
    setShowGestureHint(true);
    if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => setShowGestureHint(false), 3200);
  };

  const flashTransformHud = () => {
    setShowGestureHint(false);
    setShowTransformHud(true);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => setShowTransformHud(false), 1400);
  };

  useEffect(() => {
    if (!showRitual && !hintShownOnceRef.current) {
      hintShownOnceRef.current = true;
      triggerGestureHint();
    }
  }, [showRitual]);

  useEffect(() => {
    return () => {
      if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    };
  }, []);

  const dayInfo = useMemo(() => getCalendarDayInfo(dateStr), [dateStr]);

  // Load web fonts (explicitly force-load Canvas-only local OTF faces) + static assets
  useEffect(() => {
    Promise.all([
      document.fonts.ready,
      document.fonts.load('400 32px "MADE Outer Sans Thin"'),
      document.fonts.load('500 32px "MADE Outer Sans"'),
    ]).finally(() => setFontsReady(true));
    loadImage(`${BASE}assets/frosted-noise.jpg`).then(setNoiseTexture).catch(() => {});
    loadImage(`${BASE}assets/rice-paper-texture.jpg`).then(setBindingTexture).catch(() => {});
    loadImage(`${BASE}assets/silver-rivet.jpg`).then(setRivetTexture).catch(() => {});
    loadImage(`${BASE}assets/todays-hint.png`).then(setHintTexture).catch(() => {});
    const initialPhoto =
      DEFAULT_SAMPLE_PHOTOS[Math.floor(Math.random() * DEFAULT_SAMPLE_PHOTOS.length)];
    loadImage(initialPhoto).then(setPhoto).catch(() => {});
  }, []);

  // Dual-track smart AUTO color extraction & local MediaPipe person segmentation whenever photo changes
  useEffect(() => {
    if (!photo) {
      setEmphasizedPhoto(null);
      setPersonOnlyPhoto(null);
      return;
    }
    const palette = extractSmartInkPalette(photo);
    setAutoDominant(palette.dominant);
    setAutoAccent(palette.accent);
    setInkColor(palette.recommended);

    // Lazy-load 4.5MB MediaPipe WASM ONLY for user-uploaded photos (preset backgrounds don't need segmentation)
    if (!isCustomPhoto) {
      setEmphasizedPhoto(null);
      setPersonOnlyPhoto(null);
      setSegmenting(false);
      return;
    }

    let cancelled = false;
    setSegmenting(true);
    buildPersonEmphasizedCanvas(photo).then((res) => {
      if (cancelled) return;
      setSegmenting(false);
      if (res) {
        setEmphasizedPhoto(res.emphasizedCanvas);
        setPersonOnlyPhoto(res.personOnlyCanvas);
        // Smart auto-frame: gently center detected person behind the calendar numeral
        if (res.hasPerson) {
          setPhotoScale(1.45);
          setPhotoOffsetX(Math.max(-0.85, Math.min(0.85, -res.personCenterX * 1.45)));
          setPhotoOffsetY(Math.max(-0.85, Math.min(0.85, -res.personCenterY * 1.35)));
        }
      } else {
        setEmphasizedPhoto(null);
        setPersonOnlyPhoto(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [photo, isCustomPhoto]);

  // Live canvas render
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const [w, h] = PREVIEW_DIMENSIONS[aspectRatio];
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    renderCalendarToCanvas(canvas, {
      style,
      day: dayInfo,
      aspectRatio,
      inkColor,
      blur,
      noise,
      motionBlur,
      scratchSeed,
      photo,
      emphasizedPhoto,
      personOnlyPhoto,
      photoOffsetX,
      photoOffsetY,
      photoScale,
      noiseTexture,
      bindingTexture,
      rivetTexture,
      hintTexture,
    });
  }, [
    style,
    dayInfo,
    aspectRatio,
    inkColor,
    blur,
    noise,
    motionBlur,
    scratchSeed,
    photo,
    emphasizedPhoto,
    personOnlyPhoto,
    photoOffsetX,
    photoOffsetY,
    photoScale,
    noiseTexture,
    bindingTexture,
    rivetTexture,
    hintTexture,
    fontsReady,
  ]);

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    loadImage(url)
      .then((img) => {
        setPhotoOffsetX(0);
        setPhotoOffsetY(0);
        setPhotoScale(1.2);
        setIsCustomPhoto(true);
        setPhoto(img);
        triggerGestureHint();
      })
      .finally(() => URL.revokeObjectURL(url));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pickingColor && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const sx = Math.round(((e.clientX - rect.left) / rect.width) * canvasRef.current.width);
      const sy = Math.round(((e.clientY - rect.top) / rect.height) * canvasRef.current.height);
      const ctx = canvasRef.current.getContext('2d');
      if (ctx) {
        const [r, g, b] = ctx.getImageData(
          Math.max(0, Math.min(canvasRef.current.width - 1, sx)),
          Math.max(0, Math.min(canvasRef.current.height - 1, sy)),
          1,
          1
        ).data;
        const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
        setInkColor(hex);
      }
      setPickingColor(false);
      return;
    }
    setShowGestureHint(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchRef.current = { dist: Math.max(10, dist), scale: photoScale };
      dragRef.current = null;
      flashTransformHud();
    } else if (pointersRef.current.size === 1) {
      pinchRef.current = null;
      dragRef.current = { x: e.clientX, y: e.clientY, ox: photoOffsetX, oy: photoOffsetY };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return;
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Two-finger pinch-to-zoom on touch screens
    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const nextScale = pinchRef.current.scale * (dist / pinchRef.current.dist);
      setPhotoScale(Number(Math.max(0.6, Math.min(2.6, nextScale)).toFixed(2)));
      flashTransformHud();
      return;
    }

    // Single-finger / mouse drag pan
    if (!dragRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const dx = (e.clientX - dragRef.current.x) / (rect.width * 0.45);
    const dy = (e.clientY - dragRef.current.y) / (rect.height * 0.45);
    setPhotoOffsetX(Math.max(-1, Math.min(1, dragRef.current.ox + dx)));
    setPhotoOffsetY(Math.max(-1, Math.min(1, dragRef.current.oy + dy)));
    if (Math.hypot(e.clientX - dragRef.current.x, e.clientY - dragRef.current.y) > 4) {
      flashTransformHud();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Clicking the bottom scratch-off strip cycles organic scratch shapes without adding UI clutter
    if (pointersRef.current.size === 1 && dragRef.current && canvasRef.current) {
      const moved = Math.hypot(e.clientX - dragRef.current.x, e.clientY - dragRef.current.y);
      if (moved < 4) {
        const rect = canvasRef.current.getBoundingClientRect();
        const relY = (e.clientY - rect.top) / rect.height;
        if (relY > 0.72 && relY < 0.89) {
          setScratchSeed((s) => s + 29);
        }
      }
    }

    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 1) {
      const [remaining] = Array.from(pointersRef.current.values());
      pinchRef.current = null;
      dragRef.current = { x: remaining.x, y: remaining.y, ox: photoOffsetX, oy: photoOffsetY };
    } else if (pointersRef.current.size === 0) {
      pinchRef.current = null;
      dragRef.current = null;
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    setPhotoScale((s) => Number(Math.max(0.6, Math.min(2.6, s + delta)).toFixed(2)));
    flashTransformHud();
  };

  const handleExport = async () => {
    await document.fonts.ready;
    const [w, h] = EXPORT_DIMENSIONS[aspectRatio];
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = w;
    exportCanvas.height = h;
    renderCalendarToCanvas(exportCanvas, {
      style,
      day: dayInfo,
      aspectRatio,
      inkColor,
      blur,
      noise,
      motionBlur,
      scratchSeed,
      photo,
      emphasizedPhoto,
      personOnlyPhoto,
      photoOffsetX,
      photoOffsetY,
      photoScale,
      noiseTexture,
      bindingTexture,
      rivetTexture,
      hintTexture,
    });
    const link = document.createElement('a');
    link.download = `calendar-${dateStr}-${aspectRatio.replace(':', 'x')}.png`;
    link.href = exportCanvas.toDataURL('image/png');
    link.click();
  };

  return (
    <div className="h-dvh w-screen overflow-hidden bg-[#F2F2ED] text-[#1A1B19] flex flex-col sm:flex-row relative">
      {/* Subtle gallery light-mode vellum grain ground */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.14] mix-blend-multiply"
        style={{
          backgroundImage: `url(${BASE}assets/frosted-noise.jpg)`,
          backgroundSize: '260px 260px',
        }}
      />

      {/* Hidden File Input (shared by mobile dock & desktop rail) */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleUpload}
        className="hidden"
      />

      {/* Mobile Top Minimal Frosted Header (iOS Photos / VSCO style: Style + Replay + Export) */}
      <header className="sm:hidden relative z-20 shrink-0 px-3 pt-2 pb-1 flex items-center justify-between gap-2">
        <div className="h-7 w-[124px] p-0.5 frosted-panel rounded-[8px] grid grid-cols-2 gap-0.5">
          {([
            { id: 'almanac', label: '黄历' },
            { id: 'bauhaus', label: '今日签' },
          ] as { id: CalendarStyle; label: string }[]).map((item) => (
            <button
              key={item.id}
              onClick={() => setStyle(item.id)}
              className={`text-[11px] font-semibold rounded-[6px] transition-all ${
                style === item.id
                  ? 'bg-white text-[#1A1B19] shadow-[0_1px_2px_rgba(20,22,20,0.08)]'
                  : 'text-[#656862]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowRitual(true)}
            title="重温今日签仪"
            aria-label="重温今日签仪"
            className="h-7 w-7 flex items-center justify-center frosted-panel rounded-[8px] text-[#52544F] active:scale-95 transition-transform"
          >
            <Sparkles className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="h-7 px-3 inline-flex items-center gap-1 rounded-[8px] bg-[#1A1B19]/92 active:bg-[#1A1B19] text-white text-[11px] font-semibold tracking-wide shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
          >
            <Download className="w-3 h-3" /> 保存
          </button>
        </div>
      </header>

      {/* Preview Stage (Always ~75% height unobstructed on mobile; > 70% width on desktop) */}
      <main className="flex-1 min-h-0 min-w-0 flex items-center justify-center px-3 py-2 sm:p-5 lg:p-7 relative overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          className={`max-h-full max-w-full w-auto h-auto rounded-[4px] shadow-[0_20px_56px_rgba(18,20,18,0.16)] touch-none select-none ${
            pickingColor ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
          }`}
        />
        {showFortunePill && !showRitual && (
          <div
            className="absolute top-3.5 left-1/2 -translate-x-1/2 z-10 inline-flex items-center gap-2 px-3 py-1 rounded-full frosted-panel text-[11px] whitespace-nowrap animate-ritual-reveal"
            style={{ color: inkColor }}
          >
            <span className="font-semibold tracking-wider">{dayInfo.fortuneLevel}</span>
            <span className="opacity-35">·</span>
            <span className="font-medium text-[#1A1B19]">{dayInfo.luckyPhrase}</span>
            <span className="opacity-35 hidden sm:inline">·</span>
            <span className="font-mono text-[10px] opacity-75 hidden sm:inline">
              吉时 {dayInfo.luckyHoursPair[0]}
            </span>
            <button
              type="button"
              onClick={() => setShowFortunePill(false)}
              aria-label="关闭今日签提示"
              className="ml-0.5 opacity-55 hover:opacity-100 transition-opacity cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
        {segmenting && (
          <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full frosted-chip text-[11px] font-medium text-[#1A1B19]">
            AI 人物识别中…
          </div>
        )}
        {/* Auto-dismissing 3s frosted-glass gesture hint pill (mobile & desktop) */}
        {showGestureHint && !showTransformHud && !showRitual && (
          <div className="pointer-events-none absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-10 inline-flex items-center gap-1.5 px-3 py-1 rounded-full frosted-panel text-[11px] font-medium text-[#353733] whitespace-nowrap animate-ritual-reveal">
            <Move className="w-3 h-3 opacity-70" />
            <span>单指拖动 · 双指缩放底图</span>
          </div>
        )}
        {/* Live transform HUD pill while dragging/pinching/zooming + one-tap reset */}
        {showTransformHud && !showRitual && (
          <div className="absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-10 inline-flex items-center gap-2 px-3 py-1 rounded-full frosted-panel text-[11px] text-[#1A1B19] whitespace-nowrap">
            <span className="font-mono font-medium">{photoScale.toFixed(2)}×</span>
            <button
              type="button"
              onClick={() => {
                setPhotoOffsetX(0);
                setPhotoOffsetY(0);
                setPhotoScale(1.2);
                flashTransformHud();
              }}
              aria-label="复位构图"
              className="inline-flex items-center gap-1 text-[10.5px] opacity-70 hover:opacity-100 transition-opacity cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" /> 复位
            </button>
          </div>
        )}
      </main>

      {/* Mobile Bottom 2-Layer Frosted Photo-Editor Dock (iOS Photos / VSCO style — NEVER covers the photo) */}
      <section
        aria-label="移动端精修工具栏"
        className="sm:hidden relative z-20 shrink-0 mx-2.5 mb-[max(8px,env(safe-area-inset-bottom))] rounded-[16px] frosted-panel px-3 pt-2.5 pb-2 space-y-2"
      >
        {/* Active Single-Control Strip (fixed uniform height across all 5 tabs — zero layout shift) */}
        <div className="h-[58px] flex items-center">
          {mobileTool === 'photo' && (
            <div className="w-full flex items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 h-8 flex items-center justify-center gap-1.5 text-[11.5px] font-semibold bg-[#1A1B19]/90 active:bg-[#1A1B19] text-white rounded-[8px] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
              >
                <Upload className="w-3.5 h-3.5" /> 上传照片
              </button>
              <button
                type="button"
                onClick={() => {
                  setPhotoOffsetX(0);
                  setPhotoOffsetY(0);
                  setPhotoScale(1.2);
                }}
                className="h-8 px-3 inline-flex items-center gap-1 text-[11px] font-medium frosted-chip rounded-[8px] text-[#353733]"
              >
                <RotateCcw className="w-3 h-3" /> 复位构图
              </button>
            </div>
          )}

          {mobileTool === 'ink' && (
            <div className="w-full flex items-center gap-1.5">
              <div className="flex-1 h-8 p-0.5 frosted-well rounded-[8px] grid grid-cols-5 gap-1">
                {[autoDominant, autoAccent, ...PRESET_INKS].map((c, idx) => (
                  <button
                    key={`${idx}-${c}`}
                    type="button"
                    onClick={() => {
                      setInkColor(c);
                      setPickingColor(false);
                    }}
                    title={c}
                    className={`rounded-[6px] transition-all ${
                      inkColor === c
                        ? 'ring-1.5 ring-[#1A1B19] ring-offset-1 ring-offset-white/80'
                        : 'opacity-80'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={() => setPickingColor((p) => !p)}
                title="从画布图片吸色"
                className={`h-8 px-2.5 shrink-0 inline-flex items-center gap-1 rounded-[8px] text-[11px] font-medium transition-colors ${
                  pickingColor
                    ? 'bg-[#1A1B19]/90 text-white'
                    : 'frosted-chip text-[#353733]'
                }`}
              >
                <Pipette className="w-3.5 h-3.5" /> {pickingColor ? '点图吸色' : '吸色'}
              </button>
            </div>
          )}

          {mobileTool === 'effect' && (
            <div className="w-full space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="h-6 p-0.5 frosted-well rounded-[7px] grid grid-cols-3 gap-0.5">
                  {([
                    { id: 'blur', label: '模糊' },
                    { id: 'noise', label: style === 'bauhaus' ? '密度' : '噪点' },
                    { id: 'motion', label: '动感' },
                  ] as const).map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setMobileEffect(sub.id)}
                      className={`px-2.5 text-[10.5px] font-medium rounded-[5px] transition-all ${
                        mobileEffect === sub.id
                          ? 'bg-white/95 text-[#1A1B19] font-semibold shadow-[0_1px_2px_rgba(20,22,20,0.08)]'
                          : 'text-[#656862]'
                      }`}
                    >
                      {sub.label}
                    </button>
                  ))}
                </div>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[5px] frosted-chip text-[#1A1B19]">
                  {mobileEffect === 'blur'
                    ? blur
                    : mobileEffect === 'noise'
                    ? Math.round(noise * 100)
                    : motionBlur}
                </span>
              </div>
              {mobileEffect === 'blur' && (
                <input
                  type="range"
                  min={0}
                  max={32}
                  step={1}
                  value={blur}
                  onChange={(e) => setBlur(Number(e.target.value))}
                  className="w-full pill-slider-touch"
                />
              )}
              {mobileEffect === 'noise' && (
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.02}
                  value={noise}
                  onChange={(e) => setNoise(Number(e.target.value))}
                  className="w-full pill-slider-touch"
                />
              )}
              {mobileEffect === 'motion' && (
                <input
                  type="range"
                  min={0}
                  max={36}
                  step={1}
                  value={motionBlur}
                  onChange={(e) => setMotionBlur(Number(e.target.value))}
                  className="w-full pill-slider-touch"
                />
              )}
            </div>
          )}

          {mobileTool === 'ratio' && (
            <div className="w-full h-8 p-0.5 frosted-well rounded-[8px] grid grid-cols-3 gap-1">
              {(['9:16', '3:4', '1:1'] as AspectRatio[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setAspectRatio(r)}
                  className={`flex items-center justify-center gap-1.5 rounded-[6px] text-[11px] font-mono transition-all ${
                    aspectRatio === r
                      ? 'bg-white/95 text-[#1A1B19] font-semibold shadow-[0_1px_3px_rgba(20,22,20,0.08)]'
                      : 'text-[#656862]'
                  }`}
                >
                  {r === '9:16' && <span className="w-2 h-3 border-[1.4px] border-current rounded-[1.5px]" />}
                  {r === '3:4' && <span className="w-2.5 h-3 border-[1.4px] border-current rounded-[1.5px]" />}
                  {r === '1:1' && <span className="w-2.5 h-2.5 border-[1.4px] border-current rounded-[1.5px]" />}
                  <span>{r}</span>
                </button>
              ))}
            </div>
          )}

          {mobileTool === 'date' && (
            <div className="w-full flex items-center gap-2">
              <input
                type="date"
                value={dateStr}
                onChange={(e) => e.target.value && setDateStr(e.target.value)}
                className="flex-1 min-w-0 h-8 px-2.5 text-[11.5px] font-medium frosted-chip rounded-[8px] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setDateStr(todayStr)}
                className="h-8 px-3 text-[11.5px] font-semibold frosted-chip rounded-[8px]"
              >
                今天
              </button>
            </div>
          )}
        </div>

        {/* Bottom Single-Row 5-Icon Tool Selector */}
        <div className="grid grid-cols-5 gap-1 pt-1 border-t border-black/[0.05]">
          {([
            { id: 'photo', label: '照片', Icon: ImagePlus },
            { id: 'ink', label: '墨色', Icon: Palette },
            { id: 'effect', label: '质感', Icon: SlidersHorizontal },
            { id: 'ratio', label: '画幅', Icon: Crop },
            { id: 'date', label: '日期', Icon: Calendar },
          ] as const).map(({ id, label, Icon }) => {
            const active = mobileTool === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setMobileTool(id);
                  if (id !== 'ink') setPickingColor(false);
                }}
                className={`py-1 rounded-[8px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active
                    ? 'bg-white/90 text-[#1A1B19] shadow-[0_1px_2px_rgba(20,22,20,0.06)]'
                    : 'text-[#6D706A]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="text-[9.5px] font-medium leading-none">{label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Desktop Floating Frosted Control Rail (640px+ untouched) */}
      <aside className="hidden sm:flex relative z-10 sm:w-[220px] md:w-[236px] lg:w-[254px] shrink-0 my-3 mr-3 rounded-[14px] frosted-panel px-3.5 py-3 flex-col justify-between gap-2 overflow-hidden">
        <div className="space-y-2">
          {/* 0. Style Switcher (黄历 | 今日签) */}
          <div className="h-7 p-0.5 frosted-well rounded-[8px] grid grid-cols-2 gap-1">
            {([
              { id: 'almanac', label: '黄历' },
              { id: 'bauhaus', label: '今日签' },
            ] as { id: CalendarStyle; label: string }[]).map((item) => (
              <button
                key={item.id}
                onClick={() => setStyle(item.id)}
                className={`text-[11px] font-semibold rounded-[6px] transition-all ${
                  style === item.id
                    ? 'bg-white/92 text-[#1A1B19] shadow-[0_1px_3px_rgba(20,22,20,0.08)]'
                    : 'text-[#656862] hover:text-[#1A1B19]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* 1. Date */}
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={dateStr}
              onChange={(e) => e.target.value && setDateStr(e.target.value)}
              className="flex-1 min-w-0 h-7 px-2 text-[11px] font-medium frosted-chip rounded-[8px] focus:outline-none focus:border-[#1A1B19]/40"
            />
            <button
              onClick={() => setDateStr(todayStr)}
              className="h-7 px-2 text-[11px] font-semibold frosted-chip rounded-[8px] transition-colors"
            >
              今
            </button>
            <button
              type="button"
              onClick={() => setShowRitual(true)}
              title="重温今日签仪"
              aria-label="重温今日签仪"
              className="h-7 w-7 shrink-0 flex items-center justify-center frosted-chip rounded-[8px] text-[#52544F] hover:text-[#1A1B19] transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 2. Photo Upload */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 h-7 flex items-center justify-center gap-1.5 text-[11px] font-semibold bg-[#1A1B19]/88 hover:bg-[#1A1B19] backdrop-blur-md text-white rounded-[8px] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_2px_6px_rgba(20,22,20,0.12)] transition-colors"
            >
              <Upload className="w-3 h-3" /> 上传照片
            </button>
            <button
              onClick={() => {
                setPhotoOffsetX(0);
                setPhotoOffsetY(0);
                setPhotoScale(1.2);
              }}
              title="Reset"
              className="h-7 w-7 flex items-center justify-center frosted-chip rounded-[8px] transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>

          {/* 3. Ink Color Palette Bar */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-[#52544F]">
              <span>墨色</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[5px] frosted-chip text-[#353733]">
                {pickingColor ? '点击画布吸色' : inkColor}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <div className="flex-1 h-7 p-0.5 frosted-well rounded-[8px] grid grid-cols-5 gap-1">
                {[autoDominant, autoAccent, ...PRESET_INKS].map((c, idx) => (
                  <button
                    key={`${idx}-${c}`}
                    onClick={() => {
                      setInkColor(c);
                      setPickingColor(false);
                    }}
                    title={c}
                    className={`rounded-[5px] transition-all ${
                      inkColor === c
                        ? 'ring-1.5 ring-[#1A1B19] ring-offset-1 ring-offset-white/80'
                        : 'opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <button
                onClick={() => setPickingColor((p) => !p)}
                title="从画布图片吸色"
                className={`h-7 w-7 shrink-0 flex items-center justify-center rounded-[8px] transition-colors ${
                  pickingColor
                    ? 'bg-[#1A1B19]/90 text-white border border-[#1A1B19]'
                    : 'frosted-chip text-[#353733]'
                }`}
              >
                <Pipette className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* 4. Gaussian Blur */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-[#52544F]">
              <span>高斯模糊</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[5px] frosted-chip text-[#1A1B19]">
                {blur}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={32}
              step={1}
              value={blur}
              onChange={(e) => setBlur(Number(e.target.value))}
              className="w-full pill-slider"
            />
          </div>

          {/* 5. Frosted Paper Noise / ASCII Density */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-[#52544F]">
              <span>{style === 'bauhaus' ? 'ASCII 密度' : '硫酸纸噪点'}</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[5px] frosted-chip text-[#1A1B19]">
                {Math.round(noise * 100)}
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.02}
              value={noise}
              onChange={(e) => setNoise(Number(e.target.value))}
              className="w-full pill-slider"
            />
          </div>

          {/* 6. Background Motion Blur */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-[#52544F]">
              <span>背景动感</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[5px] frosted-chip text-[#1A1B19]">
                {motionBlur}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={36}
              step={1}
              value={motionBlur}
              onChange={(e) => setMotionBlur(Number(e.target.value))}
              className="w-full pill-slider"
            />
          </div>

          {/* 7. Aspect Ratio Icon Segmented Control */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-[#52544F]">
              <span>画幅</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-[5px] frosted-chip text-[#1A1B19]">
                {aspectRatio}
              </span>
            </div>
            <div className="h-7 p-0.5 frosted-well rounded-[8px] grid grid-cols-3 gap-1">
              {(['9:16', '3:4', '1:1'] as AspectRatio[]).map((r) => (
                <button
                  key={r}
                  onClick={() => setAspectRatio(r)}
                  className={`flex items-center justify-center rounded-[6px] transition-all ${
                    aspectRatio === r
                      ? 'bg-white/92 text-[#1A1B19] shadow-[0_1px_3px_rgba(20,22,20,0.08)]'
                      : 'text-[#656862] hover:text-[#1A1B19]'
                  }`}
                >
                  {r === '9:16' && <span className="w-2 h-3 border-[1.4px] border-current rounded-[1.5px]" />}
                  {r === '3:4' && <span className="w-2.5 h-3 border-[1.4px] border-current rounded-[1.5px]" />}
                  {r === '1:1' && <span className="w-2.5 h-2.5 border-[1.4px] border-current rounded-[1.5px]" />}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Desktop Save PNG CTA */}
        <button
          onClick={handleExport}
          className="w-full h-8 flex items-center justify-center gap-1.5 bg-[#1A1B19]/90 hover:bg-[#1A1B19] backdrop-blur-md text-white text-[11px] font-semibold tracking-wide rounded-[8px] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_4px_12px_rgba(20,22,20,0.14)] transition-colors"
        >
          <Download className="w-3.5 h-3.5" /> 保存 PNG · {EXPORT_DIMENSIONS[aspectRatio].join('×')}
        </button>
      </aside>

      {showRitual && (
        <RitualOverlay
          day={dayInfo}
          inkColor={inkColor}
          blur={blur}
          noise={noise}
          motionBlur={motionBlur}
          scratchSeed={scratchSeed}
          photo={photo}
          emphasizedPhoto={emphasizedPhoto}
          personOnlyPhoto={personOnlyPhoto}
          photoOffsetX={photoOffsetX}
          photoOffsetY={photoOffsetY}
          photoScale={photoScale}
          noiseTexture={noiseTexture}
          bindingTexture={bindingTexture}
          rivetTexture={rivetTexture}
          hintTexture={hintTexture}
          fontsReady={fontsReady}
          onSyncStyle={setStyle}
          onCycleScratch={() => setScratchSeed((s) => s + 17)}
          onEnterStudio={(chosen) => {
            setStyle(chosen);
            markDailyRitualSeen(todayStr);
            setShowRitual(false);
            setShowFortunePill(true);
          }}
          onUploadAndEnter={(chosen) => {
            setStyle(chosen);
            markDailyRitualSeen(todayStr);
            setShowRitual(false);
            setShowFortunePill(true);
            fileInputRef.current?.click();
          }}
          onSkip={() => {
            markDailyRitualSeen(todayStr);
            setShowRitual(false);
          }}
        />
      )}
    </div>
  );
}
