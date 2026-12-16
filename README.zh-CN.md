<div align="center">

# <img src="public/brand-mark.svg" width="30" alt=""> OpenJetTwin

**多喷嘴压电喷墨 · 独立基底成膜 · 直线电机机台七域正交物理数字孪生**

*一维声腔共振 · 多脉冲 (`dpd`) 合滴 · 多喷嘴歧管泊松水力 · 独立基底超铺展干膜 · `.bmp` 位图物理模拟 · 三维气隙弹道*

**[English (README.md)](README.md)** · **简体中文**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Physics: 4-Scale Coupled ODE](https://img.shields.io/badge/Physics-4--Scale%20Coupled%20SI-emerald.svg)](docs/ARCHITECTURE_AND_PHYSICS_SPEC.md)
[![Live Workbench](https://img.shields.io/badge/Live_Workbench-Web3D%2060%20FPS-205b6d?style=flat-square)](https://climbhilltmr.github.io/OpenJetTwin/)

**[打开在线 60 FPS Web3D 工作台 ↗](https://climbhilltmr.github.io/OpenJetTwin/)** · **[七域物理与架构规范](docs/ARCHITECTURE_AND_PHYSICS_SPEC.md)** · **[Clean-Room 合规边界](SECURITY_AND_COMPLIANCE.md)** · **[姊妹工具：InkWave 单通道波形台 ↗](https://climbhilltmr.github.io/inkwave/)**

</div>

---

### 项目定位与核心工程问题

**`OpenJetTwin`** (`v0.2.0`) 是一套 `100%` 厂商中立、零商业保密（Zero-NDA）载荷、纯浏览器原生运行（`60 FPS` WebGL / `THREE.InstancedMesh`）的多喷嘴压电喷墨与运动机台实时正向物理暨逆向计量数字孪生平台。系统采用**七域正交解耦架构**（`src/contracts/` + `src/domains/{substrate, planner, stage, trigger, printhead, ballistics, metrology}`），在前端本地内存中以 **`< 1.5 ms / 步`** 实时耦合求解**四尺度显式国际单位制（SI）降阶物理模型（ROM）**，无任何后端服务器依赖或外部 CDN 外链。

在精密材料沉积（喷墨自适应平坦化 IAP、紫外纳米压印 UV-NIL、OLED/量子点显示喷印与功能电子增材制造）中，喷头声腔流道物理、独立基底润湿成膜与直线电机滑台运动控制高度耦合，但各自对应严格正交的硬件执行自由度。`OpenJetTwin` 直观回答四大核心工程问题：

1. **喷射相图与灰阶合滴机理**：驱动电压、主脉宽（$t_p$ vs $t_{\text{ac}}$）、主动弯月面尾制动与流体流变参数（$\mu, \gamma, P_{\text{men}}$）如何共同决定 `1–6 dpd` 多脉冲追尾合滴、近阈值区体积抖动（`CV%`）及尾随卫星滴断裂边界？
2. **`.bmp` 位图到纳米干膜的全物理映射**：导入一张真实的 `1 / 2 / 4 / 8 / 24 / 32-bit` `.bmp` 喷印版图后，空间非对称开孔并发度、公共歧管一维泊松压降、压电阵列密集自发热、翘曲晶圆气动风偏、前驱膜亚度级超铺展以及溶剂挥发接触线钉扎，如何共同塑造最终着陆的湿斑与固化干膜？
3. **滑台助跑窗与双排安装姿态耦合**：直线电机梯形加减速助跑距离 $L_{\text{acc}} = V_{\text{scan}}^2 / (2 a_{\text{stage}})$ 能否在进入有源打印区前完全进入恒速窗？喷头静态安装偏航角（$\theta_{\text{yaw}}$）如何将前后排距投影为横轴奇偶行距劈裂？
4. **三轴正交逆向闭环调机**：给定共聚焦或光学显微镜实测奇偶行距对与往返梳差，如何无串扰地正交反演回机械旋转台调平角（$\Delta\theta_z$，`arcsec`）、光栅尺位置同步排间延时（$\Delta x_{\text{row}}$，`µm` / 脉冲数）以及后排驱动电压修调量（$\Delta V_{\text{row1}}$，`V`）？

---

### 七域正交喷墨–基底–机台物理架构

| 物理功能域与契约 | 核心控制方程、物理耦合机制与对应硬件执行器 |
| :--- | :--- |
| **01 · 独立基底与成膜域**<br>[`substrate.contract.ts`](src/contracts/substrate.contract.ts) · [`domains/substrate`](src/domains/substrate/) | **表面润湿、前驱膜超铺展、溶剂挥发收缩与晶圆地形**：与运动台完全解耦；建模亚度级前驱膜接触角弛豫（$0.2^\circ\text{–}75^\circ$）、非挥发固含量收缩（$\phi_{\text{solid}}$）、密阵蒸汽屏蔽抑挥发、二维抛物线晶圆弓曲气隙场 $H(x,y) = H_0 + \Delta H_{\text{bow}}(x,y)$ 以及带四角 `+` 对位标的外围边缘保护带（Edge Guard Band）。 |
| **02 · 栅格排程与 `.bmp` 编译域**<br>[`bmp.contract.ts`](src/contracts/bmp.contract.ts) · [`domains/planner`](src/domains/planner/) | **`.bmp` 位图解析与多趟排程编译器**：纯 TypeScript 二进制 `1/2/4/8/24/32-bit` `.bmp` 解码器（[`bmpCodec.ts`](src/utils/bmpCodec.ts)）、`精细多趟 / 高速单趟 / 分区锁边混合` 图形形态学边缘锁边编译器（[`bmpSwathCompiler.ts`](src/domains/planner/bmpSwathCompiler.ts)）、黄金比例准周期亚像素去莫尔步进，以及双排交错（`1×` 趟）与单排共线（`2×` 趟）编译切换。 |
| **03 · 运动台运动学与姿态域**<br>[`stage.contract.ts`](src/contracts/stage.contract.ts) · [`domains/stage`](src/domains/stage/) | **梯形加减速包络与二维刚体偏航投影（`θ_yaw`）**：计算滑台助跑距离 $L_{\text{acc}} = V_{\text{scan}}^2 / (2 a_{\text{stage}})$ 与外围禁喷裕度的恒速达标判据、空间瞬时速度包络 $V_x(x)$，以及双排静态偏航横轴奇偶裂距 $\Delta y_{\text{yaw}} = L_{\text{row}}\sin\theta_{\text{yaw}}$（与扫描向 X 延时严格正交）。 |
| **04 · 光栅位置同步触发域**<br>[`trigger.contract.ts`](src/contracts/trigger.contract.ts) · [`domains/trigger`](src/domains/trigger/) | **可配置 `XDPI` 光栅 PSO 与多段 TDM 行频门禁**：解算光栅分度步长、多段时分复用（TDM）波形周期上限与 `1/2/4 bpp` 硬件行频天花板 $f_{\max}$、双排基准延迟 $L_{\text{row}}/V_{\text{scan}} + \Delta x_{\text{row}}/V_{\text{scan}}$、排内 `A → B → C` 循环相位时隙及双向飞行时间前馈。 |
| **05 · 喷头多尺度声流热域**<br>[`printhead.contract.ts`](src/contracts/printhead.contract.ts) · [`domains/printhead`](src/domains/printhead/) | **Scale 1–3 压电声腔、多喷嘴流道与开孔挥发耦合 ROM**：喷孔直径基准（$D=2R$）无量纲数、1D Bogy–Talke 残余声波叠加、DAC 量化与主动尾制动（[`cavityAcoustics.ts`](src/domains/printhead/cavityAcoustics.ts)），多喷嘴 Thomas 三对角泊松压降 + 压电密集自发热 + 同排 $\Delta k = \pm N_{\text{rows}}$ 去偏置共壁串扰（[`manifoldHydraulics.ts`](src/domains/printhead/manifoldHydraulics.ts)），以及跨干区待机弯月面增黏弛豫（[`orificeLatency.ts`](src/domains/printhead/orificeLatency.ts)）。 |
| **06 · 三维气隙弹道域**<br>[`domains/ballistics`](src/domains/ballistics/) | **Scale 4 非线性气阻、库埃特风偏与点阵合成**：积分 Schiller–Naumann 球形空气阻力 $C_D(\mathrm{Re}_d)$ 与滑台间隙线性剪切流漂移（[`dropletFlightPhysics.ts`](src/domains/ballistics/dropletFlightPhysics.ts)），耦合独立基底润湿求取湿斑/干膜足迹（[`aeroSpreadSolver.ts`](src/domains/ballistics/aeroSpreadSolver.ts)）与过驱动飞溅聚并团簇（[`splashClusterMerger.ts`](src/domains/ballistics/splashClusterMerger.ts)）。 |
| **07 · 计量逆向解耦闭环域**<br>[`metrology.contract.ts`](src/contracts/metrology.contract.ts) · [`domains/metrology`](src/domains/metrology/) | **Derby 性能上限包络与共聚焦三轴正交反演器**：双对数 `(Re, We, Z)` 可喷射稳态窗（[`inverseCalibrator.ts`](src/domains/metrology/inverseCalibrator.ts)）与显微镜实测输入反演器（[`confocalInversion.ts`](src/domains/metrology/confocalInversion.ts)），将 Y 向奇偶劈裂路由至旋转台 $\Delta\theta_z$（`arcsec`）、同向排间差路由至编码器延时 $\Delta x_{\text{row}}$（`µm` & ticks）、正反扫反相梳差路由至后排电压修调 $\Delta V_{\text{row1}}$（`V`）。 |

```mermaid
flowchart LR
    SUB["01 · 独立基底域\nsrc/domains/substrate"] --> PLN["02 · 排程与 .BMP 编译域\nsrc/domains/planner"]
    PLN & SUB --> STG["03 · 运动台运动学域\nL_acc = V^2/(2a), θ_yaw"]
    STG --> TRG["04 · 光栅位置同步 PSO\nf_max, Δx_row, ABC τ_φ"]
    PLN & TRG --> PHD["05 · 喷头声流热 Scale 1–3\n声腔 · 泊松流道 · 待机挥发"]
    SUB & STG & TRG & PHD --> BAL["06 · 三维气隙弹道域\n气阻 · 库埃特风偏 · 干湿斑"]
    BAL --> MET["07 · 计量逆向解耦闭环\nΔθ_z · Δx_row · ΔV_row1"]
```

---

### `.bmp` 位图输入与七域全耦合仿真工作流

直接在 **② 打印方案工作室**（[`Stage2Plan.tsx`](src/components/stages/Stage2Plan.tsx)）内选择内置测试图样或拖拽上传任意 `.bmp` 文件，即可将位图版图直接注入七域物理引擎：

- **`1–32 bit` 原生二进制 DIB 内存解析**：[`bmpCodec.ts`](src/utils/bmpCodec.ts) 在浏览器本地内存中直接解析 `1 / 2 / 4 / 8-bit`（调色板索引或灰度）及 `24 / 32-bit` 无压缩 `.bmp` 文件，完整支持 4 字节行对齐、倒序/正序行扫描、四种极性映射（`自动识别 / 深色为墨 / 浅色为墨 / 调色板索引直通`）、`90°` 行列转置，并内置 **3 组可一键载入亦可下载至本地编辑再回传的标准科研测试 `.bmp` 图样**。
- **真实空间负载与形态学锁边耦合**：位图每一行的实际开孔占空比直接投影至物理喷嘴阵列，驱动一维泊松公共歧管压降槽产生真实非对称凹陷；在`分区锁边混合`（`hybrid_edge_lock`）策略下自动对 `.bmp` 图形边缘执行形态学轮廓识别（边缘像素锁定 `1 dpd` 防外溢，内部高灰阶快填）；加载百万像素级大图时自动启用峰值保持降采样，保障 Web3D 稳定 `60 FPS`。
- **双空间尺度与视窗 03 原图叠底比对**：支持 **`铺满有源打印区`** 与 **`1:1 物理节距（光栅步长 × 喷孔距）`** 两种物理尺寸映射（越出有源区边界的墨滴自动触发边缘保护带 DRC 告警），并可在视窗 03 一键开启 **「BMP底图」**，在 `1×` 全场或 `6×` 微距卡尺下将理想输入像素栅格与真实飞行/偏航/挥发钉扎后的着陆液滴逐点叠合对账。

---

### 四视窗科学可视化与六面板 SI 控制舱

[`src/components/`](src/components/) 下的每个视口容器均严格控制在 `<= 270 LOC`，底层由 [`src/components/viewports/`](src/components/viewports/) 中的独立 2D Canvas / 3D WebGL 渲染引擎驱动，配合左侧 [`src/components/dock/`](src/components/dock/) 六个按物理域着色的 SI 参数控制面板实时联动：

- **01 · 单孔声腔双轨示波器、微距频闪与 Derby 相图（[`Stage1Jetting.tsx`](src/components/stages/Stage1Jetting.tsx)）** — 左侧绘制分段线性驱动波形 $V(t)$ 与 1D Bogy–Talke 腔压振荡曲线 $p(t)$（含主动尾制动徽标与同步游标）；右侧提供可逐微秒拖动的 `0–99 µs` 弯月面回缩、液丝夹断、空中追尾合滴与尾随卫星滴微距频闪仪，并同屏联动 Derby `(Re, We, Z)` 适印相图。
- **02 · 三维滑台助跑包络、双排流道水力与液滴雨 Web3D（[`Viewport2Web3D.tsx`](src/components/Viewport2Web3D.tsx)）** — 基于原生 `THREE.InstancedMesh` 与半球柔和补光，实时渲染双排（`R0/R1`）/ `ABC` 三相 / 流道掉量热力喷嘴阵列、前轨三维梯形加减速恒速门丝带、公共歧管压降曲线、按 `.bmp` 像素空间门控喷射的三维液滴雨，并支持导出无水印科研快照 PNG。
- **03 · 滑台助跑轨迹、双排偏航劈裂与 `6×` 微距卡尺（[`Viewport3DotMatrix.tsx`](src/components/Viewport3DotMatrix.tsx)）** — 顶部 `1:1` 同步显示滑台速度包络 $V_x(x)$，场内绘制蛇形换向轨迹、`.bmp` 半透明参考底图、`6×` 双排/三相微距行距卡尺（含**溶剂挥发钉扎干膜内环虚线**）、毛玻璃单滴悬停探针卡及黄金比例准周期去莫尔剂量密度热力图。
- **04 · 薄膜流平实验室、全链路总览与工程辅控抽屉（[`Stage3Leveling.tsx`](src/components/stages/Stage3Leveling.tsx)、[`PipelineOverview.tsx`](src/components/stages/PipelineOverview.tsx)、[`EngineeringDrawer.tsx`](src/components/drawer/EngineeringDrawer.tsx)、[`ConfocalMetrologyModal.tsx`](src/components/ConfocalMetrologyModal.tsx)）** — 2D/1D/Web3D 双尺度连续液膜流平工作室、三支柱总览卡片、五组折叠工程辅控抽屉（助跑斜坡、泊松压降、偏航对齐、点阵可辨识度标定、Clean-Room JSON 导入导出）与共聚焦显微镜实测行距调机处方单生成器。

---

### 内置公开同行评审学术预设

[`presets/`](presets/) 目录下的所有内置预设均严格遵循 [`schemas/printhead_preset.schema.json`](schemas/printhead_preset.schema.json) 数据契约，参数完全提炼自公开同行评审学术文献：

| 预设 ID | 喷孔阵列与原生节距 | 供墨循环拓扑 | 流体物性 $(\mu,\ \gamma,\ P_{\text{men}})$ | 基准单滴 $(V_1,\ v_0)$ | 公开学术文献来源 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| [`generic_400npi_sharedwall_2pl`](presets/generic_400npi_sharedwall_2pl.json) | `512` 孔（`2` 排交错）<br>`400 NPI` · 三相共享侧壁 | `through_flow`（贯流循环） | `4.5 mPa·s` · `31 mN/m`<br>`-4.5 mbar` · $\theta_c=14^\circ$ | `2.50 pL` · `5.8 m/s`<br>($t_{\text{ac}} = 250\ \text{ns}$) | Wijshoff (2010); Voit et al. (2011); Derby (2010) |
| [`generic_600npi_mems_3pl`](presets/generic_600npi_mems_3pl.json) | `1200` 孔（`4` 排阵列）<br>`600 NPI` · 独立腔体 MEMS | `recirculating_mems`（喷嘴微循环） | `7.0 mPa·s` · `30 mN/m`<br>`-4.5 mbar` · $\theta_c=18^\circ$ | `3.20 pL` · `6.5 m/s`<br>($t_{\text{ac}}\approx 292\ \text{ns}$) | Lohse (2022); Derby (2010) |
| [`generic_300npi_functional_8pl`](presets/generic_300npi_functional_8pl.json) | `512` 孔（`2` 排交错）<br>`300 NPI` · 两相共享侧壁 | `end_fed_manifold`（单端供墨歧管） | `9.5 mPa·s` · `34 mN/m`<br>`-6.0 mbar` · $\theta_c=24^\circ$ | `8.50 pL` · `6.0 m/s`<br>($t_{\text{ac}}\approx 356\ \text{ns}$) | Bogy & Talke (1984); Derby (2010) |

---

### Clean-Room 开源边界与零设备指纹防火墙

详见 [`SECURITY_AND_COMPLIANCE.md`](SECURITY_AND_COMPLIANCE.md) 与 [`docs/SCHEMA_AND_INTEGRATION_GUIDE.md`](docs/SCHEMA_AND_INTEGRATION_GUIDE.md)：

- **100% 厂商中立与零实验室设备指纹**：采用 MIT 开源许可，仅实现公开教科书与学术期刊中的通用物理方程。严禁入库任何商业厂商私有寄存器位流、加密二进制波形文件或特定实验室机台标定指纹——每次构建与 CI（含构建后 `dist/` 静态产物复检）均通过纯哈希零明文审计器 [`scripts/audit_compliance.mjs`](scripts/audit_compliance.mjs) 执行全扩展名指纹阻断与严格 JSON Schema 校验（离线自定义 JSON 说明见 [`local_profiles/`](local_profiles/README.md)，`100%` 仅在浏览器内存中解析）。
- **正向多喷嘴物理边界与工具链协同**：`OpenJetTwin` 严格聚焦于**多喷嘴正向物理响应、`.bmp` 栅格编译与三维点阵成膜仿真**（消费开放的 [`jetting_job.schema.json`](schemas/jetting_job.schema.json) 排程契约，例如 [`examples/sample_hybrid_edge_lock_job.json`](examples/sample_hybrid_edge_lock_job.json)）。如需单通道波形编辑、DRC 硬件门禁校验、示波器 CSV 拟合或矢量 SVG/PDF/SPICE 导出，可与姊妹工作台 **[InkWave](https://github.com/ClimbHillTmr/inkwave)** （[在线演示](https://climbhilltmr.github.io/inkwave/)）协同使用。

---

### 项目目录结构

```text
OpenJetTwin/
├── README.md                                 # 英文版主文档 (English Edition)
├── README.zh-CN.md                           # 简体中文完整文档 (Simplified Chinese Edition)
├── public/brand-mark.svg                     # 海岸山形–声波极简矢量标识
├── docs/
│   ├── ARCHITECTURE_AND_PHYSICS_SPEC.md      # 七域正交物理架构、四尺度 SI 降阶模型与逆向计量规范
│   └── SCHEMA_AND_INTEGRATION_GUIDE.md       # JSON Schema 数据契约与四步滑台闭环调机指南
├── schemas/                                  # 厂商中立喷头预设与机台/多趟打印任务 JSON Schema
├── presets/                                  # 3 组基于公开同行评审文献标定的标准喷头与流体预设
├── examples/sample_hybrid_edge_lock_job.json # 分区锁边混合双趟打印与梯形加减速参考任务配置
├── local_profiles/                           # Git 忽略的本地离线自定义 JSON 沙箱目录
├── src/
│   ├── contracts/                            # 正交 TypeScript 数据契约 (printhead, substrate, bmp, stage, trigger, metrology)
│   ├── domains/                              # 七大单向有向无环图 (DAG) 物理与运动学功能域 (< 1.5 ms/步)
│   │   ├── substrate/                        # 独立基底润湿、亚度级超铺展、溶剂挥发钉扎与晶圆弓曲地形
│   │   ├── planner/                          # .bmp 位图排程编译器、精细/高速/锁边混合形态学锁边与黄金比例准周期去莫尔步进
│   │   ├── stage/                            # 梯形加减速助跑包络 L_acc 与二维刚体偏航姿态投影
│   │   ├── trigger/                          # 可配置 XDPI 光栅位置同步 PSO、TDM 行频门禁、排间延时与同排相位隔离时隙
│   │   ├── printhead/                        # Scale 1 声腔共振、Scale 2 Δk=±rows 泊松流道+压电温升、Scale 3 开孔挥发
│   │   ├── ballistics/                       # Scale 4 三维非线性气阻/库埃特风偏积分、干湿足迹与飞溅聚并
│   │   └── metrology/                        # Derby 无量纲性能包络、三策略等胶量评分矩阵与共聚焦三轴正交反演器
│   ├── components/                           # 模块化视口容器 (<= 270 LOC) 与共聚焦调机 / .bmp 位图模态窗
│   │   ├── dock/                             # 6 个按物理域着色的 SI 参数控制面板
│   │   └── viewports/                        # 独立 2D Canvas 与 Three.js Web3D 科学渲染引擎
│   ├── presets/                              # 内置公开学术预设注册表与默认控制参数工厂
│   └── utils/                                # 纯 TS 1..32-bit .bmp 编解码器、Clean-Room 防火墙与昼夜主题/双语词典
├── tests/                                    # 七域物理确定性单测、.bmp 全链路仿真、共聚焦反演与防火墙回归测试
└── scripts/                                  # 零 NDA 与零设备指纹合规审计器、元数据同步与静态发布脚本
```

---

### 本地快速启动与自动化校验

运行环境要求 `Node.js >= 20`（推荐使用 `Node.js 22 LTS` 以启用原生 `--experimental-strip-types` TypeScript 测试执行）：

```bash
# 1. 安装精简零 Babel 依赖
npm install

# 2. 执行阻断式 Clean-Room 零设备指纹审计 + 七域物理与 .bmp 仿真全量单元测试
npm run audit:compliance && npm test

# 3. 启动本地 Vite 热更新工作台，或构建零外部 CDN 依赖的静态生产包
npm run dev
npm run build
```

---

### 参考文献与学术引用

1. Bogy D B, Talke F E. *IBM Journal of Research and Development*, 1984, 28(3): 314–321.
2. Eggers J. *Reviews of Modern Physics*, 1997, 69(3): 865–929.
3. Derby B. *Annual Review of Materials Research*, 2010, 40: 395–414.
4. Wijshoff H. *Physics Reports*, 2010, 491(4–5): 77–177.
5. Voit W, et al. *Macromolecular Materials and Engineering*, 2011, 296(3–4): 215–227.
6. Singhal S, Meissl M J, Bonnecaze R T, Sreenivasan S V. *Physics of Fluids*, 2013, 25(9): 092002.
7. Lohse D. *Annual Review of Fluid Mechanics*, 2022, 54: 349–382.

```bibtex
@software{openjettwin2026,
  author       = {{OpenJetTwin Contributors}},
  title        = {{OpenJetTwin: Clean-Room Multi-Scale Web3D Digital Twin for Industrial Piezoelectric Inkjet Printheads}},
  version      = {0.2.0},
  year         = {2026},
  publisher    = {GitHub},
  url          = {https://github.com/ClimbHillTmr/OpenJetTwin}
}
```

---

<div align="center">
  <sub><b>保持好奇，尊重证据。</b> · Stay curious. Follow the evidence.</sub>
</div>
