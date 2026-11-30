import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

export interface PersonEmphasisData {
  /** Pre-composited image where the detected person's color block is amplified and the landscape is weakened. */
  emphasizedCanvas: HTMLCanvasElement;
  /** Pure white background with ONLY the segmented person isolated (for clean AMBUSH ASCII portrait). */
  personOnlyCanvas: HTMLCanvasElement | null;
  /** Detected person bounding center normalized in [-0.5, 0.5] for smart auto-framing. */
  personCenterX: number;
  personCenterY: number;
  hasPerson: boolean;
}

let segmenterPromise: Promise<ImageSegmenter> | null = null;

async function getSegmenter(): Promise<ImageSegmenter> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const base = import.meta.env.BASE_URL;
      const vision = await FilesetResolver.forVisionTasks(`${base}mediapipe/wasm`);
      return ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: `${base}mediapipe/selfie_segmenter.tflite`,
          delegate: 'CPU',
        },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    })();
  }
  return segmenterPromise;
}

/**
 * Segments the person locally via MediaPipe and produces a single offscreen canvas
 * where the person's color block / silhouette is amplified while surrounding landscape is muted.
 */
export async function buildPersonEmphasizedCanvas(
  img: HTMLImageElement
): Promise<PersonEmphasisData | null> {
  try {
    const segmenter = await getSegmenter();
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return null;

    // Downscale working canvas to max 960px for crisp mask + instant processing
    const scale = Math.min(1, 960 / Math.max(w, h));
    const sw = Math.round(w * scale);
    const sh = Math.round(h * scale);

    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = sw;
    srcCanvas.height = sh;
    const srcCtx = srcCanvas.getContext('2d')!;
    srcCtx.drawImage(img, 0, 0, sw, sh);

    const result = segmenter.segment(srcCanvas);
    const mask = result.confidenceMasks?.[0];
    if (!mask) {
      result.close();
      return null;
    }

    const maskData = mask.getAsFloat32Array();
    const mw = mask.width;
    const mh = mask.height;

    // Build smooth alpha mask canvas + compute person centroid
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = mw;
    maskCanvas.height = mh;
    const mCtx = maskCanvas.getContext('2d')!;
    const mImgData = mCtx.createImageData(mw, mh);
    const md = mImgData.data;

    let sumW = 0;
    let sumX = 0;
    let sumY = 0;

    for (let y = 0; y < mh; y++) {
      for (let x = 0; x < mw; x++) {
        const idx = y * mw + x;
        // selfie_segmenter confidence: > 0.35 indicates person
        const raw = maskData[idx];
        const alpha = Math.max(0, Math.min(1, (raw - 0.25) / 0.5));
        const p = idx * 4;
        md[p] = 255;
        md[p + 1] = 255;
        md[p + 2] = 255;
        md[p + 3] = Math.round(alpha * 255);
        if (alpha > 0.4) {
          sumW += alpha;
          sumX += x * alpha;
          sumY += y * alpha;
        }
      }
    }
    mCtx.putImageData(mImgData, 0, 0);
    result.close();

    const personRatio = sumW / (mw * mh);
    const hasPerson = personRatio > 0.008;
    const personCenterX = hasPerson ? sumX / sumW / mw - 0.5 : 0;
    const personCenterY = hasPerson ? sumY / sumW / mh - 0.5 : 0;

    // Compose emphasized canvas:
    // 1. Weakened, low-contrast, softly washed landscape base
    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    const oCtx = out.getContext('2d')!;

    oCtx.save();
    oCtx.filter = 'saturate(0.55) contrast(0.84) brightness(1.12)';
    oCtx.drawImage(srcCanvas, 0, 0);
    oCtx.restore();

    // Lightly lift landscape so person stays dominant while photo remains clearly visible under vellum
    oCtx.fillStyle = 'rgba(246, 247, 250, 0.16)';
    oCtx.fillRect(0, 0, sw, sh);

    let personOnlyCanvas: HTMLCanvasElement | null = null;

    if (hasPerson) {
      // 2. Amplified person color-block silhouette (richer darks, stronger saturation & contrast)
      const personCanvas = document.createElement('canvas');
      personCanvas.width = sw;
      personCanvas.height = sh;
      const pCtx = personCanvas.getContext('2d')!;

      pCtx.save();
      pCtx.filter = 'saturate(1.65) contrast(1.48) brightness(0.80)';
      pCtx.drawImage(srcCanvas, 0, 0);
      pCtx.restore();

      // Feather mask slightly so person color block melts organically into vellum
      pCtx.save();
      pCtx.globalCompositeOperation = 'destination-in';
      pCtx.filter = 'blur(4px)';
      pCtx.drawImage(maskCanvas, 0, 0, sw, sh);
      pCtx.restore();

      // Draw person twice (base + subtle multiply) to give rich color-block weight under frosted paper
      oCtx.drawImage(personCanvas, 0, 0);
      oCtx.save();
      oCtx.globalCompositeOperation = 'multiply';
      oCtx.globalAlpha = 0.38;
      oCtx.drawImage(personCanvas, 0, 0);
      oCtx.restore();

      // Build clean pure-white-background isolated person canvas for AMBUSH ultra-fine ASCII portrait
      const isolated = document.createElement('canvas');
      isolated.width = sw;
      isolated.height = sh;
      const iCtx = isolated.getContext('2d')!;
      iCtx.fillStyle = '#FFFFFF';
      iCtx.fillRect(0, 0, sw, sh);
      iCtx.drawImage(personCanvas, 0, 0);
      personOnlyCanvas = isolated;
    }

    return {
      emphasizedCanvas: out,
      personOnlyCanvas,
      personCenterX,
      personCenterY,
      hasPerson,
    };
  } catch (err) {
    // shortcut: silently falls back to raw photo if WASM/TFLite fails on constrained browsers
    console.warn('Person segmentation unavailable, using raw photo:', err);
    return null;
  }
}
