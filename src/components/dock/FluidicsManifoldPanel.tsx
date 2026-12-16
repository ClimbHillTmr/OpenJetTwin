import React from 'react';
import { Droplets } from 'lucide-react';
import type { CoupledTwinSnapshot, TwinControlState } from '../../contracts';
import type { Language } from '../../utils/themeAndI18n';
import { SliderRow } from './SliderRow';

interface FluidicsManifoldPanelProps {
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  onChange: (patch: Partial<TwinControlState>) => void;
}

/**
 * Pure Ink Rheology & Common Manifold Meniscus Hydraulics Panel (`02`).
 * Strictly decoupled from Substrate Contact Angle & Wetting (`SubstrateModulePanel`).
 */
export const FluidicsManifoldPanel: React.FC<FluidicsManifoldPanelProps> = ({
  snapshot,
  lang,
  onChange,
}) => {
  const { controls, scale1, scale2 } = snapshot;
  const zh = lang === 'zh';

  return (
    <section className="ojt-card ojt-dock-accent-sage p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--sage)' }}>
          <Droplets className="h-3.5 w-3.5" />
          <span>{zh ? '02 / 供墨负压与流道域' : '02 / Fluidics & Manifold'}</span>
        </div>
        <span className="font-mono text-[10.5px]" style={{ color: 'var(--muted)' }}>
          Z = {scale1.zNumber.toFixed(2)}
        </span>
      </div>

      <SliderRow
        label={zh ? '动力黏度' : 'Viscosity'}
        symbol="μ"
        value={controls.viscosityMpaS}
        min={1.5}
        max={15.0}
        step={0.1}
        unit="mPa·s"
        precision={1}
        onChange={(v) => onChange({ viscosityMpaS: v })}
      />

      <SliderRow
        label={zh ? '表面张力' : 'Surface Tension'}
        symbol="γ"
        value={controls.surfaceTensionMnM}
        min={22.0}
        max={45.0}
        step={0.5}
        unit="mN/m"
        precision={1}
        onChange={(v) => onChange({ surfaceTensionMnM: v })}
      />

      <SliderRow
        label={zh ? '弯月面负压' : 'Meniscus Pressure'}
        symbol="P_men"
        value={controls.meniscusPressureMbar}
        min={-12.0}
        max={-2.0}
        step={0.25}
        unit="mbar"
        precision={2}
        highlight={
          !scale2.isMeniscusStable
            ? zh
              ? `超出毛细/回墨安全窗 (上限 ${scale2.capillaryCeilingMbar.toFixed(1)} mbar)`
              : `Exceeds capillary/cavitation window (${scale2.capillaryCeilingMbar.toFixed(1)} mbar)`
            : controls.meniscusPressureMbar > -2.8
              ? zh
                ? '负压过浅：喷孔板易溢墨润湿'
                : 'Too shallow: nozzle plate weeping risk'
              : controls.meniscusPressureMbar < -9.5
                ? zh
                  ? '负压过深：易吸气断墨'
                  : 'Too deep: air ingestion risk'
                : undefined
        }
        onChange={(v) => onChange({ meniscusPressureMbar: v })}
      />

      <SliderRow
        label={zh ? '全排并发开孔率' : 'Active Concurrency'}
        symbol="Load"
        value={controls.activeConcurrencyPct}
        min={5}
        max={98}
        step={3}
        unit="%"
        precision={0}
        onChange={(v) => onChange({ activeConcurrencyPct: v })}
      />

      <div
        className="flex items-center justify-between rounded border px-2 py-1 font-mono text-[10.5px]"
        style={{
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--line)',
          color: 'var(--muted)',
        }}
      >
        <span>ΔP_cap={scale2.capillaryCeilingMbar.toFixed(1)}mbar</span>
        <span
          style={{
            color:
              scale2.thermalDeltaTC > 4.0
                ? 'var(--sand)'
                : scale2.isMeniscusStable
                  ? 'var(--sage)'
                  : 'var(--alert)',
          }}
        >
          ΔT=+{scale2.thermalDeltaTC.toFixed(1)}°C
        </span>
      </div>
    </section>
  );
};
