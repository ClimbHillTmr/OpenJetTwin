import React from 'react';
import { Layers } from 'lucide-react';
import type {
  CoupledTwinSnapshot,
  SubstratePresetId,
  TwinControlState,
} from '../../contracts';
import {
  LIST_SUBSTRATE_PRESETS,
  getSubstratePresetById,
} from '../../domains/substrate';
import type { Language } from '../../utils/themeAndI18n';
import { SliderRow } from './SliderRow';

export interface SubstrateModulePanelProps {
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  onChange: (patch: Partial<TwinControlState>) => void;
}

/**
 * First-Class Independent Substrate Material, Superspreading, Solvent Dry-Film
 * & Wafer Topography Control Module (`04`).
 * Consumes `snapshot.substrate` directly from the 7-domain snapshot.
 */
export const SubstrateModulePanel: React.FC<SubstrateModulePanelProps> = ({
  snapshot,
  lang,
  onChange,
}) => {
  const { controls, substrate, scale4 } = snapshot;
  const zh = lang === 'zh';

  const solidsPct = Math.round(substrate.nonVolatileSolidsRatio * 100);
  const vaporShielding = substrate.vaporShieldingEnabled;
  const angleStep = controls.contactAngleDeg <= 3.0 ? 0.02 : 0.5;
  const anglePrecision = controls.contactAngleDeg <= 3.0 ? 2 : 1;

  const handleSelectPreset = (nextId: SubstratePresetId) => {
    if (nextId === 'custom_substrate') {
      onChange({ substratePresetId: 'custom_substrate' });
      return;
    }
    const preset = getSubstratePresetById(nextId);
    onChange({
      substratePresetId: preset.id,
      contactAngleDeg: preset.contactAngleDeg,
      nonVolatileSolidsRatio: preset.nonVolatileSolidsRatio,
      precursorSuperspreadGain: preset.precursorSuperspreadGain,
      waferBowUm: preset.defaultWaferBowUm,
    });
  };

  const wetDiameterUm = 2 * scale4.wetFootprintRadiusUm;
  const dryThicknessLabel =
    scale4.dryFilmThicknessNm >= 1000
      ? `${(scale4.dryFilmThicknessNm / 1000).toFixed(2)} µm`
      : `${scale4.dryFilmThicknessNm.toFixed(1)} nm`;

  return (
    <section className="ojt-card ojt-dock-accent-sage p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--accent)' }}>
          <Layers className="h-3.5 w-3.5" />
          <span>{zh ? '04 / 独立基底与润湿成膜域' : '04 / Substrate & Film'}</span>
        </div>
        <span
          className="font-mono text-[10px] px-1.5 py-0.5 rounded border"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--line)',
            color: 'var(--accent)',
          }}
        >
          2R={wetDiameterUm.toFixed(1)}µm
        </span>
      </div>

      <div>
        <div className="text-[11px] mb-1" style={{ color: 'var(--muted)' }}>
          {zh ? '基底表面材料预设' : 'Substrate Surface Material'}
        </div>
        <select
          value={substrate.presetId}
          onChange={(e) => handleSelectPreset(e.target.value as SubstratePresetId)}
          className="w-full rounded border px-2 py-1.5 text-xs font-medium outline-none transition"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--line)',
            color: 'var(--ink)',
          }}
        >
          {LIST_SUBSTRATE_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {zh ? p.nameZh : p.nameEn}
            </option>
          ))}
        </select>
      </div>

      <SliderRow
        label={zh ? '基底等效接触角' : 'Substrate Contact Angle'}
        symbol="θ_c"
        value={controls.contactAngleDeg}
        min={0.2}
        max={75.0}
        step={angleStep}
        unit="°"
        precision={anglePrecision}
        highlight={
          controls.contactAngleDeg < 1.5
            ? zh
              ? `亚度级前驱膜超铺展区 (足迹直径 ${wetDiameterUm.toFixed(1)} µm)`
              : `Sub-degree precursor superspreading (2R = ${wetDiameterUm.toFixed(1)} µm)`
            : scale4.interRowCoalescenceRisk
              ? zh
                ? `湿滴直径 ${wetDiameterUm.toFixed(1)} µm 跨越窄奇偶行距 ${scale4.oddEvenPitchPairUm[0].toFixed(1)} µm!`
                : `Footprint ${wetDiameterUm.toFixed(1)} µm bridges narrow row pitch!`
              : undefined
        }
        highlightTone={scale4.interRowCoalescenceRisk ? 'alert' : 'sage'}
        onChange={(v) =>
          onChange({
            contactAngleDeg: v,
            substratePresetId: 'custom_substrate',
          })
        }
      />

      <SliderRow
        label={zh ? '胶水非挥发固含量' : 'Non-Volatile Solids'}
        symbol="φ_solid"
        value={solidsPct}
        min={10}
        max={100}
        step={2}
        unit="%"
        precision={0}
        onChange={(v) =>
          onChange({
            nonVolatileSolidsRatio: Number((v / 100).toFixed(2)),
            substratePresetId: 'custom_substrate',
          })
        }
      />

      <SliderRow
        label={zh ? '基底宏观翘曲弓高' : 'Substrate Wafer Bow'}
        symbol="ΔH_bow"
        value={controls.waferBowUm}
        min={0}
        max={150}
        step={5}
        unit="µm"
        precision={0}
        onChange={(v) => onChange({ waferBowUm: v })}
      />

      <div className="flex items-center justify-between pt-0.5">
        <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
          {zh ? '密阵单体蒸汽屏蔽抑挥发' : 'Dense Array Vapor Shielding'}
        </span>
        <button
          type="button"
          onClick={() => onChange({ vaporShieldingEnabled: !vaporShielding })}
          className="px-2 py-0.5 rounded font-mono text-[10.5px] border transition"
          style={
            vaporShielding
              ? {
                  backgroundColor: 'var(--sage-soft)',
                  borderColor: 'var(--sage-border)',
                  color: 'var(--sage)',
                }
              : {
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: 'var(--line)',
                  color: 'var(--muted)',
                }
          }
        >
          {vaporShielding ? (zh ? '已开启 ON' : 'ON') : zh ? '关闭 OFF' : 'OFF'}
        </button>
      </div>

      <div
        className="grid grid-cols-2 gap-1.5 rounded border p-2 font-mono text-[10.5px]"
        style={{
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--line)',
        }}
      >
        <div>
          <span style={{ color: 'var(--muted)' }}>{zh ? '干膜均值: ' : 'Dry Film: '}</span>
          <span className="font-semibold" style={{ color: 'var(--ink)' }}>
            {dryThicknessLabel}
          </span>
        </div>
        <div>
          <span style={{ color: 'var(--muted)' }}>{zh ? '挥发收缩: ' : 'Loss: '}</span>
          <span className="font-semibold" style={{ color: 'var(--ink)' }}>
            {scale4.evaporationLossPct.toFixed(1)}%
          </span>
        </div>
        <div>
          <span style={{ color: 'var(--muted)' }}>{zh ? '干斑直径: ' : '2R_dry: '}</span>
          <span className="font-semibold" style={{ color: 'var(--ink)' }}>
            {(2 * scale4.dryFootprintRadiusUm).toFixed(1)} µm
          </span>
        </div>
        <div>
          <span style={{ color: 'var(--muted)' }}>{zh ? '双排钉扎: ' : 'Row Pin: '}</span>
          <span className="font-semibold" style={{ color: 'var(--ink)' }}>
            {scale4.interRowPinningAsymmetryPct.toFixed(0)}%
          </span>
        </div>
      </div>
    </section>
  );
};
