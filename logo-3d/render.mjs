// Renders index.html (three.js) frame by frame and encodes ../assets/logo-3d.gif
// Usage: node render.mjs [--preview]   (--preview writes a single PNG frame)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import gifenc from 'gifenc';
const { GIFEncoder, quantize, applyPalette } = gifenc;

const root = path.dirname(fileURLToPath(import.meta.url));
const FRAMES = 90;
const FPS = 25;
const preview = process.argv.includes('--preview');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 480, height: 480 } });
page.on('console', (m) => console.log('[page]', m.text()));
page.on('pageerror', (e) => console.error('[pageerror]', e.message));
await page.goto(url);
await page.waitForFunction(() => window.ready === true, null, { timeout: 30000 });

const shoot = async (t) => {
  await page.evaluate((v) => window.renderFrame(v), t);
  const png = PNG.sync.read(await page.locator('canvas').screenshot());
  return png;
};

if (preview) {
  for (const t of [0, 0.25, 0.5, 0.75]) {
    const png = await shoot(t);
    fs.writeFileSync(path.join(root, `preview-${t}.png`), PNG.sync.write(png));
  }
} else {
  const frames = [];
  for (let i = 0; i < FRAMES; i++) {
    frames.push(await shoot(i / FRAMES));
    process.stdout.write(`\rframe ${i + 1}/${FRAMES}`);
  }
  // One global palette built from samples across the whole loop
  const { width, height } = frames[0];
  const sampled = frames.filter((_, i) => i % 6 === 0).map((f) => f.data);
  const merged = new Uint8Array(sampled.reduce((n, d) => n + d.length, 0));
  sampled.reduce((o, d) => (merged.set(d, o), o + d.length), 0);
  const palette = quantize(merged, 256);
  const gif = GIFEncoder();
  frames.forEach((f, i) => {
    gif.writeFrame(applyPalette(f.data, palette), width, height, { palette: i === 0 ? palette : undefined, delay: Math.round(1000 / FPS), repeat: 0 });
  });
  gif.finish();
  const out = path.join(root, '..', 'assets', 'logo-3d.gif');
  fs.writeFileSync(out, gif.bytes());
  console.log(`\nwrote ${out} (${(gif.bytes().length / 1024 / 1024).toFixed(2)} MB)`);
}

await browser.close();
server.close();
