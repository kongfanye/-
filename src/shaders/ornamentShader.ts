import * as THREE from 'three';
import { GLSL_NOISE_COMMON } from './glslNoise';

export interface OrnamentShaderUniforms {
  uTime: { value: number };
  uMorphProgress: { value: number };
}

/**
 * Blown-Glass & Brushed Metallic Ornament Physical Shader:
 * - High-gloss Clearcoat lacquer layer reflecting our procedural Fireplace PMREM HDR environment
 * - Automatic brushed antique brass crown cap & eyelet ring masking (vLocalPos.y > -0.032) on baubles
 * - Procedural high-frequency anisotropic micro-scratches & hand-blown glass swirl imperfections
 */
export function createClearcoatOrnamentMaterial(isBrassBell = false): {
  material: THREE.MeshPhysicalMaterial;
  uniforms: OrnamentShaderUniforms;
} {
  const uniforms: OrnamentShaderUniforms = {
    uTime: { value: 0 },
    uMorphProgress: { value: 0.0 },
  };

  const material = new THREE.MeshPhysicalMaterial({
    color: isBrassBell ? new THREE.Color('#efd08e') : new THREE.Color('#ffffff'),
    roughness: isBrassBell ? 0.19 : 0.11,
    metalness: isBrassBell ? 0.94 : 0.76,
    clearcoat: 1.0,
    clearcoatRoughness: isBrassBell ? 0.14 : 0.05,
    envMapIntensity: 1.75,
    reflectivity: 0.95,
  });

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vLocalOrnPos;
        varying vec3 vOrnWorldPos;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        #include <begin_vertex>
        vLocalOrnPos = position;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vec4 wpOrn = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wpOrn = instanceMatrix * wpOrn;
        #endif
        wpOrn = modelMatrix * wpOrn;
        vOrnWorldPos = wpOrn.xyz;
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform float uTime;
        uniform float uMorphProgress;
        varying vec3 vLocalOrnPos;
        varying vec3 vOrnWorldPos;
        ${GLSL_NOISE_COMMON}
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        // Automatically render fluted crown cap & hanging ring (local y > -0.032) in brushed antique brass!
        float capMask = ${isBrassBell ? '0.0' : 'smoothstep(-0.033, -0.030, vLocalOrnPos.y)'};
        vec3 antiqueBrass = vec3(0.89, 0.73, 0.43);
        diffuseColor.rgb = mix(diffuseColor.rgb, antiqueBrass, capMask);
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        // Procedural microscopic hairline scratches & lathe brushed grain (微观划痕细节)
        float thetaOrn = atan(vLocalOrnPos.z, vLocalOrnPos.x);
        float brushedLathe = sin(vLocalOrnPos.y * 420.0 + thetaOrn * 2.0) * 0.5 + 0.5;
        float hairlineA = abs(sin((thetaOrn * 18.0 + vLocalOrnPos.y * 260.0) + xmasNoise3D(vLocalOrnPos * 65.0) * 2.5));
        float hairlineB = abs(sin((thetaOrn * 23.0 - vLocalOrnPos.y * 195.0) + xmasNoise3D(vLocalOrnPos * 85.0 + 11.0) * 2.5));
        float microScratch = smoothstep(0.96, 1.0, hairlineA) * 0.085 + smoothstep(0.97, 1.0, hairlineB) * 0.075;
        float capR = ${isBrassBell ? '1.0' : 'smoothstep(-0.033, -0.030, vLocalOrnPos.y)'};

        roughnessFactor = clamp(
          roughnessFactor + microScratch + mix(0.015, 0.08, capR) * brushedLathe,
          0.04,
          0.55
        );
        `
      )
      .replace(
        '#include <metalnessmap_fragment>',
        /* glsl */ `
        #include <metalnessmap_fragment>
        float capMetal = ${isBrassBell ? '1.0' : 'smoothstep(-0.033, -0.030, vLocalOrnPos.y)'};
        metalnessFactor = mix(metalnessFactor, 0.95, capMetal);
        `
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        #include <normal_fragment_maps>
        // Subtle clearcoat surface micro-imperfection perturbation
        vec3 scratchGrad = vec3(
          xmasNoise3D(vLocalOrnPos * 140.0),
          xmasNoise3D(vLocalOrnPos * 140.0 + 19.3),
          xmasNoise3D(vLocalOrnPos * 140.0 + 41.7)
        ) * 0.022;
        normal = normalize(normal + scratchGrad);
        `
      );
  };

  material.customProgramCacheKey = () =>
    isBrassBell ? 'ornament-clearcoat-bell-v1' : 'ornament-clearcoat-glass-v1';

  return { material, uniforms };
}
