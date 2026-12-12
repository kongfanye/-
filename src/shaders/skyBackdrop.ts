import * as THREE from 'three';

export interface SkyBackdropResult {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uAuroraIntensity: { value: number };
    uMorphProgress: { value: number };
  };
}

export function createSkyBackdrop(): SkyBackdropResult {
  const uniforms = {
    uTime: { value: 0 },
    uTopColor: { value: new THREE.Color('#070d18') },
    uHorizonColor: { value: new THREE.Color('#182436') },
    uAuroraIntensity: { value: 0.12 },
    uMorphProgress: { value: 0.0 },
  };

  const geom = new THREE.SphereGeometry(52, 40, 28);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform float uAuroraIntensity;
      uniform float uMorphProgress;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
        float elev = clamp(dir.y, 0.0, 1.0);

        vec3 sky = mix(uHorizonColor, uTopColor, pow(elev, 0.58));

        // Subtle warm distant hearth glow behind tree without raising outer horizon brightness above snow fog
        float hearthGlow = exp(-abs(dir.y - 0.12) * 6.5) * (0.4 + 0.6 * max(0.0, -dir.z));
        sky += vec3(0.06, 0.035, 0.018) * hearthGlow * (1.0 - uMorphProgress * 0.6);

        // Procedural Nordic Aurora Borealis curtains when active or in Nebula mode
        float auroraStrength = max(uAuroraIntensity, uMorphProgress * 0.55);
        if (auroraStrength > 0.01 && dir.y > -0.05) {
          float diagX = dir.x * 3.8 + dir.y * 2.35;
          float wave1 = sin(diagX + uTime * 0.32 + sin(dir.z * 2.8 - uTime * 0.18));
          float wave2 = sin(diagX * 2.1 - uTime * 0.44 + dir.z * 4.2);
          float curtain = smoothstep(0.18, 0.96, wave1 * 0.55 + wave2 * 0.45);
          float bandY = smoothstep(0.03, 0.26, dir.y) * smoothstep(0.84, 0.34, dir.y);
          vec3 auroraCol = mix(vec3(0.05, 0.54, 0.42), vec3(0.14, 0.38, 0.66), smoothstep(-0.4, 0.6, wave2));
          sky += auroraCol * curtain * bandY * auroraStrength * 0.48;
        }

        // Crisp subtle winter starfield
        if (dir.y > 0.02) {
          vec2 starUv = dir.xz / (dir.y + 0.35) * 38.0;
          vec2 grid = floor(starUv);
          vec2 f = fract(starUv) - 0.5;
          float rnd = hash21(grid);
          if (rnd > 0.94) {
            float d = length(f);
            float twinkle = 0.65 + 0.35 * sin(uTime * (2.0 + rnd * 4.0) + rnd * 40.0);
            float star = smoothstep(0.16, 0.01, d) * twinkle * smoothstep(0.02, 0.25, dir.y);
            sky += vec3(0.88, 0.93, 1.0) * star * (0.55 + uMorphProgress * 0.65);
          }
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'WinterNightSkyDome';
  return { mesh, uniforms };
}
