import * as THREE from 'three';

/**
 * Procedurally synthesizes an HDR floating-point equirectangular environment map
 * representing a warm winter chalet living room with:
 * - Flickering stone fireplace hearth glow on front-right (+X, +Z)
 * - Paned winter window casting cool silver-blue moonlight from back-left (-X, -Z)
 * - Warm timber ceiling chandelier soft bounce (+Y)
 * - Aged oak floor & snow-bounce ambient base (-Y)
 * Filtered through THREE.PMREMGenerator for physically accurate Clearcoat & Metallic PBR reflections!
 */
export function generateFireplacePMREMEnvironment(
  renderer: THREE.WebGLRenderer
): THREE.WebGLRenderTarget {
  const width = 256;
  const height = 128;
  const data = new Float32Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    // v = 0 at bottom (-pi/2), v = 1 at top (+pi/2)
    const v = (y + 0.5) / height;
    const phi = (v - 0.5) * Math.PI; // [-pi/2, +pi/2]
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const theta = (u - 0.5) * Math.PI * 2.0; // [-pi, +pi]

      const dx = cosPhi * Math.cos(theta);
      const dy = sinPhi;
      const dz = cosPhi * Math.sin(theta);

      // Base dark timber chalet ambient
      let r = 0.045 + 0.03 * Math.max(0, dy);
      let g = 0.040 + 0.03 * Math.max(0, dy);
      let b = 0.055 + 0.05 * Math.max(0, dy);

      // 1. Warm Indoor Fireplace Hearth (+X = 0.68, +Y = -0.05, +Z = 0.73)
      const hearthDot = Math.max(0, dx * 0.68 + dy * -0.05 + dz * 0.73);
      const hearthBroad = Math.pow(hearthDot, 5.0);
      const hearthCore = Math.pow(hearthDot, 28.0);
      r += hearthBroad * 1.45 + hearthCore * 4.2;
      g += hearthBroad * 0.72 + hearthCore * 2.15;
      b += hearthBroad * 0.24 + hearthCore * 0.65;

      // 2. Tall Paned Winter Chalet Window (-X = -0.72, +Y = 0.24, -Z = -0.65)
      const winDot = Math.max(0, dx * -0.72 + dy * 0.24 + dz * -0.65);
      if (winDot > 0.65) {
        // Subtle window muntin cross-bars for realistic clearcoat specular reflections!
        const barX = Math.abs(Math.sin(theta * 9.0)) < 0.08 ? 0.25 : 1.0;
        const barY = Math.abs(Math.sin(phi * 8.0)) < 0.08 ? 0.25 : 1.0;
        const paneMask = Math.pow((winDot - 0.65) / 0.35, 1.8) * barX * barY;
        r += paneMask * 0.85;
        g += paneMask * 1.22;
        b += paneMask * 1.95;
      }

      // 3. Overhead Warm Chandelier / Ceiling Softboxes (+Y)
      const ceilDot = Math.max(0, dy);
      const chandelier1 = Math.pow(Math.max(0, dx * 0.25 + dy * 0.92 + dz * -0.28), 22.0);
      const chandelier2 = Math.pow(Math.max(0, dx * -0.32 + dy * 0.90 + dz * 0.28), 22.0);
      r += Math.pow(ceilDot, 3.0) * 0.24 + (chandelier1 + chandelier2) * 2.6;
      g += Math.pow(ceilDot, 3.0) * 0.18 + (chandelier1 + chandelier2) * 1.95;
      b += Math.pow(ceilDot, 3.0) * 0.12 + (chandelier1 + chandelier2) * 1.15;

      // 4. Lower Snow & Warm Oak Floor Bounce (-Y)
      const floorDot = Math.max(0, -dy);
      r += Math.pow(floorDot, 2.0) * 0.16;
      g += Math.pow(floorDot, 2.0) * 0.15;
      b += Math.pow(floorDot, 2.0) * 0.18;

      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 1.0;
    }
  }

  const equirectTex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  equirectTex.mapping = THREE.EquirectangularReflectionMapping;
  equirectTex.magFilter = THREE.LinearFilter;
  equirectTex.minFilter = THREE.LinearFilter;
  equirectTex.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(equirectTex);

  equirectTex.dispose();
  pmrem.dispose();

  return envRT;
}
