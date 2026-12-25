import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Download, FileCode, FileImage, Printer, Table2 } from 'lucide-react';
import type { CoupledTwinSnapshot } from '../../contracts/index.ts';
import { evaluateLevelingAtTime, extractCrossSection } from '../../domains/index.ts';
import type { Language } from '../../utils/themeAndI18n.ts';
import type { ActiveStage } from '../HeaderBar';
import { formatOrchardTauCompact } from '../stages/stage3TimelineHelpers';
import { escapeHtml, sanitizeSvgDataUri } from './reportHtmlHelpers';

export { escapeHtml };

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
      warn: '#945d1e',
      alert: '#b4343b',
    };
  }
  return {
    ground: '#0b0d11',
    subtle: '#12161d',
    ink: '#f2f4f7',
    muted: '#939ead',
    hairline: '#232933',
    accent: '#4cc3d9',
    accentSoft: 'rgba(76, 195, 217, 0.14)',
    secondary: '#58c096',
    secondarySoft: 'rgba(88, 192, 150, 0.14)',
    warn: '#e3ab62',
    alert: '#ee7a7f',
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

function serializeSvgToDataUri(svgEl: SVGSVGElement): string {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const vb = svgEl.viewBox.baseVal;
  const w = vb && vb.width > 0 ? vb.width : 960;
  const h = vb && vb.height > 0 ? vb.height : 460;
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(h));
  const xml = new XMLSerializer().serializeToString(clone);
  const utf8Bytes = new TextEncoder().encode(xml);
  let binary = '';
  for (let i = 0; i < utf8Bytes.length; i += 1) {
    binary += String.fromCharCode(utf8Bytes[i]);
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

function exportSvgElement(
  svgEl: SVGSVGElement,
  filename: string,
  format: 'svg' | 'png',
  ground: string
): void {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const vb = svgEl.viewBox.baseVal;
  const w = vb && vb.width > 0 ? vb.width : 960;
  const h = vb && vb.height > 0 ? vb.height : 460;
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
  onSelectStage: (stage: ActiveStage) => void;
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
  const [showTable, setShowTable] = useState<boolean>(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const hiddenReportContainerRef = useRef<HTMLDivElement | null>(null);

  const effectiveDark = isNight && !paperWhite;
  const pal = useMemo(() => getSubtractivePalette(effectiveDark), [effectiveDark]);
  const whitePal = useMemo(() => getSubtractivePalette(false), []);
  const { preset, controls, scale1, scale4, swathPlan, substrate, levelingField } = snapshot;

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
      label: zh ? '硬件耦合剖面图' : 'Coupled cutaway',
      stageTarget: 'jetting',
      stageCta: zh ? '调出墨与工作距' : 'Tune jet & gap',
      slug: 'openjettwin-coupled-cutaway',
    },
    {
      id: 'acoustics',
      label: zh ? '声腔波形小倍图' : 'Waveform multiples',
      stageTarget: 'jetting',
      stageCta: zh ? '调声腔波形' : 'Tune waveform',
      slug: 'openjettwin-acoustics-multiples',
    },
    {
      id: 'derby',
      label: zh ? 'Derby 适印窗口' : 'Derby regime map',
      stageTarget: 'plan',
      stageCta: zh ? '调打印方案' : 'Tune print plan',
      slug: 'openjettwin-derby-regime',
    },
    {
      id: 'leveling',
      label: zh ? 'Orchard 流平动力学' : 'Orchard leveling',
      stageTarget: 'leveling',
      stageCta: zh ? '调铺展与流平' : 'Tune leveling',
      slug: 'openjettwin-orchard-leveling',
    },
  ];

  const activeMeta = figureTabs.find((t) => t.id === activeFigure) ?? figureTabs[0];

  const handleExport = (format: 'svg' | 'png') => {
    if (!svgRef.current) return;
    exportSvgElement(svgRef.current, activeMeta.slug, format, pal.ground);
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

  const summaryRows = useMemo(
    () => [
      {
        domain: zh ? '压电声腔与微滴成型' : 'Piezo cavity and drop formation',
        primary: `V = ${scale1.effectiveDriveVoltageV.toFixed(1)} V, tₚ = ${controls.pulseWidthNs} ns (${controls.dpd}× dpd)`,
        output: `${scale1.idealCoalescedVolumePl.toFixed(2)} pL, ${scale1.initialVelocityMS.toFixed(1)} m/s`,
        criterion: `Z = ${scale1.zNumber.toFixed(2)}, We = ${scale1.weber.toFixed(1)}`,
      },
      {
        domain: zh ? '工作距气动飞行与偏置' : 'Standoff flight and aero lag',
        primary: `H₀ = ${controls.baseStandoffMm.toFixed(2)} mm, V = ${controls.scanSpeedMmS} mm/s`,
        output: `Δx = ${netLagUm.toFixed(1)} µm, t = ${scale4.nominalFlightTimeUs.toFixed(0)} µs`,
        criterion: `v = ${scale4.impactVelocityMS.toFixed(2)} m/s`,
      },
      {
        domain: zh ? '多趟点阵与三相排程' : 'Multi-pass lattice and phase schedule',
        primary: `${swathPlan.passCount}P ${swathPlan.latticeMode === 'hex' ? 'Hex' : 'Rect'}, ${preset.geometry.native_npi} NPI`,
        output: `a = ${levelingField.meanPitchUm.toFixed(0)} µm, 2R = ${dWetUm.toFixed(0)} µm`,
        criterion: `${scale4.dots.length} ${zh ? '落点' : 'drops'}, ${scale4.fieldCycleTimeS.toFixed(2)} s`,
      },
      {
        domain: zh ? '谱域 Orchard 薄膜流平' : 'Spectral Orchard thin-film leveling',
        primary: `θ = ${substrate.contactAngleDeg.toFixed(1)}°, φ = ${Math.round(substrate.nonVolatileSolidsRatio * 100)}%`,
        output: `PV(0.4 s) = ${levelingSeries.f400.peakToValleyNm.toFixed(0)} nm, τ = ${tauLabel}`,
        criterion: `${zh ? '并合' : 'Coal'} ${levelingField.coalescenceConnectivityPct.toFixed(0)}%, ${zh ? '干膜' : 'dry'} ${levelingSeries.f400.arealMeanDryThicknessNm.toFixed(1)} nm`,
      },
    ],
    [
      controls.baseStandoffMm,
      controls.dpd,
      controls.pulseWidthNs,
      controls.scanSpeedMmS,
      dWetUm,
      levelingField.coalescenceConnectivityPct,
      levelingField.meanPitchUm,
      levelingSeries.f400.arealMeanDryThicknessNm,
      levelingSeries.f400.peakToValleyNm,
      netLagUm,
      preset.geometry.native_npi,
      scale1.effectiveDriveVoltageV,
      scale1.idealCoalescedVolumePl,
      scale1.initialVelocityMS,
      scale1.weber,
      scale1.zNumber,
      scale4.dots.length,
      scale4.fieldCycleTimeS,
      scale4.impactVelocityMS,
      scale4.nominalFlightTimeUs,
      substrate.contactAngleDeg,
      substrate.nonVolatileSolidsRatio,
      swathPlan.latticeMode,
      swathPlan.passCount,
      tauLabel,
      zh,
    ]
  );

  // Reusable subtractive SVG figure builder (zero in-canvas footers, zero raw slugs, proper <tspan> subscripts)
  const renderFigureSvg = (
    figId: ResearchFigureId,
    p: SubtractivePalette,
    attachRef?: React.Ref<SVGSVGElement>
  ) => {
    const halo: React.CSSProperties = {
      paintOrder: 'stroke',
      stroke: p.ground,
      strokeWidth: 4,
      strokeLinejoin: 'round',
      fontVariantNumeric: 'tabular-nums',
    };

    if (figId === 'cutaway') {
      return (
        <svg
          ref={attachRef}
          viewBox="0 0 960 446"
          className="w-full h-full max-h-full"
          style={{ fontFamily: FONT_SANS, fontVariantNumeric: 'tabular-nums' }}
          role="img"
          aria-label={zh ? '压电喷头到基底薄膜的耦合剖面图' : 'Coupled piezo printhead to thin-film cutaway'}
        >
          <rect width="960" height="446" fill={p.ground} />

          <text x="36" y="38" fill={p.ink} fontSize="18" fontWeight="650" letterSpacing="-0.02em">
            {zh
              ? `压电声腔出墨至基底薄膜流平耦合剖面 (${preset.geometry.native_npi} NPI)`
              : `Coupled piezo jetting, standoff ballistics, and thin-film leveling (${preset.geometry.native_npi} NPI)`}
          </text>

          <line x1="335" y1="64" x2="335" y2="424" stroke={p.hairline} strokeDasharray="3 4" />
          <line x1="640" y1="64" x2="640" y2="424" stroke={p.hairline} strokeDasharray="3 4" />

          <text x="36" y="76" fill={p.muted} fontSize="12.5" fontWeight="600">
            {zh ? '压电声腔与喷孔弯月面' : 'Piezo cavity and orifice meniscus'}
          </text>
          <text x="358" y="76" fill={p.muted} fontSize="12.5" fontWeight="600">
            {zh ? '气隙飞行与扫描偏置' : 'Standoff flight and aerodynamic lag'}
          </text>
          <text x="662" y="76" fill={p.muted} fontSize="12.5" fontWeight="600">
            {zh ? '润湿铺展与毛细流平' : 'Wetting and Orchard capillary leveling'}
          </text>

          {/* Zone A: Piezo Cavity Cutaway */}
          <g transform="translate(52, 102)">
            <rect x="24" y="12" width="150" height="22" fill={p.subtle} stroke={p.ink} strokeWidth="1.2" />
            <line x1="24" y1="23" x2="174" y2="23" stroke={p.accent} strokeWidth="1.5" strokeDasharray="6 3" />

            <path
              d="M 24 34 L 174 34 L 174 148 L 118 176 L 118 228 L 80 228 L 80 176 L 24 148 Z"
              fill={p.accentSoft}
              stroke={p.ink}
              strokeWidth="1.35"
            />
            <rect x="0" y="176" width="80" height="52" fill={p.subtle} stroke={p.hairline} strokeWidth="1" />
            <rect x="118" y="176" width="80" height="52" fill={p.subtle} stroke={p.hairline} strokeWidth="1" />

            <path d="M 42 96 Q 72 68 99 96 T 156 96" fill="none" stroke={p.accent} strokeWidth="2" />
            <path d="M 80 228 Q 99 242 118 228" fill="none" stroke={p.accent} strokeWidth="2" />

            {scale1.isJetting && (
              <g>
                <path
                  d="M 96 234 C 95 255 96 270 99 286 C 102 270 103 255 102 234"
                  fill={p.accent}
                  fillOpacity="0.55"
                />
                <circle cx="99" cy="296" r="11" fill={p.accent} />
                {scale1.hasSatellite && <circle cx="99" cy="268" r="4.5" fill={p.warn} />}
              </g>
            )}

            <circle cx="174" cy="23" r="3" fill={p.ink} />
            <line x1="174" y1="23" x2="206" y2="23" stroke={p.muted} strokeWidth="1" />
            <text x="212" y="20" fill={p.ink} fontSize="12" fontWeight="600" style={halo}>
              V = {scale1.effectiveDriveVoltageV.toFixed(1)} V
            </text>
            <text x="212" y="37" fill={p.muted} fontSize="11.5">
              t<tspan dy="3" fontSize="9">p</tspan><tspan dy="-3"> = {controls.pulseWidthNs} ns</tspan>
            </text>

            <circle cx="156" cy="96" r="3" fill={p.accent} />
            <line x1="156" y1="96" x2="206" y2="96" stroke={p.muted} strokeWidth="1" />
            <text x="212" y="93" fill={p.ink} fontSize="12" fontWeight="600">
              P<tspan dy="3" fontSize="9">men</tspan><tspan dy="-3"> = {controls.meniscusPressureMbar.toFixed(1)} mbar</tspan>
            </text>
            <text x="212" y="110" fill={p.muted} fontSize="11.5">
              μ = {controls.viscosityMpaS.toFixed(1)} mPa·s
            </text>

            <circle cx="110" cy="296" r="3" fill={p.accent} />
            <line x1="110" y1="296" x2="148" y2="296" stroke={p.muted} strokeWidth="1" />
            <text x="154" y="292" fill={p.ink} fontSize="12" fontWeight="600">
              {scale1.idealCoalescedVolumePl.toFixed(2)} pL · {scale1.initialVelocityMS.toFixed(1)} m/s
            </text>
            <text x="154" y="309" fill={p.muted} fontSize="11.5">
              Z = {scale1.zNumber.toFixed(1)} · We = {scale1.weber.toFixed(0)} · {controls.dpd}× dpd
            </text>
          </g>

          {/* Zone B: Aerodynamic Standoff Flight */}
          <g transform="translate(362, 102)">
            <rect x="28" y="12" width="54" height="22" fill={p.subtle} stroke={p.ink} strokeWidth="1.2" />
            <path d="M 86 23 L 142 23" stroke={p.ink} strokeWidth="1.4" />
            <polygon points="142,19 150,23 142,27" fill={p.ink} />
            <text x="156" y="27" fill={p.ink} fontSize="12" fontWeight="600">
              V<tspan dy="3" fontSize="9">scan</tspan><tspan dy="-3"> = {controls.scanSpeedMmS} mm/s</tspan>
            </text>

            <line x1="14" y1="34" x2="14" y2="268" stroke={p.muted} strokeWidth="1" />
            <line x1="9" y1="34" x2="19" y2="34" stroke={p.muted} strokeWidth="1" />
            <line x1="9" y1="268" x2="19" y2="268" stroke={p.muted} strokeWidth="1" />
            <text x="20" y="154" fill={p.ink} fontSize="12" fontWeight="600" style={halo}>
              H₀ = {controls.baseStandoffMm.toFixed(2)} mm
            </text>

            <line x1="55" y1="34" x2="55" y2="268" stroke={p.hairline} strokeWidth="1.2" strokeDasharray="4 4" />
            <path d="M 55 34 Q 112 140 148 268" fill="none" stroke={p.accent} strokeWidth="2.4" />
            <circle cx="102" cy="136" r="6.5" fill={p.accent} />
            <circle cx="148" cy="268" r="5" fill={p.accent} />

            {scale1.hasSatellite && (
              <g>
                <path
                  d="M 55 34 Q 134 146 184 268"
                  fill="none"
                  stroke={p.warn}
                  strokeWidth="1.6"
                  strokeDasharray="4 3"
                />
                <circle cx="128" cy="152" r="3.5" fill={p.warn} />
                <text x="140" y="150" fill={p.warn} fontSize="11.5" fontWeight="600">
                  {zh ? '卫星滴偏轨' : 'Satellite drift'}
                </text>
              </g>
            )}

            <line x1="0" y1="268" x2="250" y2="268" stroke={p.ink} strokeWidth="1.6" />
            <rect x="0" y="268" width="250" height="16" fill={p.subtle} />

            <line x1="55" y1="296" x2="148" y2="296" stroke={p.accent} strokeWidth="1.4" />
            <line x1="55" y1="291" x2="55" y2="301" stroke={p.accent} strokeWidth="1.4" />
            <line x1="148" y1="291" x2="148" y2="301" stroke={p.accent} strokeWidth="1.4" />
            <text x="55" y="316" fill={p.ink} fontSize="12" fontWeight="600">
              Δx = {netLagUm.toFixed(1)} µm · t<tspan dy="3" fontSize="9">f</tspan><tspan dy="-3"> = {scale4.nominalFlightTimeUs.toFixed(0)} µs</tspan>
            </text>
          </g>

          {/* Zone C: Wetting & Orchard Leveling */}
          <g transform="translate(664, 102)">
            <text x="0" y="14" fill={p.muted} fontSize="11.5" fontWeight="600">
              {zh ? 't = 0 ms 初始铺展球冠' : 't = 0 ms initial sessile caps'}
            </text>
            <line x1="0" y1="104" x2="260" y2="104" stroke={p.ink} strokeWidth="1.4" />
            {[48, 128, 208].map((cx) => (
              <path
                key={cx}
                d={`M ${cx - 38} 104 Q ${cx} 50 ${cx + 38} 104 Z`}
                fill={p.accentSoft}
                stroke={p.accent}
                strokeWidth="1.6"
              />
            ))}
            <line x1="48" y1="118" x2="128" y2="118" stroke={p.muted} strokeWidth="1" />
            <line x1="48" y1="114" x2="48" y2="122" stroke={p.muted} strokeWidth="1" />
            <line x1="128" y1="114" x2="128" y2="122" stroke={p.muted} strokeWidth="1" />
            <text x="48" y="136" fill={p.ink} fontSize="11.5" fontWeight="600">
              a = {levelingField.meanPitchUm.toFixed(0)} µm · 2R = {dWetUm.toFixed(0)} µm
            </text>
            <text x="48" y="153" fill={p.muted} fontSize="11.5">
              θ<tspan dy="3" fontSize="9">c</tspan><tspan dy="-3"> = {substrate.contactAngleDeg.toFixed(1)}° · {zh ? '并合率' : 'Coal'} {levelingField.coalescenceConnectivityPct.toFixed(0)}%</tspan>
            </text>

            <text x="0" y="192" fill={p.muted} fontSize="11.5" fontWeight="600">
              {zh ? 't = 400 ms 毛细流平后' : 't = 400 ms leveled film'}
            </text>
            <line x1="0" y1="268" x2="260" y2="268" stroke={p.ink} strokeWidth="1.4" />
            <path
              d="M 10 268 L 10 228 C 50 223, 90 231, 130 227 C 170 223, 210 231, 250 228 L 250 268 Z"
              fill={p.secondarySoft}
              stroke={p.secondary}
              strokeWidth="1.8"
            />
            <line x1="10" y1="245" x2="250" y2="245" stroke={p.ink} strokeWidth="1.2" strokeDasharray="5 3" />
            <text x="10" y="290" fill={p.ink} fontSize="12" fontWeight="600">
              {zh ? '流平率' : 'Planarization'} {levelingSeries.f400.planarizationRatioPct.toFixed(0)}% · τ = {tauLabel}
            </text>
            <text x="10" y="307" fill={p.muted} fontSize="11.5">
              {zh ? '等效干膜' : 'Areal dry'} {levelingSeries.f400.arealMeanDryThicknessNm.toFixed(0)} nm · PV {levelingSeries.f400.peakToValleyNm.toFixed(0)} nm
            </text>
          </g>
        </svg>
      );
    }

    if (figId === 'acoustics') {
      const trace = scale1.waveformTrace;
      const maxT = trace.length > 0 ? trace[trace.length - 1].tUs : 15;
      const maxV = Math.max(25, ...trace.map((pt) => Math.abs(pt.voltageV)));
      const maxP = Math.max(60, ...trace.map((pt) => Math.abs(pt.cavityPressureKpa)));
      const x0 = 76;
      const x1 = 916;
      const mapX = (t: number) => x0 + (t / Math.max(1e-3, maxT)) * (x1 - x0);

      const vyMid = 160;
      const vyHalf = 58;
      const mapVY = (v: number) => vyMid - (v / maxV) * vyHalf;
      const vPath = trace
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${mapX(pt.tUs).toFixed(1)} ${mapVY(pt.voltageV).toFixed(1)}`)
        .join(' ');

      const pyMid = 334;
      const pyHalf = 58;
      const mapPY = (pr: number) => pyMid - (pr / maxP) * pyHalf;
      const pPath = trace
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${mapX(pt.tUs).toFixed(1)} ${mapPY(pt.cavityPressureKpa).toFixed(1)}`)
        .join(' ');

      const tTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Number((f * maxT).toFixed(1)));
      const vThY = mapVY(preset.waveform.threshold_voltage_v);

      return (
        <svg
          ref={attachRef}
          viewBox="0 0 960 446"
          className="w-full h-full max-h-full"
          style={{ fontFamily: FONT_SANS, fontVariantNumeric: 'tabular-nums' }}
          role="img"
          aria-label={zh ? '压电波形与声腔压力对齐小倍图' : 'Aligned voltage and cavity pressure small multiples'}
        >
          <rect width="960" height="446" fill={p.ground} />
          <text x="36" y="38" fill={p.ink} fontSize="18" fontWeight="650" letterSpacing="-0.02em">
            {zh
              ? `五段式驱动波形 V(t) 与声腔压力响应 p(t) 对齐小倍图 (${controls.dpd}× dpd)`
              : `Aligned five-phase drive waveform V(t) and cavity pressure p(t) (${controls.dpd}× dpd)`}
          </text>

          <text x={x0} y="74" fill={p.ink} fontSize="12.5" fontWeight="600">
            {zh ? '驱动电压 V(t) [V]' : 'Drive voltage V(t) [V]'}
          </text>
          <line x1={x0} y1={vyMid} x2={x1} y2={vyMid} stroke={p.hairline} strokeWidth="1" />
          <line x1={x0} y1={vThY} x2={x1} y2={vThY} stroke={p.warn} strokeWidth="1" strokeDasharray="4 4" />
          <text x={x1 - 4} y={vThY - 6} textAnchor="end" fill={p.warn} fontSize="11.5" style={halo}>
            V<tspan dy="3" fontSize="9">th</tspan><tspan dy="-3"> = {preset.waveform.threshold_voltage_v.toFixed(1)} V</tspan>
          </text>
          <path d={vPath} fill="none" stroke={p.accent} strokeWidth="2.2" strokeLinejoin="round" />

          {[maxV, 0, -maxV * 0.5].map((val) => (
            <text key={val} x={x0 - 10} y={mapVY(val) + 4} textAnchor="end" fill={p.muted} fontSize="11.5">
              {val.toFixed(0)}
            </text>
          ))}

          <text x={mapX(scale1.waveformPhases.dwellEndUs) + 8} y="96" fill={p.accent} fontSize="12" fontWeight="600" style={halo}>
            V = {scale1.effectiveDriveVoltageV.toFixed(1)} V · t<tspan dy="3" fontSize="9">p</tspan><tspan dy="-3"> = {controls.pulseWidthNs} ns</tspan>
          </text>

          <line x1={x0} y1="238" x2={x1} y2="238" stroke={p.hairline} />

          <text x={x0} y="264" fill={p.ink} fontSize="12.5" fontWeight="600">
            {zh ? '声腔压力响应 p(t) [kPa]' : 'Cavity acoustic pressure p(t) [kPa]'}
          </text>
          <line x1={x0} y1={pyMid} x2={x1} y2={pyMid} stroke={p.hairline} strokeWidth="1" />
          <path d={pPath} fill="none" stroke={p.secondary} strokeWidth="2.2" strokeLinejoin="round" />

          {[maxP, 0, -maxP].map((val) => (
            <text key={val} x={x0 - 10} y={mapPY(val) + 4} textAnchor="end" fill={p.muted} fontSize="11.5">
              {val.toFixed(0)}
            </text>
          ))}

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
                  <line x1={ex} y1="84" x2={ex} y2="404" stroke={p.hairline} strokeDasharray="3 3" />
                  <text x={ex + 4} y="280" fill={p.muted} fontSize="11" style={halo}>
                    {ev.label}
                  </text>
                </g>
              );
            })}

          <line x1={x0} y1="408" x2={x1} y2="408" stroke={p.ink} strokeWidth="1" />
          {tTicks.map((t) => (
            <g key={t} transform={`translate(${mapX(t)}, 408)`}>
              <line y2="5" stroke={p.ink} />
              <text y="20" textAnchor="middle" fill={p.muted} fontSize="11.5">
                {t.toFixed(1)} µs
              </text>
            </g>
          ))}
        </svg>
      );
    }

    if (figId === 'derby') {
      const x0 = 92;
      const x1 = 910;
      const y0 = 76;
      const y1 = 396;
      const logReMin = 0;
      const logReMax = 3;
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

      const polyPts: string[] = [];
      const steps = 28;
      for (let i = 0; i <= steps; i += 1) {
        const oh = Math.pow(10, Math.log10(1.0) + (i / steps) * (Math.log10(0.1) - Math.log10(1.0)));
        const re = 2 / oh;
        polyPts.push(`${mapRe(re).toFixed(1)},${mapOh(oh).toFixed(1)}`);
      }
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
          ref={attachRef}
          viewBox="0 0 960 446"
          className="w-full h-full max-h-full"
          style={{ fontFamily: FONT_SANS, fontVariantNumeric: 'tabular-nums' }}
          role="img"
          aria-label={zh ? 'Derby 无量纲适印窗口图' : 'Derby dimensionless printability map'}
        >
          <rect width="960" height="446" fill={p.ground} />
          <text x="36" y="38" fill={p.ink} fontSize="18" fontWeight="650" letterSpacing="-0.02em">
            {zh
              ? `Derby 无量纲适印窗口与当前工况定位 (Z = ${scale1.zNumber.toFixed(2)})`
              : `Derby dimensionless printability window and live operating point (Z = ${scale1.zNumber.toFixed(2)})`}
          </text>

          {[1, 10, 100, 1000].map((re) => (
            <g key={re}>
              <line x1={mapRe(re)} y1={y0} x2={mapRe(re)} y2={y1} stroke={p.hairline} />
              <text x={mapRe(re)} y={y1 + 20} textAnchor="middle" fill={p.muted} fontSize="11.5">
                {re}
              </text>
            </g>
          ))}
          {[0.02, 0.05, 0.1, 0.25, 0.5, 1.0, 2.0].map((oh) => (
            <g key={oh}>
              <line x1={x0} y1={mapOh(oh)} x2={x1} y2={mapOh(oh)} stroke={p.hairline} />
              <text x={x0 - 10} y={mapOh(oh) + 4} textAnchor="end" fill={p.muted} fontSize="11.5">
                {oh}
              </text>
            </g>
          ))}

          <polygon points={polyPts.join(' ')} fill={p.secondarySoft} stroke={p.secondary} strokeWidth="1.6" />
          <text x={mapRe(24)} y={mapOh(0.32)} fill={p.secondary} fontSize="12.5" fontWeight="650" style={halo}>
            {zh ? '稳定单滴适印窗口 (1 ≤ Z ≤ 10)' : 'Printable single-drop window (1 ≤ Z ≤ 10)'}
          </text>

          <text x={mapRe(3.2)} y={mapOh(1.45)} fill={p.muted} fontSize="11.5">
            {zh ? '高黏阻滞区 (Z < 1)' : 'Viscous damping limit (Z < 1)'}
          </text>
          <text x={mapRe(3.0)} y={mapOh(0.18)} fill={p.muted} fontSize="11.5">
            {zh ? '能量不足 (We < 4)' : 'Insufficient capillary energy (We < 4)'}
          </text>
          <text x={mapRe(220)} y={mapOh(0.055)} fill={p.muted} fontSize="11.5">
            {zh ? '卫星滴与飞溅区' : 'Satellite breakup and splashing'}
          </text>

          <line x1={x0} y1={y1} x2={x1} y2={y1} stroke={p.ink} strokeWidth="1.2" />
          <line x1={x0} y1={y0} x2={x0} y2={y1} stroke={p.ink} strokeWidth="1.2" />
          <text x={(x0 + x1) / 2} y={y1 + 40} textAnchor="middle" fill={p.ink} fontSize="12" fontWeight="600">
            Reynolds number Re (log scale)
          </text>
          <text
            x="28"
            y={(y0 + y1) / 2}
            textAnchor="middle"
            fill={p.ink}
            fontSize="12"
            fontWeight="600"
            transform={`rotate(-90 28 ${(y0 + y1) / 2})`}
          >
            Ohnesorge number Oh = 1 / Z (log scale)
          </text>

          <line x1={px} y1={y1} x2={px} y2={py} stroke={p.accent} strokeDasharray="3 3" strokeWidth="1" />
          <line x1={x0} y1={py} x2={px} y2={py} stroke={p.accent} strokeDasharray="3 3" strokeWidth="1" />
          <circle cx={px} cy={py} r="12" fill={p.accentSoft} />
          <circle cx={px} cy={py} r="5.5" fill={p.accent} stroke={p.ground} strokeWidth="2" />
          <text
            x={px > 680 ? px - 14 : px + 14}
            y={py - 8}
            textAnchor={px > 680 ? 'end' : 'start'}
            fill={p.ink}
            fontSize="12.5"
            fontWeight="700"
            style={halo}
          >
            {zh ? '当前工况' : 'Operating point'}: Z = {scale1.zNumber.toFixed(2)}
          </text>
          <text
            x={px > 680 ? px - 14 : px + 14}
            y={py + 10}
            textAnchor={px > 680 ? 'end' : 'start'}
            fill={p.muted}
            fontSize="11.5"
            style={halo}
          >
            Re = {scale1.reynolds.toFixed(1)} · We = {scale1.weber.toFixed(1)} · Oh = {scale1.ohnesorge.toFixed(3)}
          </text>
        </svg>
      );
    }

    // Leveling figure
    const { points, prof400, profDry } = levelingSeries;
    const lx0 = 72;
    const lx1 = 446;
    const y0 = 90;
    const y1 = 394;
    const maxPv = Math.max(20, ...points.map((pt) => pt.pvNm));
    const mapT = (t: number) => lx0 + (t / 2000) * (lx1 - lx0);
    const mapPvY = (nm: number) => y1 - (nm / maxPv) * (y1 - y0);

    const pvPath = points
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${mapT(pt.tMs).toFixed(1)} ${mapPvY(pt.pvNm).toFixed(1)}`)
      .join(' ');
    const raPath = points
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${mapT(pt.tMs).toFixed(1)} ${mapPvY(pt.raNm).toFixed(1)}`)
      .join(' ');

    const rx0 = 528;
    const rx1 = 920;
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
        ref={attachRef}
        viewBox="0 0 960 446"
        className="w-full h-full max-h-full"
        style={{ fontFamily: FONT_SANS, fontVariantNumeric: 'tabular-nums' }}
        role="img"
        aria-label={zh ? 'Orchard 薄膜流平动力学与中心截面图' : 'Orchard leveling kinetics and central cross-section'}
      >
        <rect width="960" height="446" fill={p.ground} />
        <text x="36" y="38" fill={p.ink} fontSize="18" fontWeight="650" letterSpacing="-0.02em">
          {zh
            ? `2D 谱域 Orchard 流平衰减与中心高度剖面 (τ = ${tauLabel})`
            : `2D spectral Orchard leveling decay and central film profile (τ = ${tauLabel})`}
        </text>

        <text x={lx0} y="74" fill={p.ink} fontSize="12.5" fontWeight="600">
          {zh ? '峰谷差 PV(t) 与粗糙度 Ra(t) 衰减 [nm]' : 'Peak-to-valley PV(t) and roughness Ra(t) [nm]'}
        </text>
        {[0, 0.5, 1].map((f) => {
          const y = y1 - f * (y1 - y0);
          return (
            <g key={f}>
              <line x1={lx0} y1={y} x2={lx1} y2={y} stroke={p.hairline} />
              <text x={lx0 - 8} y={y + 4} textAnchor="end" fill={p.muted} fontSize="11.5">
                {(f * maxPv).toFixed(0)}
              </text>
            </g>
          );
        })}
        <line x1={lx0} y1={y1} x2={lx1} y2={y1} stroke={p.ink} strokeWidth="1.2" />
        <line x1={lx0} y1={y0} x2={lx0} y2={y1} stroke={p.ink} strokeWidth="1.2" />

        {levelingField.characteristicLevelingTimeMs > 0 && levelingField.characteristicLevelingTimeMs <= 2000 && (
          <g>
            <line
              x1={mapT(levelingField.characteristicLevelingTimeMs)}
              y1={y0}
              x2={mapT(levelingField.characteristicLevelingTimeMs)}
              y2={y1}
              stroke={p.warn}
              strokeDasharray="4 3"
            />
            <text
              x={mapT(levelingField.characteristicLevelingTimeMs) + 5}
              y={y0 + 16}
              fill={p.warn}
              fontSize="11.5"
              fontWeight="600"
              style={halo}
            >
              τ = {tauLabel}
            </text>
          </g>
        )}

        <path d={pvPath} fill="none" stroke={p.accent} strokeWidth="2.4" />
        <path d={raPath} fill="none" stroke={p.secondary} strokeWidth="1.8" strokeDasharray="5 3" />

        <text x={lx1 - 4} y={mapPvY(lastPt.pvNm) - 8} textAnchor="end" fill={p.accent} fontSize="11.5" fontWeight="650" style={halo}>
          PV(2 s) = {lastPt.pvNm.toFixed(0)} nm
        </text>
        <text x={lx1 - 4} y={mapPvY(lastPt.raNm) + 14} textAnchor="end" fill={p.secondary} fontSize="11.5" fontWeight="600" style={halo}>
          Ra(2 s) = {lastPt.raNm.toFixed(0)} nm
        </text>

        {[0, 500, 1000, 1500, 2000].map((t) => (
          <g key={t} transform={`translate(${mapT(t)}, ${y1})`}>
            <line y2="5" stroke={p.ink} />
            <text y="20" textAnchor="middle" fill={p.muted} fontSize="11.5">
              {t} ms
            </text>
          </g>
        ))}

        <text x={rx0} y="74" fill={p.ink} fontSize="12.5" fontWeight="600">
          {zh
            ? `中心截面 h(x) [nm] · 视场 ${levelingField.patchSizeMm.toFixed(2)} mm`
            : `Central profile h(x) [nm] · ${levelingField.patchSizeMm.toFixed(2)} mm ROI`}
        </text>
        {[0, 0.5, 1].map((f) => {
          const y = y1 - f * (y1 - y0);
          return (
            <g key={f}>
              <line x1={rx0} y1={y} x2={rx1} y2={y} stroke={p.hairline} />
              <text x={rx0 - 8} y={y + 4} textAnchor="end" fill={p.muted} fontSize="11.5">
                {(f * maxH).toFixed(0)}
              </text>
            </g>
          );
        })}
        <line x1={rx0} y1={y1} x2={rx1} y2={y1} stroke={p.ink} strokeWidth="1.2" />
        <line x1={rx0} y1={y0} x2={rx0} y2={y1} stroke={p.ink} strokeWidth="1.2" />

        <path d={h0Path} fill="none" stroke={p.muted} strokeOpacity="0.55" strokeWidth="1.3" strokeDasharray="3 3" />
        <path d={h400Path} fill="none" stroke={p.accent} strokeWidth="2.2" />
        <path d={hDryPath} fill="none" stroke={p.secondary} strokeWidth="1.8" />

        <g transform={`translate(${rx1 - 216}, ${y0 + 12})`}>
          <line x1="0" y1="0" x2="18" y2="0" stroke={p.muted} strokeWidth="1.4" strokeDasharray="3 3" />
          <text x="24" y="4" fill={p.muted} fontSize="11.5" style={halo}>0 ms</text>
          <line x1="74" y1="0" x2="92" y2="0" stroke={p.accent} strokeWidth="2.2" />
          <text x="98" y="4" fill={p.accent} fontSize="11.5" fontWeight="600" style={halo}>400 ms</text>
          <line x1="154" y1="0" x2="172" y2="0" stroke={p.secondary} strokeWidth="1.8" />
          <text x="178" y="4" fill={p.secondary} fontSize="11.5" fontWeight="600" style={halo}>{zh ? '干膜' : 'Dry'}</text>
        </g>

        {[-0.5, 0, 0.5].map((f) => {
          const um = f * levelingField.patchSizeMm * 1000;
          return (
            <g key={f} transform={`translate(${mapCX(um)}, ${y1})`}>
              <line y2="5" stroke={p.ink} />
              <text y="20" textAnchor="middle" fill={p.muted} fontSize="11.5">
                {um.toFixed(0)} µm
              </text>
            </g>
          );
        })}
      </svg>
    );
  };

  // Export standalone base64-inlined report.html (DemoLab research-visuals specification)
  // Lazily mount the 4 offscreen paper-white SVGs only while an export is in progress.
  const [exportingReport, setExportingReport] = useState(false);

  const handleExportStandaloneReport = () => {
    setExportingReport(true);
  };

  useEffect(() => {
    if (!exportingReport) return;
    const container = hiddenReportContainerRef.current;
    if (!container) {
      setExportingReport(false);
      return;
    }
    const svgs = Array.from(container.querySelectorAll('svg'));
    if (svgs.length < 4) {
      setExportingReport(false);
      return;
    }
    const uris = svgs.map((s) => sanitizeSvgDataUri(serializeSvgToDataUri(s as SVGSVGElement)));

    const tableRowsHtml = summaryRows
      .map(
        (r) =>
          `<tr><td>${escapeHtml(r.domain)}</td><td>${escapeHtml(r.primary)}</td><td>${escapeHtml(r.output)}</td><td>${escapeHtml(r.criterion)}</td></tr>`
      )
      .join('');

    const reportHeading = escapeHtml(
      zh
        ? 'OpenJetTwin 耦合压电喷印与纳米流平验证报告'
        : 'OpenJetTwin Coupled Piezo Jetting and Thin-Film Leveling Report'
    );
    const presetNameSafe = escapeHtml(preset.name);
    const nativeNpiSafe = escapeHtml(preset.geometry.native_npi);
    const solveDurationSafe = escapeHtml(snapshot.solveDurationMs.toFixed(2));
    const volErrSafe = escapeHtml(levelingSeries.f400.volumeConservationErrorPct.toFixed(3));
    const leadText = escapeHtml(
      zh
        ? `喷头预设 ${preset.name} (${preset.geometry.native_npi} NPI)，实时七域解析解算耗时 ${snapshot.solveDurationMs.toFixed(2)} ms。全部图表均采用统一纯白底色与减法直标规范生成。`
        : `Printhead preset ${preset.name} (${preset.geometry.native_npi} NPI), solved across seven coupled domains in ${snapshot.solveDurationMs.toFixed(2)} ms on a uniform paper-white ground.`
    );
    const fig1Cap = escapeHtml(
      zh
        ? '来源：OpenJetTwin 声腔、气隙弹道与毛细流平实时耦合求解器。'
        : 'Sources: OpenJetTwin coupled cavity acoustics, standoff ballistics, and Orchard leveling solver.'
    );
    const fig2Cap = escapeHtml(
      zh
        ? '来源：一维半波声腔谐振与弯月面断裂动力学轨迹。'
        : 'Sources: 1D half-wave cavity resonance and meniscus pinch-off kinematics.'
    );
    const fig3Cap = escapeHtml(
      zh
        ? '来源：Derby (2010) 无量纲适印边界与实时喷孔直径尺度工况。'
        : 'Sources: Derby (2010) dimensionless printability regime evaluated at nozzle orifice diameter.'
    );
    const fig4Cap = escapeHtml(
      zh
        ? `来源：反射边界 2D DCT-II 谱域 Orchard 四阶流平求解（体积守恒误差 ${levelingSeries.f400.volumeConservationErrorPct.toFixed(3)}%）。`
        : `Sources: Reflective Neumann 2D DCT-II spectral Orchard solver (volume error ${levelingSeries.f400.volumeConservationErrorPct.toFixed(3)}%).`
    );
    const tableTitle = escapeHtml(
      zh ? '多物理域耦合工况汇总表' : 'Coupled domain verification summary'
    );
    const thDomain = escapeHtml(zh ? '物理域' : 'Domain');
    const thInput = escapeHtml(zh ? '关键输入参数' : 'Control inputs');
    const thOutput = escapeHtml(zh ? '解算输出' : 'Solved response');
    const thCriterion = escapeHtml(zh ? '判据与状态' : 'Regime criterion');

    const reportHtml = `<!doctype html>
<html lang="${zh ? 'zh-CN' : 'en'}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>OpenJetTwin Research Visuals Report</title>
<style>
  body { margin: 0; padding: 48px 24px 72px; background: #ffffff; color: #111111; font-family: ${FONT_SANS}; font-variant-numeric: tabular-nums; -webkit-font-smoothing: antialiased; }
  main { max-width: 960px; margin: 0 auto; }
  h1 { font-size: 28px; font-weight: 700; letter-spacing: -0.03em; margin: 0 0 10px; }
  p.lead { font-size: 15px; line-height: 1.6; color: #575b5f; max-width: 65ch; margin: 0 0 36px; }
  figure { margin: 0 0 40px; padding: 0; }
  figure img { width: 100%; height: auto; display: block; }
  figcaption { margin-top: 8px; font-size: 13px; font-style: italic; color: #575b5f; }
  h2 { font-size: 18px; font-weight: 650; letter-spacing: -0.02em; margin: 44px 0 14px; }
  table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #d8dce0; }
  th { font-weight: 600; color: #575b5f; }
</style>
</head>
<body>
<main data-preset="${presetNameSafe}" data-npi="${nativeNpiSafe}" data-solve-ms="${solveDurationSafe}" data-vol-err="${volErrSafe}">
  <h1>${reportHeading}</h1>
  <p class="lead">${leadText}</p>
  <figure>
    <img src="${uris[0]}" alt="Coupled cutaway" />
    <figcaption>${fig1Cap}</figcaption>
  </figure>
  <figure>
    <img src="${uris[1]}" alt="Aligned waveform small multiples" />
    <figcaption>${fig2Cap}</figcaption>
  </figure>
  <figure>
    <img src="${uris[2]}" alt="Derby printability regime" />
    <figcaption>${fig3Cap}</figcaption>
  </figure>
  <figure>
    <img src="${uris[3]}" alt="Orchard thin-film leveling" />
    <figcaption>${fig4Cap}</figcaption>
  </figure>
  <h2>${tableTitle}</h2>
  <table>
    <thead>
      <tr>
        <th>${thDomain}</th>
        <th>${thInput}</th>
        <th>${thOutput}</th>
        <th>${thCriterion}</th>
      </tr>
    </thead>
    <tbody>${tableRowsHtml}</tbody>
  </table>
</main>
</body>
</html>`;

    triggerDownload(
      new Blob([reportHtml], { type: 'text/html;charset=utf-8' }),
      'openjettwin-research-report.html'
    );
    setExportingReport(false);
  }, [
    exportingReport,
    levelingSeries.f400.volumeConservationErrorPct,
    preset.geometry.native_npi,
    preset.name,
    snapshot.solveDurationMs,
    summaryRows,
    zh,
  ]);

  return (
    <div className="h-full flex flex-col min-h-0 max-w-[1280px] w-full mx-auto">
      {/* Compact single-line studio toolbar */}
      <div
        className="shrink-0 pb-2 mb-2 border-b flex items-center justify-between gap-2 overflow-x-auto whitespace-nowrap"
        style={{ borderColor: 'var(--line)' }}
      >
        <div className="flex items-center gap-2.5 shrink-0">
          <h1
            className="text-[14.5px] font-semibold tracking-tight whitespace-nowrap"
            style={{ color: 'var(--ink)', letterSpacing: '-0.02em' }}
          >
            {zh ? '科研图谱' : 'Research visuals'}
          </h1>

          <div
            role="tablist"
            aria-label={zh ? '选择科研图谱' : 'Select research figure'}
            className="ojt-segmented"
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
                  className={`ojt-seg-btn !px-2 ${selected ? 'is-active' : ''}`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onSelectStage('story')}
            className="ojt-btn h-7 !px-2 !py-0 !text-[12px]"
            title={zh ? '进入 2.5D 压电喷印视差物理导览页' : 'Open 2.5D parallax physics story'}
          >
            <span>{zh ? '2.5D 导览' : '2.5D story'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowTable((v) => !v)}
            className={`ojt-btn h-7 !px-2 !py-0 !text-[12px] ${showTable ? 'ojt-btn-primary' : ''}`}
          >
            <Table2 className="h-3.5 w-3.5" />
            <span>{zh ? '参数表' : 'Table'}</span>
          </button>

          <button
            type="button"
            onClick={() => setPaperWhite((v) => !v)}
            className={`ojt-btn h-7 !px-2 !py-0 !text-[12px] ${paperWhite ? 'ojt-btn-primary' : ''}`}
            title={zh ? '切换论文纯白 #FFFFFF 出版底色' : 'Toggle paper-white #FFFFFF publication ground'}
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{zh ? '纯白底' : 'White'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleExport('svg')}
            className="ojt-btn h-7 !px-2 !py-0 !text-[12px]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>SVG</span>
          </button>

          <button
            type="button"
            onClick={() => handleExport('png')}
            className="ojt-btn h-7 !px-2 !py-0 !text-[12px]"
          >
            <FileImage className="h-3.5 w-3.5" />
            <span>PNG</span>
          </button>

          <button
            type="button"
            onClick={handleExportStandaloneReport}
            className="ojt-btn h-7 !px-2 !py-0 !text-[12px]"
            title={zh ? '导出内联全部四张图谱与原生表格的独立 HTML 报告' : 'Export base64-inlined standalone HTML report'}
          >
            <FileCode className="h-3.5 w-3.5" />
            <span>{zh ? 'HTML 报告' : 'Report'}</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectStage(activeMeta.stageTarget)}
            className="ojt-btn ojt-btn-primary h-7 !px-2.5 !py-0 !text-[12px]"
          >
            <span>{activeMeta.stageCta}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Unboxed uniform-ground subtractive SVG stage */}
      <div
        className="flex-1 min-h-0 flex flex-col justify-between overflow-y-auto ojt-scroll rounded-md"
        style={{ backgroundColor: pal.ground }}
      >
        <div className="flex-1 min-h-[300px] flex items-center justify-center px-2 pt-1">
          {renderFigureSvg(activeFigure, pal, svgRef)}
        </div>

        {/* Outside-canvas italic provenance line (DemoLab research-visuals rule) */}
        <p
          className="shrink-0 px-4 py-1.5 text-[12px] italic m-0"
          style={{ color: pal.muted }}
        >
          {zh
            ? `来源：OpenJetTwin 实时七域国际单位制解析求解器（单次求解 ${snapshot.solveDurationMs.toFixed(2)} ms，体积守恒误差 ${levelingSeries.f400.volumeConservationErrorPct.toFixed(3)}%）；文献基准参见 Derby (2010) 与 Orchard (1962)。`
            : `Sources: OpenJetTwin seven-domain analytical SI solver (${snapshot.solveDurationMs.toFixed(2)} ms solve, ${levelingSeries.f400.volumeConservationErrorPct.toFixed(3)}% volume error); physical regime boundaries after Derby (2010) and Orchard (1962).`}
        </p>

        {/* Native HTML comparison/verification table when toggled */}
        {showTable && (
          <div className="shrink-0 px-4 pb-3 pt-1">
            <table
              className="w-full border-collapse text-[12.5px] ojt-tabular"
              style={{ color: pal.ink }}
            >
              <thead>
                <tr style={{ borderBottom: `1px solid ${pal.hairline}`, color: pal.muted }}>
                  <th className="py-1.5 pr-3 text-left font-semibold">{zh ? '物理域' : 'Domain'}</th>
                  <th className="py-1.5 px-3 text-left font-semibold">{zh ? '关键输入参数' : 'Control inputs'}</th>
                  <th className="py-1.5 px-3 text-left font-semibold">{zh ? '实时解算输出' : 'Solved response'}</th>
                  <th className="py-1.5 pl-3 text-left font-semibold">{zh ? '判据与状态' : 'Regime criterion'}</th>
                </tr>
              </thead>
              <tbody>
                {summaryRows.map((row) => (
                  <tr key={row.domain} style={{ borderBottom: `1px solid ${pal.hairline}` }}>
                    <td className="py-1.5 pr-3 font-medium">{row.domain}</td>
                    <td className="py-1.5 px-3" style={{ color: pal.muted }}>{row.primary}</td>
                    <td className="py-1.5 px-3 font-medium">{row.output}</td>
                    <td className="py-1.5 pl-3" style={{ color: pal.accent }}>{row.criterion}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Lazily mounted offscreen paper-white renderer used strictly during standalone HTML export */}
      {exportingReport && (
        <div
          ref={hiddenReportContainerRef}
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: '-9999px',
            top: 0,
            width: '960px',
            height: '446px',
            pointerEvents: 'none',
            opacity: 0,
          }}
        >
          {renderFigureSvg('cutaway', whitePal)}
          {renderFigureSvg('acoustics', whitePal)}
          {renderFigureSvg('derby', whitePal)}
          {renderFigureSvg('leveling', whitePal)}
        </div>
      )}
    </div>
  );
};
