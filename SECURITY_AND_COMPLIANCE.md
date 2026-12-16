# OpenJetTwin 开源边界、知识产权防火墙与合规脱敏声明
## Open-Source Scope, IP Firewall & Data Sanitization Policy

`OpenJetTwin` 致力于为精密增材制造、半导体纳米压印自适应平坦化（IAP / UV-NIL）、显示面板喷印及微流控科研社区提供**100% 厂商中立、零商业黑盒、零实验室机台指纹、显式国际单位制（SI）**的多喷嘴压电喷墨与运动机台实时正向物理数字孪生基准。为确保项目的长期开源合规性与学术纯净性，所有代码、预设参数、文档与用户导入导出流程均严格执行以下四道合规边界：

---

### 1. 100% 厂商中立与零设备指纹载荷（Vendor-Agnostic & Zero-Equipment-Fingerprint Payload）

1. **学术公开参数化真源**：本仓库 [`presets/`](presets/) 目录下内置的所有喷头与流体预设均完全提炼自公开同行评审学术文献（Bogy & Talke 1984；Eggers 1997；Derby 2010；Wijshoff 2010；Voit et al. 2011；Singhal et al. 2013；Lohse 2022），代表通用教科书物理原型（通用 `400 NPI` 三相共享壁皮升喷头、`600 NPI` 薄膜压电喷嘴级循环喷头与 `300 NPI` 单端供墨功能墨水喷头），**不对应、不包含、也不暗示任何特定商业厂商的受控型号机密数据或具体实验室机台标定指纹**。
2. **严禁入库的受控资产类型**：
   - 任何商业喷头或驱动板卡的私有寄存器位流、控制器专有寄存器术语、硬件串口协议帧、固件补丁或加密专有波形二进制文件；
   - 任何带保密协议（NDA）约束的原厂未公开声学结构尺寸、产线良率日志或晶圆版图文件；
   - 任何未经脱敏的实验室特定机台标定曲线或私有配方文件（离线自定义 JSON 仅在浏览器内存中临时加载，参考 [`local_profiles/`](local_profiles/README.md) 隔离说明）。

---

### 2. 纯正向物理与正交逆向几何标定边界（Clean-Room Physics Scope）

1. **职责正交切分**：`OpenJetTwin` 严格限定为**七域正交多尺度正向物理响应与通用几何光学标定仿真器**——给定参数化梯形脉冲波形 $V(t)$、墨水物性 $(\rho, \mu, \gamma)$、弯月面负压 $P_{\text{men}}$、独立基底润湿参数 $(\theta_c, \phi_{\text{solid}})$、机台运动参数及喷印时序工单，实时解算单孔声学合滴、多喷嘴流道并发压降与自发热、跨干区待机弯月面演化及三维气动飞行着陆干/湿足迹。
2. **松耦合标准工单接口**：针对复杂三维基底纳米形貌的逆向残差预补偿算法或私有排程优化器**不属于本仓库范畴**。外部规划器仅通过公开标准化的 JSON 数据契约 [`schemas/jetting_job.schema.json`](schemas/jetting_job.schema.json) 与 [`schemas/printhead_preset.schema.json`](schemas/printhead_preset.schema.json) 向本平台输入正向评估工单（详见 [`docs/SCHEMA_AND_INTEGRATION_GUIDE.md`](docs/SCHEMA_AND_INTEGRATION_GUIDE.md)）。

---

### 3. 模型证据分级与科学诚实声明（Epistemic Transparency）

为防止将解析降阶模型（Reduced-Order Model, ROM）输出误读为特定机台的实测标定表，`OpenJetTwin` 在界面与导出 JSON 中显式标注物理量属性：
- **`ROM_ANALYTICAL_SI`（显式 SI 降阶物理闭式/ODE 解）**：包括直径基准无量纲数、1D Bogy–Talke 残余声波叠加与主动尾制动、一维离散泊松流道压降与压电自发热网络、Schiller–Naumann 球形气动阻力积分、滑台梯形加减速助跑包络、前驱膜球冠铺展与干膜收缩及三轴正交几何计量反演。所有方程与参数在 [`src/domains/`](src/domains/)（`substrate`、`planner`、`stage`、`trigger`、`printhead`、`ballistics`、`metrology`）中按七个功能域正交拆分、完全透明可审计。
- **`SYNTHETIC_BENCHMARK`（标准合成测试场）**：内置的 `fine_multipass`（精细多趟 / Fine Multi-Pass）、`fast_singlepass`（高速单趟 / Fast Single-Pass）与 `hybrid_edge_lock`（分区锁边混合 / Hybrid Edge-Lock）三策略对比沙箱运行在标准化的公开合成测试基底（`200 nm` 深槽 + `40 nm` 浅台 + 外围边缘保护带 Edge Guard Band 与助跑裕度 + 可调宏观弓曲 $\Delta H$）之上，用于教学、学术汇报与工艺机理权衡分析。

---

### 4. 纯浏览器本地执行与自动化双重合规门禁（Zero-Telemetry & Hardened Hash-Only CI Gate）

1. **零云端遥测**：`OpenJetTwin` 为纯前端零外链静态 Web3D 应用。用户在浏览器中导入的任何本地预设或工单 JSON 均 `100%` 在本地内存中校验与解算，绝不向任何外部服务器上传数据。
2. **运行时与 CI 双重零明文哈希门禁**：
   - 前端导入器（[`src/utils/complianceGuard.ts`](src/utils/complianceGuard.ts)）通过哈希指纹自动拦截二进制/专有波形后缀及疑似私有寄存器转储字段；
   - 每次构建与 GitHub Pages 发布前，CI 自动运行 `npm run audit:compliance`（[`scripts/audit_compliance.mjs`](scripts/audit_compliance.mjs)），并在生产打包完成后额外执行构建后产物扫描 `node scripts/audit_compliance.mjs --include-dist`（同时支持 `--check-git` 核验当前可达提交信息）：
     - **零明文拒绝列表与无自豁免自审**：脚本内仅存 SHA-256 截断哈希，严禁出现任何明文商业厂商名、机台标定数值、控制器寄存器或个人归属字样，且 `audit_compliance.mjs` 自身亦纳入全量扫描；
     - **全扩展名 UTF-8 与子词切分扫描**：覆盖仓库及 `dist/` 构建产物中的全部文本文件（含源码、样式、SVG、配置、许可证与文档），自动按驼峰、下划线、连字符与字母/数字边界切分标识符并检测双词组合、数值指纹与 CJK 滑窗哈希；
     - **零依赖严格 JSON Schema 递归校验**：自动按 [`schemas/printhead_preset.schema.json`](schemas/printhead_preset.schema.json) 校验全部 `presets/*.json`，按 [`schemas/jetting_job.schema.json`](schemas/jetting_job.schema.json) 校验全部 `examples/*.json`，并核验所有 Markdown 相对路径链接完整性。
