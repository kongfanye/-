import * as THREE from 'three';
import { GLSL_NOISE_COMMON } from './glslNoise';

export interface GarlandShaderUniforms {
  [uniform: string]: THREE.IUniform;
  uTime: { value: number };
  uIntroIgnition: { value: number };
  uMorphProgress: { value: number };
  uAudioBands: { value: THREE.Vector4 }; // x: bass, y: lowMid, z: highMid, w: treble
  uPixelRatio: { value: number };
}

/**
 * Creates synchronized custom shaders for:
 * 1. The 560 instanced warm LED/tungsten fairy bulbs along the spiral garland
 * 2. Volumetric Halo & Optical Depth-of-Field Bokeh Disc particles (景深散景粒子)
 * Driven by bottom-to-top Intro Ignition, real-time FFT audio frequency bands, and Galaxy Nebula morphing!
 */
export function createGarlandAndBokehMaterials(): {
  bulbMaterial: THREE.ShaderMaterial;
  bokehMaterial: THREE.ShaderMaterial;
  uniforms: GarlandShaderUniforms;
} {
  const uniforms: GarlandShaderUniforms = {
    uTime: { value: 0 },
    uIntroIgnition: { value: 1.0 },
    uMorphProgress: { value: 0.0 },
    uAudioBands: { value: new THREE.Vector4(0.25, 0.22, 0.20, 0.18) },
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
  };

  // Shared FFT frequency band lookup GLSL helper
  const audioBandLookupGLSL = /* glsl */ `
    float sampleAudioBand(float bandNorm, vec4 bands) {
      if (bandNorm < 0.33) {
        return mix(bands.x, bands.y, bandNorm / 0.33);
      } else if (bandNorm < 0.66) {
        return mix(bands.y, bands.z, (bandNorm - 0.33) / 0.33);
      } else {
        return mix(bands.z, bands.w, (bandNorm - 0.66) / 0.34);
      }
    }
  `;

  const bulbMaterial = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aBulbMeta;     // x: heightNorm, y: freqBand, z: phase, w: paletteIdx
      attribute vec4 aNebulaTarget; // xyz: galaxy pos, w: armPhase

      uniform float uTime;
      uniform float uIntroIgnition;
      uniform float uMorphProgress;
      uniform vec4 uAudioBands;

      varying vec3 vBulbColor;
      varying vec3 vLocalNormal;
      varying vec3 vViewDir;
      varying float vIntensity;

      ${GLSL_NOISE_COMMON}
      ${audioBandLookupGLSL}

      void main() {
        #ifdef USE_INSTANCING_COLOR
          vBulbColor = instanceColor;
        #else
          vBulbColor = vec3(1.0, 0.78, 0.42);
        #endif

        float hNorm = aBulbMeta.x;
        float bandVal = sampleAudioBand(aBulbMeta.y, uAudioBands);
        float ignition = smoothstep(hNorm - 0.06, hNorm + 0.03, uIntroIgnition);
        // Sparkle flare right as the ignition wave sweeps past this tier!
        float ignitionSpark = exp(-pow((uIntroIgnition - hNorm) * 14.0, 2.0)) * step(0.01, uIntroIgnition) * step(uIntroIgnition, 0.99);

        float twinkle = 0.84 + 0.16 * sin(uTime * 2.8 + aBulbMeta.z * 3.0);
        vIntensity = ignition * (0.82 + bandVal * 0.72) * twinkle + ignitionSpark * 0.95;

        // Slightly pulse bulb size with music beat
        vec3 scaledLocal = position * (0.95 + bandVal * 0.22);

        vec4 worldPos = vec4(scaledLocal, 1.0);
        vec3 bulbCenter = vec3(0.0);
        #ifdef USE_INSTANCING
          bulbCenter = instanceMatrix[3].xyz;
          worldPos = instanceMatrix * worldPos;
          vLocalNormal = normalize(mat3(instanceMatrix) * normal);
        #else
          vLocalNormal = normalize(normal);
        #endif
        vec3 bulbOffset = worldPos.xyz - bulbCenter;

        if (uMorphProgress > 0.0005) {
          float m = smoothstep(0.0, 1.0, uMorphProgress);
          vec3 neb = aNebulaTarget.xyz;
          float rGal = length(neb.xz);
          float ang = uTime * (0.22 + 0.36 / (0.65 + rGal * 0.45));
          vec3 rotNeb = vec3(
            neb.x * cos(ang) - neb.z * sin(ang),
            neb.y,
            neb.x * sin(ang) + neb.z * cos(ang)
          );
          vec3 curl = xmasCurlNoise(mix(bulbCenter, rotNeb, 0.5) * 0.55, uTime * 0.85);
          bulbCenter = mix(bulbCenter, rotNeb, m) + curl * (sin(m * 3.14159) * 0.85);
        }

        worldPos.xyz = bulbCenter + bulbOffset * mix(1.0, 1.25, uMorphProgress);

        worldPos = modelMatrix * worldPos;
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vBulbColor;
      varying vec3 vLocalNormal;
      varying vec3 vViewDir;
      varying float vIntensity;

      void main() {
        // Warm glowing inner filament core + tinted glass shell rim (calibrated HDR ~1.25..1.75, zero harsh blowout!)
        float centerFacing = clamp(dot(normalize(vLocalNormal), normalize(vViewDir)), 0.0, 1.0);
        vec3 filamentCore = mix(vBulbColor, vec3(1.0, 0.95, 0.84), pow(centerFacing, 2.2) * 0.65);
        vec3 hdrOut = filamentCore * (0.22 + vIntensity * 1.32);
        gl_FragColor = vec4(hdrOut, 1.0);
      }
    `,
  });

  // Volumetric Optical Halo & Depth-of-Field Bokeh Disc Particle Shader
  const bokehMaterial = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute vec4 aBulbMeta;
      attribute vec4 aNebulaTarget;

      uniform float uTime;
      uniform float uIntroIgnition;
      uniform float uMorphProgress;
      uniform vec4 uAudioBands;
      uniform float uPixelRatio;

      varying vec3 vColor;
      varying float vAlpha;
      varying float vCocBlur; // Circle-of-confusion optical bokeh factor [0..1]

      ${GLSL_NOISE_COMMON}
      ${audioBandLookupGLSL}

      void main() {
        vColor = color;
        float hNorm = aBulbMeta.x;
        float bandVal = sampleAudioBand(aBulbMeta.y, uAudioBands);
        float ignition = smoothstep(hNorm - 0.06, hNorm + 0.03, uIntroIgnition);
        float twinkle = 0.78 + 0.22 * sin(uTime * 3.1 + aBulbMeta.z * 2.7);

        vec3 wp = position;
        if (uMorphProgress > 0.0005) {
          float m = smoothstep(0.0, 1.0, uMorphProgress);
          vec3 neb = aNebulaTarget.xyz;
          float rGal = length(neb.xz);
          float ang = uTime * (0.22 + 0.36 / (0.65 + rGal * 0.45));
          vec3 rotNeb = vec3(
            neb.x * cos(ang) - neb.z * sin(ang),
            neb.y,
            neb.x * sin(ang) + neb.z * cos(ang)
          );
          vec3 curl = xmasCurlNoise(mix(wp, rotNeb, 0.5) * 0.55, uTime * 0.85);
          wp = mix(wp, rotNeb, m) + curl * (sin(m * 3.14159) * 0.85);
        }

        vec4 mvPos = modelViewMatrix * vec4(wp, 1.0);
        float dist = max(0.6, -mvPos.z);

        // Optical Depth-of-Field Circle of Confusion:
        // Foreground (< 2.8m) and far background (> 11.5m) bulbs bloom into soft bokeh aperture discs!
        float nearDefocus = smoothstep(3.4, 1.1, dist);
        float farDefocus = smoothstep(10.5, 16.5, dist);
        vCocBlur = clamp(max(nearDefocus, farDefocus * 0.75), 0.0, 1.0);

        float baseSize = (138.0 + bandVal * 48.0 + vCocBlur * 72.0) * uPixelRatio / dist;
        gl_PointSize = clamp(baseSize, 10.5 * uPixelRatio, 88.0) * step(0.01, ignition);
        float distPresence = mix(1.0, 1.56, smoothstep(7.0, 19.0, dist));
        vAlpha = ignition * (0.31 + bandVal * 0.25) * twinkle * distPresence;

        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      varying float vCocBlur;

      void main() {
        vec2 p = (gl_PointCoord - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        // 1. Volumetric inverse-exponential atmospheric scatter halo
        float volumetricCore = exp(-r * r * 4.2) * (1.0 - vCocBlur * 0.45);
        float softAura = pow(max(0.0, 1.0 - r), 2.2) * 0.55;

        // 2. Optical Lens Bokeh Disc + Subtle Airy Aperture Ring when out-of-focus (vCocBlur > 0)
        float bokehDisc = smoothstep(0.96, 0.72, r) * 0.34 * vCocBlur;
        float bokehRing = smoothstep(0.66, 0.84, r) * smoothstep(0.98, 0.84, r) * 0.46 * vCocBlur;

        float intensity = volumetricCore + softAura + bokehDisc + bokehRing;
        // Subtle warm-gold to amber-rose optical rim tint on bokeh ring
        vec3 col = mix(vColor, vColor * vec3(1.08, 0.96, 0.88), bokehRing);

        gl_FragColor = vec4(col * intensity * vAlpha, clamp(intensity * vAlpha, 0.0, 1.0));
      }
    `,
  });

  return { bulbMaterial, bokehMaterial, uniforms };
}
