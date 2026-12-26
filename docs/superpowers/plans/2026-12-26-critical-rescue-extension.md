# Critical Rescue Extension Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 合格首个药械联合处置模块为当前危重患者一次性增加10个游戏分钟，使双危重抢救存在合法解，而不是自动放宽初始时限。

**Architecture:** Rust 引擎在现有临床操作入口进行只读资格判断、照常结算后且扣除操作耗时前补时；持久化每次发作的使用位，Web 直接读取引擎的状态和通知。所有答案以现有病例数据和 regimens 为准，前端无独立判定。

**Tech Stack:** Rust/Serde, WASM, JS/Playwright, Node.js, Python build/validation, Git.

**Spec:** `docs/superpowers/specs/2026-12-26-critical-rescue-extension-design.md`

## Global Constraints
- 精确 +10 个游戏分钟，每次真正危重发作最多一次；不自动补时。
- 当前患者在床、正确诊断、未稳定、倒计时 >0；完整有效药物模块或完整必要设备模块；另一已开模块无风险/额外/不相容。
- 只针对含实际药物及必要器械的联合路线；不硬编码病例/科室/难度；药物复核门槛保持；设备本身可以先于复核。
- 不重置活跃计时、不改变计分/奖励/耗时/病情/初始窗口/危重容量/死亡优先级、既有诊疗路线及等待。
- 持久化状态，补时非完全稳定；不回填旧存档迁移，不编辑数据库、legacy、桌面端。先本地完成回归；未经用户另行授权不推送/发布。
- 起点 5416e86；独立工作区，避免改动主工作区和其他任务；基线以 git status、完整 Rust 测试确认。

## Review Focus
- 第二道医嘱已完全治疗、已稳定/零时限：走原结算而非追加时间（任务1）。
- 风险药械被放在另一已提交模块、修正/切换诊断或重复医嘱：不能重复或骗取奖励（任务1）。
- 先用必要设备但尚未完成药物复核；药物依旧不能提前开（任务1）。
- 离床、交班与保存恢复；只有真正新危重发作可重置（任务2）。
- 提示与原有风险/未完成反馈共存、窄屏和重载不误显示稳定（任务3）。

## File Map
- `engine/src/lib.rs`: Patient 的持久化布尔位；现有 apply 校验保持。
- `engine/src/clinical.rs`: 资格函数及一次性通知与增加；错误手术实际新危重期重置。
- `engine/src/shift.rs`: 真正转危重/监测返院重置；spawn 和 followup 默认 false。
- `engine/src/clinical/rescue_extension_tests.rs`: 确定性引擎测试。
- `engine/src/shift/deadline_tests.rs`: 既有计时测试，新增经批准的补时期望；其他断言原样。
- `screens.js`: 倒计时旁展示已补时、仍危重的说明；`bridge.js` 现有 `...p` 已透传，无须修改。
- `tests/rescue-extension-wasm.cjs`, `tests/rescue-extension-browser.cjs`: 内嵌 WASM 与真实浏览器回归；`.github/workflows/ci.yml`: 加入两项测试。
- `engine.js`: 仅通过 `python3 engine/build.py` 生成。

---

### Task 1: 引擎确定性一次性补时
**Files:** engine/src/lib.rs; engine/src/clinical.rs; engine/src/clinical/rescue_extension_tests.rs; engine/src/shift/deadline_tests.rs

**Interfaces:** `Patient.critical_rescue_extension_used: bool`（Serde/Default false）；`fn qualifies_rescue_extension(p: &Patient, kind: &str) -> bool` in clinical.rs; `const RESCUE_EXTENSION_MINUTES: i32 = 10`。使用现有 `regimens::scored_plans(p)`、`harmful(p)`、医嘱标志及集合，不公开新 action。

- [ ] Write failing tests in rescue_extension_tests.rs using Game + spawn, named case lookup, actual Game::apply dispatch, suppress unrelated arrivals by setting next_arrival well after end. Ensure two patients native hard critical and 55 each; no mock score logic. For one fixture set hard level2 and now=1020, end after actions, actual case IDs `psy_nms_01`, `psy_delirium_01`; unmodified case data.
  - `dual_critical_correct_orders_survive`: diagnose A, drug A, device A, diagnose B, drug B, device B; assert now-start=70, both active/stabilized, countdown=0, settled_score=45 each, correct_treatments=2, deaths=0. Each qualifying grant exactly once; assert first untouched patient's countdown after A drug equals its prior countdown minus actual action time. Swap A/B order and drug/device order.
  - `partial_valid_module_grants_once_before_cost`: after confirmed correct Dx, capture countdown; submit complete eligible drug (or exact device set) while other missing; assert after-before = 10 - actual elapsed; used=true, !stabilized, score remains old, correct_treatments unchanged. Repeat valid module: after-before = -elapsed, notice count=1. Test valid effective/secondary regimen and assert final existing scores unchanged (secondary 35/45). Device-first reviewed case: assert +10 granted before interview, drug remains blocked until review.
  - `invalid_empty_and_incomplete_modules_never_grant`: wrong/unconfirmed diagnosis, only subset of module, no-drug sentinel, unrelated/extra or risk choice (including another pending module), non-critical, wrong or unsupported action, pure care-only and ward route, expired at 0. Assert never used, no extension notice, existing errors/outcomes/deaths unchanged; evaluate wrong orders with existing penalties.
  - `full_treatment_does_not_grant_again`: pending clean other module then completing current module, assert stabilized/countdown=0, correct treatment score and rewards as baseline, no second grant.
- [ ] Run `cargo test --locked --manifest-path engine/Cargo.toml --lib rescue_extension_tests` and confirm deterministic red (no extension state or pair not saved). Run deadline regression before editing; record baseline 192 tests.
- [ ] Implement state and helper in clinical.rs. For `kind=drug`, confirmed submitted nonempty exact valid non-no_drug scored plan; for `kind=device`, confirmed exact required set, real ordinary medication route, not no-drug-only. A device-first order can be accepted without scoring available medication plans if no drug is confirmed and the device list is exact. If another module was submitted, require no decoys and strict subset of a compatible current scored plan/required device set. Exact means set equality, not containment. Validate p.correct and matching actual diagnosis; deny nonactive, nonpositive deadline, already used, ward, truly nonjoint. Do not treat a raw individual drug ID inside a multi-drug plan as a complete module.
- [ ] In drug/device branch, after assigning confirmed selections, capture qualification BEFORE `evaluate_orders(i)` clears arrays. Call existing evaluation unchanged. If eligible AND patient remains active critical !stabilized with countdown>0 (not fully treated), set used=true, add 10 (saturating_add), emit exactly one existing change notice with the generic spec wording. Keep operation `cost` and normal advance unchanged. Never change `stabilized`, `outcome`, or scoring from the helper. Corrective feedback remains separate, unmodified.
- [ ] Update only intended preexisting test `old_live_window_survives_reloads_reads_incorrect_corrections_and_pending_orders` in shift/deadline_tests.rs: after correct Dx the countdown 20; first valid device should now leave 15 (20+10-15), repeat consumes 15 and death occurs. Assert used and notice once; retain expiry and read assertions, no unrelated threshold shifts.
- [ ] Run named tests plus `cargo test --locked --manifest-path engine/Cargo.toml --lib`; inspect every failure rather than adjusting expectations wholesale. Commit engine change/test files only.

### Task 2: 发作生命周期、回档与异步时间
**Files:** engine/src/shift.rs; engine/src/clinical.rs; engine/src/clinical/rescue_extension_tests.rs; engine/src/shift/deadline_tests.rs

**Interfaces:** Uses `critical_rescue_extension_used` from task1. New episode resets only at verified existing initialization sites; no public action or migration.

- [ ] Add red tests `extension_survives_save_and_reorder` (serialize Game / Game::load; current countdown and used unchanged; duplicate, wrong Dx then correction, unrelated exam, leave+return, handoff whilst same crisis = no grant; second patient's state independent). Test smart wait crossing extended 20-minute warning and death exact boundary, no change to actual elapsed, no patient revival.
- [ ] Add `only_fresh_critical_episode_resets_extension` using shift/deadline_tests.rs's actual spawn, conversion, monitor return and followup fixtures; seed used=true for previous episode, exercise native event(s), assert fresh countdown existing base and used=false. Wrong surgery on active countdown leaves used unchanged; new episode only when previous stable and countdown=0. Fresh spawn/followup default; no clearing at generic diagnosis/treat/assign/advance/save.
- [ ] Run named tests / deadline tests and confirm red where true new episode should reset.
- [ ] In shift.rs `Patient::progress_minute` only on transition to critical, and `Game::tick_discharged` on new returning critical window, reset used=false. In clinical.rs `settle_surgery` reset only in existing `p.stabilized && p.countdown == 0` branch opening fresh critical period. Keep all countdown arithmetic otherwise exactly.
- [ ] Run entire Rust suite, make sure older deterministic deadlines and async returns still pass. Commit this lifecycle patch.

### Task 3: Web提示 / WASM / CI
**Files:** screens.js; tests/rescue-extension-wasm.cjs; tests/rescue-extension-browser.cjs; .github/workflows/ci.yml; engine.js

**Interfaces:** Serialized patient flag is already present via view() and bridge.js patientView spread; no new bridge state, no client-side countdown math; notice string from engine.

- [ ] Add browser test based on tests/patient-status-browser.cjs isolated localStorage fixture and actual UI actions: 390x844 and 1366x768, correct case, select correct module through real drug/device modal (use existing selectors from tests/medication.cjs); check displayed remaining time and “本次已争取 10 分钟 · 仍需完成处置” once while critical; after reload remains; correct complete other module removes current crisis indicator; before grant and wrong diagnosis/risk no marker; hints off doesn't reveal answers; existing corrective message visible.
- [ ] Write tests/rescue-extension-wasm.cjs using real WASM like timing-wasm.cjs. Recreate deterministic natural two-critical fixture via authored cases and 55 countdown from base, additional independent control with real recorded initial save at /tmp/clinic-hard-endless-32/no-referral-pair-start.json only locally (no personal saves committed). Assert 2/2 survive, 45/45, 0 deaths, 70 elapsed, one notification per patient, save/restore does not reapply. Include device-first, no bonus for decoy/extra/incomplete, normal existing paths and zero-boundary rejection. Run WASM test against existing pre-feature engine.js, verify red.
- [ ] Render marker alongside criticalCountdownHtml in screens.js only while active crisis and flag true; preserve main “危重 · 剩余约 … 分钟” (including surgery pause), append neutral history wording, no new controls. Existing clinicalCorrection unchanged. Run node --check screens.js.
- [ ] Rebuild `python3 engine/build.py`; run `node tests/rescue-extension-wasm.cjs` and `NODE_PATH="$PWD/legacy/node_modules" node tests/rescue-extension-browser.cjs`. Confirm PASS at both viewports, no localStorage leakage across test context.
- [ ] Register both commands in .github/workflows/ci.yml under active WASM/browser steps. Commit UI, regression test, CI and generated engine.js.

### Task 4: 全量验证与交付
**Files:** No production changes; report verification evidence in review. If findings, use systematic-debugging and add red tests first.

- [ ] Run validator, Rust (all tests; 192 baseline + additions), JS syntax, all active WASM scripts per CI including 1082 × four difficulty route matrix, ordinary/alternate feedback matrix, timing, medication, patient-status; run active web, medication, clinical-feedback, patient-status-browser, tutorial and overtime-standby browser tests plus new browser test. Include existing legacy tests per CI; do not modify legacy.
- [ ] Replay original natural NMS+delirium save on rebuilt WASM with exact legitimate sequence. Compare base/new treatment scores and time, direct two survivors. Replay original shift14 legitimate concurrent care route (both survive, no extra reward from pure transfer).
- [ ] Run 32 consecutive hard endless psychiatry shifts with isolated test state, using existing /tmp/clinic-hard-endless-32/endless.cjs strategy updated to prefer valid asynchronous care when appropriate; baseline and new build using same deterministic seed; record actual arrivals, death/score, each bonus event, treatment time, critical deadline and completion. Ensure strategy change is identical across compared builds. No restore/retry/early finish in continuous run. Report actual outcomes; random pass alone is not proof.
- [ ] Independent end-to-end review: red/green evidence, no answer leak, no extra scores, no deadline refill, correct use of event-time validation. Review explicit scope and diff; use verification-before-completion before reporting; no push or deployment without user instruction.
