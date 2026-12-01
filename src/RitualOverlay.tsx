import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, RefreshCw, SlidersHorizontal, Upload, X } from 'lucide-react';
import { CalendarDayInfo } from './calendarData';
import {
  CalendarStyle,
  PREVIEW_DIMENSIONS,
  getCalendarCardRect,
  renderCalendarToCanvas,
} from './renderCalendar';

interface RitualOverlayProps {
  day: CalendarDayInfo;
  inkColor: string;
  blur: number;
  noise: number;
  motionBlur: number;
  scratchSeed: number;
  photo: HTMLImageElement | null;
  emphasizedPhoto: HTMLCanvasElement | null;
  personOnlyPhoto: HTMLCanvasElement | null;
  photoOffsetX: number;
  photoOffsetY: number;
  photoScale: number;
  noiseTexture: HTMLImageElement | null;
  bindingTexture: HTMLImageElement | null;
  rivetTexture: HTMLImageElement | null;
  hintTexture: HTMLImageElement | null;
  fontsReady: boolean;
  onSyncStyle: (style: CalendarStyle) => void;
  onCycleScratch: () => void;
  onEnterStudio: (style: CalendarStyle) => void;
  onUploadAndEnter: (style: CalendarStyle) => void;
  onSkip: () => void;
}

const [POSTER_W, POSTER_H] = PREVIEW_DIMENSIONS['3:4'];

const LAST_STYLE_KEY = 'daily_calendar_last_ritual_style';

function drawRitualStyle(): CalendarStyle {
  try {
    const prev = window.sessionStorage.getItem(LAST_STYLE_KEY) as CalendarStyle | null;
    if (prev === 'almanac') return 'bauhaus';
    if (prev === 'bauhaus') return 'almanac';
  } catch {
    // Ignore storage errors
  }
  return Math.random() < 0.5 ? 'almanac' : 'bauhaus';
}

export default function RitualOverlay({
  day,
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
  onSyncStyle,
  onCycleScratch,
  onEnterStudio,
  onUploadAndEnter,
  onSkip,
}: RitualOverlayProps) {
  // First open is 50/50 random; subsequent replays alternate so you never get stuck on one style
  const [style, setStyle] = useState<CalendarStyle>(drawRitualStyle);
  const [stage, setStage] = useState<'sealed' | 'tearing' | 'unveiled' | 'revealed'>('sealed');
  const [dragProgress, setDragProgress] = useState(0);
  const [closing, setClosing] = useState(false);

  const backdropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cardCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const coverRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const timersRef = useRef<number[]>([]);

  const isBauhaus = style === 'bauhaus';
  const isRevealed = stage === 'revealed';
  const isUnveiled = stage === 'unveiled';

  // Exact card geometry inside the 3:4 poster so the card stays 100% pixel-locked while backdrop fades in behind it
  const cardRect = useMemo(
    () => getCalendarCardRect(POSTER_W, POSTER_H, style, '3:4'),
    [style]
  );

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(LAST_STYLE_KEY, style);
    } catch {
      // Ignore storage errors
    }
    onSyncStyle(style);
  }, [style, onSyncStyle]);

  // Render Backdrop Layer (opacity 0 -> 1 behind the stationary card) + Card Layer (pixel-locked on top)
  useEffect(() => {
    const shared = {
      style,
      day,
      aspectRatio: '3:4' as const,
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
    };

    const backdropCanvas = backdropCanvasRef.current;
    if (backdropCanvas) {
      if (backdropCanvas.width !== POSTER_W || backdropCanvas.height !== POSTER_H) {
        backdropCanvas.width = POSTER_W;
        backdropCanvas.height = POSTER_H;
      }
      renderCalendarToCanvas(backdropCanvas, { ...shared, backdropOnly: true });
    }

    const cardCanvas = cardCanvasRef.current;
    if (cardCanvas) {
      if (cardCanvas.width !== cardRect.pw || cardCanvas.height !== cardRect.ph) {
        cardCanvas.width = cardRect.pw;
        cardCanvas.height = cardRect.ph;
      }
      renderCalendarToCanvas(cardCanvas, { ...shared, cardOnly: true });
    }
  }, [
    style,
    cardRect,
    day,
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

  const completeTear = () => {
    if (stage !== 'sealed') return;
    setStage('tearing');
    setDragProgress(1);
    // 1. Cover finishes peeling off (480ms), leaving the bare background-free card completely still
    const t1 = window.setTimeout(() => {
      setStage('unveiled');
    }, 480);
    // 2. Hold the bare card for ~1.5s so the user savors the fortune before the backdrop slowly fades in behind it
    const t2 = window.setTimeout(() => {
      setStage('revealed');
    }, 1980);
    timersRef.current.push(t1, t2);
  };

  const handleClose = (action: () => void) => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(action, 200);
  };

  const handleCoverPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stage !== 'sealed') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { x: e.clientX, y: e.clientY, moved: false };
  };

  const handleCoverPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current || stage !== 'sealed') return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.hypot(dx, dy) > 5) dragStartRef.current.moved = true;

    const rect = coverRef.current?.getBoundingClientRect();
    if (isBauhaus) {
      const span = Math.max(140, (rect?.width || 240) * 0.78);
      setDragProgress(Math.max(0, Math.min(1, dx / span)));
    } else {
      const span = Math.max(160, (rect?.height || 360) * 0.58);
      setDragProgress(Math.max(0, Math.min(1, dy / span)));
    }
  };

  const handleCoverPointerUp = () => {
    if (!dragStartRef.current || stage !== 'sealed') return;
    const { moved } = dragStartRef.current;
    dragStartRef.current = null;
    if (!moved || dragProgress >= 0.44) {
      completeTear();
    } else {
      setDragProgress(0);
    }
  };

  const handleSwapTicket = () => {
    setStyle((prev) => (prev === 'almanac' ? 'bauhaus' : 'almanac'));
    onCycleScratch();
  };

  const mm = String(day.month).padStart(2, '0');
  const dd = String(day.day).padStart(2, '0');
  const ganChar = day.ganZhiYear.slice(0, 1);
  const zhiChar = day.ganZhiYear.slice(1, 2);
  const weekdayShort = day.weekdayEn.slice(0, 3);
  const monthShort = day.monthEn.slice(0, 3);

  const coverTransform = isBauhaus
    ? `translateX(${dragProgress * 108}%) rotate(${dragProgress * 5}deg)`
    : `translateY(${dragProgress * 106}%) translateX(${dragProgress * 14}%) rotate(${dragProgress * -8}deg)`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isRevealed ? '今日签成品预览' : '撕开今日签'}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center p-5 sm:p-8 bg-[#F2F2ED] overflow-hidden select-none transition-opacity duration-250 ${
        closing ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle gallery paper grain ground */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.14] mix-blend-multiply"
        style={{
          backgroundImage: `url(${import.meta.env.BASE_URL}assets/frosted-noise.jpg)`,
          backgroundSize: '260px 260px',
        }}
      />

      {/* Top-right whisper-quiet Skip button */}
      <button
        type="button"
        onClick={() => handleClose(onSkip)}
        className="absolute top-5 right-6 z-30 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium frosted-chip text-[#52544F] hover:text-[#1A1B19] transition-colors cursor-pointer"
      >
        跳过 <X className="w-3 h-3 opacity-65" />
      </button>

      {/* Top Fortune Pill (fades in quietly once unveiled/revealed) */}
      <div
        className={`relative z-20 mb-3 inline-flex items-center gap-2 px-3.5 py-1 rounded-full frosted-panel text-[11.5px] whitespace-nowrap transition-opacity duration-700 ${
          isUnveiled || isRevealed ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        style={{ color: inkColor }}
      >
        <span className="font-semibold tracking-wider">{day.fortuneLevel}</span>
        <span className="opacity-35">·</span>
        <span className="font-medium text-[#1A1B19]">{day.luckyPhrase}</span>
        <span className="opacity-35 hidden sm:inline">·</span>
        <span className="font-mono text-[10px] opacity-75 hidden sm:inline">
          吉时 {day.luckyHoursPair[0]}
        </span>
      </div>

      {/* Single Pixel-Locked 3:4 Stage: Card NEVER moves; ONLY backdrop opacity fades 0 -> 1 behind it */}
      <div className="relative z-20 flex-1 min-h-0 flex items-center justify-center w-full">
        <div
          className="relative"
          style={{
            aspectRatio: '3 / 4',
            width: 'min(100%, calc((100dvh - 156px) * 0.75), 510px)',
          }}
        >
          {/* LAYER A (Behind): Full-bleed motion-blurred backdrop — PURE opacity fade-in, zero movement */}
          <canvas
            ref={backdropCanvasRef}
            className={`absolute inset-0 w-full h-full block rounded-[4px] shadow-[0_24px_64px_rgba(18,20,18,0.18)] transition-opacity duration-[1100ms] ease-out ${
              isRevealed ? 'opacity-100' : 'opacity-0'
            }`}
          />

          {/* LAYER B (Front): Physical landing curve — exponential decel + rapid shadow tightening */}
          <div
            className="absolute"
            style={{
              left: `${(cardRect.px / POSTER_W) * 100}%`,
              top: `${(cardRect.py / POSTER_H) * 100}%`,
              width: `${(cardRect.pw / POSTER_W) * 100}%`,
              height: `${(cardRect.ph / POSTER_H) * 100}%`,
              transform: isRevealed
                ? 'scale(1) translate3d(0, 0, 0)'
                : `scale(${isBauhaus ? 1.45 : 1.12}) translate3d(0, -6px, 0)`,
              transformOrigin: 'center center',
              boxShadow: isRevealed
                ? '0 0 0 rgba(18, 20, 18, 0), 0 0 0 rgba(18, 20, 18, 0)'
                : '0 38px 84px rgba(18, 20, 18, 0.22), 0 10px 24px rgba(18, 20, 18, 0.10)',
              transition:
                'transform 780ms cubic-bezier(0.19, 1, 0.22, 1), box-shadow 560ms cubic-bezier(0.19, 1, 0.22, 1)',
            }}
          >
            <canvas ref={cardCanvasRef} className="w-full h-full block rounded-[2px]" />

            {/* Full-sheet Frosted-Vellum Tear-Off Cover (unmounted once unveiled) */}
            {!isUnveiled && !isRevealed && (
              <div
                ref={coverRef}
                role="button"
                tabIndex={0}
                aria-label={isBauhaus ? '向右揭开或轻点撕开今日签' : '向下撕开或轻点撕开今日黄历'}
                onPointerDown={handleCoverPointerDown}
                onPointerMove={handleCoverPointerMove}
                onPointerUp={handleCoverPointerUp}
                onPointerCancel={handleCoverPointerUp}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    completeTear();
                  }
                }}
                className={`absolute inset-x-0 bottom-0 ${
                  isBauhaus ? 'top-0 rounded-[2px]' : 'top-[5.2%] rounded-b-[2px]'
                } flex flex-col justify-between cursor-grab active:cursor-grabbing touch-none overflow-hidden shadow-[0_14px_36px_rgba(18,20,18,0.14)]`}
                style={{
                  containerType: 'inline-size',
                  padding: isBauhaus ? '5.2cqw 4cqw 6.5cqw' : '4.4cqw 4cqw 5.5cqw',
                  backgroundColor: 'rgba(248, 248, 245, 0.80)',
                  backdropFilter: 'blur(11px)',
                  WebkitBackdropFilter: 'blur(11px)',
                  color: inkColor,
                  borderTop: !isBauhaus
                    ? '1.5px dashed rgba(26,27,25,0.28)'
                    : '1px solid rgba(255,255,255,0.75)',
                  borderLeft: isBauhaus
                    ? '1.5px dashed rgba(26,27,25,0.28)'
                    : '1px solid rgba(255,255,255,0.65)',
                  borderRight: '1px solid rgba(255,255,255,0.65)',
                  borderBottom: '1px solid rgba(255,255,255,0.65)',
                  transform: coverTransform,
                  transformOrigin: isBauhaus ? 'left center' : 'top left',
                  opacity: Math.max(0, 1 - dragProgress * 0.96),
                  transition: dragStartRef.current
                    ? 'none'
                    : 'transform 0.48s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.44s ease',
                }}
              >
                <div
                  className="pointer-events-none absolute inset-0 opacity-[0.42] mix-blend-multiply"
                  style={{
                    backgroundImage: `url(${import.meta.env.BASE_URL}assets/frosted-noise.jpg)`,
                    backgroundSize: '210px 210px',
                  }}
                />

                {/* 1. Top Layered Watermark Header — Exact 1:1 Figma cqw proportions (63:200 & 63:392) */}
                <div className="relative flex items-center justify-center select-none">
                  {/* Back stacked year / date watermark */}
                  <div
                    className="text-center uppercase leading-[0.83] opacity-[0.16] whitespace-nowrap"
                    style={{
                      fontFamily: '"MADE Outer Sans", sans-serif',
                      fontSize: isBauhaus ? '7.65cqw' : '6.58cqw',
                      textShadow: '0 1px 2px rgba(0,0,0,0.12)',
                    }}
                  >
                    <div>{day.year}</div>
                    <div>
                      {mm}-{dd}
                    </div>
                  </div>
                  {/* Front overlaid title */}
                  <div
                    className="absolute inset-0 flex items-center justify-center uppercase whitespace-nowrap opacity-45"
                    style={{
                      fontSize: isBauhaus ? '6.2cqw' : '5.33cqw',
                      letterSpacing: '-0.05em',
                      textShadow: '0 1px 2px rgba(0,0,0,0.12)',
                    }}
                  >
                    {isBauhaus ? (
                      <>
                        <span style={{ fontFamily: '"MADE Outer Sans", sans-serif' }}>FORTUNE</span>
                        <span style={{ fontFamily: '"MADE Outer Sans Thin", sans-serif' }}>SLIP</span>
                      </>
                    ) : (
                      <span style={{ fontFamily: '"MADE Outer Sans", sans-serif' }}>ALMANAC</span>
                    )}
                  </div>
                </div>

                {/* 2. Center Emblem: 待 + Wide Hexagon (今日签 / 今日黄历) + 启 & Frosted Pill CTA — 1:1 Figma cqw */}
                <div
                  className="relative my-auto flex flex-col items-center justify-center"
                  style={{ gap: isBauhaus ? '11.5cqw' : '9.8cqw' }}
                >
                  <div
                    className="flex items-center justify-center"
                    style={{ gap: isBauhaus ? '2.4cqw' : '2.1cqw' }}
                  >
                    {/* Left circle: 待 — exact Figma 66:679 (46.96px ring, 3.8px bold stroke, 30.95px bold glyph) */}
                    <span
                      className="relative shrink-0 flex items-center justify-center font-bold leading-none"
                      style={{
                        width: isBauhaus ? '7.26cqw' : '6.24cqw',
                        height: isBauhaus ? '7.26cqw' : '6.24cqw',
                        fontSize: isBauhaus ? '4.78cqw' : '4.11cqw',
                        filter: 'drop-shadow(0 1px 1.2px rgba(0,0,0,0.12))',
                      }}
                    >
                      <svg viewBox="0 0 47 47" className="absolute inset-0 w-full h-full" fill="none">
                        <circle
                          cx="23.5"
                          cy="23.5"
                          r="21.5"
                          stroke="currentColor"
                          strokeWidth="3.8"
                        />
                      </svg>
                      <span className="relative" style={{ transform: 'translateY(-0.02em)' }}>
                        待
                      </span>
                    </span>

                    {/* Center wide 6-point hexagon badge (exact Figma visible polygon 42.3cqw / 36.4cqw) */}
                    <div
                      className="relative flex items-center justify-center"
                      style={{
                        width: isBauhaus ? '45.2cqw' : '40.5cqw',
                        height: isBauhaus ? '17.77cqw' : '16.48cqw',
                      }}
                    >
                      <svg
                        viewBox="0 0 274 115"
                        className="absolute inset-0 w-full h-full"
                        preserveAspectRatio="none"
                        fill="none"
                      >
                        <polygon
                          points="137,3.5 270.5,27 270.5,88 137,111.5 3.5,88 3.5,27"
                          stroke="currentColor"
                          strokeWidth="5.2"
                          strokeLinejoin="miter"
                        />
                      </svg>
                      <span
                        className="relative font-medium tracking-[-0.04em] whitespace-nowrap leading-none"
                        style={{ fontSize: isBauhaus ? '10.31cqw' : '8.86cqw' }}
                      >
                        {isBauhaus ? '今日签' : '今日黄历'}
                      </span>
                    </div>

                    {/* Right circle: 启 — exact Figma 66:679 */}
                    <span
                      className="relative shrink-0 flex items-center justify-center font-bold leading-none"
                      style={{
                        width: isBauhaus ? '7.26cqw' : '6.24cqw',
                        height: isBauhaus ? '7.26cqw' : '6.24cqw',
                        fontSize: isBauhaus ? '4.78cqw' : '4.11cqw',
                        filter: 'drop-shadow(0 1px 1.2px rgba(0,0,0,0.12))',
                      }}
                    >
                      <svg viewBox="0 0 47 47" className="absolute inset-0 w-full h-full" fill="none">
                        <circle
                          cx="23.5"
                          cy="23.5"
                          r="21.5"
                          stroke="currentColor"
                          strokeWidth="3.8"
                        />
                      </svg>
                      <span className="relative" style={{ transform: 'translateY(-0.02em)' }}>
                        启
                      </span>
                    </span>
                  </div>

                  {/* Luminous Frosted Pill CTA matching Figma 5.01cqw / 4.31cqw */}
                  <div
                    className="inline-flex items-center rounded-full border border-[#d4d4d4] font-normal shadow-[0_1px_2px_rgba(0,0,0,0.12)] whitespace-nowrap leading-none"
                    style={{
                      fontSize: isBauhaus ? '5.01cqw' : '4.31cqw',
                      padding: isBauhaus ? '1.6cqw 3.8cqw' : '1.4cqw 3.4cqw',
                      gap: isBauhaus ? '1.5cqw' : '1.3cqw',
                      backgroundImage:
                        'linear-gradient(99.3deg, rgba(255,255,255,0.96) 1.6%, rgba(255,255,255,0.34) 53%, rgba(255,255,255,0.96) 104%)',
                    }}
                  >
                    {isBauhaus ? (
                      <>
                        向右揭开或轻点{' '}
                        <ArrowRight
                          className="shrink-0 animate-ritual-nudge"
                          style={{ width: '4.4cqw', height: '4.4cqw' }}
                        />
                      </>
                    ) : (
                      <>
                        向下撕开或轻点{' '}
                        <ArrowDown
                          className="shrink-0"
                          style={{ width: '3.9cqw', height: '3.9cqw' }}
                        />
                      </>
                    )}
                  </div>
                </div>

                {/* 3. Bottom GanZhi Circle + Hexagon Stamps (exact tight 0.82cqw / 0.70cqw gap) & Date Metadata */}
                <div
                  className="relative flex flex-col items-center opacity-45 select-none"
                  style={{ gap: isBauhaus ? '2.4cqw' : '2.1cqw' }}
                >
                  {/* Exact Figma 66:677: 丙 (74.12x74.12) + 5.31px gap + 午 (68.61x79.22 tight non-square viewBox) */}
                  <div
                    className="flex items-center justify-center"
                    style={{ gap: isBauhaus ? '0.82cqw' : '0.7cqw' }}
                  >
                    <span
                      className="relative flex items-center justify-center font-medium leading-none"
                      style={{
                        width: isBauhaus ? '11.46cqw' : '9.85cqw',
                        height: isBauhaus ? '11.46cqw' : '9.85cqw',
                        fontSize: isBauhaus ? '6.83cqw' : '5.88cqw',
                      }}
                    >
                      <svg viewBox="0 0 74.12 74.12" className="absolute inset-0 w-full h-full" fill="none">
                        <circle
                          cx="37.06"
                          cy="37.06"
                          r="34.9"
                          stroke="currentColor"
                          strokeWidth="4.3"
                        />
                      </svg>
                      <span className="relative">{ganChar}</span>
                    </span>
                    <span
                      className="relative flex items-center justify-center font-medium leading-none"
                      style={{
                        width: isBauhaus ? '10.61cqw' : '9.12cqw',
                        height: isBauhaus ? '12.25cqw' : '10.53cqw',
                        fontSize: isBauhaus ? '6.83cqw' : '5.88cqw',
                      }}
                    >
                      <svg viewBox="0 0 68.61 79.22" className="absolute inset-0 w-full h-full" fill="none">
                        <polygon
                          points="34.305,2.5 66.4,21.0 66.4,58.22 34.305,76.72 2.21,58.22 2.21,21.0"
                          stroke="currentColor"
                          strokeWidth="4.3"
                          strokeLinejoin="miter"
                        />
                      </svg>
                      <span className="relative">{zhiChar}</span>
                    </span>
                  </div>
                  <div
                    className="flex items-center justify-center whitespace-nowrap"
                    style={{ gap: isBauhaus ? '2.2cqw' : '1.9cqw' }}
                  >
                    <span
                      className="tracking-[-0.03em] uppercase leading-none"
                      style={{
                        fontFamily: '"MADE Outer Sans", sans-serif',
                        fontSize: isBauhaus ? '3.42cqw' : '2.94cqw',
                      }}
                    >
                      {weekdayShort} {monthShort} {dd}
                    </span>
                    <span
                      className="rounded-full bg-current"
                      style={{
                        width: isBauhaus ? '0.85cqw' : '0.75cqw',
                        height: isBauhaus ? '0.85cqw' : '0.75cqw',
                      }}
                    />
                    <span
                      className="font-black tracking-[-0.02em] leading-none"
                      style={{
                        fontSize: isBauhaus ? '2.8cqw' : '2.41cqw',
                        fontWeight: 900,
                        WebkitTextStroke: '0.028em currentColor',
                      }}
                    >
                      {day.lunarShortCn}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom 3-Button Frosted Glass Dock (fades in smoothly as backdrop finishes materializing) */}
      <div
        className={`relative z-20 mt-3.5 inline-flex items-center gap-1.5 p-1.5 rounded-full frosted-panel transition-opacity duration-700 ${
          isRevealed ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          onClick={() => onUploadAndEnter(style)}
          className="h-8 px-4 rounded-full bg-[#1A1B19]/90 hover:bg-[#1A1B19] text-white text-[11.5px] font-semibold tracking-wide inline-flex items-center gap-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] transition-colors cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" /> 放入照片
        </button>
        <button
          type="button"
          onClick={handleSwapTicket}
          className="h-8 px-3.5 rounded-full frosted-chip text-[#1A1B19] text-[11.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3 h-3 opacity-75" /> 换一张签
        </button>
        <button
          type="button"
          onClick={() => handleClose(() => onEnterStudio(style))}
          className="h-8 px-3.5 rounded-full frosted-chip text-[#1A1B19] text-[11.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <SlidersHorizontal className="w-3 h-3 opacity-75" /> 精修
        </button>
      </div>
    </div>
  );
}
