import * as THREE from 'three';

export interface FlapUniforms {
  uTime: { value: number };
  uFlapAmp: { value: number };
  uFlapFreq: { value: number };
}

/**
 * Injects the per-instance sinusoidal wing-flap displacement into MeshLambertMaterial.
 */
export function patchBirdMaterial(
  mat: THREE.MeshLambertMaterial,
  flapAmp: number,
  flapFreq: number,
): FlapUniforms {
  const uniforms: FlapUniforms = {
    uTime: { value: 0 },
    uFlapAmp: { value: flapAmp },
    uFlapFreq: { value: flapFreq },
  };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uFlapAmp = uniforms.uFlapAmp;
    shader.uniforms.uFlapFreq = uniforms.uFlapFreq;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      attribute float aPhase;
      uniform float uTime;
      uniform float uFlapAmp;
      uniform float uFlapFreq;`,
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float wTip = pow(clamp(abs(transformed.z) / 0.5, 0.0, 1.0), 1.5);
      float fl = sin(uTime * uFlapFreq * (0.85 + 0.3 * fract(aPhase * 0.37)) + aPhase);
      transformed.y += uFlapAmp * wTip * fl;
      transformed.z *= 1.0 - 0.08 * wTip * max(fl, 0.0);`,
    );
  };

  mat.customProgramCacheKey = () => `bird-flap-${flapAmp}-${flapFreq}`;
  return uniforms;
}

export const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const SOFT_PARTICLE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aRand;
  uniform float uTime;
  uniform float uSize;
  uniform float uPixelHeight;
  uniform float uFall;
  uniform float uWrapY;
  uniform float uMinY;
  #include <fog_pars_vertex>
  void main() {
    vec3 pos = position;
    if (uFall > 0.0) {
      float fallDist = uFall * uTime * (0.4 + 0.6 * aRand);
      pos.y = uMinY + mod(pos.y - uMinY - fallDist, uWrapY);
      pos.x += sin(uTime * 0.3 + aRand * 6.2831853) * 0.25 * uFall;
    }
    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float denom = max(-mvPosition.z, 0.15);
    gl_PointSize = clamp(uSize * aSize * (uPixelHeight * 0.5) / denom, 1.0, 160.0);
    #include <fog_vertex>
  }
`;

export const SOFT_PARTICLE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uSoft;
  #include <fog_pars_fragment>
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float alpha = (1.0 - smoothstep(1.0 - uSoft, 1.0, d)) * uOpacity;
    if (alpha <= 0.001) discard;
    gl_FragColor = vec4(uColor, alpha);
    #include <fog_fragment>
  }
`;

// Section 1: Sky disc
export const SEC1_SKY_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const SEC1_SKY_FRAG = /* glsl */ `
  uniform sampler2D uSky;
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec2 c = (vUv - 0.5) / 0.13;
    float r = length(c);
    float a = uTime * 0.01;
    mat2 rot = mat2(cos(a), -sin(a), sin(a), cos(a));
    vec2 suv = (rot * c * 0.42) + 0.5;
    vec3 sky = texture2D(uSky, suv).rgb;
    vec3 col = pow(max(sky, 0.0), vec3(1.3)) * 0.8;
    col = mix(col, vec3(0.13, 0.125, 0.135), smoothstep(0.35, 1.25, r) * 0.85);
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Shared sky dome vertex shader (tracks local direction on BackSide sphere)
export const DOME_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Section 2: Sky dome
export const SEC2_DOME_FRAG = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uBot;
  uniform vec3 uGlowCol;
  uniform vec3 uGlowDir;
  uniform float uGlowPow;
  varying vec3 vDir;
  void main() {
    vec3 dir = normalize(vDir);
    vec3 col = mix(uMid, uTop, smoothstep(0.0, 0.8, dir.y));
    col = mix(col, uBot, smoothstep(0.0, 0.6, -dir.y));
    col += uGlowCol * pow(max(dot(dir, normalize(uGlowDir)), 0.0), uGlowPow);
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Section 2: Light shafts
export const SEC2_SHAFTS_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const SEC2_SHAFTS_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv - vec2(0.5, 1.05);
    float a = atan(p.x, -p.y);
    float rays = pow(0.5 + 0.5 * sin(a * 23.0 + uTime * 0.15) * sin(a * 37.0 - uTime * 0.11 + 1.3), 3.0);
    float mask = smoothstep(1.05, 0.1, length(p)) * smoothstep(0.7, 0.0, abs(a));
    vec3 col = vec3(0.85, 0.86, 0.9) * rays * mask * 0.06;
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Section 2: Moon glow
export const MOON_GLOW_FRAG = /* glsl */ `
  varying vec2 vUv;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float g = smoothstep(1.0, 0.33, r) * 0.45 + smoothstep(0.5, 0.33, r) * 0.25;
    vec3 col = vec3(0.92, 0.93, 0.96) * g * 0.34;
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Section 3: shared domeCol function
const SEC3_DOME_FN = /* glsl */ `
  uniform sampler2D uDawn;
  uniform float uSun;

  vec3 domeCol(vec3 d, float sunK) {
    vec3 dir = normalize(d);
    float el = asin(clamp(dir.y, -1.0, 1.0));
    float az = atan(dir.x, dir.z);
    float elMin = radians(-6.0);
    float elMax = radians(28.0);
    float v = clamp((el - elMin) / (elMax - elMin), 0.0, 1.0);
    float u = 0.5 + az / 2.3;
    u = abs(fract(u * 0.5) * 2.0 - 1.0);
    u = 0.15 + u * 0.7;
    vec3 img = texture2D(uDawn, vec2(u, mix(0.6, 0.95, v))).rgb;
    img = mix(img, vec3(0.3, 0.29, 0.31), smoothstep(radians(24.0), radians(55.0), el));
    vec3 sunDir = normalize(vec3(0.0, mix(-0.02, 0.06, uSun), 1.0));
    float s = max(dot(dir, sunDir), 0.0);
    vec3 sunGlow = vec3(1.0, 0.97, 0.92) * (
      pow(s, 900.0) * 1.6 * sunK +
      pow(s, 60.0) * 0.25 +
      pow(s, 8.0) * 0.1
    ) * mix(0.55, 1.0, uSun);
    return (img + sunGlow) * mix(0.78, 1.0, uSun);
  }
`;

export const SEC3_DOME_FRAG = /* glsl */ `
  ${SEC3_DOME_FN}
  varying vec3 vDir;
  void main() {
    gl_FragColor = vec4(domeCol(vDir, 1.0), 1.0);
  }
`;

export const SEC3_ICE_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const SEC3_ICE_FRAG = /* glsl */ `
  uniform sampler2D uSkyNoise;
  ${SEC3_DOME_FN}
  varying vec3 vWorldPos;
  void main() {
    vec2 xz = vWorldPos.xz;
    float n1 = texture2D(uSkyNoise, xz * 0.004).r;
    float n2 = texture2D(uSkyNoise, xz * 0.021 + 0.3).r;
    float n3 = texture2D(uSkyNoise, xz * 0.09).r;

    vec3 base = mix(vec3(0.43, 0.43, 0.46), vec3(0.78, 0.78, 0.8), n1 * 0.6 + n2 * 0.4);
    float cracks = smoothstep(0.02, 0.0, abs(n2 - 0.52)) * 0.5 + smoothstep(0.015, 0.0, abs(n3 - 0.5)) * 0.25;
    base = mix(base, vec3(0.93, 0.94, 0.96), clamp(cracks, 0.0, 1.0));

    vec3 toFrag = vWorldPos - cameraPosition;
    float dist = length(toFrag);
    vec3 V = toFrag / max(dist, 0.0001);

    vec3 col;
    if (cameraPosition.y >= 0.0) {
      vec3 perturb = vec3((n2 - 0.5) * 0.05, 0.0, (n3 - 0.5) * 0.05);
      vec3 reflDir = normalize(reflect(V, vec3(0.0, 1.0, 0.0)) + perturb);
      reflDir.y = max(reflDir.y, 0.005);
      vec3 refl = domeCol(reflDir, 0.0);
      float fresnel = 0.25 + 0.75 * pow(1.0 - max(-V.y, 0.0), 5.0);
      col = mix(base, refl, fresnel * 0.8);
      vec3 horizonDir = normalize(vec3(V.x, min(V.y, -0.02), V.z));
      col = mix(col, domeCol(horizonDir, 0.0), smoothstep(250.0, 1400.0, dist));
    } else {
      float up = clamp(V.y, 0.0, 1.0);
      vec3 bright = vec3(0.72, 0.72, 0.75) * (0.7 + 0.5 * n2);
      col = mix(vec3(0.16, 0.155, 0.165), bright, pow(up, 1.2));
      col += vec3(0.93, 0.94, 0.96) * cracks * (0.35 + 0.65 * pow(up, 0.8));
      col = mix(col, vec3(0.12, 0.115, 0.125), smoothstep(10.0, 120.0, dist));
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const SEC3_SUN_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSun;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float a = atan(p.y, p.x);
    float rays = pow(0.5 + 0.5 * sin(a * 18.0 + uTime * 0.05) * sin(a * 29.0 - uTime * 0.04 + 2.0), 4.0);
    float g = (smoothstep(1.0, 0.0, r) * rays * 0.35 + smoothstep(0.5, 0.0, r) * 0.15) * mix(0.4, 1.0, uSun);
    vec3 col = vec3(1.0, 0.97, 0.92) * g * 0.8;
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Section 4: Cloud layer
export const SEC4_CLOUD_FRAG = /* glsl */ `
  uniform sampler2D uSky;
  uniform float uTime;
  varying vec3 vDir;
  void main() {
    vec3 dir = normalize(vDir);
    vec2 uv = dir.xz / (abs(dir.y) + 0.35) * 0.35 + 0.5 + vec2(uTime * 0.002, 0.0);
    vec3 col = texture2D(uSky, uv).rgb * 0.62;
    float alpha = smoothstep(-0.05, 0.25, dir.y) * 0.55 + smoothstep(0.05, -0.35, dir.y) * 0.25;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
  }
`;

// Transition 1 -> 2: Soft circle reveal
export const TRANS_CIRCLE_FRAG = /* glsl */ `
  uniform sampler2D uFrom;
  uniform sampler2D uTo;
  uniform float uProgress;
  uniform float uAspect;
  uniform float uRevealSmoothness;
  varying vec2 vUv;

  float mapVal(float v, float a, float b, float c, float d) {
    return c + (v - a) * (d - c) / (b - a);
  }

  void main() {
    vec4 fromCol = texture2D(uFrom, vUv);
    vec4 toCol = texture2D(uTo, vUv);
    vec2 d = vUv - vec2(0.5);
    d.x *= uAspect;
    float dist = length(d);
    float maxR = length(vec2(0.5, 0.5)) * max(uAspect, 1.0) + 0.4;
    float radius = mapVal(uProgress, 0.0, 1.0, -0.4, maxR);
    float lum = dot(fromCol.rgb, vec3(0.2126, 0.7152, 0.0722));
    float softness = max(uRevealSmoothness - (1.0 - lum) * 0.3, 0.02);
    float m = 1.0 - smoothstep(radius - softness, radius + softness, dist);
    gl_FragColor = mix(fromCol, toCol, m);
  }
`;

// Transition 2 -> 3: Tilted line wipe
export const TRANS_WIPE_FRAG = /* glsl */ `
  uniform sampler2D uFrom;
  uniform sampler2D uTo;
  uniform float uProgress;
  uniform float uAngle;
  uniform float uLineAnimationDuration;
  varying vec2 vUv;

  void main() {
    vec2 mirrorUV = vec2(-(1.0 - vUv.x), vUv.y);
    float t = clamp(uProgress, 0.0, uLineAnimationDuration) / uLineAnimationDuration;
    float angle = mix(uAngle, 0.0, t);
    float ca = cos(angle);
    float sa = sin(angle);
    mat2 rot = mat2(ca, -sa, sa, ca);
    vec2 coords = rot * mirrorUV;
    float m = 1.0 - smoothstep(-0.001, 0.001, coords.y - uProgress);
    vec4 fromCol = texture2D(uFrom, vUv);
    vec4 toCol = texture2D(uTo, vUv);
    gl_FragColor = mix(fromCol, toCol, m);
  }
`;

// Transition 3 -> 4: Magnifier zoom with pinch distortion & ripple
export const TRANS_MAG_FRAG = /* glsl */ `
  uniform sampler2D uFrom;
  uniform sampler2D uTo;
  uniform float uProgress;
  uniform float uTime;
  uniform float uAspect;
  uniform vec2 uOrigin;
  uniform float uRevealSmoothness;
  uniform float uDistortionToAmount;
  uniform float uDistortionExponent;
  uniform float uBeginUndistort;
  uniform float uNoiseScale;
  uniform float uNoiseStrength;
  uniform float uNoiseSpeed;
  uniform float uZoomMaxScale;
  uniform float uZoomMinScale;
  uniform float uZoomRadiusEndPoint;
  uniform float uRippleAmplitude;
  uniform float uRippleSpeed;
  uniform float uRippleFrequency;
  uniform float uRipplePadding;
  uniform float uRippleSmoothness;
  uniform float uStartUnripple;
  uniform float uRippleStart;
  uniform float uRippleShakeEnd;
  uniform float uRippleShakeAmount;
  varying vec2 vUv;

  float mapVal(float v, float a, float b, float c, float d) {
    return c + (v - a) * (d - c) / max(b - a, 0.00001);
  }

  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    vec2 delta = vUv - uOrigin;
    vec2 aspectDelta = vec2(delta.x * uAspect, delta.y);
    float dist = length(aspectDelta);

    // Furthest corner distance in aspect-adjusted space
    float c0 = length(vec2((0.0 - uOrigin.x) * uAspect, 0.0 - uOrigin.y));
    float c1 = length(vec2((1.0 - uOrigin.x) * uAspect, 0.0 - uOrigin.y));
    float c2 = length(vec2((0.0 - uOrigin.x) * uAspect, 1.0 - uOrigin.y));
    float c3 = length(vec2((1.0 - uOrigin.x) * uAspect, 1.0 - uOrigin.y));
    float furthest = max(max(c0, c1), max(c2, c3)) * max(uAspect, 1.0);

    float r = mapVal(p, 0.0, 1.0, 0.0, furthest + 0.08);
    float mask = smoothstep(r - uRevealSmoothness * 2.0, r - uRevealSmoothness, dist);

    // From scene zooms toward origin (1 -> 1/uZoomMaxScale)
    float fromScale = mix(1.0, 1.0 / uZoomMaxScale, p);
    vec2 fromUv = clamp(uOrigin + delta * fromScale, 0.0, 1.0);
    vec4 fromCol = texture2D(uFrom, fromUv);

    // To scene: pinch distortion + sine noise + zoom + ripple
    float undistortT = clamp((p - uBeginUndistort) / (1.0 - uBeginUndistort), 0.0, 1.0);
    float sineNoise = sin(aspectDelta.x * uNoiseScale + uTime * uNoiseSpeed) *
                      cos(aspectDelta.y * uNoiseScale - uTime * uNoiseSpeed * 0.8) *
                      uNoiseStrength * (1.0 - undistortT);
    float pinchAmt = mix(uDistortionToAmount, 0.0, undistortT) + sineNoise;

    float normR = r > 0.0001 ? clamp(dist / r, 0.0, 1.0) : 0.0;
    float pinchFactor = 1.0 - pinchAmt * pow(normR, uDistortionExponent) * (1.0 - normR * 0.35);

    float zoomEnd = max(r * uZoomRadiusEndPoint, 0.0001);
    float innerZoom = mix(uZoomMinScale, 1.0, p);
    float zoomT = clamp(dist / zoomEnd, 0.0, 1.0);
    float toZoom = mix(innerZoom, 1.0, zoomT);

    // Ripple
    float ripIn = smoothstep(0.0, uRippleStart, p);
    float ripOut = 1.0 - smoothstep(uStartUnripple, 1.0, p);
    float ripEdge = smoothstep(uRipplePadding, uRipplePadding + uRippleSmoothness, normR) *
                    (1.0 - smoothstep(1.0 - uRippleSmoothness, 1.0, normR));
    float shake = mix(uRippleShakeAmount, 0.0, clamp(p / uRippleShakeEnd, 0.0, 1.0));
    float ripWave = cos(dist * uRippleFrequency - uTime * uRippleSpeed + shake * 0.35);
    float ripAmp = uRippleAmplitude * ripIn * ripOut * (0.4 + 0.6 * ripEdge);
    vec2 dir = dist > 0.0001 ? (delta / dist) : vec2(0.0);

    vec2 toUv = uOrigin + delta * toZoom * pinchFactor + dir * ripWave * ripAmp;
    vec4 toCol = texture2D(uTo, clamp(toUv, 0.0, 1.0));

    gl_FragColor = mix(fromCol, toCol, 1.0 - mask);
  }
`;

// Stable-fluids velocity field shaders
export const FLUID_SPLAT_FRAG = /* glsl */ `
  uniform sampler2D uTarget;
  uniform vec2 uPoint;
  uniform vec2 uForce;
  uniform float uRadius;
  uniform float uAspect;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv - uPoint;
    p.x *= uAspect;
    float splat = exp(-dot(p, p) / max(uRadius * uRadius, 0.00001));
    vec2 base = texture2D(uTarget, vUv).xy;
    gl_FragColor = vec4(base + splat * uForce, 0.0, 1.0);
  }
`;

export const FLUID_DIV_FRAG = /* glsl */ `
  uniform sampler2D uVelocity;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    float L = texture2D(uVelocity, vUv - vec2(uTexel.x, 0.0)).x;
    float R = texture2D(uVelocity, vUv + vec2(uTexel.x, 0.0)).x;
    float B = texture2D(uVelocity, vUv - vec2(0.0, uTexel.y)).y;
    float T = texture2D(uVelocity, vUv + vec2(0.0, uTexel.y)).y;
    float div = 0.5 * (R - L + T - B);
    gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
  }
`;

export const FLUID_PRESSURE_FRAG = /* glsl */ `
  uniform sampler2D uPressure;
  uniform sampler2D uDivergence;
  uniform vec2 uTexel;
  uniform float uDecay;
  varying vec2 vUv;
  void main() {
    float L = texture2D(uPressure, vUv - vec2(uTexel.x, 0.0)).x;
    float R = texture2D(uPressure, vUv + vec2(uTexel.x, 0.0)).x;
    float B = texture2D(uPressure, vUv - vec2(0.0, uTexel.y)).x;
    float T = texture2D(uPressure, vUv + vec2(0.0, uTexel.y)).x;
    float div = texture2D(uDivergence, vUv).x;
    float p = (L + R + B + T - div) * 0.25 * uDecay;
    gl_FragColor = vec4(p, 0.0, 0.0, 1.0);
  }
`;

export const FLUID_GRAD_FRAG = /* glsl */ `
  uniform sampler2D uPressure;
  uniform sampler2D uVelocity;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    float L = texture2D(uPressure, vUv - vec2(uTexel.x, 0.0)).x;
    float R = texture2D(uPressure, vUv + vec2(uTexel.x, 0.0)).x;
    float B = texture2D(uPressure, vUv - vec2(0.0, uTexel.y)).x;
    float T = texture2D(uPressure, vUv + vec2(0.0, uTexel.y)).x;
    vec2 vel = texture2D(uVelocity, vUv).xy - 0.5 * vec2(R - L, T - B);
    gl_FragColor = vec4(vel, 0.0, 1.0);
  }
`;

export const FLUID_ADVECT_FRAG = /* glsl */ `
  uniform sampler2D uVelocity;
  uniform vec2 uTexel;
  uniform float uDt;
  uniform float uDissipation;
  varying vec2 vUv;
  void main() {
    vec2 coord = vUv - uDt * texture2D(uVelocity, vUv).xy * uTexel * 60.0;
    vec2 vel = texture2D(uVelocity, clamp(coord, 0.0, 1.0)).xy * uDissipation;
    gl_FragColor = vec4(vel, 0.0, 1.0);
  }
`;

// Final pass: fluid UV distortion + highlight, 5-tap CA, gamma 1/2.2, vignette, soft-light grain
export const FINAL_PASS_FRAG = /* glsl */ `
  uniform sampler2D uScene;
  uniform sampler2D uVelocity;
  uniform float uVignette;
  uniform float uTime;
  varying vec2 vUv;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec3 softLight(vec3 base, vec3 blend) {
    return mix(
      2.0 * base * blend + base * base * (1.0 - 2.0 * blend),
      sqrt(max(base, 0.0)) * (2.0 * blend - 1.0) + 2.0 * base * (1.0 - blend),
      step(0.5, blend)
    );
  }

  void main() {
    vec2 vel = texture2D(uVelocity, vUv).xy;
    float vLen = length(vel);
    vec2 vDir = vLen > 0.0001 ? (vel / vLen) : vec2(0.0);
    float vClamped = min(vLen, 1.0);

    vec2 uv = vUv - vDir * vClamped * 0.02;

    // 5-tap chromatic aberration
    vec2 d = uv - 0.5;
    float d2 = dot(d, d);
    float caCoeff = -0.032 * 1.46;
    vec3 acc = vec3(0.0);
    vec3 wSum = vec3(0.0);
    for (int k = 0; k < 5; k++) {
      float t = float(k) / 4.0;
      vec2 sampleUv = clamp(0.5 + d * (1.0 + caCoeff * d2 * t), 0.0, 1.0);
      vec3 w = vec3(1.0 - t, 1.0 - abs(t - 0.5) * 2.0, t);
      acc += texture2D(uScene, sampleUv).rgb * w;
      wSum += w;
    }
    vec3 col = acc / wSum;

    // Velocity highlight
    col += vec3(vClamped * 0.035);

    // Gamma 1 / 2.2
    col = pow(max(col, 0.0), vec3(1.0 / 2.2));

    // Vignette (#0e0d0f)
    vec3 vigCol = vec3(0.0549, 0.0510, 0.0588);
    float vigMask = smoothstep(0.85, 0.2, length(vUv - 0.5) * 1.15);
    col = mix(vigCol, col, mix(1.0, vigMask, uVignette));

    // Soft-light film grain at strength 0.152
    float n = hash12(gl_FragCoord.xy + fract(uTime * 17.31) * 1000.0);
    vec3 grained = softLight(clamp(col, 0.0, 1.0), vec3(n));
    col = mix(col, grained, 0.152);

    gl_FragColor = vec4(col, 1.0);
  }
`;
