import * as THREE from 'three';
import {
  FLUID_ADVECT_FRAG,
  FLUID_DIV_FRAG,
  FLUID_GRAD_FRAG,
  FLUID_PRESSURE_FRAG,
  FLUID_SPLAT_FRAG,
  FULLSCREEN_VERT,
} from './shaders';

interface DoubleFBO {
  read: THREE.WebGLRenderTarget;
  write: THREE.WebGLRenderTarget;
  swap: () => void;
  dispose: () => void;
}

function createFBO(w: number, h: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
  });
}

function createDoubleFBO(w: number, h: number): DoubleFBO {
  let read = createFBO(w, h);
  let write = createFBO(w, h);
  return {
    get read() {
      return read;
    },
    get write() {
      return write;
    },
    swap() {
      const tmp = read;
      read = write;
      write = tmp;
    },
    dispose() {
      read.dispose();
      write.dispose();
    },
  };
}

interface PendingSplat {
  x: number;
  y: number;
  fx: number;
  fy: number;
}

/**
 * Stable-fluids cursor velocity field at 256 px on the short side.
 * Pressure Jacobi x 12 with decay 0.991, advection dissipation 0.969.
 */
export class FluidSim {
  private simW = 256;
  private simH = 256;
  private aspect = 1;
  private velocity: DoubleFBO;
  private pressure: DoubleFBO;
  private divergence: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quadGeo = new THREE.PlaneGeometry(2, 2);
  private quadMesh: THREE.Mesh;

  private splatMat: THREE.ShaderMaterial;
  private divMat: THREE.ShaderMaterial;
  private pressureMat: THREE.ShaderMaterial;
  private gradMat: THREE.ShaderMaterial;
  private advectMat: THREE.ShaderMaterial;
  private queue: PendingSplat[] = [];

  constructor(viewW: number, viewH: number) {
    this.computeSize(viewW, viewH);
    this.velocity = createDoubleFBO(this.simW, this.simH);
    this.pressure = createDoubleFBO(this.simW, this.simH);
    this.divergence = createFBO(this.simW, this.simH);

    const texel = new THREE.Vector2(1 / this.simW, 1 / this.simH);

    this.splatMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: FLUID_SPLAT_FRAG,
      uniforms: {
        uTarget: { value: null },
        uPoint: { value: new THREE.Vector2() },
        uForce: { value: new THREE.Vector2() },
        uRadius: { value: 0.049 },
        uAspect: { value: this.aspect },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.divMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: FLUID_DIV_FRAG,
      uniforms: {
        uVelocity: { value: null },
        uTexel: { value: texel.clone() },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.pressureMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: FLUID_PRESSURE_FRAG,
      uniforms: {
        uPressure: { value: null },
        uDivergence: { value: null },
        uTexel: { value: texel.clone() },
        uDecay: { value: 0.991 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.gradMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: FLUID_GRAD_FRAG,
      uniforms: {
        uPressure: { value: null },
        uVelocity: { value: null },
        uTexel: { value: texel.clone() },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.advectMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: FLUID_ADVECT_FRAG,
      uniforms: {
        uVelocity: { value: null },
        uTexel: { value: texel.clone() },
        uDt: { value: 0.016 },
        uDissipation: { value: 0.969 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.advectMat);
    this.scene.add(this.quadMesh);
  }

  private computeSize(viewW: number, viewH: number): void {
    const w = Math.max(viewW, 1);
    const h = Math.max(viewH, 1);
    this.aspect = w / h;
    const base = 256;
    if (w >= h) {
      this.simH = base;
      this.simW = Math.round(base * this.aspect);
    } else {
      this.simW = base;
      this.simH = Math.round(base / this.aspect);
    }
  }

  public resize(viewW: number, viewH: number): void {
    this.computeSize(viewW, viewH);
    this.velocity.dispose();
    this.pressure.dispose();
    this.divergence.dispose();
    this.velocity = createDoubleFBO(this.simW, this.simH);
    this.pressure = createDoubleFBO(this.simW, this.simH);
    this.divergence = createFBO(this.simW, this.simH);

    const tx = 1 / this.simW;
    const ty = 1 / this.simH;
    this.splatMat.uniforms.uAspect.value = this.aspect;
    this.divMat.uniforms.uTexel.value.set(tx, ty);
    this.pressureMat.uniforms.uTexel.value.set(tx, ty);
    this.gradMat.uniforms.uTexel.value.set(tx, ty);
    this.advectMat.uniforms.uTexel.value.set(tx, ty);
  }

  public addSplat(u: number, v: number, dx: number, dy: number, screenW: number, screenH: number): void {
    const fx = THREE.MathUtils.clamp((dx / Math.max(screenW, 1)) * 500, -18, 18);
    const fy = THREE.MathUtils.clamp((-dy / Math.max(screenH, 1)) * 500, -18, 18);
    if (this.queue.length < 8) {
      this.queue.push({ x: u, y: v, fx, fy });
    }
  }

  public step(renderer: THREE.WebGLRenderer, dtSec: number): void {
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;

    // 1. Apply queued pointer splats
    for (let i = 0; i < this.queue.length; i++) {
      const s = this.queue[i];
      this.splatMat.uniforms.uTarget.value = this.velocity.read.texture;
      this.splatMat.uniforms.uPoint.value.set(s.x, s.y);
      this.splatMat.uniforms.uForce.value.set(s.fx, s.fy);
      this.quadMesh.material = this.splatMat;
      renderer.setRenderTarget(this.velocity.write);
      renderer.render(this.scene, this.camera);
      this.velocity.swap();
    }
    this.queue.length = 0;

    // 2. Divergence
    this.divMat.uniforms.uVelocity.value = this.velocity.read.texture;
    this.quadMesh.material = this.divMat;
    renderer.setRenderTarget(this.divergence);
    renderer.render(this.scene, this.camera);

    // 3. Pressure Jacobi x 12 (decay 0.991)
    this.pressureMat.uniforms.uDivergence.value = this.divergence.texture;
    this.quadMesh.material = this.pressureMat;
    for (let i = 0; i < 12; i++) {
      this.pressureMat.uniforms.uPressure.value = this.pressure.read.texture;
      renderer.setRenderTarget(this.pressure.write);
      renderer.render(this.scene, this.camera);
      this.pressure.swap();
    }

    // 4. Subtract pressure gradient
    this.gradMat.uniforms.uPressure.value = this.pressure.read.texture;
    this.gradMat.uniforms.uVelocity.value = this.velocity.read.texture;
    this.quadMesh.material = this.gradMat;
    renderer.setRenderTarget(this.velocity.write);
    renderer.render(this.scene, this.camera);
    this.velocity.swap();

    // 5. Advect velocity (dissipation 0.969)
    const clampedDt = Math.min(Math.max(dtSec, 0.004), 0.05);
    this.advectMat.uniforms.uVelocity.value = this.velocity.read.texture;
    this.advectMat.uniforms.uDt.value = clampedDt;
    this.quadMesh.material = this.advectMat;
    renderer.setRenderTarget(this.velocity.write);
    renderer.render(this.scene, this.camera);
    this.velocity.swap();

    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevTarget);
  }

  public get texture(): THREE.Texture {
    return this.velocity.read.texture;
  }

  public dispose(): void {
    this.velocity.dispose();
    this.pressure.dispose();
    this.divergence.dispose();
    this.quadGeo.dispose();
    this.splatMat.dispose();
    this.divMat.dispose();
    this.pressureMat.dispose();
    this.gradMat.dispose();
    this.advectMat.dispose();
  }
}
