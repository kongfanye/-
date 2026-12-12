import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const roundId = process.argv[2] || 'round1';
const vmScratch =
  '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/36535e60-97b5-4e66-8969-c5cbb6b96dde/scratch/qa';
const baseScratch = fs.existsSync('/home/antigravity/.gemini')
  ? vmScratch
  : path.resolve('qa-screenshots');
const outDir = path.join(baseScratch, roundId);
const url = process.argv[3] || 'http://127.0.0.1:5173/?autopause=1';

fs.mkdirSync(outDir, { recursive: true });

const VIEWPORTS = [
  { label: 'desktop', width: 1920, height: 1080, isMobile: false },
  { label: 'mobile', width: 390, height: 844, isMobile: true },
];

const VIEWS = [
  { index: 1, key: 'panorama', title: '远景全景' },
  { index: 2, key: 'closeup', title: '中景材质特写' },
  { index: 3, key: 'star', title: '树顶星特写' },
  { index: 4, key: 'nebula', title: '星云散开态' },
  { index: 5, key: 'wishcard', title: '打开心愿卡片态' },
];

const chromePath = fs.existsSync('/usr/bin/google-chrome')
  ? '/usr/bin/google-chrome'
  : undefined;

(async () => {
  console.log(`\n=== [AUTOMATED VISUAL & PERFORMANCE QA: ${roundId.toUpperCase()}] ===`);
  const browser = await chromium.launch({
    ...(chromePath ? { executablePath: chromePath } : {}),
    args: [
      '--no-sandbox',
      '--autoplay-policy=no-user-gesture-required',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
    ],
  });

  const report = {
    round: roundId,
    timestamp: new Date().toISOString(),
    consoleErrors: [],
    consoleWarnings: [],
    webglOrShaderWarnings: [],
    pageErrors: [],
    viewMetrics: {},
    functionalChecks: {},
  };

  try {
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: 1,
        isMobile: vp.isMobile,
        hasTouch: vp.isMobile,
      });

      const page = await context.newPage();

      // Intercept WebGL shader & program info logs before page scripts execute!
      await page.addInitScript(() => {
        window.__GL_SHADER_LOGS__ = [];
        const patchProto = (proto) => {
          if (!proto) return;
          const origCompile = proto.compileShader;
          proto.compileShader = function (shader) {
            origCompile.call(this, shader);
            const log = this.getShaderInfoLog(shader);
            if (log && log.trim().length > 0) {
              window.__GL_SHADER_LOGS__.push({ kind: 'shader', log: log.trim() });
            }
          };
          const origLink = proto.linkProgram;
          proto.linkProgram = function (program) {
            origLink.call(this, program);
            const log = this.getProgramInfoLog(program);
            if (log && log.trim().length > 0) {
              window.__GL_SHADER_LOGS__.push({ kind: 'program', log: log.trim() });
            }
          };
        };
        patchProto(window.WebGLRenderingContext?.prototype);
        patchProto(window.WebGL2RenderingContext?.prototype);
      });

      page.on('console', (msg) => {
        const type = msg.type();
        const text = msg.text();
        if (type === 'error') {
          report.consoleErrors.push(`[${vp.label}] ${text}`);
        } else if (type === 'warning') {
          report.consoleWarnings.push(`[${vp.label}] ${text}`);
        }
        if (/webgl|glsl|shader|invalid_operation|invalid_value/i.test(text)) {
          report.webglOrShaderWarnings.push(`[${vp.label}:${type}] ${text}`);
        }
      });

      page.on('pageerror', (err) => {
        report.pageErrors.push(`[${vp.label}] ${err.stack || err.message}`);
      });

      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForFunction(() => Boolean(window.__XMAS_APP__), { timeout: 25000 });

      await page.evaluate(() => {
        window.__XMAS_APP__.setPaused(true);
        window.__XMAS_APP__.skipIntro();
      });

      for (const v of VIEWS) {
        const metrics = await page.evaluate(async (viewKey) => {
          if (viewKey === 'nebula') {
            window.__XMAS_APP__.closeModals();
            window.__XMAS_APP__.setMorphProgress(1.0);
            window.__XMAS_APP__.setCameraView('nebula');
          } else if (viewKey === 'wishcard') {
            window.__XMAS_APP__.setMorphProgress(0.0);
            window.__XMAS_APP__.setCameraView('wish');
            window.__XMAS_APP__.openFirstWishCard();
          } else {
            window.__XMAS_APP__.closeModals();
            window.__XMAS_APP__.setMorphProgress(0.0);
            window.__XMAS_APP__.setCameraView(viewKey);
            if (viewKey === 'closeup') {
              window.__XMAS_APP__.triggerDemoBurst();
            }
          }
          await window.__XMAS_APP__.renderNow();
          // Render once more to sync live DOM telemetry text (#tel-dc / #tel-tri) with current view!
          await window.__XMAS_APP__.renderNow();
          const m = window.__XMAS_APP__.getMetrics();
          const heapMB = performance.memory
            ? Number((performance.memory.usedJSHeapSize / 1048576).toFixed(2))
            : null;
          return { ...m, heapMB };
        }, v.key);

        const shotName = `${vp.label}-${v.index}-${v.key}.png`;
        const shotPath = path.join(outDir, shotName);
        await page.screenshot({ path: shotPath, fullPage: false, animations: 'disabled' });

        report.viewMetrics[`${vp.label}_${v.key}`] = metrics;
        console.log(
          `[${vp.label} ${vp.width}x${vp.height}] ${v.title} (${shotName}) -> DrawCalls: ${metrics.drawCalls}, Triangles: ${metrics.triangles}, Heap: ${metrics.heapMB}MB`
        );
      }

      // Collect low-level WebGL shader/program compiler logs
      const glLogs = await page.evaluate(() => window.__GL_SHADER_LOGS__ || []);
      for (const item of glLogs) {
        report.webglOrShaderWarnings.push(`[${vp.label}:${item.kind}] ${item.log}`);
      }

      // On desktop pass, run functional checks (Audio synth, Wish persistence, 4K export)
      if (vp.label === 'desktop') {
        const funcRes = await page.evaluate(async () => {
          window.__XMAS_APP__.closeModals();
          window.__XMAS_APP__.setCameraView('panorama');
          const audio = await window.__XMAS_APP__.testAudioEngine();
          const card4k = window.__XMAS_APP__.export4KCardTest();
          const wishesBefore = window.__XMAS_APP__.getWishes().length;
          return {
            audioPlaying: audio.playing,
            card4kValidPng: card4k.dataUrlPrefix.startsWith('data:image/png;base64,'),
            persistedWishesCount: wishesBefore,
          };
        });
        report.functionalChecks = funcRes;
      }

      await context.close();
    }
  } finally {
    await browser.close();
  }

  const reportPath = path.join(outDir, 'qa-report.json');
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`\nQA Report saved to: ${reportPath}`);
  console.log('Console Errors:', report.consoleErrors.length);
  console.log('Console Warnings:', report.consoleWarnings.length);
  console.log('WebGL/Shader Warnings:', report.webglOrShaderWarnings.length);
  console.log('Page Errors:', report.pageErrors.length);
  console.log('Functional Checks:', JSON.stringify(report.functionalChecks));

  if (
    report.consoleErrors.length > 0 ||
    report.pageErrors.length > 0 ||
    report.webglOrShaderWarnings.length > 0
  ) {
    console.error('QA FAILED ON ERRORS/WARNINGS:', report);
    process.exit(1);
  }
})();
