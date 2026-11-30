import { CalendarDayInfo } from './calendarData';
import { renderBauhausTicket } from './renderBauhaus';
import { ZODIAC_SVG_BODY } from './zodiacIcons';

// Pre-extract vector Path2D arrays from the 12 open-source 32x32 zodiac SVG icons
const ZODIAC_PATHS: Record<string, Path2D[]> = Object.fromEntries(
  Object.entries(ZODIAC_SVG_BODY).map(([key, body]) => {
    const paths: Path2D[] = [];
    for (const m of body.matchAll(/d="([^"]+)"/g)) {
      if (m[1] === 'M0 0h32v32H0z') continue; // skip clipPath rect
      paths.push(new Path2D(m[1]));
    }
    return [key, paths];
  })
);

function drawZodiacIcon(
  ctx: CanvasRenderingContext2D,
  zodiac: string,
  cx: number,
  cy: number,
  size: number,
  color: string
) {
  const paths = ZODIAC_PATHS[zodiac];
  if (!paths || paths.length === 0) return;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 32, size / 32);
  ctx.fillStyle = color;
  for (const p of paths) {
    ctx.fill(p, 'evenodd');
  }
  ctx.restore();
}

export type AspectRatio = '9:16' | '3:4' | '1:1';
export type CalendarStyle = 'almanac' | 'bauhaus';

export interface RenderOptions {
  style: CalendarStyle;
  day: CalendarDayInfo;
  aspectRatio: AspectRatio;
  inkColor: string;
  blur: number;          // 0..32 (inner photo Gaussian blur behind frosted paper)
  noise: number;         // 0.1..1.0 (frosted tracing paper grain + translucency via 图3)
  motionBlur: number;    // 0..36 (outer full-bleed photo directional motion blur via 图7)
  scratchSeed: number;   // deterministic organic scratch shape for bottom lucky strip (图2)
  photo: HTMLImageElement | null;
  emphasizedPhoto: HTMLCanvasElement | null; // MediaPipe person-amplified / landscape-muted canvas
  personOnlyPhoto: HTMLCanvasElement | null; // Pure white-bg isolated person for AMBUSH ASCII portrait
  photoOffsetX: number;  // independent inner photo pan (-1..1)
  photoOffsetY: number;  // independent inner photo pan (-1..1)
  photoScale: number;    // independent inner photo zoom (0.6..2.6)
  noiseTexture: HTMLImageElement | null;   // user-uploaded 图3 frosted-noise.jpg
  bindingTexture: HTMLImageElement | null; // public/assets/rice-paper-texture.jpg for top binding cardstock
  rivetTexture: HTMLImageElement | null;   // optional Jimeng-generated public/assets/silver-rivet.jpg
  hintTexture: HTMLImageElement | null;    // Jimeng-generated handwritten "today's hint" (public/assets/todays-hint.png)
  cardOnly?: boolean;                      // render only the centered ticket/pad without outer backdrop
  backdropOnly?: boolean;                  // render only the outer photo backdrop, grid, and card shadow
}

export function getCalendarCardRect(
  W: number,
  H: number,
  style: CalendarStyle,
  aspectRatio: AspectRatio
): { px: number; py: number; pw: number; ph: number } {
  const isBauhaus = style === 'bauhaus';
  const paperAspect = isBauhaus ? 2.05 : 1.35;
  let paperW = isBauhaus
    ? W * (aspectRatio === '9:16' ? 0.46 : aspectRatio === '3:4' ? 0.42 : 0.36)
    : W * (aspectRatio === '9:16' ? 0.68 : aspectRatio === '3:4' ? 0.64 : 0.56);
  let paperH = paperW * paperAspect;
  const maxH = H * (isBauhaus ? 0.84 : 0.82);
  if (paperH > maxH) {
    paperH = maxH;
    paperW = paperH / paperAspect;
  }
  return {
    px: Math.round((W - paperW) / 2),
    py: Math.round((H - paperH) / 2),
    pw: Math.round(paperW),
    ph: Math.round(paperH),
  };
}

export const EXPORT_DIMENSIONS: Record<AspectRatio, [number, number]> = {
  '9:16': [2160, 3840],
  '3:4': [2160, 2880],
  '1:1': [2160, 2160],
};

export const PREVIEW_DIMENSIONS: Record<AspectRatio, [number, number]> = {
  '9:16': [900, 1600],
  '3:4': [960, 1280],
  '1:1': [1080, 1080],
};

// Cache directional motion-blurred backdrop so dragging inner sliders stays 60fps
let cachedBgKey = '';
let cachedBgCanvas: HTMLCanvasElement | null = null;

// Cache exact Photoshop Linear Burn cardstock texture for the top binding strip
let cachedBindKey = '';
let cachedBindCanvas: HTMLCanvasElement | null = null;

// Cache 1:1 pixel-crisp monochromatic frosted micro-grain tile (图1 & 图2 tactile noise)
let cachedMicroGrain: HTMLCanvasElement | null = null;

function getMicroGrainTile(): HTMLCanvasElement {
  if (cachedMicroGrain) return cachedMicroGrain;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  const d = img.data;
  const rand = seededRand(90210);
  for (let i = 0; i < d.length; i += 4) {
    // High-frequency film/vellum micro-speckle centered at mid-gray 128 for crisp overlay/soft-light
    const v = Math.round(128 + (rand() - 0.5) * 118);
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  cachedMicroGrain = c;
  return c;
}

/**
 * Exact Photoshop Linear Burn: out = max(0, base + blend - 255),
 * applied with rice-paper-texture.jpg over inkColor so paper fibers bite realistically into the binding cardstock.
 */
function getLinearBurnBindingCanvas(
  w: number,
  h: number,
  inkColor: string,
  tex: HTMLImageElement
): HTMLCanvasElement {
  const key = `${w}x${h}|${inkColor}|${tex.src}`;
  if (cachedBindKey === key && cachedBindCanvas) return cachedBindCanvas;

  const c = document.createElement('canvas');
  c.width = Math.max(2, w);
  c.height = Math.max(2, h);
  const g = c.getContext('2d')!;

  // Draw texture stretched cleanly to preserve macro paper fibers
  drawCover(g, tex, 0, 0, c.width, c.height * 3.2);
  const imgData = g.getImageData(0, 0, c.width, c.height);
  const d = imgData.data;

  const hex = inkColor.replace('#', '');
  const rBase = parseInt(hex.slice(0, 2), 16);
  const gBase = parseInt(hex.slice(2, 4), 16);
  const bBase = parseInt(hex.slice(4, 6), 16);

  // Boost paper texture local contrast slightly before linear burn so fibers read unmistakably like the user mockup
  for (let i = 0; i < d.length; i += 4) {
    const tr = Math.max(0, Math.min(255, (d[i] - 210) * 2.2 + 235));
    const tg = Math.max(0, Math.min(255, (d[i + 1] - 210) * 2.2 + 235));
    const tb = Math.max(0, Math.min(255, (d[i + 2] - 210) * 2.2 + 235));
    d[i] = Math.max(0, rBase + tr - 255);
    d[i + 1] = Math.max(0, gBase + tg - 255);
    d[i + 2] = Math.max(0, bBase + tb - 255);
    d[i + 3] = 255;
  }
  g.putImageData(imgData, 0, 0);

  cachedBindKey = key;
  cachedBindCanvas = c;
  return c;
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export interface SmartInkPalette {
  dominant: string;    // Track 1: adaptive Morandi/deep tone matching photo mood (图1/图3/图5/图6)
  accent: string;      // Track 2: high-tension complementary accent pop (图2/图4/图7)
  recommended: string; // Which of the two to auto-select by default
}

function hueDist(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * Dual-track editorial ink extractor calibrated to the user's 7 DIY works:
 * - Track 1 (dominant): adapts lightness to photo airiness (Morandi mid-tone on bright/misty photos,
 *   deep rich ink on moody photos, nudging muddy yellow-olive toward warm caramel brown).
 * - Track 2 (accent): detects vivid small-area contrasting accents (e.g. red pop on blue background)
 *   and recommends it when strong warm/cool tension exists.
 */
export function extractSmartInkPalette(img: HTMLImageElement): SmartInkPalette {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return { dominant: '#22475D', accent: '#B53228', recommended: '#22475D' };
  ctx.drawImage(img, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;

  const totalPx = size * size;
  const count = new Float32Array(24);
  const areaW = new Float32Array(24);
  const chromaW = new Float32Array(24);
  const satSum = new Float32Array(24);
  const lightSum = new Float32Array(24);
  let lumTotal = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    const l = (max + min) / 2;
    lumTotal += l;

    if (d < 0.05 || l < 0.07 || l > 0.95) continue;
    const s = d / (1 - Math.abs(2 * l - 1));
    let h = 0;
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;

    const bIdx = Math.floor(h / 15) % 24;
    const wArea = (0.35 + s) * (1 - Math.abs(l - 0.5) * 0.7);
    const wChroma = s * s * (1 - Math.abs(l - 0.48));
    count[bIdx] += 1;
    areaW[bIdx] += wArea;
    chromaW[bIdx] += wChroma;
    satSum[bIdx] += s;
    lightSum[bIdx] += l;
  }

  const avgLum = lumTotal / totalPx;

  // 1. Dominant hue
  let domIdx = -1;
  let bestDom = 0;
  for (let i = 0; i < 24; i++) {
    if (areaW[i] > bestDom) {
      bestDom = areaW[i];
      domIdx = i;
    }
  }
  if (domIdx < 0) {
    return { dominant: '#2C3136', accent: '#A83226', recommended: '#2C3136' };
  }

  let domHue = domIdx * 15 + 7.5;
  const domSatRaw = satSum[domIdx] / Math.max(1, count[domIdx]);
  const domLightRaw = lightSum[domIdx] / Math.max(1, count[domIdx]);

  // Anti-muddy yellow-olive guard: nudge toward editorial caramel brown (图3)
  if (domHue >= 42 && domHue <= 74) domHue = 30 + (domHue - 42) * 0.25;

  // Adaptive lightness: airy/bright photos get Morandi mid-tones (图1/图5), moody photos get deep ink (图3/图6)
  const isAiry = avgLum > 0.50 || domLightRaw > 0.58;
  const domSat = isAiry
    ? Math.max(0.22, Math.min(0.46, domSatRaw * 0.75))
    : Math.max(0.28, Math.min(0.58, domSatRaw * 0.85));
  const domLight = isAiry
    ? Math.max(0.36, Math.min(0.47, 0.34 + (avgLum - 0.45) * 0.45))
    : Math.max(0.23, Math.min(0.34, 0.24 + avgLum * 0.16));
  const dominant = hslToHex(domHue, domSat, domLight);

  // 2. High-tension contrasting accent pop (图2 red on blue, 图4 slate on amber, 图7 crimson pop)
  let accIdx = -1;
  let bestAccScore = 0;
  for (let i = 0; i < 24; i++) {
    const coverage = count[i] / totalPx;
    if (coverage < 0.015) continue;
    const h = i * 15 + 7.5;
    const dist = hueDist(h, domHue);
    if (dist < 75) continue;
    const avgS = satSum[i] / Math.max(1, count[i]);
    if (avgS < 0.24) continue;
    // Reward vivid contrasting accents that occupy a focused focal share (2%-35%)
    const score = chromaW[i] * (0.7 + dist / 180) * (avgS > 0.45 ? 1.5 : 1.0);
    if (score > bestAccScore) {
      bestAccScore = score;
      accIdx = i;
    }
  }

  let accent: string;
  let preferAccent = false;

  if (accIdx >= 0) {
    let accHue = accIdx * 15 + 7.5;
    if (accHue >= 45 && accHue <= 72) accHue = 28; // warm terracotta instead of muddy yellow
    const accSatRaw = satSum[accIdx] / Math.max(1, count[accIdx]);
    const isWarmRed = accHue < 25 || accHue > 340;
    const accSat = isWarmRed
      ? Math.max(0.56, Math.min(0.78, accSatRaw * 1.08))
      : Math.max(0.30, Math.min(0.62, accSatRaw * 0.92));
    const accLight = isWarmRed ? 0.37 : 0.33;
    accent = hslToHex(accHue, accSat, accLight);

    // Recommend accent automatically when it is a punchy high-chroma contrast pop (like 图2 & 图7)
    const accCoverage = count[accIdx] / totalPx;
    if (accSatRaw > 0.48 && accCoverage >= 0.03 && accCoverage <= 0.38 && hueDist(accHue, domHue) >= 110) {
      preferAccent = true;
    }
  } else {
    // Tasteful muted complementary counterpoint when photo is monochromatic
    const compHue = (domHue + 165) % 360;
    accent = hslToHex(compHue, 0.34, 0.34);
  }

  return {
    dominant,
    accent,
    recommended: preferAccent ? accent : dominant,
  };
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  src: HTMLImageElement | HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) {
  const sw = src instanceof HTMLImageElement ? src.naturalWidth || src.width : src.width;
  const sh = src instanceof HTMLImageElement ? src.naturalHeight || src.height : src.height;
  if (!sw || !sh) return;
  const scale = Math.max(dw / sw, dh / sh);
  const w = sw * scale;
  const h = sh * scale;
  ctx.drawImage(src, dx + (dw - w) / 2, dy + (dh - h) / 2, w, h);
}

/** 图4 & 图5 style long-streak cinematic directional motion blur + rich film grain on full-bleed backdrop. */
function getMotionBlurredBackdrop(
  photo: HTMLImageElement,
  W: number,
  H: number,
  motionBlur: number,
  noiseTexture: HTMLImageElement | null
): HTMLCanvasElement {
  const key = `${photo.src}|${W}x${H}|${motionBlur}|${Boolean(noiseTexture)}`;
  if (cachedBgKey === key && cachedBgCanvas) return cachedBgCanvas;

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  if (motionBlur <= 0.5) {
    drawCover(ctx, photo, 0, 0, W, H);
  } else {
    // 24-tap smooth long kinetic streak (-6 deg, inspired by 图4 & 图5)
    const taps = 24;
    const strength = motionBlur / 36;
    const dist = strength * Math.min(W, H) * 0.36;
    const angle = (-6 * Math.PI) / 180;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);

    // Rich filmic pre-pass (deeper contrast & shadow mood like 图4 & 图5)
    const pre = document.createElement('canvas');
    pre.width = W;
    pre.height = H;
    const preCtx = pre.getContext('2d')!;
    preCtx.filter = `contrast(${(1 + strength * 0.18).toFixed(2)}) saturate(${(1 + strength * 0.08).toFixed(2)}) brightness(${(1 - strength * 0.07).toFixed(2)}) blur(${(strength * W * 0.004).toFixed(1)}px)`;
    drawCover(preCtx, photo, -dist * 0.6, -dist * 0.2, W + dist * 1.2, H + dist * 0.4);
    preCtx.filter = 'none';

    ctx.drawImage(pre, 0, 0);

    // Gaussian-weighted directional smear along motion vector
    for (let i = 0; i < taps; i++) {
      const t = i / (taps - 1) - 0.5;
      const ox = t * dist * cosA;
      const oy = t * dist * sinA;
      const gaussian = Math.exp(-4.5 * t * t);
      ctx.save();
      ctx.globalAlpha = (gaussian / (taps * 0.24)) * 0.85;
      ctx.drawImage(pre, ox, oy);
      ctx.restore();
    }

    // Pronounced analog film grain over motion streak (图4 & 图5)
    if (noiseTexture) {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = 0.26 + strength * 0.22;
      drawCover(ctx, noiseTexture, 0, 0, W, H);
      ctx.restore();
    }
  }

  // Subtle backlit camera vignette so the glowing center calendar pad commands focus
  const vig = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.18, W * 0.5, H * 0.5, Math.max(W, H) * 0.74);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(8, 12, 16, 0.30)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  cachedBgKey = key;
  cachedBgCanvas = c;
  return c;
}

/** Sunburst circular badge for 宜 (+ DO +) and 忌 (× DO NOT ×) matching 图1/图2. */
function drawSunburstBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  inkColor: string,
  cn: string,
  enLines: string[]
) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const r = Math.min(w, h) * 0.36;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Radiating sunburst lines
  ctx.strokeStyle = inkColor;
  ctx.lineWidth = Math.max(1, w * 0.011);
  const rays = 36;
  const maxR = Math.hypot(w, h);
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.lineTo(cx + Math.cos(a) * maxR, cy + Math.sin(a) * maxR);
    ctx.stroke();
  }

  // Outer ring (knocked out so translucent vellum shows through) + solid center circle
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = inkColor;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Knocked-out translucent paper text inside solid circle + faint white sheen
  const drawBadgeText = (mode: GlobalCompositeOperation, fill: string) => {
    ctx.save();
    ctx.globalCompositeOperation = mode;
    ctx.fillStyle = fill;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(r * 0.84)}px "Songti SC", "STSong", "Noto Serif SC", serif`;
    ctx.fillText(cn, cx, cy - r * 0.24);
    ctx.font = `700 ${Math.round(r * 0.28)}px "Space Grotesk", sans-serif`;
    if (enLines.length === 1) {
      ctx.fillText(enLines[0], cx, cy + r * 0.42);
    } else {
      ctx.fillText(enLines[0], cx, cy + r * 0.32);
      ctx.fillText(enLines[1], cx, cy + r * 0.62);
    }
    ctx.restore();
  };
  drawBadgeText('destination-out', '#000');
  drawBadgeText('source-over', 'rgba(255, 255, 255, 0.38)');
  ctx.restore();
}

function seededRand(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Helper to draw one brushed silver-slate foil block. */
function buildFoilBlockCanvas(w: number, h: number, rand: () => number): HTMLCanvasElement {
  const fc = document.createElement('canvas');
  fc.width = Math.max(2, Math.round(w));
  fc.height = Math.max(2, Math.round(h));
  const fCtx = fc.getContext('2d')!;

  const grad = fCtx.createLinearGradient(0, 0, fc.width, fc.height * 0.65);
  grad.addColorStop(0, '#96A0B4');
  grad.addColorStop(0.28, '#B4BCCF');
  grad.addColorStop(0.55, '#8F99AE');
  grad.addColorStop(0.82, '#B6BECF');
  grad.addColorStop(1, '#939DB1');
  fCtx.fillStyle = grad;
  fCtx.fillRect(0, 0, fc.width, fc.height);

  for (let i = 0; i < 18; i++) {
    fCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(30,40,60,0.045)';
    fCtx.fillRect(0, rand() * fc.height, fc.width, 1 + rand() * 1.8);
  }
  return fc;
}

// Cache luminance-keyed transparent handwriting asset (removes white background from Jimeng image)
let cachedHintKey = '';
let cachedHintCanvas: HTMLCanvasElement | null = null;

function getTransparentHintCanvas(img: HTMLImageElement, colorHex: string): HTMLCanvasElement {
  const key = `${img.src}|${colorHex}`;
  if (cachedHintKey === key && cachedHintCanvas) return cachedHintCanvas;

  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0, w, h);

  const imgData = g.getImageData(0, 0, w, h);
  const d = imgData.data;
  const hex = colorHex.replace('#', '');
  const rT = parseInt(hex.slice(0, 2), 16);
  const gT = parseInt(hex.slice(2, 4), 16);
  const bT = parseInt(hex.slice(4, 6), 16);

  // Key out light-gray / white background cleanly (handles #EAEAEA scan backgrounds) while keeping dry-ink edges
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const alpha = Math.max(0, Math.min(1, (212 - lum) / 138));
    d[i] = rT;
    d[i + 1] = gT;
    d[i + 2] = bT;
    d[i + 3] = Math.round(alpha * 255);
  }
  g.putImageData(imgData, 0, 0);

  cachedHintKey = key;
  cachedHintCanvas = c;
  return c;
}

/**
 * 图3 exact 3-block scratch-off lucky bar:
 *   I  [ block 1 ]  \  [ block 2 (wide clear scratched reveal) ]  \  [ block 3 ]  I
 */
function drawScratchOffLuckyBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  inkColor: string,
  phrase: string,
  seed: number,
  hintTexture: HTMLImageElement | null
) {
  const rand = seededRand(seed);
  const cy = y + h / 2;
  const foilH = h * 0.8;
  const foilY = y + (h - foilH) / 2;

  ctx.save();
  ctx.fillStyle = inkColor;
  ctx.font = `600 ${Math.round(h * 0.44)}px "Playfair Display", Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const endPad = w * 0.042;
  const slashGap = w * 0.046;
  const availW = w - endPad * 2 - slashGap * 2;
  const sideBlockW = availW * 0.27;
  const midBlockW = availW * 0.46;

  const b1X = x + endPad;
  const s1X = b1X + sideBlockW + slashGap / 2;
  const b2X = b1X + sideBlockW + slashGap;
  const s2X = b2X + midBlockW + slashGap / 2;
  const b3X = b2X + midBlockW + slashGap;

  // Flanking I and inner \ dividers matching 图3
  ctx.fillText('I', x + endPad * 0.35, cy);
  ctx.fillText('\\', s1X, cy);
  ctx.fillText('\\', s2X, cy);
  ctx.fillText('I', x + w - endPad * 0.35, cy);

  // Print hidden lucky phrase crisply in the center of block 2 (tighter Chinese tracking)
  ctx.save();
  ctx.fillStyle = inkColor;
  ctx.letterSpacing = '-0.06em';
  ctx.font = `700 ${Math.round(foilH * 0.66)}px "Songti SC", "STSong", "Noto Serif SC", serif`;
  ctx.fillText(phrase, b2X + midBlockW / 2, cy + 0.5);
  ctx.restore();

  // Build 3 foil blocks
  const f1 = buildFoilBlockCanvas(sideBlockW, foilH, rand);
  const f2 = buildFoilBlockCanvas(midBlockW, foilH, rand);
  const f3 = buildFoilBlockCanvas(sideBlockW, foilH, rand);

  // Carve a generous, clean organic scratch window in block 2 so every character is 100% legible
  const f2Ctx = f2.getContext('2d')!;
  f2Ctx.globalCompositeOperation = 'destination-out';
  const revealW = Math.min(f2.width * 0.84, Math.max(f2.width * 0.62, phrase.length * f2.height * 0.88));
  const cxF = f2.width / 2;
  const cyF = f2.height / 2;

  // Wide central clear pill + jagged diagonal coin strokes around perimeter
  f2Ctx.beginPath();
  f2Ctx.roundRect(cxF - revealW * 0.44, cyF - f2.height * 0.36, revealW * 0.88, f2.height * 0.72, f2.height * 0.28);
  f2Ctx.fill();

  const strokes = 14;
  f2Ctx.lineCap = 'round';
  f2Ctx.lineJoin = 'round';
  for (let s = 0; s < strokes; s++) {
    const t = s / (strokes - 1) - 0.5;
    const sx = cxF + t * revealW * 0.94 + (rand() - 0.5) * f2.height * 0.22;
    const angle = -0.52 + (rand() - 0.5) * 0.42;
    const len = f2.height * (0.58 + rand() * 0.34);
    f2Ctx.lineWidth = f2.height * (0.18 + rand() * 0.14);
    f2Ctx.beginPath();
    f2Ctx.moveTo(sx - Math.cos(angle) * len * 0.5, cyF - Math.sin(angle) * len * 0.5 + (rand() - 0.5) * f2.height * 0.16);
    f2Ctx.lineTo(sx + Math.cos(angle) * len * 0.5, cyF + Math.sin(angle) * len * 0.5 + (rand() - 0.5) * f2.height * 0.16);
    f2Ctx.stroke();
  }

  for (let k = 0; k < 16; k++) {
    const fx = cxF + (rand() - 0.5) * revealW * 1.12;
    const fy = cyF + (rand() - 0.5) * f2.height * 0.82;
    f2Ctx.beginPath();
    f2Ctx.arc(fx, fy, f2.height * (0.04 + rand() * 0.08), 0, Math.PI * 2);
    f2Ctx.fill();
  }

  // Draw all 3 blocks with subtle metallic foil lift shadow
  ctx.shadowColor = 'rgba(20, 26, 36, 0.13)';
  ctx.shadowBlur = 2;
  ctx.shadowOffsetY = 1;
  ctx.drawImage(f1, b1X, foilY, sideBlockW, foilH);
  ctx.drawImage(f2, b2X, foilY, midBlockW, foilH);
  ctx.drawImage(f3, b3X, foilY, sideBlockW, foilH);

  // Handwritten ink asset keyed to transparent ink (zero web-font loading)
  if (hintTexture) {
    const cleanHint = getTransparentHintCanvas(hintTexture, '#161B22');
    const ratio = cleanHint.width / Math.max(1, cleanHint.height);
    let drawW = sideBlockW * 0.92;
    let drawH = drawW / ratio;
    if (drawH > foilH * 1.42) {
      drawH = foilH * 1.42;
      drawW = drawH * ratio;
    }
    ctx.save();
    ctx.shadowColor = 'transparent';
    ctx.drawImage(cleanHint, b1X + (sideBlockW - drawW) / 2, cy - drawH * 0.52, drawW, drawH);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * 图1 & 图2 bilingual modern almanac layout + 图2 bottom scratch-off lucky phrase strip.
 */
function renderBilingualAlmanacInk(
  w: number,
  h: number,
  day: CalendarDayInfo,
  inkColor: string,
  scratchSeed: number,
  hintTexture: HTMLImageElement | null
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const padX = w * 0.055;
  const innerW = w - padX * 2;
  const enTitle = '"MADE Outer Sans", "Space Grotesk", "Helvetica Neue", sans-serif';
  const sans = '"Space Grotesk", "Helvetica Neue", Arial, sans-serif';
  const serifCn = '"Songti SC", "STSong", "Noto Serif SC", SimSun, serif';
  const serifNum = '"Playfair Display", Georgia, serif';

  ctx.fillStyle = inkColor;
  ctx.strokeStyle = inkColor;

  // Reserve top 4.6% for the physical textured paper binding strip (drawn with silver rivets in Layer 5)
  const bindH = h * 0.046;

  // Subtle outer frame border inside paper margins
  ctx.lineWidth = Math.max(1.4, w * 0.0026);

  // === HEADER: 2026 | JANUARY | 一月 ===
  const headerY = bindH + h * 0.044;
  ctx.textBaseline = 'middle';
  ctx.font = `500 ${Math.round(w * 0.044)}px ${enTitle}`;
  ctx.textAlign = 'left';
  ctx.fillText(String(day.year), padX, headerY);

  ctx.font = `500 ${Math.round(w * 0.046)}px ${enTitle}`;
  ctx.textAlign = 'center';
  ctx.fillText(day.monthEn, w / 2, headerY);

  ctx.save();
  ctx.letterSpacing = '-0.12em';
  ctx.font = `900 ${Math.round(w * 0.052)}px ${serifCn}`;
  ctx.textAlign = 'right';
  ctx.lineWidth = Math.max(0.7, w * 0.0011);
  ctx.strokeText(day.monthCn, w - padX, headerY);
  ctx.fillText(day.monthCn, w - padX, headerY);
  ctx.restore();

  // Crisp double rule line
  const ruleY = bindH + h * 0.082;
  ctx.lineWidth = Math.max(2, w * 0.0038);
  ctx.beginPath();
  ctx.moveTo(padX, ruleY);
  ctx.lineTo(w - padX, ruleY);
  ctx.stroke();
  ctx.lineWidth = Math.max(1, w * 0.0016);
  ctx.beginPath();
  ctx.moveTo(padX, ruleY + h * 0.006);
  ctx.lineTo(w - padX, ruleY + h * 0.006);
  ctx.stroke();

  // === HERO ZONE: CLEAN SWISS GRID NUMERAL (NO OFFSET OUTLINE) ===
  const heroCenterY = h * 0.352;
  const dayStr = String(day.day);
  const numSize = dayStr.length === 1 ? Math.round(w * 0.56) : Math.round(w * 0.46);

  ctx.save();
  ctx.font = `700 ${numSize}px ${sans}`;
  ctx.letterSpacing = '-0.06em';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = inkColor;
  ctx.fillText(dayStr, w / 2, heroCenterY);
  ctx.restore();

  // Left Flank: NEXT SOLAR TERM / 1.20 / vertical MAJOR COLD / 大寒 (lowered away from header rule, tighter tracking)
  const leftX = padX + w * 0.072;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.letterSpacing = '-0.03em';
  ctx.font = `500 ${Math.round(w * 0.017)}px ${enTitle}`;
  ctx.fillText('NEXT', leftX, h * 0.172);
  ctx.fillText('SOLAR TERM', leftX, h * 0.189);
  ctx.font = `600 ${Math.round(w * 0.018)}px ${sans}`;
  ctx.fillText(`— ${day.nextSolarTermDate} —`, leftX, h * 0.210);
  ctx.restore();

  ctx.save();
  ctx.translate(leftX, h * 0.362);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.letterSpacing = '-0.02em';
  ctx.font = `500 ${Math.round(w * 0.028)}px ${enTitle}`;
  ctx.fillText(day.nextSolarTermEn, 0, 0, h * 0.24);
  ctx.restore();

  ctx.save();
  ctx.letterSpacing = '-0.06em';
  ctx.textAlign = 'center';
  ctx.font = `900 ${Math.round(w * 0.044)}px ${serifCn}`;
  ctx.lineWidth = Math.max(0.6, w * 0.0010);
  ctx.strokeText(day.nextSolarTermCn, leftX, h * 0.525);
  ctx.fillText(day.nextSolarTermCn, leftX, h * 0.525);
  ctx.restore();

  // Right Flank: LUNAR DATE / vertical ELEVENTH MONTH / 26 (lowered away from header rule, tighter tracking)
  const rightX = w - padX - w * 0.072;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.letterSpacing = '-0.03em';
  ctx.font = `500 ${Math.round(w * 0.017)}px ${enTitle}`;
  ctx.fillText('LUNAR', rightX, h * 0.172);
  ctx.fillText('DATE', rightX, h * 0.189);
  ctx.font = `600 ${Math.round(w * 0.018)}px ${sans}`;
  ctx.fillText('——', rightX, h * 0.210);
  ctx.restore();

  ctx.save();
  ctx.translate(rightX, h * 0.362);
  ctx.rotate(Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.letterSpacing = '-0.02em';
  ctx.font = `500 ${Math.round(w * 0.027)}px ${enTitle}`;
  ctx.fillText(day.lunarMonthEn, 0, 0, h * 0.24);
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.font = `500 ${Math.round(w * 0.042)}px ${enTitle}`;
  ctx.fillText(day.lunarDayNum, rightX, h * 0.525);

  // === MIDDLE BANNER: WEDNESDAY | CENTER SEAL | 星期三 (no corner frets) ===
  const gridTop = h * 0.578;
  const bannerH = h * 0.068;

  // Outer border of middle banner
  ctx.lineWidth = Math.max(1.4, w * 0.0024);
  ctx.strokeRect(padX, gridTop, innerW, bannerH);

  // Right half solid ink block
  ctx.fillRect(w / 2, gridTop, innerW / 2, bannerH);

  // Weekday text left (MADE Outer Sans) & right (knocked-out bold Songti, optically aligned horizontally with English weekday)
  ctx.save();
  ctx.letterSpacing = '-0.02em';
  ctx.font = `500 ${Math.round(w * 0.036)}px ${enTitle}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = inkColor;
  ctx.fillText(day.weekdayEn, padX + innerW * 0.225, gridTop + bannerH * 0.52);
  ctx.restore();

  ctx.save();
  const wkCnY = gridTop + bannerH * 0.475;
  ctx.letterSpacing = '-0.06em';
  ctx.font = `900 ${Math.round(w * 0.050)}px ${serifCn}`;
  ctx.textAlign = 'center';
  ctx.lineWidth = Math.max(0.8, w * 0.0013);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  ctx.strokeText(day.weekdayCn, padX + innerW * 0.77, wkCnY);
  ctx.fillText(day.weekdayCn, padX + innerW * 0.77, wkCnY);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
  ctx.fillText(day.weekdayCn, padX + innerW * 0.77, wkCnY);
  ctx.restore();

  // === LOWER BILINGUAL ALMANAC GRID ===
  const lowerY = gridTop + bannerH;
  const lowerH = h * 0.264;
  const row1H = lowerH * 0.49;
  const row2H = lowerH - row1H;

  const sideW = innerW * 0.215;
  const midX = padX + sideW;
  const midW = innerW - sideW * 2;
  const rightColX = midX + midW;

  ctx.strokeStyle = inkColor;
  ctx.lineWidth = Math.max(1.4, w * 0.0024);
  ctx.strokeRect(padX, lowerY, innerW, lowerH);

  // Column & row dividers
  ctx.beginPath();
  ctx.moveTo(midX, lowerY);
  ctx.lineTo(midX, lowerY + lowerH);
  ctx.moveTo(rightColX, lowerY);
  ctx.lineTo(rightColX, lowerY + lowerH);
  ctx.moveTo(padX, lowerY + row1H);
  ctx.lineTo(w - padX, lowerY + row1H);
  ctx.stroke();

  // Draw center overlapping circular emblem AFTER lower grid borders (knocked-out translucent fill so no line cuts through!)
  const badgeR = bannerH * 0.74;
  const badgeCY = gridTop + bannerH * 0.48;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(w / 2, badgeCY, badgeR, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.beginPath();
  ctx.arc(w / 2, badgeCY, badgeR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = Math.max(1.8, w * 0.003);
  ctx.strokeStyle = inkColor;
  ctx.beginPath();
  ctx.arc(w / 2, badgeCY, badgeR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.save();
  ctx.fillStyle = inkColor;
  ctx.letterSpacing = '-0.06em';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(badgeR * 0.54)}px ${serifCn}`;
  ctx.lineWidth = Math.max(0.5, w * 0.0009);
  ctx.strokeText(day.ganZhiYear, w / 2, badgeCY - badgeR * 0.22);
  ctx.fillText(day.ganZhiYear, w / 2, badgeCY - badgeR * 0.22);
  ctx.font = `900 ${Math.round(badgeR * 0.40)}px ${serifCn}`;
  ctx.fillText(day.nextSolarTermCn, w / 2, badgeCY + badgeR * 0.34);
  ctx.restore();

  // Left Row 1: 宜 + DO + sunburst badge
  drawSunburstBadge(ctx, padX, lowerY, sideW, row1H, inkColor, '宜', ['+ DO +']);

  // Right Row 1: 忌 × DON'T × sunburst badge
  drawSunburstBadge(ctx, rightColX, lowerY, sideW, row1H, inkColor, '忌', ["× DON'T ×"]);

  // Center Row 1: HOURS + 12 shichen lucky/unlucky
  const hoursBarW = midW * 0.095;
  ctx.fillStyle = inkColor;
  ctx.fillRect(midX, lowerY, hoursBarW, row1H);
  ctx.save();
  ctx.font = `700 ${Math.round(w * 0.019)}px ${sans}`;
  ctx.textAlign = 'center';
  const hChars = ['H', 'O', 'U', 'R', 'S'];
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  for (let i = 0; i < hChars.length; i++) {
    ctx.fillText(hChars[i], midX + hoursBarW / 2, lowerY + row1H * (0.16 + i * 0.17));
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
  for (let i = 0; i < hChars.length; i++) {
    ctx.fillText(hChars[i], midX + hoursBarW / 2, lowerY + row1H * (0.16 + i * 0.17));
  }
  ctx.restore();

  const slotsX = midX + hoursBarW;
  const slotsW = midW - hoursBarW;
  const slotStep = slotsW / 12;
  ctx.fillStyle = inkColor;

  for (let i = 0; i < day.hours.length; i++) {
    const item = day.hours[i];
    const sx = slotsX + (i + 0.5) * slotStep;

    ctx.font = `700 ${Math.round(w * 0.018)}px ${sans}`;
    ctx.fillText(item.top, sx, lowerY + row1H * 0.21);
    ctx.fillText('|', sx, lowerY + row1H * 0.34);
    ctx.fillText(item.bottom, sx, lowerY + row1H * 0.47);

    // Crisp centered Lucky diamond vs Unlucky square badge
    const by = lowerY + row1H * 0.67;
    const bs = slotStep * 0.43;
    ctx.save();
    ctx.translate(sx, by);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(bs * 1.38)}px ${serifCn}`;
    if (item.luck === '吉') {
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = inkColor;
      ctx.fillRect(-bs * 0.88, -bs * 0.88, bs * 1.76, bs * 1.76);
      ctx.rotate(-Math.PI / 4);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#000';
      ctx.fillText(item.luck, 0, bs * 0.06);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.fillText(item.luck, 0, bs * 0.06);
    } else {
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = Math.max(1.4, w * 0.0024);
      ctx.strokeRect(-bs * 0.92, -bs * 0.92, bs * 1.84, bs * 1.84);
      ctx.fillStyle = inkColor;
      ctx.fillText(item.luck, 0, bs * 0.06);
    }
    ctx.restore();
  }

  // Legend: 吉 LUCKY / 凶 UNLUCKY
  ctx.fillStyle = inkColor;
  ctx.font = `700 ${Math.round(w * 0.019)}px ${sans}`;
  ctx.fillText('吉 LUCKY / 凶 UNLUCKY', slotsX + slotsW / 2, lowerY + row1H * 0.89);

  // Helper: lay out Yi/Ji items with 4-char 2x2 wrapping (line pitch = char pitch) and vertical centering in row2H
  const buildCenteredAlmanacLines = (items: string[], fontSize: number) => {
    const charPitch = fontSize * 0.94; // matches -0.06em horizontal letter-spacing
    const baseStep = row2H * 0.215;
    const rawLines: Array<{ text: string; y: number }> = [];
    let curY = 0;
    for (const raw of items) {
      const text = raw.trim();
      if (!text) continue;
      if (text.length >= 4) {
        rawLines.push({ text: text.slice(0, 2), y: curY });
        rawLines.push({ text: text.slice(2, 4), y: curY + charPitch });
        curY += charPitch + baseStep;
      } else {
        rawLines.push({ text, y: curY });
        curY += baseStep;
      }
    }
    if (rawLines.length === 0) return rawLines;
    const rawSpan = rawLines[rawLines.length - 1].y - rawLines[0].y;
    const maxSpan = Math.max(1, row2H * 0.74);
    const scaleY = rawSpan > maxSpan ? maxSpan / rawSpan : 1;
    const scaled = rawLines.map((l) => ({ text: l.text, y: l.y * scaleY }));
    const mid = (scaled[0].y + scaled[scaled.length - 1].y) / 2;
    const centerY = r2Y + row2H * 0.5;
    return scaled.map((l) => ({ text: l.text, y: centerY + (l.y - mid) }));
  };

  // Left Row 2: 宜 items (Chinese, extra-bold Songti, vertically centered)
  const r2Y = lowerY + row1H;
  const almanacListFontSize = Math.round(w * 0.032);
  const yiLines = buildCenteredAlmanacLines(day.yiCn.slice(0, 4), almanacListFontSize);
  ctx.save();
  ctx.fillStyle = inkColor;
  ctx.strokeStyle = inkColor;
  ctx.letterSpacing = '-0.06em';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${almanacListFontSize}px ${serifCn}`;
  ctx.lineWidth = Math.max(0.5, w * 0.0008);
  for (const line of yiLines) {
    ctx.strokeText(line.text, padX + sideW / 2, line.y);
    ctx.fillText(line.text, padX + sideW / 2, line.y);
  }
  ctx.restore();

  // Right Row 2: Solid ink block + 忌 items (Chinese, translucent knocked-out extra-bold Songti, vertically centered)
  ctx.fillStyle = inkColor;
  ctx.fillRect(rightColX, r2Y, sideW, row2H);
  const jiLines = buildCenteredAlmanacLines(day.jiCn.slice(0, 4), almanacListFontSize);
  ctx.save();
  ctx.letterSpacing = '-0.06em';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${almanacListFontSize}px ${serifCn}`;
  ctx.lineWidth = Math.max(0.5, w * 0.0008);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  for (const line of jiLines) {
    ctx.strokeText(line.text, rightColX + sideW / 2, line.y);
    ctx.fillText(line.text, rightColX + sideW / 2, line.y);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
  for (const line of jiLines) {
    ctx.fillText(line.text, rightColX + sideW / 2, line.y);
  }
  ctx.restore();

  // Center Row 2: Left (Gods of Happiness/Nobility/Wealth 44%) | Right (Zodiacs of the Day 56%)
  const godsW = midW * 0.44;
  const zodX = midX + godsW;
  const zodW = midW - godsW;

  ctx.strokeStyle = inkColor;
  ctx.beginPath();
  ctx.moveTo(zodX, r2Y);
  ctx.lineTo(zodX, r2Y + row2H);
  ctx.stroke();

  const gods = [
    { dir: day.godHappiness, label1: 'GOD OF', label2: 'HAPPINESS' },
    { dir: day.godNobility, label1: 'GOD OF', label2: 'NOBILITY' },
    { dir: day.godWealth, label1: 'GOD OF', label2: 'WEALTH' },
  ];
  const gRowH = row2H / 3;
  ctx.fillStyle = inkColor;
  for (let i = 0; i < gods.length; i++) {
    const gy = r2Y + i * gRowH;
    if (i > 0) {
      ctx.beginPath();
      ctx.moveTo(midX, gy);
      ctx.lineTo(zodX, gy);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.font = `700 ${Math.round(w * 0.034)}px ${sans}`;
    ctx.fillText(gods[i].dir, midX + godsW * 0.23, gy + gRowH * 0.54);

    ctx.textAlign = 'left';
    ctx.font = `700 ${Math.round(w * 0.017)}px ${sans}`;
    ctx.fillText(`+ ${gods[i].label1}`, midX + godsW * 0.44, gy + gRowH * 0.36);
    ctx.fillText(`+ ${gods[i].label2}`, midX + godsW * 0.44, gy + gRowH * 0.69);
  }

  // Right: + ZODIACS OF THE DAY + header bar (knocked-out translucent text) & 4 pill medallions
  const zHeadH = row2H * 0.23;
  ctx.fillStyle = inkColor;
  ctx.fillRect(zodX, r2Y, zodW, zHeadH);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = `700 ${Math.round(w * 0.018)}px ${sans}`;
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  ctx.fillText('+ ZODIACS OF THE DAY +', zodX + zodW / 2, r2Y + zHeadH * 0.54);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.fillText('+ ZODIACS OF THE DAY +', zodX + zodW / 2, r2Y + zHeadH * 0.54);
  ctx.restore();

  const pillAreaY = r2Y + zHeadH + row2H * 0.06;
  const pillH = row2H - zHeadH - row2H * 0.13;
  const pillGap = zodW * 0.03;
  const pillW = (zodW - pillGap * 5) / 4;

  ctx.strokeStyle = inkColor;
  ctx.fillStyle = inkColor;
  for (let i = 0; i < 4; i++) {
    const px = zodX + pillGap + i * (pillW + pillGap);
    const radius = pillW * 0.46;
    ctx.beginPath();
    ctx.roundRect(px, pillAreaY, pillW, pillH, radius);
    ctx.stroke();

    // Open-source monochrome zodiac animal icon inside the upper circular frame
    const ringR = pillW * 0.36;
    const iconCY = pillAreaY + pillH * 0.34;
    ctx.beginPath();
    ctx.arc(px + pillW / 2, iconCY, ringR, 0, Math.PI * 2);
    ctx.stroke();

    const zChar = day.zodiacs[i] || '鼠';
    drawZodiacIcon(ctx, zChar, px + pillW / 2, iconCY, ringR * 1.48, inkColor);

    ctx.beginPath();
    ctx.moveTo(px + pillW * 0.18, pillAreaY + pillH * 0.65);
    ctx.lineTo(px + pillW * 0.82, pillAreaY + pillH * 0.65);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.round(pillW * 0.38)}px ${serifCn}`;
    ctx.lineWidth = Math.max(0.4, w * 0.0007);
    ctx.strokeText(zChar, px + pillW / 2, pillAreaY + pillH * 0.82);
    ctx.fillText(zChar, px + pillW / 2, pillAreaY + pillH * 0.82);
  }

  // === BOTTOM SCRATCH-OFF LUCKY PHRASE STRIP (图2) ===
  const scratchY = lowerY + lowerH + h * 0.012;
  const scratchH = h * 0.044;
  drawScratchOffLuckyBar(ctx, padX, scratchY, innerW, scratchH, inkColor, day.luckyPhrase, scratchSeed, hintTexture);

  return canvas;
}

function getDayOfYear(year: number, month: number, day: number): string {
  const start = new Date(year, 0, 0);
  const current = new Date(year, month - 1, day);
  const diff = Math.floor((current.getTime() - start.getTime()) / 86400000);
  return String(Math.max(1, diff)).padStart(3, '0');
}

/** Tiny crisp vector symbols matching reference (diamond, 8-ray starburst, half-filled square). */
function drawMicroGlyph(
  ctx: CanvasRenderingContext2D,
  kind: 'diamond' | 'star' | 'half',
  cx: number,
  cy: number,
  r: number
) {
  ctx.save();
  ctx.translate(cx, cy);
  if (kind === 'diamond') {
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'star') {
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * -r, Math.sin(a) * -r);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
    }
  } else {
    ctx.strokeRect(-r * 0.85, -r * 0.85, r * 1.7, r * 1.7);
    ctx.beginPath();
    ctx.moveTo(-r * 0.85, r * 0.85);
    ctx.lineTo(r * 0.85, -r * 0.85);
    ctx.lineTo(r * 0.85, r * 0.85);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

const EDITORIAL_LINES: [string, [string, string]][] = [
  ['FORM AND MEANING BEGAN TO ALIGN', ['THE DIRECTION WAS TAKING SHAPE EACH', 'DAY, QUIETLY BUILT THROUGH DETAIL.']],
  ['LIGHT PASSES THROUGH THIN PAPER', ['BUILT WITH CLARITY AND DEPTH,', 'TRANSLATING TIME INTO FEELING.']],
  ['A QUIET RECORD OF PASSING HOURS', ['EACH PAGE HOLDS A FRAGMENT OF', 'LIGHT, SHADOW, AND STILLNESS.']],
  ['BETWEEN MEMORY AND SURFACE', ['OBSERVED IN SOFT DIFFUSION,', 'KEPT BEYOND FLEETING TRENDS.']],
  ['AN ARCHIVE OF ORDINARY DAYS', ['SMALL MOMENTS HELD IN FOCUS,', 'SOFTENED BY PAPER AND TIME.']],
  ['STILLNESS IN CONSTANT MOTION', ['WHERE THE FRAME SLOWS DOWN,', 'THE PRESENT BECOMES VISIBLE.']],
];

/**
 * Asymmetric Swiss editorial grid (subtle hairlines + crisp intersection dots + date-seeded
 * organic scattered micro-typography in top, side, and bottom margins — never rigidly symmetric).
 */
function drawEditorialBackgroundGrid(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  px: number,
  py: number,
  pw: number,
  ph: number,
  day: CalendarDayInfo,
  style: CalendarStyle
) {
  const seed = day.year * 10000 + day.month * 100 + day.day + (style === 'bauhaus' ? 37 : 0);
  const rand = seededRand(seed);
  const dayOfYear = getDayOfYear(day.year, day.month, day.day);
  const [almanacTop] = EDITORIAL_LINES[seed % EDITORIAL_LINES.length];
  const isSlip = style === 'bauhaus';
  const topLine = isSlip
    ? `DAILY FORTUNE SLIP · ${day.nextSolarTermEn} EDITION`
    : almanacTop;
  const botLines: [string, string] = isSlip
    ? [
        day.luckyPhraseEn,
        `+ DO: ${day.yiEn.slice(0, 2).join(', ')}  /  × NO: ${day.jiEn[0] || 'LEND MONEY'}`,
      ]
    : [
        day.luckyPhraseEn,
        `${day.nextSolarTermEn} (${day.nextSolarTermDate}) · ${day.godHappiness} JOY · ${day.godWealth} WEALTH`,
      ];

  const lineW = Math.max(0.8, W * 0.00085);
  const fontSize = Math.max(8, Math.round(W * 0.011));
  const glyphR = fontSize * 0.34;
  const dotR = Math.max(1.2, W * 0.0016);

  // 5-column Swiss grid spanning full poster width + subtle vertical hairlines
  const marginX = W * 0.045;
  const cols = [
    marginX,
    px,
    px + pw * 0.5,
    px + pw,
    W - marginX,
  ];

  // Horizontal grid coordinates: top band, side bands, bottom band
  const topY1 = Math.max(fontSize * 2.2, py * 0.34);
  const topY2 = Math.max(topY1 + fontSize * 2.2, py * 0.72);
  const botStart = py + ph;
  const botSpace = H - botStart;
  const botY1 = botStart + botSpace * 0.34;
  const botY2 = botStart + botSpace * 0.72;
  const rows = [topY1, topY2, py + ph * 0.28, py + ph * 0.62, botY1, botY2];

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.84)';
  ctx.lineWidth = lineW;

  // Ultra-fine vertical hairlines on the 3 main calendar axes
  for (const vx of [px, px + pw * 0.5, px + pw]) {
    ctx.beginPath();
    ctx.moveTo(vx, 0);
    ctx.lineTo(vx, H);
    ctx.stroke();
  }

  // Subtle top & bottom horizontal hairlines (only 1 crisp accent rule each, asymmetrically spaced)
  for (const hy of [topY1 + fontSize * 1.1, botY1 - fontSize * 0.9]) {
    ctx.beginPath();
    ctx.moveTo(0, hy);
    ctx.lineTo(W, hy);
    ctx.stroke();
  }

  // Crisp Swiss grid intersection dots outside the calendar pad (like the reference dot-matrix)
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
  for (const gx of cols) {
    for (const gy of rows) {
      const insidePad = gx > px - 4 && gx < px + pw + 4 && gy > py - 4 && gy < py + ph + 4;
      if (insidePad) continue;
      ctx.beginPath();
      ctx.arc(gx, gy, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  ctx.font = `500 ${fontSize}px "Space Grotesk", "Helvetica Neue", monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.32)';
  ctx.shadowBlur = 3;

  // Deterministic asymmetric column picks so top & bottom NEVER mirror each other
  const topFlip = rand() > 0.5;
  const sideFlip = rand() > 0.5;

  // 1. Top band — scattered asymmetrically (e.g. far-left date code, mid-left index, offset poetic line)
  if (py > fontSize * 4.5) {
    ctx.fillText(`${day.monthEn.slice(0, 3)} ${day.year}`, cols[0], topY1 - fontSize * 0.15);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.fillText(`(${dayOfYear})`, cols[0], topY2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.84)';

    const midStampX = topFlip ? cols[1] + fontSize * 0.6 : cols[2] + fontSize * 0.6;
    ctx.fillText(`NO. ${dayOfYear} / 365`, midStampX, topY1 - fontSize * 0.15);

    const lineX = topFlip ? cols[2] + fontSize * 0.6 : cols[1] + fontSize * 0.6;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    drawMicroGlyph(ctx, topFlip ? 'diamond' : 'star', lineX + glyphR, topY2, glyphR);
    ctx.restore();
    ctx.fillText(topLine, lineX + glyphR * 2.8, topY2);
  }

  // 2. Side margin whisper (only on ONE side, asymmetrically placed at a random row, template-aware)
  if (px > W * 0.12) {
    const sideY = sideFlip ? rows[2] : rows[3];
    const sideLabel = isSlip
      ? (sideFlip ? 'FORTUNE' : 'ASCII')
      : (sideFlip ? `${day.nextSolarTermEn}` : 'VELLUM');
    ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.fillText(`(00${(seed % 7) + 2})`, cols[0], sideY + fontSize * 1.2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    if (!sideFlip) {
      ctx.fillText(sideLabel, cols[0], sideY + fontSize * 2.5);
    } else {
      ctx.textAlign = 'right';
      ctx.fillText(sideLabel, cols[4], sideY + fontSize * 1.2);
      ctx.textAlign = 'left';
    }
  }

  // 3. Bottom band — asymmetric 2-line editorial block (like reference rows 009 & 011!)
  if (botSpace > fontSize * 4.5) {
    // Quiet single index marker on the opposite side from the 2-line text block
    const textOnRight = !topFlip;
    const blockX = textOnRight ? cols[2] + fontSize * 0.6 : cols[1] + fontSize * 0.6;
    const quietX = textOnRight ? cols[0] : cols[4];

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.textAlign = textOnRight ? 'left' : 'right';
    ctx.fillText(`(012)`, quietX, botY2);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    drawMicroGlyph(ctx, 'half', blockX + glyphR, botY1 + fontSize * 0.2, glyphR);
    ctx.restore();
    ctx.fillText(botLines[0], blockX + glyphR * 2.8, botY1 + fontSize * 0.2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fillText(botLines[1], blockX + glyphR * 2.8, botY1 + fontSize * 1.55);
  }

  ctx.restore();
}

/**
 * Main v2 renderer:
 * Full-bleed motion-blurred photo backdrop + intact backlit frosted vellum calendar pad
 * with AI person-amplified silhouette, 图3 strong noise, and 图1/图2 crisp bilingual ink + micro-shadow.
 */
export function renderCalendarToCanvas(
  canvas: HTMLCanvasElement,
  opts: RenderOptions
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = canvas.width;
  const H = canvas.height;
  const isBauhaus = opts.style === 'bauhaus';

  // === LAYER 0: FULL-BLEED PHOTO BACKDROP + 图7 DIRECTIONAL MOTION BLUR ===
  let backdropCanvas: HTMLCanvasElement | null = null;
  let px = 0;
  let py = 0;
  let pw = W;
  let ph = H;

  if (opts.cardOnly) {
    ctx.clearRect(0, 0, W, H);
  } else {
    if (opts.photo) {
      backdropCanvas = getMotionBlurredBackdrop(
        opts.photo,
        W,
        H,
        opts.motionBlur,
        opts.noiseTexture
      );
      ctx.drawImage(backdropCanvas, 0, 0);
    } else {
      ctx.fillStyle = '#EAEAE4';
      ctx.fillRect(0, 0, W, H);
    }

    // Compute centered container geometry (Almanac pad 1:1.35 vs Bauhaus narrow ticket 1:2.05)
    ({ px, py, pw, ph } = getCalendarCardRect(W, H, opts.style, opts.aspectRatio));

    // === LAYER 0B: SWISS EDITORIAL HAIRLINE GRID & MICRO-TYPOGRAPHY ON BACKDROP ===
    drawEditorialBackgroundGrid(ctx, W, H, px, py, pw, ph, opts.day, opts.style);

    // === LAYER 1: NATURAL DAYLIGHT THICK-BOOK SHADOWS (SOFT 3-TIER CONTACT + BODY + PENUMBRA) ===
    // Tier 3: Wide airy ambient penumbra
    ctx.save();
    ctx.shadowColor = 'rgba(10, 16, 24, 0.18)';
    ctx.shadowBlur = W * 0.068;
    ctx.shadowOffsetX = -W * 0.014;
    ctx.shadowOffsetY = W * 0.026;
    ctx.fillStyle = '#E5E8EC';
    ctx.fillRect(px, py, pw, ph);
    ctx.restore();

    // Tier 2: Soft directional thick-book body shadow
    ctx.save();
    ctx.shadowColor = 'rgba(10, 16, 24, 0.24)';
    ctx.shadowBlur = W * 0.026;
    ctx.shadowOffsetX = -W * 0.008;
    ctx.shadowOffsetY = W * 0.014;
    ctx.fillStyle = '#ECEFF2';
    ctx.fillRect(px, py, pw, ph);
    ctx.restore();

    // Tier 1: Delicate tight contact-crevice occlusion hugging edges naturally
    ctx.save();
    ctx.shadowColor = 'rgba(10, 16, 24, 0.32)';
    ctx.shadowBlur = Math.max(4, W * 0.008);
    ctx.shadowOffsetX = -W * 0.002;
    ctx.shadowOffsetY = W * 0.004;
    ctx.fillStyle = '#F2F4F7';
    ctx.fillRect(px, py, pw, ph);
    ctx.restore();

    if (opts.backdropOnly) return;
  }

  // Dispatch to Style 2: 2-Layer Frosted Vellum + Ultra-Fine AMBUSH ASCII + 图2 PzWORKS 4-Module Ticket
  if (isBauhaus) {
    renderBauhausTicket(ctx, px, py, pw, ph, {
      day: opts.day,
      inkColor: opts.inkColor,
      blur: opts.blur,
      noise: opts.noise,
      photo: opts.photo,
      personOnlyPhoto: opts.personOnlyPhoto,
      photoOffsetX: opts.photoOffsetX,
      photoOffsetY: opts.photoOffsetY,
      photoScale: opts.photoScale,
      paperTexture: opts.bindingTexture,
      noiseTexture: opts.noiseTexture,
    });
    return;
  }

  // Subtle 2-3px bottom paper-block bevel edge
  const blockRim = Math.max(2, Math.round(ph * 0.004));
  const rimGrad = ctx.createLinearGradient(0, py + ph, 0, py + ph + blockRim);
  rimGrad.addColorStop(0, '#DFE3E7');
  rimGrad.addColorStop(1, '#C2C8CF');
  ctx.fillStyle = rimGrad;
  ctx.fillRect(px, py + ph, pw, blockRim);

  // === SHEET 1 (COMPLETE FLAT RECTANGULAR TRANSLUCENT FROSTED SHEET — ZERO OCCLUSION) ===
  const innerSrc = opts.emphasizedPhoto || opts.photo;
  ctx.save();
  ctx.beginPath();
  ctx.rect(px, py, pw, ph);
  ctx.clip();

  // Subtle frosted-glass backdrop refraction behind Sheet 1
  if (backdropCanvas) {
    ctx.save();
    ctx.filter = `blur(${Math.max(8, pw * 0.020).toFixed(1)}px) brightness(1.06)`;
    ctx.drawImage(backdropCanvas, px, py, pw, ph, px, py, pw, ph);
    ctx.filter = 'none';
    ctx.restore();
  }

  // Light cool translucent base (kept transparent enough so Sheet 2 photo pops clearly like 图1/图2!)
  ctx.fillStyle = 'rgba(244, 247, 250, 0.36)';
  ctx.fillRect(px, py, pw, ph);

  // === LAYER 2: VIVID INNER PERSON-AMPLIFIED PHOTO + GAUSSIAN BLUR ===
  if (innerSrc) {
    const photoCanvas = document.createElement('canvas');
    photoCanvas.width = pw;
    photoCanvas.height = ph;
    const pCtx = photoCanvas.getContext('2d')!;
    const imgW = innerSrc instanceof HTMLImageElement ? innerSrc.naturalWidth || innerSrc.width : innerSrc.width;
    const imgH = innerSrc instanceof HTMLImageElement ? innerSrc.naturalHeight || innerSrc.height : innerSrc.height;
    const baseScale = Math.max(pw / imgW, ph / imgH);
    const drawW = imgW * baseScale * opts.photoScale;
    const drawH = imgH * baseScale * opts.photoScale;
    const drawX = (pw - drawW) / 2 + opts.photoOffsetX * pw * 0.55;
    const drawY = (ph - drawH) / 2 + opts.photoOffsetY * ph * 0.55;
    if (opts.blur > 0) {
      const scaledBlur = (opts.blur / 600) * pw;
      pCtx.filter = `blur(${scaledBlur.toFixed(1)}px)`;
    }
    pCtx.drawImage(innerSrc, drawX, drawY, drawW, drawH);
    pCtx.filter = 'none';

    // Gentle edge feather only at the very outer rim so the photo has strong presence across the page
    pCtx.globalCompositeOperation = 'destination-in';
    const radGrad = pCtx.createRadialGradient(
      pw * 0.5,
      ph * 0.5,
      Math.min(pw, ph) * 0.34,
      pw * 0.5,
      ph * 0.5,
      Math.hypot(pw, ph) * 0.56
    );
    radGrad.addColorStop(0, 'rgba(0,0,0,1)');
    radGrad.addColorStop(0.84, 'rgba(0,0,0,0.95)');
    radGrad.addColorStop(1, 'rgba(0,0,0,0.55)');
    pCtx.fillStyle = radGrad;
    pCtx.fillRect(0, 0, pw, ph);

    ctx.save();
    // High visibility matching 图1 & 图2 (photo clearly readable right behind frosted vellum)
    ctx.globalAlpha = Math.max(0.68, 0.96 - opts.noise * 0.16);
    ctx.drawImage(photoCanvas, px, py);
    ctx.restore();

    // Soft light-gray translucent veil over the inner photo to lift deep blacks without dulling top ink
    ctx.fillStyle = 'rgba(230, 233, 236, 0.34)';
    ctx.fillRect(px, py, pw, ph);
  }

  // === LAYER 3: SINGLE THIN FROSTED VEIL + STRONG 1:1 MICRO-GRAIN + 图3 NOISE ===
  // Single balanced misty vellum diffusion (prevents washing out the photo!)
  ctx.fillStyle = `rgba(246, 248, 251, ${(0.22 + opts.noise * 0.18).toFixed(3)})`;
  ctx.fillRect(px, py, pw, ph);

  // Diagonal vellum surface sheen (图1)
  const sheen = ctx.createLinearGradient(px, py, px + pw, py + ph);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
  sheen.addColorStop(0.48, 'rgba(232, 238, 246, 0.04)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0.20)');
  ctx.fillStyle = sheen;
  ctx.fillRect(px, py, pw, ph);

  // Crisp 1:1 pixel-native frosted micro-grain pattern (图1 & 图2 tactile paper/frost noise)
  if (opts.noise > 0) {
    const microPat = ctx.createPattern(getMicroGrainTile(), 'repeat');
    if (microPat) {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = Math.min(0.85, opts.noise * 0.78);
      ctx.fillStyle = microPat;
      ctx.fillRect(px, py, pw, ph);

      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = Math.min(0.32, opts.noise * 0.28);
      ctx.fillRect(px, py, pw, ph);
      ctx.restore();
    }
  }

  // 图3 frosted-noise.jpg macro vellum clouding
  if (opts.noiseTexture && opts.noise > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = Math.min(0.65, opts.noise * 0.56);
    drawCover(ctx, opts.noiseTexture, px, py, pw, ph);
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = Math.min(0.70, opts.noise * 0.62);
    drawCover(ctx, opts.noiseTexture, px, py, pw, ph);
    ctx.restore();
  }

  // Frosted glass soft inner border glow
  const sideGlowL = ctx.createLinearGradient(px, 0, px + pw * 0.045, 0);
  sideGlowL.addColorStop(0, 'rgba(255, 255, 255, 0.48)');
  sideGlowL.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sideGlowL;
  ctx.fillRect(px, py, pw * 0.045, ph);

  // === LAYER 4: CRISP BILINGUAL ALMANAC INK + SCRATCH-OFF BAR + FRONT-LAYER MICRO-SHADOW ===
  const inkCanvas = renderBilingualAlmanacInk(pw, ph, opts.day, opts.inkColor, opts.scratchSeed, opts.hintTexture);
  ctx.save();
  ctx.shadowColor = 'rgba(12, 20, 18, 0.17)';
  ctx.shadowBlur = Math.max(2, pw * 0.004);
  ctx.shadowOffsetX = Math.max(0.5, pw * 0.0012);
  ctx.shadowOffsetY = Math.max(1, pw * 0.0022);
  ctx.globalAlpha = 0.96;
  ctx.drawImage(inkCanvas, px, py);
  ctx.restore();

  // Release Sheet 1 clip
  ctx.restore();

  // Delicate translucent paper sheen ONLY on the vellum edges BELOW the top binding strip
  const bindH = Math.round(ph * 0.052);
  const bindWrapX = Math.round(pw * 0.005);
  const bindWrapTop = Math.round(ph * 0.008);
  const bindX = px - bindWrapX;
  const bindY = py - bindWrapTop;
  const bindW = pw + bindWrapX * 2;

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
  ctx.lineWidth = Math.max(1, W * 0.0012);
  ctx.beginPath();
  ctx.moveTo(px, bindY + bindH);
  ctx.lineTo(px, py + ph);
  ctx.lineTo(px + pw, py + ph);
  ctx.lineTo(px + pw, bindY + bindH);
  ctx.stroke();
  ctx.restore();

  // === LAYER 5: WRAP-AROUND TOP BINDING STRIP (EXACT LINEAR BURN RICE-PAPER + 3D SILVER RIVETS) ===
  ctx.save();
  // Grounded shadow cast by wrap-around cardstock binding onto the translucent calendar page below
  ctx.shadowColor = 'rgba(6, 10, 16, 0.42)';
  ctx.shadowBlur = Math.max(6, ph * 0.012);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = Math.max(3, ph * 0.005);

  const bindTex = opts.bindingTexture || opts.noiseTexture;
  if (bindTex) {
    const burned = getLinearBurnBindingCanvas(bindW, bindH, opts.inkColor, bindTex);
    ctx.drawImage(burned, bindX, bindY, bindW, bindH);
  } else {
    ctx.fillStyle = opts.inkColor;
    ctx.fillRect(bindX, bindY, bindW, bindH);
  }
  ctx.restore();

  // Subtle top fold highlight & bottom cardstock thickness shadow edge (physical wrapped spine)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(bindX, bindY, bindW, Math.max(1, ph * 0.0016));
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.fillRect(bindX, bindY + bindH - Math.max(1.2, ph * 0.0018), bindW, Math.max(1.2, ph * 0.0018));

  // Two high-craft 3D machined SILVER rivets/screws (stronger metallic depth matching user mockup)
  const rivetR = Math.max(5.5, bindH * 0.26);
  const rivetY = bindY + bindH * 0.52;
  for (const rx of [px + pw * 0.32, px + pw * 0.68]) {
    ctx.save();
    // Deep grounded drop shadow onto binding cardstock
    ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
    ctx.shadowBlur = rivetR * 0.85;
    ctx.shadowOffsetX = rivetR * 0.22;
    ctx.shadowOffsetY = rivetR * 0.34;
    ctx.fillStyle = '#6C737E';
    ctx.beginPath();
    ctx.arc(rx, rivetY, rivetR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (opts.rivetTexture) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(rx, rivetY, rivetR, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(opts.rivetTexture, rx - rivetR, rivetY - rivetR, rivetR * 2, rivetR * 2);
      ctx.restore();
    } else {
      ctx.save();
      // Outer metallic chamfered bezel ring
      const outerGrad = ctx.createLinearGradient(rx - rivetR, rivetY - rivetR, rx + rivetR, rivetY + rivetR);
      outerGrad.addColorStop(0, '#FFFFFF');
      outerGrad.addColorStop(0.45, '#C4CBD4');
      outerGrad.addColorStop(0.8, '#6B727E');
      outerGrad.addColorStop(1, '#3A404A');
      ctx.fillStyle = outerGrad;
      ctx.beginPath();
      ctx.arc(rx, rivetY, rivetR, 0, Math.PI * 2);
      ctx.fill();

      // Domed brushed-silver cap surface
      const capR = rivetR * 0.86;
      const capGrad = ctx.createRadialGradient(
        rx - capR * 0.36,
        rivetY - capR * 0.36,
        capR * 0.06,
        rx,
        rivetY,
        capR
      );
      capGrad.addColorStop(0, '#FFFFFF');
      capGrad.addColorStop(0.28, '#EEF1F5');
      capGrad.addColorStop(0.62, '#B6BEC9');
      capGrad.addColorStop(0.88, '#7A828F');
      capGrad.addColorStop(1, '#585F6B');
      ctx.fillStyle = capGrad;
      ctx.beginPath();
      ctx.arc(rx, rivetY, capR, 0, Math.PI * 2);
      ctx.fill();

      // Recessed machined diagonal screw slot (dark groove + bright catchlight lip)
      const sx1 = rx - capR * 0.62;
      const sy1 = rivetY - capR * 0.24;
      const sx2 = rx + capR * 0.62;
      const sy2 = rivetY + capR * 0.24;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(28, 33, 40, 0.78)';
      ctx.lineWidth = Math.max(1.2, rivetR * 0.22);
      ctx.beginPath();
      ctx.moveTo(sx1, sy1);
      ctx.lineTo(sx2, sy2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = Math.max(0.7, rivetR * 0.10);
      ctx.beginPath();
      ctx.moveTo(sx1, sy1 + rivetR * 0.14);
      ctx.lineTo(sx2, sy2 + rivetR * 0.14);
      ctx.stroke();
      ctx.restore();
    }
  }
}
