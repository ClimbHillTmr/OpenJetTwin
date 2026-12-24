import React, { useMemo, useRef, useState } from 'react';
import { ArrowRight, Download, FileImage, Printer } from 'lucide-react';
import type { CoupledTwinSnapshot } from '../../contracts/index.ts';
import { evaluateLevelingAtTime, extractCrossSection } from '../../domains/index.ts';
import type { Language } from '../../utils/themeAndI18n.ts';
import type { ActiveStage } from '../HeaderBar';
import { formatOrchardTauCompact } from '../stages/stage3TimelineHelpers';

export type ResearchFigureId = 'cutaway' | 'acoustics' | 'derby' | 'leveling';

interface SubtractivePalette {
  ground: string;
  subtle: string;
  ink: string;
  muted: string;
  hairline: string;
  accent: string;
  accentSoft: string;
  secondary: string;
  secondarySoft: string;
  warn: string;
  alert: string;
}

function getSubtractivePalette(dark: boolean): SubtractivePalette {
  if (!dark) {
    return {
      ground: '#ffffff',
      subtle: '#f5f5f7',
      ink: '#111111',
      muted: '#575b5f',
      hairline: '#d8dce0',
      accent: '#0f5e7a',
      accentSoft: 'rgba(15, 94, 122, 0.12)',
      secondary: '#1f6f54',
      secondarySoft: 'rgba(31, 111, 84, 0.12)',
      warn: '#9a6324',
      alert: '#b4343b',
    };
  }
  return {
    ground: '#0b0d11',
    subtle: '#12161d',
    ink: '#f2f4f7',
    muted: '#8b95a3',
    hairline: '#232933',
    accent: '#4cc3d9',
    accentSoft: 'rgba(76, 195, 217, 0.14)',
    secondary: '#58c096',
    secondarySoft: 'rgba(88, 192, 150, 0.14)',
    warn: '#e0a65c',
    alert: '#eb7277',
  };
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function exportSvgElement(svgEl: SVGSVGElement, filename: string, format: 'svg' | 'png', ground: string): void {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const vb = svgEl.viewBox.baseVal;
  const w = vb && vb.width > 0 ? vb.width : 920;
  const h = vb && vb.height > 0 ? vb.height : 500;
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(h));

  const xml = new XMLSerializer().serializeToString(clone);
  if (format === 'svg') {
    triggerDownload(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }), `${filename}.svg`);
    return;
  }

  const scale = 2;
  const img = new Image();
  const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = ground;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob((pngBlob) => {
        if (pngBlob) triggerDownload(pngBlob, `${filename}.png`);
      }, 'image/png');
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
}

const FONT_SANS =
  'Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", sans-serif';

export interface ResearchVisualsStudioProps {
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  isNight: boolean;
  onSelectStage: (stage: Exclude<ActiveStage, 'overview'>) => void;
}

export const ResearchVisualsStudio: React.FC<ResearchVisualsStudioProps> = ({
  snapshot,
  lang,
  isNight,
  onSelectStage,
}) => {
  const zh = lang === 'zh';
  const [activeFigure, setActiveFigure] = useState<ResearchFigureId>('cutaway');
  const [paperWhite, setPaperWhite] = useState<boolean>(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const effectiveDark = isNight && !paperWhite;
  const pal = useMemo(() => getSubtractivePalette(effectiveDark), [effectiveDark]);
  const { preset, controls, scale1, scale4, swathPlan, substrate, levelingField } = snapshot;

  // Precompute leveling time series (t=0..2000 ms) and central cross-section profiles
  const levelingSeries = useMemo(() => {
    const times = [0, 15, 40, 80, 150, 250, 400, 650, 1000, 1500, 2000];
    const points = times.map((t) => {
      const f = evaluateLevelingAtTime(levelingField, t);
      return {
        tMs: t,
        pvNm: f.peakToValleyNm,
        raNm: f.roughnessRaNm,
        planPct: f.planarizationRatioPct,
      };
    });
    const f400 = evaluateLevelingAtTime(levelingField, 400);
    const fDry = evaluateLevelingAtTime(levelingField, 2000, { dryCured: true });
    const mid = Math.floor(levelingField.gridN / 2);
    const prof400 = extractCrossSection(levelingField, f400, 'x', mid);
    const profDry = extractCrossSection(levelingField, fDry, 'x', mid);
    return { points, f400, fDry, prof400, profDry };
  }, [levelingField]);

  const figureTabs: {
    id: ResearchFigureId;
    label: string;
    stageTarget: Exclude<ActiveStage, 'overview'>;
    stageCta: string;
    slug: string;
  }[] = [
    {
      id: 'cutaway',
      label: zh ? '硬件耦合剖面图' : 'Coupled Cutaway',
      stageTarget: 'jetting',
      stageCta: zh ? '调出墨与工作距' : 'Tune Jet & Gap',
      slug: 'openjettwin-coupled-cutaway',
    },
    {
      id: 'acoustics',
      label: zh ? '声腔波形小倍图' : 'Waveform Small Multiples',
      stageTarget: 'jetting',
      stageCta: zh ? '调声腔波形' : 'Tune Waveform',
      slug: 'openjettwin-acoustics-multiples',
    },
    {
      id: 'derby',
      label: zh ? 'Derby 适印窗口' : 'Derby Regime Map',
      stageTarget: 'plan',
      stageCta: zh ? '调打印方案' : 'Tune Print Plan',
      slug: 'openjettwin-derby-regime',
    },
    {
      id: 'leveling',
      label: zh ? 'Orchard 流平动力学' : 'Orchard Leveling',
      stageTarget: 'leveling',
      stageCta: zh ? '调铺展与流平' : 'Tune Leveling',
      slug: 'openjettwin-orchard-leveling',
    },
  ];

  const activeMeta = figureTabs.find((t) => t.id === activeFigure) ?? figureTabs[0];

  const handleExport = (format: 'svg' | 'png') => {
    if (!svgRef.current) return;
    exportSvgElement(svgRef.current, activeMeta.slug, format, pal.ground);
  };

  // Shared halo text helper for crisp readability over hairlines (DemoLab research-visuals rule)
  const haloStyle: React.CSSProperties = {
    paintOrder: 'stroke',
    stroke: pal.ground,
    strokeWidth: 4,
    strokeLinejoin: 'round',
  };

  const netLagUm =
    scale4.netAeroLagUm ??
    Math.max(0, controls.scanSpeedMmS * scale4.nominalFlightTimeUs * 1e-3 - scale4.couetteDriftUm);
  const dWetUm =
    levelingField.meanWetDiameterUm > 0
      ? levelingField.meanWetDiameterUm
      : 2 * scale4.wetFootprintRadiusUm;
  const tauLabel =
    levelingField.filmRegime === 'isolated_pinned_caps'
      ? zh
        ? '钉扎'
        : 'Pinned'
      : formatOrchardTauCompact(levelingField.characteristicLevelingTimeMs);

  return (
    <div className="h-full flex flex-col min-h-0 max-w-[1280px] w-full mx-auto">
      {/* Compact single-line studio toolbar */}
      <div
        className="shrink-0 pb-2.5 mb-2 border-b flex flex-wrap items-center justify-between gap-2"
        style={{ borderColor: 'var(--line)' }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <h1
            className="text-[15px] font-semibold tracking-tight whitespace-nowrap"
            style={{ color: 'var(--ink)', letterSpacing: '-0.02em' }}
          >
            {zh ? '科研可视化图谱' : 'Research Visuals'}
          </h1>

          {/* Connected segmented figure selector */}
          <div
            role="tablist"
            aria-label={zh ? '选择科研图谱' : 'Select research figure'}
            className="inline-flex items-center rounded-md p-0.5 border"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--line)',
            }}
          >
            {figureTabs.map((tab) => {
              const selected = tab.id === activeFigure;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveFigure(tab.id)}
                  className="px-2.5 h-7 rounded-[5px] text-[12px] whitespace-nowrap"
                  style={{
                    backgroundColor: selected ? 'var(--surface)' : 'transparent',
                    color: selected ? 'var(--ink)' : 'var(--muted)',
                    fontWeight: selected ? 600 : 500,
                    boxShadow: selected ? 'var(--shadow-sm)' : 'none',
                    transition: 'background-color 160ms var(--ease-out), color 160ms var(--ease-out)',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <a
            href="./showcase.html"
            className="ojt-btn h-7 !px-2.5 !py-0 !text-[12px]"
            title={zh ? '打开独立 2.5D 视差原理展示页' : 'Open standalone 2.5D parallax physics story'}
          >
            <span>{zh ? '2.5D 原理页' : '2.5D Story'}</span>
          </a>

          <button
            type="button"
            onClick={() => setPaperWhite((v) => !v)}
            className={`ojt-btn h-7 !px-2.5 !py-0 !text-[12px] ${paperWhite ? 'ojt-btn-primary' : ''}`}
            title={zh ? '切换论文纯白 #FFFFFF 出版底色' : 'Toggle paper-white #FFFFFF publication ground'}
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{zh ? '论文纯白底' : 'Paper white'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleExport('svg')}
            className="ojt-btn h-7 !px-2.5 !py-0 !text-[12px]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>SVG</span>
          </button>

          <button
            type="button"
            onClick={() => handleExport('png')}
            className="ojt-btn h-7 !px-2.5 !py-0 !text-[12px]"
          >
            <FileImage className="h-3.5 w-3.5" />
            <span>2× PNG</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectStage(activeMeta.stageTarget)}
            className="ojt-btn ojt-btn-primary h-7 !px-3 !py-0 !text-[12px]"
          >
            <span>{activeMeta.stageCta}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main unboxed subtractive SVG stage */}
      <div
        className="flex-1 min-h-0 flex items-center justify-center rounded-lg border overflow-hidden p-3"
        style={{
          backgroundColor: pal.ground,
          borderColor: 'var(--line)',
        }}
      >
        {activeFigure === 'cutaway' && (
          <svg
            ref={svgRef}
            viewBox="0 0 960 480"
            className="w-full h-full max-h-full"
            style={{ fontFamily: FONT_SANS }}
            role="img"
            aria-label={zh ? '压电喷头到基底薄膜的耦合剖面图' : 'Coupled piezo printhead to thin-film cutaway'}
          >
            <rect width="960" height="480" fill={pal.ground} />

            {/* Declarative single-line heading */}
            <text x="36" y="38" fill={pal.ink} fontSize="18" fontWeight="650" letterSpacing="-0.02em">
              {zh
                ? `压电声腔出墨至基底薄膜流平全链路剖面 (${preset.geometry.native_npi} NPI)`
                : `Coupled piezo jetting, standoff ballistics, and thin-film leveling (${preset.geometry.native_npi} NPI)`}
            </text>

            {/* Stage divider hairlines */}
            <line x1="335" y1="64" x2="335" y2="438" stroke={pal.hairline} strokeDasharray="3 4" />
            <line x1="640" y1="64" x2="640" y2="438" stroke={pal.hairline} strokeDasharray="3 4" />

            {/* Column labels (quiet, sentence-case) */}
            <text x="36" y="76" fill={pal.muted} fontSize="12" fontWeight="600">
              {zh ? '1. 压电声腔与喷孔弯月面' : '1. Piezo cavity and orifice meniscus'}
            </text>
            <text x="358" y="76" fill={pal.muted} fontSize="12" fontWeight="600">
              {zh ? '2. 气隙飞行与扫描偏置' : '2. Standoff flight and aero lag'}
            </text>
            <text x="662" y="76" fill={pal.muted} fontSize="12" fontWeight="600">
              {zh ? '3. 润湿铺展与 Orchard 流平' : '3. Wetting and Orchard leveling'}
            </text>

            {/* === ZONE 1: PIEZO CAVITY HARDWARE CUTAWAY === */}
            <g transform="translate(52, 108)">
              {/* PZT actuator wall */}
              <rect x="24" y="12" width="150" height="22" fill={pal.subtle} stroke={pal.ink} strokeWidth="1.2" />
              <line x1="24" y1="23" x2="174" y2="23" stroke={pal.accent} strokeWidth="1.5" strokeDasharray="6 3" />

              {/* Ink chamber */}
              <path
                d="M 24 34 L 174 34 L 174 148 L 118 176 L 118 228 L 80 228 L 80 176 L 24 148 Z"
                fill={pal.accentSoft}
                stroke={pal.ink}
                strokeWidth="1.35"
              />

              {/* Nozzle plate cutaway hatching */}
              <rect x="0" y="176" width="80" height="52" fill={pal.subtle} stroke={pal.hairline} strokeWidth="1" />
              <rect x="118" y="176" width="80" height="52" fill={pal.subtle} stroke={pal.hairline} strokeWidth="1" />

              {/* Acoustic standing wave curve inside cavity */}
              <path
                d="M 42 96 Q 72 68 99 96 T 156 96"
                fill="none"
                stroke={pal.accent}
                strokeWidth="2"
              />

              {/* Meniscus & pinching ligament */}
              <path
                d="M 80 228 Q 99 242 118 228"
                fill="none"
                stroke={pal.accent}
                strokeWidth="2"
              />
              {scale1.isJetting && (
                <g>
                  <path
                    d="M 96 234 C 95 255 96 270 99 286 C 102 270 103 255 102 234"
                    fill={pal.accent}
                    fillOpacity="0.55"
                  />
                  <circle cx="99" cy="296" r="11" fill={pal.accent} />
                  {scale1.hasSatellite && (
                    <circle cx="99" cy="268" r="4.5" fill={pal.warn} />
                  )}
                </g>
              )}

              {/* Direct leader-dot callouts */}
              <circle cx="174" cy="23" r="3" fill={pal.ink} />
              <line x1="174" y1="23" x2="210" y2="23" stroke={pal.muted} strokeWidth="1" />
              <text x="216" y="20" fill={pal.ink} fontSize="12" fontWeight="600" style={haloStyle}>
                V = {scale1.effectiveDriveVoltageV.toFixed(1)} V
              </text>
              <text x="216" y="36" fill={pal.muted} fontSize="11">
                tₚ = {controls.pulseWidthNs} ns (tₐc = {scale1.acousticTransitNs.toFixed(0)} ns)
              </text>

              <circle cx="156" cy="96" r="3" fill={pal.accent} />
              <line x1="156" y1="96" x2="210" y2="96" stroke={pal.muted} strokeWidth="1" />
              <text x="216" y="93" fill={pal.ink} fontSize="12" fontWeight="600">
                P_men = {controls.meniscusPressureMbar.toFixed(1)} mbar
              </text>
              <text x="216" y="109" fill={pal.muted} fontSize="11">
                μ = {controls.viscosityMpaS.toFixed(1)} mPa·s · γ = {controls.surfaceTensionMnM.toFixed(0)} mN/m
              </text>

              <circle cx="110" cy="296" r="3" fill={pal.accent} />
              <line x1="110" y1="296" x2="152" y2="296" stroke={pal.muted} strokeWidth="1" />
              <text x="158" y="292" fill={pal.ink} fontSize="12" fontWeight="600">
                {scale1.idealCoalescedVolumePl.toFixed(2)} pL · {scale1.initialVelocityMS.toFixed(1)} m/s
              </text>
              <text x="158" y="308" fill={pal.muted} fontSize="11">
                Z = {scale1.zNumber.toFixed(1)} · We = {scale1.weber.toFixed(0)} · {controls.dpd}× dpd
              </text>
            </g>

            {/* === ZONE 2: AERODYNAMIC STANDOFF FLIGHT === */}
            <g transform="translate(362, 108)">
              {/* Moving nozzle orifice at top */}
              <rect x="28" y="12" width="54" height="22" fill={pal.subtle} stroke={pal.ink} strokeWidth="1.2" />
              <path d="M 86 23 L 146 23" stroke={pal.ink} strokeWidth="1.4" />
              <polygon points="146,19 154,23 146,27" fill={pal.ink} />
              <text x="160" y="27" fill={pal.ink} fontSize="12" fontWeight="600">
                V_scan = {controls.scanSpeedMmS} mm/s
              </text>

              {/* Standoff dimension H0 */}
              <line x1="14" y1="34" x2="14" y2="278" stroke={pal.muted} strokeWidth="1" />
              <line x1="9" y1="34" x2="19" y2="34" stroke={pal.muted} strokeWidth="1" />
              <line x1="9" y1="278" x2="19" y2="278" stroke={pal.muted} strokeWidth="1" />
              <text x="20" y="158" fill={pal.ink} fontSize="12" fontWeight="600" style={haloStyle}>
                H₀ = {controls.baseStandoffMm.toFixed(2)} mm
              </text>

              {/* Ideal vertical plumb line */}
              <line x1="55" y1="34" x2="55" y2="278" stroke={pal.hairline} strokeWidth="1.2" strokeDasharray="4 4" />

              {/* Curved ballistic trajectory (main drop) */}
              <path
                d="M 55 34 Q 112 145 148 278"
                fill="none"
                stroke={pal.accent}
                strokeWidth="2.4"
              />
              <circle cx="102" cy="140" r="6.5" fill={pal.accent} />
              <circle cx="148" cy="278" r="5" fill={pal.accent} />

              {/* Optional satellite slower trajectory */}
              {scale1.hasSatellite && (
                <g>
                  <path
                    d="M 55 34 Q 134 150 184 278"
                    fill="none"
                    stroke={pal.warn}
                    strokeWidth="1.6"
                    strokeDasharray="4 3"
                  />
                  <circle cx="128" cy="158" r="3.5" fill={pal.warn} />
                  <text x="140" y="156" fill={pal.warn} fontSize="11" fontWeight="600">
                    {zh ? '卫星滴偏轨' : 'Satellite drift'}
                  </text>
                </g>
              )}

              {/* Substrate plane */}
              <line x1="0" y1="278" x2="250" y2="278" stroke={pal.ink} strokeWidth="1.6" />
              <rect x="0" y="278" width="250" height="18" fill={pal.subtle} />

              {/* Lag bracket */}
              <line x1="55" y1="306" x2="148" y2="306" stroke={pal.accent} strokeWidth="1.4" />
              <line x1="55" y1="301" x2="55" y2="311" stroke={pal.accent} strokeWidth="1.4" />
              <line x1="148" y1="301" x2="148" y2="311" stroke={pal.accent} strokeWidth="1.4" />
              <text x="55" y="326" fill={pal.ink} fontSize="12" fontWeight="600">
                Δx_lag = {netLagUm.toFixed(1)} µm · t_f = {scale4.nominalFlightTimeUs.toFixed(0)} µs
              </text>
              <text x="55" y="342" fill={pal.muted} fontSize="11">
                v_imp = {scale4.impactVelocityMS.toFixed(2)} m/s · {swathPlan.passCount}P {swathPlan.latticeMode === 'hex' ? 'Hex' : 'Rect'}
              </text>
            </g>

            {/* === ZONE 3: WETTING & ORCHARD LEVELING === */}
            <g transform="translate(664, 108)">
              {/* Top sub-diagram: Initial sessile caps (t=0) */}
              <text x="0" y="14" fill={pal.muted} fontSize="11.5" fontWeight="600">
                {zh ? 't = 0 ms 初始铺展球冠' : 't = 0 ms initial sessile caps'}
              </text>
              <line x1="0" y1="108" x2="260" y2="108" stroke={pal.ink} strokeWidth="1.4" />
              {[48, 128, 208].map((cx) => (
                <path
                  key={cx}
                  d={`M ${cx - 38} 108 Q ${cx} 52 ${cx + 38} 108 Z`}
                  fill={pal.accentSoft}
                  stroke={pal.accent}
                  strokeWidth="1.6"
                />
              ))}
              {/* Pitch a dimension */}
              <line x1="48" y1="122" x2="128" y2="122" stroke={pal.muted} strokeWidth="1" />
              <line x1="48" y1="118" x2="48" y2="126" stroke={pal.muted} strokeWidth="1" />
              <line x1="128" y1="118" x2="128" y2="126" stroke={pal.muted} strokeWidth="1" />
              <text x="48" y="140" fill={pal.ink} fontSize="11.5" fontWeight="600">
                a = {levelingField.meanPitchUm.toFixed(0)} µm vs 2R = {dWetUm.toFixed(0)} µm
              </text>
              <text x="48" y="156" fill={pal.muted} fontSize="11">
                θ_c = {substrate.contactAngleDeg.toFixed(1)}° · {zh ? '并合率' : 'Coal'} {levelingField.coalescenceConnectivityPct.toFixed(0)}%
              </text>

              {/* Bottom sub-diagram: Leveled continuous film (t=400 ms) */}
              <text x="0" y="198" fill={pal.muted} fontSize="11.5" fontWeight="600">
                {zh ? 't = 400 ms Orchard 毛细流平后' : 't = 400 ms after Orchard leveling'}
              </text>
              <line x1="0" y1="278" x2="260" y2="278" stroke={pal.ink} strokeWidth="1.4" />
              <path
                d="M 10 278 L 10 236 C 50 231, 90 239, 130 235 C 170 231, 210 239, 250 236 L 250 278 Z"
                fill={pal.secondarySoft}
                stroke={pal.secondary}
                strokeWidth="1.8"
              />
              {/* Dry cured dashed reference */}
              <line x1="10" y1="254" x2="250" y2="254" stroke={pal.ink} strokeWidth="1.2" strokeDasharray="5 3" />
              <text x="12" y="298" fill={pal.ink} fontSize="12" fontWeight="600">
                {zh ? '流平率' : 'Planarization'} {levelingSeries.f400.planarizationRatioPct.toFixed(0)}% · τ = {tauLabel}
              </text>
              <text x="12" y="314" fill={pal.muted} fontSize="11">
                {zh ? '等效干膜' : 'Areal dry'} {levelingSeries.f400.arealMeanDryThicknessNm.toFixed(0)} nm · PV {levelingSeries.f400.peakToValleyNm.toFixed(0)} nm
              </text>
            </g>

            {/* Bottom minimal data note */}
            <line x1="36" y1="450" x2="924" y2="450" stroke={pal.hairline} />
            <text x="36" y="468" fill={pal.muted} fontSize="11">
              {zh
                ? `实时解算快照 · 求解耗时 ${snapshot.solveDurationMs.toFixed(2)} ms · 纯降阶解析物理模型 (ROM_ANALYTICAL_SI)`
                : `Live coupled snapshot · Solve ${snapshot.solveDurationMs.toFixed(2)} ms · Analytical reduced-order SI physics`}
            </text>
          </svg>
        )}

        {activeFigure === 'acoustics' && (() => {
          const trace = scale1.waveformTrace;
          const maxT = trace.length > 0 ? trace[trace.length - 1].tUs : 15;
          const maxV = Math.max(25, ...trace.map((pt) => Math.abs(pt.voltageV)));
          const maxP = Math.max(60, ...trace.map((pt) => Math.abs(pt.cavityPressureKpa)));
          const x0 = 76;
          const x1 = 910;
          const mapX = (t: number) => x0 + (t / Math.max(1e-3, maxT)) * (x1 - x0);

          // Top panel: V(t) y in [88, 224]
          const vyMid = 166;
          const vyHalf = 58;
          const mapVY = (v: number) => vyMid - (v / maxV) * vyHalf;
          const vPath = trace
            .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${mapX(pt.tUs).toFixed(1)} ${mapVY(pt.voltageV).toFixed(1)}`)
            .join(' ');

          // Bottom panel: p(t) y in [276, 412]
          const pyMid = 344;
          const pyHalf = 60;
          const mapPY = (p: number) => pyMid - (p / maxP) * pyHalf;
          const pPath = trace
            .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${mapX(pt.tUs).toFixed(1)} ${mapPY(pt.cavityPressureKpa).toFixed(1)}`)
            .join(' ');

          const tTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Number((f * maxT).toFixed(1)));
          const vThY = mapVY(preset.waveform.threshold_voltage_v);

          return (
            <svg
              ref={svgRef}
              viewBox="0 0 960 480"
              className="w-full h-full max-h-full"
              style={{ fontFamily: FONT_SANS }}
              role="img"
              aria-label={zh ? '压电波形与声腔压力对齐小倍图' : 'Aligned voltage and cavity pressure small multiples'}
            >
              <rect width="960" height="480" fill={pal.ground} />
              <text x="36" y="38" fill={pal.ink} fontSize="18" fontWeight="650" letterSpacing="-0.02em">
                {zh
                  ? `五段式驱动波形 V(t) 与声腔压力响应 p(t) 对齐小倍图 (${controls.dpd}× dpd)`
                  : `Aligned 5-phase drive waveform V(t) and cavity pressure p(t) (${controls.dpd}× dpd)`}
              </text>

              {/* Top Panel: Drive Voltage V(t) */}
              <text x={x0} y="74" fill={pal.ink} fontSize="12.5" fontWeight="600">
                {zh ? '驱动电压 V(t) [V]' : 'Drive voltage V(t) [V]'}
              </text>
              <line x1={x0} y1={vyMid} x2={x1} y2={vyMid} stroke={pal.hairline} strokeWidth="1" />
              <line x1={x0} y1={vThY} x2={x1} y2={vThY} stroke={pal.warn} strokeWidth="1" strokeDasharray="4 4" />
              <text x={x1 - 4} y={vThY - 5} textAnchor="end" fill={pal.warn} fontSize="11" style={haloStyle}>
                V_th = {preset.waveform.threshold_voltage_v.toFixed(1)} V
              </text>
              <path d={vPath} fill="none" stroke={pal.accent} strokeWidth="2.2" strokeLinejoin="round" />

              {/* Y ticks for V(t) */}
              {[maxV, 0, -maxV * 0.5].map((val) => (
                <text key={val} x={x0 - 10} y={mapVY(val) + 4} textAnchor="end" fill={pal.muted} fontSize="11">
                  {val.toFixed(0)}
                </text>
              ))}

              {/* Direct peak callout */}
              <text x={mapX(scale1.waveformPhases.dwellEndUs) + 8} y="96" fill={pal.accent} fontSize="11.5" fontWeight="600" style={haloStyle}>
                V_eff = {scale1.effectiveDriveVoltageV.toFixed(1)} V · tₚ = {controls.pulseWidthNs} ns
              </text>

              {/* Panel separator */}
              <line x1={x0} y1="246" x2={x1} y2="246" stroke={pal.hairline} />

              {/* Bottom Panel: Cavity Pressure p(t) */}
              <text x={x0} y="270" fill={pal.ink} fontSize="12.5" fontWeight="600">
                {zh ? '声腔压力响应 p(t) [kPa]' : 'Cavity acoustic pressure p(t) [kPa]'}
              </text>
              <line x1={x0} y1={pyMid} x2={x1} y2={pyMid} stroke={pal.hairline} strokeWidth="1" />
              <path d={pPath} fill="none" stroke={pal.secondary} strokeWidth="2.2" strokeLinejoin="round" />

              {[maxP, 0, -maxP].map((val) => (
                <text key={val} x={x0 - 10} y={mapPY(val) + 4} textAnchor="end" fill={pal.muted} fontSize="11">
                  {val.toFixed(0)}
                </text>
              ))}

              {/* Vertical event markers across both panels */}
              {[
                { t: scale1.waveformPhases.pushEndUs, label: zh ? '推墨结束' : 'Push end' },
                { t: scale1.strobeKinematics.meniscusRetractUs, label: `Ret ${scale1.strobeKinematics.meniscusRetractUs.toFixed(1)} µs` },
                { t: scale1.strobeKinematics.pinchOffUs, label: `Pinch ${scale1.strobeKinematics.pinchOffUs.toFixed(1)} µs` },
              ]
                .filter((ev) => ev.t <= maxT)
                .map((ev) => {
                  const ex = mapX(ev.t);
                  return (
                    <g key={ev.label}>
                      <line x1={ex} y1="84" x2={ex} y2="414" stroke={pal.hairline} strokeDasharray="3 3" />
                      <text x={ex + 4} y="286" fill={pal.muted} fontSize="10.5" style={haloStyle}>
                        {ev.label}
                      </text>
                    </g>
                  );
                })}

              {/* Shared X axis */}
              <line x1={x0} y1="418" x2={x1} y2="418" stroke={pal.ink} strokeWidth="1" />
              {tTicks.map((t) => (
                <g key={t} transform={`translate(${mapX(t)}, 418)`}>
                  <line y2="5" stroke={pal.ink} />
                  <text y="20" textAnchor="middle" fill={pal.muted} fontSize="11">
                    {t.toFixed(1)} µs
                  </text>
                </g>
              ))}

              <text x="36" y="466" fill={pal.muted} fontSize="11">
                {zh
                  ? `半波谐振脉宽 tₐc = ${scale1.acousticTransitNs.toFixed(0)} ns · 黏性阻尼 ζ = ${scale1.viscousDampingZeta.toFixed(2)} · 尾抑制系数 ${(scale1.tailBrakingFactor * 100).toFixed(0)}%`
                  : `Half-wave resonance tₐc = ${scale1.acousticTransitNs.toFixed(0)} ns · Viscous damping ζ = ${scale1.viscousDampingZeta.toFixed(2)} · Tail brake ${(scale1.tailBrakingFactor * 100).toFixed(0)}%`}
              </text>
            </svg>
          );
        })()}

        {activeFigure === 'derby' && (() => {
          // Log-log plot: X = Re [1 .. 1000], Y = Oh [0.02 .. 2.0]
          const x0 = 92;
          const x1 = 900;
          const y0 = 78;
          const y1 = 412;
          const logReMin = 0; // 1
          const logReMax = 3; // 1000
          const logOhMin = Math.log10(0.02);
          const logOhMax = Math.log10(2.0);

          const mapRe = (re: number) => {
            const lr = Math.log10(Math.max(1, Math.min(1000, re)));
            return x0 + ((lr - logReMin) / (logReMax - logReMin)) * (x1 - x0);
          };
          const mapOh = (oh: number) => {
            const lo = Math.log10(Math.max(0.02, Math.min(2.0, oh)));
            return y1 - ((lo - logOhMin) / (logOhMax - logOhMin)) * (y1 - y0);
          };

          // Printable window polygon: Oh in [0.1, 1.0], We >= 4 (Oh = 2/Re), Splash Oh = 50 / Re^1.25
          const polyPts: string[] = [];
          const steps = 28;
          // Left boundary: We = 4 -> Oh = 2 / Re, for Oh from 1.0 down to 0.1 (Re from 2 to 20)
          for (let i = 0; i <= steps; i += 1) {
            const oh = Math.pow(10, Math.log10(1.0) + (i / steps) * (Math.log10(0.1) - Math.log10(1.0)));
            const re = 2 / oh;
            polyPts.push(`${mapRe(re).toFixed(1)},${mapOh(oh).toFixed(1)}`);
          }
          // Right boundary: Splash We^0.5 * Re^0.25 = 50 -> Oh = 50 / Re^1.25, for Oh from 0.1 up to 1.0
          for (let i = 0; i <= steps; i += 1) {
            const oh = Math.pow(10, Math.log10(0.1) + (i / steps) * (Math.log10(1.0) - Math.log10(0.1)));
            const re = Math.pow(50 / oh, 1 / 1.25);
            polyPts.push(`${mapRe(re).toFixed(1)},${mapOh(oh).toFixed(1)}`);
          }

          const opRe = Math.max(1.2, Math.min(950, scale1.reynolds));
          const opOh = Math.max(0.022, Math.min(1.9, scale1.ohnesorge));
          const px = mapRe(opRe);
          const py = mapOh(opOh);

          return (
            <svg
              ref={svgRef}
              viewBox="0 0 960 480"
              className="w-full h-full max-h-full"
              style={{ fontFamily: FONT_SANS }}
              role="img"
              aria-label={zh ? 'Derby 无量纲适印窗口图' : 'Derby dimensionless printability map'}
            >
              <rect width="960" height="480" fill={pal.ground} />
              <text x="36" y="38" fill={pal.ink} fontSize="18" fontWeight="650" letterSpacing="-0.02em">
                {zh
                  ? `Derby (Re, Oh, Z) 适印窗口与当前工况定位 (Z = ${scale1.zNumber.toFixed(2)})`
                  : `Derby (Re, Oh, Z) printability window and live operating point (Z = ${scale1.zNumber.toFixed(2)})`}
              </text>

              {/* Subtle grid hairlines */}
              {[1, 10, 100, 1000].map((re) => (
                <g key={re}>
                  <line x1={mapRe(re)} y1={y0} x2={mapRe(re)} y2={y1} stroke={pal.hairline} />
                  <text x={mapRe(re)} y={y1 + 20} textAnchor="middle" fill={pal.muted} fontSize="11">
                    {re}
                  </text>
                </g>
              ))}
              {[0.02, 0.05, 0.1, 0.25, 0.5, 1.0, 2.0].map((oh) => (
                <g key={oh}>
                  <line x1={x0} y1={mapOh(oh)} x2={x1} y2={mapOh(oh)} stroke={pal.hairline} />
                  <text x={x0 - 10} y={mapOh(oh) + 4} textAnchor="end" fill={pal.muted} fontSize="11">
                    {oh}
                  </text>
                </g>
              ))}

              {/* Printable window polygon */}
              <polygon
                points={polyPts.join(' ')}
                fill={pal.secondarySoft}
                stroke={pal.secondary}
                strokeWidth="1.6"
              />
              <text x={mapRe(24)} y={mapOh(0.32)} fill={pal.secondary} fontSize="12.5" fontWeight="650" style={haloStyle}>
                {zh ? '稳定单滴适印区 (1 ≤ Z ≤ 10)' : 'Printable window (1 ≤ Z ≤ 10)'}
              </text>

              {/* Regime labels */}
              <text x={mapRe(3.2)} y={mapOh(1.45)} fill={pal.muted} fontSize="11.5">
                {zh ? '黏滞阻滞区 (Z < 1)' : 'Too viscous (Z < 1)'}
              </text>
              <text x={mapRe(3.0)} y={mapOh(0.18)} fill={pal.muted} fontSize="11.5">
                {zh ? '能量不足 (We < 4)' : 'Insufficient energy (We < 4)'}
              </text>
              <text x={mapRe(240)} y={mapOh(0.055)} fill={pal.muted} fontSize="11.5">
                {zh ? '卫星滴与高 We 飞溅区' : 'Satellites and splashing'}
              </text>

              {/* Axes */}
              <line x1={x0} y1={y1} x2={x1} y2={y1} stroke={pal.ink} strokeWidth="1.2" />
              <line x1={x0} y1={y0} x2={x0} y2={y1} stroke={pal.ink} strokeWidth="1.2" />
              <text x={(x0 + x1) / 2} y={y1 + 42} textAnchor="middle" fill={pal.ink} fontSize="12" fontWeight="600">
                Reynolds number Re = ρ v D / μ
              </text>
              <text
                x="28"
                y={(y0 + y1) / 2}
                textAnchor="middle"
                fill={pal.ink}
                fontSize="12"
                fontWeight="600"
                transform={`rotate(-90 28 ${(y0 + y1) / 2})`}
              >
                Ohnesorge number Oh = 1 / Z
              </text>

              {/* Live operating point with direct callout */}
              <line x1={px} y1={y1} x2={px} y2={py} stroke={pal.accent} strokeDasharray="3 3" strokeWidth="1" />
              <line x1={x0} y1={py} x2={px} y2={py} stroke={pal.accent} strokeDasharray="3 3" strokeWidth="1" />
              <circle cx={px} cy={py} r="12" fill={pal.accentSoft} />
              <circle cx={px} cy={py} r="5.5" fill={pal.accent} stroke={pal.ground} strokeWidth="2" />
              <text
                x={px > 680 ? px - 14 : px + 14}
                y={py - 8}
                textAnchor={px > 680 ? 'end' : 'start'}
                fill={pal.ink}
                fontSize="12.5"
                fontWeight="700"
                style={haloStyle}
              >
                {zh ? '当前工况' : 'Operating point'}: Z = {scale1.zNumber.toFixed(2)}
              </text>
              <text
                x={px > 680 ? px - 14 : px + 14}
                y={py + 10}
                textAnchor={px > 680 ? 'end' : 'start'}
                fill={pal.muted}
                fontSize="11"
                style={haloStyle}
              >
                Re = {scale1.reynolds.toFixed(1)} · We = {scale1.weber.toFixed(1)} · Oh = {scale1.ohnesorge.toFixed(3)}
              </text>
            </svg>
          );
        })()}

        {activeFigure === 'leveling' && (() => {
          const { points, prof400, profDry } = levelingSeries;
          // Left panel: PV(t) & Ra(t) kinetics [x: 72..444, y: 92..392]
          const lx0 = 72;
          const lx1 = 444;
          const y0 = 92;
          const y1 = 392;
          const maxPv = Math.max(20, ...points.map((p) => p.pvNm));
          const mapT = (t: number) => lx0 + (t / 2000) * (lx1 - lx0);
          const mapPvY = (nm: number) => y1 - (nm / maxPv) * (y1 - y0);

          const pvPath = points
            .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${mapT(p.tMs).toFixed(1)} ${mapPvY(p.pvNm).toFixed(1)}`)
            .join(' ');
          const raPath = points
            .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${mapT(p.tMs).toFixed(1)} ${mapPvY(p.raNm).toFixed(1)}`)
            .join(' ');

          // Right panel: Central 1D cross-section h(x) [x: 526..918, y: 92..392]
          const rx0 = 526;
          const rx1 = 918;
          const n = prof400.coordUm.length;
          let maxH = 20;
          for (let i = 0; i < n; i += 1) {
            if (prof400.h0Nm[i] > maxH) maxH = prof400.h0Nm[i];
            if (prof400.hWetNm[i] > maxH) maxH = prof400.hWetNm[i];
          }
          const minXUm = n > 0 ? prof400.coordUm[0] : -400;
          const maxXUm = n > 0 ? prof400.coordUm[n - 1] : 400;
          const mapCX = (u: number) => rx0 + ((u - minXUm) / Math.max(1, maxXUm - minXUm)) * (rx1 - rx0);
          const mapHY = (nm: number) => y1 - (nm / maxH) * (y1 - y0);

          const step = Math.max(1, Math.floor(n / 96));
          const buildProf = (arr: Float32Array) => {
            const segs: string[] = [];
            for (let i = 0; i < n; i += step) {
              segs.push(`${segs.length === 0 ? 'M' : 'L'} ${mapCX(prof400.coordUm[i]).toFixed(1)} ${mapHY(arr[i]).toFixed(1)}`);
            }
            return segs.join(' ');
          };
          const h0Path = buildProf(prof400.h0Nm);
          const h400Path = buildProf(prof400.hWetNm);
          const hDryPath = buildProf(profDry.hDryNm);

          const lastPt = points[points.length - 1];

          return (
            <svg
              ref={svgRef}
              viewBox="0 0 960 480"
              className="w-full h-full max-h-full"
              style={{ fontFamily: FONT_SANS }}
              role="img"
              aria-label={zh ? 'Orchard 薄膜流平动力学与中心截面图' : 'Orchard leveling kinetics and central cross-section'}
            >
              <rect width="960" height="480" fill={pal.ground} />
              <text x="36" y="38" fill={pal.ink} fontSize="18" fontWeight="650" letterSpacing="-0.02em">
                {zh
                  ? `2D 谱域 Orchard 流平衰减与中心高度剖面 (τ = ${tauLabel})`
                  : `2D spectral Orchard leveling decay and central film profile (τ = ${tauLabel})`}
              </text>

              {/* Left Panel: Kinetics */}
              <text x={lx0} y="76" fill={pal.ink} fontSize="12.5" fontWeight="600">
                {zh ? '峰谷差 PV(t) 与粗糙度 Ra(t) 衰减 [nm]' : 'Peak-to-valley PV(t) and roughness Ra(t) [nm]'}
              </text>
              {[0, 0.5, 1].map((f) => {
                const y = y1 - f * (y1 - y0);
                return (
                  <g key={f}>
                    <line x1={lx0} y1={y} x2={lx1} y2={y} stroke={pal.hairline} />
                    <text x={lx0 - 8} y={y + 4} textAnchor="end" fill={pal.muted} fontSize="11">
                      {(f * maxPv).toFixed(0)}
                    </text>
                  </g>
                );
              })}
              <line x1={lx0} y1={y1} x2={lx1} y2={y1} stroke={pal.ink} strokeWidth="1.2" />
              <line x1={lx0} y1={y0} x2={lx0} y2={y1} stroke={pal.ink} strokeWidth="1.2" />

              {levelingField.characteristicLevelingTimeMs > 0 && levelingField.characteristicLevelingTimeMs <= 2000 && (
                <g>
                  <line
                    x1={mapT(levelingField.characteristicLevelingTimeMs)}
                    y1={y0}
                    x2={mapT(levelingField.characteristicLevelingTimeMs)}
                    y2={y1}
                    stroke={pal.warn}
                    strokeDasharray="4 3"
                  />
                  <text
                    x={mapT(levelingField.characteristicLevelingTimeMs) + 5}
                    y={y0 + 16}
                    fill={pal.warn}
                    fontSize="11"
                    fontWeight="600"
                    style={haloStyle}
                  >
                    τ = {tauLabel}
                  </text>
                </g>
              )}

              <path d={pvPath} fill="none" stroke={pal.accent} strokeWidth="2.4" />
              <path d={raPath} fill="none" stroke={pal.secondary} strokeWidth="1.8" strokeDasharray="5 3" />

              {/* Direct endpoint labels */}
              <text x={lx1 - 4} y={mapPvY(lastPt.pvNm) - 8} textAnchor="end" fill={pal.accent} fontSize="11.5" fontWeight="650" style={haloStyle}>
                PV(2s) = {lastPt.pvNm.toFixed(0)} nm
              </text>
              <text x={lx1 - 4} y={mapPvY(lastPt.raNm) + 14} textAnchor="end" fill={pal.secondary} fontSize="11" fontWeight="600" style={haloStyle}>
                Ra(2s) = {lastPt.raNm.toFixed(0)} nm
              </text>

              {[0, 500, 1000, 1500, 2000].map((t) => (
                <g key={t} transform={`translate(${mapT(t)}, ${y1})`}>
                  <line y2="5" stroke={pal.ink} />
                  <text y="20" textAnchor="middle" fill={pal.muted} fontSize="11">
                    {t} ms
                  </text>
                </g>
              ))}

              {/* Right Panel: 1D Cross-Section */}
              <text x={rx0} y="76" fill={pal.ink} fontSize="12.5" fontWeight="600">
                {zh ? `中心截面 h(x) [nm] · 视场 ${levelingField.patchSizeMm.toFixed(2)} mm` : `Central profile h(x) [nm] · ${levelingField.patchSizeMm.toFixed(2)} mm ROI`}
              </text>
              {[0, 0.5, 1].map((f) => {
                const y = y1 - f * (y1 - y0);
                return (
                  <g key={f}>
                    <line x1={rx0} y1={y} x2={rx1} y2={y} stroke={pal.hairline} />
                    <text x={rx0 - 8} y={y + 4} textAnchor="end" fill={pal.muted} fontSize="11">
                      {(f * maxH).toFixed(0)}
                    </text>
                  </g>
                );
              })}
              <line x1={rx0} y1={y1} x2={rx1} y2={y1} stroke={pal.ink} strokeWidth="1.2" />
              <line x1={rx0} y1={y0} x2={rx0} y2={y1} stroke={pal.ink} strokeWidth="1.2" />

              <path d={h0Path} fill="none" stroke={pal.muted} strokeOpacity="0.55" strokeWidth="1.3" strokeDasharray="3 3" />
              <path d={h400Path} fill="none" stroke={pal.accent} strokeWidth="2.2" />
              <path d={hDryPath} fill="none" stroke={pal.secondary} strokeWidth="1.8" />

              {/* Direct inline legend at top right of right panel */}
              <g transform={`translate(${rx1 - 210}, ${y0 + 12})`}>
                <line x1="0" y1="0" x2="18" y2="0" stroke={pal.muted} strokeWidth="1.4" strokeDasharray="3 3" />
                <text x="24" y="4" fill={pal.muted} fontSize="11" style={haloStyle}>t = 0 ms</text>
                <line x1="78" y1="0" x2="96" y2="0" stroke={pal.accent} strokeWidth="2.2" />
                <text x="102" y="4" fill={pal.accent} fontSize="11" fontWeight="600" style={haloStyle}>400 ms</text>
                <line x1="154" y1="0" x2="172" y2="0" stroke={pal.secondary} strokeWidth="1.8" />
                <text x="178" y="4" fill={pal.secondary} fontSize="11" fontWeight="600" style={haloStyle}>{zh ? '干膜' : 'Dry'}</text>
              </g>

              {[-0.5, 0, 0.5].map((f) => {
                const um = f * levelingField.patchSizeMm * 1000;
                return (
                  <g key={f} transform={`translate(${mapCX(um)}, ${y1})`}>
                    <line y2="5" stroke={pal.ink} />
                    <text y="20" textAnchor="middle" fill={pal.muted} fontSize="11">
                      {um.toFixed(0)} µm
                    </text>
                  </g>
                );
              })}

              <text x="36" y="466" fill={pal.muted} fontSize="11">
                {zh
                  ? `质量守恒误差 ${levelingSeries.f400.volumeConservationErrorPct.toFixed(3)}% · 并合连通率 ${levelingField.coalescenceConnectivityPct.toFixed(0)}% · 等效干膜 ${levelingSeries.f400.arealMeanDryThicknessNm.toFixed(1)} nm`
                  : `Volume conservation error ${levelingSeries.f400.volumeConservationErrorPct.toFixed(3)}% · Coalescence ${levelingField.coalescenceConnectivityPct.toFixed(0)}% · Areal dry ${levelingSeries.f400.arealMeanDryThicknessNm.toFixed(1)} nm`}
              </text>
            </svg>
          );
        })()}
      </div>
    </div>
  );
};
