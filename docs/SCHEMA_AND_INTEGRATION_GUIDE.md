# OpenJetTwin 数据契约与喷墨—基底—机台闭环集成指南
## JSON Schema Data Contracts & Printhead–Substrate–Stage Integration Guide

`OpenJetTwin` 通过两份公开、厂商中立的 JSON Schema 与上游版图离散编译器、运动机台控制器及光学计量工作流保持严格正交解耦：

1. **喷头—流体—参数化波形契约**：[`schemas/printhead_preset.schema.json`](../schemas/printhead_preset.schema.json)（对应 [`src/contracts/printhead.contract.ts`](../src/contracts/printhead.contract.ts)）
2. **多趟喷印工单与机台运动/触发同步契约**：[`schemas/jetting_job.schema.json`](../schemas/jetting_job.schema.json)（对应 [`src/contracts/trigger.contract.ts`](../src/contracts/trigger.contract.ts)、[`src/contracts/stage.contract.ts`](../src/contracts/stage.contract.ts) 与 [`src/contracts/substrate.contract.ts`](../src/contracts/substrate.contract.ts)）

---

### 1. 喷头与流体参数化预设（`PrintheadPreset`）

所有参数强制采用显式国际单位制（SI）：
- **双排几何与光栅分度拓扑（`geometry`）**：`nozzle_count`、`rows`（双排交错为 `2`）、`native_npi`（合并原生 NPI，排内节距自动按 `rows × (25400 / native_npi)` 计算）、`shared_wall_phases`（排内独立循环相位数，同排共壁步长 $\Delta k = \pm \text{rows}$）、`row_offset_mm`（前后排扫描轴物理间距 $L_{\text{row}}$，单位 `mm`）以及可选 `encoder_xdpi`（物理光栅尺触发分度）。
- **参数化波形与安全钳位（`waveform` & `limits`）**：`tdm_segments` 与 `tdm_slot_cycles`（默认 `20`）共同决定多段时分复用波形周期门禁；驱动电压严格采用标准物理区间 `limits.voltage_range_v = [vMin, vMax]` 钳位，不包含任何私有偏移或硬编码回退电压字段。
- **独立基底预设（`domains/substrate`）**：提供 `low_angle_coated_glass`、`plasma_primed_wafer` 等厂商中立公开表面润湿预设，与喷头预设正交解耦。
- **本地配置隔离校验**：自定义标定文件可通过顶栏 **`Schema JSON`** 在浏览器本地内存中离线加载与校验（本地沙箱说明见 [`local_profiles/`](../local_profiles/README.md)）；提交至开源 `presets/` 的预设必须包含同行评审学术文献引用 `reference_source`，并严格通过 `npm run audit:compliance` 的零依赖递归 JSON Schema 校验。

---

### 2. 机台运动、双排姿态与多趟排程工单契约（`JettingJob`）

[`schemas/jetting_job.schema.json`](../schemas/jetting_job.schema.json) 的 `strategy_tag`（`"fine_multipass" | "fast_singlepass" | "hybrid_edge_lock" | "custom"`）与 `stage` 节点完整描述运动滑台、双排安装姿态与光栅编码器位置同步触发策略（参考 [`examples/sample_hybrid_edge_lock_job.json`](../examples/sample_hybrid_edge_lock_job.json)）：

| `stage` 字段名 | 类型与约束 | 单位 | 归属子域 | 物理含义与缺省回退策略 |
| :--- | :--- | :--- | :--- | :--- |
| `scan_speed_mm_s` | `number > 0`（必填） | `mm/s` | `domains/stage` | 滑台恒速打印窗口目标扫描速度 $V_{\text{scan}}$ |
| `stage_accel_mm_s2` | `number > 0`（可选） | `mm/s²` | `domains/stage` | 滑台直线电机梯形加减速斜率 $a_{\text{stage}}$（缺省 `2000 mm/s²`） |
| `base_standoff_mm` | `number > 0`（必填） | `mm` | `domains/stage` | 喷孔板至基底基准工作距 $H_0$ |
| `wafer_bow_amplitude_um` | `number >= 0`（可选） | `µm` | `domains/substrate` | 基底宏观弓曲幅值 $\Delta H$ |
| `dry_zone_span_mm` | `number >= 0`（可选） | `mm` | `domains/stage` | 中央打印区外围边缘保护带（Edge Guard Band）暨滑台加速助跑裕度 $L_{\text{margin}}$ |
| `row_mode` | `"dual_row" \| "single_row_collinear"` | 枚举 | `domains/planner` | 双排交错全开（`1×` 趟）或单排共线半节距穿插（`2×` 趟，消除偏航奇偶劈裂） |
| `head_yaw_deg` | `number`（可选） | `deg` | `domains/stage` | 喷头绕基底法向 $Z$ 的静态安装偏航角 $\theta_{\text{yaw}}$ |
| `row_timing_trim_um` | `number`（可选） | `µm` | `domains/trigger` | 光栅编码器前后排沿扫描轴延时微调量 $\Delta x_{\text{row}}$（对 Y 向行距无投影） |
| `inter_row_velocity_delta_pct` | `number`（可选） | `%` | `domains/printhead` | 后排相对前排的出射初速不对称百分比 $\Delta v_{\text{row}}$ |
| `moire_free_stepping` | `boolean`（必填） | 布尔 | `domains/planner` | 开启黄金比例准周期亚像素去莫尔（Quasi-Periodic Golden-Ratio Anti-Moiré）Y 向步进 |
| `phase_isolated_firing` | `boolean`（可选） | 布尔 | `domains/trigger` | 开启同排相位隔离（Phase-Isolated Firing），消除同排相邻共享侧壁瞬态串扰 |
| `abc_phase_compensation` | `boolean`（可选） | 布尔 | `domains/trigger` | 开启排内 ABC 三相时分斜率补偿与双排编码器基准延迟锁相 |

---

### 3. 喷墨与机台四步前向预检及逆向闭环标定工作流

1. **恒速助跑与 TDM/位深行频门禁预检（Pre-Flight Gate）**：导入工单后，`domains/stage` 与 `domains/trigger` 自动校验 $L_{\text{acc}} = V_{\text{scan}}^2 / (2 a_{\text{stage}}) \le L_{\text{margin}}$ 且请求行频 $f_{\text{req}} \le f_{\max}(\text{bpp}, \text{TDM})$，防止滑台未达恒速即闯入打印区或触发高灰阶带宽丢行。
2. **双排奇偶行距、超铺展并滴与往返梳差诊断**：在视窗 03 的 `6× 双排&ABC 微距` 模式下检查奇偶行距对 $(p_{\text{narrow}}, p_{\text{wide}})$ 是否满足 $p_{\text{narrow}} > 2 R_{\text{wet}}$（无提前毛细并滴），以及正反扫奇偶列是否对齐。
3. **三轴正交逆向执行器回写（`domains/metrology`）**：根据左侧控制舱 `06 / 计量逆向解耦闭环域` 输出的解耦处方，将 Y 向奇偶劈裂路由至机台旋转台 $\Delta\theta_z$（`arcsec`），将同向 X 梳差路由至光栅编码器延时 $\Delta x_{\text{row}}$（`µm`），将正反扫反相梳差路由至后排驱动电压配平 $\Delta V_{\text{row1}}$（`V`）。
4. **免机械调平应急兜底**：当机台旋转轴被机械锁死无法将 $|\theta_{\text{yaw}}|$ 调至 `0.02°` 以内时，直接将 `row_mode` 切换为 `"single_row_collinear"`，以 `2×` 扫描节拍换取严格共线零劈裂与减半的流道压降。
