import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export interface RenderPipeline {
  renderer: THREE.WebGLRenderer;
  composer: EffectComposer;
  renderFrame: (scene: THREE.Scene, camera: THREE.Camera) => void;
  setSize: (width: number, height: number) => void;
  setExposure: (exposure: number) => void;
  setBloom: (strength: number, threshold: number, radius: number) => void;
  getSceneStats: () => { drawCalls: number; triangles: number };
  export4KGreetingCard: (
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    blessingTitle: string,
    blessingSubtitle: string
  ) => string;
}

/**
 * Perceptual sRGB FXAA + Subtle Optical Cinema Vignette + Film Anti-Banding Dither Shader.
 * Executed AFTER OutputPass (ACESFilmicToneMapping -> sRGB) so high-contrast star struts
 * and fairy light edges anti-alias cleanly without HDR ringing!
 */
const VignetteFXAAShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1 / 1920, 1 / 1080) },
    uVignetteStrength: { value: 0.28 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uVignetteStrength;
    varying vec2 vUv;

    float luma(vec3 rgb) {
      return dot(rgb, vec3(0.299, 0.587, 0.114));
    }

    void main() {
      // Lightweight high-quality 5-tap directional FXAA in perceptual sRGB space
      vec3 rgbM = texture2D(tDiffuse, vUv).rgb;
      vec3 rgbNW = texture2D(tDiffuse, vUv + vec2(-1.0, -1.0) * uResolution).rgb;
      vec3 rgbNE = texture2D(tDiffuse, vUv + vec2(1.0, -1.0) * uResolution).rgb;
      vec3 rgbSW = texture2D(tDiffuse, vUv + vec2(-1.0, 1.0) * uResolution).rgb;
      vec3 rgbSE = texture2D(tDiffuse, vUv + vec2(1.0, 1.0) * uResolution).rgb;

      float lumaM = luma(rgbM);
      float lumaNW = luma(rgbNW);
      float lumaNE = luma(rgbNE);
      float lumaSW = luma(rgbSW);
      float lumaSE = luma(rgbSE);

      float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
      float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
      float range = lumaMax - lumaMin;

      vec3 color = rgbM;
      if (range > max(0.0312, lumaMax * 0.125)) {
        vec2 dir;
        dir.x = -((lumaNW + lumaNE) - (lumaSW + lumaSE));
        dir.y = ((lumaNW + lumaSW) - (lumaNE + lumaSE));

        float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * (0.25 * 0.125), 1.0 / 128.0);
        float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
        dir = clamp(dir * rcpDirMin, vec2(-6.0), vec2(6.0)) * uResolution;

        vec3 rgbA = 0.5 * (
          texture2D(tDiffuse, vUv + dir * (1.0 / 3.0 - 0.5)).rgb +
          texture2D(tDiffuse, vUv + dir * (2.0 / 3.0 - 0.5)).rgb
        );
        vec3 rgbB = rgbA * 0.5 + 0.25 * (
          texture2D(tDiffuse, vUv + dir * -0.5).rgb +
          texture2D(tDiffuse, vUv + dir * 0.5).rgb
        );
        float lumaB = luma(rgbB);
        color = (lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB;
      }

      // Subtle Cinema Lens Vignette (轻微暗角)
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);
      float vignette = 1.0 - r2 * uVignetteStrength * 1.45;
      color *= clamp(vignette, 0.55, 1.0);

      // Micro filmic dither (prevents 8-bit sky gradient banding)
      float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
      gl_FragColor = vec4(clamp(color + dither, 0.0, 1.0), 1.0);
    }
  `,
};

export function createRenderPipeline(canvas: HTMLCanvasElement): RenderPipeline {
  const width = window.innerWidth || 1920;
  const height = window.innerHeight || 1080;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false, // Handled by 4x MSAA HalfFloat RenderTarget + post-ACES FXAA!
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });

  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;

  // Detect software CPU rasterizer (e.g. headless SwiftShader) vs hardware GPU:
  // Hardware GPUs get 4x MSAA Half-Float + FXAA; SwiftShader uses Half-Float + FXAA to avoid 66MB CPU MSAA resolve stalls
  const gl = renderer.getContext();
  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const unmaskedRenderer = debugInfo
    ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
    : '';
  const isSoftwareRasterizer = /SwiftShader|llvmpipe|Software/i.test(unmaskedRenderer);

  const msaaTarget = new THREE.WebGLRenderTarget(
    Math.max(1, Math.floor(width * pixelRatio)),
    Math.max(1, Math.floor(height * pixelRatio)),
    {
      type: THREE.HalfFloatType,
      samples: isSoftwareRasterizer ? 0 : 4,
    }
  );

  const composer = new EffectComposer(renderer, msaaTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);

  const dummyScene = new THREE.Scene();
  const dummyCam = new THREE.PerspectiveCamera();
  const renderPass = new RenderPass(dummyScene, dummyCam);

  // Graded HDR UnrealBloomPass: high threshold (0.96) so snow & white gift wraps NEVER blow out!
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    0.38,
    0.54,
    0.96
  );

  const outputPass = new OutputPass();
  const vignetteFxaaPass = new ShaderPass(VignetteFXAAShader);
  vignetteFxaaPass.uniforms.uResolution.value.set(
    1 / (width * pixelRatio),
    1 / (height * pixelRatio)
  );

  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);
  composer.addPass(vignetteFxaaPass);

  let lastSceneCalls = 0;
  let lastSceneTriangles = 0;

  const renderFrame = (scene: THREE.Scene, camera: THREE.Camera) => {
    renderer.info.reset();
    renderPass.scene = scene;
    renderPass.camera = camera;

    // Capture exact 3D scene Draw Calls & Triangles right after main scene RenderPass
    // by hooking scene.onAfterRender once per frame!
    const prevAfter = scene.onAfterRender;
    scene.onAfterRender = () => {
      lastSceneCalls = renderer.info.render.calls;
      lastSceneTriangles = renderer.info.render.triangles;
    };

    composer.render();
    scene.onAfterRender = prevAfter;
  };

  const setSize = (w: number, h: number) => {
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    vignetteFxaaPass.uniforms.uResolution.value.set(1 / (w * pr), 1 / (h * pr));
  };

  /**
   * Renders a true 4K (3840 x 2160) Holiday Greeting Card PNG DataURL
   * with optional editorial typography watermark & frame border, then restores viewport cleanly.
   */
  const export4KGreetingCard = (
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    blessingTitle: string,
    blessingSubtitle: string
  ): string => {
    const targetW = 3840;
    const targetH = 2160;

    const prevW = window.innerWidth || 1920;
    const prevH = window.innerHeight || 1080;
    const prevAspect = camera.aspect;
    const prevPr = renderer.getPixelRatio();

    // Render crisp 1:1 3840x2160 frame
    camera.aspect = targetW / targetH;
    camera.updateProjectionMatrix();

    renderer.setPixelRatio(1);
    renderer.setSize(targetW, targetH, false);
    composer.setPixelRatio(1);
    composer.setSize(targetW, targetH);
    vignetteFxaaPass.uniforms.uResolution.value.set(1 / targetW, 1 / targetH);

    renderFrame(scene, camera);

    const cardCanvas = document.createElement('canvas');
    cardCanvas.width = targetW;
    cardCanvas.height = targetH;
    const ctx = cardCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not create 4K 2D compositing canvas');
    }

    ctx.drawImage(renderer.domElement, 0, 0, targetW, targetH);

    // Subtle haute-couture hairline champagne border & editorial holiday blessing watermark
    ctx.strokeStyle = 'rgba(232, 198, 138, 0.34)';
    ctx.lineWidth = 3;
    ctx.strokeRect(56, 56, targetW - 112, targetH - 112);

    // Soft bottom vignette gradient behind blessing text for guaranteed legibility
    const grad = ctx.createLinearGradient(0, targetH - 380, 0, targetH);
    grad.addColorStop(0, 'rgba(6, 10, 18, 0)');
    grad.addColorStop(1, 'rgba(6, 10, 18, 0.68)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, targetH - 380, targetW, 380);

    if (blessingTitle.trim().length > 0) {
      ctx.fillStyle = '#f8f2e8';
      ctx.font = '600 74px Georgia, "Noto Serif SC", serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
      ctx.shadowBlur = 24;
      ctx.fillText(blessingTitle.trim(), targetW / 2, targetH - 156);
    }

    if (blessingSubtitle.trim().length > 0) {
      ctx.fillStyle = 'rgba(230, 196, 134, 0.92)';
      ctx.font = '500 30px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(blessingSubtitle.trim().toUpperCase(), targetW / 2, targetH - 102);
    }

    const dataUrl = cardCanvas.toDataURL('image/png');

    // Restore interactive viewport immediately
    camera.aspect = prevAspect;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(prevPr);
    renderer.setSize(prevW, prevH);
    composer.setPixelRatio(prevPr);
    composer.setSize(prevW, prevH);
    vignetteFxaaPass.uniforms.uResolution.value.set(
      1 / (prevW * prevPr),
      1 / (prevH * prevPr)
    );
    renderFrame(scene, camera);

    return dataUrl;
  };

  return {
    renderer,
    composer,
    renderFrame,
    setSize,
    setExposure: (exp) => {
      renderer.toneMappingExposure = exp;
    },
    setBloom: (strength, threshold, radius) => {
      bloomPass.strength = strength;
      bloomPass.threshold = threshold;
      bloomPass.radius = radius;
    },
    getSceneStats: () => ({
      drawCalls: lastSceneCalls,
      triangles: lastSceneTriangles,
    }),
    export4KGreetingCard,
  };
}
