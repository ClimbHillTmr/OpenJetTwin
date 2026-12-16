# OpenJetTwin 数据契约与喷墨—基底—机台闭环集成指南
## JSON Schema Data Contracts & Three-Pillar Printhead–Substrate–Stage Integration Guide

`OpenJetTwin` 通过两份公开、厂商中立的 JSON Schema 与上游版图离散编译器、运动机台控制器及光学计量工作流保持严格正交解耦：

1. **喷头—流体—参数化波形契约**：[`schemas/printhead_preset.schema.json`](../schemas/printhead_preset.schema.json)（对应 [`src/contracts/printhead.contract.ts`](../src/contracts/printhead.contract.ts)）
2. **多趟喷印工单与机台运动/触发同步契约**：[`schemas/jetting_job.schema.json`](../schemas/jetting_job.schema.json)（对应 [`src/contracts/trigger.contract.ts`](../src/contracts/trigger.contract.ts)、[`src/contracts/stage.contract.ts`](../src/contracts/stage.contract.ts) 与 [`src/contracts/substrate.contract.ts`](../src/contracts/substrate.contract.ts)）

其余各域输出契约（`.bmp` 栅格编译器、二维撞击铺展与谱 Orchard 薄膜流平、点阵残差反演报告）统一导出自 [`src/contracts/index.ts`](../src/contracts/index.ts)（含 [`bmp.contract.ts`](../src/contracts/bmp.contract.ts)、[`leveling.contract.ts`](../src/contracts/leveling.contract.ts)、[`metrology.contract.ts`](../src/contracts/metrology.contract.ts)）。

---

### 1. 喷头与流体参数化预设（`PrintheadPreset`）

所有参数强制采用显式国际单位制（SI）：
- **多排几何与光栅分度拓扑（`geometry`）**：`nozzle_count`、`rows`（支持 `1..8`，如双排 `2` 或四排 `4`）、`native_npi`（合并原生 NPI，排内节距按 `rows × (25400 / native_npi)` 计算）、`shared_wall_phases`（排内循环相位数，同排相邻共享侧壁步长 $\Delta k = \pm \text{rows}$，同槽同相步距 $\Delta k = \pm (\text{rows}\cdot\text{phases})$）、`row_offset_mm`（相邻排扫描轴物理间距 $L_{\text{row}}$，单位 `mm`）、可选 `encoder_xdpi`（物理光栅尺触发分度，默认 `native_npi * 8`）以及固定坏孔列表 `clogged_nozzles` / `misdirected_nozzles`。
- **声学热耦合与主动门限（`acoustics` & `fluid`）**：`tail_braking_factor`（主动弯月面尾制动）、`subthreshold_agitation_gain` 与 `thermal_self_heating_gain` 驱动两遍 Arrhenius 热–黏耦合闭环（$\mu_{\text{eff}} = \mu_0 e^{-0.035\Delta T}$）；`meniscus_pressure_mbar <= 0` 与 `surface_tension_mn_m` 决定 Young–Laplace 毛细稳态窗 $\Delta P_{\text{cap}} = 4\gamma / D_{\text{noz}}$；`non_volatile_solids_ratio` 协同独立基底预设决定干膜收缩与咖啡环可用性。
- **参数化波形与安全钳位（`waveform` & `limits`）**：`tdm_segments` 与 `tdm_slot_cycles`（默认 `20`）决定多段 TDM 行频天花板；`dac_step_mv` 执行硬件 DAC 量化；驱动电压严格采用标准物理区间 `limits.voltage_range_v = [vMin, vMax]` 钳位，零任何私有偏移或硬编码回退字段。
- **独立基底与流平 ROI 配置（`domains/substrate` & `Stage3Leveling`）**：内置 `high_dome_glass`、`low_angle_coated_glass`、`plasma_primed_wafer`、`patterned_quartz_template` 与 `custom_substrate` 预设，与喷头预设正交解耦；`TwinControlState.levelingPatchSizeMm` 支持 `0.5 | 0.8 | 1.6 mm` 微距流平 ROI 视野切换。
- **工程抽屉内的本地沙箱导入导出**：自定义预设与工单 JSON 通过顶栏 **「工程辅控 / Engineering」→ 第 5 组「开源合规与 Schema JSON 导入导出」** 在浏览器本地内存中离线加载与校验（沙箱说明见 [`local_profiles/`](../local_profiles/README.md)）；位图文件（`.bmp`）则由 **「02 打印方案 / Print Plan」→「1. 图案来源」** 内嵌拖拽区直接载入（若向 JSON 入口误传 `.bmp`，[`complianceGuard.ts`](../src/utils/complianceGuard.ts) 会友好拦截并指引至 Stage 2）；所有入库至 `presets/` 与 `examples/` 的文件必须严格通过 `npm run audit:compliance` 递归 Schema 校验。

---

### 2. 机台运动、多排姿态与规范 `JettingJob` 坐标契约

[`schemas/jetting_job.schema.json`](../schemas/jetting_job.schema.json) 的 `strategy_tag`（`"fine_multipass" | "fast_singlepass" | "hybrid_edge_lock" | "custom"`）、`stage` 节点与 `passes` 数组完整定义了一套可精确往返重放（Round-Trip Replay）的打印任务契约（参考 [`examples/sample_hybrid_edge_lock_job.json`](../examples/sample_hybrid_edge_lock_job.json)）：

#### 2.1 `stage` 运动与同步字段表

| `stage` 字段名 | 类型与约束 | 单位 | 归属子域 | 物理含义与缺省回退策略 |
| :--- | :--- | :--- | :--- | :--- |
| `scan_speed_mm_s` | `number > 0`（必填） | `mm/s` | `domains/stage` | 滑台恒速打印窗口目标扫描速度 $V_{\text{scan}}$ |
| `stage_accel_mm_s2` | `number > 0`（可选） | `mm/s²` | `domains/stage` | 滑台梯形加减速斜率 $a_{\text{stage}}$（缺省 `2000 mm/s²`），直接耦合进入每列着陆弹道速度 $V_x(x)$ |
| `base_standoff_mm` | `number > 0`（必填） | `mm` | `domains/stage` | 喷孔板至基底基准工作距 $H_0$ |
| `wafer_bow_amplitude_um` | `number >= 0`（可选） | `µm` | `domains/substrate` | 基底宏观抛物线弓曲幅值 $\Delta H$ |
| `dry_zone_span_mm` | `number >= 0`（可选） | `mm` | `domains/stage` | 中央打印区外围边缘保护带（Edge Guard Band）暨滑台加速助跑裕度 $L_{\text{margin}}$ |
| `row_mode` | `"dual_row" \| "single_row_collinear"` | 枚举 | `domains/planner` | 多排交错（`1×` 趟）或单排共线穿插（`rows×` 趟，启用 Row 0 消除偏航奇偶劈裂） |
| `head_yaw_deg` | `number`（可选） | `deg` | `domains/stage` | 喷头绕基底法向 $Z$ 的静态安装偏航角 $\theta_{\text{yaw}}$ |
| `row_timing_trim_um` | `number`（可选） | `µm` | `domains/trigger` | 光栅编码器前后排沿扫描轴延时微调量 $\Delta x_{\text{row}}$（对 Y 向行距无投影） |
| `inter_row_velocity_delta_pct` | `number`（可选） | `%` | `domains/printhead` | 奇排相对偶排的出射初速不对称百分比 $\Delta v_{\text{row}}$ |
| `bidirectional` | `boolean`（必填） | 布尔 | `domains/trigger` | 是否允许 `+X / -X` 双向往返扫描（决定 Domain 07 双向可辨识度） |
| `ballistic_feedforward` | `boolean`（必填） | 布尔 | `domains/trigger` | 开启移动基底参考系电子延时 + 净气动滞后双向飞行前馈 |
| `moire_free_stepping` | `boolean`（必填） | 布尔 | `domains/planner` | 开启黄金比例准周期亚像素去莫尔 Y 向步进 |
| `phase_isolated_firing` | `boolean`（可选） | 布尔 | `domains/trigger` | 开启 TDM 同排相位隔离（所有 A/B/C 相位按时隙错峰保持出墨，消除相邻侧壁瞬态串扰） |
| `abc_phase_compensation` | `boolean`（可选） | 布尔 | `domains/trigger` | 开启排内 ABC 三相时分斜率补偿与双排编码器基准延迟锁相 |

#### 2.2 规范 `[column_tick, nozzle_index, level_code]` 坐标映射与状态机

- **沿扫描向 X 坐标（`column_tick`）**：以中央有源打印区左边界 `-dieHalfX` 为零点，按光栅物理步距 `encoderGridStepMm = 25.4 / encoderXdpi` 量化：
  $$x_{\text{nom}} = -\text{dieHalfX} + \text{column\_tick} \cdot \text{encoderGridStepMm}, \qquad \text{column\_tick} = \operatorname{round}\!\left(\frac{x_{\text{nom}} + \text{dieHalfX}}{\text{encoderGridStepMm}}\right)$$
  导出（[`buildJettingJobExport`](../src/domains/benchmarkAndExport.ts)）与回放（[`compileSwathPassPlan`](../src/domains/planner/swathPlanner.ts)）共享 `SwathPlanSpec` SSOT，往返量化误差严格受限于 $\le 0.5\,\text{tick}$。
- **跨扫描向 Y 坐标（`nozzle_index`）**：直接对应物理喷孔下标 `0 .. nozzle_count - 1`，以喷头阵列中心对齐基底中心（`nozzleIndexToNominalYMm`）加上每趟 `y_subpixel_shift_um`。
- **回放状态机边界**：导入工单后将 `swathPlan.patternSource` 设为 `'imported_job'` 并在 Stage 2 左侧显示「外部工单回放中 / Imported Job Active」标识；在 Stage 2 点击清除按钮或切换至合成场 / `.bmp` / 策略 / `bpp` / 编译模式时，自动平滑退出外部工单模式并返回实时编译状态，杜绝 UI 控件与画布不一致。

---

### 3. 三支柱因果四步前向预检与闭环标定工作流

1. **Pillar 01 声热与弯月面窗口预检**：在 **01 出墨** 检查是否处于 `ideal_jetting` 且未触发 `air_ingestion` / `flooding`（可在工程辅控抽屉第 2 组核对 $\Delta P_{\text{cap}}$ 与自热 $\Delta T \to \mu_{\text{eff}}$ 偏移），确认 Derby `(Re, We, Z)` 与 `1..6 dpd` 合滴无拖尾卫星滴。
2. **Pillar 02 多趟编译、助跑窗与 TDM 门禁预检**：在 **02 打印方案** 选择合成场、内置/自定义 `.bmp` 或导入 `JettingJob`，核对 $L_{\text{acc}} \le L_{\text{margin}}$ 与请求行频 $f_{\text{req}} \le f_{\max}(\text{bpp}, \text{TDM})$，并在动态逐趟播放器中检视 `Hybrid Edge-Lock` 边缘锁边效果与三策略实时评分。
3. **Pillar 03 气动着陆与薄膜流平诊断**：在 **03 落点·铺展·流平** 检视 `2D 膜厚与流平剖面`（`0–2000 ms` 实时 `Ra`、`PV`、流平率与 `Orchard τ`）、切换 `落点微距 6× Loupe` 核对奇偶行距对 $(p_{\text{narrow}}, p_{\text{wide}})$ 是否满足 $p_{\text{narrow}} > 2 R_{\text{wet}}$，并在 `Web3D 连续液膜与喷印仿真` 中验证 `0.80 mm` 微观变形液膜或 `10 mm` 整机台架姿态。
4. **Domain 07 三轴正交点阵残差反演与共线兜底**：打开 **工程辅控抽屉 → 第 4 组「真实点阵逆向标定与共聚焦」**，确认可辨识度为 `full_bidirectional`（双向扫描）后即可一键将 Y 向劈裂（$\Delta\theta_z$）、同向排差（$\Delta x_{\text{row}}$）与往返反相梳差（$\Delta V_{\text{row1}}$）闭环配平（或进入共聚焦模态窗输入实测数据）；若旋转台被机械锁死，直接切至 `single_row_collinear` 以 `rows×` 趟换取零偏航劈裂与减半的流道压降。
