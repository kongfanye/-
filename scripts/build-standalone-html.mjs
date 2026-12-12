import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

const root = process.cwd();
const tempOutDir = path.join(root, 'dist-standalone-tmp');
const standaloneHtmlPath = path.join(root, 'noel-lumiere-mobile.html');

(async () => {
  fs.rmSync(tempOutDir, { recursive: true, force: true });

  await build({
    root,
    configFile: false,
    base: './',
    publicDir: false, // zero external public assets needed; everything is procedural!
    build: {
      outDir: tempOutDir,
      emptyOutDir: true,
      assetsInlineLimit: 100_000_000,
      cssCodeSplit: false,
      chunkSizeWarningLimit: 3000,
      rolldownOptions: {
        output: {
          codeSplitting: false,
        },
      },
    },
  });

  const assetsDir = path.join(tempOutDir, 'assets');
  const assetFiles = fs.readdirSync(assetsDir);
  const cssFile = assetFiles.find((f) => f.endsWith('.css'));
  const jsFile = assetFiles.find((f) => f.endsWith('.js'));

  if (!jsFile) {
    throw new Error('Standalone build did not emit a single JS bundle');
  }

  const cssCode = cssFile
    ? fs.readFileSync(path.join(assetsDir, cssFile), 'utf8')
    : '';
  const rawJsCode = fs.readFileSync(path.join(assetsDir, jsFile), 'utf8');
  // Escape any accidental </script sequence so HTML5 parser never terminates script block early
  const safeJsCode = rawJsCode.replace(/<\/script/gi, '<\\/script');

  const html = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta
      name="viewport"
      content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover"
    />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="Noël Lumière" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="theme-color" content="#060a11" />
    <title>NOËL LUMIÈRE — 3D 圣诞冷杉交互式艺术装置（手机单文件离线版）</title>
    <link
      rel="icon"
      href="data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 64 64%22><polygon points=%2232,4 40,24 60,24 44,36 50,56 32,44 14,56 20,36 4,24 24,24%22 fill=%22%23e5c384%22/></svg>"
    />
    <style>${cssCode}</style>
  </head>
  <body>
    <main id="app" aria-label="3D 交互式圣诞冷杉场景">
      <canvas id="webgl-canvas"></canvas>
      <div id="ui-root"></div>
    </main>
    <script>window.__STANDALONE_SINGLE_FILE__ = true;</script>
    <script type="module">${safeJsCode}</script>
  </body>
</html>
`;

  fs.writeFileSync(standaloneHtmlPath, html, 'utf8');
  fs.rmSync(tempOutDir, { recursive: true, force: true });

  const sizeKB = (fs.statSync(standaloneHtmlPath).size / 1024).toFixed(1);
  console.log(`Built self-contained single-file mobile HTML: ${standaloneHtmlPath} (${sizeKB} KB)`);
})();
