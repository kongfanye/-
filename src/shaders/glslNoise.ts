/**
 * Shared high-performance GLSL 3D Hash, Smooth Value Noise, and Divergence-Free Curl Noise
 * snippets for Pine Needle Morphing, Ice-Crystal Sparkles, and 3D Falling Snow trajectories.
 */
export const GLSL_NOISE_COMMON = /* glsl */ `
float xmasHash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 xmasHash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

float xmasNoise3D(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = xmasHash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = xmasHash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = xmasHash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = xmasHash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = xmasHash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = xmasHash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = xmasHash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = xmasHash13(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);

  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);

  return mix(nxy0, nxy1, f.z) * 2.0 - 1.0;
}

// Fast analytical divergence-free 3D Curl Noise field
vec3 xmasCurlNoise(vec3 p, float t) {
  float e = 0.15;
  vec3 q = p + vec3(t * 0.18, -t * 0.22, t * 0.15);

  float n1 = xmasNoise3D(q + vec3(0.0, e, 0.0)) - xmasNoise3D(q - vec3(0.0, e, 0.0));
  float n2 = xmasNoise3D(q + vec3(0.0, 0.0, e)) - xmasNoise3D(q - vec3(0.0, 0.0, e));
  float n3 = xmasNoise3D(q + vec3(e, 0.0, 0.0)) - xmasNoise3D(q - vec3(e, 0.0, 0.0));

  float m1 = xmasNoise3D(q.yzx + vec3(17.3, e, 0.0)) - xmasNoise3D(q.yzx + vec3(17.3, -e, 0.0));
  float m2 = xmasNoise3D(q.zxy + vec3(31.7, 0.0, e)) - xmasNoise3D(q.zxy + vec3(31.7, 0.0, -e));
  float m3 = xmasNoise3D(q.xyz + vec3(e + 47.1, 0.0, 0.0)) - xmasNoise3D(q.xyz + vec3(-e + 47.1, 0.0, 0.0));

  return vec3(n1 - m2, n2 - m3, n3 - m1) / (2.0 * e);
}
`;
