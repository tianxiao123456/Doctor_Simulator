# Doctor Simulator — Agent Codebase Knowledge Map

> **源码基线与当前文档整理**
> - **Git 分支**: `main`
> - **源码索引基线 Commit SHA**: `a4bf5e1f6fe3181baf188a40c35509aef65877fa`（本轮仅整理文档，运行时代码未变）
> - **引擎版本**: `clinic-web` `0.1.2`（Rust Edition 2021，目标 `wasm32-unknown-unknown`）
> - **活跃测试包版本**: `clinic-in-session-active-tests` `0.1.0`（Node.js `>=22`，Playwright `1.66.0`）
> - **文件数量**: 源码基线 `308` 个 tracked 文件（文档 `48` 个）；本次文档整理按待提交文件集合核对为 `268` 个（`docs/` 共 `8` 个，含变更记录；数据库 JSON `55` 个）。以下符号导航沿用源码基线索引，未在本轮重跑完整 AST 扫描。
> - **游戏数据规模**: `18` 个科室、`2,047` 个模拟病例（精神科 `220` 例 + 原 15 专科 `1,612` 例 + 急诊科 `200` 例 + 67科 `15` 例）、`32` 种器械、`58` 种手术

---

## 目录与快速阅读指引

### 分层阅读策略（Token 优化）
1. **动手前必读规则**：修改代码前先遵守 [docs/AGENT_RULES.md](./AGENT_RULES.md)（含强制 `docs/changes/` 变更记录约束与生成文件红线）。
2. **首次接触项目**：只读 **[1. 项目概览](#1-项目概览)** + **[2. Agent 任务导航](#2-agent-任务导航)**，即可建立全局架构认知并定位入口。
2. **定位修改边界**：按任务导航跳至 **[3. 模块详细说明](#3-模块详细说明)** 与 **[5. 核心业务执行链](#5-核心业务执行链)**，确认不变量与受影响模块。
3. **精确定位文件与函数**：查阅 **[4. 目录及文件索引](#4-目录及文件索引)** 与 **[8. 函数与符号级索引](#8-函数与符号级索引)**，仅打开需修改的少量源文件。
4. **验证与构建**：查阅 **[6. 数据、配置与协议](#6-数据配置与协议)** 与 **[7. 测试、构建与部署](#7-测试构建与部署)**，运行最小充分测试组。

### 目录
- [1. 项目概览](#1-项目概览)
- [2. Agent 任务导航](#2-agent-任务导航)
- [3. 模块详细说明](#3-模块详细说明)
- [4. 目录及文件索引](#4-目录及文件索引)
- [5. 核心业务执行链](#5-核心业务执行链)
- [6. 数据、配置与协议](#6-数据配置与协议)
- [7. 测试、构建与部署](#7-测试构建与部署)
- [8. 函数与符号级索引](#8-函数与符号级索引)
  - [8.1 Rust 引擎核心与构建 (`engine/`)](#81-rust-引擎核心与构建-engine)
  - [8.2 Rust 临床子系统 (`engine/src/clinical/`)](#82-rust-临床子系统-enginesrcclinical)
  - [8.3 Rust 班次与时间线子系统 (`engine/src/shift/`)](#83-rust-班次与时间线子系统-enginesrcshift)
  - [8.4 Web 运行时、状态与功能 (`web/runtime/`, `web/state/`, `web/features/`)](#84-web-运行时状态与功能-webruntime-webstate-webfeatures)
  - [8.5 Web UI 界面层 (`web/ui/`)](#85-web-ui-界面层-webui)
  - [8.6 工具链与测试基础设施 (`tools/`, `tests/support/`)](#86-工具链与测试基础设施-tools-testssupport)
  - [8.7 Rust 原生测试函数索引](#87-rust-原生测试函数索引)
- [9. 完整性审查与增量更新指南](#9-完整性审查与增量更新指南)

---

## 1. 项目概览

### 1.1 项目目标与技术栈
**值班医生模拟器（Doctor Simulator / Clinic in Session）** 是一款纯离线可运行的浏览器医院值班模拟游戏，支持闯关模式（8 班白/夜班）与无尽模式，覆盖 4 档难度、18 个科室、2,047 个病例，包含病史询问、体格检查、检查开单与异步回报、诊断、用药/器械/转介/留观/手术处置、危重倒计时与并发抢救、医生精力/压力/士气/经济与技能成长、12 步交互式新手教程及病例/药品图鉴。

| 层次 | 技术栈 | 核心约束 |
| --- | --- | --- |
| **规则引擎** | Rust (`clinic-web` 0.1.2) → `wasm32-unknown-unknown` (`cdylib` + `rlib`)，`serde`/`serde_json`/`rand`/`getrandom(custom)` | 编译时通过 `include_str!` 嵌入全部 JSON 数据库；所有规则、资格、时间推进、评分、存档迁移均在此层单点实现。 |
| **前端运行时与界面** | 原生 HTML/CSS + 经典 `<script>`（无打包器、无 ESM `type="module"`、无框架依赖） | 必须支持直接双击 `file://index.html` 打开及 Cloudflare Workers 静态托管；依赖浏览器 `WebAssembly`、`DecompressionStream("gzip")`、`navigator.locks`、`localStorage`。 |
| **内嵌构建产物** | `web/generated/engine.js`（由 `engine/build.py` 生成：gzip + base64 内嵌 20.4MB 原始 WASM + 源码指纹元数据） | 禁止手工编辑；修改 `engine/` 或 `database/` 后必须由 `engine/build.py` 重建。 |
| **工具与测试** | Python 3.11+（构建/校验/运行器）、Node.js 22+（WASM/VM/Playwright 1.66.0 真实 Chromium 测试）、WABT (`wasm-validate`, `wasm-objdump`) | 现役测试 (`tests/`) 与历史纯 JS 旧版 (`tests/legacy/`) 依赖锁和 CI 作业完全隔离。 |

### 1.2 整体架构与分层职责
1. **数据层 (`database/`)**：编译时静态 JSON 源（18 科 `cases/drugs/exams.json`、共享目录 `shared/`、清单与冻结基线 `manifests/`、确定性生成的 `generated/simulated-labs.json`）。运行时不访问文件系统或网络。
2. **Rust 引擎层 (`engine/`)**：
   - **构建与打包**：`build.rs` 校验清单并生成 `$OUT_DIR/specialty_index.rs`；`build.py` + `bundle.py` 编译 release WASM、嵌入 `.custom_section.clinic_build_input` 源码 SHA-256 并封装为 `web/generated/engine.js`。
   - **WASM ABI 事务层 (`web.rs`)**：暴露 `input`/`restore`/`action`，导入 `browser.{random_bytes,persist,reply}`；严格执行 **clone → apply → serialize → persist 成功 → replace** 原子提交。
   - **命令与查询层 (`action.rs`, `options.rs`, `catalog.rs`, `regimens.rs`, `save.rs`)**：单点解析命令、复校资格、投影前端选项、管理版本化存档迁移。
   - **领域子系统 (`clinical/*`, `shift/*`, `doctor/*`, `skills.rs`)**：临床诊疗（诊断/医嘱/检查/转介/留观/手术/抢救补时/出院监测）、逐分钟班次时间线与床位队列、医生体力账本与技能。
3. **Web 宿主适配层 (`web/runtime/`)**：`storage.js`（CAS 防多标签页覆盖 + 自动 `.bak` 备份 + `clinic-save` Web Lock）、`engine-host.js`（WASM 实例化、线性内存 JSON 编解码、静态目录会话级缓存）、`viewport.js`（全屏与移动视口 CSS 变量）、`bootstrap.js`（`window.__TAURI__.core.invoke` 统一调用入口）。
4. **Web 状态编排层 (`web/state/`)**：`view-state.js`（将引擎快照投影为只读 `gameState` 与 `patientView`）、`preferences.js`（已确认设置与表单草稿分离）、`session-flow.js`（开班/续班/恢复意图）、`action-controller.js`（`sequence` 串行队列、`busy` 门闩、加载遮罩与通知批发布）、`bootstrap.js`（最后加载，触发首次 `view` 与全局快捷键/焦点陷阱）。
5. **Web 功能与界面层 (`web/features/`, `web/ui/`, `web/styles/`)**：纯展示与交互采集（音频、图鉴、通知栈、技能弹窗、HUD、病历、弹窗、教程、复盘、设置），严禁在前端重算业务规则、时钟或计分。

### 1.3 启动入口、运行入口与部署方式
- **唯一网页运行入口**：[`index.html`](../index.html)（按严格依赖顺序加载 3 个 CSS 与 33 个经典 `<script>`，末位为 [`web/state/bootstrap.js`](../web/state/bootstrap.js)）。
- **本地运行**：直接双击 `index.html`（`file://`），或 `python3 -m http.server 8000 --bind 127.0.0.1`。
- **引擎构建入口**：`python3 engine/build.py`（产出 `web/generated/engine.js`）。
- **静态部署**：Cloudflare Workers Assets（[`wrangler.jsonc`](../wrangler.jsonc) 指定 `assets.directory = "."`，配合 [`.assetsignore`](../.assetsignore) 与 `python3 tools/published_assets.py` 闭合审计，仅发布 `index.html` 与 38 个被直接/CSS 引用的 `web/` 资源，共 39 个文件）。

### 1.4 模块依赖图与关键执行流程图

```mermaid
flowchart TD
    subgraph StaticData["编译时数据 (database/)"]
        Manifests["manifests/{specialties,case-index,release-baseline}.json"]
        Depts["departments/<17科>/{cases,drugs,exams}.json"]
        Shared["shared/{catalogs,general,simulated-lab-refinements}.json"]
        GenLabs["generated/simulated-labs.json"]
    end

    subgraph BuildTools["构建与校验 (engine/, tools/)"]
        LabGen["tools/build_simulated_labs.py"]
        BuildRS["engine/build.rs"]
        BuildPy["engine/build.py + bundle.py"]
    end

    subgraph RustEngine["Rust/WASM 引擎 (engine/src/)"]
        WebABI["web.rs (WASM ABI & 事务提交)"]
        Lib["lib.rs (Game/Patient 状态模型)"]
        Action["action.rs (命令路由与复校)"]
        Options["options.rs (选项投影 & render_state)"]
        Catalog["catalog.rs (静态只读目录)"]
        Regimens["regimens.rs (循证用药方案)"]
        Save["save.rs (存档迁移 v1)"]
        Clinical["clinical/* (诊疗/资格/计分/抢救/出院)"]
        Shift["shift/* (逐分钟时间线/床位/随访/评级)"]
        Doctor["doctor/* + skills.rs (体力/账本/技能)"]
    end

    subgraph WebApp["浏览器前端 (index.html + web/)"]
        GenJS["web/generated/engine.js"]
        Runtime["web/runtime/* (storage/engine-host/viewport/bootstrap)"]
        State["web/state/* (view-state/preferences/session-flow/action-controller)"]
        Features["web/features/* (audio/encyclopedia/notifications/skills)"]
        UI["web/ui/* (hud/dialogs/patient-details/workflow/tutorial/review)"]
    end

    Shared --> LabGen --> GenLabs
    Manifests --> BuildRS
    Depts --> BuildRS
    BuildRS --> Catalog
    GenLabs --> Catalog
    Shared --> Catalog
    RustEngine --> BuildPy --> GenJS

    WebABI --> Lib
    WebABI --> Action
    WebABI --> Options
    WebABI --> Save
    Action --> Clinical
    Action --> Shift
    Action --> Options
    Action --> Doctor
    Clinical --> Shift
    Clinical --> Doctor
    Clinical --> Regimens
    Clinical --> Catalog
    Shift --> Clinical
    Shift --> Doctor
    Shift --> Catalog
    Options --> Clinical
    Options --> Regimens
    Options --> Catalog
    Options --> Doctor

    GenJS --> Runtime
    Runtime --> State
    State --> UI
    State --> Features
    UI --> State
    Features --> State
```

```mermaid
sequenceDiagram
    participant U as 用户操作
    participant UI as web/ui (HUD/Modal)
    participant AC as web/state/action-controller
    participant RT as web/runtime (engine-host/storage)
    participant WASM as engine/src/web.rs
    participant ENG as action.rs -> clinical/shift
    participant LS as localStorage + WebLock

    U->>UI: 点击临床操作/确认弹窗
    UI->>AC: clinical(p, kind, choices) / dispatch(action)
    AC->>AC: 检查 busy 门闩并串行排入 sequence
    AC->>RT: window.__TAURI__.core.invoke('action', {a})
    RT->>LS: navigator.locks.request('clinic-save')
    RT->>WASM: engine.input(len) -> 写入 UTF-8 JSON -> engine.action()
    WASM->>WASM: clone current Game
    WASM->>ENG: next.apply(a) (资格校验 -> 临床执行 -> 逐分钟时间推进)
    alt 规则拒绝 (Err)
        ENG-->>WASM: Err(msg) (不提交、不写存档)
        WASM-->>RT: browser.reply({"error": msg})
        RT-->>AC: reject(Error)
        AC->>UI: 弹出"操作未完成"并保持已确认状态
    else 执行成功 (Ok)
        WASM->>RT: browser.persist(serialized_next)
        RT->>LS: CAS 比对 saveBaseline -> 备份旧档(若需) -> setItem
        alt CAS 冲突或配额失败
            RT-->>WASM: return false (回滚，不替换 current)
            WASM-->>RT: browser.reply({"error": ...})
        else 持久化成功
            RT-->>WASM: return true
            WASM->>WASM: *current = next
            WASM-->>RT: browser.reply(render_state)
            RT->>RT: 合并会话级 catalogs 缓存
            RT-->>AC: resolve(view)
            AC->>AC: syncView(view) + collectFeedback
            AC->>UI: renderScreen() / renderHUD() + publishNotices()
        end
    end
```

---

## 2. Agent 任务导航

### 2.1 常见开发任务快速定位表

| 任务类型 | 首选阅读文件 | 关键函数 / 符号 | 必须核对的依赖 | 应运行的测试 |
| --- | --- | --- | --- | --- |
| **修复诊疗资格 / 按钮置灰 / 缺项提示 Bug** | `engine/src/clinical/eligibility.rs`<br>`engine/src/options.rs`<br>`web/ui/clinical-workflow.js` | `Patient::drug_block_reason`, `*_missing_requirements`, `Game::patient_action_block`, `clinicalWorkflowView`, `medicationNavigation` | `action.rs` (`validate_order_choices`), `web/ui/dialogs.js` | `rust` (`eligibility_tests`), `wasm/engine-action-eligibility.cjs`, `auxiliary/clinical-workflow-ui.cjs`, `browser/medication.cjs` |
| **调整用药/器械/转介/留观/手术规则或计分** | `engine/src/clinical/{orders,assessment,services,ward,surgery,rewards}.rs`<br>`engine/src/regimens.rs` | `assess_orders`, `apply_order_assessment`, `improved_points`, `treatment_score`, `assessment`, `scored_plans`, `settle_surgery`, `settle_ward_plan` | `doctor/ledger.rs`, `clinical/feedback.rs`, `clinical/rescue.rs`, `web/ui/presentation.js` | `rust` (`clinical::*`), `wasm/treatment-routes.cjs --expect-fixed`, `wasm/ordinary-feedback-matrix.cjs`, `wasm/alternate-feedback-matrix.cjs`, `wasm/treatment-ledger.cjs` |
| **修复时间推进 / 危重倒计时 / 床位队列 / 加班逻辑** | `engine/src/shift/{timeline,placement,patient_transition,services}.rs`<br>`engine/src/shift.rs` | `process_events`, `advance_elapsed_minutes`, `advance_to`, `assign_waiting`, `standby_horizon`, `finish_empty_overtime`, `progress_minute` | `clinical/services.rs`, `clinical/surgery.rs`, `clinical/rescue.rs`, `shift/monitoring.rs` | `rust` (`shift::*`), `wasm/timing-wasm.cjs`, `wasm/engine-critical-transitions.cjs`, `wasm/rescue-extension-wasm.cjs`, `browser/overtime-standby-browser.cjs` |
| **修复出院结算 / 5 分钟恶化返院 / 复诊命名** | `engine/src/clinical/discharge.rs`<br>`engine/src/shift/monitoring.rs`<br>`web/ui/shift-review.js` | `Game::discharge`, `create_monitor`, `monitor_triggered`, `tick_discharged`, `followup`, `next_followup_name`, `option_seed_name_bytes` | `shift/rating.rs`, `doctor/ledger.rs`, `clinical/rewards.rs`, `web/ui/presentation.js` (`effectivePatientOrders`) | `rust` (`clinical::tests`, `surgical_relapse_tests`), `wasm/engine-contracts-wasm.cjs`, `wasm/followup-history-wasm.cjs`, `browser/shift-review-return-browser.cjs` |
| **修改/新增病例、药品、检查或器械替代** | `database/manifests/specialties.json`<br>`database/manifests/case-index.json`<br>`database/departments/<dept>/*.json`<br>`tools/validate_specialties.py` | `validate_database`, `validate_department`, `validate_device_alternatives`, `build.rs::main`, `catalog.rs::CASE_CATALOG` | 须重建 `web/generated/engine.js`；若改检验输入须重跑 `tools/build_simulated_labs.py`；勿破坏 `case-index.json` 前 1082 行前缀 | `python3 tools/validate-local.py data`, `wasm/device-equivalence.cjs`, `wasm/treatment-routes.cjs --expect-fixed`, `python3 engine/build.py && python3 tools/verify-engine-bundle.py` |
| **修复前端交互 / 移动端抽屉 / 通知 / 教程 / 图鉴** | `web/ui/{hud,hud-events,dialogs,patient-details,mobile-ui,tutorial}.js`<br>`web/features/{notifications,encyclopedia}.js` | `renderGameHUD`, `bindHudPatientActions`, `pushNotification`, `attachNotifSwipeGesture`, `tutorialStep`, `buildEncyclopediaCollection` | `index.html` 脚本加载顺序、`web/state/view-state.js`、`web/styles/responsive.css` | `syntax`, `auxiliary/*`, `browser/web.cjs`, `browser/tutorial.cjs`, `browser/encyclopedia-index.cjs`, `browser/browser-notification-selectability.cjs` |
| **修复设置持久化 / 多标签页存档冲突 / 存档兼容** | `web/runtime/{storage,engine-host}.js`<br>`web/state/{preferences,action-controller}.js`<br>`engine/src/{save,lib,web}.rs` | `createBrowserSaveSession`, `withBrowserSaveLock`, `dispatch`, `saveSettings`, `applyConfirmedSettings`, `load_with_migration`, `validate_save` | `engine/src/action.rs` (`apply_settings_action`) | `rust` (`migrate_unversioned_*`, `display_audio_language_*`), `auxiliary/browser-save-conflict.cjs`, `browser/web-preference-contracts.cjs`, `browser/repair-browser.cjs`, `browser/runtime-state-trace.cjs` |
| **排查构建失败 / WASM 兼容 / 静态发布闭合失败** | `engine/{build.rs,build.py,bundle.py}`<br>`tools/{verify-engine-bundle.py,published_assets.py}`<br>`wrangler.jsonc`, `.assetsignore` | `input_digest`, `verify_local_depinfo`, `pack_bundle`, `parse_bundle`, `audit` | `engine/Cargo.lock`, `index.html`, `web/styles/*.css` | `wasm/bundle-provenance.py`, `wasm/wasm-compat.py`, `data/published-assets.py`, `data/project-layout.py`, `python3 tools/verify-generated-local.py wasm` |
| **排查性能问题（图鉴渲染 / 快照负载）** | `web/features/encyclopedia.js`<br>`web/state/view-state.js`<br>`engine/src/options.rs` | `buildEncyclopediaCollection`, `encyclopediaScreens`, `renderEncyclopediaScreen`, `render_state` | `web/runtime/engine-host.js`（catalogs 缓存） | `observations/encyclopedia-perf.cjs`, `observations/characterization-baseline.cjs`, `browser/encyclopedia-index.cjs` |

### 2.2 稳定性边界、高耦合点与禁止直改文件
- **稳定边界（对外契约）**：
  - **WASM ABI**（`engine/src/web.rs` + `tools/verify-engine-abi.cjs`）：严格固定 3 个导入 (`browser:persist`, `browser:random_bytes`, `browser:reply`) 与 5 个导出 (`__getrandom_custom`, `action`, `input`, `memory`, `restore`) 及 `.custom_section.clinic_build_input`（64 字节 ASCII SHA-256）。
  - **资格缺项码**（`engine/src/clinical/eligibility.rs::RequirementCode` ↔ `web/ui/clinical-workflow.js::REQUIREMENT_CODE`）：前端导航按稳定 `missingCodes` 路由，严禁依赖中文文案字符串匹配。
  - **病例索引前缀**（`database/manifests/case-index.json` 前 1,082 行）：与 `release-baseline.json` 绑定，新增病例只能在末尾追加 `[case_id, null]`。
- **高耦合 / 高影响区域（改动易波及多模块）**：
  - `engine/src/lib.rs`（`Game`/`Patient` serde 字段）：影响存档兼容、`options.rs` 投影、`view-state.js` 映射及几乎全部测试夹具。
  - `engine/src/shift/timeline.rs`（事件优先级与逐分钟循环）：直接影响危重死亡、返床竞态、加班截止、手术暂停与智能等待。
  - `index.html`（经典 `<script>` 加载顺序）：全局词法/window 依赖顺序受 `tests/data/project-layout.py` 与 `tests/support/web-script-order.cjs` 强校验。
- **禁止手工直接编辑的生成/冻结文件**：
  - [`web/generated/engine.js`](../web/generated/engine.js)：必须通过 `python3 engine/build.py` 生成。
  - [`database/generated/simulated-labs.json`](../database/generated/simulated-labs.json)：必须通过 `python3 tools/build_simulated_labs.py` 生成。
  - [`database/manifests/release-baseline.json`](../database/manifests/release-baseline.json)：冻结历史发布审计基线，非目录迁移不得改写指纹。
  - [`tests/legacy/`](../tests/legacy/)：独立冻结的历史纯 JS 应用，不参与现役运行或发布。

---

## 3. 模块详细说明

### 3.1 引擎核心与 WASM ABI（`engine/src/{web,lib,action,save}.rs`）
- **职责与边界**：持有完整会话状态 `Game` / `Patient`、提供 WASM 事务式 FFI 入口、统一命令路由与前置校验、负责旧存档 `case_index_version` 一次性迁移及加载期状态净化。
- **对外接口**：WASM 导出 `input(len)` / `restore()` / `action()`；Rust 内部 `Game::apply(&mut self, &V)`、`Game::load(&str)`、`Game::load_with_migration(&str)`、`Game::view(&self)`。
- **依赖 / 被依赖**：依赖 `catalog`、`options`、`clinical`、`shift`、`doctor`、`skills`；被 `web/runtime/engine-host.js`（WASM 动态调用）及全部 Rust/WASM 测试依赖。
- **输入输出与状态管理**：单线程 `thread_local! RefCell<Game>`。非 `view` 动作在 `current.clone()` 上执行，先通过 `browser.persist` 持久化成功后再提交 `*current = next`；`settings` 动作返回轻量化补丁而非全量快照。
- **核心业务规则与不变量**：
  - `validate_save` 强制 `coins >= 0`、技能上限、患者病例索引与科室一致、危重槽位配额（优先保留合法跨班手术继承危重，溢出清零）、恢复无 `pending_exams` 的 `examining` 患者、并在加载时立刻结算已到期（`countdown <= 0`）危重死亡。
  - `notice_log` 与 `notices` 固定 FIFO 上限 80 条；`last_feedback_events` 仅单次动作有效，渲染后清零。
- **异常处理与常见失败场景**：`persist()` 返回 `false`（多标签页 CAS 冲突或 `QuotaExceededError`）时必须回滚不提交；未知 `case_index_version` 拒绝加载以防覆盖未来版本存档。

### 3.2 静态目录、选项投影与循证用药（`engine/src/{catalog,options,regimens}.rs`, `engine/build.rs`）
- **职责与边界**：`build.rs` 在编译期校验清单并生成 `specialty_index.rs`；`catalog.rs` 懒加载只读 JSON 目录并提供病例/药/械/检查/手术/化验回报解析；`regimens.rs` 解析经审定的二/三线用药规则并输出 `primary_plans` / `scored_plans`；`options.rs` 统一投影前端可选菜单与提交复校。
- **核心业务规则与不变量**：
  - **UI 与校验同源**：`validate_order_choices` 复用 `project_order_choices`，杜绝前端可见项与后端可提交项漂移。
  - **确定性乱序**：诊断、器械、转介选项按患者确定性种子排序（兼容复诊编号名 `option_seed_name_bytes`），防止位置泄露答案。
  - **药品别名归一化**：`canonical_drug_id("epoetin_alpha") -> "epoetin"`，在目录与提交层去重；`display_drugs()` 附加 `prescribingLabels[dept]` 实现专科局部药名展示而不改全局药库名。
  - **循证门控**：二/三线规则需满足 `reviewed_for_game == true`、匹配病例与正确诊断，且病历 `formalChart` 中真实包含 `>= line - 1` 个不同既往用药试治摘录。
  - **只读模拟检验**：`simulated-labs.json` 仅在 `exam_result()` 补全通用科室空白检验文案，绝不参与推荐判定或计分。

### 3.3 临床诊疗子系统（`engine/src/clinical.rs` 及 `engine/src/clinical/*.rs`）
- **职责与边界**：覆盖全部单患者临床行为——问诊、查体、诊断、普通会诊、检查、普通用药/器械医嘱、转介、复评、留观方案、手术预约与结算、收治/加急腾床/转科、出院与 5 分钟恶化监测、危重抢救补时与首次治疗信用保护。
- **核心业务规则与不变量**：
  - **单次推进不变量**：`Game::clinical` 内部返回 `ClinicalEffect::Immediate`（零耗时或已内部 `advance`/`advance_for`）或 `Advance(cost)`（末尾恰好推进一次），杜绝双重扣时。
  - **纯资格与执行分离**：`eligibility.rs` 仅只读计算 `PatientActionBlock`、`DrugBlockReason` 与有序 `Requirement`（含稳定 `RequirementCode`），不产生副作用。
  - **首次治疗信用不可变**：一旦 `outcome == "improved"`，复发/误手术触发 `reopen_credited_treatment()` 冻结 `FirstTreatmentCredit { score, wrong_dx }`；后续抢救可重新稳控但绝不重算首治分数或二次发放 `correct_treatments`/连击/金币奖励。
  - **危重抢救补时 (`rescue.rs`)**：两模块联合处置首次提交干净有效模块时一次性延长倒计时：`+10` 分钟（单人），困难/地狱双人并发强制审核联合抢救第二人 `+25` 分钟，地狱非精神科双人并发普通联合抢救第二人 `+20` 分钟。
  - **器械槽位替代 (`device_requirements.rs`)**：仅按病例级 `deviceAlternatives` 匹配，精确 ID 优先，每项实选器械至多满足一个槽位。
  - **无剧透纠错反馈 (`feedback.rs`)**：持久化于 `Patient.clinical_feedback`（含无剧透 `text` 与仅提示局可见的 `hint_text`），不依赖 80 条通知缓冲，仅被同类新动作或成功解决清除。
  - **出院监测 (`discharge.rs`)**：出院后 5 分钟窗口内按病情风险累加恶化，单次掷骰（上限 60%）决定是否原病历恶化返院；重复出院仅替换评分差值，不重复结算医生经济与压力。

### 3.4 班次、时间线与床位调度子系统（`engine/src/shift.rs` 及 `engine/src/shift/*.rs`）
- **职责与边界**：管理班次生命周期（白班 `480..1020` / 夜班 `1020..1920`）、跨班手术与复评交接、逐分钟临床与医生时钟推进、事件边界排序、床位容量与候诊/返床队列、双轨独立加班、智能等待、到达抽样、离院监测与班次评级/星级。
- **核心业务规则与不变量**：
  - **同刻死亡优先**：到达事件边界 `at` 前先完成逐分钟病情/倒计时推进与死亡判定；同分钟死亡严格优先于同分钟检查/转介/留观/手术结算。
  - **边界事件优先级**：`Priority 0 (Handoff)` → `Priority 1 (Exams, Referral)` → **全员返床屏障 (`assign_boundary_waiters`)** → `Priority 2 (Arrival, SurgeryReady, Surgery, WardPlan, Followup, Monitor, PressureCheckpoint)`。返床队列严格优先于普通新候诊，按原到期时间与索引排序。
  - **手术倒计时规则**：术前准备阶段 (`surgery_preparing == true`) 危重倒计时**继续**；进入正式手术 (`!surgery_preparing && surgery_until > 0`) 后**暂停**，并免于抢救加班与到期死亡。
  - **双轨独立加班**：抢救加班 (`overtime`，硬上限 `end + 60`，超时未稳控计 `unstable_prognosis`) 与检查/转介/留观续诊加班 (`exam_overtime`，无 60 分钟硬上限但禁止无关新服务与新到诊) 互不干扰，两者均清空后方进入 `handoff`。
  - **评级无隐藏溢出缓冲 (`rating.rs`)**：评级钳位 `[-100, 100]` 并将溢出写入 `rating_clamp_offset`，确保后续任意加减分即时体现；星级受有效治疗覆盖率与死亡数双重封顶。

### 3.5 医生体力、账本与技能（`engine/src/doctor.rs`, `doctor/{activity,ledger}.rs`, `skills.rs`）
- **职责与边界**：单点维护医生四维状态（压力/精力/专注/士气，均钳位 `0..100`）、全局金币与本班收支明细账本（`Doctor.entries`）、以及 3 项永久成长技能（`insight` 0–10 级、`intuition` 0–5 级、`proficiency` 0–10 级）。
- **核心业务规则与不变量**：
  - 压力 `>= 100` 立即触发 `phase = "fail"`（`failureReason = "stress"`）；精力影响检查耗时倍率（`time_tenths` 8–12）；专注决定病历遮罩率（0%/15%/30%/45%）；士气决定正向奖励倍率（`income_tenths` 8/9/10/12，余数 `reward_tenths` 班内累计）。
  - 罚金、技能费用、结诊固定奖与连击奖均按 `record_flat` 原值结算（不乘士气）；金币永不为负（`max(0)`）。每 7 班或精疲力竭时重置医生四维。

### 3.6 Web 运行时与状态层（`web/runtime/*`, `web/state/*`）
- **职责与边界**：`runtime/` 封装浏览器底层 API（WASM 内存读写、CAS 存档、Web Lock、视口测量、Tauri 兼容 `invoke` 协议）；`state/` 维护已确认快照投影、串行动作调度、表单草稿隔离与会话流转。
- **核心业务规则与不变量**：
  - **同源多标签页保护**：`storage.js` 在 `navigator.locks.request('clinic-save')` 排他锁内执行 CAS（对比 `localStorage.getItem(key) !== saveBaseline`）；若浏览器缺失 `navigator.locks` 则 fail-closed 拒绝写入。
  - **目录一次传输**：`engine-host.js` 仅在首次 `view` 缓存 `cases/departments/drugs/devices/surgeries/abbreviations`，后续增量响应合并该缓存。
  - **设置草稿隔离**：`preferences.js` 通过 `pendingSettings` 队列区分 UI 表单草稿与引擎已确认设置，持久化失败时 UI 自动回滚。
  - **启动只读原则**：页面加载仅发 `{kind: 'view'}`，不触发写锁或覆盖教程存档。

### 3.7 Web 功能与界面层（`web/features/*`, `web/ui/*`, `web/styles/*`）
- **职责与边界**：纯投影渲染与用户交互收集。`features/` 包含程序化 8-bit 音频引擎（双轨节拍对齐淡入淡出）、缓存化病例/药品图鉴、优先级通知栈（上限 6 条 + 弹簧手势滑动关闭）与技能面板；`ui/` 包含 i18n、病历/检验通俗解读、12 类临床弹窗、资格/步骤条、移动端抽屉、12 步聚光灯新手教程、HUD 布局/队列/事件、设置面板、本班复盘与屏幕导航。
- **核心不变量**：UI 绝不直接修改规则结果、时钟或分数；`encyclopedia.js` 通过引用相等性与 `WeakMap` 实现零冗余 DOM 复用；`tutorial.js` 临时提示（`tempHints`）绝不污染 `hintsEnabled` 或触发 `×0.80` 扣分。

### 3.8 构建、工具链、数据库与测试（`engine/{build,bundle}.py`, `tools/*`, `database/*`, `tests/*`）
- **职责与边界**：提供确定性构建与溯源验证（`input_digest` + `.custom_section.clinic_build_input` + rustc `.d` 依赖审计）、数据模式与冻结基线校验、静态发布资源闭合检查、以及统一的本地分层测试入口 `tools/validate-local.py`。
- **核心不变量**：`tests/local-suites.json` 强制登记 `tests/` 下全部活跃 `.cjs`/`.py` 脚本（排除 `support/` 与 `legacy/`），未分类或错组文件直接报错；`published_assets.py` 强制 `index.html` 与 CSS 递归闭包与 `.assetsignore` 发布集严格相等（禁止任何 `type="module"`、`<base href>` 或未声明动态资源）。

---

## 4. 目录及文件索引

> 本次文档整理后的待提交文件集合共 **268** 个：根目录 6 个、CI 1 个、`engine/` 53 个、`web/` 38 个、`tools/` 8 个、`database/` 56 个、`tests/` 98 个（含 `legacy/` 30 个）、`docs/` 8 个。源码索引基线 `a4bf5e1` 当时共 308 个 tracked 文件。

### 4.1 根目录与 CI/部署配置（7 文件）

| 文件路径 | 所属模块 | 主要职责 | 关键符号 | 依赖 / 被依赖 | 修改影响 / 优先阅读场景 |
| --- | --- | --- | --- | --- | --- |
| `index.html` | Web 入口 | 唯一现役静态页面入口，按严格依赖顺序加载 3 CSS 与 33 经典脚本 | `#appRoot`, `#screenContainer`, `#modalContainer`, `#loadingOverlay` | 依赖 `web/*`；被 `published_assets.py`, `web-script-order.cjs`, `project-layout.py`, 所有浏览器测试读取 | **高**：调整脚本顺序会直接破坏全局符号或触发布局测试失败；排查启动/加载顺序优先读此文件 |
| `wrangler.jsonc` | 部署配置 | Cloudflare Workers 静态托管配置（`assets.directory: "."`） | `name`, `assets.directory`, `compatibility_date` | 被 `tools/published_assets.py`、`wrangler deploy` 读取 | **中**：修改发布根目录会影响静态闭包检查 |
| `.assetsignore` | 部署配置 | 静态发布排除规则（排除 `engine/`, `database/`, `docs/`, `tests/`, `tools/` 等） | Git ignore 语法规则 | 被 `tools/published_assets.py`、`wrangler` 读取 | **中**：新增静态资源或目录时必须同步，否则闭包校验失败 |
| `.gitignore` | 仓库配置 | 忽略 `engine/target/`、`tests/legacy/node_modules/` 及已退役根目录残留媒体 | — | Git 工作区 | **低**：防止构建产物和旧媒体误入暂存区 |
| `.github/workflows/ci.yml` | CI | 4 独立作业：`source`、`active-committed`、`active-rebuilt`、`legacy` | 4 Jobs（见 [7.3](#73-构建流水线与-ci-作业)） | 调用 `tools/validate-local.py`, `engine/build.py`, `tools/verify-engine-bundle.py`, `tests/wasm/wasm-compat.py` | **中**：调整工具链版本或测试分组时需同步 `tests/auxiliary/local-runner.test.py` |
| `README.md` | 顶层文档 | 项目简介、玩法、离线/在线运行、开发构建与测试命令 | — | 链接 `docs/architecture.md`, `database/README.md`, `tests/README.md` | **低**：对外说明 |
| `LICENSE` | 许可 | MIT 许可证全文 | — | — | **低** |

### 4.2 Rust 引擎与构建系统（`engine/`，53 文件）

| 文件路径 | 所属模块 | 主要职责 | 关键符号 | 依赖 / 被依赖 | 修改影响 / 优先阅读场景 |
| --- | --- | --- | --- | --- | --- |
| `engine/Cargo.toml` | 构建配置 | 定义 `clinic-web` 0.1.2 (`cdylib`+`rlib`)、依赖与 release 优化 (`opt-level=2, strip=true`) | `[lib] path = "src/web.rs"` | 被 Cargo、`bundle.py`（指纹输入）读取 | **高**：改动触发全量重建与 `Cargo.lock` 校验 |
| `engine/Cargo.lock` | 构建锁文件 | 锁定全部 Rust 依赖与注册表校验和 | `[[package]]` | 被 `bundle.py:_registry_lock` 强校验（禁止非 registry 依赖） | **高**：锁定构建可复现性 |
| `engine/build.rs` | 编译期生成 | 校验 `database/manifests/*` 与各科 3 文件并生成 `$OUT_DIR/specialty_index.rs` | `main`, `check_registered_catalog_directories`, `source_file` | 读 `database/`；被 `catalog.rs` include；被 `verify-generated-local.py specialties` 实测 | **高**：变更数据库目录结构或清单字段时优先阅读 |
| `engine/build.py` | 构建脚本 | 编译 release WASM、校验 `.d` 依赖并原子写入 `web/generated/engine.js` | `build`, `compiler_metadata`, `write_atomic` | 调 `bundle.py`、`cargo rustc`；产出 `web/generated/engine.js` | **高**：任何引擎或数据改动后必须运行 |
| `engine/bundle.py` | 溯源与封装 | 计算 `input_digest`、校验构建环境与 `.d` 依赖、读写 WASM 自定义段与规范 JS 封装 | `input_digest`, `pack_bundle`, `parse_bundle`, `verify_bundle`, `verify_local_depinfo` | 被 `build.py`、`tools/verify-engine-bundle.py`、`tests/wasm/bundle-provenance.py` 调用 | **高**：发布包溯源唯一权威实现 |
| `engine/src/web.rs` | WASM ABI | Crate 根文件，include `lib.rs` 并实现 WASM FFI、原子持久化事务与 `BUILD_PROVENANCE` | `input`, `restore`, `action`, `browser::apply`, `BUILD_PROVENANCE` | 导入 `browser.{random_bytes,persist,reply}`；被 `web/runtime/engine-host.js` 调用 | **高**：WASM ABI 稳定边界，改动需同步 `verify-engine-abi.cjs` 与 `wasm-compat.py` |
| `engine/src/lib.rs` | 引擎核心模型 | 定义 `Game`/`Patient`/`Stats`/`Notice`/`ClinicalFeedback` 等状态结构、难度/危重配额与 `validate_save` | `Game`, `Patient`, `Stats`, `validate_save`, `emit`, `minutes`, `critical_capacity` | 包含全部子模块；被几乎所有 Rust 文件依赖 | **极高**：修改字段影响存档、序列化、前端投影与全部测试 |
| `engine/src/action.rs` | 命令路由 | 顶层 `Game::apply` 命令分发、设置白名单、开班/续班/离岗、患者行动准入与选项复校 | `Game::apply`, `apply_patient_action`, `apply_settings_action`, `apply_start_action`, `apply_next_action`, `apply_finish_action` | 调 `options::validate_order_choices`, `clinical`, `shift`, `skills`；被 `web.rs` 调用 | **高**：新增/修改命令入口必读 |
| `engine/src/catalog.rs` | 静态目录 | `LazyLock` 加载编译期 JSON 目录，提供病例/药/械/检查/手术/化验回报与局部药名映射 | `all_cases`, `all_drugs`, `display_drugs`, `checks_for`, `exam_result`, `canonical_drug_id`, `surgery_choices`, `legacy_case_index` | 包含 `$OUT_DIR/specialty_index.rs` 与 `database/shared/*`, `generated/*`；被全引擎读取 | **高**：涉及目录查找、药名映射、检查回报必读 |
| `engine/src/options.rs` | 选项投影与视图 | 单源构建订单选项投影、提交复校、生成 `options` 与 `render_state` JSON 快照 | `OrderKind`, `project_order_choices`, `validate_order_choices`, `options`, `render_state`, `view` | 调 `clinical::eligibility`, `regimens`, `skills`, `catalog`；被 `action.rs`, `web.rs` 调用 | **高**：前后端交互字段契约核心 |
| `engine/src/regimens.rs` | 循证用药 | 解析二/三线审定用药规则，校验病历试治证据，计算 `primary_plans` 与 `scored_plans` | `Rule::supports_case`, `primary_plans`, `scored_plans`, `requires_review`, `single_selection`, `has_medication_route` | 读 `catalog`；被 `options.rs`, `clinical/*`, `shift/patient_transition.rs` 调用 | **高**：调整用药规则与审核门控必读 |
| `engine/src/save.rs` | 存档迁移 | `case_index_version` 校验与无版本旧存档一次性索引迁移 | `INDEX_VERSION`, `migrate_cases`, `Game::load`, `Game::load_with_migration` | 调 `catalog::legacy_case_index`, `Game::validate_save`；被 `web.rs` 调用 | **高**：涉及存档兼容与迁移必读 |
| `engine/src/skills.rs` | 技能系统 | 洞察/直觉/熟练升级价格与校验、洞察摘录、检查耗时缩放、直觉确定性高亮 | `COSTS`, `INTUITION_CHANCE`, `Skills`, `upgrade`, `use_insight`, `exam_minutes`, `highlight` | 被 `lib.rs`, `action.rs`, `options.rs`, `clinical/services.rs` 调用 | **中**：调整技能效果或价格必读 |
| `engine/src/doctor.rs` | 医生模型 | `Doctor`, `Entry`, `Activity` 定义与不支持医嘱常量 | `Doctor`, `Entry`, `Activity`, `UNSUPPORTED_ORDER_STRESS` | 包含 `activity.rs`, `ledger.rs`；被 `lib.rs` 持有 | **中**：医生状态结构边界 |
| `engine/src/doctor/activity.rs` | 医生状态 | 四维钳位、精疲力竭判定、精力/士气/专注倍率投影、工作/待命/诊断/夜班疲劳消耗 | `exhausted`, `time_tenths`, `income_tenths`, `effects`, `adjust`, `elapse`, `night_fatigue` | 被 `shift/timeline.rs`, `options.rs`, `skills.rs`, `doctor/ledger.rs` 调用 | **中**：平衡疲劳/压力/收益曲线必读 |
| `engine/src/doctor/ledger.rs` | 医生账本 | 唯一金币与明细账本写入者（含士气十分位累加、非负钳位、结诊奖惩分档） | `record_flat`, `record`, `exam`, `success`, `excess`, `worsening`, `unsupported_order`, `surgery`, `settle_discharge` | 被 `clinical/*`, `skills.rs`, `shift.rs` 调用 | **高**：任何金币/收支明细/结诊奖惩调整必读 |
| `engine/src/clinical.rs` | 临床调度 | 声明 13 临床子模块 + 9 测试模块，路由 `Game::clinical` 并保证单次时间推进 | `Game::clinical`, `ClinicalEffect`, `single_choice`, `UNPLANNED_REFERRAL`, `WARD_DRUG_REDIRECT`, `UNPLANNED_OBSERVATION` | 调各 `clinical/*` 子模块；被 `action.rs` 调用 | **高**：新增临床操作或排查双重推进必读 |
| `engine/src/clinical/assessment.rs` | 临床评分 | 纯只读治疗计分、额外排查扣分与出院完整性报告生成 | `improved_points`, `treatment_score`, `workup_count`, `workup_penalty`, `assessment`, `unstable_face`, `treatment_complete` | 调 `device_requirements`, `orders::harmful`, `feedback`, `regimens`；被 `discharge`, `rewards`, `services`, `ward` 调用 | **高**：修改评分公式、分级或报告明细必读 |
| `engine/src/clinical/device_requirements.rs` | 器械匹配 | 病例级 `deviceAlternatives` 精确优先 + 单次消费槽位匹配 | `DeviceMatch`, `match_devices` | 被 `assessment`, `eligibility`, `feedback`, `orders`, `ward` 调用 | **中**：修改器械替代逻辑必读 |
| `engine/src/clinical/diagnosis.rs` | 问诊/查体/诊断/会诊 | `interview`, `physical_exam`, `confirm_diagnosis`, `ordinary_consult` | `diagnosis`, `interview`, `physical_exam`, `confirm_diagnosis`, `ordinary_consult` | 调 `doctor`, `shift::advance_for`, `rewards::streak_hit`；被 `clinical.rs` 调用 | **中**：诊断改判、查体防刷钱、普通会诊必读 |
| `engine/src/clinical/discharge.rs` | 出院与监测 | 结诊报告/收据生成、重复出院差值结算、5 分钟恶化监测创建与单次掷骰 | `discharge`, `create_monitor`, `monitor_triggered` | 调 `assessment`, `doctor::settle_discharge`, `shift/placement`, `shift/rating`；被 `clinical.rs`, `disposition.rs`, `shift/monitoring.rs` 调用 | **高**：排查出院收据、重复结算、返院概率必读 |
| `engine/src/clinical/disposition.rs` | 收治/腾床/转科 | 门诊收治入院、病房满床加急腾床、转科离院 | `admit_patient`, `transfer_patient` | 调 `free_slot`, `discharge(j, false)`；被 `clinical.rs` 调用 | **中**：调整入院/加急腾床规则必读 |
| `engine/src/clinical/eligibility.rs` | 资格单一事实源 | 稳定 `RequirementCode`、`DrugBlockReason`、`PatientActionBlock`、各项前置校验与续诊/交接判定 | `RequirementCode`, `DrugBlockReason`, `PatientActionBlock`, `patient_action_block`, `drug_block_reason`, `*_missing_requirements`, `awaits_followthrough`, `can_carry` | 被 `action.rs`, `options.rs`, `orders.rs`, `services.rs`, `ward.rs`, `shift/*` 调用 | **极高**：前后端资格契约核心，修改须同步 `web/ui/clinical-workflow.js` |
| `engine/src/clinical/feedback.rs` | 纠错反馈 | 持久化 `clinical_feedback` 读写、无剧透缺项线索、风险提示与治疗状态文案 | `clear_feedback`, `resolve_postoperative_instability`, `emit_clinical_feedback`, `incomplete_order_clue`, `completed_treatment_feedback`, `credited_episode_status` | 被 `assessment`, `diagnosis`, `orders`, `rewards`, `services`, `surgery`, `ward` 调用 | **中**：调整提示局/非提示局防剧透反馈必读 |
| `engine/src/clinical/orders.rs` | 普通医嘱 | 药物/器械医嘱纯分类 (`assess_orders`) 与提交结算 (`apply_order_assessment`)、首错宽容 | `harmful`, `assess_orders`, `reuse_preconversion_monitoring`, `submit_orders`, `evaluate_orders`, `apply_order_assessment` | 调 `regimens`, `device_requirements`, `rescue`, `rewards`, `feedback`, `doctor`；被 `clinical.rs` 调用 | **高**：核心处方/器械结算逻辑 |
| `engine/src/clinical/rescue.rs` | 危重抢救补时 | 一次性抢救倒计时延长（`+10`/`+20`/`+25` 分钟）资格与并发双人判定 | `qualifies_rescue_extension`, `overlap_extension`, `grant_rescue_extension`, `clean_rescue_module` | 调 `device_requirements`, `regimens`, `orders::harmful`；被 `orders.rs` 调用 | **中**：危重双人并发抢救时限问题必读 |
| `engine/src/clinical/rewards.rs` | 信用与连击 | 复发冻结 `FirstTreatmentCredit`、3 连击奖励、首次治疗奖励防重发、无指征医嘱处罚 | `reopen_credited_treatment`, `streak_hit`, `reward_treatment`, `reject_unsupported_order` | 调 `assessment`, `doctor`；被 `orders`, `services`, `ward`, `surgery`, `shift/monitoring` 调用 | **高**：防刷分/防重复发奖核心不变量 |
| `engine/src/clinical/services.rs` | 离床检查与转介 | 发起/结算离床检查与专科转介、离床让床与无值回报规范化 | `open_referral`, `leave_for_service`, `settle_referral`, `examine`, `settle_exams`, `completed_exam_report` | 调 `eligibility`, `rewards`, `shift/placement`, `shift.rs`；被 `clinical.rs`, `shift/timeline.rs` 调用 | **高**：检查/转介异步回报与加班联动必读 |
| `engine/src/clinical/surgery.rs` | 手术子系统 | 预约手术（含 10 分钟准备）与到期结算（成功/重复/误术/无指征、误术诱发复发与缩时） | `schedule_surgery`, `settle_surgery` | 调 `catalog::surgery_*`, `doctor::surgery`, `rewards::reopen_credited_treatment`, `shift/patient_transition`；被 `clinical.rs`, `shift/timeline.rs` 调用 | **高**：手术时序与术后复发必读 |
| `engine/src/clinical/ward.rs` | 复评与留观方案 | 复评 (`reassess`)、留观方案发起/结算 (`start_ward_plan`/`settle_ward_plan`)、留观期监护与建议性会诊 | `ward_penalize`, `reassess`, `start_ward_plan`, `ward_monitor_or_consult`, `settle_ward_plan` | 调 `eligibility`, `assessment`, `rewards`, `feedback`；被 `clinical.rs`, `shift/timeline.rs` 调用 | **中**：留观分阶段处置（如黄春风病例）必读 |
| `engine/src/shift.rs` | 班次生命周期 | 开班/续班交接、双轨独立加班注册与结算、提前离岗/正常交班及通关解锁 | `start_shift`, `continue_shift`, `open_shift`, `rescuing`, `register_exam_followthrough`, `finish_empty_overtime`, `finish` | 调全部 `shift/*`；被 `lib.rs`, `action.rs`, `clinical/{discharge,services}.rs` 调用 | **高**：跨班交接、加班结束、解锁进度必读 |
| `engine/src/shift/arrivals.rs` | 到诊抽样 | 午休间隔到诊调度、权重与普通难度危重率归一化、危重配额计数与病例实例化 | `schedule_arrival`, `arrival`, `critical_arrival`, `spawn`, `normal_critical_scale`, `pressure_shift`, `critical_slot_free` | 调 `placement::place`, `patient_transition`；被 `shift.rs`, `timeline.rs`, `monitoring.rs` 调用 | **中**：调整到诊频率、抽样权重或压力班必读 |
| `engine/src/shift/monitoring.rs` | 返院与复诊 | 5 分钟恶化返院原病历重开、计划复诊新病历生成、复诊编号名与选项种子兼容 | `next_followup_name`, `option_seed_name_bytes`, `try_followup`, `followup`, `sync_monitor_to_clock`, `tick_discharged` | 调 `clinical/discharge::monitor_triggered`, `clinical/rewards`, `placement`；被 `timeline.rs`, `options.rs` 调用 | **高**：返院重开状态清理与复诊命名必读 |
| `engine/src/shift/patient_transition.rs` | 病情与死亡转换 | 危重倒计时窗口 (`CriticalWindows`)、死亡终结与待办清空、新危重发作初始化、逐分钟病情恶化 | `CriticalWindows::for_case`, `critical_windows`, `record_patient_death`, `begin_critical_episode`, `cancel_surgery`, `progress_minute`, `tick_countdown` | 被 `timeline.rs`, `arrivals.rs`, `monitoring.rs`, `clinical/surgery.rs` 调用 | **高**：危重时限、死亡清理与恶化节奏必读 |
| `engine/src/shift/placement.rs` | 床位与队列 | 门诊/病房容量、跨区回退规则、返床优先队列、加班解除阻塞判定、久候离院掷骰 | `place`, `outpatient_capacity`, `free_slot`, `unblocks_followthrough`, `assign_available_waiters`, `assign_waiting`, `assign_boundary_waiters`, `settle_waiting_departures` | 被 `shift.rs`, `timeline.rs`, `arrivals.rs`, `monitoring.rs`, `clinical/*`, `options.rs` 调用 | **高**：床位分配优先级与满床返床问题必读 |
| `engine/src/shift/rating.rs` | 评级与星级 | 总容量负荷评级、无缓冲溢出钳位、难度/提示倍率、总分与覆盖率封顶星级 | `raw_rating`, `multiplier`, `refresh_rating`, `refresh_score` | 调 `placement::outpatient_capacity`；被 `shift.rs`, `timeline.rs`, `action.rs`, `clinical/*` 调用 | **高**：班次评级、总分、星级调整必读 |
| `engine/src/shift/services.rs` | 待办服务与交接时钟 | 待办服务枚举、智能等待上界计算、跨班绝对/相对截止时间换算 | `ServiceKind`, `PendingService`, `pending_services_until`, `standby_horizon`, `prepare_service_handoff`, `resume_service_handoff` | 被 `shift.rs`, `timeline.rs` 调用 | **中**：跨班手术/留观/检查截止时间换算必读 |
| `engine/src/shift/timeline.rs` | 时间线总编排 | 事件队列生成、逐分钟临床/医生推进、同刻死亡优先与返床屏障、智能等待、逾期危重结算 | `Event`, `initial_timeline_events`, `process_events`, `expire_current_critical_deadlines`, `advance_elapsed_minutes`, `advance`, `advance_for`, `advance_to`, `standby_until_event`, `check_stress` | 调 `clinical::settle_*`, 全部 `shift/*`, `doctor`；被 `action.rs`, `lib.rs`, `clinical/*` 调用 | **极高**：所有时间、事件顺序与等待逻辑中枢 |
| `engine/src/tests.rs` 及 14 个 `*_tests.rs` / `independent_merge_review.rs` | Rust 原生测试 | 15 个独立测试文件 + 5 处内联测试模块（`catalog`, `regimens`, `device_requirements`, `orders`, `shift/services`），共 304 个 `#[test]` | 见 [8.7](#87-rust-原生测试函数索引) | 运行 `cargo test --offline --locked --manifest-path engine/Cargo.toml --lib` | **低**：修改对应领域规则后同步补充回归测试 |

### 4.3 Web 前端运行时、状态、功能、UI 与资源（`web/`，38 文件）

| 文件路径 | 所属模块 | 主要职责 | 关键符号 | 依赖 / 被依赖 | 修改影响 / 优先阅读场景 |
| --- | --- | --- | --- | --- | --- |
| `web/generated/engine.js` | 生成产物 | 内嵌 gzip+base64 Release WASM 与构建溯源注释（禁止手改） | `clinicWasmBytes` | 由 `engine/build.py` 生成；被 `web/runtime/engine-host.js` 调用 | **只读生成**：改引擎/数据后重建 |
| `web/runtime/storage.js` | Web 运行时 | `localStorage` CAS 防多标签覆盖、`.bak` 自动备份与 `clinic-save` Web Lock | `CLINIC_SAVE_KEY`, `createBrowserSaveSession`, `withBrowserSaveLock` | 被 `engine-host.js` 调用 | **高**：多标签页冲突、配额失败、备份逻辑必读 |
| `web/runtime/engine-host.js` | Web 运行时 | 实例化 WASM、线性内存 UTF-8/JSON 编解码、启动恢复与静态目录缓存 | `createClinicEngine`, `dispatchAction` | 调 `storage.js`, `clinicWasmBytes`, `isDutyDepartmentOpen`；被 `runtime/bootstrap.js` 调用 | **高**：WASM 桥接协议或恢复提示问题必读 |
| `web/runtime/viewport.js` | Web 运行时 | 全屏/窗口尺寸控制与移动端 `visualViewport`/嵌入工具栏 CSS 变量同步 | `applyBrowserWindow`, `updateGameViewport` | 被 `runtime/bootstrap.js`, `ui/hud-events.js` 调用 | **中**：移动端视口遮挡/键盘弹起布局问题必读 |
| `web/runtime/bootstrap.js` | Web 运行时入口 | 暴露兼容 Tauri 的 `window.__TAURI__.core.invoke` 与临时科室演示锁 | `DUTY_DEPARTMENT_LOCK`, `isDutyDepartmentOpen`, `window.__TAURI__` | 调 `engine-host.js`, `viewport.js`；被 `state/*`, `ui/*` 调用 | **高**：唯一宿主适配入口 |
| `web/state/view-state.js` | Web 状态 | 将引擎 `snapshot` 投影为只读 `gameState`、全局目录变量与 `patientView` | `snapshot`, `gameState`, `DRUGS`, `DEVICES`, `DEPARTMENTS`, `SURGERIES`, `ABBREV_TIPS`, `syncView`, `patientView`, `visitStageLabel`, `surgeryPresentation` | 调 `features/encyclopedia.js`, `ui/presentation.js`；被全前端读取 | **极高**：状态投影契约，新增引擎字段必同步 |
| `web/state/preferences.js` | Web 状态 | 已确认设置与 `pendingSettings` 表单草稿队列分离，应用缩放/窗口/音频/语言/皮肤副作用 | `loadPreferences`, `applyGlobalScale`, `applyWindowSettings`, `applyConfirmedSettings`, `settingsFormValues`, `saveSettings` | 调 `action-controller.js`, `audio.js`, `ui/*`；被 `settings-panel.js`, `hud-events.js`, `tutorial.js` 调用 | **中**：设置回滚或偏好生效异常必读 |
| `web/state/session-flow.js` | Web 状态 | 面板清理、开班/续班（含覆盖确认弹窗）、恢复进行中班次 | `resetPanels`, `startShift`, `canResumeActiveRun`, `resumeActiveRun` | 调 `action-controller.js`, `notifications.js`, `ui/*`；被 `screen-navigation.js`, `tutorial.js` 调用 | **中**：开班/续班/继续值班流程必读 |
| `web/state/action-controller.js` | Web 状态 | `sequence` 串行队列、`busy` 门闩、加载进度遮罩、通知批发布与音效优先级 | `dispatch`, `clinical`, `setTutorial`, `publishNotices`, `showLoadingOverlay`, `hideLoadingOverlay` | 调 `__TAURI__.core.invoke`, `view-state.js`, `preferences.js`, `notifications.js`, `ui/*` | **极高**：所有前端动作必经此门闩 |
| `web/state/bootstrap.js` | Web 状态入口 | 末位加载脚本：发首次 `dispatch({kind:'view'})` 并安装全局弹窗 Esc/Tab 焦点陷阱 | 全局监听器 + 初始 `dispatch` | 依赖全部先行脚本；被 `index.html` 末位加载 | **高**：冷启动与全局弹窗键盘可访问性必读 |
| `web/features/audio.js` | Web 功能 | Web Audio 8-bit 4 场景动态 BGM（双轨节拍淡入淡出+闪避）与 SFX 合成器 | `audioEngine`, `CHIPTUNE_SCENES`, `normalizeVolumePercent`, `syncNormalizedAudioSettings` | 读 `gameState`, `tutorialState`；被 `preferences.js`, `action-controller.js`, `ui/*` 调用 | **低**：音频静音、场景切换、可见性挂起必读 |
| `web/features/encyclopedia.js` | Web 功能 | 引用缓存病例图鉴投影、WeakMap DOM 复用图鉴页、变体详情与分页药品资料库 | `buildEncyclopediaCollection`, `renderEncyclopediaScreen`, `openEncyclopediaEntry`, `openDrugReference`, `getDrugReferencePage` | 被 `view-state.js`, `screen-navigation.js` 调用 | **中**：图鉴性能、药库检索、变体展示必读 |
| `web/features/notifications.js` | Web 功能 | 优先级通知栈（上限 6 条）、弹簧手势滑动关闭、点击跳转与消息箱弹窗 | `noticeUrgency`, `orderNotifications`, `pushNotification`, `attachNotifSwipeGesture`, `renderNotifications`, `handleNotifClick`, `openMessageBoxModal`, `updateMsgboxBadge` | 被 `action-controller.js`, `session-flow.js`, `hud.js`, `hud-events.js`, `tutorial.js` 调用 | **中**：通知丢失、未读计数、不可点击候诊通知必读 |
| `web/features/skills.js` | Web 功能 | 专注不足病历确定性遮罩 (`chartText`)、洞察区、直觉横幅与技能升级弹窗 | `chartText`, `insightBlock`, `skillEffect`, `openSkillsModal`, `intuitionNote` | 被 `action-controller.js`, `dialogs.js`, `patient-details.js`, `presentation.js` 调用 | **低**：技能展示与病历遮罩必读 |
| `web/ui/i18n.js` | Web UI | 中英部分文案字典（`zh-CN` 回退）与手术阶段文案格式化 | `I18N_MESSAGES`, `currentLanguage`, `t`, `applyLanguagePreference`, `surgeryStageName`, `surgeryStageTiming` | 被全 `web/ui/*` 与 `preferences.js` 调用 | **低**：界面多语言与手术状态文案必读 |
| `web/ui/presentation.js` | Web UI | 格式化、药械名投影、诊断/治疗/完整性弹窗、完整病历渲染与检验通俗解读 | `medicationNavigation`, `formatTreatmentFeedback`, `renderPatientChart`, `renderLabResult`, `openCompletenessDetailModal`, `openFullChart`, `selectPatient`, `effectivePatientOrders`, `drugDisplayName` | 被几乎所有 `web/ui/*`、`features/*`、`state/*` 调用 | **高**：前端核心纯展示与导航辅助库 |
| `web/ui/dialogs.js` | Web UI | 通用模态框壳与 12 类临床/医生/转介/留观/复评/腾床弹窗 | `showModal`, `showModalHTML`, `closeModal`, `openExamModal`, `openDiagnosisModal`, `openDrugModal`, `openDeviceModal`, `openConsultModal`, `openSurgeryModal`, `handleTransfer`, `openDoctorModal`, `openWardPlanModal`, `openCareReferralModal`, `openReassessmentModal` | 调 `clinical()`, `clinical-workflow.js`, `presentation.js`；被 `hud-events.js` 调用 | **高**：所有临床操作弹窗交互与过滤逻辑必读 |
| `web/ui/clinical-workflow.js` | Web UI | 引擎 `options` 资格契约纯前端投影（按稳定 `REQUIREMENT_CODE` 判定） | `REQUIREMENT_CODE`, `clinicalRequirements`, `clinicalWorkflowView`, `clinicalConsultView`, `clinicalSurgeryView` | 纯函数；被 `presentation.js`, `dialogs.js`, `workflow.js`, `patient-details.js`, `hud.js`, `tutorial.js` 调用 | **高**：与 `engine/src/clinical/eligibility.rs` 一一对应 |
| `web/ui/workflow.js` | Web UI | 患者临床步骤条、提示横幅、星级规则文案与纠错条渲染 | `getPatientWorkflowGuidance`, `buildPatientClinicalHintBanner`, `buildWorkflowProgressHtml`, `clinicalCorrection`, `starRule` | 被 `hud.js`, `patient-details.js`, `tutorial.js`, `screen-navigation.js` 调用 | **中**：防剧透引导与步骤条高亮必读 |
| `web/ui/mobile-ui.js` | Web UI | 紧凑视口 (`<=1023px`) 患者抽屉状态、下拉关闭手势与响应式断点监听 | `mobileUIState`, `isCompactViewport`, `openMobileDrawerState`, `closeMobileDrawer`, `attachDrawerDragGesture`, `installMobileViewportListener` | 被 `hud.js`, `hud-events.js`, `initialize.js`, `tutorial.js`, `game-ui.js` 调用 | **中**：移动端抽屉手势与断点切换必读 |
| `web/ui/tutorial-content.js` | Web UI | 12 步新手教程配置数据与计分提示卡 HTML | `TUTORIAL_STEPS`, `tutorialBullets`, `cheapestSkill`, `buildTutorialScoringHtml` | 被 `tutorial.js`, `workflow.js`, `notifications.js` 读取 | **低**：修改教程文案或步骤定义必读 |
| `web/ui/tutorial-position.js` | Web UI | 教程目标解析、自动滚动、4 块挖孔遮罩、聚光灯与防碰撞气泡定位 | `resolveTutorialTargetElement`, `positionTutorialElements` | 被 `tutorial.js`, `screen-navigation.js` 调用 | **中**：移动端教程遮罩裁切或气泡溢出必读 |
| `web/ui/tutorial.js` | Web UI | 教程状态机、动态步骤适配、弹窗期挂起、完成钩子与首次提示弹窗 | `tutorialState`, `tutorialStep`, `notifyTutorialAction`, `tutorialActionComplete`, `openTutorialOverlay`, `closeTutorialOverlay`, `promptFirstTimeTutorial` | 被 `action-controller.js`, `dialogs.js`, `hud.js`, `settings-panel.js`, `screen-navigation.js` 调用 | **中**：教程卡步或误污染提示局标志必读 |
| `web/ui/hud-queue.js` | Web UI | 床位网格与离床队列视图模型、单元格渲染与响应式队列搬迁 | `buildHudQueueModel`, `renderHudBeds`, `renderHudQueue`, `renderSlotCell`, `placeExamQueue` | 被 `hud.js`, `hud-layout.js` 调用 | **中**：床位卡片与候诊/检查队列展示必读 |
| `web/ui/patient-details.js` | Web UI | 患者详情/工作台 HTML 渲染、查体问诊按钮与医学缩写标注/气泡 | `renderPatientDetails`, `renderChartActions`, `renderReassessmentResult`, `markAbbreviations`, `attachAbbrevTipListeners`, `showAbbrevTip` | 被 `hud.js`, `presentation.js`, `dialogs.js`, `shift-review.js` 调用 | **高**：患者病历面板按钮与状态胶囊必读 |
| `web/ui/hud-layout.js` | Web UI | 游戏 HUD 顶层壳模板（顶栏、通知带、主区、历史病历侧栏、底栏） | `renderHudShell` | 纯模板；被 `hud.js` 调用 | **中**：HUD 结构调整必读 |
| `web/ui/hud-events.js` | Web UI | HUD 渲染后事件绑定（床位点击、抽屉手势、临床按钮、顶底栏与等待/离岗） | `bindHudBedActions`, `bindHudDrawerEvents`, `bindHudPatientActions`, `bindHudSessionActions` | 调 `dialogs.js`, `clinical()`, `dispatch()`, `saveSettings()`；被 `hud.js` 调用 | **高**：HUD 按钮点击无响应或绑定遗漏必读 |
| `web/ui/hud.js` | Web UI | HUD 渲染总编排：保存/恢复滚动与病历页签、组装模型、替换 DOM 并绑定事件 | `captureHudUiState`, `restoreHudQueueState`, `restoreHudPatientState`, `buildHudPresentation`, `renderGameHUD`, `syncHudMusicButton` | 调 `hud-layout`, `hud-queue`, `hud-events`, `patient-details`, `notifications`, `game-ui`；被 `screen-navigation.js`, `initialize.js` 调用 | **高**：HUD 刷新闪动或滚动丢失必读 |
| `web/ui/settings-panel.js` | Web UI | 设置弹窗 4 页签（画面/音频/皮肤/语言与常规）渲染、水平滚动锁、控件绑定与草稿/忙碌状态同步 | `buildSettingsItems`, `renderSettingsItem`, `renderSettingsPanelMarkup`, `bindSettingsPanel`, `openSettingsModal`, `refreshSettingsControls` | 调 `saveSettings`, `settingsFormValues`, `launchTutorialFromSettings`；被 `preferences.js`, `hud-events.js`, `screen-navigation.js` 调用 | **中**：新增设置项必同步 `action.rs` + `preferences.js` |
| `web/ui/shift-review.js` | Web UI | 班次结算/失败后的本班患者只读复盘页（区分上次历史回执与本次未结算） | `renderShiftReviewScreen` | 调 `effectivePatientOrders`, `renderPatientChart`, `renderDiagnosisReview`；被 `screen-navigation.js` 调用 | **中**：复盘页药名、混选、返院历史显示必读 |
| `web/ui/screen-navigation.js` | Web UI | 全部非游戏页面渲染（首页/难度/科室/班次确认/交班/失败）与页面切换动画 | `renderScreen`, `transitionToScreen`, `renderHomeScreen`, `renderDifficultyScreen`, `renderDepartmentScreen`, `renderBriefingScreen`, `renderHandoffScreen`, `renderFailureScreen`, `screenRenderers` | 调 `session-flow.js`, `game-ui.js`, `hud.js`, `encyclopedia.js`, `shift-review.js`；被 `action-controller.js` 调用 | **高**：页面路由与向导流程必读 |
| `web/ui/initialize.js` | Web UI 入口 | 安装移动端视口断点监听器并暴露 `renderHUD()` 兼容入口 | `renderHUD` | 调 `installMobileViewportListener`, `renderGameHUD`；被 `presentation.js`, `dialogs.js`, `preferences.js` 调用 | **低**：薄兼容入口 |
| `web/ui/game-ui.js` | Web UI | 像素 SVG 精灵/头像（支持扎啤医院像素重绘 PNG 与经典像素人物切换）/金币/医生徽章、全局键盘导航（Esc/Enter/方向键）与连击/反应气泡 | `ZHAPI_FACE_IMAGES`, `pixel`, `titleScreen`, `shiftRoute`, `renderPixelPortrait`, `portrait`, `coinIcon`, `doctorBadge`, `doctorButton`, `collectFeedback`, `renderActionFeedback` | 被 `screen-navigation.js`, `hud-layout.js`, `hud.js`, `action-controller.js`, `dialogs.js` 调用 | **中**：全局快捷键、表情皮肤渲染与即时正向反馈动画必读 |
| `web/styles/styles.css` (5024行)<br>`web/styles/game-ui.css` (699行)<br>`web/styles/responsive.css` (466行) | Web 样式 | 核心设计系统、像素纸面皮肤覆盖、跨设备安全区与 `visualViewport` 响应规则 | `:root` CSS 变量、`--visible-height`, `--bottom-guard`, `--play-height` | 被 `index.html` 按序加载；引用的 PNG 被 `published_assets.py` 审计 | **中**：调整布局/断点/背景图须运行 `published_assets.py` |
| `web/assets/images/hospital-morning.png`<br>`web/assets/images/loading-corridor.png`<br>`web/assets/images/faces/zhapi-f0.png`–`f9.png` | 静态资源 | 首页/加载背景图与 10 张原创像素重绘患者表情图（`240×240` RGBA，均被 `index.html`/CSS 直接引用） | — | 被 `published_assets.py` 纳入 49 个发布资源闭包 | **低** |

### 4.4 工具链脚本（`tools/`，8 文件）

| 文件路径 | 所属模块 | 主要职责 | 关键符号 | 依赖 / 被依赖 | 修改影响 / 优先阅读场景 |
| --- | --- | --- | --- | --- | --- |
| `tools/validate-local.py` | 本地测试总入口 | 按 `tests/local-suites.json` 分组执行 `syntax/data/rust/build/wasm/auxiliary/browser/legacy/observations/release-data/active/all/package` 并强校验未登记测试 | `discovered_tests`, `registered_tests`, `create_plan`, `execute`, `main` | 读 `tests/local-suites.json`；被 CI 与开发者调用；被 `tests/auxiliary/local-runner.test.py` 回归 | **高**：新增任何测试文件须在 `local-suites.json` 注册 |
| `tools/validate_specialties.py` | 数据校验 | 校验 17 科清单、目录安全、病例/药/械/检查/路由/器械替代、`case-index.json` 前缀，可选 `--release-baseline` 核对冻结 SHA-256 | `load_manifest`, `validate_device_alternatives`, `validate_route`, `validate_department`, `validate_database` | 被 `build_simulated_labs.py` 导入；被 `validate-local.py data/release-data` 与 `tests/data/specialties-manifest.py` 调用 | **高**：修改数据库 Schema 时同步更新 |
| `tools/build_simulated_labs.py` | 数据生成 | 确定性生成 `database/generated/simulated-labs.json`（3,801 条补全 + 138 条手工修订） | `belongs`, `fabricate`, `main`, `ALIASES`, `LABS`, `SOURCE`, `COHORTS` | 导入 `validate_specialties.load_manifest`；读写 `database/`；被 `verify-generated-local.py labs` 复验 | **中**：修改 `simulated-lab-refinements.json` 或通用病例后必须重跑 |
| `tools/published_assets.py` | 发布闭合审计 | 用临时 Git 仓库评估 `.assetsignore` 并递归校验 `index.html`+CSS 依赖闭包与私钥/开发目录隔离 | `IgnoreMatcher`, `References`, `list_assets`, `required_assets`, `dynamic_assets`, `audit` | 读 `wrangler.jsonc`, `.assetsignore`, `index.html`, CSS；被 `validate-local.py data` 与 `tests/data/{published-assets,project-layout}.py` 调用 | **中**：发布前必检 |
| `tools/verify-engine-abi.cjs` | WASM ABI 校验 | 实装编译模块验证 3 导入/5 导出、`.custom_section.clinic_build_input` 与真实 `view/start/restore` 往返 | `verify` | 调 `tests/support/wasm.cjs`；被 `verify-engine-bundle.py` 调用 | **高**：WASM ABI 守门员 |
| `tools/verify-engine-bundle.py` | 生成包校验 | 串联 `engine.bundle.verify_bundle` 与 `verify-engine-abi.cjs` | `main` | 被 CI、`verify-generated-local.py wasm`、`tests/wasm/bundle-provenance.py` 调用 | **高**：发布包溯源守门员 |
| `tools/verify-generated-local.py` | 本地生成物复现 | 无损隔离复现 `labs`、`specialties`（实跑 Cargo `build.rs`）、`wasm`（双 fresh target 字节一致 + debug 构建） | `verify_labs`, `verify_specialties`, `compare_reproducible_bundles`, `verify_engine` | 调 `build_simulated_labs.py`, `engine/build.py`, `verify-engine-bundle.py`；被 `validate-local.py` 调用 | **中**：验证确定性构建必用 |
| `tools/write-ci-bundle-status.py` | CI 状态记录 | 在 `active-rebuilt` 作业中写入 `status.json` 记录候选包各步结果（`candidateOnly: true`） | `main` | 被 `.github/workflows/ci.yml` 与 `local-runner.test.py` 调用 | **低** |

### 4.5 数据库文件（`database/`，56 文件）

| 文件路径 | 所属模块 | 主要职责 | 消费位置 | 修改影响 |
| --- | --- | --- | --- | --- |
| `database/README.md` | 数据文档 | 数据库目录结构、新增病例与 `deviceAlternatives` 规则说明 | 人工/Agent 参考 | 无代码影响 |
| `database/manifests/specialties.json` | 科室注册清单 | 有序注册 17 个科室（`id`, `directory`, `profile`），`ent` 映射 `departments/otorhinolaryngology` | `engine/build.rs`, `tools/validate_specialties.py`, `tools/build_simulated_labs.py`, `tests/support/wasm.cjs` | **极高**：单点路径权威 |
| `database/manifests/case-index.json` | 稳定病例索引 | 2,032 行 `[case_id, legacy_slot]`；前 1,082 行前缀冻结，新病例仅可末尾追加 `[id, null]` | `engine/build.rs`, `engine/src/catalog.rs`, `tools/validate_specialties.py`, `tools/verify-engine-abi.cjs` | **极高**：破坏顺序会导致存档错位 |
| `database/manifests/release-baseline.json` | 冻结发布基线 | 冻结 16 科顺序、1,082 病例前缀 SHA-256 及 53 源文件 SHA-256 | `engine/build.rs`, `tools/validate_specialties.py --release-baseline` | **高**：冻结审计基线 |
| `database/shared/catalogs.json` | 共享目录 | 32 器械、3 精神科手术、17 科室字典、49 医学缩写 | `engine/src/catalog.rs`, `tools/validate_specialties.py` | **高**：需重建引擎 |
| `database/shared/general.json` | 通用与历史槽资料 | 112 历史通用病例、222 通用药、60 通用检查、58 全部手术、29 手术方案、16 科室干扰术式 | `engine/src/catalog.rs`, `tools/build_simulated_labs.py`, `tools/validate_specialties.py` | **高**：手术全集 (`surgeries`) 来源，需重建引擎 |
| `database/shared/simulated-lab-refinements.json` | 手工检验修订输入 | 62 病例共 138 条上下文检验修订输入 | `tools/build_simulated_labs.py` | **中**：改动后需重跑 `build_simulated_labs.py` 并重建引擎 |
| `database/generated/simulated-labs.json` | 生成产物 | 确定性生成的 3,801 条补全 + 138 条修订（只读文案，不计分） | `engine/src/catalog.rs::exam_result` | **禁止手改**：由 `build_simulated_labs.py` 生成 |
| `database/departments/<17科>/{cases,drugs,exams}.json`（共 51 文件） | 专科数据源 | 17 科各自三文件：`psychiatry`(220例/171药/2规则/74检), `cardiology`(108/189/89), `nephrology`(110/56/65), `neurology`(107/54/69), `neurosurgery`(106/50/69), `endocrinology`(108/34/74), `gastroenterology`(107/39/76), `oncology`(107/45/80), `immunology`(107/27/82), `pulmonology`(108/35/80), `otorhinolaryngology`（`id=ent`，107/26/88）, `dermatology`(107/28/74), `general_internal`(108/62/93), `general_surgery`(107/25/68), `hematology`(107/27/75), `hepatobiliary`(108/27/75) | `engine/build.rs` → `catalog.rs` 编译嵌入；`validate_specialties.py` 校验 | **高**：修改后必须跑 `validate_specialties.py` 并用 `engine/build.py` 重建 `web/generated/engine.js` |

### 4.6 测试套件与历史归档（`tests/`，98 文件）与项目文档（`docs/`，8 文件）
- **`tests/` 顶层配置（5 文件）**：`tests/.gitignore`、`tests/README.md`、`tests/local-suites.json`（5 组共 59 个活跃测试脚本唯一注册表）、`tests/package.json` & `tests/package-lock.json`（锁定 Playwright `1.66.0`）。*(注：含 `tests/package-lock.json` 共 5 顶层文件)*
- **`tests/support/`（4 文件）**：`wasm.cjs`（WASM 隔离夹具与 `readDepartmentJson`）、`browser.cjs`（Playwright Chromium 夹具与 `settleAction`）、`browser-bridge.cjs`（Node VM 宿主桥接夹具）、`web-script-order.cjs`（从 `index.html` 提取 `runtime`/`state` 脚本序）。
- **活跃测试脚本（59 文件）**：`tests/data/`（4 文件）、`tests/wasm/`（22 文件）、`tests/auxiliary/`（11 文件）、`tests/browser/`（20 文件）、`tests/observations/`（2 文件），详见 **[7.1 活跃测试矩阵](#71-活跃测试矩阵)**。
- **冻结历史旧版（`tests/legacy/`，30 文件）**：独立于现役架构的早期纯 JS 版（`index.html`, `css/styles.css`, `data/cases.js`, `js/*`×13, `tests/*`×6, `e2e/*`×2, `playwright.config.js`, `package.json`, `package-lock.json`, `README.md`, `值班医生模拟器.zip`）。不参与现役发布，仅在 `legacy` 测试组与 CI `legacy` 作业独立回归。
- **项目文档（`docs/`，5 核心文件 + `docs/changes/`）**：现役权威文档为 [`docs/architecture.md`](architecture.md)、[`docs/AGENT_CODE_MAP.md`](AGENT_CODE_MAP.md) 与 [`docs/AGENT_RULES.md`](AGENT_RULES.md)；许可声明为 `docs/licenses/Apache-2.0.txt` 与 `docs/third-party-notices.md`；变更记录位于 `docs/changes/`。不参与运行时加载。

---

## 5. 核心业务执行链

### 5.1 冷启动、存档恢复与旧版本迁移（同步/异步混合）
1. **脚本加载（同步）**：`index.html` 依次执行 `web/ui/*` + `web/features/*` → `web/generated/engine.js` → `web/runtime/{storage,engine-host,viewport,bootstrap}.js` → `web/state/{view-state,preferences,session-flow,action-controller,bootstrap}.js`。
2. **宿主初始化（异步）**：`web/runtime/bootstrap.js` 立即启动 `ready = createClinicEngine()`（`web/runtime/engine-host.js`）：
   - `await clinicWasmBytes()` 解压 gzip base64 WASM 并 `WebAssembly.instantiate`。
   - `storage.readPrimary()` 读取 `localStorage[CLINIC_SAVE_KEY]` 并记录 `saveBaseline`。
   - 若存在旧存档，写入线性内存并调用 `engine.restore()` → `engine/src/web.rs::restore` → `engine/src/save.rs::Game::load_with_migration`：
     - 无 `case_index_version` 时运行 `migrate_cases` 映射旧槽位（保留 `legacy_display_index`），返回 `Some(skipped)`；
     - 调用 `engine/src/lib.rs::Game::validate_save` 净化设置、立刻执行 `expire_current_critical_deadlines()`、恢复空队列 `examining` 患者并强制危重槽位上限。
   - 若 `restore()` 失败或发生迁移，`storage.preserveOriginal(saved, restoreFailed)` 标记在下次真实写入前自动写入 `.bak` 备份（本次只读启动**不写** `localStorage`）。
3. **首次只读视图（异步，不加写锁）**：`web/state/bootstrap.js` 派发 `dispatch({kind:'view'})` → `engine-host.js` 跳过 Web Lock 调用 `engine.action()` → `options.rs::render_state(true)` 返回完整快照与静态目录 → `engine-host.js` 缓存 `catalogs` 并附带一次性 `restoreWarning` → `action-controller.js` 调用 `syncView`、`loadPreferences`、`renderScreen()`，隐藏 `#loadingOverlay`。

### 5.2 开班、续班交接与跨班手术/复评流转
1. **前端向导（同步）**：`screen-navigation.js`（`menu` → `select_difficulty` → `select_dept` → `briefing`）收集 `mode/difficulty/department/shiftNumber`；首次进入若 `!tutorialPromptSeen` 弹出 `promptFirstTimeTutorial()`。
2. **会话提交（异步串行）**：`session-flow.js::startShift` 判断是否为相邻续班（`choosingNext` 且匹配 `level+1`）发 `{kind:'next', department}`，否则发 `{kind:'start', ...}`（若当前 `phase === 'game'` 先弹窗二次确认）。
3. **引擎建班（同步于 WASM 内）**：
   - `action.rs::apply_start_action` → `lib.rs::begin` → `shift.rs::start_shift` → `open_shift(vec![])`。
   - `action.rs::apply_next_action` → 同科室调 `shift.rs::continue_shift`（筛选 `p.can_carry()` 的在术/待复评患者）→ `open_shift(handoff)`；无尽模式换科则调 `start_shift()`（不携带患者）。
   - `open_shift` 初始化时钟（白班 `480..1020`，夜班 `1020..1920`）、每 7 班或精疲力竭重置 `doctor`、恢复跨班患者的相对截止时间（`resume_service_handoff`）并写入 `CriticalHandoff` 溯源、生成压力班/闯关第 8 班指定病例与初始到诊，并 `schedule_arrival()`。

### 5.3 核心临床动作闭环（以用药/器械医嘱为例）
1. **用户操作 → 弹窗采集（同步）**：点击床位 `hud-events.js::bindHudBedActions` → `selectPatient` → `renderGameHUD` → 点击 `#btnDrug` → `dialogs.js::openDrugModal`（受 `clinical-workflow.js::clinicalWorkflowView` 资格投影约束）→ 确认后调用 `action-controller.js::clinical(p, 'drug', selected)`。
2. **串行门闩与锁定提交（异步）**：`dispatch` 检查 `busy` 并排入 `sequence` → `runtime/bootstrap.js` → `engine-host.js::dispatchAction` → `storage.js::withBrowserSaveLock` 获取排他 `clinic-save` Web Lock → 写入 WASM 线性内存并调 `engine.action()`。
3. **引擎事务与临床执行（同步）**：
   - `web.rs::apply` 克隆 `Game`，调用 `action.rs::Game::apply` → `apply_patient_action`：
     - 先跑 `expire_current_critical_deadlines()`（若当前时刻已有危重到期，直接结算死亡并返回 `Ok`）。
     - 校验 `patient_action_block(i, p, kind)` 与 `validate_order_choices`（同源复用 `project_order_choices`，含 `canonical_drug_id` 归一化）。
     - 调用 `clinical.rs::Game::clinical` → `orders.rs::submit_orders`：记录待办医嘱，先抓取 `overlap_extension` 与 `qualifies_rescue_extension`，调用 `evaluate_orders`（纯 `assess_orders` → `apply_order_assessment` 更新病情/得分/`doctor.ledger`/纠错反馈），若符合抢救补时则 `grant_rescue_extension`，返回 `ClinicalEffect::Advance(5)`。
     - `clinical.rs` 末尾恰好调用一次 `self.advance(5, false)` → `shift/timeline.rs::advance_to`。
   - `web.rs::apply` 序列化 `next` 并调 `browser.persist` → `storage.js::persist`（CAS 比对 → 必要时 `.bak` → `localStorage.setItem`）；仅返回 `true` 后提交 `*current = next`，再 `render_state(false)` 返回快照。
4. **结果反馈与渲染（同步）**：`engine-host.js` 合并 `catalogs` 缓存 → `action-controller.js` 调用 `syncView`、`collectFeedback`（连击横幅/金币飘字/患者气泡）、`closeModal`、`renderScreen()`（即 `renderGameHUD`）、`publishNotices`（按 `noticeUrgency` 择一播放最高优先级音效）、若错诊/错治则 `audioEngine.triggerErrorMusic()`、并触发 `tutorialActionComplete`。

### 5.4 离床检查/转介、手术、留观与智能等待（游戏内异步时间流）
- **离床零耗时发起**：`examine` / `open_referral` 调用 `leave_for_service` 立即释放床位并进入 `examining` / `referring`（若 `now >= end` 立刻注册 `exam_followthrough` 进入 `exam_overtime`），返回 `Immediate` 不推进时钟。
- **在床预约**：`schedule_surgery` 设 `surgery_prep_until = now + minutes(10)`、`surgery_until = prep + duration`、`surgery_preparing = true`，内部 `advance(10, false)` 并返回 `Immediate`；`start_ward_plan` 设 `ward_plan_due_at = now + duration` 保留病房床位并返回 `Immediate`。
- **智能等待 (`#btnWait` → `{kind:'standby_until_event'}`)**：`shift/services.rs::standby_horizon()` 计算上界（抢救加班 `end+60`、常规 `end`、续诊加班取所有待办服务与危重倒计时最大值）→ `timeline.rs::advance_to(target, Standby, true)` → `process_events` 逐分钟推进并按 `(Priority 0 Handoff → Priority 1 Exams/Referral → assign_boundary_waiters 返床屏障 → Priority 2 其余事件)` 结算，遇到任一业务事件、新危重、≤20 分钟预警或死亡腾床即中断并返回。

### 5.5 出院结算、5 分钟监测与恶化返院 / 计划复诊
1. **出院 (`clinical/discharge.rs::Game::discharge`)**：计算 `assessment(p, op)`（重复出院扣除上次评分差值），写入 `report`（含 `finalDrugs`/`finalDevices`/`receipt`），首次出院结算 `doctor.settle_discharge`；构建 5 分钟监测对象 `create_monitor` 并按概率排定计划复诊时间；若 `direct == true` 则立刻 `assign_available_waiters()`（可能改变班次评级，随即同步回写 `report.receipt` 与通知文案）并检查 `finish_empty_overtime()`。
2. **监测触发 (`shift/monitoring.rs::sync_monitor_to_clock` → `tick_discharged` → `discharge.rs::monitor_triggered`)**：时间推进到达 `monitor_checkpoint` 时计算未计入分钟的复杂度衰减，跨阈值后单次掷骰（上限 60%）；触发后原病历重开（冻结首治信用 `reopen_credited_treatment()`、清理当次已结算医嘱、分配床位或候诊、记录 `stats.returns` 并发 `return_urgent`）。
3. **计划复诊 (`monitoring.rs::try_followup` → `followup`)**：监测失效后到达 `followup` 时刻且未进加班，则复制原推荐检查为 `prior_exams` 并生成新 `Patient`（名称由 `next_followup_name` 规范为 `姓名（复诊）·第N次`，`option_seed_name_bytes` 保持选项乱序兼容）。

### 5.6 设置持久化、冲突与错误恢复链
- **设置草稿与回滚**：UI 控件调用 `preferences.js::saveSettings(patch)` 推入 `pendingSettings` → 立即刷新 `aria-busy` → 绕过 `busy` 门闩但串行进入 `sequence` → 引擎 `action.rs::apply_settings_action` 白名单更新并持久化 → 成功则 `applyConfirmedSettings` 生效（含 `hintsEnabled` 置 `used_hints=true` 实时重算 `×0.80`）→ 失败则 `.finally()` 移除草稿并恢复已确认状态。
- **多标签页冲突 / 配额耗尽**：`storage.js::persist` 检测 `localStorage.getItem(key) !== saveBaseline` 或 `setItem` 抛异常 → 返回 `false` → `web.rs` 放弃 `next` 保持内存 `current` 不变 → `action-controller.js` 弹窗提示"操作未完成"；若冷启动即无法加载，`#appRoot` 渲染致命重试提示且绝不覆写存档。

---

## 6. 数据、配置与协议

### 6.1 数据库目录结构与核心 Schema
- **权威清单**：
  - `database/manifests/specialties.json` (`schemaVersion: 1`)：`departments[] = { id, directory, profile: "primary"|"specialty" }`。首项必须为 `psychiatry (primary)`；`ent` 映射到 `departments/otorhinolaryngology`。
  - `database/manifests/case-index.json`：二维数组 `[case_id, legacy_slot | null]`，共 2,032 项（旧槽 `0..1082` 双射，其后为追加病例）。
  - `database/manifests/release-baseline.json` (`schemaVersion: 1`)：冻结 `departmentOrder`、`caseCount: 1082`、`legacySlotCount: 1082`、`caseIndexPrefix` + `caseIndexPrefixSha256`、`departmentCounts` 及 53 个源文件的 `fileSha256`。
- **科室三文件（`database/departments/<dir>/`）**：
  - `cases.json`：病例数组。核心字段：`id`, `department`, `baseCaseId`, `title`, `sex`, `ageRange: [min,max]`, `critical`, `canBecomeCritical`, `needsAdmission`, `chartType ("outpatient"|"admission")`, `initialLabel/Complexity/Face`, `deteriorationStep/Interval`, `faceProgression/complexityProgression/labelProgression[3]`, `chiefComplaint`, `medicalRecord`, `patientStatement`, `physicalExam`, `interview: {speaker,text}`, `formalChart: {presentIllness, ..., fictionalFields[]}`, `diagnosisOptions[4..5]: {id,label,correct,primaryDept}`, `correctDiagnosisId`, `exams[]: {id,displayName,timeCost,result}`, `correctDrugIds`, `effectiveDrugIds`, `secondaryDrugIds`, `decoyDrugIds`, `effectiveRegimens[][]`, `correctDeviceIds`, `decoyDeviceIds`, `deviceAlternatives?: {slotId: aliasIds[]}`, 可选路由 `carePlan[]` / `wardPlan` / `reassessment` / `surgeryPlan: {correctId, decoyIds[2], supplemental?: true}`, 可选策略 `requiresMedicationReview`, `medicationSelectionMode ("single"|"multiple")`, `medicationNote/Review`, `wardConsultDeptIds[]`, `referenceUrls[1..3]`, `handoffTip`, `sourceNote`。
  - `drugs.json`：`{ items: [{id, displayName, indication, category, pinyin, pinyinInitials, tags[], harmful}], rules: [Rule] }`（仅精神科当前含 2 条审定二/三线 `rules`）。
  - `exams.json`：`{ checks: [{id, displayName, timeCost}], groups: [{name, options: [{...check, pinyinInitials}]}], resultsByCase: {caseId: {examId: text}} }`。
- **共享与生成文件**：
  - `database/shared/catalogs.json`：`devices[30]`, `surgeries[3]`, `departments[16]`, `abbreviations[49]`。
  - `database/shared/general.json`：`cases[112]`, `drugs[222]`, `checks[60]`, `surgeries[33]`, `plans[29]`, `decoys[16]`。
  - `database/shared/simulated-lab-refinements.json`：`{caseId: {examId: text}}`（62 病例 138 项）。
  - `database/generated/simulated-labs.json`：`{fillsByCase: {112}, refinementsByCase: {62}}`（由 `tools/build_simulated_labs.py` 确定性生成，带 `【游戏模拟化验】` 前缀）。

### 6.2 配置文件与运行参数
- `engine/Cargo.toml`：发布配置 `opt-level = 2`, `strip = true`；`wasm32` 下启用 `getrandom` `custom` 特性对接 `browser:random_bytes`。
- `wrangler.jsonc` & `.assetsignore`：静态资源根目录与发布白名单排除；可选 `runtime-assets.json` (`schemaVersion: 1, dynamic: []`) 声明纯 JS 动态引用资源（当前仓库无需）。
- 环境变量：
  - `CLINIC_BUILD_INPUT_SHA256`：由 `engine/build.py` 注入，编译写入 `.custom_section.clinic_build_input`（`build.rs` 声明 `rerun-if-env-changed`）。
  - `CARGO_TARGET_DIR`：构建输出目录（`bundle.py` 允许的唯一 `CARGO_TARGET_*` 变量，用于隔离候选构建）。
  - `CARGO_NET_OFFLINE=true`：本地测试运行器强制离线构建。
  - `WABT_BIN`：可选指向 `wasm-validate` / `wasm-objdump` 目录；`CHROMIUM`：可选指定 Chromium 可执行文件路径；`SPECIALTY_BUILD_SCRIPT`：由 `verify-generated-local.py specialties` 传入实编 `build.rs` 可执行路径。

### 6.3 跨模块通信、存档与生成包协议
- **WASM FFI 协议**：
  - 导入：`browser:random_bytes(ptr, len)`（JS 分 64KB 块填充 `crypto.getRandomValues`）、`browser:persist(ptr, len) -> bool`、`browser:reply(ptr, len)`。
  - 导出：`input(len) -> *mut u8`、`restore() -> bool`、`action()`、`__getrandom_custom`、`memory`。
- **JSON 命令集 (`action.kind`)**：
  - 会话：`view`, `reset`, `settings` (`{settings}`), `tutorial` (`{enabled}`), `start` (`{mode,department,difficulty,level}`), `next` (`{department?}`), `retry`, `finish`, `upgrade` (`{skill}`), `standby_until_event`, `standby` (`{minutes: 15|30|60}`)。
  - 患者（携带 `i: usize, choices?: string[]`）：`insight`, `interview`, `physical`, `exam`, `diagnosis`, `drug`, `device`, `consult`, `care`, `reassess`, `ward_plan`, `surgery`, `admit`, `expedite`, `transfer`, `discharge`。
- **存档协议**：`localStorage` 键名 `com.antares.clinic-in-session.web.demo-v1`，值即 `serde_json::to_string(&Game)`（含 `case_index_version: 1`）。备份键名 `${key}.legacy-cases.bak`（迁移）或 `${key}.${timestamp}.bak`（损坏），冲突时自动递增 `.1.bak`, `.2.bak`。
- **构建产物与源码映射**：`engine/build.py` 用 `bundle.py::input_digest` 对 14 个核心构建/清单/工具文件 + `engine/src/**` + `database/**/*.json` 计算域隔离 SHA-256，编译进 WASM 自定义段，并以 `gzip(level=9, mtime=0)` + base64 写入 `web/generated/engine.js`；校验时不要求跨编译器字节完全一致，而是核验源码指纹 + 原始 WASM 自定义段 + 真实 ABI + `wasm-validate --disable-reference-types`。

---

## 7. 测试、构建与部署

### 7.1 活跃测试矩阵

源码基线：59 个现役脚本与 15 个独立 Rust 测试文件。
- **Rust 原生单元测试（`engine/src/`，304 个 `#[test]`）**：覆盖目录/索引（`catalog.rs`）、用药规则与别名去重（`regimens.rs`, `regimens/order_identity_tests.rs`）、器械替代（`clinical/device_requirements.rs`）、医嘱评估（`clinical/orders.rs`）、临床反馈/资格/会诊/转介时序/抢救补时/手术复发/综合临床（`clinical/*_tests.rs`×9）、待办服务交接（`shift/services.rs`）、截止时间/合并审查/状态转换/时间线（`shift/*_tests.rs`×4）、核心全量集成（`src/tests.rs`×102）。
- **`tests/data/`（4 文件）**：`project-layout.py`（根布局与脚本序）、`published-assets.py`（发布闭合与禁用 ESM/base）、`referral-distractors.py`（481+ 专科转介干扰项唯一性）、`specialties-manifest.py`（数据 Schema、`deviceAlternatives`、冻结基线与实编 `build.rs` 故障注入）。
- **`tests/wasm/`（22 文件）**：`harness-isolation.cjs`、`wasm-compat.py`（WABT `--disable-reference-types` + `wasm-objdump` ABI 签名）、`bundle-provenance.py`（溯源门禁）、`cardiology-smoke.cjs`、`medication-wasm.cjs`、`rescue-extension-wasm.cjs`、`timing-wasm.cjs`、`playtest-wasm.cjs`、`feedback-coverage-wasm.cjs`（全 1,832 病例×提示开关）、`ordinary-feedback-matrix.cjs`（全 1,252 普通用药病例矩阵）、`alternate-feedback-matrix.cjs`（非普通路由矩阵）、`treatment-routes.cjs`（全量矩阵 + 17 心内审定病例时序）、`engine-contracts-wasm.cjs`、`treatment-ledger.cjs`、`engine-critical-transitions.cjs`、`engine-action-eligibility.cjs`、`engine-treatment-characterization.cjs`、`playtest-ui-contracts.cjs`、`playtest-case-report-data.cjs`、`followup-history-wasm.cjs`、`device-equivalence.cjs`、`playtest-surgery-plans.cjs`。
- **`tests/auxiliary/`（11 文件）**：`local-runner.test.py`（运行器与 CI 契约）、`lab-guide.cjs`（全 2,032 病例通俗解读）、`browser-save-conflict.cjs`（Web Lock/CAS/配额/迁移备份）、`catalog-treatment-feedback.cjs`、`patient-status.cjs`、`shift-review-return.cjs`、`ordinary-consult.cjs`、`hud-queue-model.cjs`、`clinical-workflow-ui.cjs`、`playtest-ui-contracts.cjs`、`notification-priority.cjs`。
- **`tests/browser/`（20 文件，真实 Chromium）**：`root-layout-browser.cjs`（`file://` + HTTP 白名单启动）、`browser-harness-isolation.cjs`、`web.cjs`（4 视口端到端）、`repair-browser.cjs`（安全源多标签/配额/加急腾床）、`medication.cjs`（4 视口全路由工作台）、`clinical-feedback.cjs`、`rescue-extension-browser.cjs`、`patient-status-browser.cjs`、`shift-review-return-browser.cjs`、`tutorial.cjs`（12 步教程×6 组合 + 连击反馈）、`overtime-standby-browser.cjs`、`engine-contracts-browser.cjs`、`web-preference-contracts.cjs`、`browser-notification-selectability.cjs`、`encyclopedia-index.cjs`、`runtime-state-trace.cjs`、`local-medication-names-browser.cjs`、`ui-screen-characterization.cjs`（20 屏 DOM 指纹）、`playtest-ui-contracts.cjs`、`history-notification-browser.cjs`。
- **`tests/observations/`（2 文件，只读观测）**：`characterization-baseline.cjs`（确定性 50 步响应字节与哈希基线）、`encyclopedia-perf.cjs`（0/220/2,032 病例下 `syncView` 与图鉴渲染 p50/p95 耗时）。
- **`tests/legacy/`（历史独立回归）**：5 个 Node 单元测试 + 语法检查 + 2 个 Playwright E2E（独立锁文件 `tests/legacy/package-lock.json`）。

### 7.2 常用测试运行命令
```sh
# 依赖安装（首次）
npm --prefix tests ci --no-audit --no-fund
npm --prefix tests/legacy ci --no-audit --no-fund
(cd tests && npx --no-install playwright install chromium)

# 统一本地分层运行（支持 --list / --dry-run / --keep-going / --log-dir <dir>）
python3 tools/validate-local.py syntax          # 全部 web/*.js 与 tests/**/*.cjs 语法检查
python3 tools/validate-local.py data            # 数据校验、化验复现、发布闭合、build.rs 契约
python3 tools/validate-local.py release-data    # 冻结发布基线 SHA-256 精确核验
python3 tools/validate-local.py rust            # 原生 Rust cargo test (--offline --locked --lib)
python3 tools/validate-local.py build           # 双 fresh target 可复现构建 + debug WASM 构建
python3 tools/validate-local.py wasm            # 22 个实包 WASM/ABI/WABT/全量矩阵测试
python3 tools/validate-local.py auxiliary       # 11 个 Node VM/桥接/模型/运行器契约测试
python3 tools/validate-local.py browser         # 20 个真实 Chromium 端到端测试
python3 tools/validate-local.py package         # CI 现役包组合 (syntax+wasm+auxiliary+browser+observations)
python3 tools/validate-local.py active          # 全部现役测试（不含 legacy）
python3 tools/validate-local.py all --keep-going # 现役 + legacy 全量回归
python3 tools/validate-local.py observations    # 只读观测脚本

# 单模块 / 单文件快速执行
cargo test --offline --locked --manifest-path engine/Cargo.toml --lib <test_name_filter>
node tests/wasm/treatment-routes.cjs --expect-fixed
node tests/browser/medication.cjs
```

### 7.3 构建流水线与 CI 作业
- **本地构建与校验流程**：
  1. `python3 tools/validate_specialties.py`（数据 Schema 与引用校验）
  2. （若修改检验修订输入）`python3 tools/build_simulated_labs.py`
  3. `python3 engine/build.py`（环境检查 → 计算 `sourceSha256` → `cargo rustc --lib --locked --release --target wasm32-unknown-unknown -- -C link-arg=--compress-relocations` → 审计 `.d` 依赖 → 压缩封装原子写入 `web/generated/engine.js`）
  4. `python3 tools/verify-engine-bundle.py`（校验封装规范、源码指纹、自定义段与真实 ABI）
  5. `python3 tests/wasm/wasm-compat.py`（WABT `wasm-validate --disable-reference-types` + `wasm-objdump` 签名核验）
  6. `python3 tools/published_assets.py` → `npx wrangler deploy --config wrangler.jsonc`（静态发布）
- **GitHub Actions CI (`.github/workflows/ci.yml`)**：触发条件为全分支 `push`、`pull_request`、`workflow_dispatch`，工具链固定 Rust `1.100.1`、Node.js `22`、WABT `1.0.39`：
  1. **`source`**：执行 `validate-local.py data`、`validate-local.py rust` 以及 `cargo build --offline --lib --locked --target wasm32-unknown-unknown`（debug WASM），上传 `source-diagnostics`。
  2. **`active-committed`**：针对未改动的已提交 `web/generated/engine.js`，先执行 `verify-engine-bundle.py` 与 `wasm-compat.py`，安装 `tests/` 锁文件与 Chromium，运行 `validate-local.py package`。
  3. **`active-rebuilt`**（`needs: active-committed`，`if: !cancelled()`）：在独立检出与临时目录中 `engine/build.py --output ...` 重建候选包，核验候选包 `--raw-wasm` 与 `wasm-compat.py`，再覆盖进该隔离检出运行 `validate-local.py package`，由 `write-ci-bundle-status.py` 写入 `status.json` 并上传 `generated-engine-bundle`（仅诊断，不自动发布）。
  4. **`legacy`**：安装 `tests/legacy` 独立锁文件与 Chromium，运行 `validate-local.py legacy`。

---

## 8. 函数与符号级索引

> 约定：核心复杂函数使用完整 15 项结构化说明；简单辅助函数、getter、包装器使用单行紧凑表。无法静态确认的调用者统一标注「动态调用（WASM/DOM/CLI）」或「未能静态确认」。

### 8.1 Rust 引擎核心与构建 (`engine/`)

#### `engine/build.rs`（266 行，模块：构建生成）
- **生成常量**（写入 `$OUT_DIR/specialty_index.rs`）：`LEGACY_SLOT_COUNT: usize`、`PRIMARY_DEPARTMENT: &str`、`PRIMARY_CASES/DRUGS/EXAMS: &str`、`SPECIALTIES: &[(&str, &str, &str, &str)]`。
- **完整符号名**：`build::main`
  - **文件路径及行号范围**：`engine/build.rs:L82-L266`
  - **函数签名**：`fn main()`
  - **所属模块**：构建生成
  - **主要作用**：校验 `database/` 清单、17 科 3 文件完整性、目录安全隔离、`case-index.json` 稳定前缀与旧槽双射，并生成 `$OUT_DIR/specialty_index.rs`。
  - **参数及返回值**：无参，返回 `()`。
  - **关键执行步骤**：(1) 声明 `cargo:rerun-if-changed` 与 `CLINIC_BUILD_INPUT_SHA256`；(2) 读取 `specialties.json`/`release-baseline.json` 并核验 `schemaVersion==1`；(3) 遍历注册科室校验路径、非空病例与结构并输出 `include_str!`；(4) 递归扫描禁止未注册三文件目录；(5) 核验 `catalogs.json` 科室集、`case-index.json` 前缀与旧槽双射；(6) 写入 `$OUT_DIR/specialty_index.rs`。
  - **调用者**：Cargo 构建系统（动态调用）。
  - **直接调用的其他函数**：`read_json`, `text`, `rows`, `source_file`, `check_registered_catalog_directories`, `fs::write`。
  - **读取的数据或状态**：`CARGO_MANIFEST_DIR`, `OUT_DIR`, `database/manifests/*`, `database/shared/catalogs.json`, 各科 `{cases,drugs,exams}.json`。
  - **修改的数据或状态**：写入 `$OUT_DIR/specialty_index.rs`。
  - **副作用**：stdout 输出 Cargo 指令；写文件系统。
  - **错误处理与边界条件**：任何结构、路径逃逸、符号链接、重复 ID 或索引违约均 `panic!` 中断编译。
  - **相关不变量**：首科必须为 `psychiatry (primary)`；旧槽 `0..LEGACY_SLOT_COUNT` 双射。
  - **对应测试**：`tools/verify-generated-local.py specialties` → `tests/data/specialties-manifest.py`。

| 辅助符号 (`engine/build.rs`) | 行号 | 签名 | 作用 | 调用者 / 直接调用 | 状态与错误 |
| --- | --- | --- | --- | --- | --- |
| `read_json` | L8-13 | `fn read_json(path: &Path) -> Value` | 读取并解析 JSON | `main` / `fs::read_to_string`, `serde_json::from_str` | 读 FS；失败 panic |
| `text` | L15-20 | `fn text<'a>(value: &'a Value, key: &str, context: &str) -> &'a str` | 提取非空字符串字段 | `main` / `Value::as_str` | 纯函数；缺/空 panic |
| `rows` | L22-26 | `fn rows<'a>(value: &'a Value, context: &str) -> &'a Vec<Value>` | 提取 JSON 数组引用 | `main` / `Value::as_array` | 纯函数；非数组 panic |
| `source_file` | L28-42 | `fn source_file(root: &Path, dir: &Path, name: &str, department: &str) -> PathBuf` | 规范化并限制文件在 `database/` 内 | `main` / `Path::canonicalize` | 读 FS；逃逸/缺失 panic |
| `check_registered_catalog_directories` | L47-80 | `fn check_registered_catalog_directories(root: &Path, directory: &Path, registered: &HashSet<PathBuf>)` | 递归检测未注册 3 文件目录（不跟目录软链） | `main`, 自递归 / `fs::read_dir` | 读 FS；未注册目录 panic |

#### `engine/build.py`（75 行）与 `engine/bundle.py`（384 行，模块：构建与溯源）
- **重要常量 (`bundle.py`)**：`RECIPE = "wasm32-unknown-unknown-release-v1"` (L17), `TARGET = "wasm32-unknown-unknown"` (L18), `SOURCE_ENV = "CLINIC_BUILD_INPUT_SHA256"` (L19), `SECTION = b".custom_section.clinic_build_input"` (L20), `INPUT_DOMAIN = b"clinic-engine-inputs:v1\0"` (L21), `RAW_LIMIT = 256MB` (L22), `BUNDLE_PATH = Path("web/generated/engine.js")` (L23), `REQUIRED` (L31-39, 14 个核心输入路径)。
- **核心函数 (`build.py:build`, L43-66)**：`def build(output: Path) -> None` — 校验构建环境与输出路径 → 计算 `input_digest(ROOT)` 注入 `CLINIC_BUILD_INPUT_SHA256`（设 `CARGO_INCREMENTAL=0`）→ 采集 `rustc -Vv`/`cargo -V` → 执行 `cargo rustc --lib --locked --release --target wasm32-unknown-unknown -- -C link-arg=--compress-relocations` → `verify_local_depinfo` 审计 `.d` 依赖 → 复核源码未在编译期间变动 → `pack_bundle` + `write_atomic` 写入。调用者：CLI `__main__` (L68-75)、`tools/verify-generated-local.py`、CI `active-rebuilt`。

| 符号 (`build.py` / `bundle.py`) | 行号 | 签名 | 作用 | 调用者 / 直接调用 | 错误/不变量 |
| --- | --- | --- | --- | --- | --- |
| `build.py:compiler_metadata` | L16-21 | `def compiler_metadata(env) -> dict` | 采集 `rustc -Vv` 与 `cargo -V` 元数据 | `build` / `subprocess.check_output` | 失败抛 `CalledProcessError` |
| `build.py:write_atomic` | L23-41 | `def write_atomic(path, contents)` | 拒绝软链，同目录临时文件 `fsync`+`os.replace` 原子写 | `build` / `NamedTemporaryFile`, `os.replace` | 异常时清理临时文件 |
| `bundle.py:sha256` / `_safe_file` / `_tree_files` / `_unique_json` / `_require_json` | L41-82 | 辅助工具函数 | SHA-256、防软链文件检查、目录遍历、禁止 JSON 重复键 | `bundle.py` 内部 | 遇软链/重复键抛 `ValueError` |
| `bundle.py:_registry_lock` | L84-101 | `def _registry_lock(root) -> set[str]` | 解析 `Cargo.lock` 强制仅 1 个本地包且其余均为带 64-hex 校验和的 registry 包 | `input_paths`, `verify_local_depinfo` / `tomllib.loads` | 禁非 registry 依赖 |
| `bundle.py:input_paths` / `input_digest` | L103-141 | `(root) -> list[str]` / `-> str` | 枚举全部编译输入并计算域隔离 SHA-256 | `build`, `verify_bundle`, `validate_output_path`, `verify_local_depinfo` | 确定性、与编译器无关 |
| `bundle.py:validate_release_environment` | L143-173 | `(root, env) -> None` | 拒绝污染性 `RUSTFLAGS`/`RUSTC*`/`CARGO_PROFILE_*`/非白名单 Cargo 配置 | `build` / `tomllib.loads` | 报错不泄露配置值 |
| `bundle.py:validate_output_path` | L175-183 | `(root, output) -> None` | 禁止输出路径覆盖源码、数据库或任意指纹输入 | `build` / `input_paths` | 防自毁 |
| `bundle.py:_depinfo_paths` / `verify_local_depinfo` | L185-260 | `(depfile)` / `(root, target, depfile, env)` | 解析 Cargo `.d` 文件并断言每个依赖均在指纹集、`specialty_index.rs` 或锁定 registry 内 | `build` / `_depinfo_paths`, `input_paths`, `_registry_lock` | 防未登记隐式输入 |
| `bundle.py:_uleb` / `compiled_source_sha256` | L262-303 | `(raw, offset, end)` / `(raw) -> str` | 解析 WASM 二进制段提取唯一 `.custom_section.clinic_build_input`（非全零 64-hex） | `pack_bundle`, `parse_bundle` | 校验魔数与唯一段 |
| `bundle.py:make_metadata` / `_valid_metadata` / `render_bundle` | L305-341 | 元数据构造、强校验与规范 JS 渲染 | 生成/校验 `schemaVersion: 1` 元数据及 `async function clinicWasmBytes()` 规范 ASCII 封装 | `pack_bundle`, `parse_bundle` | 规范 JSON 排序 |
| `bundle.py:pack_bundle` / `parse_bundle` / `verify_bundle` | L343-384 | 打包、反解核验与全量溯源校验 | gzip(`level=9,mtime=0`)+base64 打包；反向校验封装字节一致、解压上限、自定义段与当前 `input_digest` | `build`, `tools/verify-engine-bundle.py`, `tests/wasm/bundle-provenance.py` | 篡改/过期抛 `ValueError` |

#### `engine/src/web.rs`（110 行，模块：WASM ABI）
- **常量/静态/FFI**：`BUILD_INPUT_TAG` (L12-15)、`BUILD_PROVENANCE: [u8; 64]` (L24-26, `#[link_section = ".custom_section.clinic_build_input"]`)；导入 `browser::{random_bytes, persist, reply}` (L28-33)；`thread_local! GAME: RefCell<Game>, INPUT: RefCell<Vec<u8>>` (L42-45)。
- **完整符号名**：`browser::apply`
  - **文件路径及行号范围**：`engine/src/web.rs:L71-L98`
  - **函数签名**：`fn apply(current: &mut Game, a: &V) -> Result<V, String>`
  - **所属模块**：WASM ABI
  - **主要作用**：实现原子事务式命令执行（clone → apply → serialize → persist → commit）与响应投影。
  - **参数及返回值**：`current: &mut Game`, `a: &V`（JSON 命令）；返回 `Result<V, String>`（视图 JSON 或错误文本）。
  - **关键执行步骤**：(1) 非 `"view"` 时克隆 `current` 为 `next`，执行 `next.apply(a)?`；(2) 序列化 `next` 并调 `unsafe { persist(...) }`，返回 `false` 则报错不提交，返回 `true` 则 `*current = next`；(3) `"settings"` 返回轻量补丁（若含 `hintsEnabled` 附带 `options/used_hints/score/stars`）；(4) 其余调用 `current.render_state(kind == "view")`，非 `"view"` 后清空 `last_feedback_events`。
  - **调用者**：`browser::action` (L100-109)。
  - **直接调用的其他函数**：`Game::apply`, `serde_json::to_string`, `persist`, `Game::options`, `Game::render_state`。
  - **读取/修改状态**：读/写 `GAME`；触发宿主 `localStorage` 持久化。
  - **错误处理与不变量**：`apply` 或 `persist` 任一失败均不修改 `current`。
  - **对应测试**：`tools/verify-engine-abi.cjs`, `tests/wasm/harness-isolation.cjs`, `tests/auxiliary/browser-save-conflict.cjs`。

| 符号 (`engine/src/web.rs`) | 行号 | 签名 | 作用 | 调用者 |
| --- | --- | --- | --- | --- |
| `browser::build_tag_bytes` | L16-23 | `const fn build_tag_bytes(digest: &str) -> [u8; 64]` | 编译期拷贝 64 字节 ASCII 指纹 | `BUILD_PROVENANCE` |
| `browser::random` | L35-39 | `fn random(buf: &mut [u8]) -> Result<(), getrandom::Error>` | `getrandom` 自定义钩子，调 `random_bytes` | `getrandom`（注册于 L40） |
| `browser::input` | L48-54 | `#[no_mangle] pub extern "C" fn input(len: usize) -> *mut u8` | 扩容 `INPUT` 并返回写指针 | 动态调用（JS 宿主） |
| `browser::restore` | L56-69 | `#[no_mangle] pub extern "C" fn restore() -> bool` | 从 `INPUT` 反序列化并迁移存档，回复 `skipped`/`error` | 动态调用（JS 宿主） |
| `browser::action` | L100-109 | `#[no_mangle] pub extern "C" fn action()` | 解析 `INPUT` JSON，执行 `browser::apply` 并调 `reply()` | 动态调用（JS 宿主） |

#### `engine/src/lib.rs`（539 行，模块：核心状态模型）
- **核心数据结构**：`Stats` (L17-37, 19 个班次统计字段)、`PendingExam { id, due_at }` (L39-42)、`PendingReferral { id, due_at }` (L45-48)、`Notice { id, at, kind, patient, slot, text }` (L51-58)、`ClinicalFeedbackKind` 7 变体枚举 (L63-71)、`ClinicalFeedback { kind, text, hint_text }` (L74-81)、`FirstTreatmentCredit { score, wrong_dx }` (L86-89)、`CriticalHandoff { from_level, surgery_id }` (L92-95)、`Patient` (L98-227, ~75 字段)、`pub struct Game` (L229-291) 及 `Default` (L292-339, 17 项默认 `settings`)。
- **完整符号名**：`Game::validate_save`
  - **文件路径及行号范围**：`engine/src/lib.rs:L454-L532`
  - **函数签名**：`fn validate_save(mut g: Self) -> Result<Self, String>`
  - **所属模块**：核心状态模型
  - **主要作用**：存档加载期不变量校验、设置缺省键回填、过期危重结算、空检查队列修复与危重配额强制。
  - **关键执行步骤**：(1) 校验 `coins >= 0`, `skills.valid()`, `p.insight <= skills.insight`, `allowed()`, `phase`, 病例索引与科室一致、`collection`/`recent_cases`/`variants` 合法、`settings.is_object()`；(2) 回填缺失默认设置键；(3) 调用 `expire_current_critical_deadlines()`；(4) 计算继承与新发危重配额；(5) 修复空队列 `examining -> waiting (exam_returning=true)` 并清除超额危重；(6) 修复加班续诊与候诊分配并调用 `check_stress()`。
  - **调用者**：`save::Game::load_with_migration`。
  - **直接调用的其他函数**：`Skills::valid`, `allowed`, `all_cases`, `expire_current_critical_deadlines`, `occupies_critical_slot`, `inherited_critical`, `critical_limit`, `critical_capacity`, `Patient::awaits_followthrough`, `register_exam_followthrough`, `finish_empty_overtime`, `assign_waiting`, `check_stress`。
  - **对应测试**：`tests.rs` (`locked_requests_and_saves`, `old_saves_cannot_restore_two_critical_patients`, `load_recovers_examining_patient_without_pending_exams`, `display_audio_language_settings_validate_and_backfill_old_saves`), `shift/deadline_tests.rs`。

| 辅助符号 (`engine/src/lib.rs`) | 行号 | 签名 | 作用 | 主要调用者 |
| --- | --- | --- | --- | --- |
| `Patient::occupies_critical_slot` | L341-343 | `fn occupies_critical_slot(&self) -> bool` | 是否占用危重槽（危重且 4 种活跃/离床态） | `validate_save`, `shift/arrivals.rs` |
| `Patient::inherited_critical` | L345-354 | `fn inherited_critical(&self, level: i32, failed: bool) -> bool` | 校验跨班手术危重继承溯源合法性 | `validate_save` |
| `Patient::data` | L356-358 | `fn data(&self) -> &'static V` | 返回 `&all_cases()[self.case]` | 全引擎 |
| `tier` | L360-365 | `fn tier(complexity: i32) -> i32` | 复杂度映射严重度 0..=5（阈值 `-15,-30,-50,-70,-90`） | `clinical/{discharge,surgery}`, `shift/{arrivals,monitoring}` |
| `Game::emit` / `Game::notify` | L367-398 | `fn emit(&mut self, kind, patient, text)` / `fn notify(&mut self, msg)` | 追加通知到 `notice_log` 与 `notices`（各上限 80 FIFO） | `clinical/*`, `shift/*` |
| `Game::easy` / `difficulty_percent` | L399-409 | `fn easy(&self) -> bool` / `fn difficulty_percent(&self) -> i32` | 难度判定与耗时/分倍率（80/100/110/125） | `minutes`, `skills`, `shift/*`, `clinical/discharge` |
| `Game::critical_capacity` / `critical_limit` | L411-430 | `fn ...(&self) -> Option<usize>` | 危重上限：非精神科/地狱无上限，精神科 easy=0/normal=1/hard=2 | `validate_save`, `shift/arrivals` |
| `Game::minutes` | L431-434 | `fn minutes(&self, base: i32) -> i32` | 按难度倍率向上取整到 5 分钟步进 | `options`, `clinical/{services,surgery}`, `shift/{patient_transition,timeline}` |
| `Game::allowed` / `Game::settings` | L437-453 | `fn allowed(&self) -> bool` / `pub fn settings(&self) -> &V` | 校验模式/关卡/科室/难度合法性；设置只读 getter | `validate_save` / 未能静态确认（外部 API） |
| `Game::begin` | L533-538 | `fn begin(&mut self)` | 重置 `endless_deaths`、`used_hints`、`tutorial=false` 并 `start_shift()` | `action.rs` |

#### `engine/src/action.rs`（185 行，模块：命令路由）
- **完整符号名**：`Game::apply`（`engine/src/action.rs:L8-L39`，`pub fn apply(&mut self, a: &V) -> Result<(), String>`）
  - **主要作用**：顶层命令分发入口；每次先清空 `last_feedback_events`，路由会话级命令（`view/reset/settings/tutorial/start/next/retry`），再门控 `phase == "game"` 后路由局内命令（`upgrade/finish/standby_until_event/standby` 及患者命令 `apply_patient_action`）。
  - **调用者**：`web.rs::browser::apply`、全部 Rust 测试。
  - **直接调用**：`apply_settings_action`, `apply_start_action`, `apply_next_action`, `begin`, `upgrade`, `apply_finish_action`, `standby_until_event`, `advance`, `apply_patient_action`。
  - **对应测试**：`tests/wasm/engine-action-eligibility.cjs`, `engine/src/tests.rs`。

| 符号 (`engine/src/action.rs`) | 行号 | 签名 | 作用 | 调用者 / 关键校验 |
| --- | --- | --- | --- | --- |
| `Game::apply_settings_action` | L41-74 | `fn apply_settings_action(&mut self, a: &V) -> Result<(), String>` | 白名单更新布尔/数值(`<=200`)/枚举设置；局内开提示设 `used_hints=true` 并 `refresh_score()` | `apply` |
| `Game::apply_start_action` | L76-100 | `fn apply_start_action(&mut self, a: &V) -> Result<(), String>` | 校验模式/关卡解锁/科室/难度并调用 `begin()` | `apply` |
| `Game::apply_next_action` | L102-122 | `fn apply_next_action(&mut self, a: &V) -> Result<(), String>` | 无尽可选换科；`level += 1`；同科 `continue_shift()`，换科 `start_shift()` | `apply` |
| `Game::apply_finish_action` | L124-137 | `fn apply_finish_action(&mut self) -> Result<(), String>` | 存在在途转介/返床转介/留观方案时拒绝提前离岗，否则 `finish(true)` | `apply` |
| `Game::apply_patient_action` | L139-184 | `fn apply_patient_action(&mut self, kind: &str, a: &V) -> Result<(), String>` | 先结算当前到期危重死亡（直接 `Ok`）；校验 `patient_action_block`；处理 `insight` 或经 `OrderKind::canonicalize` + `validate_order_choices` 后调 `clinical()`；`diagnosis` 成功后记录 `variants` | `apply` |

#### `engine/src/catalog.rs`（449 行，模块：静态目录）
- **类型与静态缓存**：`Specialty` (L62-70, 每科 `OnceLock` 缓存 `cases/drugs/exams/checks`)、`CaseCatalog { rows, legacy_slots }` + `CASE_CATALOG` (L135-161)、`macro_rules! catalog_list!` (L34-40) 展开生成的 9 个 `pub(crate) fn`：`devices`, `departments`, `surgeries`, `abbreviations`, `drugs`, `drug_rules`, `general_drugs`, `general_cases`, `all_surgeries`。

| 符号 (`engine/src/catalog.rs`) | 行号 | 签名 | 作用 / 不变量 | 主要调用者 |
| --- | --- | --- | --- | --- |
| `catalogs_data` / `drugs_data` / `exams_data` / `general` / `simulated_lab_data` | L4-24, 49-54, 381-387 | `fn ...() -> &'static V` | 私有 `LazyLock` JSON 解析器 | `catalog.rs` 内部 |
| `cases` | L27-32 | `pub(crate) fn cases() -> &'static Vec<V>` | 精神科病例数组 | `catalog.rs`, `options.rs`, `shift/arrivals.rs`, 测试 |
| `Specialty::{cases,drugs,exams,checks}` | L72-97 | `fn ...(&self) -> &...` | 懒解析专科 JSON；`checks()` 展平分组并统计推荐频次 | `catalog.rs` |
| `specialties` / `specialty` / `has_specialty` | L99-116 | 专科注册查找与判定 | 判断病例科室是否为已升级非主科室 | `catalog.rs`, `options.rs`, `clinical/{eligibility,surgery}` |
| `prescribing_catalog` / `canonical_drug_id` / `specialty_rules` | L118-133 | 专科药库、`"epoetin_alpha"=>"epoetin"` 归一、专科用药规则迭代器 | 消除重复药 ID | `catalog.rs`, `options.rs`, `regimens.rs`, `clinical/feedback` |
| `all_cases` / `legacy_case_index` / `playable` | L163-169, 199-202 | 按 `case-index.json` 索引全部病例、旧槽映射、可玩科室判定 | `CASE_CATALOG` 校验 1:1 双射 | `lib.rs`, `action.rs`, `save.rs`, `options.rs`, `shift/*` |
| `all_drugs` / `display_drugs` | L204-244 | 去重合并全药库；`display_drugs()` 附加 `prescribingLabels[dept]` | 局部显示名不污染全局名 | `regimens.rs`, `options.rs:render_state` |
| `surgery_plan` / `surgery_choices` | L246-281 | 查病例手术方案与可选术式（专科无方案返回空） | 防止无指征专科开放手术 | `options.rs`, `clinical/{rescue,surgery}` |
| `checks_for` / `checks` | L283-306, 332-380 | 按科室获取带频次和分类的检查目录 | 精神科保留量表/精神检查分组 | `options.rs`, `clinical/services` |
| `workup_results` / `is_recommended_exam` / `is_standardized_scale` / `counts_as_workup` | L308-330 | 查可选检查回报、推荐检查、6 项标准量表、是否计入额外排查 | 专科合成覆盖不计入额外排查 | `options.rs`, `clinical/{assessment,diagnosis,services}`, `shift/monitoring` |
| `lab_alias` / `exam_result` | L389-441 | 化验别名 (`renal/bun` 等) 与只读检查回报解析（含 `simulated-labs.json` 补全与修订） | 只读展示，不参与计分 | `clinical/services.rs` |
| `ids` | L442-449 | `pub(crate) fn ids(c: &V, key: &str) -> Vec<String>` | 提取 JSON 字符串数组 | 全引擎 |

#### `engine/src/options.rs`（488 行，模块：选项投影与视图）
- **类型**：`pub(crate) enum OrderKind { Diagnosis, Drug, Device, Exam, Surgery }` (L13-15，含 `from_action` L18-27 与 `canonicalize` L28-38)；`struct OrderProjection` (L44-53，含 `rows` L55-63 与 `into_view` L64-67)。
- **完整符号名**：`Game::project_order_choices`（`engine/src/options.rs:L74-L350`，`fn project_order_choices(&self, p: &Patient) -> OrderProjection`）
  - **主要作用**：单源生成诊断（按难度截断 3/4/5 项并确定性乱序）、药品（专科药库或精神科常用/全库分组，教程单方案提示）、器械、手术（按 `baseCaseId` 旋转）、检查（带 `exam_minutes`/`dueAt`/`countsAsWorkup`）及直觉技能高亮和 `treatment` 资格元数据。
  - **调用者**：`validate_order_choices` (L352-366)、`options` (L368-444)。
  - **直接调用**：`Patient::option_seed_name_bytes`, `drug_block_reason`, `prescribing_catalog`, `canonical_drug_id`, `primary_plans`, `scored_plans`, `restricted_drug`, `surgery_choices`, `checks_for`, `skills::highlight`, `missing_labels`, `missing_codes`。
  - **对应测试**：`tests/wasm/engine-action-eligibility.cjs`, `engine/src/clinical/eligibility_tests.rs`, `engine/src/tests.rs`。

| 符号 (`engine/src/options.rs`) | 行号 | 签名 | 作用 | 调用者 |
| --- | --- | --- | --- | --- |
| `choice` | L5-7 | `fn choice(row: &V, hint: bool) -> V` | 构造 `{id, displayName, hint, description}` | `project_order_choices` |
| `Game::validate_order_choices` | L352-366 | `pub(crate) fn validate_order_choices(&self, p, kind, choices) -> Result<(), String>` | 复用 `project_order_choices` 拦截 `drug_block_reason` 与重复/不可用 ID | `action.rs:apply_patient_action` |
| `Game::options` | L368-444 | `pub(crate) fn options(&self, p: &Patient) -> V` | 组装订单选项 + `interviewMinutes` + `care/careFallback` + `reassessment` + `wardPlan` | `render_state`, `web.rs` |
| `Game::view` / `Game::render_state` | L445-487 | `pub fn view(&self) -> V` / `pub(crate) fn render_state(&self, include_catalogs: bool) -> V` | 序列化 `Game` 并附加计算字段（容量、连击、医生效果、技能价、失败原因、可选静态目录、全员 `options`、3 条 `tips`） | `web.rs`, 测试 |

#### `engine/src/regimens.rs`（296 行）、`skills.rs`（133 行）、`save.rs`（65 行）、`doctor.rs`（49 行）、`doctor/{activity,ledger}.rs`（62 / 198 行）
- **类型与常量**：
  - `regimens.rs`：`Evidence` (L7-10), `TrialOutcome` (L14-17), `Trial` (L21-25), `Rule` (L29-43), `ScoredPlan { drugs, penalty, tier }` (L109-113)。
  - `skills.rs`：`COSTS = [60,140,240,600,720,840,960,1080,1200,1320]` (L3), `INTUITION_CHANCE = [60,70,80,85,90]` (L5), `INTUITION_MAX = 5` (L6), `Skills { insight, intuition, proficiency }` (L10-14)。
  - `save.rs`：`INDEX_VERSION = 1` (L3)。
  - `doctor.rs`：`UNSUPPORTED_ORDER_STRESS = 10` (L3), `UNSUPPORTED_ORDER_FINE = 12` (L4), `Entry` (L7-13), `Doctor` (L17-25, Default L27-39: `10/100/90/75`), `Activity { Work, Standby, Diagnosis{correct}, Reconfirm }` (L41-46)。

| 符号 | 文件及行号 | 签名 / 核心逻辑 | 调用者 |
| --- | --- | --- | --- |
| `Rule::supports_case` | `regimens.rs:L46-87` | 校验审定规则元数据、合法无毒药 ID 及 `formalChart` 中 `>= line-1` 个不同试治证据摘录 | `supported_rules`, 单测 |
| `rules` / `known_drugs` / `declared_rules` / `supported_rules` / `rule_ready` | `regimens.rs:L90-106,135-141,157-168` | 规则缓存、已知药集合与就绪判定 (`medication_ready && correct==Some(true) && diagnosis==rule.diagnosis_id`) | `regimens.rs` 内部 |
| `requires_review` / `single_selection` / `medication_note` / `restricted_drug` / `has_medication_route` | `regimens.rs:L115-133,143-155` | 用药审核/单多选模式/说明、受限药判定、是否存在用药路由 | `options.rs`, `clinical/*`, `shift/patient_transition` |
| `primary_plans` / `scored_plans` | `regimens.rs:L172-261` | 计算 UI 主方案与计分方案集合（`first_line(0)`, `effective(0)`, `secondary(10)`，自动排除受限/干扰药；`replace_legacy` 绑定正确诊断） | `options.rs`, `clinical/{orders,feedback,rescue,assessment}` |
| `Skills::valid` / `Game::upgrade` / `Game::use_insight` | `skills.rs:L17-64` | 校验技能上限；扣金币升级并记账；洞察摘录 1/2/3 条未回报推荐检查 ID 到 `p.clues` | `lib.rs`, `action.rs` |
| `Game::exam_minutes` / `ids_of_unreported` / `highlight` | `skills.rs:L66-133` | 一次取整计算检查耗时；枚举未回报检查；直觉按确定性种子高亮 1 目标 + `(6-level)` 干扰项（仅剩有效项时不高亮） | `options.rs`, `clinical/services`, `use_insight` |
| `old_slot` / `migrate_cases` / `Game::load` / `Game::load_with_migration` | `save.rs:L5-64` | 无版本旧存档一次性映射 `patients/collection/recent_cases/variants` 到 `INDEX_VERSION=1` 并调 `validate_save` | `web.rs:restore`, 测试 |
| `Doctor::{exhausted,time_tenths,income_tenths,effects,adjust,elapse,night_fatigue}` | `doctor/activity.rs:L5-61` | 四维钳位 `0..100`、压力 `>=100` 精疲力竭、精力→耗时(8..12)、士气→收益(8..12)、专注→遮罩(0/15/30/45)、每 5 分工作/待命与每 10 分夜班疲劳 | `options.rs`, `skills.rs`, `shift/*`, `doctor/ledger` |
| `Doctor::{clear_ledger,record_flat,record,exam,success,excess,worsening,unsupported_order,surgery,settle_discharge}` | `doctor/ledger.rs:L6-197` | 唯一金币与账本写入者：`record` 正数按 `income_tenths` 累计 `reward_tenths`，`record_flat` 原值；金币非负钳位；结诊 5 档奖惩与误诊处罚 | `clinical/*`, `skills.rs`, `shift.rs` |

---

### 8.2 Rust 临床子系统 (`engine/src/clinical/`)

#### `engine/src/clinical.rs`（114 行）
- **常量/枚举**：`UNPLANNED_REFERRAL`, `WARD_DRUG_REDIRECT`, `UNPLANNED_OBSERVATION` (L31-33)；`enum ClinicalEffect { Immediate, Advance(i32) }` (L41-44)。
- **完整符号名**：`Game::clinical`（`engine/src/clinical.rs:L54-L86`，`pub(super) fn clinical(&mut self, i: usize, kind: &str, choices: Vec<String>) -> Result<(), String>`）
  - **主要作用**：全部 16 类患者临床命令总调度，按 `wardPlan` 区分普通/留观路由，并保证返回 `Advance(cost)` 时恰好推进一次 `self.advance(cost, false)`。
  - **调用者**：`action.rs::apply_patient_action`、Rust 测试。
  - **直接调用**：`interview`, `open_referral`, `reassess`, `physical_exam`, `examine`, `confirm_diagnosis`, `ordinary_consult`, `start_ward_plan`, `ward_monitor_or_consult`, `submit_orders`, `schedule_surgery`, `admit_patient`, `transfer_patient`, `discharge(i, true)`, `advance`。
  - **辅助函数**：`number(&V) -> i32` (L34-36)、`single_choice(&[String]) -> Result<&str, String>` (L46-51)。

#### `engine/src/clinical/eligibility.rs`（338 行，资格单一事实源）
- **类型**：`RequirementCode` (10 变体, L7-35)、`Requirement { code, label }` (L41-48)、`DrugBlockReason` (8 变体 + `code()` + `order_error()`, L59-91)、`PatientActionBlock` (6 变体 + `message()`, L97-115)。

| 符号 (`eligibility.rs`) | 行号 | 签名 | 核心判定规则 | 主要调用者 |
| --- | --- | --- | --- | --- |
| `missing_labels` / `missing_codes` | L51-56 | `(&[Requirement]) -> Vec<&'static str>` | 提取有序中文文案与稳定缺项码 | `options.rs`, `services.rs` |
| `Game::patient_action_block` | L119-149 | `(&self, i, p, kind) -> Option<PatientActionBlock>` | 按序拦截：`referring` → `examining` → 非 `active`/在术 → `ward_plan_due_at>0` → 抢救超时 `end+60` 非续诊（放行可解阻续诊的 `discharge`）→ 续诊加班禁止无关新检查/转介 | `action.rs` |
| `Patient::medication_ready` / `medication_requirements` / `medication_missing` | L155-178 | 审定用药要求正确诊断+问诊，普通用药要求已诊断 | `regimens.rs`, `options.rs`, `orders.rs`, `rescue.rs` |
| `Patient::drug_block_reason` | L181-204 | 顺序判定：`Inactive`→`Surgery`→`WardInProgress`→`WardPlan/Completed`→`Completed`→`NoRoute`→`Prerequisites`→`None` | `options.rs`, `orders.rs` |
| `Patient::referral_missing_requirements` / `Patient::reassessment_missing_requirements` / `Patient::reassessment_requirements` / `Patient::ward_plan_missing_requirements` / `Patient::ward_plan_requirements` | L208-290 | 计算专科转介、复评（含病例自定义 `examPrompt` + 稳定 `ReassessmentExam` 码）及留观方案有序缺项 | `options.rs`, `services.rs`, `ward.rs` |
| `Patient::is_returning` / `awaits_followthrough` / `can_carry` / `ward_monitor_ready` / `ward_plan_complete` | L291-337 | 返床态、续诊态、跨班交接资格（在术或待复评）、留观首诊监护就绪与留观方案完成判定 | `shift/*`, `lib.rs`, `assessment.rs`, `ward.rs` |

#### `engine/src/clinical/orders.rs`（488 行）与 `rescue.rs`（144 行）
- **类型 (`orders.rs`)**：`OrderAssessment { Waiting, Submitted(AssessedOrder) }` (L15-18), `AssessedOrder` (L20-27), `OrderStage { MonitoringOnly, Complete, Partial, Incorrect }` (L29-34), `CompleteOrder` (L36-44)。
- **常量 (`rescue.rs`)**：`RESCUE_EXTENSION_MINUTES = 10` (L6), `OVERLAPPING_HELL_RESCUE_MINUTES = 20` (L7), `OVERLAPPING_REVIEW_RESCUE_MINUTES = 25` (L8)。
- **完整符号名**：`orders::assess_orders`（`L46-L128`）& `Game::apply_order_assessment`（`L223-L381`）
  - **主要作用**：纯只读分类已提交的药/械医嘱（等待另一模块 / 仅监护阶段 / 完整命中 / 干净部分子集 / 错误医嘱），再由 `apply_order_assessment` 原子写入病情稳控、得分、首错宽容（`easy|normal` 首次 `complexity -4, countdown -5`）、恶化处罚（`-12, -20`）、`doctor.ledger` 记账、`reward_treatment` 与纠错反馈。
  - **调用者**：`submit_orders` (L165-214) → `evaluate_orders` (L216-221)。
  - **不变量**：`submit_orders` 必须在 `evaluate_orders` **之前**捕获 `overlap_extension` 与 `qualifies_rescue_extension`，结算后若仍处于活跃危重窗口再执行 `grant_rescue_extension`。
- **其余符号**：`orders::harmful` (L5-10)、`Patient::reuse_preconversion_monitoring` (L133-160)；`rescue.rs`: `active_rescue_window` (L10-12), `qualifies_rescue_extension` (L14-16), `clean_rescue_module` (L18-68), `forced_joint_route` (L72-85), `runnable_rescue_window` (L87-89), `still_has_earned_first_module` (L93-101), `Game::overlap_extension` (L104-130), `Game::grant_rescue_extension` (L132-143)。

#### `engine/src/clinical/{assessment,device_requirements,diagnosis,discharge,disposition,feedback,rewards,services,surgery,ward}.rs`

| 文件 | 符号及行号 | 核心作用与不变量 | 主要调用者 |
| --- | --- | --- | --- |
| `assessment.rs` | `Patient::treatment_complete` (L6-12), `ImprovedPoints` (L17-22), `improved_points` (L24-38), `treatment_score` (L40-138), `FREE_WORKUP_EXAMS=2` (L140), `workup_count` (L142-149), `workup_penalty` (L151-153), `completeness` (L156-159, test), `assessment` (L162-282), `unstable_face` (L284-286) | 纯只读评分：治疗 0..45（`first_treatment_credit` 优先）、检查 0..20（额外排查免 2 项、超额每项 -2 上限 -10）、诊断 25、查体 10（精神科满分 90 其余 100）；生成 `breakdown/penalties/scoreDelta`。 | `discharge`, `orders`, `rewards`, `services`, `ward` |
| `device_requirements.rs` | `DeviceMatch` (L7-11), `match_devices` (L13-38) | 两遍匹配：精确 ID 优先占槽，再按 `deviceAlternatives` 单次消费匹配。 | `assessment`, `eligibility`, `feedback`, `orders`, `ward` |
| `diagnosis.rs` | `diagnosis` (L5-10), `Game::interview` (L14-25, `Advance(5)`), `Game::physical_exam` (L27-45, 防重复领查体费, `Advance(10)`), `Game::confirm_diagnosis` (L47-117, 撤销旧班次诊断统计、改诊清未完成医嘱、首正 +15 金币与连击、`advance_for(5)` 返回 `Immediate`), `Game::ordinary_consult` (L119-164, 正确跨科会诊稳控危重, `Advance(20/25)`) | 诊断改判不刷分；普通会诊需正确诊断且对口科室。 | `clinical.rs`, `assessment`, `discharge`, `rescue` |
| `discharge.rs` | `Game::discharge` (L6-156), `create_monitor` (L159-216), `Game::monitor_triggered` (L219-284) | 结诊结算（重复出院扣前次差值且不重算经济压力）、写入 `receipt` 并与同刻返床引起的评级变化同步；5 分钟风险监测单次掷骰（上限 60%）。 | `clinical.rs`, `disposition.rs`, `shift/monitoring.rs` |
| `disposition.rs` | `Game::admit_patient` (L6-41, 收治或加急腾床 `discharge(j,false)`, `Advance(15)`), `Game::transfer_patient` (L43-52, `Advance(15)`) | `expedite` 保留腾出床位不被普通候诊抢占。 | `clinical.rs` |
| `feedback.rs` | `clear_feedback` (L9-13), `resolve_postoperative_instability` (L17-23), `emit_clinical_feedback` (L28-43), `corrective` (L45-47), `order_warnings` (L53-65), `incomplete_order_clue` (L69-142), `device_stage_feedback` (L145-160), `no_drug_feedback` (L162-164), `device_only_feedback` (L166-171), `completed_treatment_feedback` (L173-188), `retained_credit_label` (L190-193), `credited_episode_status` (L195-213) | 仅按匹配 `ClinicalFeedbackKind` 清除反馈；非提示局绝不泄露缺失药/械名；提示局只提示单一兼容方案。 | `assessment`, `diagnosis`, `orders`, `rewards`, `services`, `surgery`, `ward` |
| `rewards.rs` | `UNSUPPORTED_ORDER_POINTS=25` (L5), `MatchedPlanKind` (L8-11), `TreatmentReward` (L14-22), `Patient::reopen_credited_treatment` (L26-49), `Game::streak_hit` (L53-71, 每 3 连击 +20 金币/压力 -8/士气 +5), `Game::reward_treatment` (L73-90, 有 `first_treatment_credit` 仅扣 `excess`), `Game::reject_unsupported_order` (L92-103) | 首次治疗信用不可变；无指征医嘱扣 25 分、12 金币、+10 压力。 | `orders`, `services`, `ward`, `surgery`, `shift/monitoring` |
| `services.rs` | `Game::open_referral` (L6-37), `Game::leave_for_service` (L40-51), `Game::settle_referral` (L53-99), `Game::examine` (L101-129), `Game::settle_exams` (L131-200), `completed_exam_report` (L207-220) | 离床释放床位且零耗时；检查/转介到期归队进入 `waiting` 返床队列；`completed_exam_report` 将未出值占位改写为「已回报无值」。 | `clinical.rs`, `shift/timeline.rs` |
| `surgery.rs` | `Game::schedule_surgery` (L6-33, 10 分钟准备 + `advance(10,false)` 返回 `Immediate`), `Game::settle_surgery` (L35-139) | 三分支：`redundant` / `success`（抵消本班 `shift_wrong_surgeries`、可解救术后复发） / `wrong|unindicated`（复发重开信用、危重缩短倒计时且永不延长）。 | `clinical.rs`, `shift/timeline.rs` |
| `ward.rs` | `Patient::ward_penalize` (L6-8, 上限 30), `Game::reassess` (L12-52), `Game::start_ward_plan` (L54-95), `Game::ward_monitor_or_consult` (L97-173), `Game::settle_ward_plan` (L175-239) | 留观方案保留病房床位；仅单药计 `medication` 分、多药判 0 并罚分；留观会诊为建议性且可重访不稳控。 | `clinical.rs`, `shift/timeline.rs` |

---

### 8.3 Rust 班次与时间线子系统 (`engine/src/shift/`)

#### `engine/src/shift/timeline.rs`（462 行，时间线中枢）
- **枚举**：`enum Event { Handoff, Arrival, SurgeryReady(usize), Surgery(usize), WardPlan(usize), Exams(usize), Referral(usize), Followup(usize), Monitor(usize), PressureCheckpoint }` (L7-18) 及 `Event::priority(&self) -> u8` (L21-27: `Handoff=>0`, `Exams|Referral=>1`, `_=>2`)。
- **完整符号名**：`Game::process_events`（`L71-L222`）& `Game::advance_elapsed_minutes`（`L270-L358`）& `Game::advance_to`（`L399-L460`）
  - **主要作用**：全引擎唯一时间推进主循环。`advance_to` 钳位目标时刻、施加即刻诊断消耗、派发 `process_events`、处理高难待命额外到诊、候诊久候离院及交班/加班转换；`process_events` 按事件边界调用 `advance_elapsed_minutes` 逐分钟推进（医生每 5 分工作/待命、每 10 分夜班疲劳、患者顺序恶化与倒计时、同刻死亡立即检查失败并可在 `< end` 时腾床），随后在同一时间戳按优先级 `0 → 1 → assign_boundary_waiters 返床屏障 → 2` 结算事件。
  - **调用者**：`advance` (L360-367)、`advance_for` (L395-397)、`standby_until_event` (L389-393)。
  - **辅助符号**：`initial_timeline_events` (L31-69)、`expire_current_critical_deadlines` (L226-253)、`advance_patients_to` (L258-262, test)、`advance_patients_to_inner` (L266-268)、`cancel_preparations_on_failure` (L369-375)、`check_stress` (L377-384)。

#### 其余 `engine/src/shift/*.rs` 文件

| 文件 | 符号及行号 | 核心作用与不变量 | 主要调用者 |
| --- | --- | --- | --- |
| `shift.rs` (242 行) | `night` (L12-14), `start_shift` (L15-17), `continue_shift` (L19-29), `open_shift` (L31-132), `rescuing` (L134-138), `register_exam_followthrough` (L140-160), `finish_empty_overtime` (L165-207), `finish` (L209-228) | 班次开关、跨班在术/待复评交接（写入 `CriticalHandoff`）、双轨独立加班结算（`overtime` 60 分上限 / `exam_overtime` 续诊）、闯关解锁与无尽纪录更新。 | `lib.rs`, `action.rs`, `timeline.rs`, `clinical/{discharge,services}` |
| `arrivals.rs` (227 行) | `random_name` (L6-20), `arrival_weight` (L22-45), `arrival_totals` (L47-56), `normal_critical_scale` (L58-70), `schedule_arrival` (L73-81), `occupied_critical_slots` (L83-88), `remaining_critical_slots` (L90-93), `critical_slot_free` (L95-97), `pressure_shift` (L99-102), `critical_arrival` (L104-120), `arrival` (L122-178), `spawn` (L180-225) | 40–70 分钟到诊（白班避开 12:00–13:30 午休）、普通难度危重率归一化防扩库膨胀、压力班、病例实例化与年龄同步。 | `shift.rs`, `timeline.rs`, `monitoring.rs` |
| `monitoring.rs` (216 行) | `FOLLOWUP_MARKER` (L6), `numbered_followup` (L8-14), `next_followup_name` (L18-33), `Patient::option_seed_name_bytes` (L40-45), `scheduled_followup_due` (L47-50), `has_active_monitor` (L52-54), `monitor_checkpoint` (L57-65), `try_followup` (L69-79), `followup` (L81-119), `sync_monitor_to_clock` (L121-126), `tick_discharged` (L128-214) | 5 分钟恶化返院原病历重开（保留/冻结首治信用、清空本次已结算医嘱）；计划复诊生成新病历并规范化「（复诊）·第N次」命名同时保持选项乱序种子兼容。 | `timeline.rs`, `options.rs` |
| `patient_transition.rs` (179 行) | `CriticalWindows` (L7-10), `CriticalWindows::for_case` (L12-23), `Game::critical_windows` (L27-45), `record_patient_death` (L51-64), `begin_critical_episode` (L72-77), `cancel_surgery` (L79-84), `clear_pending_after_death` (L86-98), `progress_minute` (L103-162), `tick_countdown` (L166-178) | 危重倒计时（90/70/55/40 分，地狱审定双模块下限 55 分）；死亡幂等清理全部待办；同分钟转危重不扣当分钟倒计时；跨 ≤20 分发预警。 | `timeline.rs`, `arrivals.rs`, `monitoring.rs`, `clinical/surgery` |
| `placement.rs` (191 行) | `place` (L7-46), `outpatient_capacity` (L48-55), `free_slot_of_type_except` (L57-62), `free_slot_except` (L64-69), `free_slot` (L71-73), `unblocks_followthrough` (L77-83), `available_waiting_slot` (L85-87), `waiting_slot_except` (L89-100), `assign_available_waiters` (L103-112), `assign_waiting` (L114-150), `assign_boundary_waiters` (L152-168), `settle_waiting_departures` (L172-189) | 病房固定 6 床、门诊 9/4/6/2 床；返床队列 `(!is_returning(), due, i)` 优先于新候诊；久候 >30 分非返床轻症 18% 概率离院。 | `shift.rs`, `timeline.rs`, `arrivals.rs`, `monitoring.rs`, `clinical/*`, `options.rs` |
| `rating.rs` (97 行) | `raw_rating` (L6-31), `multiplier` (L33-40), `refresh_rating` (L42-51), `refresh_score` (L54-95) | 总容量负荷评级、溢出写入 `rating_clamp_offset` 消除隐藏缓冲、难度×提示(0.80)倍率、治疗覆盖率与死亡数双重星级封顶。 | `shift.rs`, `timeline.rs`, `action.rs`, `clinical/*` |
| `services.rs` (193 行) | `ServiceKind` (L7-13), `PendingService` (L16-20), `pending_services_until` (L26-46), `service_deadlines` (L52-57), `service_horizon` (L59-61), `has_pending_service` (L63-65), `prepare_service_handoff` (L70-87), `resume_service_handoff` (L90-103), `standby_horizon` (L110-132) | 枚举待办服务（检查按 `BTreeSet` 去重）、计算智能等待上界（无待办事件报错）、跨班绝对↔相对截止时间换算。 | `shift.rs`, `timeline.rs` |

---

### 8.4 Web 运行时、状态与功能 (`web/runtime/`, `web/state/`, `web/features/`)

#### `web/runtime/`（4 文件，经典全局脚本）
- **`web/runtime/storage.js`（78 行）**：
  - 常量：`CLINIC_SAVE_KEY = 'com.antares.clinic-in-session.web.demo-v1'` (L3)。
  - **`createBrowserSaveSession(key = CLINIC_SAVE_KEY)`** (L5-68)：闭包维护 `originalSave`, `saveBaseline`, `backupKey`, `saveError`，返回 `{readPrimary (L56-59), preserveOriginal (L60-63), persist (L34-53), resetError (L65), get error (L66)}`；内部 `backUpOriginal()` (L11-31) 去重写入 `.bak`；`persist(readNext)` 先执行 CAS（`localStorage.getItem(key) !== saveBaseline` 失败返回 `false`）再备份并 `setItem`（捕配额异常返回 `false`）。调用者：`createClinicEngine`。
  - **`withBrowserSaveLock(kind, run)`** (L70-78)：`kind === 'view'` 直接执行；其余通过 `navigator.locks.request('clinic-save', {mode:'exclusive'}, run)` 串行化，缺失 `navigator.locks` 时抛错（fail-closed）。调用者：`dispatchAction`。
- **`web/runtime/engine-host.js`（88 行）**：
  - **`createClinicEngine()`** (L3-88)：异步解压 `clinicWasmBytes()` 并实例化 WASM（注册 `random_bytes` L23-28、`persist` L29-31、`reply` L32-34；辅助 `read` L10-12、`write` L14-19），读取主存档并调用 `engine.restore()`（处理失败/迁移备份与一次性 `restoreWarning`），返回 **`dispatchAction(action)`** (L58-87)（校验 `isDutyDepartmentOpen`、加锁执行 `engine.action()`、首次 `view` 缓存 `catalogs` 并在非 `settings` 响应中 `Object.assign` 合并）。调用者：`web/runtime/bootstrap.js`。
- **`web/runtime/viewport.js`（70 行）**：
  - **`applyBrowserWindow({mode, resolution})`** (L2-13)：全屏切换或子窗口 `resizeTo`。调用者：`runtime/bootstrap.js`。
  - **`updateGameViewport()`** (L17-70, IIFE 返回 `schedule` L60-62)：监听 `visualViewport`/`window` 变化，内部 `toolbarOverlap` (L24-37) 与 `measure` (L38-59) 同步 `--visible-height/--visible-top/--covered-bottom/--ui-zoom/--toolbar-top/--toolbar-bottom` 及 `.keyboard-open`。调用者：`runtime/bootstrap.js`, `ui/hud-events.js`。
- **`web/runtime/bootstrap.js`（24 行）**：
  - `DUTY_DEPARTMENT_LOCK = null` (L3)、`isDutyDepartmentOpen(id)` (L4-6)、IIFE (L9-24) 暴露 `window.__TAURI__.core.invoke(command, args)` 路由 `'action'` / `'apply_window'` / `'apply_zoom'`。

#### `web/state/`（5 文件，经典全局脚本）
- **`web/state/view-state.js`（121 行）**：
  - 全局状态：`snapshot`, `DRUGS`, `DEVICES`, `DEPARTMENTS`, `SURGERIES`, `ABBREV_TIPS`, `gameState`。
  - **`syncView(view)`** (L95-121)：更新快照与 5 个目录全局变量，映射 `patients`（调 `patientView` L63-93 → `visitStageLabel` L24-61），刷新 `waitingQueue`/`overtimeActive`/`activeRunSnapshot`/`encyclopedia`（调 `buildEncyclopediaCollection`），并清理失效 `selectedPatientId`。调用者：`action-controller.js`, `preferences.js`, `session-flow.js`, `screen-navigation.js`。
  - 辅助：`getCaseById` (L10-12)、`displayOrders` (L14-16)、`surgeryPresentation` (L18-20)。
- **`web/state/preferences.js`（88 行）**：
  - **`loadPreferences()`** (L2-17)、**`applyGlobalScale(percent)`** (L20-35)、**`applyWindowSettings()`** (L37-42)、**`applyConfirmedSettings(view, action)`** (L45-70)、**`settingsFormValues()`** (L76-78)、**`saveSettings(patch)`** (L80-88)。通过 `pendingSettings` 数组隔离表单草稿，失败自动回滚。
- **`web/state/session-flow.js`（66 行）**：
  - **`resetPanels()`** (L2-9)、**`startShift({openTutorial})`** (L11-31，进行中班次覆盖二次确认)、**`canResumeActiveRun()`** (L33-35)、**`resumeActiveRun({openTutorial})`** (L37-66，自动结束教程标志、恢复最后 3 条通知)。
- **`web/state/action-controller.js`（217 行）**：
  - **完整符号名**：`dispatch`（`web/state/action-controller.js:L121-L212`，`function dispatch(action, openTutorial = false)`）
    - **主要作用**：全前端唯一引擎动作派发器；通过 `sequence` 串行链与 `busy` 门闩（`settings`/`tutorial` 绕过 `busy` 但仍串行）防止竞态，管理加载进度遮罩、通知批发布、错诊/错治音效、教程完成钩子及失败弹窗/冷启动致命错误兜底。
    - **调用者**：`state/bootstrap.js`, `preferences.js`, `session-flow.js`, `skills.js`, `hud-events.js`, `settings-panel.js`, `tutorial.js`, `clinical()` (L64-66), `setTutorial()` (L215-217)。
  - 其余符号：`publishNotices(entries, action)` (L2-55，按 `noticeUrgency` 择一播放最高优先级音效并处理出院回执)、`newNotices` (L58-62，当前无静态调用者)、`loadingState` (L68-72)、`setLoadingProgress` (L73-83)、`showLoadingOverlay` (L84-93)、`hideLoadingOverlay` (L94-117)。
- **`web/state/bootstrap.js`（35 行）**：
  - 末位加载：立即调用 `dispatch({kind:'view'})` (L2)，注册全局 `click` (L4-8，关闭缩写气泡) 与 `keydown` (L9-35，Esc 关弹窗/气泡 + Tab 模态焦点陷阱)。

#### `web/features/`（4 文件，经典全局脚本）

| 文件 | 常量 / 状态 | 全部函数与方法（含行号） | 核心职责与调用者 |
| --- | --- | --- | --- |
| `web/features/audio.js` (849 行) | `CHIPTUNE_NOTE_FREQ` (L2-9), `CHIPTUNE_SCENES` (L14-143), `LEGACY_MUSIC_VOLUME_PERCENT` (L145-149), `MUSIC_VOLUME_MAP` (L190-194, 遗留未用), `audioEngine` (L196-820) | 顶层：`normalizeVolumePercent` (L151-158), `syncNormalizedAudioSettings` (L160-188)。`audioEngine` 方法：`ensure` (L211-268), `getMasterVolumePercent`/`setMasterVolume` (L270-287), `getSfxVolumePercent`/`getSfxScale`/`setSfxVolume` (L289-301,354-358), `tone`/`button`/`selectOption`/`playPositiveTick`/`playStreakFanfare`/`playSfxPreview`/`notification` (L303-377), `computeMusicScene` (L379-393), `isModalOrTutorialOpen` (L395-403), `getMusicVolumePercent`/`getVolumeScale` (L405-416), `applyBusAtmosphere` (L418-449), `playTransitionStinger` (L451-480), `scheduleChipVoice`/`scheduleChipPerc`/`scheduleDeckStep`/`tickScheduler` (L482-587), `crossfadeToScene` (L589-656), `syncMusicState` (L658-674), `triggerErrorMusic`/`clearErrorMusic` (L676-706), `startMusic`/`stopMusic`/`setMusicVolume`/`toggleMusicMute` (L708-793), `handleVisibilityChange` (L795-819) + 全局 `pointerdown`/`keydown`/`click`/`visibilitychange` 监听 (L822-847) | 4 场景双轨 8-bit 音乐（45ms 调度、节拍对齐淡入淡出、弹窗闪避）+ 按钮/通知/连击 SFX。调用者：`preferences.js`, `action-controller.js`, `notifications.js`, `ui/*`, DOM 事件。 |
| `web/features/encyclopedia.js` (318 行) | `encyclopediaCatalog` (L2), `drugReferenceIndex` (L131), `encyclopediaScreens` (`WeakMap`, L258) | `getEncyclopediaCatalog` (L4-12), `sameEncyclopediaRows` (L14-16), `buildEncyclopediaCollection` (L18-48), `getCaseForEncyclopediaEntry` (L50-53), `groupEncyclopediaEntries` (L55-66), `getVariantLabel` (L68-72), `openEncyclopediaEntry` (L74-123, 内含 `renderEntry` L80-112), `drugReferenceText` (L125-128), `normalizeDrugReference` (L130), `getDrugReferencePage` (L132-154), `renderDrugReferenceRows` (L156-175), `openDrugReference` (L177-256), `renderEncyclopediaScreen` (L259-318) | 引用缓存病例图鉴投影与 DOM 复用、变体详情弹窗、NFKC 搜索+12 条/页药品资料库。调用者：`view-state.js`, `screen-navigation.js`。 |
| `web/features/notifications.js` (728 行) | `notifDismissTimers` (`Map`, L2), `notifDismissingIds` (`Set`, L3) | `noticeUrgency` (L8-14), `orderNotifications` (L18-20), `getNotifAutoDismissMs` (L22-30), `clearNotifDismissTimer`/`pauseNotifDismiss`/`resumeNotifDismiss` (L32-57), `pushNotification` (L59-92), `scheduleNotifDismiss` (L94-123), `dismissNotification` (L125-142), `applyNotifDragVisual` (L144-166), `attachNotifSwipeGesture` (L168-427, 内含 `snapBackWithRubberBand` L221-280, `flingDismiss` L282-322), `renderNotifications` (L429-570), `handleNotifClick` (L572-634), `markNoticeRead`/`getUnreadNoticeCount`/`updateMsgboxBadge` (L636-660), `openMessageBoxModal` (L662-728) | 优先级通知栈（上限 6 条、死亡/危重保活）、弹簧物理滑动关闭、点击路由与消息箱。调用者：`action-controller.js`, `session-flow.js`, `hud.js`, `hud-events.js`, `tutorial.js`。 |
| `web/features/skills.js` (87 行) | — | `chartText` (L2-18, LCG 确定性病历遮罩), `insightBlock` (L20-36), `skillEffect` (L38-42), `openSkillsModal` (L44-80), `intuitionNote` (L82-87) | 专注不足病历遮罩、洞察摘录块、直觉提示横幅与技能升级弹窗。调用者：`action-controller.js`, `dialogs.js`, `patient-details.js`, `presentation.js`。 |

---

### 8.5 Web UI 界面层 (`web/ui/`)

本组共 19 个文件。

| 文件 | 常量 / 状态 | 全部函数（含行号） | 职责与核心调用链 |
| --- | --- | --- | --- |
| `i18n.js` (186 行) | `I18N_MESSAGES` (L2-161) | `currentLanguage` (L163-166), `t` (L168-171), `applyLanguagePreference` (L173-177), `surgeryStageName` (L179-181), `surgeryStageTiming` (L183-186) | 中英部分字典（回退 `zh-CN`）与手术阶段文案。被全 `ui/*` 与 `preferences.js` 调用。 |
| `presentation.js` (797 行) | `DIAGNOSIS_COMMENTARY` (L9-12), `CHART_PHYSICIANS` (L588-591), `LAB_MEANINGS` (L712-742), `LAB_SIGN` (L744), `PATIENT_LINES` (L781-786) | 核心：`medicationNavigation` (L407-452), `formatTreatmentFeedback` (L481-544), `renderPatientChart` (L603-683), `renderLabResult` (L745-773), `openCompletenessDetailModal` (L325-375), `openFullChart` (L685-704), `selectPatient` (L249-259)。辅助：`stripCaseNotes` (L2-7), `diagnosisDisplayText` (L14-21), `getDeptName`/`getDeptShortName` (L23-31), `getDifficultyMultiplier`/`getDifficultyName` (L33-40), `formatTime` (L42-47), `getDisplayFace` (L49-57), `getSlotLabel` (L59-66), `getDeptPrimaryName` (L68-76), `isDeferredCareCase` (L78-81), `getSelectedPrescriptionDiagnosis` (L83-85), `escapeHtml` (L87-94), `prefersReducedMotion`/`applyStaggerEntrance`/`applyMotionPreference` (L96-116), `drugDisplayName`/`displayDrugOrders`/`deviceRequirementNames`/`getCorrectTreatmentText`/`getCorrectDiagnosisText`/`getSurgeryById` (L120-167), `renderFace` (L169-230), `updateShiftRatingDisplay` (L231-242), `getSelectablePatient`/`getSelectedPatient`/`getPatientBySlot` (L245-267), `signedPoints`/`receiptSummary`/`renderDischargeReceipt` (L269-293), `renderDiagnosisReview`/`renderCaseAnswer`/`renderMedicationReviewNote` (L296-323,474-479), `syncDemographicsAge`/`syncLeadingAge` (L377-387), `effectivePatientOrders` (L389-400), `currentReferralMonitoring` (L402-404), `medicationStatusText`/`formatPendingOrderNote` (L454-472), `renderVisitSupplement` (L546-586), `chartPhysician` (L593-601), `plainLabGuideEnabled`/`renderLabRow` (L707-710,775-779), `patientReaction` (L788-797) | 前端核心纯展示/格式化/导航/完整病历/检验通俗解读库。绝不派发临床动作或泄露未结算答案。 |
| `dialogs.js` (934 行) | — | 模态壳：`showModal` (L1-33), `showModalHTML` (L35-47), `closeModal` (L49-62), `isClinicalHintActive` (L64-70), `closeAbbrevPopover` (L72-75)。临床弹窗：`openExamModal` (L120-195), `openDiagnosisModal` (L197-245), `openSurgeryModal` (L265-359), `openConsultModal` (L361-396), `openDrugModal` (L435-553), `openDeviceModal` (L555-629), `showUrgentWardVacate` (L636-671), `handleTransfer` (L673-713), `openDoctorModal` (L715-758), `openWardPlanModal` (L760-822), `openCareReferralModal` (L840-885), `openReassessmentModal` (L887-934)。辅助：`normalizeExamText`/`matchesExam`/`getExamGroups` (L77-118), `updateConsultButtonState` (L247-259), `getSurgeryEligibility` (L261-263), `renderSelectionCheckMarkup`/`triggerOptionSelectMotion`/`updateConfirmCountButton` (L398-433), `canVacateWard` (L631-634), `renderWardPlanResult`/`observationPendingText` (L824-838) | 所有临床操作弹窗；全部提交经 `clinical(p, kind, choices)` 交由引擎复校。 |
| `clinical-workflow.js` (100 行) | `REQUIREMENT_CODE` (L4-15, 10 稳定码) | `clinicalRequirements` (L17-26), `clinicalWorkflowView` (L28-68), `clinicalConsultView` (L73-85), `clinicalSurgeryView` (L90-100) | 纯只读前端资格投影，严禁按中文文案反推资格。 |
| `workflow.js` (216 行) | `starRule` (L207) | `getPatientWorkflowGuidance` (L3-116), `buildPatientClinicalHintBanner` (L118-179), `buildWorkflowProgressHtml` (L181-205), `clinicalCorrection` (L211-216) | 临床进度条、提示局横幅与持久化纠错反馈条。 |
| `mobile-ui.js` (194 行) | `mobileUIState` (L2-9) | `isCompactViewport` (L11-15), `openMobileDrawerState` (L17-21), `resetMobileUIState` (L23-30), `closeMobileDrawer` (L32-85), `setMobileMoreMenuOpen` (L87-98), `attachDrawerDragGesture` (L100-184), `installMobileViewportListener` (L187-194) | `<=1023px` 患者抽屉与手势状态管理。 |
| `tutorial-content.js` (134 行) | `TUTORIAL_STEPS` (L12-99, 12 步) | `tutorialBullets` (L2-4), `cheapestSkill` (L6-10), `buildTutorialScoringHtml` (L102-134) | 教程步骤配置与计分提示卡。 |
| `tutorial-position.js` (219 行) | — | `resolveTutorialTargetElement` (L2-12), `positionTutorialElements` (L14-219) | 4 块挖孔遮罩、聚光灯与气泡防碰撞定位。 |
| `tutorial.js` (451 行) | `tutorialState` (L3-14) | `isTutorialTempHintActive` (L16-20), `clearTutorialTargetHighlight` (L22-27), `setTutorialLayerSuspended` (L29-37), `onTutorialModalClosed` (L39-43), `notifyTutorialAction` (L45-90), `ensureTutorialLayer` (L92-105), `closeTutorialOverlay` (L107-139), `tutorialStep` (L142-197), `tutorialActionComplete` (L199-215), `prepareTutorialTargetForStep` (L218-247), `renderTutorialStep` (L249-345), `openTutorialOverlay` (L347-403), `promptFirstTimeTutorial` (L405-439), `launchTutorialFromSettings` (L441-451) | 12 步交互式新手教程状态机；临时提示不触发 `used_hints`。 |
| `hud-queue.js` (96 行) | — | `buildHudQueueModel` (L3-30), `renderHudBeds` (L32-39), `renderHudQueue` (L41-55), `renderSlotCell` (L57-83), `placeExamQueue` (L86-96) | 床位与离床队列视图模型及 DOM 搬迁。 |
| `patient-details.js` (231 行) | — | `renderPatientDetails` (L3-131), `chartAction` (L133-141), `renderChartActions` (L143-152), `renderReassessmentResult` (L154-159), `markAbbreviations` (L161-189), `attachAbbrevTipListeners` (L191-195), `showAbbrevTip` (L197-230) | 患者病历与临床操作工作台渲染、医学缩写高亮与气泡。 |
| `hud-layout.js` (72 行) | — | `renderHudShell` (L3-72) | 纯 HTML 模板组装完整 HUD 壳。 |
| `hud-events.js` (146 行) | — | `bindHudBedActions` (L3-11), `bindHudDrawerEvents` (L13-42), `bindHudPatientActions` (L44-100), `bindHudSessionActions` (L102-146) | 绑定床位、抽屉、临床按钮、快捷导航、音乐静音、等待与离岗事件。 |
| `hud.js` (99 行) | — | `captureHudUiState` (L3-15), `restoreHudQueueState` (L17-23), `restoreHudPatientState` (L25-36), `buildHudPresentation` (L38-58), `renderGameHUD` (L60-86), `syncHudMusicButton` (L88-99) | HUD 渲染总编排，保持滚动位置与历史病历页签状态。 |
| `settings-panel.js` (303 行) | `activeSettingsTab` (L74) | `attachSettingsHorizontalScrollLock`, `buildSettingsItems`, `renderSettingsItem`, `renderSettingsPanelMarkup`, `bindSettingsPanel`, `openSettingsModal`, `refreshSettingsControls` | 4 页签（画面/音频/皮肤/语言与常规）设置弹窗渲染与 `saveSettings` 绑定（含患者表情皮肤切换、`aria-busy` 与重置存档二次确认）。 |
| `shift-review.js` (191 行) | — | `renderShiftReviewScreen` (L2-191) | 班次结算/失败后本班患者只读复盘（区分历史回执与本次未结算、混选 `no_drug` 展示、末次实际反馈）。 |
| `screen-navigation.js` (446 行) | `HOME_DUTY_TIPS` (L3-16), `homeTipIndex` (L18), `screenTransitionState` (L40-43), `screenRenderers` (L407-413) | `getHomeDashboardStats` (L20-29), `formatActiveRunSummary` (L30-38), `cancelPendingScreenTransition` (L45-50), `transitionToScreen` (L52-89), `applyScreenEnterAnimation` (L91-117), `renderHomeScreen` (L119-174), `renderDifficultyScreen` (L176-206), `renderDepartmentScreen` (L208-250), `renderBriefingScreen` (L252-284), `renderHandoffScreen` (L286-372), `renderFailureScreen` (L374-405), `renderScreen` (L415-446) | 全部页面路由分发与入/退场动画编排。 |
| `initialize.js` (7 行) | — | `renderHUD` (L5-7) + 顶层 `installMobileViewportListener()` (L3) | 兼容入口。 |
| `game-ui.js` (255 行) | `spritePaths`, `ZHAPI_FACE_IMAGES`, `reactions` (`Map`), `coinFeedback`, `glowUntil` | `pixel`, `titleScreen`, `shiftRoute`, `renderPixelPortrait`, `portrait`, 全局 `keydown` 导航监听器, `coinIcon`, `doctorBadge`, `doctorButton`, `collectFeedback`, `renderActionFeedback` | 像素 SVG 精灵、扎啤医院像素重绘 PNG/经典像素人物双皮肤 `portrait(p)`、首页/班次路线模板、键盘导航与连击/金币/反应气泡动画。 |

---

### 8.6 工具链与测试基础设施 (`tools/`, `tests/support/`)

| 文件 | 全部符号及行号 | 核心作用 |
| --- | --- | --- |
| `tools/build_simulated_labs.py` (151 行) | `ROOT`, `ALIASES`, `LABS`, `LABEL`, `SOURCE`, `COHORTS` (L10-48); `belongs` (L49), `fabricate` (L51-118), `main` (L120-150) | 确定性生成 `database/generated/simulated-labs.json`（校验精神科不套用通用表）。 |
| `tools/published_assets.py` (218 行) | `ROOT`, `PRIVATE_DIRS`, `PRIVATE_FILES` (L19-21); `load_root` (L24-31), `class IgnoreMatcher` (`__init__`, `ignored`, L34-55), `list_assets` (L58-78), `class References(HTMLParser)` (`__init__`, `handle_starttag`, L81-106), `css_references` (L109-114), `resolve_ref` (L117-127), `required_assets` (L130-155), `dynamic_assets` (L158-175), `audit` (L178-197), `main` (L200-215) | 评估 `.assetsignore` 并验证 `index.html`+CSS 递归依赖闭包与私有目录隔离。 |
| `tools/validate-local.py` (159 行) | `ROOT`, `GROUPS`, `ACTIVE`, `ALL`, `PACKAGE`, `TEST_CACHE_DIRS`, `TEST_TOP_LEVEL_EXCLUSIONS` (L16-26); `discovered_tests` (L28-37), `registered_tests` (L39-60), `js_sources` (L62-68), `create_plan` (L70-101), `execute` (L103-133), `main` (L135-155) | 本地统一分层测试运行器；强校验 `tests/local-suites.json` 覆盖全部活跃脚本。 |
| `tools/validate_specialties.py` (379 行) | `ROOT`, `TEXT_FIELDS`, `BOOL_FIELDS`, `NUMBER_FIELDS`, `DRUG_FIELDS`, `SEQUENCE_FIELDS` (L15-24); `unique_fields` (L27-33), `read` (L36-41), `check` (L44-46), `text` (L49-50), `integer` (L53-54), `index` (L57-65), `refs` (L68-72), `check_registered_catalog_directories` (L75-91), `load_manifest` (L94-123), `validate_device_alternatives` (L126-141), `validate_route` (L144-207), `validate_department` (L210-299), `validate_database` (L302-363), `main` (L366-375) | 16 科全量 Schema/引用/索引前缀校验 + `--release-baseline` 冻结 SHA-256 校验。 |
| `tools/verify-engine-abi.cjs` (44 行) | `verify(file, source)` (L8-35) | 实装 WASM 验证 3 导入/5 导出、自定义段指纹与 `view/start/restore` 往返。 |
| `tools/verify-engine-bundle.py` (31 行) | `ROOT` (L9), `main` (L13-28) | 串联 `engine.bundle.verify_bundle` 与 `verify-engine-abi.cjs`。 |
| `tools/verify-generated-local.py` (153 行) | `ROOT` (L16), `sha` (L17-18), `run` (L20-22), `verify_labs` (L24-37), `verify_specialties` (L39-63), `payload` (L65-68), `compare_reproducible_bundles` (L70-83), `verify_bundle` (L86-90), `verify_engine` (L93-140) | 无损隔离复验 `labs`、`specialties`（实跑 Cargo `build.rs`）与 `wasm`（双 fresh target + debug）。 |
| `tools/write-ci-bundle-status.py` (29 行) | `main` (L8-25) | 写入 CI 候选包验证 `status.json`。 |
| `tests/support/wasm.cjs` (99 行) | `repoRoot`, `SAVE_KEY`, `loadWasmBundle` (L12-18), `readDepartmentJson` (L22-29), `seededRandom` (L31-39), `createWasmHarness` (L41-98, 返回 `{submit, act, restore, view, saved, writes, replyBytes, memoryCapacity, lastResponse, rawReply}`) | 隔离 WASM 测试夹具与基于清单的科室数据读取器。 |
| `tests/support/browser.cjs` (52 行) | `clinicUrl`, `launchClinicBrowser` (L9-16), `createClinicContext` (L17-19), `settleAction` (L20-23), `clickAndSettle` (L24-27), `openClinicPage` (L28-51) | 离线 Chromium 夹具，通过 `await sequence` 精确等待动作完成。 |
| `tests/support/browser-bridge.cjs` (36 行) | `createBrowserBridgeHarness` (L12-34) | Node VM 夹具，按 `index.html` 顺序加载 `web/generated/engine.js` 与 `web/runtime/*`。 |
| `tests/support/web-script-order.cjs` (24 行) | `classicGroup` (L7-16), `runClassicGroup` (L17-23) | 解析 `index.html` 经典脚本序并在 VM 中运行 `runtime` 或 `state` 组。 |

---

### 8.7 Rust 原生测试函数索引

源码基线：15 个独立测试文件及 5 处内联模块，共 304 个 `#[test]`。

| 测试文件 / 内联模块 | `#[test]` 数量 | 覆盖主题与代表性测试（完整函数列表均已通过静态索引核验） |
| --- | ---: | --- |
| `engine/src/catalog.rs` (inline) | 1 | `published_slots_match_both_catalog_orders` (L171) |
| `engine/src/regimens.rs` (inline) | 1 | `third_line_requires_two_distinct_documented_trials_and_rejects_unreviewed_or_conflicting_rules` (L268) |
| `engine/src/regimens/order_identity_tests.rs` | 6 | 60 个联合方案提交、116 个单选病例拒绝多选、`epoetin_alpha`/`epoetin` 归一去重与防双选 |
| `engine/src/clinical/device_requirements.rs` (inline) | 1 | `exact_match_wins_before_alternatives_and_each_device_is_consumed_once` (L48) |
| `engine/src/clinical/orders.rs` (inline) | 4 | 待办/部分/错误区分、方案惩罚与最长匹配、`no_drug` 混选、仅监护重复额外器械免费 |
| `engine/src/clinical/catalog_feedback_tests.rs` | 6 | 168 监护转介病例全量分类、血压/血氧监护归类、支持/`no_drug`/纯器械文案、`no_drug` 账本 |
| `engine/src/clinical/eligibility_tests.rs` | 2 | 有序 `missingCodes` 与 `drugBlockReason`、复评自定义文案与稳定码 |
| `engine/src/clinical/feedback_state_tests.rs` | 8 | `clinical_feedback` 跨 100 通知持久化、提示开关防剧透、留观/手术/转介独立清除 |
| `engine/src/clinical/ordinary_consult_tests.rs` | 4 | 错诊会诊不可稳控危重、8 跨科病例单次计分、4 危重跨科单次稳控、留观建议性会诊 |
| `engine/src/clinical/referral_timing_tests.rs` | 19 | 转介零耗时离床/到期返床/死亡优先/续诊加班/满床倒计时/出院与腾床即时返床/60 分上限解阻 |
| `engine/src/clinical/rescue_extension_tests.rs` | 18 | 单人 `+10`、双人审定 `+25`、地狱普通双人 `+20`、重排/跨班/15 项负控与精确到期死亡 |
| `engine/src/clinical/surgical_relapse_tests.rs` | 13 | 误手术/返院复发保留首治信用不重发奖励、正确手术解救复发、监护中断重开 |
| `engine/src/clinical/tests.rs` | 17 | 检查异步批量回报、精神科 90 分满分、额外排查上限 10 分、全精神科病例动作 API 通关、跨班手术史 |
| `engine/src/clinical/treatment_feedback_tests.rs` | 7 | 双侧缺项防剧透、提示局仅点名缺失项、干扰药优先、单兼容方案引导、互斥药重配伍 |
| `engine/src/shift/services.rs` (inline) | 3 | 检查批量去重与手术终时上界、逾期服务待办判定、跨班相对截止时间换算 |
| `engine/src/shift/deadline_tests.rs` | 17 | 4 难度审定双模块下限（地狱 55 分）、17 心内病例双序通关、加载期过期死亡、跨班危重手术溯源校验 |
| `engine/src/shift/independent_merge_review.rs` | 9 | 返床优先同刻新到诊与同刻死亡床、跨班手术/诊断不误退他人统计、加班上限隔离 |
| `engine/src/shift/patient_transition_tests.rs` | 2 | 死亡清理幂等与同刻多死按索引完成后再失败 |
| `engine/src/shift/tests.rs` | 64 | 智能等待、同刻死亡优先、双轨加班、术前/术中时钟、评级无溢出缓冲、出院回执、午休与疲劳边界 |
| `engine/src/tests.rs` | 102 | 全 17 科/2,032 病例集成、存档迁移、设置回填、二/三线规则、留观/复评、`mod doctor`(12)、`mod skills`(9) |

---

## 9. 完整性审查与增量更新指南

### 9.1 源码索引与文档预检边界

模块、函数与测试符号索引来自源码基线 `a4bf5e1`。本次只整理文档和检查真实链接、文件集合与测试登记；未重新执行全仓 AST/词法扫描，不将原索引的覆盖率视为本轮新验收结果。

| 核对维度 | 结果 |
| --- | --- |
| Git 文件计数 | 原基线 308 个（`docs/` 48 个）；本次待提交集合 268 个（`docs/` 8 个），依据实际 Git 文件集合计算。 |
| 现役测试脚本 | 59 个独立文件，沿用 `tests/local-suites.json` 的唯一分类清单。 |
| Rust 原生测试及函数/符号导航 | 以前述源码基线的文件与符号索引作为定位依据；此次未重新编译、执行原生全套测试或重扫全部符号。 |
| 文档路径 | 本次检查 README、规则、知识地图及架构的本地文件链接；历史验收文档使用固定 Git 版本链接。 |

### 9.2 动态调用与未能静态确认的关系
1. **WASM 边界调用**：`engine/src/web.rs` 导出的 `input`、`restore`、`action`、`__getrandom_custom` 由 `web/runtime/engine-host.js`、`tools/verify-engine-abi.cjs` 与 `tests/support/wasm.cjs` 通过 `WebAssembly.Instance.exports` 动态调用；反向导入 `browser:{random_bytes, persist, reply}` 由上述宿主注入。
2. **经典 `<script>` 全局符号与 DOM 事件**：`web/` 下 32 个脚本无 `import`/`export`，全部通过全局词法作用域或 `window.*` 互调，并由 `index.html` 的 `<script>` 顺序保证初始化；所有按钮/弹窗/手势/键盘处理函数均为运行时 DOM 事件回调（动态调用）。
3. **无静态调用者的保留/外部符号**：`engine/src/lib.rs::Game::settings`（公共只读 getter）、`web/state/action-controller.js::newNotices`、`web/features/audio.js::MUSIC_VOLUME_MAP` 当前在现役源码中未见静态调用，可能仅供外部/历史兼容或测试脚本调用。
4. **遗留目录**：`tests/legacy/`（30 个文件）仅做归档说明，未逐行展开。

### 9.3 后续代码变更时的增量更新指南
当仓库发生以下变更时，只需按对应小节增量更新 `docs/AGENT_CODE_MAP.md`（并刷新顶部 Commit SHA 与文件计数）：
1. **修改 `engine/src/` 规则、新增命令或字段**：更新 [3.1–3.5](#3-模块详细说明)、[5. 核心业务执行链](#5-核心业务执行链) 及 [8.1–8.3](#81-rust-引擎核心与构建-engine) 对应文件表格；如新增 `RequirementCode` 或 `Game`/`Patient` 投影字段，同步更新 [2.1 任务导航](#21-常见开发任务快速定位表) 与 [8.4/8.5](#84-web-运行时状态与功能-webruntime-webstate-webfeatures)。
2. **新增/修改 `web/` 脚本或调整 `index.html` 顺序**：更新 [4.3 Web 文件索引](#43-web-前端运行时状态功能ui-与资源web38-文件) 与 [8.4/8.5](#84-web-运行时状态与功能-webruntime-webstate-webfeatures)，并确认 `tools/published_assets.py` 闭合计数。
3. **扩充病例、科室或修改 `database/` Schema**：更新顶部病例/科室统计、[4.5 数据库文件](#45-数据库文件database56-文件) 与 [6.1 Schema](#61-数据库目录结构与核心-schema)，切记重新执行 `python3 engine/build.py`。
4. **增删测试或调整 CI**：同步更新 `tests/local-suites.json` 后，更新 [7.1 活跃测试矩阵](#71-活跃测试矩阵) 与 [7.3 CI 作业](#73-构建流水线与-ci-作业)。

### 9.4 急诊科扩容（2026-12-28）

以合并前 main 75e9c256 为源码基准，新增 emergency 三份专科数据，追加 200 个稳定病例槽。急诊为原科室选择页面动态目录末项，不新增另一个入口。源数据 200 例，126 检查、29 药品；30 个危重场景、56 个手术计划、5 个复评路径、22 个普通用药路径。来源审计置于 [emergency-case-sources.md](emergency-case-sources.md)。全新用药/器械/术式仅作游戏抽象选项，不复制病例剂量或操作手法。专科目录和存档稳定索引、旧发布冻结清单保持原顺序。新增原生四难度急诊专项和新旧分开计数验收。

### 9.5 六秒空闲临床提示（2026-12-28）

`web/ui/hud.js` 中的 `nextIdleClinicalAction` 只把当前患者、已有工作流和引擎选项投影为一个一级按钮 ID，`idleHintTarget` 再检查实际按钮可用／可见性及页面、弹窗、教学、等待状态。`installIdleActionHints` 初始化单次监听，`resetIdleActionHint`、`pulseIdleActionHint`、`clearIdleActionHint` 共用单个可取消计时器；生命周期由 `web/state/action-controller.js`、`web/ui/dialogs.js`、`web/ui/patient-details.js`、`web/ui/screen-navigation.js`、`web/ui/mobile-ui.js`、`web/ui/tutorial.js` 同步。
样式位于 `web/styles/game-ui.css` 的 `idle-action-nudge`，减少动效时静态描边。新增登记测试 `tests/browser/idle-clinical-hint.cjs` 验证真实离线浏览器页面及精确计时边界；无需因此重建 Rust/WASM。

首步床位导航由 `idlePatientReady`、`idleBedTarget`、`idleButtonUsable` 投影实际可选床位与当前可见按钮，危重优先、等待及历史记录排除，不提交任何引擎动作。

### 9.6 奶蛙皮肤、按科室通关及启动公告（2026-12-28）

`engine/src/naiwa.rs` 是解锁、旧档迁移及提交作用域音效事件的唯一事实源。Game 的 naiwa_progress_version / naiwa_completed / naiwa_unlocked / naiwa_unlock_pending 为持久字段；naiwa_events 只在成功提交后的 view 响应中出现，不持久化，普通 view 不重放。正常 campaign finish 逐科记录关卡，ack_naiwa_unlock 持久确认，settings 拒绝未解锁的 naiwa。临床原有成功分支发事件但不参与判断与计分。原画位于 web/assets/images/faces/naiwa-f0–f9.png；portrait(p) 仍使用 F0–F9，settings-panel 锁定提示、dialogs 启动/解锁队列、action-controller 在事务后调度、audio.js 的 naiWaSfx 为独立可选音效通道。真实重载只显示一次公告，既有浏览器测试显式关闭公告，新增 tests/browser/naiwa-browser.cjs 分类并覆盖三视口、迁移、存档、十图解码和音效通道。维护说明见 [naiwa-assets.md](naiwa-assets.md)。当次未新增临床数据。

### 9.7 奶蛙公告盖章（2026-12-28）

`web/ui/dialogs.js::acknowledgeStartupAnnouncement` 是公告确认唯一入口，动画结束事件触发 contact 音效与弹窗抖动，防重复；`web/styles/game-ui.css` 固定 16:9、4:1 字号及标准 150+100ms 动效；`web/features/audio.js::naiWaSfx.startAnnouncement/stopAnnouncement` 保证可选循环声道清理。字体及许可、敲章 MP3 通过 CSS 与 `runtime-assets.json` 可审计静态闭包分发。相关测试仍由 `tests/browser/naiwa-browser.cjs` 负责。

### 9.8 奶蛙公告防遮挡（2026-12-29）

公告 DOM 的 `.announcement-art` 只占据自适应网格剩余高度并裁限图像；标题、正文和确认按钮优先占据实际内容高度。公共 `--announcement-unit` 同步窗体和字体缩放，防止容器查询更新滞后；`tests/browser/naiwa-browser.cjs::assertAnnouncementLayout/testAnnouncementResizes` 覆盖真实文本盒、图片槽、连续尺寸及中英文换行。

### 9.9 桌面数据库同步（2026-12-29）

从 Clinic in Session 固定版本导入九个现役病例补丁（109 例），校验共同基线和衍生哈希；保留 2,032 槽、急诊与精神科全部现有内容。
`engine/src/tests.rs::desktop_unverified_routes_remain_playable_without_retired_options` 对撤下未经核实方案的 50 例四难度走真实游戏处置/检查/结算/存档。具体来源、文件哈希及历史边界见 [同步记录](clinic-upstream-sync.md)。

- 67科：database/departments/dept67/ 注册独立专科，旧索引追加15例；前端仅将该入口置顶。奶蛙旧存档迁移版本2使用历史关位图，保留新档同科条件。


### 9.10 原位病例索引与纸质报告夹（2027-01-02）

- `web/ui/patient-details.js::renderPatientDetails` 主诉和危重状态留在一级视图；`#btnFullChart`、`#patientExamResults` 分别进入病历和已回报检查，`#patientPaperHost` 原位展开。查体、知情人访谈合并进入动作网格，出院/诊毕使用单格按钮。临床提示由 `workflow.js::buildPatientClinicalHintBanner` 在底部简化呈现，转介必需条件仍由原引擎/转介弹窗裁决。
- `web/ui/presentation.js::patientPaperDocuments/mountPatientPaperDesk/openFullChart/restorePatientPaperHost/closePatientPapers` 负责真实患者数据的纸叠映射、600ms 双阶段换层、忙时锁、键盘轮换、原位折叠和同患者视图重绘恢复。纸叠仅使用已取得的临床信息；病例、检查、影像、已实施床旁记录和病史便签按资料有无动态组成，既有 `renderPatientChart`、`renderLabResult` 和洞察遮挡规则继续复用。离开诊疗、切换患者会清理实例。样式由 `web/styles/game-ui.css` 与 `web/styles/responsive.css` 管理。
- `hud.js/hud-events.js/hud-layout.js` 将桌面旧的常开历史病历改为目录入口，保留床位及队列操作；教学读病历步骤允许原位展开与收起。原位展示不派发引擎操作，不改时间、评分、病例库或存档结构。
- 现役专项 `tests/browser/patient-paper-stack.cjs`（已登记 `tests/local-suites.json`）核验真实病例、短屏/桌面、动画换层、快速点击、原位展开与关闭、未回报结果隔离、患者切换和存档不变；既有 `patient-panel-layout.cjs`、`tutorial.cjs`、`medication.cjs`、`ui-screen-characterization.cjs` 等继续验证原业务语义。入口内容哈希由 `tests/data/project-layout.py` 验证，避免混载新旧前端。


### 9.11 顶部拟物文件夹（2027-01-02，替代 9.10 的折叠纸叠）

- `patient-details.js` 的 `#patientFolderTabsHost` 与原位 `#patientPaperHost` 为唯一文件夹；删除重复的“详细病例”入口及桌面历史侧栏。患者身份、危重倒计时和诊疗动作保持在稳定区域。游戏全局时间、通知、设置、音频、教程入口继续保留。
- `presentation.js::patientPaperDocuments/mountPatientFolder/restorePatientPaperHost/closePatientPapers/openFullChart` 从现有患者投影构建病历、已回检验与影像、已完成床旁记录、病史分类；活动页始终与顶部页签同步。切页保留 600ms 两段纸张抽取/抬升、换层、归位，忙时锁和减少动态直接切换。CSS 使用拟物纸张、彩色分隔页签、边缘与阴影；`game-ui.css` 为阅读器，`responsive.css` 为独立可滚动的诊疗工作台及窄屏/缩放适配。
- `notifications.js` 在可选患者报告回报时直接选中相应标签；不可选患者仍沿用原只读报告。教程及焦点目标随顶部标签更新。纯阅读不影响引擎操作、评分或存档。
- `tests/browser/patient-paper-stack.cjs` 延续该入口的多尺寸、资料权限、动画状态、防连点、同患者/换患者恢复与缩放检查；原有主要界面与业务回归按实际新入口验收，不变更病例数据。


### 9.12 整页纸叠与固定阅读视口（2027-01-02，替代 9.11 的局部报告运动）

- `patient-details.js::renderPatientDetails` 将患者身份、危重及诊疗进度投影到 `#patientPaperHost`，顶部文件夹页签、收起按钮与下方临床操作栏固定，不参与翻动。
- `presentation.js::mountPatientFolder` 创建各已开放分类的等尺寸 `.folder-sheet` 实体纸层；单一活动页拥有原身份/进度节点和完整正文，过渡桥接用不可交互的无 ID 副本。非活动层只保留纸面，仍不显示未取得的临床资料。纸层按真实深度保存层级及小幅偏转。
- `select` 使用 WAAPI 总 600ms（270ms 抽出 75% 宽度、向上旋转至 7°、放大 1.03，再在顶点换层；330ms 前景归位/其余层补齐）；两段均非线性。忙时锁、防重入、减少动态、HUD 重绘和切患者取消处理。顶部页签为 44px 触控索引，方向键可轮询。
- `hud.js` 与 `tutorial-position.js` 使用活动纸张自身滚动区域；`game-ui.css` / `responsive.css` 管理整个阅读视口及短屏、125% 缩放的可读布局。全局 HUD 和操作栏固定；时间、诊疗规则、评分、病例库和存档格式均不变。
- `tests/browser/patient-paper-stack.cjs` 使用真实游戏投影和逐帧层级、位移及内容覆盖等断言，临床工作流与原有各尺寸用例继续覆盖其余界面。


### 9.13 独立诊疗操作层折叠（2027-01-02）

- `patient-details.js` 保留真实 `#patientWorkbench` 与 `#patientWorkbenchContents`，新增 `#patientWorkbenchHandle`；`responsive.css` 在全部布局保持独立实体堆叠与滚动边界，不再在短横屏以 `display:contents` 消失。
- `presentation.js::mountPatientFolder` 在一次实际翻页正常完毕时发布 `patient-page-turned`；`hud.js::bindPatientWorkbenchDock` 按当前患者在内存保留展开状态，实测高度的 1/6（可点击至少 44px）作为折叠目标，280ms 非线性下沉与阅读区同步插值。切换患者恢复展开；同患者重绘保持；减少动态直接归位；隐藏动作 `inert`，切换与键盘焦点恢复不影响引擎。教程维持可用操作区，6秒动作提示在折叠时只标记可见把手。
- 专项附加六尺寸折叠/展开、半程图层及连续宽高、键盘、缩放、重绘、实际命中与保存断言；没有改变病例库、临床时间、计分或引擎。

### 9.14 移动科室选择直接进入班次（2027-01-02）

- `screen-navigation.js::renderDepartmentScreen/renderBriefingScreen` 复用科室确认与屏幕过渡，在紧凑视口（<=1023 CSS px）点选可用科室即进入班次确认，防止结尾重复触点误启动；桌面仍按原下一步流程。`styles.css` 只在紧凑视口隐藏多余下一步，返回保留；`game-ui.js` 的方向键只移动科室选择焦点，Enter/Space 显式提交。
- 移动端第一次教程移至主动开始值班时，`tutorial.js::promptFirstTimeTutorial` 可在明确开班后接受教程或跳过，桌面教程路径保留。新增 `tests/browser/mobile-department-advance.cjs` 于浏览器测试登记；既有导航夹具跟随实际两端流程，不触碰业务规则。
