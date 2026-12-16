# OpenJetTwin 七域正交架构、独立基底成膜、双排运动学与四尺度物理规范

> **定位**：本文件为 `OpenJetTwin` 的唯一数学物理与软件架构真源（Single Source of Truth）。所有方程均采用显式国际单位制（SI 及微流体工程导出单位：`µs`、`ns`、`µm`、`mm`、`deg`、`arcsec`、`pL`、`m/s`、`mbar`、`mPa·s`、`mN/m`），保证在纯浏览器内存单次全耦合求解耗时 **`< 1.5 ms`**（支撑 `60 FPS` Web3D 渲染与多趟点阵仿真）。

---

## 1. 七域正交工程架构（Printhead × Independent Substrate × Motion-Stage Decomposition）

真实工业喷墨微纳制造设备中，压电喷头控制器与直线电机运动滑台通过**光栅尺位置同步脉冲（Position-Synchronized Optical Encoder, PSO）**实现时间握手，通过**三维动态气隙场 $H(x,y,t)$** 与**独立基底表面润湿成膜过程**实现空间与材料耦合。`OpenJetTwin` 按严格有向无环图（DAG）拆分为五大契约包（`src/contracts/*.contract.ts`）与七个正交功能域（`src/domains/*`）：

```mermaid
flowchart LR
    SUB["01 · Independent Substrate\nsrc/domains/substrate/"] --> PLAN["02 · Swath Planner\nsrc/domains/planner/"]
    HEAD["03 · Printhead (Scale 1–3)\nsrc/domains/printhead/"] --> PLAN
    SUB & PLAN --> STAGE["04 · Motion Stage\nsrc/domains/stage/"]
    HEAD & STAGE --> TRIG["05 · Optical Encoder PSO\nsrc/domains/trigger/"]
    SUB & PLAN & HEAD & STAGE & TRIG --> BALL["06 · 3D Ballistics (Scale 4)\nsrc/domains/ballistics/"]
    STAGE & TRIG & BALL --> MET["07 · Inverse Metrology\nsrc/domains/metrology/"]
```

1. **`domains/substrate`（独立基底与润湿成膜域）**：与运动台完全解耦，封装基底表面材料预设（如 `low_angle_coated_glass`、`plasma_primed_wafer` 等）、亚度级前驱膜超铺展弛豫（$0.2^\circ\text{–}75^\circ$）、非挥发固含量溶剂挥发收缩、密阵蒸汽屏蔽、单一中央有源打印区（`center_die`）、外围四边边缘保护带（Edge Guard Band）、四角 `+` 对位基准标与二维抛物线晶圆弓曲气隙场 $H(x,y) = H_0 + \Delta H(x,y)$。
2. **`domains/printhead`（喷头声腔、多喷嘴流道与开孔挥发域）**：封装基于喷孔直径 $D = 2R$ 的无量纲数、单孔声腔主动弯月面尾制动与多脉冲合滴（Scale 1，采用标准物理工作区间 `[vMin, vMax]` 电压钳位）、公共歧管 1D 泊松压降 + 去偏置同排共壁串扰 + 密集压电自发热（Scale 2）以及跨干区待机弯月面挥发掉速（Scale 3）。
3. **`domains/planner`（多趟栅格与单双排编译域）**：解耦**双排交错模式（`dual_row`，1× 基准趟数）**与**单排共线模式（`single_row_collinear`，仅启用前排偶孔 Row 0 + 台面 Y 向半节距穿插 × 2× 趟数）**、黄金比例准周期亚像素去莫尔步进（Quasi-Periodic Golden-Ratio Anti-Moiré）以及 `fine_multipass`（精细多趟）/ `fast_singlepass`（高速单趟）/ `hybrid_edge_lock`（分区锁边混合）灰阶分区。
4. **`domains/stage`（纯机台运动学与刚体偏航姿态域）**：仅依赖几何目标边界，计算滑台梯形加减速助跑轨迹 $V_x(x)$、恒速打印窗裕度校核，以及喷头静态安装偏航角 $\theta_{\text{yaw}}$ 的二维刚体旋转投影。
5. **`domains/trigger`（光栅编码器 PSO 与时序同步域）**：执行可配置编码器 `XDPI` 栅格分度、多段 TDM 波形周期（`tdm_segments` × `tdm_slot_cycles`）与 `1/2/4 bpp` 行频天花板门禁、同排相位隔离（`phase_isolated_firing`，`ABC` 时隙分时锁相）、双排基准延迟 $L_{\text{row}}$ + 触发微调 $\Delta x_{\text{row}}$ 以及双向飞行弹道前馈 $\Delta X_{\text{ff}}$。
6. **`domains/ballistics`（三维气隙弹道与点阵合成域）**：积分 Schiller–Naumann 非线性空气阻力与滑台库埃特剪切气流漂移，耦合独立基底润湿求取湿斑/干膜半径及过驱动飞溅聚并团簇。
7. **`domains/metrology`（计量逆向解耦闭环标定域）**：从着陆点阵或共聚焦显微镜实测输入提取奇偶行距差与正反扫梳差，逆向解算机台 $\theta_z$ 旋转调平角秒、编码器排间触发延时 $\Delta x_{\text{row}}$ 与后排驱动电压配平量 $\Delta V_{\text{row1}}$。

---

## 2. 双排交错喷口（Dual-Row Staggered Banks）五重核心物理机制

工业双排交错压电喷头（例如总孔数 $N = 512$，行数 $\text{rows} = 2$，合并原生分辨率 `400 NPI` 即 $p_{400} = 63.50\ \mu\text{m}$）由前排偶孔（`Row 0`）与后排奇孔（`Row 1`）两列物理分离的 `256` 孔压电通道列（单排 `200 NPI` 即 $p_{\text{row}} = 127.00\ \mu\text{m}$，扫描向排间距 $L_{\text{row}}$ 典型值 `2.50 mm`）组成：

1. **排内共壁拓扑（$\Delta k = \pm 2$）与单相双排非均匀成对格栅**：
   合并编号相邻的 $k$（Row 0）与 $k+1$（Row 1）相距 $L_{\text{row}}$，**不共享压电侧壁**。物理共享压电侧壁与近邻串扰严格限定在同一排内部的相邻通道之间：
   $$\text{row}(k) = k \bmod 2, \qquad m = \lfloor k / 2 \rfloor, \qquad \Phi(k) = m \bmod 3, \qquad k_{\text{shared-wall}} = k \pm 2$$
   若在双排全开下仅激活单一相位（如 $\Phi = \text{A}$），跨排激活孔呈现 **`63.50 µm` 紧邻对 + `317.50 µm` 宽空档**的非均匀分布；唯有切至单排共线单相模式，才具有均匀的 $381.00\ \mu\text{m}$ 等距格栅。
2. **安装偏航角 $\theta_{\text{yaw}}$ 诱导的横轴 $Y$ 奇偶行距劈裂**：
   静态偏航旋转将扫描轴排距 $L_{\text{row}}$ 投影至横移轴 $Y$：
   $$\Delta y_{\text{yaw}} = L_{\text{row}} \sin\theta_{\text{yaw}}, \qquad p_{\text{narrow}} = p_{\text{nom}}\cos\theta_{\text{yaw}} - L_{\text{row}}\sin\theta_{\text{yaw}}, \qquad p_{\text{wide}} = p_{\text{nom}}\cos\theta_{\text{yaw}} + L_{\text{row}}\sin\theta_{\text{yaw}}$$
   当铺展直径 $2 R_{\text{foot}} > p_{\text{narrow}}$ 时，奇偶双线提前发生毛细并滴。**正交自由度铁律**：编码器沿扫描向延时微调 $\Delta x_{\text{row}}$ 仅沿扫描轴 $X$ 平移落点，对 $\Delta y_{\text{yaw}}$ 的修正量恒为零。
3. **排间孔速差 $\Delta v_{\text{row}}$ 诱导的双向反相扫描梳差**：
   前后排独立驱动组若存在初速差 $\Delta v_{\text{row}}$，跨越工作距 $H_z$ 的飞行时间差会在 `+X / -X` 往返扫描中产生符号反转的奇偶梳差 $\Delta x_{\Delta v} = \pm V_{\text{scan}}\,\Delta t_{\text{flight}}(H_z)$，随气隙增大线性放大。
4. **前后排到达时滞 $\Delta t_{\text{row}} = L_{\text{row}} / V_{\text{scan}}$**：
   后排液滴滞后前排抵达同一列 $X$，对快挥发溶剂体系构成前后排接触线钉扎非对称边界。
5. **双排交错（`1×` 趟高吞吐）与单排共线（`2×` 趟零劈裂 + `-50%` 歧管压降）切换**：
   `single_row_collinear` 停用 `Row 1`，通过台面二次穿插步进 $+p_{\text{nom}}$ 用同一排喷孔填满目标栅格，从几何根源上令 $\Delta y_{\text{yaw}} \equiv 0$、排间梳差 $\equiv 0$ 且并发流道掉量减半，代价为单场趟数翻倍。

---

## 3. 机台梯形加减速助跑窗（Stage Trapezoidal Ramp Trajectory）

设滑台目标巡航速度为 $V_{\text{scan}}$、直线加速度为 $a_{\text{stage}}$（`stage_accel_mm_s2`），从静止加速至恒速所需助跑距离为：

$$L_{\text{acc}} = \frac{V_{\text{scan}}^2}{2 a_{\text{stage}}}$$

设中央有源打印区半宽为 $X_{\text{die}}$、外围边缘保护带（Edge Guard Band）暨助跑边距为 $L_{\text{margin}}$（`dry_zone_span_mm`），则滑台换向端点为 $\pm X_{\text{turn}} = \pm(X_{\text{die}} + L_{\text{margin}})$，恒速窗口边界为 $\pm X_{\text{cv}} = \pm\max(0, X_{\text{turn}} - L_{\text{acc}})$，空间瞬时速度包络为：

$$V_x(x) = \min\!\Bigl(V_{\text{scan}},\ \sqrt{2 a_{\text{stage}}\max(0, X_{\text{turn}} - |x|)}\Bigr)$$

当 $L_{\text{acc}} > L_{\text{margin}}$ 时，非恒速助跑段侵入有源打印区（侵入深度 $\Delta X_{\text{intrude}} = L_{\text{acc}} - L_{\text{margin}} > 0$），视窗 02（3D 助跑速度丝带）与视窗 03（顶部 1:1 速度曲线条 + 晶圆蛇形换向轨迹）同步触发红色恒速违规告警。

---

## 4. 四尺度物理核心方程与逆向计量解耦公式

1. **Scale 1（直径基准无量纲数、1D 压电声腔与 `dpd` 多脉冲合滴）**：
   $$\mathrm{Oh} = \frac{\mu}{\sqrt{\rho\gamma D_{\text{noz}}}}, \qquad Z = \frac{1}{\mathrm{Oh}}, \qquad t_{\text{ac}} = \frac{L_{\text{cav}}}{c_{\text{eff}}}, \qquad V_{\text{ideal}}(m) = V_1 \sum_{j=1}^{m}\Bigl[1 + \beta_{\text{res}}\gamma_{\text{res}}^{j-1}\cos\bigl((j-1)\phi_{\text{sub}}\bigr)\Bigr]$$
   液丝等效长径比 $\Lambda_{\text{lig}}(m) > \Lambda_{\text{crit}}(\mathrm{Oh}, \eta_{\text{brake}})$ 或 $\mathrm{We}_0 > \mathrm{We}_{\text{Derby}}(Z)$ 时触发慢速尾随卫星滴断裂（$v_{\text{sat}} = 0.55\,v_0$）。
2. **Scale 2（多喷嘴公共歧管 1D 泊松压降、去偏置共壁串扰与密集自发热）**：
   $$-\frac{1}{r_{\text{hyd}}}\frac{d^2(\Delta P_m)}{dy^2} = q(y), \qquad \eta_{\text{wall}}(k) = 1 - 0.18\,\chi_{\text{wall}}\max\bigl(0,\,n_{\text{same-slot}}(k) - n_{\text{ref}}\bigr)$$
3. **Scale 3（跨干区开孔挥发与首滴掉速/漏喷）**：
   有效静置时长 $\tau_{\text{eff}} = \tau_{\text{idle}} + L_{\text{margin}}/V_{\text{scan}}$ 超过 $\tau_{\text{safe}}$ 时首滴初速指数衰减，超过 $\tau_{\text{misfire}}$ 时触发首滴漏喷。
4. **Scale 4（三维气阻 + 库埃特风偏 + 球冠超铺展与溶剂干膜收缩）**：
   Schiller–Naumann 阻力系数 $C_D = \frac{24}{\mathrm{Re}_d}(1 + 0.15\,\mathrm{Re}_d^{0.687})$ 与间隙线性剪切流积分获得真实着陆点，球冠湿斑铺展足迹半径：
   $$R_{\text{wet}}(V_d, \theta_{\text{eff}}) = \left[\frac{3 V_d}{\pi (2 + \cos\theta_{\text{eff}})(1 - \cos\theta_{\text{eff}})^2}\right]^{1/3}\sin\theta_{\text{eff}}$$
5. **Metrology（三轴正交逆向标定反演）**：
   $$\Delta\theta_z\ [\text{arcsec}] = -3600 \cdot \frac{180}{\pi}\arcsin\!\left(\frac{p_{\text{wide}} - p_{\text{narrow}}}{2 L_{\text{row}}}\right), \qquad \Delta x_{\text{row}} = -\delta x_{\text{unidir}}, \qquad \Delta V_{\text{row1}} = -\frac{\Delta v_{\text{row},\%}}{100}(V_{\text{drive}} - V_{\text{th}})$$
