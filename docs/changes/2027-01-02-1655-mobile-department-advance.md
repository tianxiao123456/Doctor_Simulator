# 手机点选科室直接进入班次确认

## 1. 修改目标
- 手机玩家在步骤 02 点任意已开放的科室，就进入步骤 03 选择/确认班次；不会自动值班。保留桌面先选后确认的行为。

## 2. 修改原因
- 原向导只更新选中态；长列表把必点的「下一步」推到屏幕外。直接复用原按钮又会在初次使用时先弹教程，或让方向键浏览也自动跳页。

## 3. 修改内容
- `web/ui/screen-navigation.js`：在科室界面复用唯一的前进函数；紧凑布局选中即确认，桌面保留「下一步」。班次页挡住同坐标的快速二次点按，过期的科室按钮和禁用项不提交。返回时保留选中项。
- `web/ui/game-ui.js`、`web/styles/styles.css`：紧凑版隐藏重复的「下一步」，方向键浏览不提交，Enter/空格可明确选择。桌面键鼠行为不变。
- `web/ui/tutorial.js`：首次手机版在明确按「开始值班」才询问教程，接受可进入所选班次的教程，跳过可正常开班；不改桌面首次引导。继续已有交班、覆盖旧班次确认复用原入口。
- 新增 `tests/browser/mobile-department-advance.cjs`，`tests/support/browser.cjs::enterSelectedShift` 统一浏览器测试的手机/桌面首次开班操作；相应更新 67 科、用药、急救、状态、教学、交班、提示和界面测试的向导步骤，不移除原有临床断言。

## 4. 影响范围
- 沿用现有 `isCompactViewport`（宽度 ≤1023 CSS px）；竖屏、横屏、窄窗口行为一致。普通与无尽、67 科和其他科室共用同一条流程。
- 只改前端及其测试；引擎、分数、科室目录与存档结构不变，不需重建 engine.js。本轮的资源版本、测试注册与知识地图由集成任务一并维护。

## 5. 验证结果
- 本机离线 Chrome：`node tests/browser/mobile-department-advance.cjs` 的 320×568、390×844、844×390、1280×800 四组均通过，包含真实触点连点、回退重选、键盘、禁用项、新老玩家、普通/无尽、首次开班与取消覆盖旧存档；选择/浏览本身未改存档或启动引擎。
- `node tests/browser/dept67-browser.cjs`：四个视口真开班，均载入 67 科 15 个病例目录且到诊患者均属于该科；`node tests/browser/ui-screen-characterization.cjs --viewport 390x844` 检查 20 幅规范界面通过。人工核对手机班次页截图：确认页显示所选科室和班次，返回和开班按钮可区分。
- `node tests/browser/tutorial.cjs`：8 组各 12 步，均通过。`idle-clinical-hint.cjs` 的 3 组提示用例及 `huang-observation-browser.cjs` 的 5 条观察路线通过。相关 JavaScript 语法检查通过。
- 仅使用 Mac 上 Chrome 真机浏览器的触屏/尺寸模拟；没有在实体 iPhone Safari 或移动应用内 WebView 测试。

## 6. 当前状态
- 本机完成，未提交、未推送、未部署。后续修改手机向导时应分别保留全新存档、已有运行中存档、回退及桌面双步骤路径。
