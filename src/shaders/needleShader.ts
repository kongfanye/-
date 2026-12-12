import * as THREE from 'three';
import { GLSL_NOISE_COMMON } from './glslNoise';

export interface PineNeedleShaderUniforms {
  uTime: { value: number };
  uFrostAmount: { value: number };
  uWindStrength: { value: number };
  uWindDirection: { value: THREE.Vector2 };
  uMorphProgress: { value: number };
  uIntroIgnition: { value: number };
  uAudioEnergy: { value: number };
  uGlowTint: { value: THREE.Color };
}

/**
 * Custom Pine Needle Botanical Shader (SSS + Top-Facing Rim Frost/Snow + Ice-Crystal Sparkle
 * + Wind Sway + GPU Curl-Noise Galaxy Nebula Morphing).
 */
export function createPineNeedleMaterial(): {
  material: THREE.MeshStandardMaterial;
  uniforms: PineNeedleShaderUniforms;
} {
  const uniforms: PineNeedleShaderUniforms = {
    uTime: { value: 0 },
    uFrostAmount: { value: 0.62 },
    uWindStrength: { value: 0.35 },
    uWindDirection: { value: new THREE.Vector2(1.0, 0.35).normalize() },
    uMorphProgress: { value: 0.0 },
    uIntroIgnition: { value: 1.0 },
    uAudioEnergy: { value: 0.25 },
    uGlowTint: { value: new THREE.Color('#ffbe66') },
  };

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    roughness: 0.54,
    metalness: 0.04,
  });
  material.defines = { USE_UV: '' };

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        attribute vec4 aNeedleMeta;   // x: heightNorm, y: radialNorm, z: randSeed, w: shelterExposure
        attribute vec4 aNebulaTarget; // xyz: galaxy target pos, w: armPhase

        uniform float uTime;
        uniform float uWindStrength;
        uniform vec2 uWindDirection;
        uniform float uMorphProgress;

        varying vec4 vNeedleMeta;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vNebulaArm;

        ${GLSL_NOISE_COMMON}
        `
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        vNeedleMeta = aNeedleMeta;
        vNebulaArm = aNebulaTarget.w;

        // Scale needle into a crisp luminous 3D star-crystal shard during Galaxy Nebula state
        vec3 localPos = transformed * mix(1.0, 0.86, uMorphProgress);
        vec4 worldPos4 = vec4(localPos, 1.0);
        vec3 instCenter = vec3(0.0);
        #ifdef USE_INSTANCING
          instCenter = instanceMatrix[3].xyz;
          worldPos4 = instanceMatrix * worldPos4;
          mat3 instRot = mat3(instanceMatrix);
          vec3 instScaleSq = vec3(
            dot(instRot[0], instRot[0]),
            dot(instRot[1], instRot[1]),
            dot(instRot[2], instRot[2])
          );
          vWorldNormal = normalize((instRot * objectNormal) / max(sqrt(instScaleSq), vec3(1e-4)));
        #else
          vWorldNormal = normalize(objectNormal);
        #endif
        vec3 vertexOffset = worldPos4.xyz - instCenter;

        // 1. Subtle organic winter breeze sway on outer boughs
        float swayPhase = uTime * 1.55 + instCenter.y * 0.9 + aNeedleMeta.z * 6.2831;
        float swayAmp = uWindStrength * 0.032 * aNeedleMeta.y * (1.0 - uMorphProgress);
        instCenter.xz += uWindDirection * (sin(swayPhase) * swayAmp + cos(swayPhase * 0.7) * swayAmp * 0.4);
        instCenter.y += sin(swayPhase * 1.3) * swayAmp * 0.25;

        // 2. GPU Curl-Noise Morphing: Botanical Nordmann Fir <-> Rotating Galactic Spiral Nebula
        if (uMorphProgress > 0.0005) {
          float stagger = clamp((uMorphProgress * 1.24) - (1.0 - aNeedleMeta.y) * 0.14 - aNeedleMeta.z * 0.10, 0.0, 1.0);
          float m = stagger * stagger * (3.0 - 2.0 * stagger);

          // Differential galactic rotation (inner core orbits faster than outer spiral arms)
          vec3 neb = aNebulaTarget.xyz;
          float rGal = length(neb.xz);
          float angVel = 0.22 + 0.36 / (0.65 + rGal * 0.45);
          float rotAngle = uTime * angVel;
          float ca = cos(rotAngle);
          float sa = sin(rotAngle);
          vec3 rotatedNeb = vec3(
            neb.x * ca - neb.z * sa,
            neb.y + sin(uTime * 0.8 + aNeedleMeta.z * 6.28) * 0.08,
            neb.x * sa + neb.z * ca
          );

          // Swirling divergence-free Curl Noise streamline arc mid-transition
          float arcEnvelope = sin(m * 3.14159265);
          vec3 curl = xmasCurlNoise(mix(instCenter, rotatedNeb, 0.5) * 0.55, uTime * 0.85);
          instCenter = mix(instCenter, rotatedNeb, m) + curl * (arcEnvelope * 0.95);
        }

        worldPos4.xyz = instCenter + vertexOffset;
        vWorldPos = worldPos4.xyz;
        vec4 mvPosition = modelViewMatrix * worldPos4;
        gl_Position = projectionMatrix * mvPosition;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform float uFrostAmount;
        uniform float uMorphProgress;
        uniform float uIntroIgnition;
        uniform float uAudioEnergy;
        uniform vec3 uGlowTint;

        varying vec4 vNeedleMeta;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vNebulaArm;

        ${GLSL_NOISE_COMMON}
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>

        float heightNorm = vNeedleMeta.x;
        float radialNorm = vNeedleMeta.y;
        float randSeed = vNeedleMeta.z;
        float exposure = vNeedleMeta.w;
        float tipProgress = clamp(vUv.y, 0.0, 1.0);

        // Rich Nordmann fir foliage color gradient:
        // deep shadowed forest pine inside -> lush spruce emerald mid -> vibrant young shoot tips
        vec3 deepPine = vec3(0.022, 0.088, 0.046);
        vec3 midFir = vec3(0.056, 0.205, 0.105);
        vec3 freshTip = vec3(0.118, 0.325, 0.162);

        vec3 needleCol = mix(deepPine, midFir, smoothstep(0.05, 0.72, radialNorm));
        needleCol = mix(needleCol, freshTip, smoothstep(0.52, 1.0, tipProgress) * (0.38 + 0.62 * radialNorm));
        // Subtle per-needle botanical hue variance & interior branch self-occlusion
        needleCol *= (0.86 + 0.26 * randSeed) * mix(0.54, 1.04, exposure);

        // Top-facing Rim Frost & Snow Accumulation concentrated naturally on outer exposed bough tips!
        vec3 wNorm = normalize(vWorldNormal);
        float upwardness = clamp(wNorm.y, 0.0, 1.0);
        float frostNoise = xmasNoise3D(vWorldPos * 8.5 + vec3(0.0, randSeed * 3.1, 0.0)) * 0.5 + 0.5;
        float snowThreshold = mix(0.95, 0.44, uFrostAmount * exposure);
        float snowMask = smoothstep(snowThreshold, snowThreshold + 0.24, upwardness * (0.62 + 0.52 * frostNoise))
                       * smoothstep(0.42, 0.95, radialNorm)
                       * smoothstep(0.32, 0.98, tipProgress)
                       * (1.0 - uMorphProgress);

        vec3 frostAlbedo = vec3(0.76, 0.84, 0.94);
        diffuseColor.rgb *= mix(needleCol, frostAlbedo, clamp(snowMask, 0.0, 0.86));

        // In Galaxy Nebula state, morph foliage into cosmic starlight palette (champagne gold, aurora cyan, sapphire)
        if (uMorphProgress > 0.001) {
          vec3 armColA = vec3(0.96, 0.76, 0.44);
          vec3 armColB = vec3(0.28, 0.80, 0.86);
          vec3 armColC = vec3(0.66, 0.82, 1.00);
          vec3 galCol = mix(armColA, armColB, smoothstep(0.0, 0.5, fract(vNebulaArm * 1.7)));
          galCol = mix(galCol, armColC, smoothstep(0.5, 1.0, fract(vNebulaArm * 1.7 + 0.25)));
          diffuseColor.rgb = mix(diffuseColor.rgb, galCol, uMorphProgress * 0.85);
        }
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        // Glossy waxy fir cuticle with slightly crisper icy sheen on frosted upper ridges
        roughnessFactor = mix(0.52, 0.28, clamp(vWorldNormal.y, 0.0, 1.0) * uFrostAmount);
        `
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>

        vec3 viewDirW = normalize(cameraPosition - vWorldPos);
        vec3 wNorm2 = normalize(vWorldNormal);

        // 1. Botanical Subsurface Scattering (SSS):
        // Warm internal fairy-garland & hearth light transmitting through thin emerald needle tips!
        vec3 coreLightOrigin = vec3(0.0, clamp(vWorldPos.y, 1.2, 7.2), 0.0);
        vec3 dirFromCore = normalize(vWorldPos - coreLightOrigin);
        float coreBacklit = pow(clamp(dot(viewDirW, dirFromCore - wNorm2 * 0.35), 0.0, 1.0), 2.6);

        vec3 hearthPos = vec3(3.4, 1.8, 3.6);
        vec3 dirFromHearth = normalize(vWorldPos - hearthPos);
        float hearthBacklit = pow(clamp(dot(viewDirW, dirFromHearth - wNorm2 * 0.3), 0.0, 1.0), 3.2)
                            * clamp(1.0 - length(vWorldPos - hearthPos) / 11.0, 0.0, 1.0);

        float ignitionMask = smoothstep(vNeedleMeta.x - 0.08, vNeedleMeta.x + 0.06, uIntroIgnition);
        float translucency = (0.28 + 0.72 * vUv.y) * (0.4 + 0.6 * vNeedleMeta.y);
        vec3 sssTint = mix(vec3(0.18, 0.56, 0.22), uGlowTint, 0.55);
        vec3 sssContrib = sssTint * (coreBacklit * (0.34 + uAudioEnergy * 0.28) * ignitionMask + hearthBacklit * 0.28)
                        * translucency * (1.0 - uMorphProgress);

        reflectedLight.directDiffuse += sssContrib;

        // 2. Rim Frost Grazing Fresnel + Micro Ice-Crystal Sparkle (细微冰晶闪烁)
        float rimFresnel = pow(1.0 - abs(dot(viewDirW, wNorm2)), 3.2);
        float frostPresence = clamp(wNorm2.y, 0.0, 1.0) * uFrostAmount * vNeedleMeta.w * (1.0 - uMorphProgress);
        reflectedLight.indirectSpecular += vec3(0.32, 0.45, 0.62) * rimFresnel * frostPresence * 0.55;

        if (frostPresence > 0.08) {
          // High-frequency 3D micro-crystal lattice glints that twinkle as view/light angle shifts
          vec3 crystalCell = floor(vWorldPos * 165.0 + vec3(vNeedleMeta.z * 23.0));
          vec3 facetDir = normalize(xmasHash33(crystalCell) * 2.0 - 1.0);
          vec3 halfVec = normalize(viewDirW + normalize(vec3(0.45, 0.78, 0.52)));
          float glint = pow(max(0.0, dot(facetDir, halfVec)), 34.0);
          float sparkleGate = step(0.62, xmasHash13(crystalCell + 7.1));
          // Clamp sparkle below harsh blowout while keeping crisp diamond glints
          vec3 sparkleCol = vec3(0.85, 0.94, 1.0) * min(glint * sparkleGate * frostPresence * 2.1, 0.85);
          reflectedLight.directSpecular += sparkleCol;
        }

        // 3. Cosmic Nebula Self-Luminance during Galaxy Morph (calibrated radial rolloff prevents central white clipping!)
        if (uMorphProgress > 0.001) {
          float pulse = 0.76 + 0.24 * sin(uTime * 2.4 + vNeedleMeta.z * 12.0);
          float rGalFrag = length(vWorldPos.xz);
          // Gentle density-aware attenuation inside r < 1.8m so the Crystal Star core remains crisp & golden
          float radialBalance = mix(0.46, 1.08, smoothstep(0.25, 2.4, rGalFrag));
          vec3 coreWarmTint = mix(vec3(1.0, 0.74, 0.38), diffuseColor.rgb, smoothstep(0.2, 2.2, rGalFrag));
          reflectedLight.directDiffuse += coreWarmTint * uMorphProgress * pulse * 0.92 * radialBalance;
        }
        `
      );
  };

  material.customProgramCacheKey = () => 'pine-needle-sss-frost-v1';
  return { material, uniforms };
}
