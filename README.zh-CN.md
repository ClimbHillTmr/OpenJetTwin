<div align="center">

# <img src="public/brand-mark.svg" width="30" alt=""> OpenJetTwin

**三支柱因果工作台 · 七域正交物理与二维谱方法薄膜流平 Web3D 喷墨数字孪生**

*01 出墨与气动着陆 · 02 极简四要素打印方案（矩形/六方/BMP） · 03 铺展与对数时间轴 Orchard 薄膜流平*

**[English (README.md)](README.md)** · **简体中文**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Physics: 7-Domain + Spectral Orchard](https://img.shields.io/badge/Physics-7--Domain%20%2B%20Orchard%20SI-emerald.svg)](docs/ARCHITECTURE_AND_PHYSICS_SPEC.md)
[![Live Workbench](https://img.shields.io/badge/Live_Workbench-Web3D%2060%20FPS-205b6d?style=flat-square)](https://climbhilltmr.github.io/OpenJetTwin/)

**[打开在线 60 FPS Web3D 工作台 ↗](https://climbhilltmr.github.io/OpenJetTwin/)** · **[七域物理与流平规范](docs/ARCHITECTURE_AND_PHYSICS_SPEC.md)** · **[文献基准验证](docs/LITERATURE_BENCHMARKS.md)** · **[贡献指南](CONTRIBUTING.md)** · **[Clean-Room 合规边界](SECURITY_AND_COMPLIANCE.md)** · **[姊妹工具：InkWave 单通道波形台 ↗](https://climbhilltmr.github.io/inkwave/)**

</div>

---

### 项目定位与因果三支柱设计

**`OpenJetTwin`** (`v0.4.0`) 是一套 `100%` 厂商中立、零商业保密（Zero-NDA）载荷、纯浏览器原生运行（`60 FPS` WebGL / `THREE.InstancedMesh` + `128 × 128` 实时变形连续液膜）的多喷嘴压电喷墨与运动机台实时正向物理暨逆向计量数字孪生平台。

界面采用**一屏零滚动三支柱因果工作室**（`100dvh` 锁屏排版，已于 `1440×900` 与 `1280×800` 实机验证零滚动），顶部常驻可点击的**`上游参数继承链条`**串联 **`1 出墨与着陆` → `2 打印方案` → `3 铺展与流平`**，配以一键 **`总览`**、全局工程**步长微调器**（`[-]`/`[+]` + 快捷档位胶囊）及默认收起的五组折叠 **`工程辅控抽屉`**，将每阶段主控件收敛至 **4–5 项**；底层在浏览器内存中完整执行**七域正交有向无环图（DAG）+ 二维反射谱 Orchard 薄膜流平求解器**（`src/contracts/` + `src/domains/{substrate, planner, printhead, stage, trigger, ballistics, leveling, metrology}`），单次全链路耦合求解与 `128 × 128` 谱构建耗时 **`<= 15 ms`**，`0 ms – 600 s` 对数流平时间轴交互拖动耗时 **`<= 4 ms`**，零后端服务器与外部 CDN 依赖。

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/screenshots/stage1_jetting_flight.png" alt="阶段 1：五段波形与工作距飞行着陆"><br><sub><b>01 · 五段完整波形与工作距 H₀ 气动着陆</b></sub></td>
    <td align="center" width="33%"><img src="docs/screenshots/stage2_swath_plan.png" alt="阶段 2：极简四要素多趟与六方打印方案"><br><sub><b>02 · 图案（矩形/六方/BMP）· 趟数 · 双排 · ABC</b></sub></td>
    <td align="center" width="33%"><img src="docs/screenshots/stage3_thin_film_leveling.png" alt="阶段 3：2D/1D/Web3D 对数时间轴薄膜流平"><br><sub><b>03 · 2D 膜厚 · 1D 剖面 · 对数流平时间轴</b></sub></td>
  </tr>
</table>

面向喷墨自适应平坦化（IAP）、紫外纳米压印（UV-NIL）、OLED/量子点显示喷印与功能电子增材制造，`OpenJetTwin` 实时定量回答四大核心工程问题：

1. **热–声–弯月面耦合出墨机理**：分段驱动电压 $V$、主脉宽（$t_p$ vs $t_{\text{ac}}$）、主动弯月面尾制动、Young–Laplace 毛细门限（$P_{\text{men}}$ vs $\Delta P_{\text{cap}}$）与两遍迭代 Arrhenius 自热降黏（$\mu_{\text{eff}} = \mu_0 e^{-0.035\Delta T}$）如何共同决定 `1–6 dpd` 合滴体积、近阈值区体积抖动（`CV%`）、尾随卫星滴断裂与 Derby `(Re, We, Z)` 适印相图？
2. **`.bmp` 位图与多排打印方案编译**：当任意 `1 / 2 / 4 / 8 / 24 / 32-bit` `.bmp` 版图或标准 `JettingJob` 以双排/四排交错（`1×`）或单排共线（`rows×`）模式编译时，1:1 映射的喷孔占空比如何使 1D 泊松公共歧管压降槽产生真实非对称凹陷，并在 `Hybrid Edge-Lock` 下锁定特征边缘？
3. **运动台参考系气动着陆与薄膜毛细流平**：在“静止喷头 + 移动基底”参考系二维耦合 Schiller–Naumann 气阻与斜坡局域速度 $V_x(x)$ 下，着陆液滴如何经历撞击铺展（$\mathrm{We}_{\text{imp}}, \beta_{\max}, K_{\text{imp}}$）、并合门控判定（`isolated_pinned_caps` 孤立球冠保护 vs `partial_coalescence` / `continuous_film`）、`0–2000 ms` 反射 Neumann 二维谱 Orchard 毛细流平 $h(x,y,t)$ 及挥发收缩/质量守恒咖啡环演化（$h_{\text{dry}}$）？
4. **基于真实着陆点阵的非重言正交反演**：仅依据真实着陆点阵 `scale4.dots` 残差（或共聚焦实测输入），如何无串扰地反演机械旋转台调平角 $\Delta\theta_z$（`arcsec`）、光栅尺排间延时 $\Delta x_{\text{row}}$（`µm` / ticks）与后排电压修调 $\Delta V_{\text{row1}}$（`V`），并显式区分 `full_bidirectional`（双向全可辨识）与 `unidirectional_ambiguous`（单向混叠不可解耦）？

---

### 三支柱因果工作室与工程辅控抽屉

- **01 · 出墨与气动着陆工作室（[`Stage1Jetting.tsx`](src/components/stages/Stage1Jetting.tsx)）** — 左侧 **5 项工程步长控制**（驱动电压 $V$ ±0.5 V、主脉宽 $t_p$ ±10 ns + `t_ac` 共振锁、灰阶连打 `1..6 dpd`、工作距高度 $H_0$ `0.5–2.5 mm`、扫描速度 $V_{\text{scan}}$ `60–240 mm/s`）+ 紧凑 `μ / γ` 微调与流道快捷入口。主区一屏呈现**完整五段式压电波形**（`1 吸墨 → 2 驻留 → 3 推墨 → 4 尾刹 → 5 余振`）与声腔压力 `p(t)` 双轨示波器、联动 `0–99 µs` 弯月面断裂频闪仪、**实时工作距 $H_0$ 气动飞行与偏置着陆画布**（[`flightTrajectoryRenderer.ts`](src/components/viewports/flightTrajectoryRenderer.ts)，直观展示库埃特剪切气流、主/卫星滴弯曲弹道与着陆偏移 $\Delta x$）以及 Derby `(Re, We, Z)` 适印窗口。
- **02 · 极简四要素打印方案工作室（[`Stage2Plan.tsx`](src/components/stages/Stage2Plan.tsx)）** — 剥离专用模板锁边冗余，纯聚焦 **4 项通用排程核心**：① **图案**（矩形均匀阵、六方密排 Hex、3 组内置 `.bmp` 模板及拖拽上传 `.BMP`）、② **打印趟数与点距**（`1P / 2P / 4P / 6P` 离散档位 + 可选目标点距 $a$）、③ **单排共线 / 两排交错**、④ **ABC 三相口**（三相时分补偿、同排相位隔离与 `A/B/C` 相位着色）。右侧并排呈现逐趟扫掠播放器与继承自阶段 1 的实时配方评估卡（`V_drop`、点距 $a$、趟间延迟 $\Delta t_{\text{pass}}$、预测湿膜 $h_{\text{wet}}$、`2R vs a` 并合预判与 `.bmp` 直方图）。
- **03 · 铺展、并合与薄膜流平实验室（[`Stage3Leveling.tsx`](src/components/stages/Stage3Leveling.tsx)、[`Stage3ControlRail.tsx`](src/components/stages/Stage3ControlRail.tsx)、[`Stage3KpiGrid.tsx`](src/components/stages/Stage3KpiGrid.tsx)）** — 左侧 **4 项工程步长控制**（基底表面预设、平衡接触角 $\theta_c$ `0.5°–32°`、非挥发固含量 $\phi_{\text{solid}}$ `40%–100%`、**对数里程碑流平时间轴** `0ms / 10ms / 100ms / 1s / 10s / 100s / 600s / 固干` + `Play/Pause` + `0.5 / 0.8 / 1.6 mm` 微距视野 + 可选`顺序多趟流平 μ(φ)` Krieger–Dougherty 浓缩增稠、`咖啡环`、`多趟趟间钉扎 Wet-on-Pinned` 及 **`固定基线 A/B`**）。主视口采用**一屏 12 列并排结构**，并支持顶栏一键复制 **URL 配方哈希链接**（`#stage=...&r=...`）：
  1. **`2D 膜厚与流平剖面`（默认）**：左侧 7 列呈色盲友好的 Teal–Amber–Ivory `128 × 128` 液膜厚度场 $h(x,y,t)$（带可拖拽 X/Y 剖线准星），右侧 5 列上下并排 1D 截面轮廓 `h_0(x) / h(x,t) / h_dry(x)`（固定基线后叠加紫色虚线 `⋯ Base A`）、2×3 计量卡片（`2R vs a`、`并合率`、`Ra`、`PV`、`流平率`、`Orchard τ / 干膜 h_dry` 及实时 $\Delta$ 差值）与撞击铺展/顺序粘度诊断。
  2. **`落点微距 6× Loupe`（[`Viewport3DotMatrix.tsx`](src/components/Viewport3DotMatrix.tsx)）**：亚微米级着陆点阵显微镜，支持 $V_x(x)$ 助跑速度条、`6×` 双排/三相微距卡尺（含干膜内环虚线与 `BMP底图` 叠加）、单滴悬停探针与莫尔密度热图。
  3. **`Web3D 连续液膜与喷印仿真`**：双尺度 Web3D 切换器——默认**`微观连续液膜 (0.50 / 0.80 / 1.60 mm)`**（[`web3dMicroFilmFactory.ts`](src/components/viewports/web3dMicroFilmFactory.ts)），实时变形渲染 `128 × 128` 连续液面；一键切换至**`整机晶圆台架 (10 mm)`**（[`Viewport2Web3D.tsx`](src/components/Viewport2Web3D.tsx)），呈现多排真实孔轨（`rows >= 1`）、全排均衡液滴雨、晶圆弓曲、ROI 微距框及按 $\theta_c$ 缩放的球冠落点。
- **常驻上游因果继承条（[`UpstreamContextBar.tsx`](src/components/stages/UpstreamContextBar.tsx)）与全链路总览（[`PipelineOverview.tsx`](src/components/stages/PipelineOverview.tsx)）** — 顶栏下方 `28 px` 因果链实时透传阶段 1→2→3 核心指标，点击胶囊一键跳转；`总览` 视图一屏呈现三列摘要卡片与实时缩略画布。
- **五组折叠工程辅控抽屉（[`EngineeringDrawer.tsx`](src/components/drawer/EngineeringDrawer.tsx)）与共聚焦反演窗（[`ConfocalMetrologyModal.tsx`](src/components/ConfocalMetrologyModal.tsx)）** — 默认收起的 `420 px` 侧滑抽屉，聚合`1. 机台运动学与助跑斜坡`（含 `V_x(x)` 曲线）、`2. 流道水力学与热耦合`（含 1D 泊松压降槽）、`3. 编码器/偏航与多排硬件对齐`、`4. 真实点阵逆向标定与共聚焦`（含 `identifiability` 可辨识度状态及一键闭环配平）、`5. 开源合规与 Schema JSON 导入导出`。

---

### 七域正交架构与二维谱流平求解器

| 物理功能域与契约 | 核心控制方程、物理耦合机制与对应硬件执行器 |
| :--- | :--- |
| **01 · 独立基底与成膜域**<br>[`substrate.contract.ts`](src/contracts/substrate.contract.ts) · [`domains/substrate`](src/domains/substrate/) | **表面润湿、前驱膜超铺展、溶剂挥发与晶圆地形**：与运动台完全解耦；建模亚度级前驱膜接触角弛豫（$0.2^\circ\text{–}75^\circ$）、非挥发固含量收缩（$\phi_{\text{solid}}$）、密阵蒸汽屏蔽抑挥发、二维抛物线晶圆弓曲 $H(x,y) = H_0 + \Delta H_{\text{bow}}(x,y)$ 及带 `+` 对位标的外围边缘保护带。 |
| **02 · 栅格排程与 `.bmp` 编译域**<br>[`bmp.contract.ts`](src/contracts/bmp.contract.ts) · [`domains/planner`](src/domains/planner/) | **`SwathPlanSpec` 单一真源、`.bmp` 编译器与 `JettingJob` 回放**：纯 TS `1–32 bit` `.bmp` 解码器（[`bmpCodec.ts`](src/utils/bmpCodec.ts)）、形态学边缘锁边与 1:1 `rowNozzleMap` / 歧管占空比投影（[`bmpSwathCompiler.ts`](src/domains/planner/bmpSwathCompiler.ts)）、黄金比例去莫尔步进、泛化至任意 `rows >= 1` 的单排共线（`rows×` 趟）编译与标准 `[column_tick, nozzle_index, level_code]` 工单事件回放（[`swathPlanner.ts`](src/domains/planner/swathPlanner.ts)）。 |
| **03 · 运动台运动学与姿态域**<br>[`stage.contract.ts`](src/contracts/stage.contract.ts) · [`domains/stage`](src/domains/stage/) | **梯形助跑局域速度耦合与多排偏航姿态（`θ_yaw`）**：计算 $L_{\text{acc}} = V_{\text{scan}}^2 / (2 a_{\text{stage}})$、逐列向弹道引擎注入的真实空间速度 $V_x(x)$、梯形全长耗时 `fieldCycleTimeS`、邻排横轴劈裂 $\Delta y_{\text{yaw}} = L_{\text{row}}\sin\theta_{\text{yaw}}$ 及全排总展宽 $(N_{\text{rows}} - 1)L_{\text{row}}|\sin\theta_{\text{yaw}}|$。 |
| **04 · 光栅位置同步触发域**<br>[`trigger.contract.ts`](src/contracts/trigger.contract.ts) · [`domains/trigger`](src/domains/trigger/) | **可配置 `XDPI` 光栅 PSO 与动态 TDM 门禁**：支持公英制光栅分度、多段 TDM 波形周期与 `1/2/4 bpp` 硬件行频上限 $f_{\max}$、排间基准延时 $L_{\text{row}}/V_{\text{scan}} + \Delta x_{\text{row}}/V_{\text{scan}}$、循环 `A/B/C` 时隙及双向飞行前馈。 |
| **05 · 喷头多尺度声流热域**<br>[`printhead.contract.ts`](src/contracts/printhead.contract.ts) · [`domains/printhead`](src/domains/printhead/) | **两遍热–黏耦合环、主动弯月面门限与相位感知串扰**：基于喷孔直径 $D=2R$ 的 $\mathrm{Oh}, Z, \mathrm{We}, \mathrm{Re}$ 与统一 `computeDerbyMaxWeber` 真源、1D Bogy–Talke 声腔共振 + DAC 量化 + 求解器驱动频闪里程碑（[`cavityAcoustics.ts`](src/domains/printhead/cavityAcoustics.ts)）、Thomas 1D 泊松歧管压降 + 压电自热两遍 Arrhenius 黏度迭代（$\alpha_T = 0.035\ \text{°C}^{-1}$ 与去重 `1 + 0.03 ΔT` 压电电容增益）+ 区分同槽 $\Delta k = \pm(\text{rows}\cdot\text{phases})$ 与邻相 $\pm\text{rows}$ 衰减的串扰模型（[`manifoldHydraulics.ts`](src/domains/printhead/manifoldHydraulics.ts)）、主动吸气断墨/正压溢墨门限，以及开孔挥发延迟（[`orificeLatency.ts`](src/domains/printhead/orificeLatency.ts)）。 |
| **06 · 移动基底参考系二维弹道域**<br>[`domains/ballistics`](src/domains/ballistics/) | **Schiller–Naumann 全耦合气阻与一致性卫星滴**：在“静止喷头 + $+V_{\text{scan}}$ 移动基底”与库埃特剪切流 $u_{\text{air}}(z) = V_{\text{scan}}(1 - z/H)$ 下使用二阶中点法均匀积分二维/三维气阻（[`dropletFlightPhysics.ts`](src/domains/ballistics/dropletFlightPhysics.ts)），净滞后 $V_{\text{scan}} t_f - x_{\text{air}}(t_f)$、逐列斜坡局域速度采样、近阈值确定性抖动注入、同构 ODE 卫星滴轨迹及过驱动飞溅聚并（[`aeroSpreadSolver.ts`](src/domains/ballistics/aeroSpreadSolver.ts), [`splashClusterMerger.ts`](src/domains/ballistics/splashClusterMerger.ts)）。 |
| **06B · 撞击铺展与二维谱 Orchard 流平域**<br>[`leveling.contract.ts`](src/contracts/leveling.contract.ts) · [`domains/leveling`](src/domains/leveling/) | **双区铺展动力学与并合门控反射谱流平引擎**：Mundo/Derby 撞击飞溅判据（$K_{\text{imp}} \ge 57.7$）与 Pasandideh–Fard $\beta_{\max}$（[`spreadingKinetics.ts`](src/domains/leveling/spreadingKinetics.ts)）；纯 TS 迭代基-2 二维 DCT-II / IDCT-II（`128 × 128`，[`fft2d.ts`](src/domains/leveling/fft2d.ts)）；$O(M)$ 并查集连通域门控（孤立疏液球冠零融化保护，并合团簇在零通量反射 Neumann 边界下按 $\exp(-B k^4 t_{\text{eff}})$ 演化并逐团簇重归一化，体守恒误差 `< 0.5%`）与可选质量守恒咖啡环外流调制（[`thinFilmLevelingSolver.ts`](src/domains/leveling/thinFilmLevelingSolver.ts)）。 |
| **07 · 点阵残差统计反演域**<br>[`metrology.contract.ts`](src/contracts/metrology.contract.ts) · [`domains/metrology`](src/domains/metrology/) | **非重言点阵残差反演与可辨识度诊断**：完全不读取 `controls` 偏置参数，严格从着陆主滴 `scale4.dots` 按 `(row, direction, dpd)` 分组的实测 `(dx, dy)` 残差统计反演 $\Delta\theta_z$、$\Delta x_{\text{row}}$ 与 $\Delta V_{\text{row1}}$（[`inverseCalibrator.ts`](src/domains/metrology/inverseCalibrator.ts)），显式报告 `full_bidirectional` / `unidirectional_ambiguous` / `insufficient_data`，并配合共聚焦处方单反演器（[`confocalInversion.ts`](src/domains/metrology/confocalInversion.ts)）。 |

```mermaid
flowchart LR
    SUB["01 · 独立基底域\nsrc/domains/substrate"] --> PLN["02 · 排程与 .BMP 域\nsrc/domains/planner"]
    PLN & SUB --> PHD["05 · 喷头域 (两遍热-黏耦合)\n声腔 · 泊松流道 · 挥发"]
    PHD & SUB --> STG["03 · 运动台域\nV_x(x) 斜坡 · 多排 θ_yaw"]
    STG & PHD --> TRG["04 · 光栅同步 PSO\nXDPI · TDM · Δx_row · 前馈"]
    SUB & PLN & PHD & STG & TRG --> BAL["06 · 移动基底二维弹道\nSchiller-Naumann · 库埃特流"]
    BAL & SUB --> LEV["06B · 撞击铺展与二维流平\n基-2 DCT-II 反射谱 Orchard"]
    BAL & STG & TRG --> MET["07 · 点阵残差统计反演\nΔθ_z · Δx_row · ΔV_row1"]
```

---

### `.bmp` 位图输入与七域全耦合仿真

直接在 **② 打印方案工作室**（[`Stage2Plan.tsx`](src/components/stages/Stage2Plan.tsx)）的「1. 图案来源」区选择内置测试图样或拖拽上传任意 `.bmp` 文件，即可驱动全部下游物理域：

- **`1–32 bit` 原生二进制 DIB 解析**：[`bmpCodec.ts`](src/utils/bmpCodec.ts) 在浏览器内存中直接解码 `1 / 2 / 4 / 8 / 24 / 32-bit` 无压缩 `.bmp` 文件，完整支持 4 字节行对齐、正/倒序扫描、四种极性识别（`Auto / 深色为墨 / 浅色为墨 / 调色板索引`）、`90°` 转置及 3 组可下载标准测试图样。
- **1:1 喷孔拓扑对齐与形态学锁边**：位图行占空比直接投影至物理喷孔阵列驱动 1D 泊松歧管非对称压降，`rowNozzleMap` 保证着陆液滴与 Scale 2 缺陷/水力状态严格 1:1 对应；`Hybrid Edge-Lock` 自动锁定图形轮廓 `1 dpd`，峰值保持降采样保障百万像素位图仍保持 `60 FPS` Web3D。
- **双空间尺度与 03 原图叠底**：一键切换 `铺满`（Fit Active Die）与 `1:1` 物理节距，在阶段 2 即时查看原始灰度 vs 量化 `0..N dpd` 直方图，并在阶段 3 透镜 2（`落点微距 6× Loupe`）开启 `BMP底图` 逐点比对。

---

### 内置公开同行评审学术预设

[`presets/`](presets/) 目录下的内置预设均严格遵循 [`schemas/printhead_preset.schema.json`](schemas/printhead_preset.schema.json) 数据契约，参数提炼自公开同行评审学术文献：

| 预设 ID | 喷孔阵列与原生节距 | 供墨循环拓扑 | 流体物性 $(\mu,\ \gamma,\ P_{\text{men}})$ | 基准单滴 $(V_1,\ v_0)$ | 公开学术文献来源 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| [`generic_400npi_sharedwall_2pl`](presets/generic_400npi_sharedwall_2pl.json) | `512` 孔（`2` 排交错）<br>`400 NPI` · 三相共享侧壁 | `through_flow`（贯流循环） | `4.5 mPa·s` · `31 mN/m`<br>`-4.5 mbar` · $\theta_c=14^\circ$ | `2.50 pL` · `5.8 m/s`<br>($t_{\text{ac}} = 250\ \text{ns}$) | Wijshoff (2010); Voit et al. (2011); Derby (2010) |
| [`generic_600npi_mems_3pl`](presets/generic_600npi_mems_3pl.json) | `1200` 孔（`4` 排阵列）<br>`600 NPI` · 独立腔体 MEMS | `recirculating_mems`（喷嘴微循环） | `7.0 mPa·s` · `30 mN/m`<br>`-4.5 mbar` · $\theta_c=18^\circ$ | `3.20 pL` · `6.5 m/s`<br>($t_{\text{ac}}\approx 292\ \text{ns}$) | Lohse (2022); Derby (2010) |
| [`generic_300npi_functional_8pl`](presets/generic_300npi_functional_8pl.json) | `512` 孔（`2` 排交错）<br>`300 NPI` · 两相共享侧壁 | `end_fed_manifold`（单端供墨歧管） | `9.5 mPa·s` · `34 mN/m`<br>`-6.0 mbar` · $\theta_c=24^\circ$ | `8.50 pL` · `6.0 m/s`<br>($t_{\text{ac}}\approx 356\ \text{ns}$) | Bogy & Talke (1984); Derby (2010) |

---

### Clean-Room 开源边界与零设备指纹防火墙

详见 [`SECURITY_AND_COMPLIANCE.md`](SECURITY_AND_COMPLIANCE.md) 与 [`docs/SCHEMA_AND_INTEGRATION_GUIDE.md`](docs/SCHEMA_AND_INTEGRATION_GUIDE.md)：

- **100% 厂商中立与零实验室设备指纹**：MIT 开源许可，仅实现公开学术物理方程；每次构建与 CI 均运行零明文纯哈希审计器 [`scripts/audit_compliance.mjs`](scripts/audit_compliance.mjs)（涵盖源码、`dist/` 构建产物、所有 Markdown 相对路径链接及 Git 提交信息），离线自定义 JSON 说明见 [`local_profiles/`](local_profiles/README.md)（通过工程辅控抽屉第 5 组在浏览器内存中解析）。
- **正向多喷嘴物理边界与工具链协同**：`OpenJetTwin` 聚焦于多喷嘴正向物理、`.bmp`/工单排程编译、三维气动着陆与薄膜毛细流平（开放契约示例见 [`examples/sample_hybrid_edge_lock_job.json`](examples/sample_hybrid_edge_lock_job.json)）；单通道波形设计与示波器 CSV 拟合可配合姊妹工具 **[InkWave](https://github.com/ClimbHillTmr/inkwave)**（[在线演示](https://climbhilltmr.github.io/inkwave/)）使用。

---

### 无头 Core SDK、零依赖 CLI 与可复现文献基准

除浏览器交互工作台外，`OpenJetTwin` 提供零 React/DOM/Three.js 依赖的纯 Node/TypeScript 无头核心库（`src/core/index.ts`），可直接用于批量 DOE 扫描、CI 物理回归与工艺参数优化闭环：

```ts
import fs from 'node:fs';
import {
  createHeadlessControlsFromPreset,
  solveCoupledTwin,
  evaluateLevelingAtTime,
} from './src/core/index.ts';

const preset = JSON.parse(fs.readFileSync('presets/generic_400npi_sharedwall_2pl.json', 'utf8'));
const controls = createHeadlessControlsFromPreset(preset, 'hybrid_edge_lock');
controls.passDepositionMode = 'sequential';
controls.levelingViscosityModel = 'krieger_dougherty';

const snapshot = solveCoupledTwin(preset, controls);
const frame = evaluateLevelingAtTime(snapshot.levelingField, 1000);
console.log(frame.roughnessRaNm, frame.planarizationRatioPct);
```

通过零依赖命令行工具（`scripts/cli.mjs`）执行单次求解或参数扫描：

```bash
# 单次七域耦合与流平求解（输出 JSON）
node scripts/cli.mjs run --preset presets/generic_400npi_sharedwall_2pl.json --mode sequential --time-ms 1000

# 一维参数扫描（导出 CSV）
node scripts/cli.mjs sweep --preset presets/generic_400npi_sharedwall_2pl.json --param contactAngleDeg --values 2,5,10,18 --format csv
```

可复现的经典解析与半解析文献基准（执行 `npm run bench:literature`，详见 [`docs/LITERATURE_BENCHMARKS.md`](docs/LITERATURE_BENCHMARKS.md)）：

| 验证基准 | 对应学术文献 | 实测最大误差 |
| :--- | :--- | :--- |
| 5 区间适印性窗口 $Z = 1/\mathrm{Oh}$ | Derby (2010) | **0.00000%**（最大相对误差） |
| 1D 余弦波纹毛细流平衰减（$0.25\tau$–$2.0\tau$） | Orchard (1962) | **0.1210%**（最大相对误差） |
| 1D 声腔最佳脉宽 $L/c$ 峰值跟踪 | Bogy & Talke (1984) | **0.091%**（最大峰值跟踪误差） |

---

### 项目目录结构

```text
OpenJetTwin/
├── README.md                                 # 英文版主文档 (English Edition)
├── README.zh-CN.md                           # 简体中文完整文档 (Simplified Chinese Edition)
├── CONTRIBUTING.md                           # 开源贡献指南与 Clean-Room PR 检查清单
├── SECURITY_AND_COMPLIANCE.md                # Clean-Room 开源与零设备指纹合规声明
├── public/brand-mark.svg                     # 海岸山形–声波矢量标识
├── docs/
│   ├── ARCHITECTURE_AND_PHYSICS_SPEC.md      # 七域正交物理、二维弹道、点阵反演与谱 Orchard 流平规范
│   ├── LITERATURE_BENCHMARKS.md              # 可复现 Derby / Orchard / Bogy-Talke 文献验证报告
│   └── SCHEMA_AND_INTEGRATION_GUIDE.md       # JSON Schema 数据契约与四步闭环调机指南
├── schemas/
│   ├── printhead_preset.schema.json          # 厂商中立喷头、声学、流体与 TDM 契约 Schema
│   └── jetting_job.schema.json               # 机台与 [tick, nozzle, level] 多趟打印工单 Schema
├── presets/                                  # 3 组基于公开同行评审文献标定的标准喷头预设
├── examples/sample_hybrid_edge_lock_job.json # 分区锁边混合双趟与助跑参考工单
├── local_profiles/                           # Git 忽略的本地离线自定义 JSON 沙箱目录
├── src/
│   ├── App.tsx                               # 三支柱因果路由壳层 (#stage=...&r=...) 与 URL 配方自动恢复
│   ├── core/index.ts                         # 纯 Node/TS 无头核心 SDK（零 React/DOM/Three.js 依赖）
│   ├── contracts/                            # 正交 TypeScript 数据契约 (printhead, substrate, bmp, stage, trigger, leveling, metrology)
│   ├── domains/                              # 单向 DAG 物理求解域 (全耦合 <= 15 ms，流平拖动 <= 4 ms)
│   │   ├── substrate/                        # 独立基底润湿、亚度级超铺展、溶剂挥发与晶圆弓曲地形
│   │   ├── planner/                          # SwathPlanSpec 真源、.bmp 1:1 映射编译、rows>=1 共线与 JettingJob 回放
│   │   ├── printhead/                        # Scale 1 声腔/Derby 真源、Scale 2 流道/ΔT/串扰、Scale 3 待机挥发
│   │   ├── stage/                            # 梯形助跑包络 V_x(x) 与多排刚体偏航投影
│   │   ├── trigger/                          # 可配置 XDPI 光栅位置同步 PSO、TDM 上限与飞行前馈
│   │   ├── ballistics/                       # 移动基底参考系二维 Schiller-Naumann/库埃特弹道与斜坡速度耦合
│   │   ├── leveling/                         # 基-2 二维 DCT-II、Mundo/Pasandideh-Fard 撞击、Orchard 与顺序 Krieger-Dougherty 流平
│   │   └── metrology/                        # 非重言点阵残差统计反演 (可辨识度诊断) 与共聚焦逆向处方单
│   ├── components/
│   │   ├── HeaderBar.tsx                     # 44 px 因果导航、预设选择、配方链接分享、工程抽屉、昼夜与中英切换
│   │   ├── stages/                           # UpstreamContextBar, Stage1..3 (ControlRail/KpiGrid), PipelineOverview 与对数时间轴辅助
│   │   ├── drawer/                           # EngineeringDrawer (五组折叠辅控抽屉) 与 drawerHelpers
│   │   ├── dock/                             # StepperControl 工程步长微调器、stepperHelpers 与 SliderRow
│   │   ├── viewports/                        # 2D Canvas (五段波形/工作距飞行/扫掠/膜厚+A/B基线/6x卡尺) 与双尺度 Web3D
│   │   ├── Viewport2Web3D.tsx                # 整机晶圆台架 (10 mm) Three.js InstancedMesh 视窗
│   │   ├── Viewport3DotMatrix.tsx            # 落点微距 6x 卡尺、助跑速度条与莫尔密度视窗
│   │   └── ConfocalMetrologyModal.tsx        # 共聚焦显微镜实测三轴正交调机处方单弹窗
│   ├── presets/builtinPresets.ts             # 内置学术预设注册表与默认控制参数工厂
│   └── utils/                                # 1..32-bit .bmp 编解码、URL 配方编解码、Clean-Room 防火墙与太阳昼夜/双语词典
├── tests/                                    # 串行执行确定性物理、谱流平、SDK/CLI、.bmp、URL 配方与防火墙测试
└── scripts/                                  # 零依赖 CLI、文献基准验证、哈希合规/链接审计器与静态发布脚本
```

---

### 本地快速启动与自动化校验

运行环境要求 `Node.js >= 20`（推荐 `Node.js 22 LTS` 及以上版本以支持原生 `--experimental-strip-types` 测试执行）：

```bash
# 1. 安装精简零 Babel 依赖
npm install

# 2. 执行 TypeScript 类型检查、单元测试、文献基准验证、生产打包与合规复检
npx tsc -b
npm test
npm run bench:literature
npm run build
node scripts/audit_compliance.mjs --include-dist --check-git

# 3. 启动本地 Vite 热更新工作台
npm run dev
```

---

### 参考文献与学术引用

1. Orchard S E. On surface levelling in viscous liquids and gels. *Applied Scientific Research, Section A*, 1962, 11: 451–464.
2. Bogy D B, Talke F E. *IBM Journal of Research and Development*, 1984, 28(3): 314–321.
3. Mundo C, Sommerfeld M, Tropea C. Droplet-wall collisions: Experimental studies of the deformation and breakup process. *International Journal of Multiphase Flow*, 1995, 21(2): 151–173.
4. Pasandideh-Fard M, Qiao Y M, Chandra S, Mostaghimi J. Capillary effects during droplet impact on a solid surface. *Physics of Fluids*, 1996, 8(3): 650–659.
5. Eggers J. *Reviews of Modern Physics*, 1997, 69(3): 865–929.
6. Derby B. *Annual Review of Materials Research*, 2010, 40: 395–414.
7. Wijshoff H. *Physics Reports*, 2010, 491(4–5): 77–177.
8. Voit W, et al. *Macromolecular Materials and Engineering*, 2011, 296(3–4): 215–227.
9. Singhal S, Meissl M J, Bonnecaze R T, Sreenivasan S V. *Physics of Fluids*, 2013, 25(9): 092002.
10. Lohse D. *Annual Review of Fluid Mechanics*, 2022, 54: 349–382.

```bibtex
@software{openjettwin2026,
  author       = {{OpenJetTwin Contributors}},
  title        = {{OpenJetTwin: Clean-Room Three-Pillar Multi-Scale Web3D Digital Twin for Industrial Piezoelectric Inkjet Printheads}},
  version      = {0.4.0},
  year         = {2026},
  publisher    = {GitHub},
  url          = {https://github.com/ClimbHillTmr/OpenJetTwin}
}
```

---

<div align="center">
  <sub><b>保持好奇，尊重证据。</b> · Stay curious. Follow the evidence.</sub>
</div>
