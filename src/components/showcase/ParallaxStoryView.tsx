import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { Language } from '../../utils/themeAndI18n.ts';
import type { ActiveStage } from '../HeaderBar';
import './parallaxStory.css';

export interface ParallaxStoryViewProps {
  lang: Language;
  onToggleLanguage: () => void;
  onEnterStage: (stage: Exclude<ActiveStage, 'story'>) => void;
}

interface WipeBoundary {
  start: number;
  end: number;
  mode: 'rise-up' | 'carriage-rtl' | 'carriage-ltr';
}

const WIPE_SEAMS: readonly WipeBoundary[] = [
  { start: 0.16, end: 0.22, mode: 'rise-up' },
  { start: 0.38, end: 0.44, mode: 'carriage-rtl' },
  { start: 0.60, end: 0.66, mode: 'carriage-ltr' },
  { start: 0.80, end: 0.86, mode: 'rise-up' },
];

const CHAPTER_SPANS: readonly [number, number][] = [
  [0.0, 0.22],
  [0.16, 0.44],
  [0.38, 0.66],
  [0.60, 0.86],
  [0.80, 1.0],
];

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function applyAsymmetricClamp(
  anchor: string | undefined,
  tx: number,
  ty: number
): [number, number] {
  let cx = tx;
  let cy = ty;
  if (anchor === 'right') cx = Math.max(0, cx);
  else if (anchor === 'left') cx = Math.min(0, cx);
  else if (anchor === 'top') cy = Math.min(0, cy);
  else if (anchor === 'bottom') cy = Math.max(0, cy);
  else if (anchor === 'bottom-right') {
    cx = Math.max(0, cx);
    cy = Math.max(0, cy);
  } else if (anchor === 'frame') {
    cx = Math.max(-14, Math.min(14, cx));
    cy = Math.max(-12, Math.min(12, cy));
  }
  return [cx, cy];
}

function waitForImages(imgs: HTMLImageElement[], timeoutMs = 2400): Promise<void> {
  return new Promise((resolve) => {
    const pending = imgs.filter((img) => !(img.complete && img.naturalWidth > 0));
    if (pending.length === 0) {
      resolve();
      return;
    }
    let remaining = pending.length;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    const onOne = () => {
      remaining -= 1;
      if (remaining <= 0) {
        window.clearTimeout(timer);
        finish();
      }
    };
    pending.forEach((img) => {
      img.addEventListener('load', onOne, { once: true });
      img.addEventListener('error', onOne, { once: true });
    });
  });
}

export const ParallaxStoryView: React.FC<ParallaxStoryViewProps> = ({
  lang,
  onToggleLanguage,
  onEnterStage,
}) => {
  const zh = lang === 'zh';
  const scrollRootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const coverTitleRef = useRef<HTMLDivElement | null>(null);
  const wipeSpineRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const root = scrollRootRef.current;
    if (!root) return;

    const params = new URLSearchParams(window.location.search);
    const queryP = params.get('p');
    const screenshotMode = params.get('screenshot') === '1';
    const reducedMotion =
      params.get('reducedMotion') === '1' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches;

    if (screenshotMode) {
      setReady(true);
    }

    const scenes = Array.from(root.querySelectorAll<HTMLElement>('.ojt-story-scene'));

    let pointerX = 0;
    let pointerY = 0;
    let smoothPX = 0;
    let smoothPY = 0;
    let currentP = queryP !== null ? clamp01(Number(queryP) || 0) : 0;
    let cancelled = false;
    let rafId = 0;
    let shotRaf1 = 0;
    let shotRaf2 = 0;

    const computeScrollP = (): number => {
      if (queryP !== null) return clamp01(Number(queryP) || 0);
      const maxScroll = Math.max(1, root.scrollHeight - root.clientHeight);
      return clamp01(root.scrollTop / maxScroll);
    };

    const renderFrame = (p: number) => {
      const header = headerRef.current;
      const showHeader = p > 0.025;
      if (header) {
        header.classList.toggle('is-visible', showHeader);
        header.setAttribute('aria-hidden', showHeader ? 'false' : 'true');
        if (showHeader) header.removeAttribute('inert');
        else header.setAttribute('inert', '');
      }

      const stageRect = stageRef.current?.getBoundingClientRect();
      const frameRect = frameRef.current?.getBoundingClientRect();
      const frameOffsetX =
        stageRect && frameRect ? frameRect.left - stageRect.left : 0;
      const frameWidth =
        frameRect && frameRect.width > 0 ? frameRect.width : window.innerWidth;

      let activeSpineX: number | null = null;
      for (let s = 0; s < WIPE_SEAMS.length; s += 1) {
        const seam = WIPE_SEAMS[s];
        if (p > seam.start && p < seam.end) {
          const w = smoothstep(seam.start, seam.end, p);
          if (seam.mode === 'carriage-rtl') {
            activeSpineX = frameOffsetX + (1 - w) * frameWidth - 24;
          } else if (seam.mode === 'carriage-ltr') {
            activeSpineX = frameOffsetX + w * frameWidth - 24;
          }
        }
      }
      const wipeSpine = wipeSpineRef.current;
      if (wipeSpine) {
        if (activeSpineX !== null) {
          wipeSpine.style.visibility = 'visible';
          wipeSpine.style.transform = `translate3d(${activeSpineX.toFixed(1)}px, 0, 0)`;
        } else {
          wipeSpine.style.visibility = 'hidden';
        }
      }

      scenes.forEach((sceneEl, idx) => {
        const [spanStart, spanEnd] = CHAPTER_SPANS[idx];
        const inSeam = idx > 0 ? WIPE_SEAMS[idx - 1] : null;
        const outSeam = idx < WIPE_SEAMS.length ? WIPE_SEAMS[idx] : null;

        const visible =
          (idx === 0 || (inSeam !== null && p > inSeam.start)) &&
          (idx === scenes.length - 1 || (outSeam !== null && p < outSeam.end));

        const planes = sceneEl.querySelectorAll<HTMLElement>('.ojt-story-plane');
        const copyEl = sceneEl.querySelector<HTMLElement>('.ojt-story-copy');

        if (!visible) {
          sceneEl.classList.remove('is-active');
          sceneEl.style.clipPath = 'none';
          planes.forEach((pl) => {
            pl.style.willChange = 'auto';
            pl.style.filter = 'none';
          });
          return;
        }

        sceneEl.classList.add('is-active');
        sceneEl.style.zIndex = String(10 + idx);

        if (inSeam && p < inSeam.end) {
          const w = smoothstep(inSeam.start, inSeam.end, p);
          const remPct = ((1 - w) * 100).toFixed(2);
          if (inSeam.mode === 'rise-up') {
            sceneEl.style.clipPath = `inset(${remPct}% 0% 0% 0%)`;
          } else if (inSeam.mode === 'carriage-rtl') {
            sceneEl.style.clipPath = `inset(0% 0% 0% ${remPct}%)`;
          } else {
            sceneEl.style.clipPath = `inset(0% ${remPct}% 0% 0%)`;
          }
        } else {
          sceneEl.style.clipPath = 'none';
        }

        if (copyEl) {
          const inCopy = idx === 0 ? 1 : smoothstep(spanStart + 0.035, spanStart + 0.075, p);
          const outCopy =
            idx === scenes.length - 1 ? 1 : 1 - smoothstep(spanEnd - 0.075, spanEnd - 0.025, p);
          const copyAlpha = clamp01(Math.min(inCopy, outCopy));
          copyEl.style.opacity = copyAlpha.toFixed(3);
          copyEl.style.pointerEvents = copyAlpha > 0.25 ? 'auto' : 'none';
        }

        const localT = clamp01((p - spanStart) / Math.max(1e-5, spanEnd - spanStart));
        const centered = localT - 0.5;

        planes.forEach((plane) => {
          if (reducedMotion) {
            plane.style.transform = 'none';
            plane.style.filter = 'none';
            plane.style.willChange = 'auto';
            return;
          }
          plane.style.willChange = 'transform';
          const depth = Number(plane.dataset.depth ?? '1');
          const anchor = plane.dataset.anchor;
          const panX = Number(plane.dataset.panX ?? '0');
          const panY = Number(plane.dataset.panY ?? '0');

          const rawScrollY = -centered * 46 * depth + panY * centered;
          const rawScrollX = panX * centered;
          const ptrSign = depth >= 2.2 ? -1 : 1;
          const ptrX = smoothPX * 11 * (depth - 0.6) * ptrSign;
          const ptrY = smoothPY * 7 * (depth - 0.6) * ptrSign;

          const [tx, ty] = applyAsymmetricClamp(anchor, rawScrollX + ptrX, rawScrollY + ptrY);
          const baseScale = depth <= 1.05 ? 1.12 : 1.04;
          const zoomScale = baseScale + localT * 0.035 * depth;

          plane.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${zoomScale.toFixed(4)})`;

          if (depth >= 2.5 && localT > 0.78 && idx < scenes.length - 1) {
            const blurPx = ((localT - 0.78) / 0.22) * 3.0;
            plane.style.filter = blurPx > 0.15 ? `blur(${blurPx.toFixed(2)}px)` : 'none';
          } else {
            plane.style.filter = 'none';
          }
        });

        const coverTitle = coverTitleRef.current;
        if (idx === 0 && coverTitle) {
          if (reducedMotion) {
            coverTitle.style.transform = 'none';
            coverTitle.style.opacity = '1';
          } else {
            const titleDriftY = -localT * 88;
            const titleAlpha = 1 - smoothstep(0.45, 0.88, localT);
            coverTitle.style.transform = `translate3d(${(smoothPX * 6).toFixed(2)}px, ${titleDriftY.toFixed(2)}px, 0)`;
            coverTitle.style.opacity = titleAlpha.toFixed(4);
          }
        }
      });
    };

    const beat0Imgs = Array.from(
      root.querySelectorAll<HTMLImageElement>('img.ojt-story-plate[data-beat0="1"]')
    );
    const offscreenImgs = Array.from(
      root.querySelectorAll<HTMLImageElement>('img.ojt-story-plate:not([data-beat0="1"])')
    );

    if (screenshotMode) {
      const allImgs = Array.from(root.querySelectorAll<HTMLImageElement>('img.ojt-story-plate'));
      renderFrame(currentP);
      void Promise.all([
        waitForImages(allImgs, 4000),
        document.fonts ? document.fonts.ready : Promise.resolve(),
      ]).then(() => {
        if (cancelled) return;
        renderFrame(currentP);
        shotRaf1 = requestAnimationFrame(() => {
          if (cancelled) return;
          shotRaf2 = requestAnimationFrame(() => {
            if (cancelled) return;
            document.body.dataset.storyReady = '1';
          });
        });
      });
      return () => {
        cancelled = true;
        if (shotRaf1) cancelAnimationFrame(shotRaf1);
        if (shotRaf2) cancelAnimationFrame(shotRaf2);
        delete document.body.dataset.storyReady;
      };
    }

    const loop = () => {
      rafId = 0;
      if (cancelled) return;
      const targetP = computeScrollP();
      currentP = reducedMotion ? targetP : currentP + (targetP - currentP) * 0.16;
      if (Math.abs(targetP - currentP) < 0.0002) currentP = targetP;

      if (reducedMotion || coarsePointer) {
        smoothPX = 0;
        smoothPY = 0;
      } else {
        smoothPX += (pointerX - smoothPX) * 0.1;
        smoothPY += (pointerY - smoothPY) * 0.1;
        if (Math.abs(pointerX - smoothPX) < 0.001) smoothPX = pointerX;
        if (Math.abs(pointerY - smoothPY) < 0.001) smoothPY = pointerY;
      }

      renderFrame(currentP);

      const stillMoving =
        currentP !== targetP ||
        smoothPX !== pointerX ||
        smoothPY !== pointerY;
      if (stillMoving) {
        rafId = requestAnimationFrame(loop);
      }
    };

    const scheduleLoop = () => {
      if (cancelled || rafId !== 0) return;
      rafId = requestAnimationFrame(loop);
    };

    const onPointerMove = (e: PointerEvent) => {
      pointerX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      pointerY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      scheduleLoop();
    };

    root.addEventListener('scroll', scheduleLoop, { passive: true });
    window.addEventListener('resize', scheduleLoop, { passive: true });
    if (!reducedMotion && !coarsePointer) {
      window.addEventListener('pointermove', onPointerMove, { passive: true });
    }

    void waitForImages(beat0Imgs, 2200).then(() => {
      if (cancelled) return;
      setReady(true);
      offscreenImgs.forEach((img) => {
        if (typeof img.decode === 'function') {
          void img.decode().catch(() => {});
        }
      });
    });

    currentP = computeScrollP();
    renderFrame(currentP);

    return () => {
      cancelled = true;
      if (rafId !== 0) cancelAnimationFrame(rafId);
      if (shotRaf1) cancelAnimationFrame(shotRaf1);
      if (shotRaf2) cancelAnimationFrame(shotRaf2);
      root.removeEventListener('scroll', scheduleLoop);
      window.removeEventListener('resize', scheduleLoop);
      window.removeEventListener('pointermove', onPointerMove);
      delete document.body.dataset.storyReady;
    };
  }, []);

  const scrollToTop = () => {
    scrollRootRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div
      ref={scrollRootRef}
      className="ojt-story-root"
      aria-label={zh ? 'OpenJetTwin 2.5D 压电喷印物理导览' : 'OpenJetTwin 2.5D Piezo Inkjet Physics Story'}
    >
      <div className={`ojt-story-loader ${ready ? 'is-ready' : ''}`} aria-hidden="true">
        <div className="ojt-story-loader-mark">OpenJetTwin</div>
      </div>

      {/* Bar-free corner header: hidden at p = 0, revealed cleanly on scroll */}
      <header ref={headerRef} className="ojt-story-header" aria-hidden="true">
        <button type="button" onClick={scrollToTop} className="ojt-story-brand">
          <svg width="20" height="20" viewBox="0 0 128 128" fill="none" aria-hidden="true">
            <rect width="128" height="128" rx="26" fill="#4cc3d9" />
            <circle cx="94" cy="36" r="7.5" fill="#0a0d12" fillOpacity="0.88" />
            <path
              d="M24 76L55 42L73 61L81 53L104 78"
              stroke="#0a0d12"
              strokeWidth="9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M24 95C36 95 42 86 54 86C66 86 73 96 85 96C94 96 99 91 104 88"
              stroke="#0a0d12"
              strokeOpacity="0.58"
              strokeWidth="8.5"
              strokeLinecap="round"
            />
          </svg>
          <span>OpenJetTwin</span>
        </button>

        <div className="ojt-story-actions">
          <button
            type="button"
            onClick={onToggleLanguage}
            className="ojt-story-btn ojt-story-btn-ghost"
          >
            {zh ? 'EN' : '中'}
          </button>
          <button
            type="button"
            onClick={() => dialogRef.current?.showModal()}
            className="ojt-story-btn ojt-story-btn-ghost"
          >
            {zh ? '物理方程' : 'Equations'}
          </button>
          <button
            type="button"
            onClick={() => onEnterStage('leveling')}
            className="ojt-story-btn ojt-story-btn-ghost"
          >
            {zh ? '铺展与并合' : 'Spread & Coalesce'}
          </button>
          <button
            type="button"
            onClick={() => onEnterStage('jetting')}
            className="ojt-story-btn ojt-story-btn-solid"
          >
            <span>{zh ? '进入仿真工作台' : 'Launch Twin'}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <div ref={stageRef} className="ojt-story-stage">
        <div ref={frameRef} className="ojt-story-frame-169">
          {/* SCENE 0: OPENING COVER */}
          <section className="ojt-story-scene" data-scene="0" aria-label="Opening Cover">
            <div className="ojt-story-plane ojt-story-z-scene" data-depth="1.0" data-pan-y="-14">
              <img src="./showcase/s0-scene.webp" alt="" className="ojt-story-plate" data-beat0="1" />
            </div>

            <div ref={coverTitleRef} className="ojt-story-cover-title-layer">
              <h1 className="ojt-story-wordmark">OpenJetTwin</h1>
            </div>

            <div className="ojt-story-plane ojt-story-z-mid" data-depth="1.75" data-anchor="top">
              <img src="./showcase/s0-mid.webp" alt="" className="ojt-story-plate" data-beat0="1" />
            </div>

            <div className="ojt-story-plane ojt-story-z-near" data-depth="2.65" data-anchor="frame">
              <img src="./showcase/s0-near.webp" alt="" className="ojt-story-plate" data-beat0="1" />
            </div>

            <div className="ojt-story-copy ojt-story-copy-cover">
              <p className="ojt-story-lead">
                {zh
                  ? '从压电声腔微秒脉冲到液滴铺展并合、纳米薄膜流平的耦合数字孪生，向下滚动探索四重物理尺度，或直接进入实时仿真台。'
                  : 'A coupled piezoelectric inkjet digital twin from microsecond cavity pulses to droplet coalescence and nanometer leveling. Scroll to explore or enter the live workbench.'}
              </p>
              <div className="ojt-story-cta-row">
                <button
                  type="button"
                  onClick={() => onEnterStage('jetting')}
                  className="ojt-story-cta-primary"
                >
                  <span>{zh ? '打开实时 3D 仿真工作台' : 'Open live 3D workbench'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onEnterStage('leveling')}
                  className="ojt-story-cta-secondary"
                >
                  {zh ? '直达铺展与并合流平' : 'Spread & coalesce stage'}
                </button>
              </div>
              <div className="ojt-story-stage-links">
                <button
                  type="button"
                  onClick={() => onEnterStage('plan')}
                  className="ojt-story-link-quiet"
                >
                  {zh ? '多趟点阵方案' : 'Multi-pass print plan'}
                </button>
                <span aria-hidden="true" style={{ color: 'rgba(242,244,247,0.28)' }}>·</span>
                <button
                  type="button"
                  onClick={() => onEnterStage('overview')}
                  className="ojt-story-link-quiet"
                >
                  {zh ? '出版级科研图谱' : 'Research visuals studio'}
                </button>
              </div>
            </div>
          </section>

          {/* SCENE 1: PIEZO CAVITY ACOUSTICS */}
          <section className="ojt-story-scene" data-scene="1" aria-label="Piezoelectric Cavity Acoustics">
            <div className="ojt-story-plane ojt-story-z-scene" data-depth="1.0" data-pan-x="16">
              <img src="./showcase/s1-scene.webp" alt="" className="ojt-story-plate" />
            </div>

            <div className="ojt-story-plane ojt-story-z-mid" data-depth="1.8" data-anchor="bottom-right">
              <img src="./showcase/s1-mid.webp" alt="" className="ojt-story-plate" />
            </div>

            <div className="ojt-story-plane ojt-story-z-near" data-depth="2.7" data-anchor="right">
              <img src="./showcase/near-rail-right.webp" alt="" className="ojt-story-plate" />
            </div>

            <div className="ojt-story-copy ojt-story-copy-left">
              <h2 className="ojt-story-heading">
                {zh
                  ? '半波谐振驱动，锁住单一稳定微滴'
                  : 'Half-wave resonance locks a single clean droplet'}
              </h2>
              <p className="ojt-story-body">
                {zh
                  ? '五段式梯形压电波形精准匹配声腔半波传播时间，在推墨与尾抑制之间消弭残余振荡，实时求解无量纲判据，避开卫星滴与高黏阻滞区。'
                  : 'Five-phase trapezoidal waveforms match cavity half-wave transit time, damping residual ringing between push and tail brake while solving dimensionless printability criteria.'}
              </p>
              <button
                type="button"
                onClick={() => onEnterStage('jetting')}
                className="ojt-story-inline-jump"
              >
                <span>{zh ? '调节压电波形与声腔出墨' : 'Tune waveform & cavity acoustics'}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </section>

          {/* SCENE 2: STANDOFF BALLISTICS */}
          <section className="ojt-story-scene" data-scene="2" aria-label="Standoff Ballistics">
            <div className="ojt-story-plane ojt-story-z-scene" data-depth="1.0" data-pan-x="-18">
              <img src="./showcase/s2-scene.webp" alt="" className="ojt-story-plate" />
            </div>

            <div className="ojt-story-plane ojt-story-z-mid" data-depth="1.85">
              <img src="./showcase/s2-mid.webp" alt="" className="ojt-story-plate" />
            </div>

            <div className="ojt-story-plane ojt-story-z-near" data-depth="2.75" data-anchor="left">
              <img src="./showcase/near-rail-left.webp" alt="" className="ojt-story-plate" />
            </div>

            <div className="ojt-story-copy ojt-story-copy-right">
              <h2 className="ojt-story-heading">
                {zh
                  ? '预判毫米气隙中的空气阻力与偏置'
                  : 'Predict aerodynamic drag across the standoff gap'}
              </h2>
              <p className="ojt-story-body">
                {zh
                  ? '高速扫描下，微滴穿越工作距时会受空气阻力与剪切气流影响而产生着陆滞后。模型显式积分飞行时间、末速衰减与前馈补偿量，收紧落点偏差。'
                  : 'At high carriage speeds, air drag and Couette shear deflect droplets before landing. OpenJetTwin integrates flight time, impact velocity, and feedforward lag compensation.'}
              </p>
              <button
                type="button"
                onClick={() => onEnterStage('jetting')}
                className="ojt-story-inline-jump"
              >
                <span>{zh ? '实验工作距气隙与扫描前馈' : 'Inspect standoff flight & lag'}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </section>

          {/* SCENE 3: MULTI-PASS HEXAGONAL LATTICE */}
          <section className="ojt-story-scene" data-scene="3" aria-label="Multi-Pass Hexagonal Architecture">
            <div className="ojt-story-plane ojt-story-z-scene" data-depth="1.0" data-pan-x="14">
              <img src="./showcase/s3-scene.webp" alt="" className="ojt-story-plate" />
            </div>

            <div className="ojt-story-plane ojt-story-z-mid" data-depth="1.8" data-anchor="bottom-right">
              <img src="./showcase/s3-mid.webp" alt="" className="ojt-story-plate" />
            </div>

            <div className="ojt-story-plane ojt-story-z-near" data-depth="2.7" data-anchor="right">
              <img src="./showcase/near-rail-right.webp" alt="" className="ojt-story-plate" />
            </div>

            <div className="ojt-story-copy ojt-story-copy-left">
              <h2 className="ojt-story-heading">
                {zh
                  ? '多道六方交错与三相串扰隔离'
                  : 'Multi-pass hexagonal lattices with phase isolation'}
              </h2>
              <p className="ojt-story-body">
                {zh
                  ? '将相邻喷孔拆分至独立扫描趟次与 A/B/C 三相时序，消除共享压电壁声学串扰与莫尔条纹，兼顾高密度六方晶格覆盖与单场周期效率。'
                  : 'Splitting adjacent nozzles across staggered passes and A/B/C shared-wall phases eliminates acoustic crosstalk and moire banding without sacrificing areal throughput.'}
              </p>
              <button
                type="button"
                onClick={() => onEnterStage('plan')}
                className="ojt-story-inline-jump"
              >
                <span>{zh ? '配置六方晶格与多趟排程' : 'Configure hexagonal swath plan'}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </section>

          {/* SCENE 4: FINALE - SPREADING, COALESCENCE & 2D SPECTRAL LEVELING */}
          <section className="ojt-story-scene" data-scene="4" aria-label="2D Spectral Orchard Thin-Film Leveling">
            <div className="ojt-story-plane ojt-story-z-scene" data-depth="1.0" data-pan-y="14">
              <img src="./showcase/s4-scene.webp" alt="" className="ojt-story-plate" />
            </div>

            <div className="ojt-story-plane ojt-story-z-mid" data-depth="1.75" data-anchor="bottom">
              <img src="./showcase/s4-mid.webp" alt="" className="ojt-story-plate" />
            </div>

            <div className="ojt-story-plane ojt-story-z-near" data-depth="2.55" data-anchor="frame">
              <img src="./showcase/s0-near.webp" alt="" className="ojt-story-plate" />
            </div>

            <div className="ojt-story-copy ojt-story-copy-center">
              <h2 className="ojt-story-heading">
                {zh
                  ? '湿斑搭桥并合与 2D 谱域纳米流平'
                  : 'Droplet coalescence and 2D spectral thin-film leveling'}
              </h2>
              <p className="ojt-story-body">
                {zh
                  ? '从撞击润湿铺展、相邻液滴搭桥并合到反射边界谱域四阶毛细流平，耦合挥发浓缩黏度与逐趟钉扎效应，实时预测干沟闭合阈值与纳米粗糙度衰减。'
                  : 'From impact spreading and liquid-bridge coalescence to fourth-order spectral Orchard leveling, coupling evaporative viscosity growth to forecast pinhole closure and nanometer roughness decay.'}
              </p>
              <div className="ojt-story-cta-row" style={{ marginTop: '22px' }}>
                <button
                  type="button"
                  onClick={() => onEnterStage('leveling')}
                  className="ojt-story-cta-primary"
                >
                  <span>{zh ? '进入铺展与并合流平工作台' : 'Open spread & coalesce workbench'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => dialogRef.current?.showModal()}
                  className="ojt-story-cta-secondary"
                >
                  {zh ? '查看核心方程与图谱' : 'Equations & research visuals'}
                </button>
              </div>
            </div>
          </section>

        </div>

        <div ref={wipeSpineRef} className="ojt-story-wipe-spine" aria-hidden="true" />
      </div>

      <div className="ojt-story-spacer" aria-hidden="true" />

      <dialog
        ref={dialogRef}
        className="ojt-story-dialog"
        onClick={(e) => {
          if (e.target === dialogRef.current) dialogRef.current?.close();
        }}
      >
        <div className="ojt-story-dialog-head">
          <h3>
            {zh
              ? 'OpenJetTwin 核心解析方程与验证基准'
              : 'OpenJetTwin Analytical Equations and Benchmarks'}
          </h3>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="ojt-story-dialog-close"
            aria-label="Close"
          >
            ×
          </button>
        </div>
        <div className="ojt-story-dialog-body">
          <div className="ojt-story-eq">
            <strong>{zh ? '压电声腔半波谐振与无量纲适印数' : 'Piezo cavity half-wave resonance'}</strong>
            <p>t_ac = L_cav / c_eff, Oh = μ / sqrt(ρ γ D), Z = 1 / Oh</p>
          </div>
          <div className="ojt-story-eq">
            <strong>{zh ? '气隙阻力积分与扫描着陆偏置' : 'Standoff drag and scan lag'}</strong>
            <p>m dv/dt = -F_drag(Re_d) - F_shear, Δx_lag = V_scan * t_f - Δx_Couette</p>
          </div>
          <div className="ojt-story-eq">
            <strong>{zh ? '湿斑并合判据与 2D 谱域 Orchard 流平' : '2D coalescence & spectral Orchard leveling'}</strong>
            <p>2R_hex ≥ 1.155 a, 2R_rect ≥ sqrt(a_x^2 + a_y^2), h_k(t) = h_k(0) * exp(-B k^4 t)</p>
          </div>
        </div>
        <div className="ojt-story-dialog-foot">
          <button
            type="button"
            onClick={() => {
              dialogRef.current?.close();
              onEnterStage('overview');
            }}
            className="ojt-story-cta-primary"
          >
            {zh ? '打开科研图谱工作台' : 'Open research visuals studio'}
          </button>
        </div>
      </dialog>
    </div>
  );
};
