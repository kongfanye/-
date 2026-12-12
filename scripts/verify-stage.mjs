import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const stageName = process.argv[2] || 'stage1';
const defaultBase = fs.existsSync('/home/antigravity/.gemini')
  ? '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/36535e60-97b5-4e66-8969-c5cbb6b96dde/scratch'
  : path.resolve('qa-screenshots');
const outDir = process.argv[3] || path.join(defaultBase, stageName);
const url = process.argv[4] || 'http://127.0.0.1:5173/?autopause=1';

fs.mkdirSync(outDir, { recursive: true });

const views = (process.argv[5] || 'panorama,closeup,star,base').split(',');
const chromePath = fs.existsSync('/usr/bin/google-chrome')
  ? '/usr/bin/google-chrome'
  : undefined;

(async () => {
  const browser = await chromium.launch({
    ...(chromePath ? { executablePath: chromePath } : {}),
    args: [
      '--no-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
    ],
  });

  const consoleLogs = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    page.on('console', (msg) => {
      const type = msg.type();
      const text = msg.text();
      if (type === 'error' || type === 'warning' || /webgl|shader|glsl/i.test(text)) {
        consoleLogs.push({ type, text });
        console.log(`[CONSOLE ${type}] ${text}`);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.stack || err.message);
      console.error(`[PAGEERROR] ${err.stack || err.message}`);
    });
    page.on('requestfailed', (req) => {
      console.error(`[REQFAILED] ${req.url()} - ${req.failure()?.errorText}`);
    });

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForFunction(() => Boolean(window.__XMAS_APP__), { timeout: 25000 });

    await page.evaluate(() => {
      window.__XMAS_APP__.setPaused(true);
      window.__XMAS_APP__.skipIntro();
    });

    for (const view of views) {
      await page.evaluate(async (v) => {
        if (v === 'nebula') {
          window.__XMAS_APP__.closeModals();
          window.__XMAS_APP__.setMorphProgress(1.0);
          window.__XMAS_APP__.setCameraView('nebula');
        } else if (v === 'midmorph') {
          window.__XMAS_APP__.closeModals();
          window.__XMAS_APP__.setMorphProgress(0.48);
          window.__XMAS_APP__.setCameraView('panorama');
        } else if (v === 'wishcard') {
          window.__XMAS_APP__.setMorphProgress(0.0);
          window.__XMAS_APP__.setCameraView('wish');
          window.__XMAS_APP__.openFirstWishCard();
        } else if (v === 'wish') {
          window.__XMAS_APP__.closeModals();
          window.__XMAS_APP__.setMorphProgress(0.0);
          window.__XMAS_APP__.setCameraView('closeup');
          window.__XMAS_APP__.triggerDemoBurst();
        } else {
          window.__XMAS_APP__.closeModals();
          window.__XMAS_APP__.setMorphProgress(0.0);
          window.__XMAS_APP__.setCameraView(v);
        }
        await window.__XMAS_APP__.renderNow();
      }, view);
      const filePath = path.join(outDir, `${stageName}-${view}.png`);
      await page.screenshot({ path: filePath, fullPage: false, animations: 'disabled' });
      console.log(`Saved screenshot: ${filePath}`);
    }

    const metrics = await page.evaluate(() => window.__XMAS_APP__.getMetrics());
    console.log('Telemetry Metrics:', JSON.stringify(metrics, null, 2));
    console.log('Console Warnings/Errors:', JSON.stringify(consoleLogs, null, 2));
    console.log('Page Errors:', JSON.stringify(pageErrors, null, 2));
  } finally {
    await browser.close();
  }

  if (pageErrors.length > 0 || consoleLogs.some((c) => c.type === 'error')) {
    process.exit(1);
  }
})();
