<div align="center">

# <img src="public/brand-mark.svg" width="30" alt=""> OpenJetTwin

**三支柱因果工作台 · 七域正交物理与二维谱方法薄膜流平 Web3D 喷墨数字孪生**

*01 出墨工作室 · 02 逐趟打印方案 · 03 落点·铺展·Orchard 毛细流平实验室*

**[English (README.md)](README.md)** · **简体中文**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Physics: 7-Domain + Spectral Orchard](https://img.shields.io/badge/Physics-7--Domain%20%2B%20Orchard%20SI-emerald.svg)](docs/ARCHITECTURE_AND_PHYSICS_SPEC.md)
[![Live Workbench](https://img.shields.io/badge/Live_Workbench-Web3D%2060%20FPS-205b6d?style=flat-square)](https://climbhilltmr.github.io/OpenJetTwin/)

**[打开在线 60 FPS Web3D 工作台 ↗](https://climbhilltmr.github.io/OpenJetTwin/)** · **[七域物理与流平规范](docs/ARCHITECTURE_AND_PHYSICS_SPEC.md)** · **[Clean-Room 合规边界](SECURITY_AND_COMPLIANCE.md)** · **[姊妹工具：InkWave 单通道波形台 ↗](https://climbhilltmr.github.io/inkwave/)**

</div>

---

### 项目定位与因果三支柱设计

**`OpenJetTwin`** (`v0.3.0`) 是一套 `100%` 厂商中立、零商业保密（Zero-NDA）载荷、纯浏览器原生运行（`60 FPS` WebGL / `THREE.InstancedMesh` + `128 × 128` 实时变形连续液膜）的多喷嘴压电喷墨与运动机台实时正向物理暨逆向计量数字孪生平台。

界面围绕喷墨制造的天然物理因果链组织为**三支柱因果工作室**（**`1 出墨` → `2 打印方案` → `3 落点·铺展·流平`**），配合一键切换的**`总览 (Pipeline Overview)`**及默认收起的五组折叠**`工程辅控抽屉`**，将首屏控制项收敛至**每阶段 ~6 个核心参数**；底层在浏览器内存中完整执行**七域正交有向无环图（DAG）+ 二维反射谱 Orchard 薄膜流平求解器**（`src/contracts/` + `src/domains/{substrate, planner, printhead, stage, trigger, ballistics, leveling, metrology}`），单次全链路耦合求解与 `128 × 128` 谱构建耗时 **`<= 15 ms`**，`0–2000 ms` 流平时间轴交互拖动耗时 **`<= 4 ms`**，零后端服务器与外部 CDN 依赖。

面向喷墨自适应平坦化（IAP）、紫外纳米压印（UV-NIL）、OLED/量子点显示喷印与功能电子增材制造，`OpenJetTwin` 实时定量回答四大核心工程问题：

1. **热–声–弯月面耦合出墨机理**：分段驱动电压 $V$、主脉宽（$t_p$ vs $t_{\text{ac}}$）、主动弯月面尾制动、Young–Laplace 毛细门限（$P_{\text{men}}$ vs $\Delta P_{\text{cap}}$）与两遍迭代 Arrhenius 自热降黏（$\mu_{\text{eff}} = \mu_0 e^{-0.035\Delta T}$）如何共同决定 `1–6 dpd` 合滴体积、近阈值区体积抖动（`CV%`）、尾随卫星滴断裂与 Derby `(Re, We, Z)` 适印相图？
2. **`.bmp` 位图与多排打印方案编译**：当任意 `1 / 2 / 4 / 8 / 24 / 32-bit` `.bmp` 版图或标准 `JettingJob` 以双排/四排交错（`1×`）或单排共线（`rows×`）模式编译时，1:1 映射的喷孔占空比如何使 1D 泊松公共歧管压降槽产生真实非对称凹陷，并在 `Hybrid Edge-Lock` 下锁定特征边缘？
3. **运动台参考系气动着陆与薄膜毛细流平**：在“静止喷头 + 移动基底”参考系二维耦合 Schiller–Naumann 气阻与斜坡局域速度 $V_x(x)$ 下，着陆液滴如何经历撞击铺展（$\mathrm{We}_{\text{imp}}, \beta_{\max}, K_{\text{imp}}$）、并合门控判定（`isolated_pinned_caps` 孤立球冠保护 vs `partial_coalescence` / `continuous_film`）、`0–2000 ms` 反射 Neumann 二维谱 Orchard 毛细流平 $h(x,y,t)$ 及挥发收缩/质量守恒咖啡环演化（$h_{\text{dry}}$）？
4. **基于真实着陆点阵的非重言正交反演**：仅依据真实着陆点阵 `scale4.dots` 残差（或共聚焦实测输入），如何无串扰地反演机械旋转台调平角 $\Delta\theta_z$（`arcsec`）、光栅尺排间延时 $\Delta x_{\text{row}}$（`µm` / ticks）与后排电压修调 $\Delta V_{\text{row1}}$（`V`），并显式区分 `full_bidirectional`（双向全可辨识）与 `unidirectional_ambiguous`（单向混叠不可解耦）？

---

### 三支柱因果工作室与工程辅控抽屉

- **01 · 出墨工作室（[`Stage1Jetting.tsx`](src/components/stages/Stage1Jetting.tsx)）** — 左侧 **6 项核心控制**（驱动电压 $V$、主脉宽 $t_p$ + 一键锁定 $t_{\text{ac}}$、灰阶连打脉冲数 `1..6 dpd`、子脉冲间隔 $\Delta t_{\text{sub}}$、标称黏度 $\mu$ + `ΔT → μ_eff` 自热徽标、表面张力 $\gamma$）及流道/负压快捷跳转。右侧配备联动 `0–99 µs` 游标的 `V(t)/p(t)` 双轨示波器、求解器驱动的弯月面拉丝/夹断/合滴频闪仪（支持 `Play/Pause` 与 `0.3×/1.0×` 慢放）、Derby `(Re, We, Z)` 适印窗口与 `1..6 dpd` 体积速度阶梯。
- **02 · 逐趟打印方案工作室（[`Stage2Plan.tsx`](src/components/stages/Stage2Plan.tsx)）** — 左侧 **6 项核心控制**（内嵌图案来源选择器：合成深浅槽功能场、3 组内置标准 `.bmp` 模板、本地 `.BMP` 拖拽上传及反相/铺满vs`1:1`/90°转置；打印路径策略；`1/2/4 bpp` 位深；多排交错 vs `rows×` 单排共线编译；准周期去莫尔条纹；边缘保护带锁边）。主区提供交互式**逐趟打印路径动态回放器**（`全部趟次` / `P1..PN`、`逐趟扫掠`、底图/保护带/箭头图层开关）、原始灰度 vs 量化 `0..N dpd` 预览直方图及无偏三策略实时对比表。
- **03 · 落点·铺展·流平实验室（[`Stage3Leveling.tsx`](src/components/stages/Stage3Leveling.tsx)）** — 左侧 **6 项核心控制**（桥接滑台速度 $V_{\text{scan}}$、工作距 $H_0$、基底表面预设、平衡接触角 $\theta_c$、非挥发固含量 $\phi_{\text{solid}}$、`0–2000 ms` 流平演化时间轴 + `Play/Pause` + `固干` 切换 + `0.5 / 0.8 / 1.6 mm` 微距视野 + 可选`咖啡环边缘溶质富集`）。主视口支持**三大互补观察透镜**：
  1. **`2D 膜厚与流平剖面`（默认）**：色盲友好的 Teal–Amber–Ivory `128 × 128` 液膜厚度场 $h(x,y,t)$（带可拖拽 X/Y 剖线准星与实时探针），底部同步渲染 1D 截面轮廓 `h_0(x) / h(x,t) / h_dry(x)` 与撞击动力学徽标（`We_imp`, `β_max`, `K_imp`, `并合率 %`）。
  2. **`落点微距 6× Loupe`（[`Viewport3DotMatrix.tsx`](src/components/Viewport3DotMatrix.tsx)）**：亚微米级着陆点阵显微镜，支持 $V_x(x)$ 助跑速度条、`6×` 双排/三相微距卡尺（含干膜内环虚线与 `BMP底图` 叠加）、单滴悬停探针与莫尔密度热图。
  3. **`Web3D 连续液膜与喷印仿真`**：双尺度 Web3D 切换器——默认打开**`微观连续液膜 (0.50 / 0.80 / 1.60 mm)`**（[`web3dMicroFilmFactory.ts`](src/components/viewports/web3dMicroFilmFactory.ts)），实时变形渲染 `128 × 128` 光滑连续液面，支持 `等轴测 / 截面侧视 / 正交俯视` 与 PNG 导出；一键切换至**`整机晶圆台架 (10 mm)`**（[`Viewport2Web3D.tsx`](src/components/Viewport2Web3D.tsx)），呈现真实物理 `rows` 排距喷头滑台、助跑门控丝带、三维液滴雨、晶圆弓曲、ROI 微距框及按 $\theta_c$ 缩放的球冠落点。
- **全链路三支柱总览（[`PipelineOverview.tsx`](src/components/stages/PipelineOverview.tsx)）** — 一键切换的三列因果摘要卡片（`01 出墨` → `02 打印方案` → `03 落点·铺展·流平`），内置实时微型缩略画布与 `ROM_ANALYTICAL_SI` 耗时徽标，支持点击深入任一环节。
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

### 项目目录结构

```text
OpenJetTwin/
├── README.md                                 # 英文版主文档 (English Edition)
├── README.zh-CN.md                           # 简体中文完整文档 (Simplified Chinese Edition)
├── SECURITY_AND_COMPLIANCE.md                # Clean-Room 开源与零设备指纹合规声明
├── public/brand-mark.svg                     # 海岸山形–声波矢量标识
├── docs/
│   ├── ARCHITECTURE_AND_PHYSICS_SPEC.md      # 七域正交物理、二维弹道、点阵反演与谱 Orchard 流平规范
│   └── SCHEMA_AND_INTEGRATION_GUIDE.md       # JSON Schema 数据契约与四步闭环调机指南
├── schemas/
│   ├── printhead_preset.schema.json          # 厂商中立喷头、声学、流体与 TDM 契约 Schema
│   └── jetting_job.schema.json               # 机台与 [tick, nozzle, level] 多趟打印工单 Schema
├── presets/                                  # 3 组基于公开同行评审文献标定的标准喷头预设
├── examples/sample_hybrid_edge_lock_job.json # 分区锁边混合双趟与助跑参考工单
├── local_profiles/                           # Git 忽略的本地离线自定义 JSON 沙箱目录
├── src/
│   ├── App.tsx                               # 三支柱因果路由壳层 (#stage=jetting|plan|leveling|overview)
│   ├── contracts/                            # 正交 TypeScript 数据契约 (printhead, substrate, bmp, stage, trigger, leveling, metrology)
│   ├── domains/                              # 单向 DAG 物理求解域 (全耦合 <= 15 ms，流平拖动 <= 4 ms)
│   │   ├── substrate/                        # 独立基底润湿、亚度级超铺展、溶剂挥发与晶圆弓曲地形
│   │   ├── planner/                          # SwathPlanSpec 真源、.bmp 1:1 映射编译、rows>=1 共线与 JettingJob 回放
│   │   ├── printhead/                        # Scale 1 声腔/Derby 真源、Scale 2 流道/ΔT/串扰、Scale 3 待机挥发
│   │   ├── stage/                            # 梯形助跑包络 V_x(x) 与多排刚体偏航投影
│   │   ├── trigger/                          # 可配置 XDPI 光栅位置同步 PSO、TDM 上限与飞行前馈
│   │   ├── ballistics/                       # 移动基底参考系二维 Schiller-Naumann/库埃特弹道与斜坡速度耦合
│   │   ├── leveling/                         # 纯 TS 基-2 二维 DCT-II、Mundo/Pasandideh-Fard 撞击与 Orchard 流平求解器
│   │   └── metrology/                        # 非重言点阵残差统计反演 (可辨识度诊断) 与共聚焦逆向处方单
│   ├── components/
│   │   ├── HeaderBar.tsx                     # 顶栏因果阶段导航、预设选择器、工程抽屉入口、昼夜与中英切换
│   │   ├── stages/                           # Stage1Jetting, Stage2Plan, Stage3Leveling 与 PipelineOverview
│   │   ├── drawer/EngineeringDrawer.tsx      # 默认收起的五组折叠工程辅控与合规抽屉
│   │   ├── dock/SliderRow.tsx                # 通用 SI 参数滑块控件
│   │   ├── viewports/                        # 2D Canvas 渲染器 (示波器/扫掠/膜厚/6x卡尺) 与双尺度 Web3D 工厂
│   │   ├── Viewport2Web3D.tsx                # 整机晶圆台架 (10 mm) Three.js InstancedMesh 视窗
│   │   ├── Viewport3DotMatrix.tsx            # 落点微距 6x 卡尺、助跑速度条与莫尔密度视窗
│   │   └── ConfocalMetrologyModal.tsx        # 共聚焦显微镜实测三轴正交调机处方单弹窗
│   ├── presets/builtinPresets.ts             # 内置学术预设注册表与默认控制参数工厂
│   └── utils/                                # 纯 TS 1..32-bit .bmp 编解码、Clean-Room 防火墙与太阳昼夜/双语词典
├── tests/                                    # 串行执行确定性物理、谱流平、.bmp 仿真、UI 辅助与防火墙测试
└── scripts/                                  # 零明文哈希合规审计器、元数据同步与静态发布脚本
```

---

### 本地快速启动与自动化校验

运行环境要求 `Node.js >= 20`（推荐 `Node.js 22 LTS` 及以上版本以支持原生 `--experimental-strip-types` 测试执行）：

```bash
# 1. 安装精简零 Babel 依赖
npm install

# 2. 执行 TypeScript 类型检查、串行全量物理/流平/UI 单元测试、生产打包与合规复检
npx tsc -b
npm test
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
  version      = {0.3.0},
  year         = {2026},
  publisher    = {GitHub},
  url          = {https://github.com/ClimbHillTmr/OpenJetTwin}
}
```

---

<div align="center">
  <sub><b>保持好奇，尊重证据。</b> · Stay curious. Follow the evidence.</sub>
</div>
