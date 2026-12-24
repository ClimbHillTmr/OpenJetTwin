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
    <div className="space-y-1.5">
      {/* Row 1: Sentence-case label + tabular-nums SI readout */}
      <div className="flex items-center justify-between gap-1.5 text-[12.5px] leading-tight">
        <span className="font-medium truncate" style={{ color: 'var(--ink)' }}>
          {label}
          {symbol && (
            <span className="ojt-tabular text-[12px] ml-1" style={{ color: 'var(--muted)' }}>
              ({symbol})
            </span>
          )}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {rightExtra}
          <span
            className="ojt-tabular font-semibold text-[12.5px]"
            style={{ color: 'var(--accent)' }}
          >
            {formatted}
          </span>
        </div>
      </div>

      {/* Row 2: [-] + precision range slider + [+] */}
      <div className="flex items-center gap-1.5 h-6">
        <button
          type="button"
          disabled={atMin}
          onClick={() => onChange(stepStepperValue(safeVal, -step, min, max, precision))}
          aria-label={`Decrease ${ariaLabel ?? label}`}
          className="w-6 h-6 shrink-0 rounded border flex items-center justify-center ojt-tabular text-xs font-semibold disabled:opacity-35 disabled:cursor-not-allowed"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--line)',
            color: 'var(--ink-secondary)',
            transition: 'border-color 150ms var(--ease-out), color 150ms var(--ease-out)',
          }}
        >
          -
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
          className="w-6 h-6 shrink-0 rounded border flex items-center justify-center ojt-tabular text-xs font-semibold disabled:opacity-35 disabled:cursor-not-allowed"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--line)',
            color: 'var(--ink-secondary)',
            transition: 'border-color 150ms var(--ease-out), color 150ms var(--ease-out)',
          }}
        >
          +
        </button>
      </div>

      {/* Optional Row 3: Connected segmented quick-select bar (replaces scattered micro-chips) */}
      {chips && chips.length > 0 && (
        <div className="ojt-segmented w-full">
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
                aria-pressed={isActive}
                title={chip.title}
                onClick={() => {
                  if (chip.onSelect) chip.onSelect();
                  else onChange(clampStepperValue(chip.value, min, max, precision));
                }}
                className={`ojt-seg-btn !min-h-[22px] !px-1 !text-[11.5px] ${isActive ? 'is-active' : ''}`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      )}

      {highlight && (
        <div
          className="text-[12px] leading-tight rounded px-2 py-1 truncate"
          title={highlight}
          style={
            highlightTone === 'sage'
              ? { color: 'var(--sage)', backgroundColor: 'var(--sage-soft)' }
              : highlightTone === 'sand'
                ? { color: 'var(--sand)', backgroundColor: 'var(--sand-soft)' }
                : { color: 'var(--alert)', backgroundColor: 'var(--alert-soft)' }
          }
        >
          {highlight}
        </div>
      )}
    </div>
  );
};
