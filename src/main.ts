import './style.css';
import * as THREE from 'three';
import type {
  CameraViewPreset,
  LightingPresetId,
  PerformanceMetrics,
  WishOrnamentData,
  WishOrnamentStyle,
} from './types';
import { createSnowTerrainAndSkirt } from './geometry/snowTerrain';
import { createBotanicalFirTree } from './geometry/firTree';
import { createCrystalStarTopper } from './geometry/crystalStar';
import { createGiftBoxes } from './geometry/giftBoxes';
import { createOrnamentsAndGarland } from './geometry/ornamentsAndLights';
import { createSkyBackdrop } from './shaders/skyBackdrop';
import { generateFireplacePMREMEnvironment } from './shaders/pmremEnv';
import { createPineNeedleMaterial } from './shaders/needleShader';
import { createClearcoatOrnamentMaterial } from './shaders/ornamentShader';
import { createGarlandAndBokehMaterials } from './shaders/garlandBokehShader';
import { createCurlSnowAndTerrainSystem } from './shaders/snowShaders';
import { LIGHTING_PRESETS } from './shaders/lightingPresets';
import { createRenderPipeline } from './postprocessing/pipeline';
import { createCameraRig } from './interaction/cameraRig';
import { createPhysicsAndBurstSystem } from './interaction/physicsAndBurst';
import { createWishWorkshopSystem } from './interaction/wishWorkshop';
import { createHandTrackingController } from './interaction/handTracking';
import {
  createProceduralAudioEngine,
  type TrackId,
} from './audio/synthEngine';
import { createAtelierConsoleUI } from './ui/consoleUI';

declare global {
  interface Window {
    __XMAS_APP__?: {
      setCameraView: (view: CameraViewPreset) => void;
      setLightingPreset: (id: LightingPresetId) => void;
      setMorphProgress: (m: number) => void;
      triggerDemoBurst: () => void;
      addDemoWish: (style?: WishOrnamentStyle, message?: string) => WishOrnamentData;
      openFirstWishCard: () => void;
      closeModals: () => void;
      getWishes: () => WishOrnamentData[];
      testAudioEngine: () => Promise<{
        playing: boolean;
        track: TrackId;
        energy: number;
      }>;
      export4KCardTest: () => { widthHint: number; dataUrlPrefix: string };
      skipIntro: () => void;
      setPaused: (paused: boolean) => void;
      getMetrics: () => PerformanceMetrics & {
        needleCount: number;
        giftCount: number;
        wishCount: number;
      };
      renderNow: () => Promise<void>;
    };
  }
}

function bootstrap(): void {
  const canvas = document.getElementById('webgl-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root');
  if (!canvas || !uiRoot) {
    throw new Error('Missing #webgl-canvas or #ui-root container');
  }

  const pipeline = createRenderPipeline(canvas);
  const scene = new THREE.Scene();
  const fog = new THREE.FogExp2('#0f1826', 0.019);
  scene.fog = fog;

  const pmremRT = generateFireplacePMREMEnvironment(pipeline.renderer);
  scene.environment = pmremRT.texture;
  scene.environmentIntensity = 0.92;

  const cameraRig = createCameraRig(canvas);
  const audioEngine = createProceduralAudioEngine();

  const sky = createSkyBackdrop();
  scene.add(sky.mesh);

  const hemiLight = new THREE.HemisphereLight('#6f96c4', '#332216', 0.56);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#ffe2ba', 1.38);
  keyLight.position.set(5.5, 10.5, 6.5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 26.0;
  keyLight.shadow.camera.left = -5.2;
  keyLight.shadow.camera.right = 5.2;
  keyLight.shadow.camera.top = 9.2;
  keyLight.shadow.camera.bottom = -0.8;
  keyLight.shadow.bias = -0.0008;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#6f9ee0', 1.05);
  rimLight.position.set(-6.0, 7.5, -6.5);
  scene.add(rimLight);

  const hearthLight = new THREE.PointLight('#ff9640', 2.15, 14.5, 1.5);
  hearthLight.position.set(3.4, 1.8, 3.6);
  scene.add(hearthLight);

  // Custom GLSL Shaders
  const needleShader = createPineNeedleMaterial();
  const glassOrnamentShader = createClearcoatOrnamentMaterial(false);
  const brassBellShader = createClearcoatOrnamentMaterial(true);
  const garlandShaders = createGarlandAndBokehMaterials();
  const snowSystem = createCurlSnowAndTerrainSystem();

  // Procedural Botanical & Holiday Scene Geometry
  const snowAndSkirt = createSnowTerrainAndSkirt(snowSystem.terrainMaterial);
  scene.add(snowAndSkirt.terrainMesh, snowAndSkirt.skirtGroup, snowSystem.snowPoints);

  const isMobileDevice =
    window.innerWidth <= 820 || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  const firTree = createBotanicalFirTree(
    isMobileDevice ? 40000 : 56000,
    undefined,
    needleShader.material
  );
  scene.add(firTree.group);

  const crystalStar = createCrystalStarTopper(firTree.apexY);
  scene.add(crystalStar.group);

  const ornamentsAndLights = createOrnamentsAndGarland(
    firTree.anchors,
    firTree.spiralPathPoints,
    glassOrnamentShader.material,
    glassOrnamentShader.material,
    brassBellShader.material,
    garlandShaders.bulbMaterial,
    garlandShaders.bokehMaterial
  );
  scene.add(ornamentsAndLights.group);

  const gifts = createGiftBoxes(
    snowAndSkirt.getHeightAt,
    snowAndSkirt.getNormalAt,
    firTree.getLowestBranchYAt
  );
  scene.add(gifts.group);

  let morphProgress = 0.0;
  let targetMorphProgress = 0.0;
  let activePreset = LIGHTING_PRESETS.hearth;
  let preferredBranchClickPos: THREE.Vector3 | undefined;

  const launchScratchOrigin = new THREE.Vector3();
  const launchScratchForward = new THREE.Vector3();

  const computeForegroundLaunchOrigin = (): THREE.Vector3 => {
    cameraRig.camera.getWorldDirection(launchScratchForward);
    return launchScratchOrigin
      .copy(cameraRig.camera.position)
      .addScaledVector(launchScratchForward, 1.85)
      .add(new THREE.Vector3(0, -0.42, 0));
  };

  let uiController: ReturnType<typeof createAtelierConsoleUI> | null = null;

  const physicsSystem = createPhysicsAndBurstSystem(
    canvas,
    cameraRig.camera,
    ornamentsAndLights,
    gifts.batchedMesh,
    gifts.records,
    firTree.group,
    {
      onOrnamentHit: (_pos, isBell, strength) => {
        audioEngine.playGlassClink(isBell, strength);
      },
      onGiftHit: () => {
        audioEngine.playWindChime();
      },
      onWishOrnamentClick: (wishId) => {
        audioEngine.playWindChime();
        const w = wishWorkshop.getWishById(wishId);
        if (w) {
          uiController?.openWishInspectCard(w);
        }
      },
      onTreeBranchDoubleClick: (worldPos) => {
        preferredBranchClickPos = worldPos;
        uiController?.openWishCreator();
      },
    }
  );
  scene.add(physicsSystem.stardustPoints);

  const wishWorkshop = createWishWorkshopSystem(
    firTree.anchors,
    (pos, col) => physicsSystem.emitStardustBurst(pos, col, 4),
    (pos, col) => {
      audioEngine.playWindChime();
      physicsSystem.emitStardustBurst(pos, col, 36);
      physicsSystem.triggerOrnamentImpulseAt(pos, 0.55, 0.65);
    }
  );
  scene.add(wishWorkshop.group);
  physicsSystem.registerWishMeshes(wishWorkshop.getInteractiveMeshes());

  const handTracking = createHandTrackingController({
    onRequestMorph: (target) => {
      if (Math.abs(target - targetMorphProgress) > 0.4) {
        targetMorphProgress = target;
        audioEngine.playLightSwitchSound(true);
        uiController?.syncMorphState(targetMorphProgress);
      }
    },
    onWaveOrbitDelta: (delta) => {
      cameraRig.applyHandOrbitDelta(delta);
    },
    onStatusChange: (st, message) => {
      uiController?.setHandStatusText(
        message,
        st === 'tracking' || st === 'open_palm' || st === 'closed_fist'
      );
      if (st === 'fallback') {
        uiController?.showToast(message);
      }
    },
  });

  const applyLightingPreset = (presetId: LightingPresetId) => {
    const p = LIGHTING_PRESETS[presetId];
    activePreset = p;
    pipeline.setExposure(p.exposure);
    pipeline.setBloom(p.bloomStrength, p.bloomThreshold, p.bloomRadius);

    sky.uniforms.uTopColor.value.set(p.skyTopColor);
    sky.uniforms.uHorizonColor.value.set(p.skyHorizonColor);
    sky.uniforms.uAuroraIntensity.value = p.auroraIntensity;

    fog.color.set(p.fogColor);
    fog.density = p.fogDensity;

    keyLight.color.set(p.keyLightColor);
    keyLight.intensity = p.keyLightIntensity;
    hemiLight.color.set(p.fillLightColor);
    hemiLight.intensity = p.fillLightIntensity;
    hearthLight.color.set(p.hearthLightColor);
    hearthLight.intensity = p.hearthLightIntensity;
    rimLight.color.set(p.rimLightColor);
    rimLight.intensity = p.rimLightIntensity;

    needleShader.uniforms.uFrostAmount.value = p.frostAmount;
    needleShader.uniforms.uGlowTint.value.set(p.bulbPalette[0]);

    snowSystem.uniforms.uTreeGlowColor.value.set(p.bulbPalette[0]);
    snowSystem.uniforms.uHorizonColor.value.set(p.skyHorizonColor);

    ornamentsAndLights.updateBulbPalette(p.bulbPalette);
  };

  applyLightingPreset('hearth');

  // Stage 5: Mount Minimalist Haute-Couture Frosted Glass Console UI
  uiController = createAtelierConsoleUI(uiRoot, {
    onSelectLightingPreset: (id) => {
      applyLightingPreset(id);
      audioEngine.playLightSwitchSound(false);
    },
    onToggleMorph: () => {
      targetMorphProgress = targetMorphProgress > 0.5 ? 0.0 : 1.0;
      audioEngine.playLightSwitchSound(true);
      cameraRig.setPresetView(targetMorphProgress > 0.5 ? 'nebula' : 'panorama', false);
      return targetMorphProgress;
    },
    onSetCameraPreset: (view) => {
      if (view !== 'nebula' && targetMorphProgress > 0.5) {
        targetMorphProgress = 0.0;
        uiController?.syncMorphState(0.0);
      }
      cameraRig.setPresetView(view, false);
    },
    onReplayIntro: () => {
      targetMorphProgress = 0.0;
      morphProgress = 0.0;
      uiController?.syncMorphState(0.0);
      cameraRig.startIntro();
    },
    onToggleHandTracking: () => handTracking.toggle(),
    onChangeSnowDensity: (val) => {
      snowSystem.uniforms.uSnowDensity.value = val;
    },
    onChangeWindSpeed: (val) => {
      snowSystem.uniforms.uWindSpeed.value = val;
      needleShader.uniforms.uWindStrength.value = val;
    },
    onChangeWindAngleDeg: (deg) => {
      const rad = THREE.MathUtils.degToRad(deg);
      snowSystem.uniforms.uWindAngle.value = rad;
      needleShader.uniforms.uWindDirection.value.set(Math.cos(rad), Math.sin(rad));
    },
    onToggleAudioPlay: () => audioEngine.togglePlay(),
    onSelectTrack: (trackId) => {
      audioEngine.setTrack(trackId);
    },
    onToggleMuteSfx: () => {
      const next = !audioEngine.isMutedSfx();
      audioEngine.setMutedSfx(next);
      return next;
    },
    onSubmitNewWish: (payload) => {
      if (targetMorphProgress > 0.5) {
        targetMorphProgress = 0.0;
        uiController?.syncMorphState(0.0);
      }
      const created = wishWorkshop.createAndLaunchWish(
        {
          ...payload,
          preferredWorldPos: preferredBranchClickPos,
        },
        computeForegroundLaunchOrigin()
      );
      preferredBranchClickPos = undefined;
      physicsSystem.registerWishMeshes(wishWorkshop.getInteractiveMeshes());
      return created;
    },
    onDeleteWish: (id) => {
      wishWorkshop.removeWish(id);
      physicsSystem.registerWishMeshes(wishWorkshop.getInteractiveMeshes());
    },
    onFocusWishOnTree: (wish) => {
      if (targetMorphProgress > 0.5) {
        targetMorphProgress = 0.0;
        uiController?.syncMorphState(0.0);
      }
      const anchor = firTree.anchors[wish.anchorIndex];
      if (anchor) {
        const dir = new THREE.Vector3(anchor.position.x, 0, anchor.position.z).normalize();
        if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
        cameraRig.controls.target.copy(anchor.position);
        cameraRig.camera.position
          .copy(anchor.position)
          .addScaledVector(dir, 1.45)
          .add(new THREE.Vector3(0.22, 0.16, 0));
        cameraRig.controls.update();
      }
    },
    getWishes: () => wishWorkshop.getWishes(),
    onExport4KCard: (title, subtitle) =>
      pipeline.export4KGreetingCard(scene, cameraRig.camera, title, subtitle),
  });

  const onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    cameraRig.handleResize(w, h);
    pipeline.setSize(w, h);
    garlandShaders.uniforms.uPixelRatio.value = pr;
    snowSystem.uniforms.uPixelRatio.value = pr;
  };
  window.addEventListener('resize', onResize);

  const urlParams = new URLSearchParams(window.location.search);
  let paused = urlParams.get('autopause') === '1';

  // Play the 3-second Cinematic Rising Spiral Intro & Tier-by-Tier Light Ignition on live visits!
  if (!paused && urlParams.get('skipIntro') !== '1') {
    cameraRig.startIntro();
  }

  let lastTime = performance.now();
  let smoothedFps = 60;
  let lastFrameMs = 16.6;
  let elapsed = 1.25;

  const currentMetrics: PerformanceMetrics = {
    fps: 60,
    frameTimeMs: 16.6,
    drawCalls: 47,
    triangles: 930000,
    geometries: 46,
    textures: 19,
  };

  const renderSingleFrame = (dt: number) => {
    elapsed += dt;

    if (Math.abs(targetMorphProgress - morphProgress) > 0.0002) {
      morphProgress = THREE.MathUtils.lerp(
        morphProgress,
        targetMorphProgress,
        1.0 - Math.exp(-dt * 2.8)
      );
    } else {
      morphProgress = targetMorphProgress;
    }

    const spectrum = audioEngine.getSpectrum(elapsed);
    const ignition = cameraRig.getIntroIgnitionProgress();

    physicsSystem.update(
      dt,
      elapsed,
      morphProgress,
      snowSystem.uniforms.uWindSpeed.value,
      snowSystem.uniforms.uWindAngle.value
    );
    wishWorkshop.update(dt, elapsed, morphProgress);

    sky.uniforms.uTime.value = elapsed;
    sky.uniforms.uMorphProgress.value = morphProgress;

    needleShader.uniforms.uTime.value = elapsed;
    needleShader.uniforms.uMorphProgress.value = morphProgress;
    needleShader.uniforms.uIntroIgnition.value = ignition;
    needleShader.uniforms.uAudioEnergy.value = spectrum.energy;

    glassOrnamentShader.uniforms.uTime.value = elapsed;
    glassOrnamentShader.uniforms.uMorphProgress.value = morphProgress;
    brassBellShader.uniforms.uTime.value = elapsed;
    brassBellShader.uniforms.uMorphProgress.value = morphProgress;

    garlandShaders.uniforms.uTime.value = elapsed;
    garlandShaders.uniforms.uIntroIgnition.value = ignition;
    garlandShaders.uniforms.uMorphProgress.value = morphProgress;
    garlandShaders.uniforms.uAudioBands.value.set(
      spectrum.bass,
      spectrum.lowMid,
      spectrum.highMid,
      spectrum.treble
    );

    snowSystem.uniforms.uTime.value = elapsed;
    snowSystem.uniforms.uIntroIgnition.value = ignition;
    snowSystem.uniforms.uMorphProgress.value = morphProgress;

    firTree.woodMesh.visible = morphProgress < 0.45;
    ornamentsAndLights.garlandWireMesh.visible = morphProgress < 0.35;
    snowAndSkirt.skirtGroup.visible = morphProgress < 0.55;
    gifts.group.visible = morphProgress < 0.55;
    snowAndSkirt.terrainMesh.visible = morphProgress < 0.88;

    hearthLight.intensity =
      activePreset.hearthLightIntensity *
      (0.94 + 0.06 * Math.sin(elapsed * 7.3 + Math.cos(elapsed * 3.7)));

    crystalStar.update(elapsed, morphProgress, spectrum.treble);
    cameraRig.update(dt);

    pipeline.renderFrame(scene, cameraRig.camera);

    const stats = pipeline.getSceneStats();
    currentMetrics.fps = Math.round(smoothedFps);
    currentMetrics.frameTimeMs = Number(lastFrameMs.toFixed(2));
    currentMetrics.drawCalls = stats.drawCalls;
    currentMetrics.triangles = stats.triangles;
    currentMetrics.geometries = pipeline.renderer.info.memory.geometries;
    currentMetrics.textures = pipeline.renderer.info.memory.textures;

    uiController?.updateTelemetry(currentMetrics, spectrum);
  };

  const animate = (now: number) => {
    if (!paused) {
      requestAnimationFrame(animate);
    }
    const rawDt = (now - lastTime) * 0.001;
    lastFrameMs = now - lastTime;
    lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    if (rawDt > 0.0001) {
      smoothedFps = smoothedFps * 0.92 + (1.0 / rawDt) * 0.08;
    }

    if (!paused) {
      renderSingleFrame(dt);
    }
  };

  window.__XMAS_APP__ = {
    setCameraView: (view: CameraViewPreset) => {
      cameraRig.setPresetView(view, true);
    },
    setLightingPreset: (id: LightingPresetId) => {
      applyLightingPreset(id);
      uiController?.syncLightingPreset(id);
    },
    setMorphProgress: (m: number) => {
      const clamped = THREE.MathUtils.clamp(m, 0, 1);
      morphProgress = clamped;
      targetMorphProgress = clamped;
      uiController?.syncMorphState(clamped);
    },
    triggerDemoBurst: () => {
      const targetPos = new THREE.Vector3(0.45, 3.05, 1.35);
      physicsSystem.triggerOrnamentImpulseAt(targetPos, 0.85, 1.25);
      physicsSystem.emitStardustBurst(targetPos, new THREE.Color('#ffd87a'), 48);
    },
    addDemoWish: (style = 'polaroid', message = '愿星河璀璨，新岁皆坦途') => {
      const created = wishWorkshop.createAndLaunchWish(
        {
          style,
          message,
          author: '冬夜旅人',
          colorHex: '#e5c384',
        },
        computeForegroundLaunchOrigin()
      );
      physicsSystem.registerWishMeshes(wishWorkshop.getInteractiveMeshes());
      uiController?.refreshWishList();
      return created;
    },
    openFirstWishCard: () => {
      const first = wishWorkshop.getWishes()[0];
      if (first) {
        uiController?.openWishInspectCard(first);
      }
    },
    closeModals: () => {
      uiController?.closeModals();
    },
    getWishes: () => wishWorkshop.getWishes(),
    testAudioEngine: async () => {
      await audioEngine.togglePlay();
      audioEngine.playGlassClink(false, 0.9);
      audioEngine.playWindChime();
      audioEngine.playLightSwitchSound(false);
      audioEngine.setTrack('sugarplum');
      audioEngine.setTrack('silentnight');
      audioEngine.setTrack('carol');
      const spec = audioEngine.getSpectrum(elapsed);
      return {
        playing: audioEngine.isPlaying(),
        track: audioEngine.getCurrentTrack(),
        energy: spec.energy,
      };
    },
    export4KCardTest: () => {
      const dataUrl = pipeline.export4KGreetingCard(
        scene,
        cameraRig.camera,
        '愿凛冬散尽，星河长明',
        'NOËL LUMIÈRE · WINTER BLESSINGS'
      );
      return {
        widthHint: 3840,
        dataUrlPrefix: dataUrl.slice(0, 32),
      };
    },
    skipIntro: () => {
      cameraRig.skipIntro();
    },
    setPaused: (p: boolean) => {
      const wasPaused = paused;
      paused = p;
      if (wasPaused && !paused) {
        lastTime = performance.now();
        requestAnimationFrame(animate);
      }
    },
    renderNow: () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          renderSingleFrame(0.016);
          pipeline.renderer.getContext().finish();
          requestAnimationFrame(() => resolve());
        });
      }),
    getMetrics: () => ({
      ...currentMetrics,
      needleCount: firTree.needleCount,
      giftCount: gifts.records.length,
      wishCount: wishWorkshop.getWishes().length,
    }),
  };

  if (!paused) {
    requestAnimationFrame(animate);
  }
}

bootstrap();
