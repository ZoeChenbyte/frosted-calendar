/**
 * Offline asset generator via jimeng-free-api-all (OpenAI-compatible /v1/images/generations).
 * Usage:
 *   cp .env.example .env.local  # fill JIMENG_API_KEY
 *   npm run assets:jimeng
 */
import fs from 'node:fs/promises';
import path from 'node:path';

// Minimal .env.local loader (no dotenv dependency needed)
async function loadEnv() {
  try {
    const raw = await fs.readFile('.env.local', 'utf8');
    for (const line of raw.split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {
    // .env.local optional if env vars are already exported
  }
}

const ASSETS = [
  {
    file: 'rice-paper-texture.jpg',
    prompt:
      'Flat top-down macro scan of ultra-thin vintage off-white translucent tracing paper and rice paper, subtle organic fine plant fibers, gentle warm cream tint, completely even flat lighting, no shadows, no text, seamless texture',
    negativePrompt: 'text, watermark, wrinkles, dark shadows, border, frame',
  },
  {
    file: 'almanac-wheel.jpg',
    prompt:
      'Traditional Chinese vintage almanac circular ornamental medallion badge, pure crisp dark forest green ink line art on 100% pure solid white background, flat 2D woodblock print style, symmetrical concentric rings with traditional cloud motifs, zero shading',
    negativePrompt: '3D, gradient, shadow, photo, gray background, text',
  },
  {
    file: 'sample-portrait.jpg',
    prompt:
      'Minimalist artistic 35mm film portrait of a young East Asian woman in a crisp white cotton shirt looking slightly aside against a soft warm neutral wall, natural window light, dark hair contrast, editorial photography, centered subject',
    negativePrompt: 'text, watermark, cluttered background, oversaturated',
  },
  {
    file: 'silver-rivet.jpg',
    prompt:
      'Macro top-down studio photograph of a single round brushed stainless silver metal bookbinding rivet screw head filling the entire frame, crisp metallic radial sheen, fine machined single slot in center, clean neutral studio reflections',
    negativePrompt: 'rust, brass, gold, text, watermark, tilted angle',
  },
  {
    file: 'todays-hint.png',
    prompt:
      'Handwritten English phrase "today\'s hint" in spontaneous energetic slightly tilted dry-ink fountain pen / fine felt-tip marker handwriting, crisp dark navy-black ink on 100% pure solid flat white background (#FFFFFF), raw human casual editorial calligraphy style, slight ink texture, centered horizontally, no paper grain, no shadow, no border',
    negativePrompt: 'printed font, computer text, gray background, paper texture, shadow, border, extra words, watermark',
  },
];

async function main() {
  await loadEnv();
  const baseUrl = (process.env.JIMENG_BASE_URL || 'http://localhost:8000').replace(/\/$/, '');
  const apiKey = process.env.JIMENG_API_KEY;
  const model = process.env.JIMENG_MODEL || 'jimeng-4.0';
  const onlyArg = process.argv.find((a) => a.startsWith('--only='))?.slice(7);

  if (!apiKey) {
    console.error('Missing JIMENG_API_KEY. Set it in .env.local (see .env.example).');
    process.exit(1);
  }

  const outDir = path.resolve('public/assets');
  await fs.mkdir(outDir, { recursive: true });

  const targets = onlyArg ? ASSETS.filter((a) => a.file.includes(onlyArg)) : ASSETS;
  for (const item of targets) {
    console.log(`Generating ${item.file} via ${baseUrl} (${model})...`);
    const res = await fetch(`${baseUrl}/v1/images/generations`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        prompt: item.prompt,
        negativePrompt: item.negativePrompt,
        n: 1,
      }),
    });

    if (!res.ok) {
      throw new Error(`Jimeng API error (${res.status}): ${await res.text()}`);
    }

    const json = await res.json();
    const first = json.data?.[0];
    let buf;
    if (first?.b64_json) {
      buf = Buffer.from(first.b64_json, 'base64');
    } else if (first?.url) {
      const imgRes = await fetch(first.url);
      if (!imgRes.ok) throw new Error(`Failed to download ${first.url}`);
      buf = Buffer.from(await imgRes.arrayBuffer());
    } else {
      throw new Error(`Unexpected response for ${item.file}: ${JSON.stringify(json)}`);
    }

    await fs.writeFile(path.join(outDir, item.file), buf);
    console.log(`Saved public/assets/${item.file}`);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
