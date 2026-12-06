import * as THREE from 'three';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { CustomEase } from 'gsap/CustomEase';
import Lenis from 'lenis';
import { loadAllAssets, LoadedAssets } from './assets';
import { FluidSim } from './fluid';
import {
  createSection1,
  createSection2,
  createSection3,
  createSection4,
  ManagedScene,
  Section2Scene,
  Section4Scene,
} from './scenes';
import {
  FINAL_PASS_FRAG,
  FULLSCREEN_VERT,
  TRANS_CIRCLE_FRAG,
  TRANS_MAG_FRAG,
  TRANS_WIPE_FRAG,
} from './shaders';

gsap.registerPlugin(ScrollTrigger, CustomEase);
CustomEase.create('camInOut', 'M0,0 C0.1,0 0.1,0.1 0.5,0.5 0.9,0.9 0.9,1 1,1');
CustomEase.create('customInOut', 'M0,0 C0.32,0.02 0,1 1,1');

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function mapClamp(
  val: number,
  inMin: number,
  inMax: number,
  outMin: number,
  outMax: number,
): number {
  const t = THREE.MathUtils.clamp((val - inMin) / Math.max(inMax - inMin, 1e-6), 0, 1);
  return outMin + t * (outMax - outMin);
}

function createSceneRT(w: number, h: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });
}

export interface EngineDomRefs {
  canvasMount: HTMLDivElement;
  loaderEl: HTMLDivElement;
  loaderRingEl: HTMLDivElement;
  loaderArcEl: SVGCircleElement;
  loaderPctEl: HTMLSpanElement;
  scrollPromptEl: HTMLDivElement;
  layers: [HTMLDivElement, HTMLDivElement, HTMLDivElement, HTMLDivElement];
  sections: [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  // Text block roots
  b1Landing: HTMLDivElement;
  b1Intro: HTMLDivElement;
  b2Project: HTMLDivElement;
  b2Flyways: HTMLDivElement;
  b3Capture: HTMLDivElement;
  b3Crystals: HTMLDivElement;
  b4Formation: HTMLDivElement;
  b4Close: HTMLDivElement;
  // Magnifier parts
  magAnchor: HTMLDivElement;
  magCross: SVGGElement;
  magRing1: SVGGElement;
  magRing2: SVGGElement;
  magLabel: HTMLDivElement;
}

interface TextDriver {
  sectionIndex: number;
  markerTime: number;
  inDur: number;
  outDur: number;
  visibleDur: number;
  tl: gsap.core.Timeline;
  isLanding?: boolean;
}

interface TransitionEntry {
  fromIdx: number;
  toIdx: number;
  state: { progress: number };
  material: THREE.ShaderMaterial;
  tl: gsap.core.Timeline;
}

export class NorthlineEngine {
  private refs: EngineDomRefs;
  private onContextError: (msg: string) => void;
  private isSoftwareGl = detectSoftwareGl();
  private isTouch = false;
  private isPhone = false;
  private disposed = false;
  private contextLost = false;

  private renderer!: THREE.WebGLRenderer;
  private lenis!: Lenis;
  private fluid!: FluidSim;
  private assets: LoadedAssets | null = null;
  private scenes: ManagedScene[] = [];
  private sec2: Section2Scene | null = null;
  private sec4: Section4Scene | null = null;

  private rtA!: THREE.WebGLRenderTarget;
  private rtB!: THREE.WebGLRenderTarget;
  private rtComp!: THREE.WebGLRenderTarget;

  private postScene = new THREE.Scene();
  private postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private postGeo = new THREE.PlaneGeometry(2, 2);
  private postMesh!: THREE.Mesh;
  private finalMat!: THREE.ShaderMaterial;

  private transitions: TransitionEntry[] = [];
  private textDrivers: TextDriver[] = [];
  private sectionTimelines: gsap.core.Timeline[] = [];

  private width = window.innerWidth;
  private height = window.innerHeight;
  private dpr = 1;

  private pointer = new THREE.Vector2(0, 0);
  private smooth0 = new THREE.Vector2(0, 0);
  private smooth1 = new THREE.Vector2(0, 0);
  private lastPointerX = 0;
  private lastPointerY = 0;
  private hasPointer = false;
  private isDragging = false;

  private sec1TextFollowsScroll = false;
  private landingScrolledOut = false;
  private promptTween: gsap.core.Tween | null = null;
  private introTl: gsap.core.Timeline | null = null;
  private loaderTl: gsap.core.Timeline | null = null;

  private startTime = performance.now();
  private lastFrameTime = performance.now();
  private frameTimer = 0;
  private rafTickerFn: ((time: number) => void) | null = null;
  private ready = false;

  // Bound event listeners
  private handleResizeBound: () => void;
  private handlePointerMoveBound: (e: PointerEvent) => void;
  private handlePointerDownBound: (e: PointerEvent) => void;
  private handlePointerUpBound: () => void;
  private handleContextLostBound: (e: Event) => void;
  private handleContextRestoredBound: () => void;

  constructor(refs: EngineDomRefs, onContextError: (msg: string) => void) {
    this.refs = refs;
    this.onContextError = onContextError;
    this.isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.isPhone = window.innerWidth <= 744;

    this.handleResizeBound = this.onResize.bind(this);
    this.handlePointerMoveBound = this.onPointerMove.bind(this);
    this.handlePointerDownBound = this.onPointerDown.bind(this);
    this.handlePointerUpBound = this.onPointerUp.bind(this);
    this.handleContextLostBound = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
    };
    this.handleContextRestoredBound = () => {
      this.contextLost = false;
    };

    void this.init();
  }

  private async init(): Promise<void> {
    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }
    window.scrollTo(0, 0);
    document.documentElement.classList.add('scroll-locked');

    // Initialize WebGL renderer
    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: false,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      this.onContextError('WebGL is unavailable in this browser.');
      return;
    }

    this.updateDpr();
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    const canvas = this.renderer.domElement;
    canvas.addEventListener('webglcontextlost', this.handleContextLostBound, false);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestoredBound, false);
    this.refs.canvasMount.innerHTML = '';
    this.refs.canvasMount.appendChild(canvas);

    const rtW = Math.max(Math.floor(this.width * this.dpr), 1);
    const rtH = Math.max(Math.floor(this.height * this.dpr), 1);
    this.rtA = createSceneRT(rtW, rtH);
    this.rtB = createSceneRT(rtW, rtH);
    this.rtComp = createSceneRT(rtW, rtH);

    this.fluid = new FluidSim(this.width, this.height);

    this.finalMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: FINAL_PASS_FRAG,
      uniforms: {
        uScene: { value: null },
        uVelocity: { value: this.fluid.texture },
        uVignette: { value: 0.28 },
        uTime: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.postMesh = new THREE.Mesh(this.postGeo, this.finalMat);
    this.postScene.add(this.postMesh);

    // Lenis smooth scroll (manual raf via gsap.ticker)
    this.lenis = new Lenis({
      duration: 2,
      easing: (t: number) => 1 - Math.pow(1 - t, 3),
      smoothWheel: true,
    });
    this.lenis.stop();
    this.lenis.on('scroll', ScrollTrigger.update);

    gsap.ticker.lagSmoothing(0);
    this.rafTickerFn = (time: number) => {
      this.lenis.raf(time * 1000);
      if (!this.isSoftwareGl && this.ready && !this.disposed && !this.contextLost) {
        this.renderFrame();
      }
    };
    gsap.ticker.add(this.rafTickerFn);

    // Smoothly animate loader ring & number as assets download
    const progressObj = { val: 0 };
    const setLoaderVisual = () => {
      const v = Math.round(progressObj.val);
      this.refs.loaderPctEl.textContent = `${v}`;
      const offset = 301.6 * (1 - progressObj.val / 100);
      this.refs.loaderArcEl.style.strokeDashoffset = `${offset}`;
    };

    const assets = await loadAllAssets((pct) => {
      if (this.disposed) return;
      gsap.to(progressObj, {
        val: pct,
        duration: 0.6,
        ease: 'power2.out',
        overwrite: true,
        onUpdate: setLoaderVisual,
      });
    });

    if (this.disposed) return;
    this.assets = assets;

    // Ensure loader finishes cleanly at 100%
    gsap.to(progressObj, {
      val: 100,
      duration: 0.6,
      ease: 'power2.out',
      overwrite: true,
      onUpdate: setLoaderVisual,
    });

    // Build all four 3D scenes
    const s1 = createSection1(assets, this.isPhone);
    const s2 = createSection2(assets);
    const s3 = createSection3(assets, this.isPhone);
    const s4 = createSection4(assets);
    this.scenes = [s1, s2, s3, s4];
    this.sec2 = s2;
    this.sec4 = s4;

    // Build scroll triggers, transitions, and text block timelines
    this.setupScrollDrivers();
    this.setupTransitions();
    this.setupTextBlocks();
    this.syncMagnifierOrigin();
    ScrollTrigger.refresh();

    // Events
    window.addEventListener('resize', this.handleResizeBound);
    window.addEventListener('pointermove', this.handlePointerMoveBound, { passive: true });
    window.addEventListener('pointerdown', this.handlePointerDownBound, { passive: true });
    window.addEventListener('pointerup', this.handlePointerUpBound, { passive: true });
    window.addEventListener('pointercancel', this.handlePointerUpBound, { passive: true });

    // Pre-warm one frame
    this.ready = true;
    this.renderFrame();

    if (this.isSoftwareGl) {
      this.scheduleSoftwareTick();
    }

    // Loader fadeout & intro timeline (spec §9)
    this.loaderTl = gsap.timeline({
      delay: 0.9,
      defaults: { duration: 0.3, ease: 'power3.inOut' },
    });
    this.loaderTl
      .to(
        this.refs.loaderRingEl,
        {
          autoAlpha: 0,
          duration: 0.8,
        },
        0.8,
      )
      .to(
        this.refs.loaderRingEl,
        {
          scale: 0.98,
          duration: 0.9,
        },
        0.8,
      )
      .to(
        this.refs.loaderEl,
        {
          autoAlpha: 0,
          duration: 0.75,
        },
        1.0,
      )
      .call(() => this.playIntro(), undefined, 1.0)
      .set(this.refs.loaderEl, { pointerEvents: 'none', display: 'none' }, 1.5);
  }

  private playIntro(): void {
    if (this.disposed || !this.scenes[0]) return;
    const s1 = this.scenes[0];
    const landingDriver = this.textDrivers.find((d) => d.isLanding);

    this.introTl = gsap.timeline({ defaults: { ease: 'expo.out' } });
    this.introTl.to(
      s1.rig,
      {
        cameraZTranslate: 0,
        duration: 3.0,
        ease: 'expo.out',
      },
      0,
    );

    if (landingDriver) {
      const lp = { p: 0 };
      this.introTl.to(
        lp,
        {
          p: 0.5,
          duration: 2.5,
          ease: 'expo.out',
          onUpdate: () => {
            if (!this.sec1TextFollowsScroll) {
              landingDriver.tl.progress(lp.p);
            }
          },
        },
        0.5,
      );
    }

    // Unlock scroll at 2s
    this.introTl.call(
      () => {
        if (this.disposed) return;
        document.documentElement.classList.remove('scroll-locked');
        this.lenis.start();
        this.sec1TextFollowsScroll = true;
      },
      undefined,
      2.0,
    );

    // Reveal scroll prompt at 3s unless user already scrolled past landing
    this.introTl.call(
      () => {
        if (this.disposed || this.landingScrolledOut || this.scenes[0].scrollPosition > 0.14) {
          return;
        }
        this.promptTween = gsap.fromTo(
          this.refs.scrollPromptEl,
          { y: '4rem', autoAlpha: 0 },
          { y: '0rem', autoAlpha: 1, duration: 1.5, ease: 'expo.out' },
        );
      },
      undefined,
      3.0,
    );
  }

  private setupScrollDrivers(): void {
    const configs = [
      { start: 'top top', end: 'bottom top-=35%', keepVisible: false },
      { start: 'top top+=35%', end: 'bottom top-=35%', keepVisible: false },
      { start: 'top top+=35%', end: 'bottom top-=120%', keepVisible: false },
      { start: 'top top+=100%', end: 'bottom bottom', keepVisible: true },
    ];

    configs.forEach((cfg, idx) => {
      const secEl = this.refs.sections[idx];
      const layerEl = this.refs.layers[idx];
      const sceneObj = this.scenes[idx];

      if (idx === 0) {
        gsap.set(layerEl, { autoAlpha: 1 });
      } else {
        gsap.set(layerEl, { autoAlpha: 0 });
      }

      const tl = gsap.timeline({
        paused: true,
        scrollTrigger: {
          trigger: secEl,
          start: cfg.start,
          end: cfg.end,
          scrub: 1.5,
        },
      });

      tl.to(sceneObj, { scrollPosition: 1, duration: 1, ease: 'none' }, 0);
      if (idx > 0) {
        tl.set(layerEl, { autoAlpha: 1 }, 0.001);
      }
      if (!cfg.keepVisible) {
        tl.set(layerEl, { autoAlpha: 0 }, 0.999);
      }

      this.sectionTimelines.push(tl);
    });
  }

  private setupTransitions(): void {
    const [sec1, sec2, sec3, sec4] = this.refs.sections;
    const aspect = this.width / Math.max(this.height, 1);

    // 1 -> 2: Soft circle reveal
    const circleMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: TRANS_CIRCLE_FRAG,
      uniforms: {
        uFrom: { value: null },
        uTo: { value: null },
        uProgress: { value: 0 },
        uAspect: { value: aspect },
        uRevealSmoothness: { value: 0.4 },
      },
      depthTest: false,
      depthWrite: false,
    });
    const circleState = { progress: 0 };
    const circleTl = gsap.timeline({
      paused: true,
      scrollTrigger: {
        trigger: sec1,
        endTrigger: sec2,
        start: 'bottom top+=75%',
        end: 'top top-=75%',
        scrub: 1.5,
      },
    });
    circleTl.to(circleState, { progress: 1, duration: 1, ease: 'none' }, 0);
    this.transitions.push({
      fromIdx: 0,
      toIdx: 1,
      state: circleState,
      material: circleMat,
      tl: circleTl,
    });

    // 2 -> 3: Tilted wipe
    const wipeMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: TRANS_WIPE_FRAG,
      uniforms: {
        uFrom: { value: null },
        uTo: { value: null },
        uProgress: { value: 0 },
        uAngle: { value: 0.23 },
        uLineAnimationDuration: { value: 0.98 },
      },
      depthTest: false,
      depthWrite: false,
    });
    const wipeState = { progress: 0 };
    const wipeTl = gsap.timeline({
      paused: true,
      scrollTrigger: {
        trigger: sec2,
        endTrigger: sec3,
        start: 'bottom top+=75%',
        end: 'top top-=75%',
        scrub: 1.5,
      },
    });
    wipeTl.to(wipeState, { progress: 1, duration: 1, ease: 'none' }, 0);
    this.transitions.push({
      fromIdx: 1,
      toIdx: 2,
      state: wipeState,
      material: wipeMat,
      tl: wipeTl,
    });

    // 3 -> 4: Magnifier zoom + ripple
    const magMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: TRANS_MAG_FRAG,
      uniforms: {
        uFrom: { value: null },
        uTo: { value: null },
        uProgress: { value: 0 },
        uTime: { value: 0 },
        uAspect: { value: aspect },
        uOrigin: { value: new THREE.Vector2(0.25, 0.22) },
        uRevealSmoothness: { value: 0.03 },
        uDistortionToAmount: { value: 0.6 },
        uDistortionExponent: { value: 2.0 },
        uBeginUndistort: { value: 0.35 },
        uNoiseScale: { value: 10.0 },
        uNoiseStrength: { value: 0.217 },
        uNoiseSpeed: { value: 1.793 },
        uZoomMaxScale: { value: 2.0 },
        uZoomMinScale: { value: 0.62 },
        uZoomRadiusEndPoint: { value: 0.457 },
        uRippleAmplitude: { value: 0.01 },
        uRippleSpeed: { value: 6.0 },
        uRippleFrequency: { value: 20.0 },
        uRipplePadding: { value: 0.02 },
        uRippleSmoothness: { value: 0.1 },
        uStartUnripple: { value: 0.7 },
        uRippleStart: { value: 0.2 },
        uRippleShakeEnd: { value: 0.5 },
        uRippleShakeAmount: { value: 10.0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    const magState = { progress: 0 };

    const magBoxEl = this.refs.magAnchor.querySelector<HTMLElement>('.nl-mag-box');
    const ringPx = magBoxEl ? magBoxEl.getBoundingClientRect().width : 300;
    const magRect = this.refs.magAnchor.getBoundingClientRect();
    const ox = magRect.left / Math.max(this.width, 1);
    const oy = (this.height - magRect.top) / Math.max(this.height, 1);
    const c0 = Math.hypot((0 - ox) * aspect, 0 - oy);
    const c1 = Math.hypot((1 - ox) * aspect, 0 - oy);
    const c2 = Math.hypot((0 - ox) * aspect, 1 - oy);
    const c3 = Math.hypot((1 - ox) * aspect, 1 - oy);
    const furthest = Math.max(c0, c1, c2, c3) * Math.max(aspect, 1) + 0.08;
    const targetRadius = (ringPx * 0.5) / Math.max(this.height, 1);
    const revealStop = THREE.MathUtils.clamp((targetRadius + 0.03) / Math.max(furthest, 0.01), 0.08, 0.45);

    gsap.set(this.refs.magAnchor, { autoAlpha: 0, scale: 1 });
    gsap.set(this.refs.magCross, { scale: 0, transformOrigin: '50% 50%' });
    gsap.set(this.refs.magRing1, { rotation: 33, scale: 0, transformOrigin: '50% 50%' });
    gsap.set(this.refs.magRing2, { rotation: -33, scale: 0, transformOrigin: '50% 50%' });
    gsap.set(this.refs.magLabel, { autoAlpha: 0 });

    const magTl = gsap.timeline({
      paused: true,
      scrollTrigger: {
        trigger: sec3,
        endTrigger: sec4,
        start: 'bottom top+=120%',
        end: 'top top-=100%',
        scrub: 1.5,
      },
    });

    magTl
      .to(magState, { progress: revealStop, duration: 0.33, ease: 'sine.out' }, 0)
      .to(this.refs.magAnchor, { autoAlpha: 1, duration: 0.1, ease: 'none' }, 0)
      .to(this.refs.magCross, { scale: 1, duration: 0.3, ease: 'customInOut' }, 0)
      .to(
        this.refs.magRing1,
        { rotation: 0, scale: 1, duration: 0.35, ease: 'customInOut' },
        0,
      )
      .to(
        this.refs.magRing2,
        { rotation: 0, scale: 1, duration: 0.35, ease: 'customInOut' },
        0.05,
      )
      .to(this.refs.magLabel, { autoAlpha: 1, duration: 0.1, ease: 'none' }, 0.2)
      .to(this.refs.magLabel, { autoAlpha: 0, duration: 0.05, ease: 'none' }, 0.5)
      .to(this.refs.magAnchor, { autoAlpha: 0, duration: 0.1, ease: 'none' }, 0.5)
      .to(this.refs.magAnchor, { scale: 2, duration: 0.15, ease: 'sine.in' }, 0.5)
      .to(magState, { progress: 1, duration: 0.5, ease: 'sine.in' }, 0.5);

    this.transitions.push({
      fromIdx: 2,
      toIdx: 3,
      state: magState,
      material: magMat,
      tl: magTl,
    });
  }

  private getLineSpans(el: Element | null): HTMLElement[] {
    if (!el) return [];
    return Array.from(el.querySelectorAll<HTMLElement>('.l > span'));
  }

  private buildStandardTimeline(root: HTMLDivElement): gsap.core.Timeline {
    const titleSpans = this.getLineSpans(root.querySelector('[data-title]'));
    const textSpans = this.getLineSpans(root.querySelector('[data-text]'));
    const allSpans = [...titleSpans, ...textSpans];
    gsap.set(allSpans, { y: 30, autoAlpha: 0 });

    const tl = gsap.timeline({ paused: true });
    if (titleSpans.length) {
      tl.to(
        titleSpans,
        { y: 0, autoAlpha: 1, duration: 1, stagger: 0.1, ease: 'customInOut' },
        0,
      );
    }
    if (textSpans.length) {
      tl.to(
        textSpans,
        { y: 0, autoAlpha: 1, duration: 1, stagger: 0.1, ease: 'customInOut' },
        0.2,
      );
    }
    const halfDur = Math.max(tl.duration(), 1);
    tl.addLabel('half', halfDur);
    tl.to(allSpans, { autoAlpha: 0, duration: halfDur, ease: 'none' }, halfDur);
    return tl;
  }

  private setupTextBlocks(): void {
    // Section 1 — Landing (marker 0)
    const landingInner = this.refs.b1Landing.querySelector<HTMLElement>('.nl-block-inner')!;
    gsap.set(landingInner, { scale: 0.8, autoAlpha: 0 });
    const tlLanding = gsap.timeline({ paused: true });
    tlLanding
      .to(landingInner, { scale: 1.1, duration: 1, ease: 'none' }, 0)
      .to(landingInner, { autoAlpha: 1, duration: 0.333, ease: 'none' }, 0)
      .to(landingInner, { autoAlpha: 0, duration: 0.333, ease: 'none' }, 0.666)
      .to(
        this.refs.scrollPromptEl,
        {
          autoAlpha: 0,
          duration: 0.3,
          ease: 'none',
          onStart: () => {
            this.landingScrolledOut = true;
            this.promptTween?.kill();
          },
        },
        0.666,
      );
    this.textDrivers.push({
      sectionIndex: 0,
      markerTime: 0,
      inDur: 0.12,
      outDur: 0.14,
      visibleDur: 0.04,
      tl: tlLanding,
      isLanding: true,
    });

    // Section 1 — Intro (marker 0.3686)
    const introInner = this.refs.b1Intro.querySelector<HTMLElement>('.nl-block-inner')!;
    gsap.set(introInner, { scale: 0.8, autoAlpha: 0 });
    const tlIntro = gsap.timeline({ paused: true });
    tlIntro
      .to(introInner, { scale: 1.1, duration: 1, ease: 'none' }, 0)
      .to(introInner, { autoAlpha: 1, duration: 0.333, ease: 'none' }, 0)
      .to(introInner, { autoAlpha: 0, duration: 0.333, ease: 'none' }, 0.666);
    this.textDrivers.push({
      sectionIndex: 0,
      markerTime: 0.3686,
      inDur: 0.15,
      outDur: 0.15,
      visibleDur: 0.04,
      tl: tlIntro,
    });

    // Section 2 — Project (marker 0.0818, .05 / .03 / .03)
    const pTitle = this.getLineSpans(this.refs.b2Project.querySelector('[data-title]'));
    const pSub = this.getLineSpans(this.refs.b2Project.querySelector('[data-subtitle]'));
    const pText = this.getLineSpans(this.refs.b2Project.querySelector('[data-text]'));
    const pBtn = this.refs.b2Project.querySelector<HTMLElement>('[data-btn]');
    gsap.set([...pTitle, ...pSub, ...pText], { y: 30, autoAlpha: 0 });
    if (pBtn) gsap.set(pBtn, { autoAlpha: 0, y: 16 });
    const tlProject = gsap.timeline({ paused: true });
    tlProject
      .to(pTitle, { y: 0, autoAlpha: 1, duration: 1, stagger: 0.1, ease: 'customInOut' }, 0)
      .to(pSub, { y: 0, autoAlpha: 1, duration: 1, stagger: 0.1, ease: 'customInOut' }, 0.6)
      .to(pText, { y: 0, autoAlpha: 1, duration: 1, stagger: 0.1, ease: 'customInOut' }, 0.7);
    if (pBtn) {
      tlProject.to(pBtn, { autoAlpha: 1, y: 0, duration: 0.8, ease: 'customInOut' }, 0.8);
    }
    const pHalf = tlProject.duration();
    tlProject.to(
      [...pTitle, ...pSub, ...pText, ...(pBtn ? [pBtn] : [])],
      { autoAlpha: 0, duration: pHalf, ease: 'none' },
      pHalf,
    );
    this.textDrivers.push({
      sectionIndex: 1,
      markerTime: 0.0818,
      inDur: 0.05,
      outDur: 0.03,
      visibleDur: 0.03,
      tl: tlProject,
    });

    // Section 2 — Three flyways (marker 0.7162, .1 / .02 / .03)
    this.textDrivers.push({
      sectionIndex: 1,
      markerTime: 0.7162,
      inDur: 0.1,
      outDur: 0.02,
      visibleDur: 0.03,
      tl: this.buildStandardTimeline(this.refs.b2Flyways),
    });

    // Section 3 — Capture (marker 0.2892, .2 / .6)
    const cInner = this.refs.b3Capture.querySelector<HTMLElement>('.nl-block-inner')!;
    const cTitle = this.getLineSpans(this.refs.b3Capture.querySelector('[data-title]'));
    gsap.set(cTitle, { y: 30, autoAlpha: 0 });
    const tlCapture = gsap.timeline({ paused: true });
    tlCapture.to(
      cTitle,
      { y: 0, autoAlpha: 1, duration: 1, stagger: 0.1, ease: 'customInOut' },
      0,
    );
    const cHalf = tlCapture.duration();
    tlCapture.to(
      cInner,
      { yPercent: -100, autoAlpha: 0, duration: cHalf, ease: 'sine.in' },
      cHalf,
    );
    this.textDrivers.push({
      sectionIndex: 2,
      markerTime: 0.2892,
      inDur: 0.2,
      outDur: 0.6,
      visibleDur: 0,
      tl: tlCapture,
    });

    // Section 3 — Ice crystals (marker 0.8273, .1 / .03 / .05)
    this.textDrivers.push({
      sectionIndex: 2,
      markerTime: 0.8273,
      inDur: 0.1,
      outDur: 0.03,
      visibleDur: 0.05,
      tl: this.buildStandardTimeline(this.refs.b3Crystals),
    });

    // Section 4 — Perfect formation (marker 0.6809, .05 / .05 / .03)
    this.textDrivers.push({
      sectionIndex: 3,
      markerTime: 0.6809,
      inDur: 0.05,
      outDur: 0.05,
      visibleDur: 0.03,
      tl: this.buildStandardTimeline(this.refs.b4Formation),
    });

    // Section 4 — Close (marker 0.9287, .05 / .01 / 1)
    const clInner = this.refs.b4Close.querySelector<HTMLElement>('.nl-block-inner')!;
    const clTitle = this.getLineSpans(this.refs.b4Close.querySelector('[data-title]'));
    const clBtns = this.refs.b4Close.querySelector<HTMLElement>('[data-btns]');
    const clCredit = this.refs.b4Close.querySelector<HTMLElement>('[data-credit]');
    gsap.set(clTitle, { y: 30, autoAlpha: 0 });
    if (clBtns) gsap.set(clBtns, { autoAlpha: 0, y: 14 });
    if (clCredit) gsap.set(clCredit, { autoAlpha: 0 });
    const tlClose = gsap.timeline({ paused: true });
    tlClose.to(
      clTitle,
      { y: 0, autoAlpha: 1, duration: 1, stagger: 0.1, ease: 'customInOut' },
      0,
    );
    if (clBtns) {
      tlClose.to(clBtns, { autoAlpha: 1, y: 0, duration: 0.2, ease: 'customInOut' }, 0.4);
    }
    if (clCredit) {
      tlClose.to(clCredit, { autoAlpha: 0.65, duration: 0.25, ease: 'none' }, 0.55);
    }
    const clHalf = tlClose.duration();
    tlClose.to(clInner, { autoAlpha: 0, duration: clHalf, ease: 'none' }, clHalf);
    this.textDrivers.push({
      sectionIndex: 3,
      markerTime: 0.9287,
      inDur: 0.05,
      outDur: 0.01,
      visibleDur: 1,
      tl: tlClose,
    });
  }

  private syncMagnifierOrigin(): void {
    const rect = this.refs.magAnchor.getBoundingClientRect();
    const ox = rect.left / Math.max(this.width, 1);
    const oy = (this.height - rect.top) / Math.max(this.height, 1);
    const aspect = this.width / Math.max(this.height, 1);

    const magTrans = this.transitions[2];
    if (magTrans) {
      magTrans.material.uniforms.uOrigin.value.set(ox, oy);
      magTrans.material.uniforms.uAspect.value = aspect;
    }
    this.sec4?.updateLensCrystal(ox, oy, aspect);
  }

  private updateDpr(): void {
    this.isPhone = this.width <= 744;
    if (this.isSoftwareGl) {
      this.dpr = 1;
    } else {
      this.dpr = Math.min(window.devicePixelRatio || 1, this.isPhone ? 1.75 : 1.5);
    }
    this.renderer.setPixelRatio(this.dpr);
  }

  private onResize(): void {
    if (this.disposed) return;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.updateDpr();
    this.renderer.setSize(this.width, this.height, false);

    const rtW = Math.max(Math.floor(this.width * this.dpr), 1);
    const rtH = Math.max(Math.floor(this.height * this.dpr), 1);
    this.rtA.setSize(rtW, rtH);
    this.rtB.setSize(rtW, rtH);
    this.rtComp.setSize(rtW, rtH);

    this.fluid.resize(this.width, this.height);
    const aspect = this.width / Math.max(this.height, 1);
    if (this.transitions[0]) {
      this.transitions[0].material.uniforms.uAspect.value = aspect;
    }
    this.syncMagnifierOrigin();
    ScrollTrigger.refresh();
  }

  private onPointerMove(e: PointerEvent): void {
    const nx = (e.clientX / Math.max(this.width, 1)) * 2 - 1;
    const ny = -(e.clientY / Math.max(this.height, 1)) * 2 + 1;
    this.pointer.set(nx, ny);

    if (this.hasPointer) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      const u = e.clientX / Math.max(this.width, 1);
      const v = 1 - e.clientY / Math.max(this.height, 1);
      this.fluid.addSplat(u, v, dx, dy, this.width, this.height);
      if (this.isDragging && this.sec2) {
        this.sec2.addMoonDrag(dx);
      }
    }
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.hasPointer = true;
  }

  private onPointerDown(e: PointerEvent): void {
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.hasPointer = true;
  }

  private onPointerUp(): void {
    this.isDragging = false;
  }

  private scheduleSoftwareTick(): void {
    if (this.disposed) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const hasFence = typeof gl.fenceSync === 'function';
    if (!hasFence) {
      this.frameTimer = window.setTimeout(() => {
        if (!this.disposed && !this.contextLost) {
          this.renderFrame();
          this.scheduleSoftwareTick();
        }
      }, 90);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (status === gl.UNSIGNALED) {
        this.frameTimer = window.setTimeout(poll, 8);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameTimer = window.setTimeout(() => {
          if (!this.disposed && !this.contextLost) {
            this.renderFrame();
            this.scheduleSoftwareTick();
          }
        }, 80);
      }
    };
    this.frameTimer = window.setTimeout(poll, 8);
  }

  private renderFrame(): void {
    const now = performance.now();
    const dtMs = Math.min(Math.max(now - this.lastFrameTime, 4), 64);
    this.lastFrameTime = now;
    const time = (now - this.startTime) * 0.001;
    const aspect = this.width / Math.max(this.height, 1);
    const pixelHeight = this.height * this.dpr;

    // Smooth pointer parallax lerp
    const dtFactor = dtMs / 16;
    const a0 = Math.min(0.032 * dtFactor, 1);
    const a1 = Math.min(0.025 * dtFactor, 1);
    this.smooth0.lerp(this.pointer, a0);
    this.smooth1.lerp(this.pointer, a1);

    // Step fluid simulation
    this.fluid.step(this.renderer, dtMs * 0.001);

    // Find active mid-way transition
    let activeTrans: TransitionEntry | null = null;
    for (let i = 0; i < this.transitions.length; i++) {
      const p = this.transitions[i].state.progress;
      if (p > 0.0001 && p < 0.9999) {
        activeTrans = this.transitions[i];
        break;
      }
    }

    let sceneTex: THREE.Texture;
    let vignette = this.scenes[0].vignette;

    if (activeTrans) {
      const fromSc = this.scenes[activeTrans.fromIdx];
      const toSc = this.scenes[activeTrans.toIdx];
      fromSc.update(time, dtMs, aspect, pixelHeight, this.isTouch, this.smooth0, this.smooth1);
      toSc.update(time, dtMs, aspect, pixelHeight, this.isTouch, this.smooth0, this.smooth1);

      this.renderer.setRenderTarget(this.rtA);
      this.renderer.clear();
      this.renderer.render(fromSc.scene, fromSc.rig.camera);

      this.renderer.setRenderTarget(this.rtB);
      this.renderer.clear();
      this.renderer.render(toSc.scene, toSc.rig.camera);

      activeTrans.material.uniforms.uFrom.value = this.rtA.texture;
      activeTrans.material.uniforms.uTo.value = this.rtB.texture;
      activeTrans.material.uniforms.uProgress.value = activeTrans.state.progress;
      if (activeTrans.material.uniforms.uTime) {
        activeTrans.material.uniforms.uTime.value = time;
      }

      this.postMesh.material = activeTrans.material;
      this.renderer.setRenderTarget(this.rtComp);
      this.renderer.render(this.postScene, this.postCamera);

      sceneTex = this.rtComp.texture;
      vignette = THREE.MathUtils.lerp(
        fromSc.vignette,
        toSc.vignette,
        activeTrans.state.progress,
      );
    } else {
      let currentIdx = 0;
      for (let i = 0; i < this.transitions.length; i++) {
        if (this.transitions[i].state.progress >= 0.9999) {
          currentIdx = this.transitions[i].toIdx;
        }
      }
      const cur = this.scenes[currentIdx];
      cur.update(time, dtMs, aspect, pixelHeight, this.isTouch, this.smooth0, this.smooth1);

      this.renderer.setRenderTarget(this.rtA);
      this.renderer.clear();
      this.renderer.render(cur.scene, cur.rig.camera);

      sceneTex = this.rtA.texture;
      vignette = cur.vignette;
    }

    // Update text block timelines from camera path
    for (let i = 0; i < this.textDrivers.length; i++) {
      const td = this.textDrivers[i];
      if (td.sectionIndex === 0 && !this.sec1TextFollowsScroll) {
        continue;
      }
      const cam = this.scenes[td.sectionIndex].camPath;
      const s = td.markerTime;
      const f =
        mapClamp(cam, s - td.inDur, s, 0, 0.5) +
        mapClamp(cam, s + td.visibleDur, s + td.outDur + td.visibleDur, 0, 0.5);
      td.tl.progress(f);
    }

    // Final composite pass to screen
    this.finalMat.uniforms.uScene.value = sceneTex;
    this.finalMat.uniforms.uVelocity.value = this.fluid.texture;
    this.finalMat.uniforms.uVignette.value = vignette;
    this.finalMat.uniforms.uTime.value = time;

    this.postMesh.material = this.finalMat;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);
  }

  public scrollToSection(target: 'sky' | 'birds' | 'journey'): void {
    if (this.disposed || !this.lenis) return;
    document.documentElement.classList.remove('scroll-locked');
    this.lenis.start();
    this.sec1TextFollowsScroll = true;

    let y = 0;
    if (target === 'sky') {
      y = 0;
    } else if (target === 'birds') {
      y = this.refs.sections[1].offsetTop;
    } else if (target === 'journey') {
      y = this.refs.sections[3].offsetTop + window.innerHeight;
    }

    this.lenis.scrollTo(y, { duration: 2.5 });
  }

  public dispose(): void {
    this.disposed = true;
    window.clearTimeout(this.frameTimer);
    if (this.rafTickerFn) {
      gsap.ticker.remove(this.rafTickerFn);
    }
    this.loaderTl?.kill();
    this.introTl?.kill();
    this.promptTween?.kill();
    this.sectionTimelines.forEach((tl) => tl.kill());
    this.transitions.forEach((t) => {
      t.tl.kill();
      t.material.dispose();
    });
    this.textDrivers.forEach((d) => d.tl.kill());
    ScrollTrigger.getAll().forEach((st) => st.kill());

    window.removeEventListener('resize', this.handleResizeBound);
    window.removeEventListener('pointermove', this.handlePointerMoveBound);
    window.removeEventListener('pointerdown', this.handlePointerDownBound);
    window.removeEventListener('pointerup', this.handlePointerUpBound);
    window.removeEventListener('pointercancel', this.handlePointerUpBound);

    this.scenes.forEach((s) => s.dispose());
    this.assets?.sky.dispose();
    this.assets?.moon.dispose();
    this.assets?.dawn.dispose();
    this.assets?.crystals.dispose();
    this.assets?.gooseVortex.geometry.dispose();
    this.assets?.gooseLow.geometry.dispose();
    this.assets?.bunting.geometry.dispose();
    this.assets?.owl.geometry.dispose();
    this.assets?.gooseVortex.map?.dispose();
    this.assets?.gooseLow.map?.dispose();
    this.assets?.bunting.map?.dispose();
    this.assets?.owl.map?.dispose();

    this.fluid?.dispose();
    this.rtA?.dispose();
    this.rtB?.dispose();
    this.rtComp?.dispose();
    this.postGeo.dispose();
    this.finalMat?.dispose();
    this.lenis?.destroy();

    if (this.renderer) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLostBound);
      this.renderer.domElement.removeEventListener(
        'webglcontextrestored',
        this.handleContextRestoredBound,
      );
      this.renderer.dispose();
    }
    document.documentElement.classList.remove('scroll-locked');
  }
}
