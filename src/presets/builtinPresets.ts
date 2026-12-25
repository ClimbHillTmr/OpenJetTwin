import preset400 from '../../presets/generic_400npi_sharedwall_2pl.json';
import preset600 from '../../presets/generic_600npi_mems_3pl.json';
import preset300 from '../../presets/generic_300npi_functional_8pl.json';
import type {
  PrintheadPreset,
  StrategyTag,
  TwinControlState,
} from '../contracts';
import { createHeadlessControlsFromPreset } from '../core/index.ts';

export const BUILTIN_PRESETS: PrintheadPreset[] = [
  preset400 as unknown as PrintheadPreset,
  preset600 as unknown as PrintheadPreset,
  preset300 as unknown as PrintheadPreset,
];

export function createControlsFromPreset(
  preset: PrintheadPreset,
  strategy: StrategyTag = 'hybrid_edge_lock'
): TwinControlState {
  return createHeadlessControlsFromPreset(preset, strategy);
}
