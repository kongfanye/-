import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CameraViewPreset } from '../types';

export interface CameraRig {
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  setPresetView: (preset: CameraViewPreset, immediate?: boolean) => void;
  startIntro: () => void;
  skipIntro: () => void;
  isIntroActive: () => boolean;
  getIntroIgnitionProgress: () => number;
  applyHandOrbitDelta: (deltaAzimuth: number) => void;
  handleResize: (width: number, height: number) => void;
  update: (dt: number) => void;
}

export function createCameraRig(canvas: HTMLCanvasElement): CameraRig {
  const width = window.innerWidth || 1920;
  const height = window.innerHeight || 1080;

  const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 120);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 0.85;
  controls.enablePan = false;
  controls.minDistance = 1.15;
  controls.maxDistance = 24.0;
  controls.minPolarAngle = 0.22;
  controls.maxPolarAngle = Math.PI * 0.495; // Prevent camera dipping beneath snow terrain!

  let introActive = false;
  let introElapsed = 0;
  const introDuration = 3.1;
  let ignitionProgress = 1.0;

  // Smooth camera transition targets
  let transitionActive = false;
  const targetPos = new THREE.Vector3();
  const targetLook = new THREE.Vector3();

  // Compute responsive distance multiplier so portrait mobile (390x844) frames the full width cleanly
  const getPortraitScale = () => {
    const aspect = camera.aspect;
    if (aspect >= 1.0) return 1.0;
    return THREE.MathUtils.clamp(0.86 / Math.max(0.42, aspect), 1.0, 1.92);
  };

  // 3-Second Cinematic Intro Camera Spline (spiraling upward from snow & gifts to hero panorama)
  const buildIntroSpline = () => {
    const pScale = getPortraitScale();
    return new THREE.CatmullRomCurve3([
      new THREE.Vector3(2.8 * pScale, 0.85, 3.2 * pScale),
      new THREE.Vector3(-3.4 * pScale, 2.35, 3.8 * pScale),
      new THREE.Vector3(-2.6 * pScale, 5.25, -4.2 * pScale),
      new THREE.Vector3(3.8 * pScale, 6.45, 4.6 * pScale),
      new THREE.Vector3(0.35, 3.98, 12.15 * pScale),
    ]);
  };

  let introSpline = buildIntroSpline();

  const computePresetTargets = (
    preset: CameraViewPreset
  ): { pos: THREE.Vector3; look: THREE.Vector3 } => {
    const pScale = getPortraitScale();
    switch (preset) {
      case 'panorama':
        return {
          pos: new THREE.Vector3(0.35, 3.98, 12.15 * pScale),
          look: new THREE.Vector3(0, 3.86, 0),
        };
      case 'closeup':
        // Mid-range botanical & clearcoat bauble material closeup
        return {
          pos: new THREE.Vector3(1.18 * Math.min(1.25, pScale), 3.05, 2.65 * Math.min(1.28, pScale)),
          look: new THREE.Vector3(0.18, 2.95, 0.42),
        };
      case 'star':
        // Multi-layered hollow crystal star topper closeup
        return {
          pos: new THREE.Vector3(0.42, 8.12, 1.82 * Math.min(1.38, pScale)),
          look: new THREE.Vector3(0, 8.04, 0),
        };
      case 'base':
        // Snow drifts, vintage wooden tree skirt & ribboned gift boxes inspection view
        return {
          pos: new THREE.Vector3(1.95 * Math.min(1.35, pScale), 1.48, 3.55 * Math.min(1.35, pScale)),
          look: new THREE.Vector3(0, 0.42, 0.15),
        };
      case 'nebula':
        // Elevated oblique cosmic spiral galaxy framing showcasing all 3 logarithmic arms on both desktop & mobile
        return {
          pos: new THREE.Vector3(0.55, 9.5, 11.1 * Math.min(2.35, pScale * 1.26)),
          look: new THREE.Vector3(0, 4.05, 0),
        };
      case 'wish':
        return {
          pos: new THREE.Vector3(0.95, 3.65, 9.2 * pScale),
          look: new THREE.Vector3(0, 3.72, 0),
        };
    }
  };

  const setPresetView = (preset: CameraViewPreset, immediate = false) => {
    introActive = false;
    ignitionProgress = 1.0;
    const { pos, look } = computePresetTargets(preset);
    if (immediate) {
      transitionActive = false;
      camera.position.copy(pos);
      controls.target.copy(look);
      camera.lookAt(look);
      controls.update();
    } else {
      targetPos.copy(pos);
      targetLook.copy(look);
      transitionActive = true;
    }
  };

  const startIntro = () => {
    introSpline = buildIntroSpline();
    introActive = true;
    transitionActive = false;
    introElapsed = 0;
    ignitionProgress = 0.0;
    controls.enabled = false;
  };

  const skipIntro = () => {
    introActive = false;
    ignitionProgress = 1.0;
    controls.enabled = true;
    setPresetView('panorama', true);
  };

  const applyHandOrbitDelta = (deltaAzimuth: number) => {
    if (introActive) return;
    const offset = camera.position.clone().sub(controls.target);
    const sph = new THREE.Spherical().setFromVector3(offset);
    sph.theta += deltaAzimuth;
    offset.setFromSpherical(sph);
    camera.position.copy(controls.target).add(offset);
  };

  const handleResize = (w: number, h: number) => {
    camera.aspect = Math.max(0.2, w / Math.max(1, h));
    camera.updateProjectionMatrix();
  };

  // Initialize at hero panorama
  setPresetView('panorama', true);

  const update = (dt: number) => {
    if (introActive) {
      introElapsed += dt;
      const rawT = THREE.MathUtils.clamp(introElapsed / introDuration, 0, 1);
      // Quintic smoothstep ease-in-out
      const eased = rawT * rawT * rawT * (rawT * (rawT * 6 - 15) + 10);
      ignitionProgress = THREE.MathUtils.clamp(rawT * 1.08, 0, 1);

      introSpline.getPointAt(eased, camera.position);
      const lookY = THREE.MathUtils.lerp(1.15, 4.12, Math.pow(rawT, 0.78));
      controls.target.set(0, lookY, 0);
      camera.lookAt(controls.target);

      if (rawT >= 1.0) {
        introActive = false;
        ignitionProgress = 1.0;
        controls.enabled = true;
      }
      return;
    }

    if (transitionActive) {
      const alpha = 1.0 - Math.exp(-dt * 4.8);
      camera.position.lerp(targetPos, alpha);
      controls.target.lerp(targetLook, alpha);
      if (
        camera.position.distanceToSquared(targetPos) < 0.001 &&
        controls.target.distanceToSquared(targetLook) < 0.001
      ) {
        camera.position.copy(targetPos);
        controls.target.copy(targetLook);
        transitionActive = false;
      }
    }

    controls.update();
  };

  return {
    camera,
    controls,
    setPresetView,
    startIntro,
    skipIntro,
    isIntroActive: () => introActive,
    getIntroIgnitionProgress: () => ignitionProgress,
    applyHandOrbitDelta,
    handleResize,
    update,
  };
}
