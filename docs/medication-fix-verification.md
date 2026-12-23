# 用药修复验收

基线 main `50d3dab8b2bc00988bdf0dd0e79e8fd7f69d4cd0`。三位 GPT-6.2 Sol 分别审计数据/引擎/界面；由主代理集成和复测。数据仅用于虚构教学游戏，不构成现实医嘱。

- Rust：108 项通过（包含原处置完整流程、留观错入口、八类阻断状态、旧监护继承）。
- 重建发布版 `engine.js`：成功。
- 数据校验：16 科 1082 病例，66486 专科病例×检查组合，ID/索引保留。
- 发布版 WASM：实际全量 1082 例，502 可普通用药，579 普通用药路线未设置（原路线保留），1 留观专用。四个补齐病例在四难度可完成，缺组合不得完诊，药物/仪器双向顺序均可完成。错入口无存档写入。
- 独立验收发现旧版处置已经确认隔离后升级为处方路线会要求重复操作；修复为仅继承完全匹配且确认完成的旧监护设备，不重复领奖。错误、缺失、多余旧设备不自动继承，已完诊旧病历报告和分数保持不变。
- Chromium 实际页面：1366×768、390×844、320×568、844×390 均通过（转介、用药复核、开立后等待仪器、补齐 HP 游戏方案、留观）。旧网页流程、教程 12 步、技能、夜班/无尽、存档迁移、检查回报和化验解释测试通过。
- 关闭提示的待结算状态不再泄露正确仪器名称；移动视口通过。未在真实 iOS Safari/生产环境验收；本次未提交 GitHub 或修改 main。

执行命令：
```sh
python3 tools/validate_specialties.py
cargo test --locked --manifest-path engine/Cargo.toml --lib
python3 engine/build.py
node tests/medication-wasm.cjs
node tests/cardiology-smoke.cjs
node tests/lab-guide.cjs
node tests/web.cjs
node tests/medication.cjs
node tests/tutorial.cjs
```
浏览器测试使用已安装 Chromium 与 Playwright。
