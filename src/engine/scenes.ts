import * as THREE from 'three';
import gsap from 'gsap';
import {
  InstanceEntry,
  SEC1_CAMERA,
  SEC1_VORTEX_CENTER,
  SEC2_CAMERA,
  SEC2_SHOAL_PATHS,
  SEC3_CAMERA,
  SEC3_FLOCK_PATHS,
  SEC4_BUNTINGS,
  SEC4_CAMERA,
  SEC4_GEESE,
  SEC4_OWLS,
  SectionCameraData,
} from '../data/migrationData';
import { LoadedAssets, PreparedModel } from './assets';
import {
  DOME_VERT,
  FlapUniforms,
  MOON_GLOW_FRAG,
  patchBirdMaterial,
  SEC1_SKY_FRAG,
  SEC1_SKY_VERT,
  SEC2_DOME_FRAG,
  SEC2_SHAFTS_FRAG,
  SEC2_SHAFTS_VERT,
  SEC3_DOME_FRAG,
  SEC3_ICE_FRAG,
  SEC3_ICE_VERT,
  SEC3_SUN_FRAG,
  SEC4_CLOUD_FRAG,
  SOFT_PARTICLE_FRAG,
  SOFT_PARTICLE_VERT,
} from './shaders';

// Reusable scratch objects (zero per-frame allocations)
const _worldUp = new THREE.Vector3(0, 1, 0);
const _pos = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _norm = new THREE.Vector3();
const _binorm = new THREE.Vector3();
const _zAxis = new THREE.Vector3();
const _yAxis = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _rotMat = new THREE.Matrix4();
const _scaleVec = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _eulerA = new THREE.Euler(0, 0, 0, 'YXZ');
const _eulerB = new THREE.Euler(0, 0, 0, 'YXZ');
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _qFlipY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const _brownPos = new THREE.Vector3();
const _brownEuler = new THREE.Euler();
const _brownQuat = new THREE.Quaternion();
const _brownScale = new THREE.Vector3(1, 1, 1);
const _brownMat = new THREE.Matrix4();
const _camPos = new THREE.Vector3();
const _tgtPos = new THREE.Vector3();
const _heading = new THREE.Vector3();
const _sunDir = new THREE.Vector3();

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function sineInOut(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return -(Math.cos(Math.PI * c) - 1) * 0.5;
}

function setBirdBasisMatrix(
  out: THREE.Matrix4,
  pos: THREE.Vector3,
  dir: THREE.Vector3,
  scale: number,
): void {
  const x = dir;
  _zAxis.crossVectors(x, _worldUp);
  if (_zAxis.lengthSq() < 1e-6) {
    _zAxis.set(0, 0, 1);
  } else {
    _zAxis.normalize();
  }
  _yAxis.crossVectors(_zAxis, x).normalize();

  out.makeBasis(x, _yAxis, _zAxis);
  _scaleVec.set(scale, scale, scale);
  out.scale(_scaleVec);
  out.setPosition(pos);
}

interface SoftParticleOptions {
  count: number;
  xRange: [number, number];
  yRange: [number, number];
  zRange: [number, number];
  sizeRange: [number, number];
  color?: number;
  opacity: number;
  soft: number;
  fall?: number;
  wrapY?: number;
  fog?: boolean;
}

interface SoftParticleSystem {
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  baseOpacity: number;
}

function createSoftParticles(opts: SoftParticleOptions): SoftParticleSystem {
  const {
    count,
    xRange,
    yRange,
    zRange,
    sizeRange,
    color = 0xeeeff2,
    opacity,
    soft,
    fall = 0,
    wrapY = yRange[1] - yRange[0],
    fog = true,
  } = opts;

  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const rands = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = THREE.MathUtils.lerp(xRange[0], xRange[1], Math.random());
    positions[i * 3 + 1] = THREE.MathUtils.lerp(yRange[0], yRange[1], Math.random());
    positions[i * 3 + 2] = THREE.MathUtils.lerp(zRange[0], zRange[1], Math.random());
    sizes[i] = THREE.MathUtils.lerp(sizeRange[0], sizeRange[1], Math.random());
    rands[i] = Math.random();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aRand', new THREE.BufferAttribute(rands, 1));

  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uSize: { value: 1 },
      uPixelHeight: { value: 900 },
      uFall: { value: fall },
      uWrapY: { value: wrapY },
      uMinY: { value: yRange[0] },
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
      uSoft: { value: soft },
    },
  ]);

  const material = new THREE.ShaderMaterial({
    vertexShader: SOFT_PARTICLE_VERT,
    fragmentShader: SOFT_PARTICLE_FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog,
  });

  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  return { points, material, baseOpacity: opacity };
}

function cloneBirdGeometryWithPhase(model: PreparedModel, count: number): THREE.BufferGeometry {
  const geo = model.geometry.clone();
  const phases = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    phases[i] = Math.random() * 100;
  }
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  return geo;
}

export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly data: SectionCameraData;
  public cameraPathProgress = 0;
  public cameraTargetPathProgress = 0;
  public cameraFocalLength: number;
  public cameraXTranslate = 0;
  public cameraYTranslate = 0;
  public cameraZTranslate = 0;

  private camCurve: THREE.CatmullRomCurve3;
  private tgtCurve: THREE.CatmullRomCurve3;
  private camTl: gsap.core.Timeline;
  private tgtTl: gsap.core.Timeline;

  constructor(data: SectionCameraData, near = 0.1, far = 2500, customUp?: THREE.Vector3) {
    this.data = data;
    this.camera = new THREE.PerspectiveCamera(40, 1, near, far);
    this.camera.filmGauge = 100;
    if (customUp) {
      this.camera.up.copy(customUp);
    }

    this.cameraFocalLength = data.focalLength[0][0];
    this.camCurve = new THREE.CatmullRomCurve3(
      data.camPath.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
      false,
      'centripetal',
    );
    this.tgtCurve = new THREE.CatmullRomCurve3(
      data.tgtPath.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
      false,
      'centripetal',
    );

    const camEase = data.camMarker.length > 2 ? 'camInOut' : 'none';
    this.camTl = gsap.timeline({ paused: true });
    for (let i = 0; i < data.camMarker.length - 1; i++) {
      const [, t0] = data.camMarker[i];
      const [p1, t1] = data.camMarker[i + 1];
      const nextFocal = data.focalLength[i + 1]?.[0] ?? data.focalLength[0][0];
      const dur = Math.max(t1 - t0, 0.0001);
      this.camTl.to(
        this,
        {
          cameraPathProgress: p1,
          cameraFocalLength: nextFocal,
          duration: dur,
          ease: camEase,
        },
        t0,
      );
    }

    const tgtEase = data.tgtMarker.length > 2 ? 'camInOut' : 'none';
    this.tgtTl = gsap.timeline({ paused: true });
    for (let i = 0; i < data.tgtMarker.length - 1; i++) {
      const [, t0] = data.tgtMarker[i];
      const [p1, t1] = data.tgtMarker[i + 1];
      const dur = Math.max(t1 - t0, 0.0001);
      this.tgtTl.to(
        this,
        {
          cameraTargetPathProgress: p1,
          duration: dur,
          ease: tgtEase,
        },
        Math.max(t0, 0),
      );
    }
  }

  public update(
    camPath: number,
    aspect: number,
    time: number,
    isTouch: boolean,
    smooth0: THREE.Vector2,
    smooth1: THREE.Vector2,
  ): void {
    const p = THREE.MathUtils.clamp(camPath, 0, 1);
    this.camTl.progress(p);
    this.tgtTl.progress(p);

    const f = Math.max(this.cameraFocalLength, 10);
    const vFovRad = 2 * Math.atan(50 / Math.max(aspect, 1) / f);
    this.camera.fov = THREE.MathUtils.radToDeg(vFovRad);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    this.camCurve.getPointAt(THREE.MathUtils.clamp(this.cameraPathProgress, 0, 1), _camPos);
    this.tgtCurve.getPointAt(THREE.MathUtils.clamp(this.cameraTargetPathProgress, 0, 1), _tgtPos);

    this.camera.position.copy(_camPos);
    this.camera.lookAt(_tgtPos);

    if (this.cameraXTranslate !== 0) this.camera.translateX(this.cameraXTranslate);
    if (this.cameraYTranslate !== 0) this.camera.translateY(this.cameraYTranslate);
    if (this.cameraZTranslate !== 0) this.camera.translateZ(this.cameraZTranslate);

    if (!isTouch) {
      if (this.data.brownian) {
        const t = time * 0.8;
        const f1 = 0.29;
        const f2 = 0.1;
        const pAmp = 0.082;
        const rAmp = 0.046;
        _brownPos.set(
          (Math.sin(t * f1 * 6.283 + 0.4) * 0.6 + Math.sin(t * f2 * 6.283 + 2.1) * 0.4) * pAmp,
          (Math.sin(t * f1 * 5.71 + 1.9) * 0.6 + Math.sin(t * f2 * 6.91 + 4.3) * 0.4) * pAmp,
          (Math.sin(t * f1 * 4.83 + 3.1) * 0.5 + Math.sin(t * f2 * 5.33 + 0.8) * 0.5) * pAmp,
        );
        _brownEuler.set(
          (Math.sin(t * f1 * 5.1 + 1.2) * 0.6 + Math.sin(t * f2 * 6.4 + 3.5) * 0.4) * rAmp,
          (Math.sin(t * f1 * 4.7 + 2.8) * 0.6 + Math.sin(t * f2 * 5.9 + 0.6) * 0.4) * rAmp,
          (Math.sin(t * f1 * 3.9 + 4.4) * 0.5 + Math.sin(t * f2 * 4.8 + 1.7) * 0.5) * rAmp * 0.6,
        );
        _brownQuat.setFromEuler(_brownEuler);
        _brownMat.compose(_brownPos, _brownQuat, _brownScale);
        this.camera.updateMatrix();
        this.camera.matrix.multiply(_brownMat);
        this.camera.matrix.decompose(
          this.camera.position,
          this.camera.quaternion,
          this.camera.scale,
        );
      }

      const zOff = this.data.cameraZOffset;
      this.camera.translateZ(-zOff);
      _eulerA.set(smooth0.y * 0.024, -smooth0.x * 0.024, 0, 'YXZ');
      _eulerB.set(0, 0, (smooth0.x - smooth1.x) * -0.05, 'XYZ');
      _qA.setFromEuler(_eulerA);
      _qB.setFromEuler(_eulerB);
      this.camera.quaternion.multiply(_qA).multiply(_qB);
      this.camera.translateZ(zOff);
    }

    this.camera.updateMatrixWorld();
  }

  public dispose(): void {
    this.camTl.kill();
    this.tgtTl.kill();
  }
}

export interface ManagedScene {
  scene: THREE.Scene;
  rig: CameraRig;
  vignette: number;
  scrollPosition: number;
  camPath: number;
  update: (
    time: number,
    dtMs: number,
    aspect: number,
    pixelHeight: number,
    isTouch: boolean,
    smooth0: THREE.Vector2,
    smooth1: THREE.Vector2,
  ) => void;
  dispose: () => void;
}

function disposeSceneResources(scene: THREE.Scene): void {
  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material.dispose();
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Section 1 — The Vortex (300vh)
// ---------------------------------------------------------------------------
export function createSection1(assets: LoadedAssets, isPhone: boolean): ManagedScene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1d1b1d');
  scene.fog = new THREE.Fog('#55525a', 12, 42);

  // Camera looks straight up along +Y, so set up vector along -Z to avoid gimbal lock
  const rig = new CameraRig(SEC1_CAMERA, 0.1, 200, new THREE.Vector3(0, 0, -1));
  rig.cameraZTranslate = 3; // Animated to 0 in playIntro

  scene.add(new THREE.HemisphereLight('#f4f4f8', '#c9c8cf', 2.4));
  const dirLight = new THREE.DirectionalLight('#ffffff', 1.4);
  dirLight.position.set(0.3, 1, 0.2);
  scene.add(dirLight);

  // Sky disc (90 x 90 at y = 0 facing down)
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SEC1_SKY_VERT,
    fragmentShader: SEC1_SKY_FRAG,
    uniforms: {
      uSky: { value: assets.sky },
      uTime: { value: 0 },
    },
    fog: false,
    depthWrite: false,
  });
  const skyDisc = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), skyMat);
  skyDisc.rotation.x = Math.PI / 2;
  skyDisc.position.y = 0;
  skyDisc.renderOrder = -10;
  scene.add(skyDisc);

  // Vortex loop: 8 points on horizontal circle radius 4.5 centered on exported empty
  const [cx, cy, cz] = SEC1_VORTEX_CENTER;
  const loopPts: THREE.Vector3[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    loopPts.push(new THREE.Vector3(cx + Math.cos(a) * 4.5, cy, cz + Math.sin(a) * 4.5));
  }
  const loopCurve = new THREE.CatmullRomCurve3(loopPts, true, 'catmullrom', 0.85);
  const SAMPLES = 512;
  const samplePos = new Float32Array(SAMPLES * 3);
  const sampleTan = new Float32Array(SAMPLES * 3);
  for (let i = 0; i < SAMPLES; i++) {
    const u = i / SAMPLES;
    loopCurve.getPointAt(u, _pos);
    loopCurve.getTangentAt(u, _tan).normalize();
    samplePos[i * 3] = _pos.x;
    samplePos[i * 3 + 1] = _pos.y;
    samplePos[i * 3 + 2] = _pos.z;
    sampleTan[i * 3] = _tan.x;
    sampleTan[i * 3 + 1] = _tan.y;
    sampleTan[i * 3 + 2] = _tan.z;
  }

  const gooseCount = isPhone ? 1000 : 2000;
  const gooseGeo = cloneBirdGeometryWithPhase(assets.gooseVortex, gooseCount);
  const gooseMat = new THREE.MeshLambertMaterial({
    map: assets.gooseVortex.map ?? undefined,
    color: assets.gooseVortex.map ? 0xffffff : 0xdadce2,
    emissive: new THREE.Color('#2a2a2e'),
    side: THREE.DoubleSide,
    fog: true,
  });
  const flapU = patchBirdMaterial(gooseMat, 0.16, 13);

  const geeseMesh = new THREE.InstancedMesh(gooseGeo, gooseMat, gooseCount);
  geeseMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  geeseMesh.frustumCulled = false;
  scene.add(geeseMesh);

  const startU = new Float32Array(gooseCount);
  const speeds = new Float32Array(gooseCount);
  const offN = new Float32Array(gooseCount);
  const offY = new Float32Array(gooseCount);
  const offT = new Float32Array(gooseCount);
  const scales = new Float32Array(gooseCount);

  for (let i = 0; i < gooseCount; i++) {
    startU[i] = Math.random();
    speeds[i] = THREE.MathUtils.clamp(Math.random(), 0.5, 1.0);
    offN[i] = (Math.random() * 2 - 1) * 1.0;
    offY[i] = (Math.random() * 2 - 1) * 3.0;
    offT[i] = (Math.random() * 2 - 1) * 1.0;
    scales[i] = THREE.MathUtils.lerp(0.3, 1.0, Math.random()) * 0.78;
  }

  // Snow particles
  const snow = createSoftParticles({
    count: isPhone ? 1500 : 3000,
    xRange: [-10, 10],
    yRange: [-16, 0],
    zRange: [-10, 10],
    sizeRange: [0.022, 0.066],
    opacity: 0.352,
    soft: 0.6,
    fog: true,
  });
  scene.add(snow.points);

  const state: ManagedScene = {
    scene,
    rig,
    vignette: SEC1_CAMERA.vignette,
    scrollPosition: 0,
    camPath: 0,
    update(time, _dtMs, aspect, pixelHeight, isTouch, smooth0, smooth1) {
      state.camPath = state.scrollPosition * SEC1_CAMERA.pathRangeEnd;
      rig.update(state.camPath, aspect, time, isTouch, smooth0, smooth1);

      skyMat.uniforms.uTime.value = time;
      flapU.uTime.value = time;
      snow.material.uniforms.uTime.value = time;
      snow.material.uniforms.uPixelHeight.value = pixelHeight;

      for (let i = 0; i < gooseCount; i++) {
        const u = (startU[i] + time * 0.1 * speeds[i]) % 1;
        const fIdx = u * SAMPLES;
        const i0 = Math.floor(fIdx) % SAMPLES;
        const i1 = (i0 + 1) % SAMPLES;
        const frac = fIdx - Math.floor(fIdx);

        const p0 = i0 * 3;
        const p1 = i1 * 3;
        _pos.set(
          samplePos[p0] + (samplePos[p1] - samplePos[p0]) * frac,
          samplePos[p0 + 1] + (samplePos[p1 + 1] - samplePos[p0 + 1]) * frac,
          samplePos[p0 + 2] + (samplePos[p1 + 2] - samplePos[p0 + 2]) * frac,
        );
        _tan
          .set(
            sampleTan[p0] + (sampleTan[p1] - sampleTan[p0]) * frac,
            sampleTan[p0 + 1] + (sampleTan[p1 + 1] - sampleTan[p0 + 1]) * frac,
            sampleTan[p0 + 2] + (sampleTan[p1 + 2] - sampleTan[p0 + 2]) * frac,
          )
          .normalize();

        // Loop horizontal normal
        _norm.set(-_tan.z, 0, _tan.x).normalize();
        _pos.addScaledVector(_norm, offN[i]);
        _pos.y += offY[i];
        _pos.addScaledVector(_tan, offT[i]);

        setBirdBasisMatrix(_mat4, _pos, _tan, scales[i]);
        geeseMesh.setMatrixAt(i, _mat4);
      }
      geeseMesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      rig.dispose();
      disposeSceneResources(scene);
    },
  };

  return state;
}

// ---------------------------------------------------------------------------
// Section 2 — The Moon (700vh)
// ---------------------------------------------------------------------------
export interface Section2Scene extends ManagedScene {
  addMoonDrag: (dx: number) => void;
}

export function createSection2(assets: LoadedAssets): Section2Scene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1f1d20');
  scene.fog = new THREE.FogExp2('#1f1d20', 0.022);

  const rig = new CameraRig(SEC2_CAMERA, 0.1, 1800);

  // Sky dome (radius 900, follows camera)
  const domeMat = new THREE.ShaderMaterial({
    vertexShader: DOME_VERT,
    fragmentShader: SEC2_DOME_FRAG,
    uniforms: {
      uTop: { value: new THREE.Color('#3a373d') },
      uMid: { value: new THREE.Color('#201e22') },
      uBot: { value: new THREE.Color('#0f0e10') },
      uGlowCol: { value: new THREE.Color('#1c1b1f') },
      uGlowDir: { value: new THREE.Vector3(0, 0.55, 1) },
      uGlowPow: { value: 3.0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 24), domeMat);
  dome.renderOrder = -20;
  scene.add(dome);

  scene.add(new THREE.AmbientLight('#ffffff', 0.25));
  const keyLight = new THREE.DirectionalLight('#ffffff', 2.6);
  keyLight.position.set(-2, 3, -6);
  scene.add(keyLight);

  // Light shafts
  const shaftsMat = new THREE.ShaderMaterial({
    vertexShader: SEC2_SHAFTS_VERT,
    fragmentShader: SEC2_SHAFTS_FRAG,
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const shafts = new THREE.Mesh(new THREE.PlaneGeometry(70, 50), shaftsMat);
  shafts.position.set(0, 4, 4);
  scene.add(shafts);

  // The Moon
  const moonGroup = new THREE.Group();
  moonGroup.position.set(0, -4.7923, -17.8219);
  moonGroup.quaternion.set(-0.159, 0, 0, 0.9873);
  moonGroup.scale.setScalar(2.834);
  scene.add(moonGroup);

  const moonMat = new THREE.MeshStandardMaterial({
    map: assets.moon,
    roughness: 1,
    metalness: 0,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: assets.moon,
    emissiveIntensity: 0.38,
  });
  const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(0.355, 96, 64), moonMat);
  moonGroup.add(moonMesh);

  // Camera-facing additive moon glow
  const glowMat = new THREE.ShaderMaterial({
    vertexShader: SEC2_SHAFTS_VERT,
    fragmentShader: MOON_GLOW_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const glowSize = 2.3 * 2.834;
  const glowPlane = new THREE.Mesh(new THREE.PlaneGeometry(glowSize, glowSize), glowMat);
  glowPlane.position.copy(moonGroup.position);
  scene.add(glowPlane);

  // Snowflake bokeh & dust
  const bokeh = createSoftParticles({
    count: 100,
    xRange: [-7, 7],
    yRange: [-11, 1],
    zRange: [-26, -12],
    sizeRange: [0.2, 0.6],
    opacity: 0.42,
    soft: 0.85,
    fall: 0.35,
    wrapY: 7,
    fog: true,
  });
  scene.add(bokeh.points);

  const dust = createSoftParticles({
    count: 1200,
    xRange: [-10, 10],
    yRange: [-12, 3],
    zRange: [-30, -8],
    sizeRange: [0.015, 0.04],
    opacity: 0.35,
    soft: 0.5,
    fall: 0.5,
    fog: true,
  });
  scene.add(dust.points);

  // Three goose shoals of 50
  interface ShoalData {
    curve: THREE.CatmullRomCurve3;
    duration: number;
    phaseOffset: number;
    mesh: THREE.InstancedMesh;
    flapU: FlapUniforms;
    offN: Float32Array;
    offB: Float32Array;
    offT: Float32Array;
    jitter: Float32Array;
    scales: Float32Array;
  }

  const shoals: ShoalData[] = SEC2_SHOAL_PATHS.map((pts, idx) => {
    const count = 50;
    const curve = new THREE.CatmullRomCurve3(
      pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
      false,
      'centripetal',
    );
    const geo = cloneBirdGeometryWithPhase(assets.gooseLow, count);
    const mat = new THREE.MeshLambertMaterial({
      map: assets.gooseLow.map ?? undefined,
      color: assets.gooseLow.map ? 0xffffff : 0xdadce2,
      side: THREE.DoubleSide,
      fog: true,
    });
    const flapU = patchBirdMaterial(mat, 0.14, 11);
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    scene.add(mesh);

    const offN = new Float32Array(count);
    const offB = new Float32Array(count);
    const offT = new Float32Array(count);
    const jitter = new Float32Array(count);
    const scales = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      offN[i] = (Math.random() * 2 - 1) * 0.5;
      offB[i] = (Math.random() * 2 - 1) * 0.35;
      offT[i] = (Math.random() * 2 - 1) * 0.6;
      jitter[i] = (Math.random() * 2 - 1) * 0.06;
      scales[i] = THREE.MathUtils.lerp(0.22, 0.34, Math.random());
    }

    return {
      curve,
      duration: THREE.MathUtils.lerp(16, 22, Math.random()),
      phaseOffset: idx * 0.33,
      mesh,
      flapU,
      offN,
      offB,
      offT,
      jitter,
      scales,
    };
  });

  let spin = 0;
  let dragVelocity = 0;
  let prevCamPath = 0;

  const state: Section2Scene = {
    scene,
    rig,
    vignette: SEC2_CAMERA.vignette,
    scrollPosition: 0,
    camPath: 0,
    addMoonDrag(dx: number) {
      dragVelocity += dx * 0.0004;
    },
    update(time, dtMs, aspect, pixelHeight, isTouch, smooth0, smooth1) {
      state.camPath = state.scrollPosition * SEC2_CAMERA.pathRangeEnd;
      const deltaCamPath = state.camPath - prevCamPath;
      prevCamPath = state.camPath;

      // Dolly in over first 30% of section
      rig.cameraZTranslate = 2.5 * (1 - THREE.MathUtils.clamp(state.scrollPosition / 0.3, 0, 1));
      rig.update(state.camPath, aspect, time, isTouch, smooth0, smooth1);

      dome.position.copy(rig.camera.position);
      shaftsMat.uniforms.uTime.value = time;

      // Moon spin + horizontal drag velocity
      const dtFactor = dtMs / 16;
      spin +=
        1e-4 * Math.PI * 2 * Math.min(1 + Math.abs(deltaCamPath) * 3000, 13.043) * dtFactor +
        dragVelocity;
      dragVelocity *= Math.pow(0.92, dtFactor);
      moonMesh.rotation.y = spin;

      glowPlane.quaternion.copy(rig.camera.quaternion);

      bokeh.material.uniforms.uTime.value = time;
      bokeh.material.uniforms.uPixelHeight.value = pixelHeight;
      dust.material.uniforms.uTime.value = time;
      dust.material.uniforms.uPixelHeight.value = pixelHeight;

      for (let s = 0; s < shoals.length; s++) {
        const sh = shoals[s];
        sh.flapU.uTime.value = time;
        const baseP = (time / sh.duration + sh.phaseOffset) % 1;
        for (let i = 0; i < 50; i++) {
          const rawP = baseP + sh.jitter[i];
          const p = ((rawP % 1) + 1) % 1;
          const endFade = Math.min(smoothstep(0, 0.08, p), smoothstep(1, 0.92, p));
          sh.curve.getPointAt(p, _pos);
          sh.curve.getTangentAt(p, _tan).normalize();

          _norm.crossVectors(_tan, _worldUp);
          if (_norm.lengthSq() < 1e-5) _norm.set(1, 0, 0);
          else _norm.normalize();
          _binorm.crossVectors(_norm, _tan).normalize();

          _pos.addScaledVector(_norm, sh.offN[i]);
          _pos.addScaledVector(_binorm, sh.offB[i]);
          _pos.addScaledVector(_tan, sh.offT[i]);

          setBirdBasisMatrix(_mat4, _pos, _tan, sh.scales[i] * endFade);
          sh.mesh.setMatrixAt(i, _mat4);
        }
        sh.mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      rig.dispose();
      disposeSceneResources(scene);
    },
  };

  return state;
}

// ---------------------------------------------------------------------------
// Section 3 — Frozen Dawn (600vh)
// ---------------------------------------------------------------------------
export function createSection3(assets: LoadedAssets, isPhone: boolean): ManagedScene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#27262a');

  const rig = new CameraRig(SEC3_CAMERA, 0.1, 3200);

  // Sky dome (radius 1500, follows camera)
  const domeMat = new THREE.ShaderMaterial({
    vertexShader: DOME_VERT,
    fragmentShader: SEC3_DOME_FRAG,
    uniforms: {
      uDawn: { value: assets.dawn },
      uSun: { value: 0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 40, 28), domeMat);
  dome.renderOrder = -20;
  scene.add(dome);

  // Under-ice dark volume box (600 x 300 x 600 at y = -150.5)
  const underBoxMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#121113'),
    side: THREE.BackSide,
    fog: false,
  });
  const underBox = new THREE.Mesh(new THREE.BoxGeometry(600, 300, 600), underBoxMat);
  underBox.position.set(0, -150.5, 0);
  scene.add(underBox);

  // Frozen lake plane (4000 x 4000 at y = 0)
  const iceMat = new THREE.ShaderMaterial({
    vertexShader: SEC3_ICE_VERT,
    fragmentShader: SEC3_ICE_FRAG,
    uniforms: {
      uDawn: { value: assets.dawn },
      uSkyNoise: { value: assets.sky },
      uSun: { value: 0 },
    },
    side: THREE.DoubleSide,
    fog: false,
  });
  const icePlane = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000, 1, 1), iceMat);
  icePlane.rotation.x = -Math.PI / 2;
  icePlane.position.y = 0;
  scene.add(icePlane);

  scene.add(new THREE.HemisphereLight('#f2efe9', '#6a6770', 2.2));
  const sunLight = new THREE.DirectionalLight('#fff5e6', 1.5);
  sunLight.position.set(0, 0.4, 1);
  scene.add(sunLight);

  // Particles under the ice
  const underCrystals = createSoftParticles({
    count: isPhone ? 2500 : 5000,
    xRange: [-40, 40],
    yRange: [-30, -0.5],
    zRange: [-40, 60],
    sizeRange: [0.02, 0.07],
    opacity: 0.5,
    soft: 0.65,
    fog: false,
  });
  scene.add(underCrystals.points);

  // Falling snow above the ice
  const fallingSnow = createSoftParticles({
    count: isPhone ? 1250 : 2500,
    xRange: [-60, 60],
    yRange: [-2, 70],
    zRange: [-40, 80],
    sizeRange: [0.05, 0.14],
    opacity: 0.45,
    soft: 0.7,
    fall: 1.2,
    wrapY: 40,
    fog: false,
  });
  scene.add(fallingSnow.points);

  // Two geese flocks in V formation (11 birds each, scale 1.55)
  interface VFlock {
    curve: THREE.CatmullRomCurve3;
    lapTime: number;
    startOffset: number;
    mesh: THREE.InstancedMesh;
    flapU: FlapUniforms;
  }

  const flockConfigs = [
    { pts: SEC3_FLOCK_PATHS.seagul1, lapTime: 58, startOffset: 0.0 },
    { pts: SEC3_FLOCK_PATHS.seagul2, lapTime: 67, startOffset: 0.5 },
  ];

  const vFlocks: VFlock[] = flockConfigs.map((cfg) => {
    const count = 11;
    const curve = new THREE.CatmullRomCurve3(
      cfg.pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
      true,
      'centripetal',
    );
    const geo = cloneBirdGeometryWithPhase(assets.gooseLow, count);
    const mat = new THREE.MeshLambertMaterial({
      map: assets.gooseLow.map ?? undefined,
      color: assets.gooseLow.map ? 0xffffff : 0xe4e5ea,
      side: THREE.DoubleSide,
      fog: false,
    });
    const flapU = patchBirdMaterial(mat, 0.14, 10);
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return {
      curve,
      lapTime: cfg.lapTime,
      startOffset: cfg.startOffset,
      mesh,
      flapU,
    };
  });

  // Sun billboard (430 wide, 1400 units along sun direction)
  const sunMat = new THREE.ShaderMaterial({
    vertexShader: SEC2_SHAFTS_VERT,
    fragmentShader: SEC3_SUN_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uSun: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const sunBillboard = new THREE.Mesh(new THREE.PlaneGeometry(430, 430), sunMat);
  scene.add(sunBillboard);

  const state: ManagedScene = {
    scene,
    rig,
    vignette: SEC3_CAMERA.vignette,
    scrollPosition: 0,
    camPath: 0,
    update(time, _dtMs, aspect, pixelHeight, isTouch, smooth0, smooth1) {
      state.camPath = state.scrollPosition * SEC3_CAMERA.pathRangeEnd;
      rig.update(state.camPath, aspect, time, isTouch, smooth0, smooth1);

      const uSun = smoothstep(0, 0.7, state.camPath);
      domeMat.uniforms.uSun.value = uSun;
      iceMat.uniforms.uSun.value = uSun;
      sunMat.uniforms.uSun.value = uSun;
      sunMat.uniforms.uTime.value = time;

      dome.position.copy(rig.camera.position);

      const aboveIce = rig.camera.position.y >= 0;
      sunBillboard.visible = aboveIce;
      if (aboveIce) {
        _sunDir.set(0, THREE.MathUtils.lerp(-0.02, 0.06, uSun), 1).normalize();
        sunBillboard.position
          .copy(rig.camera.position)
          .addScaledVector(_sunDir, 1400);
        sunBillboard.quaternion.copy(rig.camera.quaternion);
      }

      fallingSnow.points.visible = rig.camera.position.y >= -2;
      fallingSnow.material.uniforms.uTime.value = time;
      fallingSnow.material.uniforms.uPixelHeight.value = pixelHeight;
      underCrystals.material.uniforms.uTime.value = time;
      underCrystals.material.uniforms.uPixelHeight.value = pixelHeight;

      for (let f = 0; f < vFlocks.length; f++) {
        const fl = vFlocks[f];
        fl.flapU.uTime.value = time;
        const u = (time / fl.lapTime + fl.startOffset) % 1;
        fl.curve.getPointAt(u, _camPos);
        fl.curve.getTangentAt(u, _tan).normalize();
        _norm.crossVectors(_tan, _worldUp).normalize();

        for (let i = 0; i < 11; i++) {
          const rank = Math.ceil(i / 2);
          const side = i === 0 ? 0 : i % 2 === 1 ? 1 : -1;
          _pos
            .copy(_camPos)
            .addScaledVector(_tan, -rank * 1.5)
            .addScaledVector(_norm, side * rank * 1.6);
          setBirdBasisMatrix(_mat4, _pos, _tan, 1.55);
          fl.mesh.setMatrixAt(i, _mat4);
        }
        fl.mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      rig.dispose();
      disposeSceneResources(scene);
    },
  };

  return state;
}

// ---------------------------------------------------------------------------
// Section 4 — The Creature Pass (1000vh)
// ---------------------------------------------------------------------------
export interface Section4Scene extends ManagedScene {
  updateLensCrystal: (ox: number, oy: number, aspect: number) => void;
}

interface StaticBirdGroup {
  mesh: THREE.InstancedMesh;
  material: THREE.MeshLambertMaterial;
  flapU: FlapUniforms;
  revealStart: number;
  glide: number;
  basePos: Float32Array;
  baseQuat: Float32Array;
  baseScale: Float32Array;
  phases: Float32Array;
  count: number;
}

function buildStaticBirdGroup(
  scene: THREE.Scene,
  model: PreparedModel,
  entries: InstanceEntry[],
  scaleMul: number,
  flapAmp: number,
  flapFreq: number,
  glide: number,
  revealStart: number,
  extraFlipY: boolean,
): StaticBirdGroup {
  const count = entries.length;
  const geo = cloneBirdGeometryWithPhase(model, count);
  const material = new THREE.MeshLambertMaterial({
    map: model.map ?? undefined,
    color: model.map ? 0xffffff : 0xe4e5ea,
    side: THREE.DoubleSide,
    fog: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const flapU = patchBirdMaterial(material, flapAmp, flapFreq);
  const mesh = new THREE.InstancedMesh(geo, material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const basePos = new Float32Array(count * 3);
  const baseQuat = new Float32Array(count * 4);
  const baseScale = new Float32Array(count);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const [x, y, z, qx, qy, qz, qw, s] = entries[i];
    basePos[i * 3] = x;
    basePos[i * 3 + 1] = y;
    basePos[i * 3 + 2] = z;
    _quat.set(qx, qy, qz, qw).normalize();
    if (extraFlipY) {
      _quat.multiply(_qFlipY);
    }
    baseQuat[i * 4] = _quat.x;
    baseQuat[i * 4 + 1] = _quat.y;
    baseQuat[i * 4 + 2] = _quat.z;
    baseQuat[i * 4 + 3] = _quat.w;
    baseScale[i] = s * scaleMul;
    phases[i] = Math.random() * Math.PI * 2;
  }

  return {
    mesh,
    material,
    flapU,
    revealStart,
    glide,
    basePos,
    baseQuat,
    baseScale,
    phases,
    count,
  };
}

export function createSection4(assets: LoadedAssets): Section4Scene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#2b292c');
  scene.fog = new THREE.Fog('#2b292c', 6, 60);

  const rig = new CameraRig(SEC4_CAMERA, 0.1, 1800);

  // Sky dome
  const domeMat = new THREE.ShaderMaterial({
    vertexShader: DOME_VERT,
    fragmentShader: SEC2_DOME_FRAG,
    uniforms: {
      uTop: { value: new THREE.Color('#5f5b60') },
      uMid: { value: new THREE.Color('#3a373b') },
      uBot: { value: new THREE.Color('#1c1a1c') },
      uGlowCol: { value: new THREE.Color('#3a383c') },
      uGlowDir: { value: new THREE.Vector3(0.2, 0.35, 1) },
      uGlowPow: { value: 4.0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 24), domeMat);
  dome.renderOrder = -20;
  scene.add(dome);

  // Cloud layer (radius 800, transparent, follows camera)
  const cloudMat = new THREE.ShaderMaterial({
    vertexShader: DOME_VERT,
    fragmentShader: SEC4_CLOUD_FRAG,
    uniforms: {
      uSky: { value: assets.sky },
      uTime: { value: 0 },
    },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const cloudSphere = new THREE.Mesh(new THREE.SphereGeometry(800, 32, 24), cloudMat);
  cloudSphere.renderOrder = -15;
  scene.add(cloudSphere);

  scene.add(new THREE.HemisphereLight('#f1f2f6', '#9d9ba3', 2.5));
  const dirLight = new THREE.DirectionalLight('#ffffff', 1.6);
  dirLight.position.set(-0.4, 1, -0.6);
  scene.add(dirLight);

  // Bird groups (owls, buntings, geese)
  const owlGroup = buildStaticBirdGroup(
    scene,
    assets.owl,
    SEC4_OWLS,
    14,
    0.035,
    2.2,
    0.25,
    0.78,
    true,
  );
  const buntingGroup = buildStaticBirdGroup(
    scene,
    assets.bunting,
    SEC4_BUNTINGS,
    1.7,
    0.2,
    24,
    0.12,
    0.42,
    true,
  );
  const gooseGroup = buildStaticBirdGroup(
    scene,
    assets.gooseLow,
    SEC4_GEESE,
    0.33,
    0.13,
    10,
    0.2,
    0.62,
    false,
  );
  const birdGroups = [buntingGroup, gooseGroup, owlGroup];

  // Crystal quadrant textures (4 additive sprites cloned from the 2x2 sheet)
  const quadTextures: THREE.Texture[] = [];
  for (let q = 0; q < 4; q++) {
    const t = assets.crystals.clone();
    t.colorSpace = THREE.SRGBColorSpace;
    t.repeat.set(0.5, 0.5);
    t.offset.set((q % 2) * 0.5, Math.floor(q / 2) * 0.5);
    t.needsUpdate = true;
    quadTextures.push(t);
  }

  const makeCrystalSprite = (q: number, scale: number, opacity = 0.92): THREE.Sprite => {
    const mat = new THREE.SpriteMaterial({
      map: quadTextures[q % 4],
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: true,
    });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(scale, scale, 1);
    return sp;
  };

  // Hero phyto1 crystal at (0, -6, 39.6839)
  const heroCrystal = makeCrystalSprite(0, 2.6, 0.95);
  heroCrystal.position.set(0, -6, 39.6839);
  scene.add(heroCrystal);

  // Lens crystal (9 units in front of section 4 start camera (0, -6, 55.1432))
  const lensCrystal = makeCrystalSprite(1, 1.9, 0.98);
  lensCrystal.position.set(0, -6, 55.1432 + 9);
  scene.add(lensCrystal);

  // 46 scattered snow crystal sprites
  interface DriftCrystal {
    sprite: THREE.Sprite;
    baseY: number;
    spinSpeed: number;
    phase: number;
  }
  const crystals: DriftCrystal[] = [];
  for (let i = 0; i < 46; i++) {
    const z = THREE.MathUtils.lerp(30, 80, Math.random());
    const angle = Math.random() * Math.PI * 2;
    const radius = THREE.MathUtils.lerp(0.9, 4.5, Math.random()) * ((z - 22) / 25);
    const x = Math.cos(angle) * radius;
    const y = -6 + Math.sin(angle) * radius * 0.7;
    const sc = THREE.MathUtils.lerp(0.2, 0.75, Math.random());
    const sp = makeCrystalSprite(i % 4, sc, THREE.MathUtils.lerp(0.55, 0.9, Math.random()));
    sp.position.set(x, y, z);
    sp.material.rotation = Math.random() * Math.PI * 2;
    scene.add(sp);
    crystals.push({
      sprite: sp,
      baseY: y,
      spinSpeed: (Math.random() * 2 - 1) * 0.15,
      phase: Math.random() * Math.PI * 2,
    });
  }

  // Motes (3,000 points)
  const motes = createSoftParticles({
    count: 3000,
    xRange: [-8, 8],
    yRange: [-12, 0],
    zRange: [-6, 62],
    sizeRange: [0.01, 0.035],
    opacity: 0.32,
    soft: 0.65,
    fog: true,
  });
  motes.material.uniforms.uOpacity.value = 0;
  scene.add(motes.points);

  // Wind lines (130 LineSegments in #d3d5db, length 1.5..5 along +Z)
  const lineCount = 130;
  const linePos = new Float32Array(lineCount * 6);
  for (let i = 0; i < lineCount; i++) {
    const x = THREE.MathUtils.lerp(-9, 9, Math.random());
    const y = THREE.MathUtils.lerp(-12, 0, Math.random());
    const z = THREE.MathUtils.lerp(-6, 68, Math.random());
    const len = THREE.MathUtils.lerp(1.5, 5.0, Math.random());
    linePos[i * 6] = x;
    linePos[i * 6 + 1] = y;
    linePos[i * 6 + 2] = z;
    linePos[i * 6 + 3] = x;
    linePos[i * 6 + 4] = y;
    linePos[i * 6 + 5] = z + len;
  }
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  const lineMat = new THREE.LineBasicMaterial({
    color: new THREE.Color('#d3d5db'),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: true,
  });
  const windLines = new THREE.LineSegments(lineGeo, lineMat);
  scene.add(windLines);

  const state: Section4Scene = {
    scene,
    rig,
    vignette: SEC4_CAMERA.vignette,
    scrollPosition: 0,
    camPath: 0,
    updateLensCrystal(ox: number, oy: number, aspect: number) {
      const hh = (9 * 50) / Math.max(aspect, 1) / 80;
      const hw = hh * aspect;
      const x = -(ox * 2 - 1) * hw;
      const y = -6 + (oy * 2 - 1) * hh;
      lensCrystal.position.set(x, y, 55.1432 + 9);
    },
    update(time, dtMs, aspect, pixelHeight, isTouch, smooth0, smooth1) {
      state.camPath = state.scrollPosition * SEC4_CAMERA.pathRangeEnd;
      rig.update(state.camPath, aspect, time, isTouch, smooth0, smooth1);

      dome.position.copy(rig.camera.position);
      cloudSphere.position.copy(rig.camera.position);
      cloudMat.uniforms.uTime.value = time;

      // Subtle spin & bob on crystal sprites
      const dtSec = dtMs * 0.001;
      heroCrystal.material.rotation = time * 0.06;
      lensCrystal.material.rotation = -time * 0.08;
      for (let i = 0; i < crystals.length; i++) {
        const c = crystals[i];
        c.sprite.material.rotation += c.spinSpeed * dtSec;
        c.sprite.position.y = c.baseY + Math.sin(time * 0.45 + c.phase) * 0.08;
      }

      // Particles & wind lines reveal at 0.37
      const pReveal = sineInOut((state.camPath - 0.37) / 0.08);
      motes.material.uniforms.uOpacity.value = 0.32 * pReveal;
      motes.material.uniforms.uTime.value = time;
      motes.material.uniforms.uPixelHeight.value = pixelHeight;

      lineMat.opacity = 0.12 * pReveal;
      windLines.position.z = -((time * 0.8) % 8);

      // Update bird groups
      for (let g = 0; g < birdGroups.length; g++) {
        const grp = birdGroups[g];
        const rev = sineInOut((state.camPath - grp.revealStart) / 0.08);
        grp.material.opacity = rev;
        grp.material.depthWrite = rev > 0.98;
        grp.mesh.visible = rev > 0.001;
        if (!grp.mesh.visible) continue;

        grp.flapU.uTime.value = time;
        for (let i = 0; i < grp.count; i++) {
          const ph = grp.phases[i];
          _quat.set(
            grp.baseQuat[i * 4],
            grp.baseQuat[i * 4 + 1],
            grp.baseQuat[i * 4 + 2],
            grp.baseQuat[i * 4 + 3],
          );
          _rotMat.makeRotationFromQuaternion(_quat);
          // Heading along local +X
          _heading.set(1, 0, 0).applyQuaternion(_quat);
          const forwardDrift = Math.sin(time * 0.35 + ph) * grp.glide;
          const vertBob = Math.sin(time * 0.6 + ph * 2) * grp.glide * 0.4;

          _pos.set(
            grp.basePos[i * 3] + _heading.x * forwardDrift,
            grp.basePos[i * 3 + 1] + _heading.y * forwardDrift + vertBob,
            grp.basePos[i * 3 + 2] + _heading.z * forwardDrift,
          );
          const sc = grp.baseScale[i];
          _scaleVec.set(sc, sc, sc);
          _mat4.compose(_pos, _quat, _scaleVec);
          grp.mesh.setMatrixAt(i, _mat4);
        }
        grp.mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      rig.dispose();
      quadTextures.forEach((t) => t.dispose());
      disposeSceneResources(scene);
    },
  };

  return state;
}
