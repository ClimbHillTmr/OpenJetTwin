import React, { useEffect, useMemo, useRef } from 'react';
import { ArrowRight, Droplets, Layers, Zap } from 'lucide-react';
import type { CoupledTwinSnapshot } from '../../contracts/index.ts';
import { evaluateLevelingAtTime, getSubstrateGeometry } from '../../domains/index.ts';
import { getCanvasPalette, type Language } from '../../utils/themeAndI18n.ts';
import { renderDerbyEnvelopeCanvas } from '../viewports/envelopeCanvasRenderer';
import {
  computeFilmColorScaleMaxNm,
  heightToFilmRgb,
} from '../viewports/filmHeightCanvasRenderer';
import type { ActiveStage } from '../HeaderBar';

export interface PipelineOverviewProps {
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  isNight: boolean;
  onSelectStage: (stage: Exclude<ActiveStage, 'overview'>) => void;
}

export const PipelineOverview: React.FC<PipelineOverviewProps> = ({
  snapshot,
  lang,
  isNight,
  onSelectStage,
}) => {
  const derbyThumbRef = useRef<HTMLCanvasElement | null>(null);
  const planThumbRef = useRef<HTMLCanvasElement | null>(null);
  const filmThumbRef = useRef<HTMLCanvasElement | null>(null);

  const zh = lang === 'zh';
  const resolvedTheme = isNight ? 'dark' : 'light';
  const { preset, controls, scale1, scale4, swathPlan, substrate, levelingField, envelope } =
    snapshot;

  const overviewFrame = useMemo(
    () => evaluateLevelingAtTime(levelingField, 400),
    [levelingField]
  );

  // Card 1 Live Thumbnail: Derby (Re, We, Z) Window
  useEffect(() => {
    const canvas = derbyThumbRef.current;
    if (!canvas) return;
    const draw = () => {
      renderDerbyEnvelopeCanvas({
        canvas,
        pal: getCanvasPalette(resolvedTheme),
        isLight: !isNight,
        zh,
        scale1,
        satelliteFree: envelope.satellite_free,
      });
    };
    draw();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [envelope.satellite_free, isNight, resolvedTheme, scale1, zh]);

  // Card 2 Live Thumbnail: Pass Coverage & Dot-Matrix Preview
  useEffect(() => {
    const canvas = planThumbRef.current;
    if (!canvas) return;

    const draw = () => {
      const pal = getCanvasPalette(resolvedTheme);
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(200, rect.width);
      const h = Math.max(150, rect.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(dpr, dpr);

      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      bgGrad.addColorStop(0, pal.bg);
      bgGrad.addColorStop(1, pal.bgBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      const geom = getSubstrateGeometry(controls);
      const pad = 16;
      const pw = w - pad * 2;
      const ph = h - pad * 2;
      const spanX = geom.fieldHalfX * 2;
      const spanY = geom.fieldHalfY * 2;
      const scale = Math.min(pw / spanX, ph / spanY);
      const cx = w * 0.5;
      const cy = h * 0.5;
      const toX = (xMm: number) => cx + xMm * scale;
      const toY = (yMm: number) => cy - yMm * scale;

      // Outer substrate & keep-out frame
      ctx.fillStyle = pal.keepoutFill;
      ctx.fillRect(
        toX(-geom.fieldHalfX),
        toY(geom.fieldHalfY),
        spanX * scale,
        spanY * scale
      );
      ctx.strokeStyle = pal.axis;
      ctx.lineWidth = 1;
      ctx.strokeRect(
        toX(-geom.fieldHalfX),
        toY(geom.fieldHalfY),
        spanX * scale,
        spanY * scale
      );

      // Active die box
      const dx0 = toX(-geom.dieHalfX);
      const dy0 = toY(geom.dieHalfY);
      const dw = geom.dieHalfX * 2 * scale;
      const dh = geom.dieHalfY * 2 * scale;
      ctx.fillStyle = pal.mesaBg;
      ctx.fillRect(dx0, dy0, dw, dh);
      ctx.strokeStyle = pal.driveStroke;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(dx0, dy0, dw, dh);

      // Sampled landed droplets colored by dpd/keepout
      const dots = scale4.dots;
      const step = Math.max(1, Math.ceil(dots.length / 900));
      for (let i = 0; i < dots.length; i += step) {
        const d = dots[i];
        const px = toX(d.xMm);
        const py = toY(d.yMm);
        ctx.fillStyle = d.inKeepout
          ? pal.alertStroke
          : d.dpd >= 3
            ? pal.sageStroke
            : pal.driveStroke;
        ctx.beginPath();
        ctx.arc(px, py, d.dpd >= 3 ? 1.8 : 1.3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Highlight central leveling ROI box
      const roiHalf = levelingField.patchSizeMm * 0.5;
      ctx.strokeStyle = isNight ? '#5eead4' : '#0f766e';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(
        toX(-roiHalf),
        toY(roiHalf),
        roiHalf * 2 * scale,
        roiHalf * 2 * scale
      );

      // Compact tag
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = pal.muted;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const srcTag =
        swathPlan.patternSource === 'bmp'
          ? 'BMP'
          : swathPlan.patternSource === 'imported_job'
            ? zh ? '外部工单' : 'JOB'
            : zh ? '合成场' : 'SYNTHETIC';
      ctx.fillText(
        `${srcTag} · ${scale4.dots.length} ${zh ? '点' : 'drops'}`,
        8,
        6
      );
    };

    draw();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [controls, isNight, levelingField.patchSizeMm, resolvedTheme, scale4.dots, swathPlan.patternSource, zh]);

  // Card 3 Live Thumbnail: 2D Leveled Thin-Film Height Map (t=400ms)
  useEffect(() => {
    const canvas = filmThumbRef.current;
    if (!canvas) return;

    const draw = () => {
      const pal = getCanvasPalette(resolvedTheme);
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(200, rect.width);
      const h = Math.max(150, rect.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(dpr, dpr);

      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      bgGrad.addColorStop(0, pal.bg);
      bgGrad.addColorStop(1, pal.bgBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      const gridN = levelingField.gridN;
      const pad = 16;
      const size = Math.min(w - pad * 2, h - pad * 2);
      const ox = (w - size) * 0.5;
      const oy = (h - size) * 0.5;
      const maxScaleNm = computeFilmColorScaleMaxNm(levelingField, overviewFrame);

      if (typeof document !== 'undefined' && overviewFrame.wetHeightNm.length === gridN * gridN) {
        const off = document.createElement('canvas');
        off.width = gridN;
        off.height = gridN;
        const octx = off.getContext('2d');
        if (octx) {
          const img = octx.createImageData(gridN, gridN);
          for (let py = 0; py < gridN; py += 1) {
            const ry = gridN - 1 - py;
            for (let cx = 0; cx < gridN; cx += 1) {
              const val =
                levelingField.filmRegime === 'empty'
                  ? 0
                  : overviewFrame.wetHeightNm[ry * gridN + cx];
              const [r, g, b] = heightToFilmRgb(val, maxScaleNm, isNight);
              const p = (py * gridN + cx) * 4;
              img.data[p] = r;
              img.data[p + 1] = g;
              img.data[p + 2] = b;
              img.data[p + 3] = 255;
            }
          }
          octx.putImageData(img, 0, 0);
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(off, ox, oy, size, size);
        }
      }

      ctx.strokeStyle = pal.axis;
      ctx.lineWidth = 1;
      ctx.strokeRect(ox, oy, size, size);

      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = pal.muted;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(
        `${levelingField.patchSizeMm.toFixed(2)}mm @ t=400ms`,
        8,
        6
      );
    };

    draw();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [isNight, levelingField, overviewFrame, resolvedTheme]);

  const cards = [
    {
      stage: 'jetting' as const,
      num: '01',
      eyebrow: zh ? 'PILLAR 01 · 出墨与着陆' : 'PILLAR 01 · JET & LAND',
      title: zh ? '声腔波形、微滴成型与气动偏置' : 'Acoustics, Drops & Standoff Flight',
      badge: `${preset.geometry.native_npi} NPI`,
      pillClass: 'ojt-pill-accent',
      Icon: Zap,
      canvasRef: derbyThumbRef,
      kpis: [
        { label: 'Z', value: scale1.zNumber.toFixed(2), tone: 'var(--sage)' },
        {
          label: zh ? '合滴体积' : 'Drop Vol',
          value: `${scale1.idealCoalescedVolumePl.toFixed(2)} pL`,
          tone: 'var(--ink)',
        },
        {
          label: zh ? '着陆偏置' : 'Aero Lag',
          value: `${(scale4.netAeroLagUm ?? 0).toFixed(1)} µm`,
          tone: 'var(--accent)',
        },
      ],
      cta: zh ? '进入此环节' : 'Open Jetting',
    },
    {
      stage: 'plan' as const,
      num: '02',
      eyebrow: zh ? 'PILLAR 02 · 打印方案' : 'PILLAR 02 · PRINT PLAN',
      title: zh ? '点阵拓扑、趟数与三相补偿' : 'Lattice, Passes & ABC Phase',
      badge: `${swathPlan.passCount} ${zh ? '趟' : 'P'}`,
      pillClass: 'ojt-pill-accent',
      Icon: Layers,
      canvasRef: planThumbRef,
      kpis: [
        {
          label: zh ? '点距 a' : 'Pitch a',
          value: `${levelingField.meanPitchUm.toFixed(0)} µm`,
          tone: 'var(--accent)',
        },
        {
          label: zh ? '单场耗时' : 'Cycle Time',
          value: `${scale4.fieldCycleTimeS.toFixed(2)} s`,
          tone: 'var(--ink)',
        },
        {
          label: zh ? '趟间间隔' : 'Δt_pass',
          value: `${(scale4.interPassDelayS * 1000).toFixed(0)} ms`,
          tone: 'var(--sage)',
        },
      ],
      cta: zh ? '进入此环节' : 'Open Print Plan',
    },
    {
      stage: 'leveling' as const,
      num: '03',
      eyebrow: zh ? 'PILLAR 03 · 铺展与流平' : 'PILLAR 03 · LEVELING',
      title: zh ? '润湿铺展、并合与薄膜流平' : 'Wetting, Coalescence & Leveling',
      badge: `θ_c=${substrate.contactAngleDeg.toFixed(1)}°`,
      pillClass: 'ojt-pill-sage',
      Icon: Droplets,
      canvasRef: filmThumbRef,
      kpis: [
        {
          label: zh ? '并合率' : 'Coal %',
          value: `${levelingField.coalescenceConnectivityPct.toFixed(0)}%`,
          tone: 'var(--accent)',
        },
        {
          label: zh ? '流平率 (0.4s)' : 'Plan (0.4s)',
          value: `${overviewFrame.planarizationRatioPct.toFixed(0)}%`,
          tone: 'var(--sage)',
        },
        {
          label: zh ? '等效干膜' : 'Areal Dry',
          value: `${overviewFrame.arealMeanDryThicknessNm.toFixed(0)} nm`,
          tone: 'var(--ink)',
        },
      ],
      cta: zh ? '进入此环节' : 'Open Leveling',
    },
  ];

  return (
    <div className="h-full flex flex-col justify-between min-h-0 gap-3 max-w-7xl w-full mx-auto py-1">
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="ojt-eyebrow">
            {zh ? '因果三支柱全链路总览' : 'THREE-PILLAR CAUSAL PIPELINE OVERVIEW'}
          </div>
          <h2 className="ojt-serif-title text-base mt-0.5" style={{ color: 'var(--ink)' }}>
            {zh
              ? '① 出墨与着陆 → ② 打印方案 → ③ 铺展与流平'
              : '1 Jet & Land → 2 Print Plan → 3 Spread & Level'}
          </h2>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono ojt-tabular">
          <span className="ojt-pill-sage px-2 py-0.5">
            {zh ? '纯降阶解析模型 ROM_ANALYTICAL_SI' : 'ROM_ANALYTICAL_SI'}
          </span>
          <span className="ojt-pill-accent px-2 py-0.5">
            {snapshot.solveDurationMs.toFixed(2)} ms · 7-Domain
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 flex-1 min-h-0 items-stretch">
        {cards.map((card) => (
          <section key={card.stage} className="ojt-card p-3 flex flex-col justify-between gap-2 min-h-0">
            <div className="space-y-2 flex-1 min-h-0 flex flex-col">
              <div className="flex items-center justify-between shrink-0">
                <span className={`${card.pillClass} inline-flex items-center gap-1 px-2 py-0.5 font-mono text-[10px] font-bold`}>
                  <card.Icon className="h-3 w-3" />
                  <span>{card.eyebrow}</span>
                </span>
                <span className="font-mono text-xs font-semibold" style={{ color: 'var(--muted)' }}>
                  {card.badge}
                </span>
              </div>

              <h3 className="text-xs font-semibold shrink-0" style={{ color: 'var(--ink)' }}>
                {card.title}
              </h3>

              {/* Live Mini-Canvas Thumbnail */}
              <div
                className="rounded-lg border overflow-hidden flex-1 min-h-0"
                style={{ borderColor: 'var(--line)' }}
              >
                <canvas ref={card.canvasRef} className="w-full h-full block" />
              </div>

              {/* 3 Headline KPIs */}
              <div className="shrink-0 grid grid-cols-3 gap-1.5 font-mono text-[11px] ojt-tabular">
                {card.kpis.map((kpi) => (
                  <div key={kpi.label} className="ojt-subcard p-1.5">
                    <span className="text-[9.5px] block font-sans truncate" style={{ color: 'var(--muted)' }}>
                      {kpi.label}
                    </span>
                    <strong style={{ color: kpi.tone }}>{kpi.value}</strong>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onSelectStage(card.stage)}
              className="ojt-btn ojt-btn-primary w-full justify-between px-3 py-1.5 shrink-0"
            >
              <span>{card.cta}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </section>
        ))}
      </div>
    </div>
  );
};
