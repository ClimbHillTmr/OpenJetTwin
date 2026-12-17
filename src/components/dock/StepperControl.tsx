import React from 'react';
import {
  clampStepperValue,
  computeSliderPct,
  stepStepperValue,
} from './stepperHelpers';

export interface StepperChipOption {
  label: string;
  value: number;
  active?: boolean;
  title?: string;
  onSelect?: () => void;
}

export interface StepperControlProps {
  label: string;
  symbol?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  precision?: number;
  valueDisplay?: string;
  onChange: (val: number) => void;
  chips?: readonly StepperChipOption[];
  rightExtra?: React.ReactNode;
  highlight?: string;
  highlightTone?: 'alert' | 'sage' | 'sand';
  disabled?: boolean;
  ariaLabel?: string;
}

export const StepperControl: React.FC<StepperControlProps> = ({
  label,
  symbol,
  value,
  min,
  max,
  step,
  unit = '',
  precision = 1,
  valueDisplay,
  onChange,
  chips,
  rightExtra,
  highlight,
  highlightTone = 'alert',
  disabled = false,
  ariaLabel,
}) => {
  const safeVal = clampStepperValue(value, min, max, precision);
  const pct = computeSliderPct(safeVal, min, max);
  const eps = Math.max(1e-6, Math.abs(step) * 0.05);
  const atMin = disabled || safeVal <= min + eps;
  const atMax = disabled || safeVal >= max - eps;

  const formatted = valueDisplay ?? `${safeVal.toFixed(precision)}${unit ? ` ${unit}` : ''}`;

  return (
    <div className="space-y-1">
      {/* Row 1: Label + optional rightExtra + monospace SI readout */}
      <div className="flex items-center justify-between gap-1.5 text-[11px] leading-tight">
        <span className="font-medium truncate" style={{ color: 'var(--ink)' }}>
          {label}
          {symbol && (
            <span className="font-mono text-[10px] ml-1" style={{ color: 'var(--muted)' }}>
              ({symbol})
            </span>
          )}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {rightExtra}
          <span
            className="font-mono ojt-tabular font-semibold px-1.5 py-0.2 rounded text-[11px]"
            style={{
              color: 'var(--accent)',
              backgroundColor: 'var(--surface-subtle)',
            }}
          >
            {formatted}
          </span>
        </div>
      </div>

      {/* Row 2: [-] + slim range slider + [+] */}
      <div className="flex items-center gap-1.5 h-5">
        <button
          type="button"
          disabled={atMin}
          onClick={() => onChange(stepStepperValue(safeVal, -step, min, max, precision))}
          aria-label={`Decrease ${ariaLabel ?? label}`}
          className="w-5 h-5 shrink-0 rounded border flex items-center justify-center font-mono text-xs font-bold transition disabled:opacity-35 disabled:cursor-not-allowed"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--line-strong)',
            color: 'var(--ink-secondary)',
          }}
        >
          −
        </button>

        <input
          type="range"
          aria-label={ariaLabel ?? label}
          disabled={disabled}
          min={min}
          max={max}
          step={step}
          value={safeVal}
          style={{ '--slider-pct': `${pct.toFixed(1)}%` } as React.CSSProperties}
          onChange={(e) =>
            onChange(clampStepperValue(Number(e.target.value), min, max, precision))
          }
          className="ojt-slider flex-1 min-w-0"
        />

        <button
          type="button"
          disabled={atMax}
          onClick={() => onChange(stepStepperValue(safeVal, +step, min, max, precision))}
          aria-label={`Increase ${ariaLabel ?? label}`}
          className="w-5 h-5 shrink-0 rounded border flex items-center justify-center font-mono text-xs font-bold transition disabled:opacity-35 disabled:cursor-not-allowed"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--line-strong)',
            color: 'var(--ink-secondary)',
          }}
        >
          +
        </button>
      </div>

      {/* Optional Row 3: Quick-select preset chips */}
      {chips && chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          {chips.map((chip) => {
            const isActive =
              chip.active !== undefined
                ? chip.active
                : Math.abs(safeVal - chip.value) <= Math.max(1e-4, step * 0.2);
            return (
              <button
                key={chip.label}
                type="button"
                disabled={disabled}
                title={chip.title}
                onClick={() => {
                  if (chip.onSelect) chip.onSelect();
                  else onChange(clampStepperValue(chip.value, min, max, precision));
                }}
                className="px-1.5 py-0.5 rounded font-mono text-[9.5px] font-semibold border transition leading-none"
                style={
                  isActive
                    ? {
                        backgroundColor: 'var(--accent)',
                        borderColor: 'var(--accent)',
                        color: 'var(--accent-ink)',
                      }
                    : {
                        backgroundColor: 'var(--surface-subtle)',
                        borderColor: 'var(--line)',
                        color: 'var(--ink-secondary)',
                      }
                }
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      )}

      {highlight && (
        <div
          className="text-[10px] leading-tight rounded px-1.5 py-0.5 border truncate"
          title={highlight}
          style={
            highlightTone === 'sage'
              ? {
                  color: 'var(--sage)',
                  backgroundColor: 'var(--sage-soft)',
                  borderColor: 'var(--sage-border)',
                }
              : highlightTone === 'sand'
                ? {
                    color: 'var(--sand)',
                    backgroundColor: 'var(--sand-soft)',
                    borderColor: 'var(--sand-border)',
                  }
                : {
                    color: 'var(--alert)',
                    backgroundColor: 'var(--alert-soft)',
                    borderColor: 'var(--alert-border)',
                  }
          }
        >
          {highlight}
        </div>
      )}
    </div>
  );
};
