import { useCallback, useEffect, useRef, useState } from 'react';
import { WindAudio } from './engine/audio';
import { NorthlineEngine } from './engine/NorthlineEngine';

type NavTarget = 'sky' | 'birds' | 'journey';

export default function App() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const audioRef = useRef<WindAudio | null>(null);
  const engineRef = useRef<NorthlineEngine | null>(null);

  // DOM refs
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const loaderRef = useRef<HTMLDivElement>(null);
  const loaderRingRef = useRef<HTMLDivElement>(null);
  const loaderArcRef = useRef<SVGCircleElement>(null);
  const loaderPctRef = useRef<HTMLSpanElement>(null);
  const scrollPromptRef = useRef<HTMLDivElement>(null);

  const layer1Ref = useRef<HTMLDivElement>(null);
  const layer2Ref = useRef<HTMLDivElement>(null);
  const layer3Ref = useRef<HTMLDivElement>(null);
  const layer4Ref = useRef<HTMLDivElement>(null);

  const sec1Ref = useRef<HTMLElement>(null);
  const sec2Ref = useRef<HTMLElement>(null);
  const sec3Ref = useRef<HTMLElement>(null);
  const sec4Ref = useRef<HTMLElement>(null);

  const b1LandingRef = useRef<HTMLDivElement>(null);
  const b1IntroRef = useRef<HTMLDivElement>(null);
  const b2ProjectRef = useRef<HTMLDivElement>(null);
  const b2FlywaysRef = useRef<HTMLDivElement>(null);
  const b3CaptureRef = useRef<HTMLDivElement>(null);
  const b3CrystalsRef = useRef<HTMLDivElement>(null);
  const b4FormationRef = useRef<HTMLDivElement>(null);
  const b4CloseRef = useRef<HTMLDivElement>(null);

  const magAnchorRef = useRef<HTMLDivElement>(null);
  const magCrossRef = useRef<SVGGElement>(null);
  const magRing1Ref = useRef<SVGGElement>(null);
  const magRing2Ref = useRef<SVGGElement>(null);
  const magLabelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const audio = new WindAudio();
    audioRef.current = audio;

    if (
      !canvasMountRef.current ||
      !loaderRef.current ||
      !loaderRingRef.current ||
      !loaderArcRef.current ||
      !loaderPctRef.current ||
      !scrollPromptRef.current ||
      !layer1Ref.current ||
      !layer2Ref.current ||
      !layer3Ref.current ||
      !layer4Ref.current ||
      !sec1Ref.current ||
      !sec2Ref.current ||
      !sec3Ref.current ||
      !sec4Ref.current ||
      !b1LandingRef.current ||
      !b1IntroRef.current ||
      !b2ProjectRef.current ||
      !b2FlywaysRef.current ||
      !b3CaptureRef.current ||
      !b3CrystalsRef.current ||
      !b4FormationRef.current ||
      !b4CloseRef.current ||
      !magAnchorRef.current ||
      !magCrossRef.current ||
      !magRing1Ref.current ||
      !magRing2Ref.current ||
      !magLabelRef.current
    ) {
      return;
    }

    const engine = new NorthlineEngine(
      {
        canvasMount: canvasMountRef.current,
        loaderEl: loaderRef.current,
        loaderRingEl: loaderRingRef.current,
        loaderArcEl: loaderArcRef.current,
        loaderPctEl: loaderPctRef.current,
        scrollPromptEl: scrollPromptRef.current,
        layers: [layer1Ref.current, layer2Ref.current, layer3Ref.current, layer4Ref.current],
        sections: [sec1Ref.current, sec2Ref.current, sec3Ref.current, sec4Ref.current],
        b1Landing: b1LandingRef.current,
        b1Intro: b1IntroRef.current,
        b2Project: b2ProjectRef.current,
        b2Flyways: b2FlywaysRef.current,
        b3Capture: b3CaptureRef.current,
        b3Crystals: b3CrystalsRef.current,
        b4Formation: b4FormationRef.current,
        b4Close: b4CloseRef.current,
        magAnchor: magAnchorRef.current,
        magCross: magCrossRef.current,
        magRing1: magRing1Ref.current,
        magRing2: magRing2Ref.current,
        magLabel: magLabelRef.current,
      },
      (msg) => setWebglError(msg),
    );
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
      audio.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && menuOpen) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const handleEnableAudioFromLoader = useCallback(() => {
    if (!audioRef.current) return;
    if (!audioRef.current.isPlaying()) {
      const playing = audioRef.current.enable();
      setSoundOn(playing);
    }
  }, []);

  const handleToggleSound = useCallback(() => {
    if (!audioRef.current) return;
    const playing = audioRef.current.toggle();
    setSoundOn(playing);
  }, []);

  const handleNav = useCallback((target: NavTarget) => {
    setMenuOpen(false);
    engineRef.current?.scrollToSection(target);
  }, []);

  return (
    <>
      {webglError && (
        <div className="nl-fallback" role="alert">
          <h1 className="nl-h1">Northline Migration</h1>
          <p className="nl-p nl-p--center">{webglError}</p>
          <p className="nl-close-credit">Made by AM Marktech</p>
        </div>
      )}

      {/* 1. Loader */}
      <div
        ref={loaderRef}
        className="nl-loader"
        onClick={handleEnableAudioFromLoader}
        role="button"
        tabIndex={0}
        aria-label="Loading Northline Migration. Click anywhere to enable wind audio."
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            handleEnableAudioFromLoader();
          }
        }}
      >
        <div ref={loaderRingRef} className="nl-loader-ring">
          <svg className="nl-loader-svg" viewBox="0 0 100 100" aria-hidden="true">
            <circle className="nl-loader-track" cx="50" cy="50" r="48" />
            <circle ref={loaderArcRef} className="nl-loader-arc" cx="50" cy="50" r="48" />
          </svg>
          <span ref={loaderPctRef} className="nl-loader-pct">
            0
          </span>
        </div>
        <span className="nl-loader-audio-hint">
          {soundOn ? 'Audio enabled' : 'Click anywhere to enable audio'}
        </span>
        <span className="nl-loader-credit">Made by AM Marktech</span>
      </div>

      {/* 2. Fixed full-screen WebGL Canvas */}
      <div ref={canvasMountRef} className="nl-canvas-wrap" aria-hidden="true" />

      {/* 3. Fixed Header Frame */}
      <header className="nl-header">
        <a
          href="#sky"
          className="nl-logo"
          onClick={(e) => {
            e.preventDefault();
            handleNav('sky');
          }}
        >
          {/* Feather outline SVG: leaf shape with central quill and three barbs */}
          <svg
            className="nl-logo-icon"
            viewBox="0 0 24 38"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <path
              d="M12 2C18.5 7.5 21 15.8 18.4 23.2C16.7 27.9 14.1 30.2 12 31.4C9.9 30.2 7.3 27.9 5.6 23.2C3 15.8 5.5 7.5 12 2Z"
              stroke="#eeeff2"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M12 3.5V36.5"
              stroke="#eeeff2"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
            <path
              d="M12 12L17.4 8.6M12 18.2L18.4 14.4M12 24.4L6.1 20.6"
              stroke="#eeeff2"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
          <span className="nl-logo-wordmark">
            <span>NORTHLINE</span>
            <span>MIGRATION</span>
          </span>
        </a>

        <div className="nl-hairline" aria-hidden="true" />

        <nav className="nl-nav" aria-label="Primary navigation">
          <a
            href="#sky"
            className="nl-nav-link"
            onClick={(e) => {
              e.preventDefault();
              handleNav('sky');
            }}
          >
            The Sky
          </a>
          <a
            href="#birds"
            className="nl-nav-link"
            onClick={(e) => {
              e.preventDefault();
              handleNav('birds');
            }}
          >
            The Birds
          </a>
          <a
            href="#journey"
            className="nl-nav-link"
            onClick={(e) => {
              e.preventDefault();
              handleNav('journey');
            }}
          >
            The Journey
          </a>
        </nav>

        <button
          type="button"
          className="nl-menu-btn"
          aria-label="Open menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          <span className="nl-menu-line" />
          <span className="nl-menu-line" />
          <span className="nl-menu-line" />
        </button>

        <span className="nl-corner-credit">Made by AM Marktech</span>

        <button
          type="button"
          className={`nl-sound-btn ${soundOn ? 'is-playing' : ''}`}
          aria-label={soundOn ? 'Mute wind audio' : 'Enable wind audio'}
          aria-pressed={soundOn}
          onClick={handleToggleSound}
        >
          <span className="nl-sound-bar" />
          <span className="nl-sound-bar" />
          <span className="nl-sound-bar" />
          <span className="nl-sound-bar" />
        </button>
      </header>

      {/* Full-screen menu panel */}
      <div
        className={`nl-menu-panel ${menuOpen ? 'is-open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Navigation menu"
        aria-hidden={!menuOpen}
      >
        <button
          type="button"
          className="nl-menu-close"
          aria-label="Close menu"
          onClick={() => setMenuOpen(false)}
        >
          ✕
        </button>
        <a
          href="#sky"
          className="nl-menu-panel-link"
          onClick={(e) => {
            e.preventDefault();
            handleNav('sky');
          }}
        >
          The Sky
        </a>
        <a
          href="#birds"
          className="nl-menu-panel-link"
          onClick={(e) => {
            e.preventDefault();
            handleNav('birds');
          }}
        >
          The Birds
        </a>
        <a
          href="#journey"
          className="nl-menu-panel-link"
          onClick={(e) => {
            e.preventDefault();
            handleNav('journey');
          }}
        >
          The Journey
        </a>
        <span className="nl-menu-credit">Made by AM Marktech</span>
      </div>

      {/* 4. Scroll prompt */}
      <div ref={scrollPromptRef} className="nl-scroll-prompt" aria-hidden="true">
        <span className="nl-scroll-prompt-text">Scroll to explore</span>
        <span className="nl-scroll-prompt-line" />
      </div>

      {/* 5. Four fixed UI layers */}
      {/* Layer 1 — The Vortex */}
      <div ref={layer1Ref} className="nl-layer is-first">
        <div ref={b1LandingRef} className="nl-block nl-block--landing">
          <div className="nl-block-inner">
            <span className="nl-kicker">Follow the great migration</span>
            <h1 className="nl-h1 nl-h1--landing">
              <span className="l">
                <span>Ten thousand miles</span>
              </span>
              <span className="l">
                <span>on white wings</span>
              </span>
            </h1>
          </div>
        </div>

        <div ref={b1IntroRef} className="nl-block nl-block--intro">
          <div className="nl-block-inner">
            <p className="nl-intro-copy">
              Every autumn the snow geese leave the Arctic and fly south in flocks so large they
              turn the sky white.
            </p>
          </div>
        </div>
      </div>

      {/* Layer 2 — The Moon */}
      <div ref={layer2Ref} className="nl-layer">
        <div ref={b2ProjectRef} className="nl-block nl-block--center">
          <div className="nl-block-inner">
            <h2 className="nl-h1" data-title="">
              <span className="l">
                <span>Introducing</span>
              </span>
              <span className="l">
                <span>Northline Migration</span>
              </span>
            </h2>
            <p className="nl-subtitle" data-subtitle="">
              <span className="l">
                <span>Tracking the great flyways</span>
              </span>
            </p>
            <p className="nl-p nl-p--center" data-text="">
              <span className="l">
                <span>A five-year study that follows the snow geese</span>
              </span>
              <span className="l">
                <span>from the Arctic tundra to the southern lakes,</span>
              </span>
              <span className="l">
                <span>one flock at a time.</span>
              </span>
            </p>
            <div className="nl-btn-row" data-btn="">
              <button
                type="button"
                className="nl-pill-btn"
                onClick={() => handleNav('journey')}
              >
                The Journey
              </button>
            </div>
          </div>
        </div>

        <div ref={b2FlywaysRef} className="nl-block nl-block--left">
          <div className="nl-block-inner">
            <h2 className="nl-h1" data-title="">
              <span className="l">
                <span>We will follow</span>
              </span>
              <span className="l">
                <span>three flyways</span>
              </span>
            </h2>
            <p className="nl-p" data-text="">
              <span className="l">
                <span>From the Arctic coast to the southern wetlands,</span>
              </span>
              <span className="l">
                <span>small tags will map every stop the flocks make</span>
              </span>
              <span className="l">
                <span>on their way south.</span>
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Layer 3 — Frozen Dawn */}
      <div ref={layer3Ref} className="nl-layer">
        <div ref={b3CaptureRef} className="nl-block nl-block--top">
          <div className="nl-block-inner">
            <h2 className="nl-h1" data-title="">
              <span className="l">
                <span>What the ice</span>
              </span>
              <span className="l">
                <span>remembers</span>
              </span>
            </h2>
          </div>
        </div>

        <div ref={b3CrystalsRef} className="nl-block nl-block--right-ice">
          <div className="nl-block-inner">
            <h2 className="nl-h1" data-title="">
              <span className="l">
                <span>It starts with</span>
              </span>
              <span className="l">
                <span>ice crystals</span>
              </span>
            </h2>
            <p className="nl-p" data-text="">
              <span className="l">
                <span>Each winter the lake freezes in thin layers.</span>
              </span>
              <span className="l">
                <span>The crystals hold a record of the cold, and of</span>
              </span>
              <span className="l">
                <span>the open water the geese depend on.</span>
              </span>
            </p>
          </div>
        </div>

        {/* Magnifier 0x0 anchor */}
        <div ref={magAnchorRef} className="nl-mag-anchor" aria-hidden="true">
          <div className="nl-mag-box">
            <svg className="nl-mag-svg" viewBox="0 0 300 300" fill="none">
              <g ref={magCrossRef} stroke="#eeeff2" strokeWidth="1">
                <line x1="150" y1="118" x2="150" y2="132" />
                <line x1="150" y1="168" x2="150" y2="182" />
                <line x1="118" y1="150" x2="132" y2="150" />
                <line x1="168" y1="150" x2="182" y2="150" />
              </g>
              <g ref={magRing1Ref}>
                <circle
                  cx="150"
                  cy="150"
                  r="149"
                  stroke="#eeeff2"
                  strokeWidth="1"
                  strokeDasharray="460 20 2 20"
                />
              </g>
              <g ref={magRing2Ref}>
                <circle
                  cx="150"
                  cy="150"
                  r="138"
                  stroke="#eeeff2"
                  strokeWidth="0.7"
                  strokeOpacity="0.6"
                  strokeDasharray="2 6"
                />
              </g>
            </svg>

            <div ref={magLabelRef} className="nl-mag-label">
              <span className="nl-mag-dot" />
              <span>
                <span>Ice crystals</span>
                <span className="nl-mag-sub">200x zoom</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Layer 4 — The Creature Pass */}
      <div ref={layer4Ref} className="nl-layer">
        <div ref={b4FormationRef} className="nl-block nl-block--right">
          <div className="nl-block-inner">
            <h2 className="nl-h1" data-title="">
              <span className="l">
                <span>Geese fly in</span>
              </span>
              <span className="l">
                <span>perfect formation</span>
              </span>
            </h2>
            <p className="nl-p" data-text="">
              <span className="l">
                <span>Flying in a V saves each bird energy.</span>
              </span>
              <span className="l">
                <span>They take turns at the front, so the whole flock</span>
              </span>
              <span className="l">
                <span>can cover a thousand miles in a day.</span>
              </span>
            </p>
          </div>
        </div>

        <div ref={b4CloseRef} className="nl-block nl-block--close">
          <div className="nl-block-inner">
            <h2 className="nl-h1" data-title="">
              <span className="l">
                <span>Follow the migration</span>
              </span>
              <span className="l">
                <span>with us</span>
              </span>
            </h2>
            <div className="nl-btn-row" data-btns="">
              <button
                type="button"
                className="nl-pill-btn"
                onClick={() => handleNav('sky')}
              >
                The Sky
              </button>
              <button
                type="button"
                className="nl-pill-btn"
                onClick={() => handleNav('birds')}
              >
                The Birds
              </button>
              <button
                type="button"
                className="nl-pill-btn"
                onClick={() => handleNav('journey')}
              >
                The Journey
              </button>
            </div>
            <p className="nl-close-credit" data-credit="">
              Made by AM Marktech
            </p>
          </div>
        </div>
      </div>

      {/* 6. Empty scroll sections (2600vh total) */}
      <main className="nl-sections" aria-label="Scroll distance containers">
        <section ref={sec1Ref} id="sky" className="nl-sec-1" aria-label="The Sky" />
        <section ref={sec2Ref} id="birds" className="nl-sec-2" aria-label="The Birds" />
        <section ref={sec3Ref} className="nl-sec-3" aria-label="Frozen Dawn" />
        <section ref={sec4Ref} id="journey" className="nl-sec-4" aria-label="The Journey" />
      </main>
    </>
  );
}
