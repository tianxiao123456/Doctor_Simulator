# 值班医生模拟器 · doctor simulator

双击 `index.html` 即可离线运行，也可以整目录放到静态网站。请保留各文件的相对位置。Cloudflare 通过仓库根目录的 `wrangler.jsonc` 直接从根目录发布静态资源（`.assetsignore` 负责排除源码、文档、旧版与媒体素材）。

旧版本已归档至 `legacy/` 目录，详见 [legacy/README.md](legacy/README.md)。
进度保存在当前浏览器的本地存储中，和桌面版分开。移动文件、切换浏览器或清除网站数据可能导致原进度不可用。
网页全屏需浏览器授权，普通标签页的外框大小由浏览器控制。

游戏仅供娱乐和教学演示，不作为诊疗或处方建议。

## 玩法与适配

- 当前网页版已开放全部 16 个科室值班与会诊。如需临时限制为单一科室演示，可将 `browser.js` 的 `DUTY_DEPARTMENT_LOCK` 设为对应科室 ID，无需重建引擎。
- 新手教程共 12 步。查体、推荐检查回报、首次正确诊断和有效治疗的基础奖励分别为 10、6、15 和 29 金币。第 11 步可在「医生状态 → 技能升级」中亲手学习技能。前三等级分别花费 60、140、240 金币，可跨班保留。
- 诊断、治疗各自每满 3 连击可得 20 金币、减压 8、士气加 5。简单和普通难度下，每位患者首次错药可获得调整提醒与减罚。
- 「检查通俗解读」默认在简单和普通难度开启，可在设置中覆盖。解读与教程临时指引不影响得分。开启「临床提示」后本班总分 ×0.80。
- 选择闯关或无尽模式、难度、科室和班次。共 16 科、1,082 例，精神科 220 例，其他 15 科 862 例。首次读取旧档时自动转换病例编号，下次保存时先备份原档再写入新档。
- 新接入科室白班 6 个门诊位、夜班 2 个急诊留观位，另有 6 张病床。优先抽取本班未出现的本科病例，耗尽后生成变体。查体、推荐检查、诊断、治疗分别占 10、20、25、45 分。困难及地狱难度开放完整药械选择。精神科保留原有床位、访谈、留观复评和专科评分。
- 所有科室共用检查返诊、医生状态、技能和图鉴。开检查后可处理其他患者或待命，检查全部回报后患者重新分床。预约手术时三选一，正确 +50 分并抵消同一患者之前的手术失误，错误或无指征手术 −60 分，重复手术 −30 分。
- 闯关共 8 班，本班危重死亡达到 2 人失败；无尽模式在交班时可从已开放的科室中选择，累计危重死亡达到 3 人失败。医生压力达到 100 也会结束挑战。
- 桌面点击床位查看病历。手机点床位展开详情，向下拖动顶部把手或点 × 收起；“⋯”内可待命或离开。横屏时病历与操作并排。手机建议通过静态站点用浏览器打开，存档不会跨设备同步。

存档以 `case_index_version: 1` 标记新版编号。`database/case-index.json` 每行记录 `[病例 ID, 旧编号]`，数组下标就是新编号。0–1081 按科室连续分配，今后只在末尾追加 `[病例 ID, null]`。请保留已有行的顺序和旧编号，供无版本存档迁移使用。浏览器备份键为原存档键加 `.before-case-index-v1.bak`。

引擎源码和数据库在 `engine/` 和 `database/` 中。仅修改引擎或数据库后需要重建：
安装 Rust 和 `wasm32-unknown-unknown` 目标，再运行 `python3 engine/build.py`。新版 `engine.js` 内嵌压缩后的 WebAssembly，无需额外引擎文件；网页启动需要支持 DecompressionStream 的现代浏览器。

各临床专科在 `database/<科室 ID>/` 中分别维护药品、检查及病例三份目录。新病例按公开专业指南创作，非真实病历，检验数值为游戏模拟；不适用或不宜实施的项目明确回报其状态，不虚构阴性结果。

测试：先运行 `python3 tools/validate_specialties.py`，再运行 `cargo test --locked --manifest-path engine/Cargo.toml --lib`；运行 `node tests/lab-guide.cjs` 和 `node tests/cardiology-smoke.cjs`。配有 Playwright 和 Chromium 时运行 `node tests/web.cjs` 和 `node tests/tutorial.cjs`（可用 `CHROMIUM` 指定浏览器路径）。

## 上游与致谢

本项目改编自 [tianxiao123456/Doctor_Simulator（值班医生模拟器）](https://github.com/tianxiao123456/Doctor_Simulator)。桌面版沿用上游的诊疗玩法，将游戏逻辑移植到 Rust，通过 Tauri 接入桌面界面。感谢 TianxiaOMO 和上游贡献者。本软件采用闭源专有许可协议，详见 [LICENSE](LICENSE)。

部分模拟病例改编自 [MentalBench（Hoyun Song 等，CC BY 4.0）](https://huggingface.co/datasets/hysong/MentalBench)、[CMB（Apache 2.0）](https://github.com/FreedomIntelligence/CMB) 和 [medical-o1-reasoning-SFT（Apache 2.0）](https://huggingface.co/datasets/FreedomIntelligence/medical-o1-reasoning-SFT)。这些内容经过中文改写或转为游戏病例结构，来源信息保留在病例记录中；相关第三方数据集继续适用各自的许可协议。

