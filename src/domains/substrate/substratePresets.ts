import type {
  SubstrateMaterialPreset,
  SubstratePresetId,
} from '../../contracts/substrate.contract.ts';

export const SUBSTRATE_MATERIAL_PRESETS: Record<SubstratePresetId, SubstrateMaterialPreset> = {
  high_dome_glass: {
    id: 'high_dome_glass',
    nameZh: '高穹顶氟化处理玻璃',
    nameEn: 'High-Dome Treated Glass',
    descriptionZh:
      '疏液氟化表面，形成高接触角稳定球冠（固含量 100% 零挥发），适合单滴光学共聚焦体积标定。',
    descriptionEn:
      'Fluorinated lyophobic glass forming high-dome spherical caps with 100% non-volatile solids for optical volume metrology.',
    contactAngleDeg: 32.0,
    nonVolatileSolidsRatio: 1.0,
    precursorSuperspreadGain: 1.0,
    vaporShieldingGain: 0.15,
    pinningHalfLifeMs: 240,
    defaultWaferBowUm: 0,
  },
  low_angle_coated_glass: {
    id: 'low_angle_coated_glass',
    nameZh: '低角亲液涂覆玻璃',
    nameEn: 'Low-Angle Coated Glass',
    descriptionZh:
      '亲液低接触角涂覆表面（8.0°）：疏阵敞口易发薄膜挥发收缩，密阵受蒸汽屏蔽抑挥发且窄行距易发生双线并合。',
    descriptionEn:
      'Lyophilic low-angle coated glass (8.0 deg): sparse arrays exhibit open-air thin-film evaporation, while dense arrays benefit from vapor shielding and risk inter-row coalescence.',
    contactAngleDeg: 8.0,
    nonVolatileSolidsRatio: 0.9,
    precursorSuperspreadGain: 1.0,
    vaporShieldingGain: 0.5,
    pinningHalfLifeMs: 100,
    defaultWaferBowUm: 5,
  },
  plasma_primed_wafer: {
    id: 'plasma_primed_wafer',
    nameZh: '等离子活化亲液硅片',
    nameEn: 'Plasma-Primed Lyophilic Wafer',
    descriptionZh:
      '等离子活化低角亲液硅片（2.0°）：皮升湿滴快速铺展成宽圆斑，溶剂挥发接触线钉扎后形成均匀薄干膜。',
    descriptionEn:
      'Plasma-primed lyophilic silicon wafer (2.0 deg): picoliter droplets spread into wide circular footprints and pin into thin dry films upon solvent evaporation.',
    contactAngleDeg: 2.0,
    nonVolatileSolidsRatio: 0.5,
    precursorSuperspreadGain: 1.0,
    vaporShieldingGain: 0.4,
    pinningHalfLifeMs: 60,
    defaultWaferBowUm: 20,
  },
  patterned_quartz_template: {
    id: 'patterned_quartz_template',
    nameZh: '微纳图形化石英模板',
    nameEn: 'Patterned Quartz Template',
    descriptionZh:
      '深浅槽微纳图形熔融石英模板（18.0°），100% 固含量零溶剂挥发，适用于深槽与浅台混合分区收边评估。',
    descriptionEn:
      'Micro/nano-patterned fused quartz template (18.0 deg) with 100% non-volatile solids for trench/mesa hybrid partitioning.',
    contactAngleDeg: 18.0,
    nonVolatileSolidsRatio: 1.0,
    precursorSuperspreadGain: 1.0,
    vaporShieldingGain: 0.2,
    pinningHalfLifeMs: 180,
    defaultWaferBowUm: 10,
  },
  custom_substrate: {
    id: 'custom_substrate',
    nameZh: '自定义基底表面',
    nameEn: 'Custom Substrate Surface',
    descriptionZh: '直接由控制面板接触角、固含量与晶圆弓曲滑块驱动的通用自定义基底表面。',
    descriptionEn:
      'User-defined substrate surface driven directly by contact angle, non-volatile solids ratio, and wafer bow sliders.',
    contactAngleDeg: 22.0,
    nonVolatileSolidsRatio: 1.0,
    precursorSuperspreadGain: 1.0,
    vaporShieldingGain: 0.25,
    pinningHalfLifeMs: 150,
    defaultWaferBowUm: 15,
  },
};

export const LIST_SUBSTRATE_PRESETS: SubstrateMaterialPreset[] = [
  SUBSTRATE_MATERIAL_PRESETS.high_dome_glass,
  SUBSTRATE_MATERIAL_PRESETS.low_angle_coated_glass,
  SUBSTRATE_MATERIAL_PRESETS.plasma_primed_wafer,
  SUBSTRATE_MATERIAL_PRESETS.patterned_quartz_template,
  SUBSTRATE_MATERIAL_PRESETS.custom_substrate,
];

export function getSubstratePresetById(id?: SubstratePresetId): SubstrateMaterialPreset {
  if (id && Object.hasOwn(SUBSTRATE_MATERIAL_PRESETS, id)) {
    return SUBSTRATE_MATERIAL_PRESETS[id];
  }
  return SUBSTRATE_MATERIAL_PRESETS.custom_substrate;
}
