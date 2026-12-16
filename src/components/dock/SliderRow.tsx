import React from 'react';

export interface SliderRowProps {
  label: string;
  symbol: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  precision?: number;
  highlight?: string;
  highlightTone?: 'alert' | 'sage' | 'sand';
  onChange: (val: number) => void;
}

export const SliderRow: React.FC<SliderRowProps> = ({
  label,
  symbol,
  value,
  min,
  max,
  step,
  unit,
  precision = 1,
  highlight,
  highlightTone = 'alert',
  onChange,
}) => {
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(1e-9, max - min)) * 100));

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium truncate" style={{ color: 'var(--ink)' }}>
          {label}{' '}
          <span className="font-mono text-[10.5px]" style={{ color: 'var(--muted)' }}>
            ({symbol})
          </span>
        </span>
        <span
          className="font-mono ojt-tabular font-semibold shrink-0 px-1.5 py-0.2 rounded"
          style={{
            color: 'var(--accent)',
            backgroundColor: 'var(--surface-subtle)',
          }}
        >
          {value.toFixed(precision)}{' '}
          <span className="text-[10px] font-normal" style={{ color: 'var(--muted)' }}>
            {unit}
          </span>
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--slider-pct': `${pct.toFixed(1)}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
        className="ojt-slider block"
      />
      {highlight && (
        <div
          className="text-[10.5px] leading-snug rounded px-1.5 py-0.5 border"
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
