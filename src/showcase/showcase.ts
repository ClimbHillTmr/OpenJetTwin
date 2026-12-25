type ShowcaseLang = 'zh' | 'en';

interface QaTextBox {
  label: string;
  color: string;
  fontSize: string;
  fontWeight: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

declare global {
  interface Window {
    __QA_TEXT_BOXES__?: QaTextBox[];
  }
}

const I18N: Record<ShowcaseLang, Record<string, string>> = {
  zh: {
    navPhysics: '物理方程',
    navLaunch: '进入仿真器',
    s0Lead: '从压电声腔微秒脉冲到纳米薄膜流平的耦合数字孪生，全流程显式国际单位制实时解算。',
    s0Cta: '打开实时 3D 仿真工作台',
    s1Title: '半波谐振驱动，锁住单一稳定微滴',
    s1Body:
      '五段式梯形压电波形精准匹配声腔半波传播时间，在推墨与尾抑制之间消弭残余振荡，实时求解无量纲判据，避开卫星滴与高黏阻滞区。',
    s2Title: '预判毫米气隙中的空气阻力与偏置',
    s2Body:
      '高速扫描下，微滴穿越工作距时会受空气阻力与剪切气流影响而产生着陆滞后。模型显式积分飞行时间、末速衰减与前馈补偿量，收紧落点偏差。',
    s3Title: '多道六方交错与三相串扰隔离',
    s3Body:
      '将相邻喷孔拆分至独立扫描趟次与 A/B/C 三相时序，消除共享压电壁声学串扰与莫尔条纹，兼顾高密度六方晶格覆盖与单场周期效率。',
    s4Title: '毛细驱动的 2D 谱域纳米流平',
    s4Body:
      '采用反射边界谱域变换求解四阶毛细流平方程，耦合挥发浓缩黏度与逐趟钉扎效应，在毫秒至秒级尺度上预测峰谷差衰减与等效干膜厚度。',
    s4Launch: '启动实时数字孪生',
    s4Specs: '查看核心方程与基准',
    modalTitle: 'OpenJetTwin 核心解析方程与验证基准',
    eq1Name: '压电声腔半波谐振与无量纲适印数',
    eq2Name: '气隙阻力积分与扫描着陆偏置',
    eq3Name: '反射边界 2D 谱域 Orchard 毛细流平',
    modalVisuals: '打开科研图谱工作台',
  },
  en: {
    navPhysics: 'Equations',
    navLaunch: 'Launch twin',
    s0Lead:
      'A coupled piezoelectric inkjet digital twin from microsecond acoustic pulses to nanometer thin-film leveling, solved in explicit SI units.',
    s0Cta: 'Open live 3D workbench',
    s1Title: 'Half-wave resonance locks a single clean droplet',
    s1Body:
      'Five-phase trapezoidal waveforms match cavity half-wave transit time, damping residual ringing between push and tail brake while solving dimensionless printability criteria.',
    s2Title: 'Predict aerodynamic drag across the standoff gap',
    s2Body:
      'At high carriage speeds, air drag and Couette shear deflect droplets before landing. OpenJetTwin integrates flight time, impact velocity, and feedforward lag compensation.',
    s3Title: 'Multi-pass hexagonal lattices with phase isolation',
    s3Body:
      'Splitting adjacent nozzles across staggered passes and A/B/C shared-wall phases eliminates acoustic crosstalk and moire banding without sacrificing areal throughput.',
    s4Title: 'Capillary-driven 2D spectral thin-film leveling',
    s4Body:
      'A reflective Neumann spectral solver integrates the fourth-order Orchard capillary equation with evaporative viscosity rise to forecast peak-to-valley decay and dry film thickness.',
    s4Launch: 'Launch digital twin',
    s4Specs: 'View equations and benchmarks',
    modalTitle: 'OpenJetTwin Analytical Equations and Benchmarks',
    eq1Name: 'Piezo cavity half-wave resonance',
    eq2Name: 'Standoff drag and scan lag',
    eq3Name: '2D spectral Orchard capillary leveling',
    modalVisuals: 'Open research visuals studio',
  },
};

interface WipeBoundary {
  start: number;
  end: number;
  mode: 'rise-up' | 'carriage-rtl' | 'carriage-ltr';
}

// 4 strictly one-way non-overlapping wipe seams between the 5 chapters (zero opacity crossfade ghosting)
const WIPE_SEAMS: readonly WipeBoundary[] = [
  { start: 0.16, end: 0.22, mode: 'rise-up' },      // Scene 0 -> Scene 1
  { start: 0.38, end: 0.44, mode: 'carriage-rtl' }, // Scene 1 -> Scene 2
  { start: 0.60, end: 0.66, mode: 'carriage-ltr' }, // Scene 2 -> Scene 3
  { start: 0.80, end: 0.86, mode: 'rise-up' },      // Scene 3 -> Scene 4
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

// Asymmetric edge-clamp: prevents cut borders of edge-anchored RGBA cutouts from pulling inward into view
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

function waitForBeat0Images(imgs: HTMLImageElement[], timeoutMs = 2400): Promise<void> {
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

function warmDecodeOffscreenImages(): void {
  const offscreen = Array.from(
    document.querySelectorAll<HTMLImageElement>('img.plate-img:not([data-beat0="1"])')
  );
  offscreen.forEach((img) => {
    if (typeof img.decode === 'function') {
      void img.decode().catch(() => {});
    }
  });
}

function initShowcase(): void {
  const params = new URLSearchParams(window.location.search);
  const queryP = params.get('p');
  const screenshotMode = params.get('screenshot') === '1';
  const reducedMotion =
    params.get('reducedMotion') === '1' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches;

  const stageEl = document.getElementById('stage');
  const frameEl = document.getElementById('frame-169');
  const loader = document.getElementById('stage-loader');
  const header = document.getElementById('corner-header');
  const coverTitle = document.getElementById('cover-title-layer');
  const wipeSpine = document.getElementById('carriage-wipe-spine');
  const scenes = Array.from(document.querySelectorAll<HTMLElement>('.scene'));
  const langToggle = document.getElementById('lang-toggle');
  const physicsDialog = document.getElementById('physics-dialog') as HTMLDialogElement | null;
  const openPhysicsBtn = document.getElementById('open-physics-modal');
  const finalePhysicsBtn = document.getElementById('finale-physics-btn');
  const closePhysicsBtn = document.getElementById('close-physics-modal');
  const brandHome = document.getElementById('brand-home');

  if (screenshotMode && loader) {
    loader.style.display = 'none';
  }

  let lang: ShowcaseLang = 'zh';
  const applyLang = (next: ShowcaseLang) => {
    lang = next;
    document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en';
    const dict = I18N[next];
    document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n;
      if (key && dict[key]) el.textContent = dict[key];
    });
    if (langToggle) langToggle.textContent = next === 'zh' ? 'EN' : '中';
  };
  applyLang('zh');

  langToggle?.addEventListener('click', () => {
    applyLang(lang === 'zh' ? 'en' : 'zh');
  });

  const openModal = () => physicsDialog?.showModal();
  openPhysicsBtn?.addEventListener('click', openModal);
  finalePhysicsBtn?.addEventListener('click', openModal);
  closePhysicsBtn?.addEventListener('click', () => physicsDialog?.close());
  physicsDialog?.addEventListener('click', (e) => {
    if (e.target === physicsDialog) physicsDialog.close();
  });

  brandHome?.addEventListener('click', (e) => {
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
  });

  let pointerX = 0;
  let pointerY = 0;
  let smoothPX = 0;
  let smoothPY = 0;
  let currentP = queryP !== null ? clamp01(Number(queryP) || 0) : 0;
  let rafId = 0;

  const computeScrollP = (): number => {
    if (queryP !== null) return clamp01(Number(queryP) || 0);
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    return clamp01(window.scrollY / maxScroll);
  };

  const renderFrame = (p: number) => {
    // 1. Keep top chrome completely hidden at p = 0, reveal once scrolling begins
    const showHeader = p > 0.025;
    if (header) {
      header.classList.toggle('is-visible', showHeader);
      header.setAttribute('aria-hidden', showHeader ? 'false' : 'true');
      if (showHeader) header.removeAttribute('inert');
      else header.setAttribute('inert', '');
    }

    // 2. Physical carriage spine position during horizontal carriage wipes (aligned to #frame-169 seam)
    const stageRect = stageEl?.getBoundingClientRect();
    const frameRect = frameEl?.getBoundingClientRect();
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
    if (wipeSpine) {
      if (activeSpineX !== null) {
        wipeSpine.style.visibility = 'visible';
        wipeSpine.style.transform = `translate3d(${activeSpineX.toFixed(1)}px, 0, 0)`;
      } else {
        wipeSpine.style.visibility = 'hidden';
      }
    }

    // 3. Evaluate each scene strictly via one-way clip-path wipe windows & cull once 100% occluded
    scenes.forEach((sceneEl, idx) => {
      const [spanStart, spanEnd] = CHAPTER_SPANS[idx];
      const inSeam = idx > 0 ? WIPE_SEAMS[idx - 1] : null;
      const outSeam = idx < WIPE_SEAMS.length ? WIPE_SEAMS[idx] : null;

      // Strict activation boundary: zero pre-activation padding before incoming clip-path engages
      const visible =
        (idx === 0 || (inSeam !== null && p > inSeam.start)) &&
        (idx === scenes.length - 1 || (outSeam !== null && p < outSeam.end));

      const planes = sceneEl.querySelectorAll<HTMLElement>('.plane');
      const copyEl = sceneEl.querySelector<HTMLElement>('.copy-pocket');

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

      // Incoming one-way clip-path mask (both outgoing and incoming plates remain at opacity: 1)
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

      // Copy pocket opacity synced cleanly within rest window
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

        // Selective optical focus on near-lens framing plane near chapter exit
        if (depth >= 2.5 && localT > 0.78 && idx < scenes.length - 1) {
          const blurPx = ((localT - 0.78) / 0.22) * 3.0;
          plane.style.filter = blurPx > 0.15 ? `blur(${blurPx.toFixed(2)}px)` : 'none';
        } else {
          plane.style.filter = 'none';
        }
      });

      // Z-Sandwiched Cover Title mid-depth parallax drift on Scene 0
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

  const collectQaBoxes = () => {
    const boxes: QaTextBox[] = [];
    document.querySelectorAll<HTMLElement>('h1, h2, p, a, button').forEach((el) => {
      if (el.closest('dialog:not([open])')) return;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.2) {
        return;
      }
      let hiddenByAncestor = false;
      let curr: HTMLElement | null = el.parentElement;
      while (curr) {
        const cs = window.getComputedStyle(curr);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.2) {
          hiddenByAncestor = true;
          break;
        }
        curr = curr.parentElement;
      }
      if (hiddenByAncestor) return;

      const rect = el.getBoundingClientRect();
      if (rect.width <= 2 || rect.height <= 2) return;
      boxes.push({
        label: (el.textContent ?? '').trim().slice(0, 48),
        color: style.color,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        x0: Math.max(0, Math.round(rect.left)),
        y0: Math.max(0, Math.round(rect.top)),
        x1: Math.min(window.innerWidth, Math.round(rect.right)),
        y1: Math.min(window.innerHeight, Math.round(rect.bottom)),
      });
    });
    window.__QA_TEXT_BOXES__ = boxes;
  };

  const beat0Imgs = Array.from(
    document.querySelectorAll<HTMLImageElement>('img.plate-img[data-beat0="1"]')
  );

  if (screenshotMode) {
    const allImgs = Array.from(document.querySelectorAll<HTMLImageElement>('img.plate-img'));
    renderFrame(currentP);
    Promise.all([
      waitForBeat0Images(allImgs, 4000),
      document.fonts ? document.fonts.ready : Promise.resolve(),
    ]).then(() => {
      renderFrame(currentP);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          collectQaBoxes();
          document.body.id = 'screenshot-ready';
        });
      });
    });
    return;
  }

  void waitForBeat0Images(beat0Imgs, 2400).then(() => {
    loader?.classList.add('is-ready');
    warmDecodeOffscreenImages();
  });

  const loop = () => {
    rafId = 0;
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

    if (
      currentP !== targetP ||
      smoothPX !== pointerX ||
      smoothPY !== pointerY
    ) {
      rafId = requestAnimationFrame(loop);
    }
  };

  const scheduleLoop = () => {
    if (rafId !== 0) return;
    rafId = requestAnimationFrame(loop);
  };

  window.addEventListener('scroll', scheduleLoop, { passive: true });
  window.addEventListener('resize', scheduleLoop, { passive: true });
  if (!reducedMotion && !coarsePointer) {
    window.addEventListener(
      'pointermove',
      (e) => {
        pointerX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
        pointerY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
        scheduleLoop();
      },
      { passive: true }
    );
  }

  currentP = computeScrollP();
  renderFrame(currentP);
}

initShowcase();
