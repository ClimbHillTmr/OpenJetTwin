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
      '五段式梯形压电波形精准匹配声腔半波传播时间，在推墨与尾抑制之间消弭残余振荡，实时求解 Ohnesorge、Weber 与 Z 数，避开卫星滴与高黏阻滞区。',
    s2Title: '预判毫米气隙中的空气阻力与偏置',
    s2Body:
      '高速扫描下，微滴穿越工作距时会受空气阻力与库埃特剪切流影响而产生着陆滞后。模型显式积分飞行时间、末速衰减与前馈补偿量，让落点误差尽在掌控。',
    s3Title: '多道六方交错与三相串扰隔离',
    s3Body:
      '将相邻喷孔拆分至独立扫描趟次与 A-B-C 三相时序，消除共享压电壁声学串扰与莫尔条纹，同时保持高密度六方晶格覆盖与单场周期效率。',
    s4Title: '毛细驱动的 2D 谱域纳米流平',
    s4Body:
      '采用反射边界 2D DCT-II 谱域求解 Orchard 四阶毛细流平方程，耦合蒸发浓缩黏度与逐趟钉扎效应，在毫秒至秒级尺度上精确预测峰谷差与等效干膜厚度。',
    s4Launch: '启动实时数字孪生',
    s4Specs: '查看核心方程与基准',
    modalTitle: 'OpenJetTwin 核心解析方程与验证基准',
    eq1Name: '1. 压电声腔半波谐振',
    eq2Name: '2. 气隙阻力与扫描滞后',
    eq3Name: '3. 2D 谱域 Orchard 毛细流平',
    modalVisuals: '打开科研图谱工作台',
  },
  en: {
    navPhysics: 'Equations',
    navLaunch: 'Launch Twin',
    s0Lead:
      'A coupled piezoelectric inkjet digital twin from microsecond acoustic pulses to nanometer thin-film leveling, solved in explicit SI units.',
    s0Cta: 'Open live 3D workbench',
    s1Title: 'Half-wave resonance locks a single clean droplet',
    s1Body:
      'Five-phase trapezoidal waveforms match cavity half-wave transit time, damping residual ringing between push and tail brake while solving Ohnesorge, Weber, and Z in real time.',
    s2Title: 'Predict aerodynamic drag across the standoff gap',
    s2Body:
      'At high carriage speeds, drag and Couette shear deflect droplets before landing. OpenJetTwin integrates flight time, impact velocity, and feedforward lag compensation.',
    s3Title: 'Multi-pass hexagonal lattices with phase isolation',
    s3Body:
      'Splitting adjacent nozzles across staggered passes and A-B-C shared-wall phases eliminates acoustic crosstalk and moire banding without sacrificing areal throughput.',
    s4Title: 'Capillary-driven 2D spectral thin-film leveling',
    s4Body:
      'A reflective Neumann 2D DCT-II solver integrates the fourth-order Orchard capillary equation with evaporative viscosity rise to forecast peak-to-valley decay and dry film thickness.',
    s4Launch: 'Launch digital twin',
    s4Specs: 'View equations and benchmarks',
    modalTitle: 'OpenJetTwin Analytical Equations and Benchmarks',
    eq1Name: '1. Piezo cavity half-wave resonance',
    eq2Name: '2. Standoff drag and scan lag',
    eq3Name: '3. 2D spectral Orchard capillary leveling',
    modalVisuals: 'Open research visuals studio',
  },
};

const SCENE_WINDOWS: readonly [number, number][] = [
  [0.0, 0.22],
  [0.18, 0.44],
  [0.40, 0.66],
  [0.62, 0.86],
  [0.82, 1.0],
];

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function initShowcase(): void {
  const params = new URLSearchParams(window.location.search);
  const queryP = params.get('p');
  const screenshotMode = params.get('screenshot') === '1';
  const reducedMotion =
    params.get('reducedMotion') === '1' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches;

  const header = document.getElementById('corner-header');
  const coverTitle = document.getElementById('cover-title-layer');
  const scenes = Array.from(document.querySelectorAll<HTMLElement>('.scene'));
  const langToggle = document.getElementById('lang-toggle');
  const physicsDialog = document.getElementById('physics-dialog') as HTMLDialogElement | null;
  const openPhysicsBtn = document.getElementById('open-physics-modal');
  const finalePhysicsBtn = document.getElementById('finale-physics-btn');
  const closePhysicsBtn = document.getElementById('close-physics-modal');
  const brandHome = document.getElementById('brand-home');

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

  if (!reducedMotion && !coarsePointer && !screenshotMode) {
    window.addEventListener(
      'pointermove',
      (e) => {
        pointerX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
        pointerY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      },
      { passive: true }
    );
  }

  let currentP = queryP !== null ? clamp01(Number(queryP) || 0) : 0;

  const computeScrollP = (): number => {
    if (queryP !== null) return clamp01(Number(queryP) || 0);
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    return clamp01(window.scrollY / maxScroll);
  };

  const renderFrame = (p: number) => {
    // 1. Reveal corner header strictly after p > 0.025 (hidden at p = 0)
    const showHeader = p > 0.025;
    if (header) {
      header.classList.toggle('is-visible', showHeader);
      header.setAttribute('aria-hidden', showHeader ? 'false' : 'true');
      if (showHeader) header.removeAttribute('inert');
      else header.setAttribute('inert', '');
    }

    // 2. Render each scene as a pure reversible function of p
    scenes.forEach((sceneEl, idx) => {
      const [start, end] = SCENE_WINDOWS[idx];
      const fadeSpan = 0.045;
      const inAlpha = idx === 0 ? 1 : smoothstep(start, start + fadeSpan, p);
      const outAlpha = idx === scenes.length - 1 ? 1 : 1 - smoothstep(end - fadeSpan, end, p);
      const alpha = clamp01(Math.min(inAlpha, outAlpha));
      const active = alpha > 0.002;

      sceneEl.classList.toggle('is-active', active);
      sceneEl.style.opacity = active ? alpha.toFixed(4) : '0';

      if (!active) return;

      const localT = clamp01((p - start) / Math.max(1e-5, end - start));
      const centered = localT - 0.5;

      // Multi-plane parallax transforms (z-scene 1.0x, z-mid 1.8x, z-near 2.8x)
      const planes = sceneEl.querySelectorAll<HTMLElement>('.plane');
      planes.forEach((plane) => {
        if (reducedMotion) {
          plane.style.transform = 'none';
          plane.style.filter = 'none';
          return;
        }
        const depth = Number(plane.dataset.depth ?? '1');
        const scrollYShift = -centered * 56 * depth;
        const zoomScale = 1 + localT * 0.045 * depth;
        const ptrSign = depth >= 2.2 ? -1 : 1;
        const ptrX = smoothPX * 12 * (depth - 0.6) * ptrSign;
        const ptrY = smoothPY * 8 * (depth - 0.6) * ptrSign;
        plane.style.transform = `translate3d(${ptrX.toFixed(2)}px, ${(scrollYShift + ptrY).toFixed(2)}px, 0) scale(${zoomScale.toFixed(4)})`;

        // Selective optical focus on near-lens framing plane as camera passes through
        if (depth >= 2.5 && localT > 0.72 && idx < scenes.length - 1) {
          const blurPx = ((localT - 0.72) / 0.28) * 3.5;
          plane.style.filter = blurPx > 0.15 ? `blur(${blurPx.toFixed(2)}px)` : 'none';
        } else {
          plane.style.filter = 'none';
        }
      });

      // Cover title Z-sandwiched mid-depth drift on Scene 0
      if (idx === 0 && coverTitle) {
        if (reducedMotion) {
          coverTitle.style.transform = 'none';
          coverTitle.style.opacity = '1';
        } else {
          const titleDriftY = -localT * 96;
          const titleOpacity = 1 - smoothstep(0.45, 0.92, localT);
          coverTitle.style.transform = `translate3d(${(smoothPX * 6).toFixed(2)}px, ${titleDriftY.toFixed(2)}px, 0)`;
          coverTitle.style.opacity = titleOpacity.toFixed(4);
        }
      }
    });
  };

  const collectQaBoxes = () => {
    const boxes: QaTextBox[] = [];
    document.querySelectorAll<HTMLElement>('h1, h2, p, a, button').forEach((el) => {
      const style = window.getComputedStyle(el);
      if (style.visibility === 'hidden' || Number(style.opacity) < 0.1) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      boxes.push({
        label: (el.textContent ?? '').trim().slice(0, 48),
        color: style.color,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        x0: Math.round(rect.left),
        y0: Math.round(rect.top),
        x1: Math.round(rect.right),
        y1: Math.round(rect.bottom),
      });
    });
    window.__QA_TEXT_BOXES__ = boxes;
  };

  if (screenshotMode) {
    renderFrame(currentP);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        collectQaBoxes();
        document.body.id = 'screenshot-ready';
      });
    });
    return;
  }

  const loop = () => {
    const targetP = computeScrollP();
    currentP = reducedMotion ? targetP : currentP + (targetP - currentP) * 0.16;
    if (Math.abs(targetP - currentP) < 0.0002) currentP = targetP;

    smoothPX += (pointerX - smoothPX) * 0.1;
    smoothPY += (pointerY - smoothPY) * 0.1;
    renderFrame(currentP);
    requestAnimationFrame(loop);
  };

  renderFrame(computeScrollP());
  requestAnimationFrame(loop);
}

initShowcase();
