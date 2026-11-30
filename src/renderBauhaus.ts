import { CalendarDayInfo } from './calendarData';

export interface BauhausRenderOptions {
  day: CalendarDayInfo;
  inkColor: string;
  blur: number;                              // frosted diffusion blur on underlying ASCII sheet (0..32)
  noise: number;                             // controls ASCII fineness & frosted grain (0.1..1.0)
  photo: HTMLImageElement | null;
  personOnlyPhoto: HTMLCanvasElement | null; // MediaPipe pure-white-bg isolated person
  photoOffsetX: number;
  photoOffsetY: number;
  photoScale: number;
  paperTexture: HTMLImageElement | null;     // public/assets/rice-paper-texture.jpg
  noiseTexture: HTMLImageElement | null;     // public/assets/frosted-noise.jpg
}

// Crisp halftone-style ASCII ramp inspired by "IN ART WE TRUST" (tiny light dots -> bold heavy glyphs)
const HALFTONE_ASCII_RAMP = ' .:;+*?S%#@';

// Cached 1:1 pixel-crisp monochromatic frosted micro-grain tile for strong tracing-paper noise
let cachedVellumGrain: HTMLCanvasElement | null = null;
function getVellumMicroGrain(): HTMLCanvasElement {
  if (cachedVellumGrain) return cachedVellumGrain;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  const d = img.data;
  let a = 424242;
  for (let i = 0; i < d.length; i += 4) {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    const v = Math.round(128 + (r - 0.5) * 124);
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  cachedVellumGrain = c;
  return c;
}

/** Regular vertical-point hexagon (matches Figma imgPolygon1 for 午). */
function drawVerticalHexagon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
}

/** Stretched 6-point hexagonal badge (matches Figma imgPolygon2 for 吉时). */
function drawWideHexagon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const cx = x + w / 2;
  const sideY = h * 0.25;
  ctx.beginPath();
  ctx.moveTo(cx, y);
  ctx.lineTo(x + w, y + sideY);
  ctx.lineTo(x + w, y + h - sideY);
  ctx.lineTo(cx, y + h);
  ctx.lineTo(x, y + h - sideY);
  ctx.lineTo(x, y + sideY);
  ctx.closePath();
  ctx.stroke();
}

/**
 * True-aspect, true-color ascii-magic portrait sheet (Layer 2 under frosted vellum).
 */
function buildAmbushAsciiSheet(
  w: number,
  h: number,
  opts: BauhausRenderOptions
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const oCtx = out.getContext('2d')!;
  oCtx.fillStyle = '#F7F8FA';
  oCtx.fillRect(0, 0, w, h);

  const src = opts.personOnlyPhoto || opts.photo;
  if (!src) return out;

  // Slightly coarser editorial grid (36..62 cols) so each variable-size ASCII glyph reads crisply like "IN ART WE TRUST"
  const cols = Math.round(36 + opts.noise * 26);
  const cellW = w / cols;
  const cellH = cellW * 1.38;
  const rows = Math.max(20, Math.floor(h / cellH));

  const sample = document.createElement('canvas');
  sample.width = cols;
  sample.height = rows;
  const sCtx = sample.getContext('2d')!;
  sCtx.fillStyle = '#FFFFFF';
  sCtx.fillRect(0, 0, cols, rows);

  const imgW = src instanceof HTMLImageElement ? src.naturalWidth || src.width : src.width;
  const imgH = src instanceof HTMLImageElement ? src.naturalHeight || src.height : src.height;
  const baseScale = Math.max(w / imgW, h / imgH);
  const drawW = (imgW * baseScale * opts.photoScale) / cellW;
  const drawH = (imgH * baseScale * opts.photoScale) / cellH;
  const drawX = (cols - drawW) / 2 + (opts.photoOffsetX * w * 0.55) / cellW;
  const drawY = (rows - drawH) / 2 + (opts.photoOffsetY * h * 0.55) / cellH;

  sCtx.filter = 'saturate(1.28) contrast(1.22)';
  sCtx.drawImage(src, drawX, drawY, drawW, drawH);
  sCtx.filter = 'none';

  const imgData = sCtx.getImageData(0, 0, cols, rows).data;

  oCtx.textAlign = 'center';
  oCtx.textBaseline = 'middle';

  const maxIdx = HALFTONE_ASCII_RAMP.length - 1;
  // Pre-build 6 discrete font-size buckets (0.56x tiny light dots -> 1.24x bold dark glyphs) for fast halftone scale variation
  const sizeBuckets = [0.56, 0.70, 0.84, 0.98, 1.12, 1.26].map(
    (s) => `700 ${Math.max(4, Math.round(cellH * s))}px "SF Mono", "Menlo", "Monaco", monospace`
  );
  const lums = new Float32Array(cols * rows);
  for (let i = 0; i < lums.length; i++) {
    const p = i * 4;
    lums[i] = (0.299 * imgData[p] + 0.587 * imgData[p + 1] + 0.114 * imgData[p + 2]) / 255;
  }

  let darkFloor = 0.08;
  let whiteCutoff = 0.91;
  const isNonPerson = !opts.personOnlyPhoto;
  if (isNonPerson) {
    const sorted = Float32Array.from(lums).sort();
    darkFloor = sorted[Math.floor(sorted.length * 0.08)];
    whiteCutoff = sorted[Math.floor(sorted.length * 0.66)];
    if (whiteCutoff - darkFloor < 0.12) {
      darkFloor = Math.max(0, whiteCutoff - 0.18);
      whiteCutoff = Math.min(0.95, darkFloor + 0.24);
    }
  }

  for (let y = 0; y < rows; y++) {
    const ny = (y / Math.max(1, rows - 1) - 0.5) * 2;
    for (let x = 0; x < cols; x++) {
      const nx = (x / Math.max(1, cols - 1) - 0.5) * 2;
      const idx = y * cols + x;
      let lum = lums[idx];
      if (isNonPerson) {
        const edgeFade = Math.max(0, Math.hypot(nx * 0.92, ny * 1.05) - 0.62) * 0.65;
        lum += edgeFade;
      }
      if (lum >= whiteCutoff) continue;
      const darkness = Math.max(0, Math.min(1, (whiteCutoff - lum) / Math.max(0.08, whiteCutoff - darkFloor)));
      const ch = HALFTONE_ASCII_RAMP[Math.round(darkness * maxIdx)];
      if (ch !== ' ') {
        const p = idx * 4;
        const r = Math.round(imgData[p] * 0.86);
        const g = Math.round(imgData[p + 1] * 0.86);
        const b = Math.round(imgData[p + 2] * 0.86);
        // Scale glyph size dynamically by darkness (halftone size contrast!)
        const bIdx = Math.min(sizeBuckets.length - 1, Math.floor(darkness * sizeBuckets.length));
        oCtx.font = sizeBuckets[bIdx];
        oCtx.fillStyle = `rgb(${r},${g},${b})`;
        oCtx.fillText(ch, (x + 0.5) * cellW, (y + 0.5) * cellH);
      }
    }
  }

  return out;
}

/**
 * Style 2: 「今日签」 — Exact Figma 57:7 (199.004 x 407.464) layout
 * printed on translucent frosted vellum over the true-color ASCII portrait layer.
 */
export function renderBauhausTicket(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  pw: number,
  ph: number,
  opts: BauhausRenderOptions
): void {
  const { day, inkColor } = opts;
  const outer = '"MADE Outer Sans", "Space Grotesk", sans-serif';
  const outerThin = '"MADE Outer Sans Thin", "MADE Outer Sans", sans-serif';
  const sansCn = '"PingFang SC", "Noto Sans SC", "Hiragino Sans GB", sans-serif';

  // Exact proportional coordinate helpers from Figma node 57:7 (199.004 x 407.464)
  const FW = 199.004;
  const FH = 407.464;
  const sx = (v: number) => px + (v / FW) * pw;
  const sy = (v: number) => py + (v / FH) * ph;
  const sw = (v: number) => (v / FW) * pw;
  const sh = (v: number) => (v / FH) * ph;

  const dd = String(day.day).padStart(2, '0');
  const mm = String(day.month).padStart(2, '0');

  ctx.save();
  ctx.beginPath();
  ctx.rect(px, py, pw, ph);
  ctx.clip();

  // === LAYER 2 (SECOND SHEET): TRUE-COLOR UNDISTORTED ASCII PORTRAIT ===
  const asciiSheet = buildAmbushAsciiSheet(pw, ph, opts);
  ctx.save();
  if (opts.blur > 0) {
    const scaledBlur = (opts.blur / 600) * pw;
    ctx.filter = `blur(${scaledBlur.toFixed(1)}px)`;
  }
  ctx.globalAlpha = 0.86;
  ctx.drawImage(asciiSheet, px, py, pw, ph);
  ctx.filter = 'none';
  ctx.restore();

  // === LAYER 1 (TOP SHEET): STRONG-GRAIN TRANSLUCENT FROSTED VELLUM + RICE-PAPER TEXTURE ===
  ctx.fillStyle = `rgba(245, 247, 250, ${(0.22 + opts.noise * 0.14).toFixed(3)})`;
  ctx.fillRect(px, py, pw, ph);

  const sheen = ctx.createLinearGradient(px, py, px + pw, py + ph);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.30)');
  sheen.addColorStop(0.5, 'rgba(236, 240, 245, 0.05)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0.22)');
  ctx.fillStyle = sheen;
  ctx.fillRect(px, py, pw, ph);

  // Strong 1:1 pixel-native frosted micro-grain (tactile tracing-paper noise)
  if (opts.noise > 0) {
    const microPat = ctx.createPattern(getVellumMicroGrain(), 'repeat');
    if (microPat) {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = Math.min(0.90, opts.noise * 0.86);
      ctx.fillStyle = microPat;
      ctx.fillRect(px, py, pw, ph);
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = Math.min(0.36, opts.noise * 0.32);
      ctx.fillRect(px, py, pw, ph);
      ctx.restore();
    }
  }

  if (opts.paperTexture) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.42;
    ctx.drawImage(opts.paperTexture, px, py, pw, ph);
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.24;
    ctx.drawImage(opts.paperTexture, px, py, pw, ph);
    ctx.restore();
  }

  if (opts.noiseTexture && opts.noise > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = Math.min(0.68, opts.noise * 0.60);
    ctx.drawImage(opts.noiseTexture, px, py, pw, ph);
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = Math.min(0.72, opts.noise * 0.65);
    ctx.drawImage(opts.noiseTexture, px, py, pw, ph);
    ctx.restore();
  }

  // === TOP LAYER INK: EXACT FIGMA 57:7 LAYOUT WITH LIFTED FROSTED-VELLUM DROP SHADOW ===
  ctx.save();
  ctx.fillStyle = inkColor;
  ctx.strokeStyle = inkColor;
  ctx.shadowColor = 'rgba(10, 16, 24, 0.28)';
  ctx.shadowBlur = Math.max(2.5, pw * 0.0085);
  ctx.shadowOffsetX = Math.max(0.8, pw * 0.0024);
  ctx.shadowOffsetY = Math.max(1.8, pw * 0.0052);

  // 1. Top title: FORTUNE_2026 (x=10.25, y=7.84, size=10.973)
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.save();
  ctx.letterSpacing = '-0.05em';
  ctx.font = `500 ${sw(10.973)}px ${outer}`;
  ctx.fillText(`FORTUNE_${day.year}`, sx(10.25), sy(7.84));
  ctx.restore();

  // 2. Sub-row: 01 / DECEMBER · 十月廿三 (x=9.4, y=40.99)
  ctx.save();
  ctx.textBaseline = 'middle';
  const subMidY = sy(45.2);
  ctx.font = `400 ${sw(7.215)}px ${outer}`;
  ctx.letterSpacing = '-0.04em';
  const leftDateStr = `${dd} / ${day.monthEn}`;
  ctx.fillText(leftDateStr, sx(9.4), subMidY);
  const leftDateW = ctx.measureText(leftDateStr).width;
  const dotX = sx(9.4) + leftDateW + sw(5.0);
  ctx.beginPath();
  ctx.arc(dotX, subMidY, Math.max(1, sw(1.0)), 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `700 ${sw(6.0)}px ${sansCn}`;
  ctx.letterSpacing = '-0.03em';
  ctx.fillText(day.lunarShortCn, dotX + sw(4.6), subMidY);
  ctx.restore();

  // 3. Circle 丙 + Hexagon 午 (x=9.5, y=54.4)
  const gz = [...day.ganZhiYear];
  const rCircle = sw(24.169 / 2);
  const c1X = sx(9.5) + rCircle;
  const c1Y = sy(54.4) + rCircle;
  const rHex = sw(25.832 / 2);
  const c2X = sx(33.67) + rHex;
  const c2Y = sy(53.81) + rHex;

  ctx.lineWidth = Math.max(1.2, sw(1.2));
  ctx.beginPath();
  ctx.arc(c1X, c1Y, rCircle, 0, Math.PI * 2);
  ctx.stroke();
  drawVerticalHexagon(ctx, c2X, c2Y, rHex);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${sw(13.8)}px ${sansCn}`;
  ctx.fillText(gz[0] || '丙', c1X, c1Y + sw(0.6));
  ctx.fillText(gz[1] || '午', c2X, c2Y + sw(0.6));

  // 4. Right stacked MADE Outer Sans Thin giant date: "12" / "-01" (right edge ~190.5, top y=39.65)
  ctx.save();
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.font = `400 ${sw(33.458)}px ${outerThin}`;
  ctx.letterSpacing = '-0.04em';
  ctx.fillText(mm, sx(190.5), sy(39.65));
  ctx.fillText(`-${dd}`, sx(190.5), sy(39.65 + 33.458 * 0.90));
  ctx.restore();

  // 5. Left [DATE] section (y = 20% + 28.34 = 109.83)
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `400 ${sw(4.5)}px ${outer}`;
  ctx.fillText('[DATE]', sx(10.5), sy(109.83));

  ctx.lineWidth = Math.max(1, sw(1.0));
  ctx.beginPath();
  ctx.moveTo(sx(10.25), sy(121.04));
  ctx.lineTo(sx(116.37), sy(121.04));
  ctx.stroke();

  ctx.font = `500 ${sw(7.215)}px ${outer}`;
  ctx.fillText(day.weekdayEn, sx(10.5), sy(127.04));

  ctx.save();
  ctx.letterSpacing = '-0.06em';
  ctx.font = `600 ${sw(20.757)}px ${sansCn}`;
  ctx.fillText(day.weekdayCn, sx(8.5), sy(137.04));
  ctx.restore();

  // 丙丁（立春）
  ctx.save();
  ctx.letterSpacing = '-0.06em';
  ctx.font = `600 ${sw(14.993)}px ${sansCn}`;
  ctx.fillText(day.ganZhiDay, sx(10.25), sy(164.0));
  const gzW = ctx.measureText(day.ganZhiDay).width;
  ctx.font = `700 ${sw(7.8)}px ${sansCn}`;
  ctx.fillText(`（${day.nextSolarTermCn}）`, sx(10.25) + gzW + sw(1.5), sy(171.2));
  ctx.restore();

  // 6. Right wide hexagonal 吉时 capsule + stacked MADE Outer Sans Thin lucky hours
  const hexX = sx(122.98);
  const hexY = sy(113.43);
  const hexW = sw(67.5);
  const hexH = sh(25.832);
  ctx.lineWidth = Math.max(1.2, sw(1.2));
  drawWideHexagon(ctx, hexX, hexY, hexW, hexH);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${sw(14.2)}px ${sansCn}`;
  ctx.fillText('吉时', hexX + hexW / 2, hexY + hexH * 0.52);

  ctx.save();
  ctx.textBaseline = 'top';
  ctx.font = `400 ${sw(19.976)}px ${outerThin}`;
  ctx.letterSpacing = '-0.06em';
  ctx.fillText(day.luckyHoursPair[0], hexX + hexW / 2, sy(141.5));
  ctx.fillText(day.luckyHoursPair[1], hexX + hexW / 2, sy(160.2));
  ctx.restore();

  // 7. Right [SIGN] section + staggered 宜 & 忌 circles & vertical lists
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `400 ${sw(4.5)}px ${outer}`;
  ctx.fillText('[SIGN]', sx(115.76), sy(188.84));

  ctx.lineWidth = Math.max(1, sw(1.0));
  ctx.beginPath();
  ctx.moveTo(sx(116.36), sy(200.05));
  ctx.lineTo(sx(189.94), sy(200.05));
  ctx.stroke();

  const signR = sw(34.803 / 2);

  const drawSignList = (items: string[], cx: number, startY: number) => {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.letterSpacing = '-0.06em';
    const fontSize = sw(14.6);
    // Match line pitch to horizontal character pitch (1 - 0.06em) so 4-char items form a balanced 2x2 block
    const charPitch = fontSize * 0.94;
    const itemStep = sh(19.2);
    const maxY = sy(356);
    ctx.font = `600 ${fontSize}px ${sansCn}`;

    let curY = startY;
    for (const raw of items) {
      const text = raw.trim();
      if (!text) continue;
      if (text.length >= 4) {
        if (curY + charPitch + fontSize > maxY) break;
        ctx.fillText(text.slice(0, 2), cx, curY);
        ctx.fillText(text.slice(2, 4), cx, curY + charPitch);
        curY += charPitch + itemStep;
      } else {
        if (curY + fontSize > maxY) break;
        ctx.fillText(text, cx, curY);
        curY += itemStep;
      }
    }
    ctx.restore();
  };

  // Column A: Circle 宜 + vertical 3 items
  const yiCX = sx(116.36) + signR;
  const yiCY = sy(209.25) + signR;
  ctx.lineWidth = Math.max(1.2, sw(1.2));
  ctx.beginPath();
  ctx.arc(yiCX, yiCY, signR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${sw(20.0)}px ${sansCn}`;
  ctx.fillText('宜', yiCX, yiCY + sw(0.8));

  drawSignList(day.yiCn.slice(0, 3), yiCX, sy(250.25));

  // Column B (staggered lower): Circle 忌 + vertical 3 items
  const jiCX = sx(155.14) + signR;
  const jiCY = sy(254.34) + signR;
  ctx.lineWidth = Math.max(1.2, sw(1.2));
  ctx.beginPath();
  ctx.arc(jiCX, jiCY, signR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${sw(20.0)}px ${sansCn}`;
  ctx.fillText('忌', jiCX, jiCY + sw(0.8));

  drawSignList(day.jiCn.slice(0, 3), jiCX, sy(295.15));

  // 8. Bottom [WISH] section (y = 80% + 36.58 = 362.55)
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `400 ${sw(4.5)}px ${outer}`;
  ctx.fillText('[WISH]', sx(10.5), sy(362.55));

  ctx.lineWidth = Math.max(1, sw(1.0));
  ctx.beginPath();
  ctx.moveTo(sx(10.25), sy(373.77));
  ctx.lineTo(sx(189.95), sy(373.77));
  ctx.stroke();

  ctx.save();
  ctx.letterSpacing = '-0.06em';
  ctx.font = `600 ${sw(14.993)}px ${sansCn}`;
  ctx.fillText(day.luckyPhrase, sx(10.09), sy(379.2));
  ctx.restore();

  ctx.restore();
  ctx.restore();

  // Delicate translucent paper edge catchlight
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.56)';
  ctx.lineWidth = Math.max(1, pw * 0.0025);
  ctx.strokeRect(px, py, pw, ph);
  ctx.restore();
}
