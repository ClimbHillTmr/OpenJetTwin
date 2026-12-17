# OpenJetTwin 七域正交架构、二维弹道与反射谱 Orchard 薄膜流平物理规范

> **定位**：本文件为 `OpenJetTwin` (`v0.4.0`) 的唯一数学物理与软件架构真源（Single Source of Truth）。所有方程均采用显式国际单位制（SI 及微流体工程导出单位：`µs`、`ns`、`µm`、`mm`、`deg`、`arcsec`、`pL`、`m/s`、`mbar`、`mPa·s`、`mN/m`、`nm`），确保纯浏览器内存单次七域全耦合求解与 `128 × 128` 谱场构建耗时 **`<= 15 ms`**，`0 ms – 600 s` 对数时间轴薄膜流平交互拖动耗时 **`<= 4 ms`**（支撑 `60 FPS` Web3D 与一屏零滚动实时交互）。

---

## 1. 三支柱因果界面与七域正交求解架构

真实工业喷墨微纳制造设备中，压电喷头声流热响应、多趟光栅排程、直线电机滑台运动、三维气隙弹道与独立基底薄膜润湿流平构成一条清晰的因果物理链。在交互层，`OpenJetTwin` 按**因果三支柱工作室**组织前端工作流（[`Stage1Jetting.tsx`](../src/components/stages/Stage1Jetting.tsx) `→` [`Stage2Plan.tsx`](../src/components/stages/Stage2Plan.tsx) `→` [`Stage3Leveling.tsx`](../src/components/stages/Stage3Leveling.tsx) + [`PipelineOverview.tsx`](../src/components/stages/PipelineOverview.tsx) + 五组折叠 [`EngineeringDrawer.tsx`](../src/components/drawer/EngineeringDrawer.tsx)）；在求解内核层，按严格单向有向无环图（DAG）拆分为七大契约文件（[`src/contracts/`](../src/contracts/index.ts)）与八个正交计算域（[`src/domains/`](../src/domains/index.ts)）：

```mermaid
flowchart LR
    SUB["01 · Independent Substrate\nsrc/domains/substrate/"] --> PLAN["02 · Swath & .BMP Planner\nsrc/domains/planner/"]
    SUB & PLAN --> HEAD["05 · Printhead (2-Pass Thermal)\nsrc/domains/printhead/"]
    SUB & PLAN & HEAD --> STAGE["03 · Motion Stage\nsrc/domains/stage/"]
    HEAD & STAGE --> TRIG["04 · Optical Encoder PSO\nsrc/domains/trigger/"]
    SUB & PLAN & HEAD & STAGE & TRIG --> BALL["06 · 2D Moving-Substrate Ballistics\nsrc/domains/ballistics/"]
    SUB & BALL --> LEV["06B · Impact Spread & 2D Spectral Orchard\nsrc/domains/leveling/"]
    HEAD & STAGE & TRIG & BALL --> MET["07 · Dot-Residual Inverse Metrology\nsrc/domains/metrology/"]
```

1. **`domains/substrate`（独立基底与润湿成膜域）**：与运动台完全解耦，封装基底预设（[`substratePresets.ts`](../src/domains/substrate/substratePresets.ts)）、亚度级前驱膜超铺展弛豫（$0.15^\circ\text{–}160^\circ$，[`substrateWettingSolver.ts`](../src/domains/substrate/substrateWettingSolver.ts)）、非挥发固含量连续溶剂挥发收缩、密阵蒸汽屏蔽、单一中央有源打印区（`center_die`）、外围四边边缘保护带、四角 `+` 对位基准标与二维抛物线晶圆弓曲气隙场 $H(x,y) = H_0 + \Delta H_{\text{bow}}(x,y)$。
2. **`domains/planner`（多趟栅格与单双/多排编译域）**：以 `SwathPlanSpec` 作为挂接在 `CoupledTwinSnapshot` 上的**唯一排程真源（SSOT）**，泛化支持任意排数 `rows >= 1` 的**多排交错（`dual_row`，`1×`）**与**单排共线（`single_row_collinear`，仅启用 `Row 0` 偶孔 + 台面半节距穿插 × `rows×` 趟）**、黄金比例准周期去莫尔步进、`.bmp` 1:1 `rowNozzleMap` 编译（[`bmpSwathCompiler.ts`](../src/domains/planner/bmpSwathCompiler.ts)）与标准 `JettingJob` 编码器 tick 事件回放（[`swathPlanner.ts`](../src/domains/planner/swathPlanner.ts)）。
3. **`domains/printhead`（喷头声腔、多喷嘴流道与开孔挥发域）**：由 [`solveCoupledTwin`](../src/domains/index.ts) 执行**两遍 Arrhenius 热–黏耦合环**（$\alpha_T = 0.035\ \text{°C}^{-1}$）、主动 Young–Laplace 弯月面门限、统一 Derby 边界真源 `computeDerbyMaxWeber(Z)`、Thomas 1D 泊松歧管压降、相位感知共享侧壁串扰及开孔挥发延迟。
4. **`domains/stage`（纯机台运动学与多排刚体偏航姿态域）**：计算梯形助跑距离 $L_{\text{acc}} = V_{\text{scan}}^2 / (2 a_{\text{stage}})$、逐位置速度包络 $V_x(x)$（实时耦合进弹道积分）与多排偏航姿态投影。
5. **`domains/trigger`（光栅编码器 PSO 与时序同步域）**：执行可配置 `XDPI` 光栅分度、多段 TDM 周期门禁与 `1/2/4 bpp` 行频天花板、同排 `A/B/C` 循环相位时隙、双排基准延迟与净气动滞后前馈。
6. **`domains/ballistics`（移动基底参考系二维气隙弹道域）**：在“静止喷头 + $+V_{\text{scan}}$ 移动基底”与库埃特剪切流下积分二维/三维 Schiller–Naumann 气阻，注入斜坡局域速度、近阈值体积抖动与同构 ODE 卫星滴轨迹。
7. **`domains/leveling`（撞击铺展与二维反射谱 Orchard 毛细流平域）**：计算单滴撞击 $\mathrm{We}_{\text{imp}} / \beta_{\max} / K_{\text{imp}}$（[`spreadingKinetics.ts`](../src/domains/leveling/spreadingKinetics.ts)），在 `128 × 128` 网格上执行球冠体积守恒沉积、$O(M)$ 并查集连通域门控、纯 TS 迭代基-2 二维 DCT-II / IDCT-II（[`fft2d.ts`](../src/domains/leveling/fft2d.ts)）零通量反射边界 Orchard 流平及可选咖啡环调制（[`thinFilmLevelingSolver.ts`](../src/domains/leveling/thinFilmLevelingSolver.ts)）。
8. **`domains/metrology`（点阵残差统计反演与共聚焦闭环域）**：不读取任何 `controls` 偏置输入，严格从着陆点阵 `scale4.dots` 分组残差统计反演 $\Delta\theta_z$、$\Delta x_{\text{row}}$ 与 $\Delta V_{\text{row1}}$，并显式诊断 `full_bidirectional` 与 `unidirectional_ambiguous` 可辨识度（[`inverseCalibrator.ts`](../src/domains/metrology/inverseCalibrator.ts)）。

---

## 2. 多排交错喷口（`rows >= 1`）五重核心物理机制

工业多排交错压电喷头（如 `2` 排 `512` 孔 `400 NPI` 或 `4` 排 `1200` 孔 `600 NPI` 阵列）沿扫描向分离排距 $L_{\text{row}}$（总横跨 $(N_{\text{rows}} - 1)L_{\text{row}}$），在物理上具备五重核心耦合效应：

1. **排内相位感知共享侧壁拓扑（$\Delta k = \pm N_{\text{rows}}$ vs $\pm N_{\text{rows}}\cdot N_{\text{phases}}$）**：
   喷孔 $k$ 所属物理排与相序为：
   $$\text{row}(k) = k \bmod N_{\text{rows}}, \qquad m = \lfloor k / N_{\text{rows}} \rfloor, \qquad \Phi(k) = m \bmod N_{\text{phases}}$$
   [`manifoldHydraulics.ts`](../src/domains/printhead/manifoldHydraulics.ts) 严格区分**同槽同时点火邻居**（同排同相位，步距 $\Delta k = \pm N_{\text{rows}}N_{\text{phases}}$）与**跨相邻壁声波耦合**（同排物理紧邻 $\Delta k = \pm N_{\text{rows}}$）：当开启 TDM 相位隔离 `phaseIsolatedFiring` 时，跨相邻壁受指数残余声衰减因子 $\exp(-\Delta t_{\text{slot}} / \tau_{\text{damp}})$ 抑制；关闭相位隔离则触发全幅同排相邻侧壁串扰与偏转角 $\theta_{\text{wall}}$。
2. **安装偏航角 $\theta_{\text{yaw}}$ 诱导的横轴奇偶劈裂与多排总展宽**：
   静态偏航角同时投影邻排裂距与整排总展宽：
   $$\Delta y_{\text{yaw}} = L_{\text{row}} |\sin\theta_{\text{yaw}}|, \qquad \Delta Y_{\text{array}} = (N_{\text{rows}} - 1) L_{\text{row}} |\sin\theta_{\text{yaw}}|, \qquad p_{\text{narrow/wide}} = p_{\text{nom}}\cos\theta_{\text{yaw}} \mp \Delta y_{\text{yaw}}$$
   当 $2 R_{\text{wet}} > p_{\text{narrow}}$ 时触发提前毛细并滴风险（`interRowCoalescenceRisk`）。编码器扫描向延时 $\Delta x_{\text{row}}$ 对 Y 轴投影恒为零。
3. **排间孔速差 $\Delta v_{\text{row}}$ 诱导的往返反相梳差**：
   后排相对前排初速偏移在 `+X / -X` 往返扫描中形成符号反转的净气动滞后梳差。
4. **排间到达时滞 $\Delta t_{\text{row}} = L_{\text{row}} / V_{\text{scan}}$**：
   后排液滴滞后前排抵达同一列 $X$，在快挥发体系中形成前后排接触线钉扎非对称度 `interRowPinningAsymmetryPct`。
5. **泛化单排共线模式（`single_row_collinear`，支持任意 `rows >= 1`）**：
   仅激活 `Row 0` 喷孔，以 `passCount = basePassCount * rows` 在 `subPass = p % rows` 子趟内完成台面半节距穿插，并在 `.bmp` 编译时将各排占空比汇聚至 `Row 0`，从几何上彻底消除偏航劈裂与排间梳差。

---

## 3. 机台梯形加减速包络与逐列弹道速度耦合

设目标扫描速度 $V_{\text{scan}}$、直线加速度 $a_{\text{stage}}$、有源打印区半宽 $X_{\text{die}}$、外围禁喷边距 $L_{\text{margin}}$（`dryZoneSpanMm`），则加速助跑距离、换向半宽与恒速半窗分别为：

$$L_{\text{acc}} = \frac{V_{\text{scan}}^2}{2 a_{\text{stage}}}, \qquad X_{\text{turn}} = X_{\text{die}} + L_{\text{margin}}, \qquad X_{\text{cv}} = \max(0, X_{\text{turn}} - L_{\text{acc}})$$

空间瞬时速度包络为（[`stageTrajectory.ts`](../src/domains/stage/stageTrajectory.ts)）：

$$V_x(x) = \min\!\Bigl(V_{\text{scan}},\ \sqrt{2 a_{\text{stage}}\max(0, X_{\text{turn}} - |x|)}\Bigr)$$

**Phase 2 物理耦合**：当 $L_{\text{acc}} > L_{\text{margin}}$ 时，不仅在 [`stageKinematics.ts`](../src/domains/stage/stageKinematics.ts) 以精确梯形/三角形时间积分更新 `fieldCycleTimeS`，[`aeroSpreadSolver.ts`](../src/domains/ballistics/aeroSpreadSolver.ts) 更会在每列着陆积分时直接读取 `stageWindow.trajectory.speedAtXMm(nominalXMm)`，使侵入区的液滴呈现真实的局域减速飞行时间与气动落点偏移变化。

---

## 4. 喷头多尺度物理：两遍热–黏耦合环、主动弯月面门限与 Derby 真源

1. **两遍 Arrhenius 热–黏耦合闭环（[`solveCoupledTwin`](../src/domains/index.ts)）**：
   - **Pass 1**：以标称黏度 $\mu_0$ 求解 Scale 1 与 Scale 2，依据实测阵列占空比、工作频次、驱动电压比例与微搅动/尾制动因子得到压电阵列稳态温升 $\Delta T_{\text{avg}} \in [0, 25]^\circ\text{C}$。
   - **Pass 2**：按标准 UV 丙烯酸酯单体黏温指数率（$\alpha_T = 0.035\ \text{°C}^{-1}$）计算实际工作黏度：
     $$\mu_{\text{eff}} = \max\!\left(0.2,\ \mu_0 \exp(-0.035\,\Delta T_{\text{avg}})\right)$$
     并将 $\mu_{\text{eff}}$ **同时回代** Scale 1（修正 $\zeta, \mathrm{Oh}, Z, \mathrm{Re}, V_1, v_0$ 与卫星断裂边界）与 Scale 2 公共歧管黏性流阻 `viscScale`；同时将 Scale 2 内部压电介电/柔顺温漂系数去重收敛为 `1 + 0.03 * ΔT`（速度修正 `1 + 0.012 * ΔT`），避免重复计入黏度热增益。
2. **主动 Young–Laplace 弯月面毛细门限（[`cavityAcoustics.ts`](../src/domains/printhead/cavityAcoustics.ts)）**：
   $$\Delta P_{\text{cap}} = \frac{4\gamma}{D_{\text{noz}}}, \qquad s_{\text{men}} = \operatorname{clamp}\!\left(\frac{P_{\text{men}}}{\max(1,\ \Delta P_{\text{cap}})},\ -1.2,\ 1.2\right)$$
   - $|P_{\text{men}}| > \Delta P_{\text{cap}}$：触发 `'air_ingestion'` 吸气断墨，强制 `isJetting = false`、`baseDropVolumePl = 0` 与着陆点阵清空；
   - $P_{\text{men}} > 0$：触发 `'flooding'` 正压溢墨，产生 `1.15×` 液滴膨大与 `+4.5%` 体积抖动惩罚；
   - 正常负压区：`meniscusSagRatio` 直接驱动 Stage 1 频闪仪弯月面初始凹陷形态。
3. **直径基准无量纲数与统一 Derby 飞溅真源**：
   严格基于喷孔直径 $D_{\text{noz}} = 2R_{\text{noz}}$ 计算 $\mathrm{Oh} = \mu_{\text{eff}} / \sqrt{\rho\gamma D_{\text{noz}}}$、$Z = 1/\mathrm{Oh}$、$\mathrm{We} = \rho v_0^2 D_{\text{noz}}/\gamma$、$\mathrm{Re} = \rho v_0 D_{\text{noz}}/\mu_{\text{eff}}$，并由 `computeDerbyMaxWeber(Z)` 统一提供给求解器与 Derby 相图画布：
   $$\mathrm{We}_{\text{Derby}}(Z) = 0.52 \cdot \max\!\left(4.5,\ 22\,Z^{-0.32}\right)^2$$
   当 $\mathrm{We} > \mathrm{We}_{\text{Derby}}(Z)$ 或液丝长径比超过 $\Lambda_{\text{crit}}$ 时发生尾随卫星滴断裂（卫星占比 `satShare` 动态取自 `scale1.dpdLadder`，速度 $v_{\text{sat}} = 0.55\,v_0$）；近阈值过驱动区产生的 `thresholdJitterCvPct` 通过确定性哈希逐滴注入着陆体积抖动。
4. **五段式完整声腔驱动波形与工作距飞行轨迹采样（`v0.4.0` 新增）**：
   - [`cavityAcoustics.ts`](../src/domains/printhead/cavityAcoustics.ts) 输出完整单周期五段压电驱动波形（`Pre-Pull 吸墨负压 → Dwell 驻留 → Push 正推挤出 → Tail Brake 尾刹断颈 → Ringdown 腔压余振`）及相边界 `waveformPhases`；
   - [`dropletFlightPhysics.ts`](../src/domains/ballistics/dropletFlightPhysics.ts) 导出 `sampleDropletFlightTrajectory`，与 `integrateDropletBallistics` 共享同一 RK2 耦合气阻内核，在 Stage 1 内实时绘制不同工作距 $H_0$ 下的主滴与卫星滴完整弯曲弹道。
5. **六方密排多趟与多趟趟间钉扎耦合（`v0.4.0` 新增）**：
   - [`swathPlanner.ts`](../src/domains/planner/swathPlanner.ts) 原生支持 `latticeMode: 'rect' | 'hex'`、离散趟数覆写 `passCountOverride ∈ {1, 2, 4, 6}` 与目标点距 `targetMeanPitchUm`；
   - [`thinFilmLevelingSolver.ts`](../src/domains/leveling/thinFilmLevelingSolver.ts) 将流平评估扩展至 `600 s` 对数时间轴，并在挥发多趟工况下计算趟间钉扎锁定率 `interPassPinningLockRatio`（Wet-on-Pinned 有效毛细迁移率衰减）。

---

## 5. 移动基底参考系二维气隙弹道（Coupled 2D Ballistics）

在物理真实的**静止喷头 + 移动基底（$+V_{\text{scan}}$）**参考系中（[`dropletFlightPhysics.ts`](../src/domains/ballistics/dropletFlightPhysics.ts)）：

- 液滴于喷孔出口 $z = H$ 处以 $v_x(0) = 0,\ v_y(0) = v_0\sin\alpha,\ v_z(0) = -v_0\cos\alpha$ 出射；
- 间隙线性库埃特剪切气流剖面为 $u_{\text{air}}(z) = V_{\text{scan}}(1 - z/H)$；
- 相对气速矢量 $\mathbf{v}_{\text{rel}} = (v_x - u_{\text{air}}(z),\ v_y,\ v_z)$ 通过二阶中点积分均匀驱动各向同性 Schiller–Naumann 气动阻力：
  $$C_D(\mathrm{Re}_d) = \frac{24}{\mathrm{Re}_d}\left(1 + 0.15\,\mathrm{Re}_d^{0.687}\right), \qquad \mathbf{a}_{\text{drag}} = -\frac{\frac{1}{2}\rho_{\text{air}} A_d C_D \|\mathbf{v}_{\text{rel}}\|}{m_d}\,\mathbf{v}_{\text{rel}}$$
- 着陆时刻 $t_f$ 时，空气卷吸前携量为 $x_{\text{air}}(t_f)$，基底坐标系下的**净气动飞行滞后**为：
  $$\Delta x_{\text{aero}} = \max\!\left(0,\ V_{\text{scan}} t_f - x_{\text{air}}(t_f)\right)$$
  从而在开启飞行前馈（`ballisticFeedforward`）时精确抵消电子触发延时与净气动滞后，使对齐状态着陆均值严密居中于名义坐标 `nominalXMm`；尾随卫星滴亦以各自质量与初速 $v_{\text{sat}} = 0.55\,v_0$ 独立积分同一二维弹道 ODE。

---

## 6. Domain 06B：撞击铺展动力学与二维反射谱 Orchard 薄膜流平

1. **Phase A · 单滴撞击铺展与 Tanner 弛豫（[`spreadingKinetics.ts`](../src/domains/leveling/spreadingKinetics.ts)）**：
   给定着陆速度 $v_{\text{imp}}$ 与等效球径 $D_0 = (6V/\pi)^{1/3}$：
   $$\mathrm{We}_{\text{imp}} = \frac{\rho D_0 v_{\text{imp}}^2}{\gamma}, \qquad \mathrm{Re}_{\text{imp}} = \frac{\rho D_0 v_{\text{imp}}}{\mu_{\text{eff}}}, \qquad K_{\text{imp}} = \mathrm{We}_{\text{imp}}^{1/2}\mathrm{Re}_{\text{imp}}^{1/4}$$
   当 $K_{\text{imp}} \ge 57.7$ 时触发 Mundo/Derby 撞击飞溅告警；Pasandideh–Fard 最大铺展因子：
   $$\beta_{\max} = \sqrt{\frac{\mathrm{We}_{\text{imp}} + 12}{3(1 - \cos\theta_c) + 4\,\mathrm{We}_{\text{imp}} / \sqrt{\mathrm{Re}_{\text{imp}}}}}$$
   输出瞬态 $R(t)/H(t)$ 曲线与特征撞击/铺展时间尺度 $\tau_{\text{imp}}, \tau_{\text{spread}}$。
2. **Phase B · 球冠沉积与并合门控反射谱 Orchard 求解（[`fft2d.ts`](../src/domains/leveling/fft2d.ts)、[`thinFilmLevelingSolver.ts`](../src/domains/leveling/thinFilmLevelingSolver.ts)）**：
   - **居中微区网格与体积守恒沉积**：在中央 ROI（`0.5 / 0.8 / 1.6 mm` 可选，默认 `0.80 mm × 0.80 mm`、`128 × 128` 网格即 `6.25 µm/px`）上对每颗主滴与卫星滴按精确球冠剖面归一化沉积，单滴体积误差 `< 0.1%`。
   - **空间哈希 $O(M)$ 并查集并合门控**：依据足迹圆交叠（$d_{ij} \le r_i + r_j$）与像素归属合并连通域。孤立单滴（`size = 1`，如 `32°` 疏液玻璃孤立球冠）处于 Young 平衡态，被标记为 `clusterMask = 1` 并**严格豁免毛细流平**（`h_wet(t) = h_0`，`planarizationRatioPct = 0%`，`filmRegime = 'isolated_pinned_caps'`），绝不跨越干基底虚假融化；多滴并合团簇（`clusterMask = 2`）进入 `partial_coalescence` 或 `continuous_film` 流平演化。
   - **纯 TS 基-2 二维 DCT-II / IDCT-II 零通量反射谱演化**：利用 Makhoul 2-in-1 实偶对称 FFT 算法实现 `128 × 128` 零通量 Neumann 边界（$k_n = \pi n / L_{\text{patch}}$），对并合区域局部盈余高度场 $\Delta h_0 = h_0 - \bar{h}_{\text{cluster}}$ 施加四阶双调和毛细衰减：
     $$\widehat{\Delta h}(\mathbf{k}, t) = \widehat{\Delta h}_0(\mathbf{k}) \exp\!\left(-B\,k^4\,t_{\text{eff}}(t)\right), \qquad B = \frac{\gamma h_{\text{ref}}^3}{3\mu_{\text{eff}}}, \qquad k^4 = \left(k_x^2 + k_y^2\right)^2$$
     其中钉扎受限有效流平时间为：
     $$t_{\text{eff}}(t) = \begin{cases} t, & \phi_{\text{solid}} \ge 0.9999 \\ \tau_{\text{pin}}\left(1 - e^{-t/\tau_{\text{pin}}}\right), & \phi_{\text{solid}} < 0.9999 \end{cases}$$
     经湿润支撑掩膜投影截断与逐团簇精确质量重归一化后，全时段总体积守恒误差 **`< 0.5%`**，且单次 1D 余弦波纹解析对比在 $t = \tau_{\text{Orchard}} = \frac{3\mu_{\text{eff}}}{\gamma h_{\text{ref}}^3 (2\pi / \lambda)^4}$ 处幅值误差 **`< 2%`**。
   - **连续挥发干膜与质量守恒咖啡环**：$h_{\text{dry}}(x,y,t) = (1 - f_{\text{evap}}(t))\,h_{\text{wet}}(x,y,t)$；当 $\phi_{\text{solid}} < 0.98$ 且用户启用咖啡环开关时，在每个连通团簇内部按反射 Neumann 边界梯度 $|\nabla h|^{3/2}$ 将不超过 `15%` 的溶质向接触线边缘重分配，干膜体积严格守恒且不在 ROI 边界产生虚假尖峰。

---

## 7. Domain 07：非重言点阵残差统计反演与可辨识度诊断

[`solveInverseMetrologyCalibration`](../src/domains/metrology/inverseCalibrator.ts) 签名显式剔除 `controls` 姿态参数，完全从 `scale4.dots`、`scale2`、`stageWindow` 与 `triggerSync` 进行物理反演：

1. **横轴偏航角反演**：对健康主滴按物理排索引 $r$ 统计横轴残差均值 $\overline{\Delta y}_r$ 并线性回归斜率 $\hat{\theta}_{\text{yaw}} = \arcsin(\text{slope}_r / L_{\text{row}})$，映射为机械旋转台修调角 $\Delta\theta_z = -3600\,\hat{\theta}_{\text{yaw}}$（`arcsec`）。
2. **顺扫方向对称/反对称残差解耦**：在恒速打印窗 $|x| \le X_{\text{cv}} - 0.05$ 内扣除偏航 $X$ 倾斜与 ABC 相移后，按 `(direction, dpd, parity)` 分组提取正反扫奇偶 X 偏移量 $\delta_+,\ \delta_-$：
   - 若同时存在有效 `+X` 与 `-X` 双向样本（同 `dpd` 匹配或按各 `dpd` 飞行敏感度 $K(\text{dpd})$ 联立求解），标记 `identifiability = 'full_bidirectional'`，正交分离静态编码器延时 $\Delta x_{\text{row}}$（对称分量）与排间速度差 $\Delta v_{\text{row1}}$（反对称分量经 2D 飞行 ODE 数值反演并换算为后排驱动电压修调 $\Delta V_{\text{row1}}$）。
   - 若为单向高速单趟扫描（缺 `-X` 反向参考），仍可精准反演 $\Delta\theta_z$，并显式报告 `identifiability = 'unidirectional_ambiguous'` 提示静态延时与速差共线不可解耦。
3. **共聚焦实测处方单**：[`confocalInversion.ts`](../src/domains/metrology/confocalInversion.ts) 与此反演器共享单源偏航及电压配平方程，支持手动或孪生同步实测行距输入并导出只读处方 JSON。
