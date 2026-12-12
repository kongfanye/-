import * as THREE from 'three';
import { createPRNG } from '../utils/prng';
import { GLSL_NOISE_COMMON } from './glslNoise';

export interface SnowSystemResult {
  snowPoints: THREE.Points;
  terrainMaterial: THREE.MeshStandardMaterial;
  uniforms: {
    uTime: { value: number };
    uSnowDensity: { value: number };
    uWindSpeed: { value: number };
    uWindAngle: { value: number };
    uPixelRatio: { value: number };
    uTreeGlowColor: { value: THREE.Color };
    uIntroIgnition: { value: number };
    uHorizonColor: { value: THREE.Color };
    uMorphProgress: { value: number };
  };
}

/**
 * Builds:
 * 1. 3,800 GPU 3D Falling Snowflakes driven by divergence-free 3D Curl Noise trajectories,
 *    wind speed & wind direction controls, and depth-bokeh crystalline snowflake rendering.
 * 2. Custom Ground Snow Terrain Material with warm tree bounce-light pool, micro-specular
 *    ice-crystal surface sparkles (地面微弱积雪反光), and seamless radial horizon blending.
 */
export function createCurlSnowAndTerrainSystem(): SnowSystemResult {
  const rng = createPRNG(314159);

  const uniforms = {
    uTime: { value: 0 },
    uSnowDensity: { value: 0.68 }, // [0..1] active particle fraction & opacity
    uWindSpeed: { value: 0.38 },   // [0..1.5]
    uWindAngle: { value: 0.35 },   // radians
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    uTreeGlowColor: { value: new THREE.Color('#ffb95e') },
    uIntroIgnition: { value: 1.0 },
    uHorizonColor: { value: new THREE.Color('#182436') },
    uMorphProgress: { value: 0.0 },
  };

  // 1. 3D Curl-Noise Falling Snow Particles
  const maxFlakes = 3800;
  const positions = new Float32Array(maxFlakes * 3);
  const seeds = new Float32Array(maxFlakes * 4); // x: rank [0..1], y: size, z: fallSpeed, w: phase

  for (let i = 0; i < maxFlakes; i++) {
    positions[i * 3] = (rng() - 0.5) * 20.0;
    positions[i * 3 + 1] = rng() * 12.5;
    positions[i * 3 + 2] = (rng() - 0.5) * 20.0;

    seeds[i * 4] = i / maxFlakes; // used for smooth density slider culling!
    seeds[i * 4 + 1] = 0.55 + rng() * 0.95;
    seeds[i * 4 + 2] = 0.55 + rng() * 0.75;
    seeds[i * 4 + 3] = rng() * Math.PI * 2;
  }

  const flakeGeom = new THREE.BufferGeometry();
  flakeGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  flakeGeom.setAttribute('aSnowSeed', new THREE.BufferAttribute(seeds, 4));

  const flakeMat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aSnowSeed;
      uniform float uTime;
      uniform float uSnowDensity;
      uniform float uWindSpeed;
      uniform float uWindAngle;
      uniform float uPixelRatio;
      uniform float uMorphProgress;

      varying float vVisibility;
      varying float vPhase;
      varying float vTreeWarmth;

      ${GLSL_NOISE_COMMON}

      void main() {
        // Smoothly cull excess flakes when user lowers Snow Intensity slider
        float activeGate = smoothstep(aSnowSeed.x - 0.04, aSnowSeed.x + 0.04, uSnowDensity);
        vPhase = aSnowSeed.w + uTime * (0.8 + aSnowSeed.z);

        vec3 boxSpan = vec3(20.0, 12.5, 20.0);
        vec3 p = position;

        // Gravity fall + directional wind drift
        vec2 windDir = vec2(cos(uWindAngle), sin(uWindAngle));
        float fallDist = uTime * (0.68 + aSnowSeed.z * 0.65) * (0.65 + uWindSpeed * 0.45);
        p.y -= fallDist;
        p.xz += windDir * (uTime * uWindSpeed * 1.45);

        // Wrap cleanly inside 20m x 12.5m x 20m winter volume around tree
        p.x = mod(p.x + 10.0, boxSpan.x) - 10.0;
        p.y = mod(p.y, boxSpan.y);
        p.z = mod(p.z + 10.0, boxSpan.z) - 10.0;

        // Apply divergence-free 3D Curl Noise turbulence eddies!
        vec3 curl = xmasCurlNoise(p * 0.28 + vec3(aSnowSeed.w), uTime * 0.42);
        p += curl * (0.42 + uWindSpeed * 0.38);

        // Fade near top ceiling & ground contact so flakes never pop abruptly
        float edgeFade = smoothstep(0.0, 0.65, p.y) * smoothstep(12.5, 11.0, p.y);
        vVisibility = activeGate * edgeFade * (1.0 - uMorphProgress * 0.55);

        // Flakes drifting close to the illuminated fir tree pick up warm golden fairy light!
        float distToTreeAxis = length(p.xz);
        float inCanopyHeight = smoothstep(0.4, 1.8, p.y) * smoothstep(8.5, 6.5, p.y);
        vTreeWarmth = smoothstep(3.6, 1.2, distToTreeAxis) * inCanopyHeight;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float depth = max(0.5, -mv.z);
        gl_PointSize = clamp((34.0 * aSnowSeed.y * uPixelRatio) / depth, 2.0, 26.0) * step(0.01, vVisibility);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTreeGlowColor;
      varying float vVisibility;
      varying float vPhase;
      varying float vTreeWarmth;

      void main() {
        if (vVisibility < 0.01) discard;
        vec2 uv = (gl_PointCoord - 0.5) * 2.0;
        float r = length(uv);
        if (r > 1.0) discard;

        // Soft 6-fold ice crystal dendritic kernel + optical bokeh falloff
        float angle = atan(uv.y, uv.x) + vPhase * 0.35;
        float hexRay = 0.82 + 0.18 * cos(angle * 6.0);
        float flakeAlpha = smoothstep(1.0, 0.12, r / hexRay) * 0.72;

        vec3 snowTint = mix(vec3(0.84, 0.90, 0.98), uTreeGlowColor * 1.15, vTreeWarmth * 0.55);
        gl_FragColor = vec4(snowTint, flakeAlpha * vVisibility);
      }
    `,
  });

  const snowPoints = new THREE.Points(flakeGeom, flakeMat);
  snowPoints.name = 'CurlNoiseFallingSnow';
  snowPoints.frustumCulled = false;

  // 2. Custom Ground Snow Terrain Material with Warm Tree Bounce & Micro-Specular Ice Glints
  const terrainMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#c8d5e4'), // calibrated albedo < 0.85 so snow NEVER blows out under ACES/Bloom!
    roughness: 0.76,
    metalness: 0.03,
  });

  terrainMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vSnowWorldPos;
        varying vec3 vSnowWorldNormal;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vSnowWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vSnowWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform vec3 uTreeGlowColor;
        uniform float uIntroIgnition;
        uniform vec3 uHorizonColor;
        uniform float uMorphProgress;

        varying vec3 vSnowWorldPos;
        varying vec3 vSnowWorldNormal;
        ${GLSL_NOISE_COMMON}
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        // Moody nocturnal winter snowdrifts: cool slate-blue troughs & soft moonlit silver crests
        float grain = xmasNoise3D(vSnowWorldPos * 12.0) * 0.025;
        float driftShade = clamp(vSnowWorldNormal.y, 0.0, 1.0);
        vec3 shadowTint = vec3(0.36, 0.45, 0.58);
        vec3 crestTint = vec3(0.58, 0.66, 0.76);
        diffuseColor.rgb = mix(shadowTint, crestTint, smoothstep(0.88, 1.0, driftShade)) + grain;
        `
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>

        float rGround = length(vSnowWorldPos.xz);
        vec3 viewDirS = normalize(cameraPosition - vSnowWorldPos);

        // 1. Subtle Warm Fairy-Garland Bounce Light Pool around the tree skirt & gifts (calibrated to never overexpose!)
        float warmPool = exp(-rGround * rGround * 0.14) * smoothstep(0.0, 0.35, uIntroIgnition) * (1.0 - uMorphProgress * 0.65);
        reflectedLight.indirectDiffuse += uTreeGlowColor * warmPool * 0.10;

        // 2. Ground Snow Micro-Specular Ice Crystal Glints (地面微弱积雪反光)
        if (rGround < 16.0) {
          vec3 snowCell = floor(vSnowWorldPos * 92.0);
          vec3 iceFacet = normalize(xmasHash33(snowCell) * 2.0 - 1.0);
          vec3 halfLight = normalize(viewDirS + normalize(vec3(0.42, 0.78, 0.48)));
          float iceGlint = pow(max(0.0, dot(iceFacet, halfLight)), 38.0);
          float densityMask = step(0.76, xmasHash13(snowCell + 3.7)) * smoothstep(16.0, 2.0, rGround);
          vec3 glintTint = mix(vec3(0.75, 0.88, 1.0), uTreeGlowColor, warmPool * 0.55);
          reflectedLight.directSpecular += glintTint * min(iceGlint * densityMask * 0.95, 0.42);
        }
        `
      )
      .replace(
        '#include <fog_fragment>',
        /* glsl */ `
        #include <fog_fragment>
        // Seamless outer clearing horizon fade (18m -> 44m) matching sky horizon radiance
        float horizonBlend = smoothstep(18.0, 44.5, length(vSnowWorldPos.xz));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uHorizonColor, clamp(horizonBlend, 0.0, 1.0));
        // Dissolve snow ground smoothly into deep cosmic space during Galaxy Nebula transformation
        float cosmicDissolve = 1.0 - smoothstep(0.18, 0.86, uMorphProgress);
        gl_FragColor.rgb = mix(vec3(0.018, 0.032, 0.062), gl_FragColor.rgb, cosmicDissolve);
        `
      );
  };

  terrainMaterial.customProgramCacheKey = () => 'ground-snow-glint-v1';

  return {
    snowPoints,
    terrainMaterial,
    uniforms,
  };
}
