import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, Sliders } from 'lucide-react';
import type { CoupledTwinSnapshot, TwinControlState } from '../contracts';
import type { Language } from '../utils/themeAndI18n';
import {
  FluidicsManifoldPanel,
  MetrologyCalibratorPanel,
  PrintheadAcousticsPanel,
  StageKinematicsPanel,
  SubstrateModulePanel,
  TriggerPlannerPanel,
} from './dock';

interface ControlDockProps {
  snapshot: CoupledTwinSnapshot;
  lang: Language;
  onChange: (patch: Partial<TwinControlState>) => void;
  onResetPreset: () => void;
  onOpenConfocalModal?: () => void;
}

/**
 * Slim Seven-Domain Orchestrated Parameter Control Dock Shell.
 * Strictly separates Motion Stage (`StageKinematicsPanel`) and Independent Substrate (`SubstrateModulePanel`).
 */
export const ControlDock: React.FC<ControlDockProps> = ({
  snapshot,
  lang,
  onChange,
  onResetPreset,
  onOpenConfocalModal,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const zh = lang === 'zh';

  if (collapsed) {
    return (
      <aside
        className="flex flex-col items-center border-r py-3 px-1.5 w-11 shrink-0 transition-colors"
        style={{
          backgroundColor: 'var(--bg-alt)',
          borderColor: 'var(--line)',
        }}
      >
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="ojt-btn !p-1.5"
          title={zh ? '展开七域 SI 参数控制舱' : 'Expand 7-domain SI dock'}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
        <div
          className="mt-6 [writing-mode:vertical-rl] text-xs font-mono tracking-widest select-none"
          style={{ color: 'var(--muted)' }}
        >
          {zh ? '七域参数控制舱' : '7-DOMAIN DOCK'}
        </div>
      </aside>
    );
  }

  return (
    <aside
      className="w-full lg:w-80 xl:w-[340px] shrink-0 border-b lg:border-b-0 lg:border-r flex flex-col max-h-none lg:max-h-[calc(100vh-59px)] transition-colors"
      style={{
        backgroundColor: 'var(--bg-alt)',
        borderColor: 'var(--line)',
      }}
    >
      <div
        className="flex items-center justify-between border-b px-3.5 py-2.5"
        style={{ borderColor: 'var(--line)' }}
      >
        <div className="flex items-center gap-2">
          <Sliders className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
          <span className="ojt-eyebrow">
            {zh ? '七域正交 SI 参数控制舱' : '7-DOMAIN SI PARAMETERS'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onResetPreset}
            className="ojt-btn !px-2 !py-1 !text-[11px]"
            title={zh ? '恢复预设标称物理参数' : 'Reset to nominal preset parameters'}
          >
            <RotateCcw className="h-3 w-3" />
            <span>{zh ? '复位' : 'Reset'}</span>
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="hidden lg:inline-flex ojt-btn !p-1"
            title={zh ? '折叠控制舱' : 'Collapse dock'}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="ojt-scroll overflow-y-auto px-3 py-3 space-y-2.5 text-xs">
        <PrintheadAcousticsPanel snapshot={snapshot} lang={lang} onChange={onChange} />
        <FluidicsManifoldPanel snapshot={snapshot} lang={lang} onChange={onChange} />
        <StageKinematicsPanel snapshot={snapshot} lang={lang} onChange={onChange} />
        <SubstrateModulePanel snapshot={snapshot} lang={lang} onChange={onChange} />
        <TriggerPlannerPanel snapshot={snapshot} lang={lang} onChange={onChange} />
        <MetrologyCalibratorPanel
          snapshot={snapshot}
          lang={lang}
          onChange={onChange}
          onOpenConfocalModal={onOpenConfocalModal}
        />
      </div>
    </aside>
  );
};
