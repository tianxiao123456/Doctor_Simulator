# 修复诊疗栏键盘展开后的焦点（2027-01-02 16:56）

## 1. 修改目标
键盘选择收起后的操作栏并按 Enter 后，焦点必须落到真实可点的诊疗按钮，减少动态模式也适用。

## 2. 修改原因
旧操作栏隐藏样式使用继承 visibility:hidden；按钮的 transition:all 导致减少动态、同步展开时仍短暂处于 hidden，原先从全部子按钮挑选候选会尝试给不可见的查体状态胶囊设置焦点，实际丢回 body。通过本机真实 Enter 的 focus、click 与 computedStyle 日志已复现。

## 3. 修改内容
- web/styles/responsive.css 在物理收妥后用 display:none 排除被收起的内容，过渡途中仍实际渲染并保持 inert；展开时不再存在继承 visibility 的残留。
- web/ui/hud.js 键盘恢复只选真实 #patientActionButtons 内启用且中心命中的诊疗按钮，若暂不能命中则下一帧重试并最小滚动，不抢用户已转移的焦点；没有启用项时聚焦操作层本身。
- web/ui/patient-details.js 为操作层提供 tabindex=-1 的程序焦点回退位置，不增加正常 Tab 遍历停靠点。

## 4. 影响范围
整页翻动、280ms 操作区运动、触屏点按、临床按钮禁用条件、存档和规则均不改变。

## 5. 验证结果
本机 Chrome 隔离浏览器运行 tests/browser/patient-paper-stack.cjs 中六个 independent procedure dock 专项，6/6 通过。其中1280×800 @1 减少动态，经过同患者重绘后执行真实键盘 Enter，断言实际获得焦点的是启用按钮且中心命中；320/390 手机、844 横屏、1024 125% 与1833 超宽仍通过其真实展开、收起和按钮操作。

## 6. 当前状态
本地完成。无提交推送，入口源文件版本交由同批次集成更新。
