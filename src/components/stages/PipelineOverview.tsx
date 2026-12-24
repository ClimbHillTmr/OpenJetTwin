import React from 'react';
import type { CoupledTwinSnapshot } from '../../contracts/index.ts';
import type { Language } from '../../utils/themeAndI18n.ts';
import type { ActiveStage } from '../HeaderBar';
import { ResearchVisualsStudio } from '../visuals/ResearchVisualsStudio';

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
}) => (
  <ResearchVisualsStudio
    snapshot={snapshot}
    lang={lang}
    isNight={isNight}
    onSelectStage={onSelectStage}
  />
);
