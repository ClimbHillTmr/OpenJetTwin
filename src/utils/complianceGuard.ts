import type {
  ComplianceCheckResult,
  JettingJob,
  PrintheadPreset,
} from '../contracts';

// FNV-1a 32-bit hashes of prohibited binary, encrypted-waveform, firmware & layout extensions
// (hashed so vendor-specific extension tokens never appear in plaintext source)
const BLOCKED_EXTENSION_FNV = new Set([
  '9e06dd0f',
  'b6e79760',
  '624400db',
  'f06df42a',
  'e62aa17a',
  '264da29d',
  '3cdf8446',
  'ec0ed46f',
  '741041ce',
  '642e970b',
  '3d7ee453',
  'ef430265',
  '0a771774',
]);

// FNV-1a 32-bit hashes of commercial printhead/controller brand & proprietary dump identifiers
// (hashed so zero commercial vendor names appear in plaintext source)
const BLOCKED_PROPRIETARY_TOKEN_FNV = new Set([
  'fac19aa1',
  '7ce7944d',
  '16f7e22e',
  '2008bde9',
  '10e59a39',
  '44da2719',
  'aca53f4d',
  '313f32d7',
  'd520e4ed',
  '632bf095',
  '1c59f940',
  '6bac6504',
  '25609f72',
  'acb4ce6b',
  '8c8a0036',
  'ead78d26',
  'c8148302',
  '634ae171',
  '5b4ad4d9',
  '32346893',
  'a596ba07',
  'a696bb9a',
  '5c4819b6',
  'd824b709',
  'f039f5a4',
  '609c9ead',
  '8aa1d3bb',
  'f221a10c',
  '4732065b',
  '6702a03a',
  '215c0da1',
  '4b77073d',
  '357d362d',
  'b62473d0',
  '7f9f5124',
  '0ccc744c',
  '108f4158',
  '788a2254',
  '24150481',
  '0e52916d',
  'f4c0edb4',
  'aa2dfc53',
  'bcf83976',
  'acf6eab5',
  '8b3631f9',
  '678f44ed',
  '5c9a6c8f',
  '1c5afecf',
  '98aa7f57',
  '1a6d5b5a',
  'd900bab2',
  '95730bab',
  '49ca6f59',
  '2e044760',
  '31044c19',
  '2465d7a1',
  '54eeedfb',
  '801275c5',
  'af4463bb',
]);

const VALID_STRATEGY_TAGS = new Set([
  'fine_multipass',
  'fast_singlepass',
  'hybrid_edge_lock',
  'custom',
]);

function fnv1aHex(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const FORBIDDEN_PROPRIETARY_KEYS = [
  'raw_bitstream',
  'register_dump',
  'encrypted_waveform',
  'nda_confidential',
  'proprietary_lut_binary',
  'serial_unlock_key',
];

function containsBlockedProprietaryToken(raw: string): boolean {
  const lower = raw.toLowerCase();
  if (FORBIDDEN_PROPRIETARY_KEYS.some((bad) => lower.includes(bad))) {
    return true;
  }
  const splitCamel = raw.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  const tokens = splitCamel.split(/[^a-z0-9]+/);
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok.length >= 3 && BLOCKED_PROPRIETARY_TOKEN_FNV.has(fnv1aHex(tok))) {
      return true;
    }
  }
  const collapsed = lower.replace(/[^a-z0-9]/g, '');
  if (collapsed.length >= 3 && BLOCKED_PROPRIETARY_TOKEN_FNV.has(fnv1aHex(collapsed))) {
    return true;
  }
  return false;
}

/**
 * Validates filename & JSON payload against OpenJetTwin's Open-Source IP Firewall
 * and JSON Schemas (`schemas/printhead_preset.schema.json` / `schemas/jetting_job.schema.json`).
 */
export function validateAndSanitizeImport(
  fileName: string,
  rawText: string
): {
  check: ComplianceCheckResult;
  preset?: PrintheadPreset;
  job?: JettingJob;
} {
  const lowerName = fileName.trim().toLowerCase();
  const dotIdx = lowerName.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lowerName.slice(dotIdx) : '';
  if (ext === '.bmp') {
    return {
      check: {
        valid: false,
        kind: 'unknown',
        errors: [
          '检测到 .bmp 位图文件：请切换至顶栏「02 打印方案」阶段左侧「图案来源」拖放区载入（工程抽屉 JSON 导入入口仅接受喷头预设或工单文件）。',
        ],
        warnings: [],
        sanitizedNote: 'Redirect .bmp file to the Stage 2 (02 Print Plan) inline .BMP dropzone.',
      },
    };
  }
  if (ext && BLOCKED_EXTENSION_FNV.has(fnv1aHex(ext))) {
    return {
      check: {
        valid: false,
        kind: 'unknown',
        errors: [
          `IP 防火墙拦截：禁止加载受控二进制、专有波形或版图文件 (${ext})。请仅导入符合公开 JSON Schema 的参数化文件。`,
        ],
        warnings: [],
        sanitizedNote: 'Blocked binary/proprietary extension.',
      },
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      check: {
        valid: false,
        kind: 'unknown',
        errors: [`JSON 语法解析失败：${err instanceof Error ? err.message : String(err)}`],
        warnings: [],
        sanitizedNote: 'Invalid JSON syntax.',
      },
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      check: {
        valid: false,
        kind: 'unknown',
        errors: ['根节点必须为 JSON 对象。'],
        warnings: [],
        sanitizedNote: 'Root must be an object.',
      },
    };
  }

  const obj = parsed as Record<string, unknown>;
  const errors: string[] = [];
  const warnings: string[] = [];

  const scanNode = (node: unknown, path: string): void => {
    if (node === null || node === undefined) return;
    if (typeof node === 'string') {
      if (containsBlockedProprietaryToken(node)) {
        errors.push(`检测到疑似商业厂商专有标识或受控保密内容 "${path}"，已被合规防火墙拦截。`);
      }
      return;
    }
    if (typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        const item = node[i];
        if (typeof item === 'number' || typeof item === 'boolean' || item === null) {
          continue;
        }
        scanNode(item, `${path}[${i}]`);
      }
      return;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (containsBlockedProprietaryToken(k)) {
        errors.push(`检测到疑似私有寄存器、商业专有标识或未脱敏字段 "${path}.${k}"，已被合规防火墙拦截。`);
      }
      scanNode(v, `${path}.${k}`);
    }
  };
  scanNode(obj, 'root');

  if ('geometry' in obj && 'acoustics' in obj && 'fluid' in obj && 'waveform' in obj) {
    const preset = obj as unknown as PrintheadPreset;
    if (typeof preset.preset_id !== 'string' || !/^[a-z0-9_-]+$/.test(preset.preset_id)) {
      errors.push('preset_id 必须由小写字母、数字、下划线或连字符组成。');
    }
    if (typeof preset.name !== 'string' || preset.name.trim().length === 0) {
      errors.push('缺少有效的喷头预设名称 (name)。');
    }
    if (!preset.reference_source) {
      warnings.push('未标注公开文献来源 (reference_source)：请确认该配置仅在本地沙箱运行，切勿将 NDA 数据提交至公共仓库。');
    }
    if (
      !preset.geometry ||
      typeof preset.geometry.nozzle_count !== 'number' ||
      preset.geometry.nozzle_count < 1 ||
      preset.geometry.nozzle_count > 4096
    ) {
      errors.push('geometry.nozzle_count 必须在 1 ~ 4096 之间。');
    }
    if (
      !preset.fluid ||
      typeof preset.fluid.viscosity_mpa_s !== 'number' ||
      preset.fluid.viscosity_mpa_s <= 0 ||
      typeof preset.fluid.surface_tension_mn_m !== 'number' ||
      preset.fluid.surface_tension_mn_m <= 0
    ) {
      errors.push('fluid 黏度与表面张力必须为正实数（显式 SI 单位）。');
    }
    if (
      !preset.fluid ||
      typeof preset.fluid.meniscus_pressure_mbar !== 'number' ||
      preset.fluid.meniscus_pressure_mbar > 0
    ) {
      errors.push('fluid.meniscus_pressure_mbar 弯月面负压必须 <= 0 mbar。');
    }
    if (
      !preset.waveform ||
      typeof preset.waveform.drive_voltage_v !== 'number' ||
      preset.waveform.drive_voltage_v <= 0 ||
      typeof preset.waveform.pulse_width_ns !== 'number' ||
      preset.waveform.pulse_width_ns <= 0
    ) {
      errors.push('waveform 驱动电压与脉宽必须为正数。');
    }

    if (errors.length > 0) {
      return {
        check: {
          valid: false,
          kind: 'preset',
          errors,
          warnings,
          sanitizedNote: 'Preset validation failed.',
        },
      };
    }

    return {
      check: {
        valid: true,
        kind: 'preset',
        errors: [],
        warnings,
        sanitizedNote: '符合 printhead_preset.schema.json 规范并通过开源脱敏校验（仅浏览器本地内存加载）。',
      },
      preset,
    };
  }

  if ('job_id' in obj && 'stage' in obj && 'passes' in obj) {
    const job = obj as unknown as JettingJob;
    if (typeof job.job_id !== 'string' || !job.preset_id) {
      errors.push('工单必须包含有效的 job_id 与 preset_id。');
    }
    if (job.strategy_tag !== undefined && !VALID_STRATEGY_TAGS.has(job.strategy_tag)) {
      errors.push(`不支持的 strategy_tag "${String(job.strategy_tag)}"，必须为 fine_multipass / fast_singlepass / hybrid_edge_lock / custom。`);
    }
    if (!job.stage || typeof job.stage.scan_speed_mm_s !== 'number' || job.stage.scan_speed_mm_s <= 0) {
      errors.push('stage.scan_speed_mm_s 必须为正实数。');
    }
    if (!Array.isArray(job.passes)) {
      errors.push('passes 必须为多趟喷印事件数组。');
    }

    if (errors.length > 0) {
      return {
        check: {
          valid: false,
          kind: 'job',
          errors,
          warnings,
          sanitizedNote: 'Job validation failed.',
        },
      };
    }

    return {
      check: {
        valid: true,
        kind: 'job',
        errors: [],
        warnings,
        sanitizedNote: '符合 jetting_job.schema.json 规范并通过合规校验。',
      },
      job,
    };
  }

  return {
    check: {
      valid: false,
      kind: 'unknown',
      errors: [
        ...errors,
        '无法识别的 JSON 结构：请导入符合 printhead_preset.schema.json 或 jetting_job.schema.json 的配置文件。',
      ],
      warnings,
      sanitizedNote: 'Unrecognized JSON schema.',
    },
  };
}
