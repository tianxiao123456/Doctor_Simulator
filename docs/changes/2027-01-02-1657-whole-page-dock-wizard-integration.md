# 整页病历、诊疗层及手机向导集成验收（2027-01-02 16:57）

## 1. 修改目标
整合本次整页纸叠、独立诊疗操作层收合及手机科室直接进入班次，保证新旧静态资源不会混载。

## 2. 修改原因
多项界面变更同时改变浏览器读取的 CSS / JS、测试向导路径及知识地图，需要统一入口版本和回归覆盖。

## 3. 修改内容
- `index.html`：同步全部已有内容版本 URL，并给 `screen-navigation.js`、`game-ui.js` 添加 SHA-256 前12位版本号。
- `tests/data/project-layout.py`：把新增两项入口资源加入版本一致性检查；`tests/local-suites.json` 注册 `browser/mobile-department-advance.cjs`。
- `docs/AGENT_CODE_MAP.md`：新增9.12—9.14，记录整页实体层、独立收合层及紧凑向导的真实入口。

## 4. 影响范围
仅前端与测试文档；病例数据库、WASM、游戏时间、评分与存档结构未改，未重建引擎。

## 5. 验证结果
- 三名 GPT-6.2 Astra Ultra 参与开发与独立验收；最终本机 Chrome 跨功能专项 22/22（无跳过），含整页、收合两方向逐帧、键盘、触控、通知及手机向导。
- 独立导航四视口 4/4；67科实际开班四视口 4/4；8套12步教程通过；黄春风五条观察路线及急救、状态和皮肤相关回归由对应记录覆盖。
- 主代理 `node tests/browser/ui-screen-characterization.cjs` 20状态×4视口均通过；`python3 tools/validate-local.py auxiliary --keep-going` 11/11；`python3 tests/data/project-layout.py` 5/5；发布资源闭包67/67、脚本语法、`git diff --check` 均通过。读取预览由独立存档真实 Chrome 捕获，并已发送。
- 未实测实体 iPhone Safari 或 B 站游戏内嵌浏览器。

## 6. 当前状态
本机完成并保留前序未提交改动。未提交 PR、推送或发布。后续可在用户明确要求后另走 PR 检查和合并流程。
