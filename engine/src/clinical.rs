use super::*;

pub(super) const UNPLANNED_REFERRAL: &str = "unplanned_referral";
pub(super) const WARD_DRUG_REDIRECT: &str = "普通用药不适用于本阶段，请通过「留观处置」开具用药。";
pub(super) const UNPLANNED_OBSERVATION: &str = "unplanned_observation";
const UNSUPPORTED_ORDER_POINTS: i32 = 25;
const RESCUE_EXTENSION_MINUTES: i32 = 10;

fn active_rescue_window(p: &Patient) -> bool {
    p.status == "active" && !p.slot.is_empty() && p.critical && !p.stabilized && p.countdown > 0
}

fn qualifies_rescue_extension(p: &Patient, kind: &str) -> bool {
    let c = p.data();
    if !active_rescue_window(p)
        || p.critical_rescue_extension_used
        || p.correct != Some(true)
        || c["correctDiagnosisId"] != p.diagnosis
        || c["wardPlan"].is_object()
        || !regimens::has_medication_route(c)
        || harmful(p) != 0
    {
        return false;
    }

    let devices = ids(c, "correctDeviceIds");
    if devices.is_empty() || p.devices.iter().any(|d| !devices.contains(d)) {
        return false;
    }
    match kind {
        "drug" if p.drugs_confirmed && !p.drugs.is_empty() => {
            // A pending device selection may only be a clean subset of the required set.
            if p.devices_confirmed && p.devices.len() >= devices.len() {
                return false;
            }
        }
        "device" if p.devices_confirmed && devices.iter().all(|id| p.devices.contains(id)) => {}
        _ => return false,
    }

    // A device does not require the medication interview. For a device-only submission,
    // inspect the route that would be available after review without unlocking drugs
    // or using a projected plan to validate any already selected medication.
    let device_before_review =
        kind == "device" && !p.drugs_confirmed && p.drugs.is_empty() && !p.medication_ready();
    let plans = if device_before_review {
        let reviewed = Patient { interviewed: true, ..p.clone() };
        regimens::scored_plans(&reviewed)
    } else {
        regimens::scored_plans(p)
    };
    plans.iter().any(|plan| {
        !plan.drugs.is_empty()
            && !plan.drugs.iter().any(|id| id == "no_drug")
            && match kind {
                "drug" => p.drugs.len() == plan.drugs.len()
                    && plan.drugs.iter().all(|d| p.drugs.contains(d)),
                _ if p.drugs_confirmed => !p.drugs.is_empty() && p.drugs.len() < plan.drugs.len()
                    && p.drugs.iter().all(|d| plan.drugs.contains(d)),
                _ => p.drugs.is_empty(),
            }
    })
}

fn diagnosis(p: &Patient) -> Option<&'static V> {
    p.data()["diagnosisOptions"]
        .as_array()?
        .iter()
        .find(|opt| opt["id"] == p.diagnosis)
}

fn number(value: &V) -> i32 {
    value.as_i64().unwrap_or_default() as i32
}

impl Patient {
    pub(super) fn is_returning(&self) -> bool {
        self.exam_returning || self.referral_returning
    }
    pub(super) fn awaits_followthrough(&self) -> bool {
        (self.status == "examining" && !self.pending_exams.is_empty())
            || (self.status == "referring" && self.pending_referral.is_some())
            || (self.status == "waiting" && self.is_returning())
            || (self.status == "active" && self.ward_plan_due_at > 0)
    }

    // One latest corrective message per visit, but a successful unrelated action
    // is not evidence that the outstanding correction was resolved.
    fn clear_feedback(&mut self, kind: ClinicalFeedbackKind) {
        if self.clinical_feedback.as_ref().is_some_and(|feedback| feedback.kind == kind) {
            self.clinical_feedback = None;
        }
    }

    // 专科方案是可选的复核情境。读档后依据现有接诊记录重新判断，无需新存档字段。
    pub(super) fn medication_ready(&self) -> bool {
        self.medication_missing().is_empty()
    }

    /// Why ordinary prescribing is unavailable. Ward medication has its own pathway.
    pub(super) fn drug_block_reason(&self) -> Option<&'static str> {
        if self.status != "active" {
            Some("inactive")
        } else if self.surgery_until > 0 {
            Some("surgery")
        } else if self.ward_plan_due_at > 0 {
            Some("ward_in_progress")
        } else if self.data()["wardPlan"].is_object() {
            Some(if self.ward_plan_complete() { "completed" } else { "ward_plan" })
        } else if self.outcome == "improved" {
            Some("completed")
        } else if !regimens::has_medication_route(self.data()) {
            Some("no_route")
        } else if !self.medication_ready() {
            Some("prerequisites")
        } else {
            None
        }
    }

    // A former care-only case may already have completed its required monitoring
    // before it gained a prescription route. Count only the same verified devices.
    fn reuse_preconversion_monitoring(&mut self) {
        let c = self.data();
        if self.treatment_tier != "monitoring"
            || self.outcome != "partial"
            || !self.stabilized
            || self.unstable
            || self.correct != Some(true)
            || c["correctDiagnosisId"] != self.diagnosis
            || !self.report.is_null()
            || self.devices_confirmed
            || !self.devices.is_empty()
            || !self.settled_drugs.is_empty()
            || c["wardPlan"].is_object()
            || c["carePlan"].as_array().is_some_and(|rows| !rows.is_empty())
            || !regimens::has_medication_route(c)
        {
            return;
        }
        let needed = ids(c, "correctDeviceIds");
        if !needed.is_empty()
            && needed.len() == self.settled_devices.len()
            && needed.iter().all(|id| self.settled_devices.contains(id))
        {
            self.devices = needed;
            self.devices_confirmed = true;
        }
    }

    pub(super) fn medication_missing(&self) -> Vec<&'static str> {
        let mut missing = Vec::new();
        let review = regimens::requires_review(self.data());
        if self.diagnosis.is_empty() || review && self.correct != Some(true) {
            missing.push(if review {
                "确认正确诊断"
            } else {
                "开具诊断"
            });
        }
        if review && !self.interviewed {
            missing.push("知情人访谈");
        }
        missing
    }

    pub(super) fn can_carry(&self) -> bool {
        self.data()["reassessment"].is_object()
            && self.reassessment_result.is_null()
            && !self.carried
            && self.status == "active"
            && self.slot.starts_with("wd-")
            && self.outcome == "improved"
            && self.stabilized
            && !self.unstable
            && self.correct == Some(true)
            && !self.treated_wrong_dx
            && self.report.is_null()
    }

    pub(super) fn reassessment_requirements(&self) -> Vec<&'static str> {
        let mut missing = Vec::new();
        if self.correct != Some(true) {
            missing.push("确认首诊诊断");
        }
        if self.outcome != "improved" || !self.stabilized || self.unstable {
            missing.push("完成首诊治疗并稳定病情");
        }
        if !self.slot.starts_with("wd-") {
            missing.push("收治入院");
        }
        if !self.interviewed {
            missing.push("完成知情人访谈");
        }
        let review = &self.data()["reassessment"];
        if ids(review, "requiredExamIds")
            .iter()
            .any(|id| !self.exams.iter().any(|e| e["id"] == *id))
        {
            missing.push(review["examPrompt"].as_str().unwrap_or("等待复评检查回报"));
        }
        missing
    }

    pub(super) fn ward_monitor_ready(&self) -> bool {
        self.stabilized
            && !self.unstable
            && ids(self.data(), "correctDeviceIds")
                .iter()
                .all(|id| self.settled_devices.contains(id))
    }

    fn ward_penalize(&mut self, count: i32) {
        self.ward_order_penalty = (self.ward_order_penalty + count * 3).min(30);
    }

    pub(super) fn ward_plan_complete(&self) -> bool {
        self.data()["wardPlan"].is_object()
            && self.outcome == "improved"
            && self.stabilized
            && !self.unstable
            && !self.treated_wrong_dx
            && self.correct == Some(true)
            && number(&self.ward_plan_result["medication"]) > 0
            && number(&self.ward_plan_result["care"]) == 10
    }

    fn treatment_complete(&self) -> bool {
        if self.data()["wardPlan"].is_object() {
            self.ward_plan_complete()
        } else {
            self.outcome == "improved"
        }
    }

    pub(super) fn ward_plan_requirements(&self) -> Vec<&'static str> {
        let mut missing = Vec::new();
        if self.correct != Some(true) {
            missing.push("确认首诊诊断");
        }
        if !self.ward_monitor_ready() {
            missing.push("完成首诊监护");
        }
        if !self.slot.starts_with("wd-") {
            missing.push("收治入院");
        }
        for (id, label) in [("renal", "等待肾功能回报"), ("abg", "等待血气分析回报")]
        {
            if ids(&self.data()["wardPlan"], "requiredExamIds")
                .iter()
                .any(|required| required == id)
                && !self.exams.iter().any(|exam| exam["id"] == id)
            {
                missing.push(label);
            }
        }
        if ids(&self.data()["wardPlan"], "requiredExamIds")
            .iter()
            .any(|id| {
                !matches!(id.as_str(), "renal" | "abg")
                    && !self.exams.iter().any(|exam| exam["id"] == *id)
            })
        {
            missing.push("等待其他留观检查回报");
        }
        missing
    }
}

impl Game {
    fn emit_clinical_feedback(
        &mut self,
        i: usize,
        kind: ClinicalFeedbackKind,
        text: String,
        hint_text: Option<String>,
        notice_kind: &str,
    ) {
        let notice = if self.settings["hintsEnabled"] == true {
            hint_text.as_ref().unwrap_or(&text)
        } else {
            &text
        }.clone();
        self.patients[i].clinical_feedback = Some(ClinicalFeedback { kind, text, hint_text });
        self.emit(notice_kind, Some(i), notice);
    }

    fn corrective(&mut self, i: usize, kind: ClinicalFeedbackKind, text: String) {
        self.emit_clinical_feedback(i, kind, text, None, "change");
    }

    fn streak_hit(&mut self, i: usize, diagnosis: bool) {
        let (counter, track, label) = if diagnosis {
            (&mut self.diag_streak, "diagnosis", "诊断")
        } else {
            (&mut self.tx_streak, "treatment", "治疗")
        };
        *counter = counter.saturating_add(1);
        let count = *counter;
        if count > 0 && count % 3 == 0 {
            let name = &self.patients[i].name;
            self.doctor.record_flat(&mut self.coins, self.now, name,
                format!("诊疗顺手 · {label} {count} 连击"), 20);
            self.doctor.adjust(-8, 0, 0, 5);
            self.last_feedback_events.push(json!({
                "kind":"streak_bonus", "track":track, "count":count,
                "coinsDelta":20, "stressDelta":-8, "patient":i
            }));
        }
    }

    fn reward_treatment(&mut self, i: usize, extra: i32) {
        let p = &self.patients[i];
        let score = number(&assessment(p, false)["totalScore"]);
        self.doctor.success(&mut self.coins, self.now, p, score, extra);
        if !p.treated_wrong_dx && !p.prior_success {
            self.streak_hit(i, false);
        }
    }

    pub(crate) fn clinical(
        &mut self,
        i: usize,
        kind: &str,
        choices: Vec<String>,
    ) -> Result<(), String> {
        let single = || match choices.as_slice() {
            [id] => Ok(id.as_str()),
            _ => Err("请选择一项"),
        };
        let night = self.level % 2 == 0;
        let p = &mut self.patients[i];
        let c = p.data();
        let cost = match kind {
            "interview" => {
                if !c["interview"].is_object() || p.interviewed || !choices.is_empty() {
                    return Err("没有可追加的知情人访谈".into());
                }
                p.interviewed = true;
                5
            }
            "care" => {
                let id = single()?;
                if id == UNPLANNED_REFERRAL
                    && !c["carePlan"]
                        .as_array()
                        .is_some_and(|rows| !rows.is_empty())
                {
                    self.tx_streak = 0;
                    self.reject_unsupported_order(i, "评估转介", ClinicalFeedbackKind::Referral);
                    return Ok(());
                }
                let option = c["carePlan"]
                    .as_array()
                    .and_then(|rows| rows.iter().find(|o| o["id"] == id))
                    .ok_or("无效的转介方案")?;
                if p.outcome == "improved" {
                    return Err("已完成治疗，不能重复转介结算".into());
                }
                if has_specialty(c) {
                    if p.correct != Some(true) {
                        return Err("请先确认首诊诊断".into());
                    }
                    if !ids(c, "correctDeviceIds").is_empty() && p.treatment_tier != "monitoring" {
                        return Err("请先落实当前病例的床旁监护与支持".into());
                    }
                }
                let id = option["id"].as_str().unwrap().to_owned();
                let due_at = self.now + self.minutes(10);
                self.patients[i].clear_feedback(ClinicalFeedbackKind::Referral);
                self.patients[i].pending_referral = Some(PendingReferral { id, due_at });
                self.leave_for_service(i, "referring");
                self.emit("referral", Some(i), "已开具转介，患者离床前往评估".into());
                return Ok(());
            }
            "reassess" => {
                let id = single()?;
                if id == UNPLANNED_OBSERVATION
                    && !c["reassessment"].is_object()
                    && !c["wardPlan"].is_object()
                {
                    self.reject_unsupported_order(i, "留观", ClinicalFeedbackKind::Reassessment);
                    return Ok(());
                }
                let option = c["reassessment"]["options"]
                    .as_array()
                    .and_then(|rows| rows.iter().find(|o| o["id"] == id))
                    .ok_or("无效的复评方案")?;
                if !p.reassessment_result.is_null() {
                    return Err("留观复评已提交".into());
                }
                if p.diagnosis.is_empty() {
                    return Err("请先开具诊断".into());
                }
                if !p.reassessment_requirements().is_empty() {
                    self.corrective(i, ClinicalFeedbackKind::Reassessment,
                        "复评条件未齐，本次不计分，完成后可重试。".into());
                    return Ok(());
                }
                let points = number(&option["points"]);
                p.reassessment_result = json!({"label":option["label"],"points":points});
                self.stats.completeness_score += points;
                let text = format!("留观复评 · 当班基础分 +{points}");
                if points < 10 {
                    self.corrective(i, ClinicalFeedbackKind::Reassessment, text);
                } else {
                    p.clear_feedback(ClinicalFeedbackKind::Reassessment);
                    self.emit("change", Some(i), text);
                }
                5
            }
            "physical" => {
                if p.physical {
                    return Err("已经完成查体".into());
                }
                p.physical = true;
                self.doctor.record(&mut self.coins, self.now, &p.name, "体格检查".into(), 10);
                self.doctor.adjust(-1, 0, 0, 0);
                10
            }
            "exam" => return self.examine(i, choices),
            "diagnosis" => {
                let id = single()?;
                if p.carried {
                    return Err("交接患者已完成首诊，请继续留观复评".into());
                }
                // 诊断更正或返院后再次开具诊断时，先撤销上一笔计分，避免同一患者重复累计。
                match p.correct {
                    Some(true) => {
                        self.stats.correct_diagnoses = (self.stats.correct_diagnoses - 1).max(0)
                    }
                    Some(false) => {
                        self.stats.wrong_diagnoses = (self.stats.wrong_diagnoses - 1).max(0)
                    }
                    None => {}
                }
                p.clear_feedback(ClinicalFeedbackKind::Diagnosis);
                let changed = p.diagnosis != id;
                p.diagnosis = id.into();
                // 改诊断后清掉尚未结算的旧医嘱；已结算的治疗不撤回。
                if changed && p.outcome != "improved" {
                    // A completed device monitoring order is retained, including
                    // its extra-order warning. Only an unresolved order is invalidated.
                    if p.treatment_tier != "monitoring" {
                        p.clear_feedback(ClinicalFeedbackKind::Treatment);
                    }
                    p.drugs.clear();
                    p.devices.clear();
                    p.drugs_confirmed = false;
                    p.devices_confirmed = false;
                }
                let correct = c["correctDiagnosisId"] == id;
                p.correct = Some(correct);
                if correct {
                    self.stats.correct_diagnoses += 1;
                } else {
                    self.stats.wrong_diagnoses += 1;
                }
                if !self.collection.contains(&p.case) {
                    self.collection.push(p.case);
                }
                if correct && !p.diag_rewarded {
                    p.diag_rewarded = true;
                    self.doctor.record(&mut self.coins, self.now, &p.name, "诊断准确".into(), 15);
                    self.streak_hit(i, true);
                } else if !correct {
                    self.diag_streak = 0;
                    let evidence = p.physical || p.exams.iter().any(|e| {
                        e["id"].as_str().is_some_and(|id| is_recommended_exam(c, id))
                    });
                    let clue = if evidence {
                        "诊断存疑 · 与当前查体或已回报检查线索存在出入，可对照通俗解读重新核对。"
                    } else {
                        "诊断存疑 · 客观依据尚不足，建议先开具关键辅助检查后再判断。"
                    };
                    self.corrective(i, ClinicalFeedbackKind::Diagnosis, clue.into());
                }
                self.advance_for(5, doctor::Activity::Diagnosis { correct });
                return Ok(());
            }
            "consult" if !c["wardPlan"].is_object() => {
                let dept = single()?;
                let target = &diagnosis(p).ok_or("请先给出诊断")?["primaryDept"];
                if *target == self.department || dept == self.department {
                    return Err("本科无需会诊".into());
                }
                let d = departments()
                    .iter()
                    .find(|d| d["id"] == dept)
                    .ok_or("没有该会诊科室")?;
                if *target == dept {
                    self.stats.consults += 1;
                    p.consulted = true;
                    p.clear_feedback(ClinicalFeedbackKind::Consult);
                    p.stabilized = true;
                    self.emit(
                        "change",
                        Some(i),
                        format!("会诊成功 · {}", d["name"].as_str().unwrap_or(dept)),
                    );
                } else {
                    self.stats.wrong_treatments += 1;
                    self.corrective(i, ClinicalFeedbackKind::Consult, "该科室无法处理此问题".into());
                }
                if night {
                    25
                } else {
                    20
                }
            }
            "ward_plan" => {
                let plan = &c["wardPlan"];
                let options = plan["options"].as_array().ok_or("本病例没有留观处置")?;
                if p.ward_plan_complete() {
                    return Err("已完成留观处置".into());
                }
                if p.diagnosis.is_empty() {
                    return Err("请先开具诊断".into());
                }
                let mut duration = 0;
                for (n, id) in choices.iter().enumerate() {
                    if choices[..n].contains(id) {
                        return Err("选项重复".into());
                    }
                    let row = options
                        .iter()
                        .find(|row| row["id"] == *id)
                        .ok_or("未知留观医嘱")?;
                    // Concurrent game orders reserve the bed until the longest order is finished.
                    duration = duration.max(number(&row["durationMin"]).max(1));
                }
                if !p.ward_plan_requirements().is_empty() {
                    self.corrective(i, ClinicalFeedbackKind::Ward,
                        "留观处置条件未齐，本次不计分，完成后可重试。".into());
                    return Ok(());
                }
                if duration == 0 {
                    return Err("至少选择一项留观处置".into());
                }
                p.clear_feedback(ClinicalFeedbackKind::Ward);
                p.ward_plan_due_at = self.now + duration;
                p.ward_plan_orders = choices;
                self.emit(
                    "change",
                    Some(i),
                    format!("留观处置开始，预计 {duration} 分钟，期间保留床位"),
                );
                return Ok(());
            }
            "drug" if c["wardPlan"].is_object() => return Err(WARD_DRUG_REDIRECT.into()),
            "device" | "consult" if c["wardPlan"].is_object() => {
                if p.ward_plan_complete() {
                    return Err("已完成留观处置".into());
                }
                match kind {
                    "device" => {
                        if choices.is_empty() {
                            return Err("请选择仪器".into());
                        }
                        let needed = ids(c, "correctDeviceIds");
                        let unexpected =
                            choices.iter().filter(|id| !needed.contains(id)).count() as i32;
                        p.ward_penalize(unexpected);
                        if needed.iter().all(|id| choices.contains(id)) {
                            if p.critical && !p.stabilized {
                                self.stats.stabilized += 1;
                            }
                            p.stabilized = true;
                            p.unstable = false;
                            p.countdown = 0;
                            p.outcome = "partial".into();
                            p.treatment_tier = "ward_monitoring".into();
                            p.treated_wrong_dx = false;
                            p.settled_devices = choices;
                            p.settled_score = treatment_score(p).0;
                            if unexpected == 0 {
                                p.clear_feedback(ClinicalFeedbackKind::Ward);
                                self.emit("change", Some(i), "首诊监护已完成，仍需留观治疗。".into());
                            } else {
                                self.corrective(i, ClinicalFeedbackKind::Ward, format!(
                                    "首诊监护已完成；额外仪器 {unexpected} 项已扣分，仍需留观治疗。"));
                            }
                        } else {
                            self.corrective(i, ClinicalFeedbackKind::Ward,
                                if unexpected == 0 {
                                    "监护仪器未选全，仍可补齐。".into()
                                } else {
                                    format!("监护未完成；不适用仪器 {unexpected} 项已扣分。")
                                });
                        }
                        10
                    }
                    _ => {
                        let id = single()?;
                        if p.diagnosis.is_empty()
                            || !departments()
                                .iter()
                                .any(|dept| dept["id"] == id && dept["id"] != self.department)
                        {
                            return Err("请先诊断并选择可会诊的科室".into());
                        }
                        if ids(c, "wardConsultDeptIds").iter().any(|dept| dept == id) {
                            if !p.consulted {
                                p.consulted = true;
                                self.stats.consults += 1;
                            }
                            p.clear_feedback(ClinicalFeedbackKind::Consult);
                            self.emit("change", Some(i), "会诊意见已记录；仍需在留观处置中选择实际方案。".into());
                        } else {
                            p.ward_penalize(1);
                            self.corrective(i, ClinicalFeedbackKind::Consult, "会诊科室不适合本次处置，已扣分。".into());
                        }
                        if night {
                            25
                        } else {
                            20
                        }
                    }
                }
            }
            "drug" | "device" => {
                if kind == "drug" {
                    if !regimens::has_medication_route(c) {
                        return Err("本病例没有用药治疗路线".into());
                    }
                    if !p.medication_ready() {
                        return Err(format!(
                            "用药前请完成：{}",
                            p.medication_missing().join("、")
                        ));
                    }
                    if regimens::single_selection(c) {
                        single()?;
                    }
                } else if ids(c, "correctDeviceIds").is_empty() || choices.is_empty() {
                    return Err("本病例没有可提交的仪器医嘱".into());
                }
                if p.outcome == "improved" {
                    return Err("患者已完成有效治疗".into());
                }
                if kind == "drug" {
                    if choices.is_empty() || p.diagnosis.is_empty() {
                        return Err("请先诊断并选择药物".into());
                    }
                    p.reuse_preconversion_monitoring();
                    p.drugs = choices;
                    p.drugs_confirmed = true;
                } else {
                    p.devices = choices;
                    p.devices_confirmed = true;
                }
                p.referral.clear();
                p.clear_feedback(ClinicalFeedbackKind::Treatment);
                // Evaluation can consume the selections, stabilize the patient, or apply
                // a correction. Capture eligibility first but keep ordinary settlement first.
                let eligible = qualifies_rescue_extension(p, kind);
                self.evaluate_orders(i);
                let p = &mut self.patients[i];
                if eligible && active_rescue_window(p) {
                    p.critical_rescue_extension_used = true;
                    p.countdown = p.countdown.saturating_add(RESCUE_EXTENSION_MINUTES);
                    self.emit("change", Some(i), format!(
                        "病情暂时稳定，抢救时间 +{RESCUE_EXTENSION_MINUTES} 分钟（仍需完成治疗）"
                    ));
                }
                if kind == "drug" {
                    5
                } else {
                    10
                }
            }
            "surgery" => {
                if !p.critical && !p.slot.starts_with("wd-") {
                    return Err("请先收治入院".into());
                }
                let id = single()?;
                if has_specialty(c) && !surgery_choices(c).iter().any(|s| s["id"] == id) {
                    return Err("本病例未开放该手术".into());
                }
                let s = all_surgeries()
                    .iter()
                    .find(|s| s["id"] == id)
                    .ok_or("术式不可用")?;
                let duration = number(&s["durationMin"]).max(15);
                p.clear_feedback(ClinicalFeedbackKind::Surgery);
                p.surgery_id = id.into();
                if surgery_plan(c).is_null() {
                    self.doctor.surgery(&mut self.coins, self.now, p);
                }
                // 医生只在术前准备阶段耗时，手术本身与其他患者的诊疗并行。
                p.surgery_until = self.now + 10 + duration;
                self.advance(10, false);
                if self.phase == "game" && self.patients[i].surgery_until > 0 {
                    self.patients[i].surgery_until = self.now + duration;
                    self.emit(
                        "surgery_sched",
                        Some(i),
                        format!("已预约手术 · 预计 {duration} 分钟后回床"),
                    );
                }
                return Ok(());
            }
            "admit" | "expedite" => {
                if !p.slot.starts_with("op-") {
                    return Err("患者已在病房".into());
                }
                let slot = match (kind, self.free_slot(true, false)) {
                    ("admit", Some(s)) => s,
                    ("expedite", None) => {
                        let j = single()?.parse::<usize>().map_err(|_| "请选择患者")?;
                        let target = self
                            .patients
                            .get(j)
                            .filter(|p| {
                                p.status == "active"
                                    && p.slot.starts_with("wd-")
                                    && p.surgery_until == 0
                                    && p.ward_plan_due_at == 0
                            })
                            .ok_or("无法为此患者办理出院")?;
                        let s = target.slot.clone();
                        self.discharge(j);
                        s
                    }
                    ("admit", None) => return Err("病房已满，请申请转科或加急腾床".into()),
                    _ => return Err("病房尚有空床".into()),
                };
                let p = &mut self.patients[i];
                p.slot = slot;
                p.needs_admission = true;
                p.admitted = true;
                self.emit("admit", Some(i), "已收治入院".into());
                15
            }
            "transfer" => {
                p.status = "transferred_out".into();
                p.slot.clear();
                self.emit("followup", Some(i), "已申请转科".into());
                15
            }
            "discharge" => {
                self.discharge(i);
                if self.assign_available_referral_returns() {
                    self.refresh_rating();
                }
                self.finish_empty_overtime();
                return Ok(());
            }
            _ => return Err("未知诊疗操作".into()),
        };
        self.advance(cost, false);
        Ok(())
    }

    /// Checks and referrals are off-bed services during the same visit.
    fn leave_for_service(&mut self, i: usize, status: &str) {
        let p = &mut self.patients[i];
        p.exam_from_ward = p.slot.starts_with("wd-");
        p.status = status.into();
        p.slot.clear();
        if self.now >= self.end {
            self.register_exam_followthrough();
            self.finish_empty_overtime();
        } else {
            self.assign_waiting();
        }
    }

    pub(crate) fn settle_referral(&mut self, i: usize) {
        let p = &mut self.patients[i];
        let Some(pending) = p.pending_referral.take() else { return };
        if p.status != "referring" { return; }
        let option = p.data()["carePlan"].as_array().and_then(|rows| rows.iter().find(|o| o["id"] == pending.id));
        if let Some(option) = option {
            p.referral = option["label"].as_str().unwrap_or_default().into();
            if option["correct"] == true {
                p.clear_feedback(ClinicalFeedbackKind::Referral);
                // 走非药物路线时只结算本次评估，不把之前的失败医嘱当作有效处方。
                if p.treatment_tier != "monitoring" {
                    p.clear_feedback(ClinicalFeedbackKind::Treatment);
                    p.settled_devices.clear();
                }
                p.outcome = "improved".into();
                p.treatment_tier = "referral".into();
                p.treated_wrong_dx = false;
                p.drugs.clear();
                p.devices.clear();
                p.settled_drugs.clear();
                p.drugs_confirmed = false;
                p.devices_confirmed = false;
                if p.critical && !p.stabilized {
                    self.stats.stabilized += 1;
                }
                p.stabilized = true;
                p.unstable = false;
                p.countdown = 0;
                p.severity = (p.severity - 1).max(0);
                p.settled_score = treatment_score(p).0;
                self.stats.correct_treatments += 1;
                self.reward_treatment(i, 0);
                self.emit("change", Some(i), "评估转介完成".into());
            } else {
                self.stats.wrong_treatments += 1;
                self.tx_streak = 0;
                self.corrective(i, ClinicalFeedbackKind::Referral, "转介方向不符，可重新选择".into());
            }
        }
        let p = &mut self.patients[i];
        p.status = "waiting".into();
        p.referral_returning = true;
        p.spawn = self.now;
        p.wait = 0;
        self.assign_waiting();
        if self.patients[i].status == "waiting" {
            self.emit("referral", Some(i), "转介结果已回，等候空位续诊".into());
        }
    }

    fn examine(&mut self, i: usize, choices: Vec<String>) -> Result<(), String> {
        let mut pending = Vec::new();
        let p = &self.patients[i];
        for id in choices {
            if p.exams.iter().any(|e| e["id"] == id)
                || p.pending_exams.iter().any(|e| e.id == id)
                || pending.iter().any(|e: &PendingExam| e.id == id)
            {
                continue;
            }
            let check = checks_for(&self.department)
                .iter()
                .find(|e| e["id"] == id)
                .ok_or("未知检查项目")?;
            pending.push(PendingExam {
                id,
                due_at: self.now + self.exam_minutes(number(&check["timeCost"])),
            });
        }
        if !pending.is_empty() {
            let p = &mut self.patients[i];
            if p.pending_exams.is_empty() {
                p.exam_batch_done.clear();
            }
            p.pending_exams.extend(pending);
            self.leave_for_service(i, "examining");
        }
        Ok(())
    }

    pub(crate) fn settle_exams(&mut self, i: usize, due_at: i32) {
        let p = &mut self.patients[i];
        if !matches!(p.status.as_str(), "active" | "waiting" | "examining") {
            p.pending_exams.clear();
            p.exam_batch_done.clear();
            return;
        }
        let mut due = Vec::new();
        p.pending_exams.retain(|exam| {
            if exam.due_at <= due_at {
                due.push(exam.clone());
                false
            } else {
                true
            }
        });
        due.sort_by_key(|exam| exam.due_at);
        let c = p.data();
        let mut names = Vec::new();
        for exam in due {
            if p.exams.iter().any(|e| e["id"] == exam.id) {
                continue;
            }
            let Some(check) = checks_for(&self.department)
                .iter()
                .find(|e| e["id"] == exam.id)
            else {
                continue;
            };
            p.exams.push(json!({"id":exam.id,"result":exam_result(c,&exam.id),
                "timeCost":check["timeCost"],"displayName":check["displayName"],"completedAt":exam.due_at}));
            let name = check["displayName"].as_str().unwrap_or_default();
            names.push(name);
            if is_recommended_exam(c, &exam.id) && !p.prior_exams.contains(&exam.id) {
                self.doctor.exam(&mut self.coins, exam.due_at, p, name);
            }
            let initial = number(&c["complexityProgression"][0]);
            let recommended_done = p
                .exams
                .iter()
                .filter_map(|e| e["id"].as_str())
                .filter(|id| is_recommended_exam(c, id))
                .count();
            if is_recommended_exam(c, &exam.id)
                && recommended_done > 2
                && initial != 0
                && p.complexity > initial
            {
                p.complexity = initial.max(-100);
                p.face = c["faceProgression"][1]
                    .as_str()
                    .unwrap_or(&p.face)
                    .to_owned();
            }
        }
        for name in names {
            if !name.is_empty() && !p.exam_batch_done.iter().any(|n| n == name) {
                p.exam_batch_done.push(name.to_owned());
            }
        }
        let returning = p.status == "examining" && p.pending_exams.is_empty();
        if returning {
            p.status = "waiting".into();
            p.exam_returning = true;
            p.spawn = self.now;
            p.wait = 0;
            self.assign_waiting();
            if self.patients[i].status == "waiting" {
                let done = std::mem::take(&mut self.patients[i].exam_batch_done);
                let msg = if done.is_empty() {
                    "检查已全部完成，等候空位续诊".into()
                } else {
                    format!("检查结果已回报：{}，等候空位续诊", done.join("、"))
                };
                self.emit("lab", Some(i), msg);
            }
        }
    }

    fn evaluate_orders(&mut self, i: usize) {
        let p = &mut self.patients[i];
        let c = p.data();
        let plans = regimens::scored_plans(p);
        let devices = ids(c, "correctDeviceIds");
        if (regimens::has_medication_route(c) && !p.drugs_confirmed)
            || (!devices.is_empty() && !p.devices_confirmed)
        {
            return;
        }
        let extra_devices = p.devices.iter().filter(|d| !devices.contains(d)).count() as i32;
        let drug_plan = plans
            .iter()
            .filter(|plan| plan.drugs.iter().all(|id| p.drugs.contains(id)))
            .min_by_key(|plan| (plan.penalty, std::cmp::Reverse(plan.drugs.len())));
        let complete = drug_plan.filter(|_| devices.iter().all(|id| p.devices.contains(id)));
        // In care-only cases, devices stabilize the patient but cannot replace the care plan.
        if !devices.is_empty()
            && !regimens::has_medication_route(c)
            && c["carePlan"]
                .as_array()
                .is_some_and(|plans| !plans.is_empty())
            && complete.is_some()
            && harmful(p) == 0
        {
            if p.critical && !p.stabilized {
                self.stats.stabilized += 1;
            }
            p.stabilized = true;
            p.unstable = false;
            p.countdown = 0;
            p.outcome = "partial".into();
            p.treatment_tier = "monitoring".into();
            p.settled_devices = std::mem::take(&mut p.devices);
            p.devices_confirmed = false;
            p.settled_score = treatment_score(p).0;
            let base = format!("{}。", device_stage_feedback(c));
            if extra_devices > 0 {
                // The extra-order warning stays relevant even after the later
                // referral. Do not persist the transient "still needs referral" text.
                let warning = order_warnings(0, 0, extra_devices);
                p.clinical_feedback = Some(ClinicalFeedback {
                    kind: ClinicalFeedbackKind::Treatment, text: warning.clone(), hint_text: None,
                });
                self.emit("change", Some(i), format!("{base}{warning}"));
            } else {
                p.clear_feedback(ClinicalFeedbackKind::Treatment);
                self.emit("change", Some(i), base);
            }
            return;
        }
        let mut reward = None;
        let corrective;
        let mut hint_result = None;
        let result = if let Some(plan) = complete {
            let wrong_dx = p.correct != Some(true);
            p.treated_wrong_dx = wrong_dx;
            if !wrong_dx {
                self.stats.correct_treatments += 1;
            }
            if p.critical {
                if !p.stabilized {
                    self.stats.stabilized += 1;
                }
                p.countdown = 0;
            } else if c["canBecomeCritical"] == true {
                p.prevented = true;
            }
            p.stabilized = true;
            p.unstable = false;
            if unstable_face(p) {
                p.face = "F1".into();
            }
            p.outcome = "improved".into();
            p.treatment_tier = plan.tier.into();
            p.harmful = harmful(p);
            let decoys = ids(c, "decoyDrugIds");
            let helpful: std::collections::HashSet<&str> = plans
                .iter()
                .flat_map(|pl| pl.drugs.iter().map(String::as_str))
                .filter(|id| *id != "no_drug" && !decoys.iter().any(|d| d == id))
                .collect();
            p.helpful_extras = p
                .drugs
                .iter()
                .filter(|d| !plan.drugs.contains(d) && helpful.contains(d.as_str()))
                .count() as i32;
            p.extras = p
                .drugs
                .iter()
                .filter(|d| {
                    !plan.drugs.contains(d)
                        && !helpful.contains(d.as_str())
                        && !decoys.contains(d)
                        && d.as_str() != "no_drug"
                })
                .count() as i32;
            self.stats.harmful += p.harmful;
            self.stats.extras += p.extras;
            // 沿用原版的复杂度上限，治疗成功只降低一级严重程度。
            p.severity = (p.severity - 1).max(0);
            let extra_drugs =
                p.extras + p.drugs.iter().filter(|d| decoys.contains(d)).count() as i32;
            if !p.drugs.is_empty() || !p.devices.is_empty() {
                p.settled_drugs = p.drugs.clone();
                p.settled_devices = p.devices.clone();
            }
            let (tx_pts, _) = treatment_score(p);
            p.settled_score = tx_pts;
            reward = Some(extra_drugs + extra_devices);
            let base = completed_treatment_feedback(p, plan.penalty, tx_pts);
            // Keep existing outcome and score; risk and unnecessary choices are
            // important even when the required combination was present.
            let risky_devices = ids(c, "decoyDeviceIds");
            let extra_nonrisk_devices = p.devices.iter()
                .filter(|d| !devices.contains(d) && !risky_devices.contains(d)).count() as i32;
            let warning = order_warnings(p.harmful, p.extras, extra_nonrisk_devices);
            corrective = wrong_dx || !warning.is_empty();
            if warning.is_empty() { base } else { format!("{base}。{warning}") }
        } else {
            corrective = true;
            let decoy = ids(c, "decoyDrugIds").iter().any(|id| p.drugs.contains(id))
                || ids(c, "decoyDeviceIds").iter().any(|id| p.devices.contains(id));
            let extra_warning = if decoy { String::new() } else { order_warnings(0, 0, extra_devices) };
            let clue = if decoy {
                "处方包含不适用或存在风险的药物/仪器，请核对禁忌与适应症。".to_owned()
            } else {
                incomplete_order_clue(
                    p,
                    &plans,
                    drug_plan.is_some(),
                    &devices,
                    false,
                ) + &extra_warning
            };
            let hint_clue = if !decoy {
                let named = incomplete_order_clue(p, &plans, drug_plan.is_some(), &devices, true) + &extra_warning;
                (named != clue).then_some(named)
            } else { None };
            let is_partial = !decoy && harmful(p) == 0
                && (!p.drugs.is_empty() || !p.devices.is_empty())
                && plans.iter().any(|plan| {
                    p.drugs.iter().all(|d| plan.drugs.contains(d))
                        && p.devices.iter().all(|d| devices.contains(d))
                });
            if is_partial {
                p.outcome = "partial".into();
                p.treatment_tier.clear();
                hint_result = hint_clue.map(|hint| format!("治疗不完整 · {hint}"));
                format!("治疗不完整 · {clue}")
            } else {
                self.stats.wrong_treatments += 1;
                self.tx_streak = 0;
                let forgive = matches!(self.difficulty.as_str(), "easy" | "normal")
                    && !p.first_wrong_tx_forgiven;
                p.treatment_tier.clear();
                p.complexity = (p.complexity - if forgive { 4 } else { 12 }).max(-100);
                if p.critical && p.countdown > 0 {
                    let cd = p.countdown;
                    p.countdown = cd.min((cd - if forgive { 5 } else { 20 }).max(5));
                }
                if forgive {
                    p.first_wrong_tx_forgiven = true;
                    p.outcome = "partial".into();
                    self.doctor.adjust(4, 0, -2, -2);
                    hint_result = hint_clue.map(|hint| format!("{hint}（首次调整提醒：病情尚未明显恶化，请按提示修正处方）"));
                    format!("{clue}（首次调整提醒：病情尚未明显恶化，请按提示修正处方）")
                } else {
                    p.outcome = "worsened".into();
                    p.severity = (p.severity + 1).min(5);
                    // 单纯选错仪器不能算错药，缺少联合方案的一部分也不能按错药处罚。
                    let wrong_drugs = plans
                        .iter()
                        .map(|plan| p.drugs.iter().filter(|d| !plan.drugs.contains(d)).count())
                        .min()
                        .unwrap_or(p.drugs.len());
                    self.doctor
                        .worsening(&mut self.coins, self.now, p, wrong_drugs, extra_devices);
                    hint_result = hint_clue.map(|hint| format!("治疗后病情加重 · {hint}"));
                    format!("治疗后病情加重 · {clue}")
                }
            }
        };
        if !p.drugs.is_empty() || !p.devices.is_empty() {
            p.settled_drugs = p.drugs.clone();
            p.settled_devices = p.devices.clone();
        }
        if let Some(extra) = reward {
            self.reward_treatment(i, extra);
        }
        let p = &mut self.patients[i];
        p.devices.clear();
        p.drugs.clear();
        p.devices_confirmed = false;
        p.drugs_confirmed = false;
        if corrective {
            self.emit_clinical_feedback(i, ClinicalFeedbackKind::Treatment, result, hint_result, "change");
        } else {
            p.clear_feedback(ClinicalFeedbackKind::Treatment);
            p.clear_feedback(ClinicalFeedbackKind::Referral);
            self.emit("change", Some(i), result);
        }
    }

    fn reject_unsupported_order(&mut self, i: usize, order: &str, kind: ClinicalFeedbackKind) {
        self.stats.completeness_score -= UNSUPPORTED_ORDER_POINTS;
        let charged =
            self.doctor
                .unsupported_order(&mut self.coins, self.now, &self.patients[i], order);
        self.corrective(i, kind, format!(
            "本病例无需{order}：基础分 -{UNSUPPORTED_ORDER_POINTS}，金币 -{charged}，压力 +{}",
            doctor::UNSUPPORTED_ORDER_STRESS
        ));
        self.refresh_score();
        self.check_stress();
    }

    pub(crate) fn settle_ward_plan(&mut self, i: usize) {
        let p = &mut self.patients[i];
        p.ward_plan_due_at = 0;
        let choices = std::mem::take(&mut p.ward_plan_orders);
        if p.status != "active" || !p.slot.starts_with("wd-") {
            return;
        }
        let Some(options) = p.data()["wardPlan"]["options"].as_array() else {
            return;
        };
        let selected: Vec<_> = choices
            .iter()
            .filter_map(|id| options.iter().find(|row| row["id"] == *id))
            .collect();
        let meds: Vec<_> = selected
            .iter()
            .filter(|row| row["group"] == "drug")
            .collect();
        let medication = if meds.len() == 1 {
            number(&meds[0]["points"])
        } else {
            0
        };
        let care: i32 = selected
            .iter()
            .filter(|row| row["group"] == "care")
            .map(|row| number(&row["points"]))
            .sum();
        let labels: Vec<_> = selected.iter().map(|row| row["label"].clone()).collect();
        if medication == 0 && !meds.is_empty() {
            p.ward_penalize(meds.len() as i32);
        }
        let legacy_already_counted =
            p.outcome == "improved" && p.treatment_tier == "first_line" && !p.treated_wrong_dx;
        p.ward_plan_result =
            json!({"medication":medication,"care":care,"labels":labels,"choices":choices});
        let complete = medication > 0 && care == 10 && p.ward_plan_requirements().is_empty();
        if complete {
            p.outcome = "improved".into();
            p.treatment_tier = "ward_treatment".into();
            if !legacy_already_counted {
                self.stats.correct_treatments += 1;
            }
        } else {
            p.outcome = "partial".into();
        }
        p.settled_score = treatment_score(p).0;
        if complete && !legacy_already_counted {
            self.reward_treatment(i, 0);
        }
        let status = if complete {
            "留观治疗完成，病情已稳定"
        } else {
            "留观方案未完成，可调整后重试"
        };
        let mut text = format!("{status}：用药 {medication}/10 · 处置 {care}/10");
        if meds.len() > 1 {
            text.push_str("；留观用药仅可选择一种。");
        } else if medication == 0 && !meds.is_empty() {
            text.push_str("；所选留观用药未取得有效分。");
        }
        if complete {
            self.patients[i].clear_feedback(ClinicalFeedbackKind::Ward);
            self.emit("change", Some(i), text);
        } else {
            self.corrective(i, ClinicalFeedbackKind::Ward, text);
        }
    }

    pub(crate) fn settle_surgery(&mut self, i: usize) {
        let windows = self.critical_windows();
        let p = &mut self.patients[i];
        if p.surgery_until == 0 {
            return;
        }
        let early = self.now < p.surgery_until;
        p.surgery_until = 0;
        let plan = surgery_plan(p.data());
        let operation = all_surgeries()
            .iter()
            .find(|s| s["id"] == p.surgery_id)
            .and_then(|s| s["displayName"].as_str())
            .unwrap_or(&p.surgery_id);
        let (kind, summary) = if p.surgery_done {
            self.stats.redundant_surgeries += 1;
            p.complexity = (p.complexity - 6).max(-100);
            p.severity = tier(p.complexity);
            ("redundant", format!("{operation} 重复手术（基础分 -30）"))
        } else if plan["correctId"] == p.surgery_id {
            self.stats.successful_surgeries += 1;
            self.stats.wrong_surgeries = (self.stats.wrong_surgeries - p.wrong_surgeries).max(0);
            let offset = if p.wrong_surgeries > 0 {
                "，已抵消此前手术失误扣分"
            } else {
                ""
            };
            p.wrong_surgeries = 0;
            p.surgery_done = true;
            p.complexity = (p.complexity + 35).min(-10);
            p.severity = tier(p.complexity);
            if p.critical && !p.stabilized {
                self.stats.stabilized += 1;
            }
            p.stabilized = true;
            p.unstable = false;
            p.prevented = true;
            p.countdown = 0;
            p.face = format!("F{}", p.severity);
            (
                "success",
                format!("{operation} 术式得当，病情明显好转（基础分 +50{offset}）"),
            )
        } else {
            self.stats.wrong_surgeries += 1;
            p.wrong_surgeries += 1;
            p.complexity = (p.complexity - 16).max(-100);
            p.severity = tier(p.complexity).max(p.severity + 1).min(5);
            if p.critical {
                // Only a previously stabilized patient with a stopped clock starts
                // a new period. A wrong surgery must never lengthen a live countdown.
                let cd = if p.stabilized && p.countdown == 0 {
                    p.critical_rescue_extension_used = false;
                    windows.for_case(p.data())
                } else {
                    p.countdown
                };
                p.countdown = cd.min(cd.saturating_sub(15).max(15));
            }
            p.stabilized = false;
            p.unstable = true;
            p.face = format!("F{}", p.severity);
            if plan.is_null() {
                (
                    "unindicated",
                    format!("{operation} 无手术指征过度手术，术后病情加重（基础分 -60）"),
                )
            } else {
                (
                    "wrong",
                    format!("{operation} 术式不当，术后病情恶化（基础分 -60，可重新预约补救）"),
                )
            }
        };
        let completed = format!("{:02}:{:02}", self.now / 60 % 24, self.now % 60);
        // 病历保留每次结算结果。后续预约会覆盖当前术式，旧记录仍需显示原术式和完成时刻。
        p.surgery_history.push(json!({
            "surgeryId":p.surgery_id, "displayName":operation, "summary":summary,
            "kind":kind,"outcome":kind,
            "completedAt":completed,"earlyAtHandoff":early
        }));
        if kind == "success" {
            p.clear_feedback(ClinicalFeedbackKind::Surgery);
            self.emit("surgery_ok", Some(i), summary);
        } else {
            self.emit_clinical_feedback(i, ClinicalFeedbackKind::Surgery, summary, None, "surgery_warn");
        }
        self.refresh_rating();
    }
}

// Warnings describe submitted unnecessary/risky choices without naming an
// answer or treating all extra instruments as contraindicated.
fn order_warnings(risky: i32, extra_drugs: i32, extra_devices: i32) -> String {
    let mut warnings = Vec::new();
    if risky > 0 {
        warnings.push(format!("处方包含不适用或存在风险的药物/仪器 {risky} 项，请核对禁忌与适应症"));
    }
    if extra_drugs > 0 {
        warnings.push(format!("额外药物 {extra_drugs} 项"));
    }
    if extra_devices > 0 {
        warnings.push(format!("额外仪器 {extra_devices} 项"));
    }
    if warnings.is_empty() { String::new() } else { format!("{}。", warnings.join("；")) }
}

// Describe each incomplete side independently, without changing which combinations
// qualify as effective or which incomplete submissions incur a penalty.
fn incomplete_order_clue(
    p: &Patient,
    plans: &[regimens::ScoredPlan],
    drugs_covered: bool,
    required_devices: &[String],
    show_hint: bool,
) -> String {
    let mut issues = Vec::new();
    if !drugs_covered && regimens::has_medication_route(p.data()) {
        // Only a regimen containing every selected drug can be safely described as
        // needing additions. Never union alternative plans or imply a mixed plan is valid.
        let compatible = plans
            .iter()
            .filter(|plan| p.drugs.iter().all(|id| plan.drugs.contains(id)))
            .min_by_key(|plan| (plan.penalty, plan.drugs.len()));
        let mut issue = if compatible.is_some() {
            "药物方案不完整（核心对因药物或配套用药仍有缺项）".to_owned()
        } else {
            "药物方案与有效组合不符（核心对因药物或配套用药），请结合诊断与检查线索重新配伍".to_owned()
        };
        if show_hint && p.correct == Some(true) {
            if let Some(plan) = compatible {
                let catalog = if p.data()["department"] == "psychiatry" {
                    drugs()
                } else {
                    prescribing_catalog(p.data()["department"].as_str().unwrap())
                };
                let missing = plan.drugs.iter().filter(|id| !p.drugs.contains(id));
                let names: Vec<_> = missing
                    .filter_map(|id| catalog.iter().find(|d| d["id"] == *id))
                    .filter_map(|d| d["displayName"].as_str())
                    .collect();
                if !names.is_empty() {
                    issue.push_str(&format!("（当前可补齐的游戏方案缺项：{}）", names.join("、")));
                }
            }
        }
        issues.push(issue);
    }

    // Use the catalog's classification: a support/operation item (e.g. a
    // procedural kit) is not automatically a bedside monitor.
    let missing: Vec<_> = required_devices
        .iter()
        .filter(|id| !p.devices.contains(id))
        .filter_map(|id| devices().iter().find(|d| d["id"] == *id))
        .collect();
    for (monitor, label) in [
        (true, "缺少必需的监护类仪器"),
        (false, "缺少必需的其他仪器（支持/操作等）"),
    ] {
        let group: Vec<_> = missing
            .iter()
            .filter(|d| (d["category"] == "监护") == monitor)
            .collect();
        if !group.is_empty() {
            let mut issue = label.to_owned();
            if show_hint {
                let names: Vec<_> = group
                    .iter()
                    .filter_map(|d| d["displayName"].as_str())
                    .collect();
                if !names.is_empty() {
                    issue.push_str(&format!("（{}）", names.join("、")));
                }
            }
            issues.push(issue);
        }
    }
    if issues.is_empty() {
        "所选方案与当前核心病因不符，建议重新核对诊断与检查线索。".into()
    } else {
        format!("{}。", issues.join("；"))
    }
}

fn harmful(p: &Patient) -> i32 {
    let drugs = ids(p.data(), "decoyDrugIds");
    let devices = ids(p.data(), "decoyDeviceIds");
    (p.drugs.iter().filter(|d| drugs.contains(d)).count()
        + p.devices.iter().filter(|d| devices.contains(d)).count()) as i32
}

// Keep the existing treatment tiers and scores; this classifies display text only.
fn device_stage_feedback(c: &V) -> &'static str {
    let required = ids(c, "correctDeviceIds");
    let (mut monitor, mut other) = (false, false);
    for id in required {
        if devices().iter().any(|d| d["id"] == id && d["category"] == "监护") {
            monitor = true;
        } else {
            other = true;
        }
    }
    match (monitor, other) {
        (true, false) => "已完成监护稳定，仍需评估转介",
        (true, true) => "已完成监护与其他仪器处置，仍需评估转介",
        _ => "已完成辅助仪器处置（检查/支持/操作等），仍需评估转介",
    }
}

fn no_drug_feedback(c: &V) -> bool {
    c["correctDrugIds"].as_array().is_some_and(|ids| ids.len() == 1 && ids[0] == "no_drug")
}

fn device_only_feedback(c: &V) -> bool {
    !regimens::has_medication_route(c)
        && !ids(c, "correctDeviceIds").is_empty()
        && !c["carePlan"].as_array().is_some_and(|plans| !plans.is_empty())
        && !c["wardPlan"].is_object()
}

fn completed_treatment_feedback(p: &Patient, penalty: i32, tx_pts: i32) -> String {
    let dx_note = if p.treated_wrong_dx { "；诊断未确认/有误，治疗分折减 15" } else { "" };
    if no_drug_feedback(p.data()) {
        format!("暂不开药方案已选（游戏计分 {tx_pts}/45{dx_note}），仍按本关流程完善检查与专科评估")
    } else if p.data()["treatmentFeedbackKind"] == "support" {
        format!("支持处置完成（游戏阶段，非病因治疗，计 {tx_pts}/45{dx_note}），仍按本关交接要求处理")
    } else if device_only_feedback(p.data()) {
        format!("仪器处置完成（游戏阶段，计 {tx_pts}/45{dx_note}）")
    } else if p.treated_wrong_dx {
        format!("对症改善（非病因治疗：诊断未确认/有误，治疗分折减 15，计 {tx_pts}/45）")
    } else if penalty > 0 {
        format!("病因治疗好转（次选方案 {tx_pts}/45，较一线 -{penalty}）")
    } else {
        format!("病因治疗好转（{tx_pts}/45）")
    }
}

fn treatment_score(p: &Patient) -> (i32, &'static str) {
    if p.data()["wardPlan"].is_object() {
        let monitor = if p.ward_monitor_ready() { 25 } else { 0 };
        let followup =
            number(&p.ward_plan_result["medication"]) + number(&p.ward_plan_result["care"]);
        return (
            (monitor + followup).clamp(0, 45),
            "首诊监护与留观处置分阶段计分",
        );
    }
    if p.outcome == "partial" && p.treatment_tier == "monitoring" {
        return (25, device_stage_feedback(p.data()));
    }
    if p.outcome == "improved" {
        let tier_penalty = if p.treatment_tier == "secondary" {
            10
        } else {
            0
        };
        let dx_penalty = if p.treated_wrong_dx { 15 } else { 0 };
        let helpful_bonus = (p.helpful_extras * 2).min(5);
        let deduction = (p.harmful * 10).min(20) + (p.extras * 3).min(9);
        let floor = if p.treated_wrong_dx || tier_penalty > 0 {
            10
        } else {
            20
        };
        let label = if no_drug_feedback(p.data()) {
            if p.treated_wrong_dx {
                "暂不开药方案 · 诊断未确认/有误（基础分折减 -15）；后续检查与评估仍按本关流程"
            } else if deduction > 0 {
                "暂不开药方案 · 含多余/不适用医嘱；后续检查与专科评估仍按本关流程"
            } else {
                "暂不开药方案 · 后续检查与专科评估仍按本关流程"
            }
        } else if p.data()["treatmentFeedbackKind"] == "support" {
            if p.treated_wrong_dx {
                "支持处置 · 非病因治疗（诊断未确认/有误，基础分折减 -15）"
            } else if deduction > 0 {
                "支持处置 · 游戏阶段方案已完成（非病因治疗；含多余/不适用医嘱）"
            } else {
                "支持处置 · 游戏阶段方案已完成（非病因治疗）"
            }
        } else if device_only_feedback(p.data()) {
            if p.treated_wrong_dx {
                "仪器处置 · 游戏阶段方案已完成（诊断未确认/有误，基础分折减 -15）"
            } else if deduction > 0 {
                "仪器处置 · 游戏阶段方案已完成（含多余/不适用医嘱）"
            } else {
                "仪器处置 · 游戏阶段方案已完成"
            }
        } else if p.treated_wrong_dx {
            "对症改善（非病因治疗：诊断未确认/有误，基础分折减 -15，不计入病因治疗正确）"
        } else {
            match (tier_penalty > 0, deduction > 0, helpful_bonus > 0) {
                (false, false, false) => "病因治疗 · 治疗完整正确",
                (false, false, true) => "病因治疗 · 治疗完整正确（含有效协同用药）",
                (false, true, _) => "病因治疗 · 治疗有效（含多余用药/仪器）",
                (true, false, false) => "病因治疗 · 非一线/次选方案有效（-10）",
                (true, false, true) => "病因治疗 · 非一线/次选方案有效（含有效辅助加分）",
                (true, true, _) => "病因治疗 · 非一线/次选方案有效（-10，含多余用药/仪器）",
            }
        };
        let base = (45 - tier_penalty - dx_penalty + helpful_bonus).min(45);
        let score = (base - deduction).max(floor);
        return (score, label);
    }
    if p.drugs_confirmed || p.devices_confirmed {
        let devices = ids(p.data(), "correctDeviceIds");
        let device_hits = devices.iter().filter(|id| p.devices.contains(id)).count();
        let points = regimens::scored_plans(p)
            .iter()
            .map(|plan| {
                let hits =
                    plan.drugs.iter().filter(|id| p.drugs.contains(id)).count() + device_hits;
                let total = plan.drugs.len() + devices.len();
                if total == 0 {
                    0
                } else {
                    let raw = (25.0 * hits as f64 / total as f64).round() as i32;
                    (raw - if plan.penalty > 0 { 5 } else { 0 }).max(0)
                }
            })
            .max()
            .unwrap_or(0);
        if points == 0 {
            return (0, "已开立但未命中有效治疗");
        }
        return (
            (points - harmful(p) * 10).clamp(0, 25),
            "仅完成部分用药/仪器治疗",
        );
    }

    (
        0,
        if p.outcome == "worsened" {
            "治疗方案有误导致病情加重"
        } else if p.outcome == "partial" {
            "治疗不完整（少开药物或仪器）"
        } else {
            "未完成有效治疗"
        },
    )
}

const FREE_WORKUP_EXAMS: usize = 2;

fn workup_count(p: &Patient) -> usize {
    p.exams
        .iter()
        .filter_map(|exam| exam["id"].as_str())
        .filter(|id| counts_as_workup(p.data(), id))
        .collect::<std::collections::HashSet<_>>()
        .len()
}

fn workup_penalty(count: usize) -> i32 {
    (count.saturating_sub(FREE_WORKUP_EXAMS).min(5) * 2) as i32
}

// 门诊按原推荐清单结算；病房出院统一结算完整度（不扣未收治惩罚）。
#[cfg(test)]
fn completeness(p: &Patient) -> V {
    assessment(p, true)
}

// 好转时尚未做离院决定，只有门诊结算才能判定是否遗漏收治。
fn assessment(p: &Patient, leaving: bool) -> V {
    let c = p.data();
    let exams = c["exams"].as_array().unwrap();
    let total = exams.len();
    let psychiatry = c["department"] == "psychiatry";
    let matched = exams
        .iter()
        .filter(|exam| p.exams.iter().any(|done| done["id"] == exam["id"]))
        .count();
    let exam_score = if total == 0 || (psychiatry && matched > 0) {
        20
    } else {
        ((20 * matched + total / 2) / total) as i32
    };
    let mut details = if total == 0 {
        "本病例无推荐检查".to_owned()
    } else if !psychiatry {
        format!("完成 {matched}/{total} 项推荐检查")
    } else if matched > 0 {
        "已完成至少一项推荐检查，未做其余推荐项不扣分".to_owned()
    } else {
        "未完成任何推荐检查，检查项计 0/20 分".to_owned()
    };
    let extra_count = workup_count(p);
    if extra_count > 0 {
        details.push_str(&format!("；额外排查 {extra_count} 项"));
    }
    let label = diagnosis(p)
        .and_then(|o| o["label"].as_str())
        .unwrap_or(&p.diagnosis);
    let (dx, dx_status) = match p.correct {
        Some(true) => (25, format!("正确（{label}）")),
        Some(false) => (0, format!("诊断有误（{label}）")),
        None => (0, "未开具诊断".into()),
    };
    let (tx, tx_status) = treatment_score(p);
    let mut penalties = Vec::new();
    if p.ward_order_penalty > 0 {
        penalties
            .push(json!({"reason":"留观病例不适用或多余的医嘱","points":p.ward_order_penalty}));
    }
    let extra_penalty = workup_penalty(extra_count);
    if extra_penalty > 0 {
        penalties.push(json!({"reason":format!("额外排查 {extra_count} 项，超过 {FREE_WORKUP_EXAMS} 项免扣额度"),"points":extra_penalty}));
    }
    if leaving {
        if p.outcome != "improved" {
            if p.critical && !p.stabilized {
                penalties.push(json!({"reason":"危重患者未稳定即结束诊断","points":30}));
            } else if p.critical {
                penalties.push(json!({"reason":"危重患者稳定后未收治入院","points":15}));
            } else if p.needs_admission {
                if !p.stabilized {
                    penalties.push(json!({"reason":"需住院患者未收治入院","points":25}));
                } else {
                    penalties.push(json!({"reason":"建议收治入院却直接离院","points":15}));
                }
            }
        }
        if !p.consulted
            && c["diagnosisOptions"]
                .as_array()
                .unwrap()
                .iter()
                .any(|d| d["correct"] == true && d["primaryDept"] != c["department"])
        {
            penalties.push(json!({"reason":"跨科病例未完成会诊","points":15}));
        }
    }
    let physical = if !psychiatry && p.physical { 10 } else { 0 };
    let raw_max = if psychiatry { 90 } else { 100 };
    let raw = tx + dx + exam_score + physical;
    let base = (raw * 100 + raw_max / 2) / raw_max;
    let penalty: i32 = penalties.iter().map(|p| number(&p["points"])).sum();
    let score = (base - penalty).clamp(0, 100);
    let (grade, level, rating) = match score {
        90.. => ("优秀", "excellent", 8),
        80.. => ("良好", "good", 4),
        70.. => ("存在不足", "warn", -4),
        50.. => ("存在遗漏", "warn", -8),
        _ => ("严重遗漏", "danger", -14),
    };
    // Take the same explicit deduction from the shift score even if the adjusted
    // patient score stays within the same grade. Do not also lower its band reward.
    let points = match (base - (penalty - extra_penalty)).clamp(0, 100) {
        90.. => 40,
        80.. => 20,
        70.. => -20,
        50.. => -40,
        _ => -70,
    } - extra_penalty;
    let referral = p.treatment_tier == "referral";
    let tx_detail = if referral {
        format!("已完成转介 · {}", p.referral)
    } else if c["wardPlan"].is_object() {
        let medication = number(&p.ward_plan_result["medication"]);
        let care = number(&p.ward_plan_result["care"]);
        format!(
            "首诊监护 {} / 25；留观用药 {medication} / 10；留观处置 {care} / 10",
            tx - medication - care
        )
    } else {
        tx_status.to_owned()
    };
    let mut report = json!({"patientName":p.name,"caseTitle":c["title"],"totalScore":score,"baseScore":base,"rawScore":raw,"rawMax":raw_max,
        "penaltyTotal":penalty,"grade":grade,"gradeLevel":level,"ratingDelta":rating,"scoreDelta":points,
        "breakdown":[
            {"key":"treatment","label":if referral {"评估转介"}else{"用药 / 仪器治疗"},"score":tx,"max":45,"detail":tx_detail},
            {"key":"diagnosis","label":"临床诊断","score":dx,"max":25,"detail":dx_status},
            {"key":"exams","label":"辅助检查","score":exam_score,"max":20,"detail":details}
        ],"penalties":penalties});
    if !psychiatry {
        report["breakdown"].as_array_mut().unwrap().push(json!({
            "key":"physical", "label":"体格检查", "score":physical, "max":10,
            "detail":if p.physical { "已完成查体" } else { "未进行查体" }
        }));
    }
    report
}

fn unstable_face(p: &Patient) -> bool {
    matches!(p.face.as_str(), "F3" | "F4" | "F5" | "F6" | "F7") || (p.face == "F8" && !p.stabilized)
}

impl Game {
    fn discharge(&mut self, i: usize) {
        let before = self.rating;
        self.refresh_score();
        let raw = self.raw_rating();
        let score = self.score;
        let easy = self.easy();
        let p = &mut self.patients[i];
        let op = p.slot.starts_with("op-");
        let unstable = !p.treatment_complete() && (unstable_face(p) || op);
        let previous_score = number(&p.report["scoreDelta"]);
        let previous_rating = number(&p.report["ratingDelta"]);
        let previous_ward_exam_penalty = number(&p.report["wardExamPenalty"]);
        // 门诊与病房统一结算完整性报告；返院后替换上次奖惩，避免重复得分。
        let first_finish = p.report["patientId"].is_null();
        self.stats.completeness_score += previous_ward_exam_penalty;
        p.report = assessment(p, op);
        let correct_label = p.data()["diagnosisOptions"].as_array().and_then(|options| {
            options
                .iter()
                .find(|option| option["id"] == p.data()["correctDiagnosisId"])
                .and_then(|option| option["label"].as_str())
        });
        p.report["diagnosisReview"] = json!({
            "selected": (!p.diagnosis.is_empty()).then(|| {
                diagnosis(p).and_then(|option| option["label"].as_str()).unwrap_or(&p.diagnosis)
            }),
            "correct": correct_label,
            "isCorrect": p.correct
        });
        p.report["patientId"] = json!(i);
        p.report["repeatFinish"] = json!(!first_finish);
        p.report["finalDrugs"] = json!(if p.settled_drugs.is_empty() {
            &p.drugs
        } else {
            &p.settled_drugs
        });
        p.report["finalDevices"] = json!(if p.settled_devices.is_empty() {
            &p.devices
        } else {
            &p.settled_devices
        });
        let adjustment = number(&p.report["ratingDelta"]) - previous_rating;
        let mut base_delta = number(&p.report["scoreDelta"]) - previous_score;
        self.stats.completeness_rating += adjustment;
        self.stats.completeness_score += base_delta;
        if first_finish {
            self.stats.finished += 1;
        }
        if !op && unstable {
            self.stats.unstable_discharges += 1;
            base_delta -= 30;
        }
        let discharge_settlement = if first_finish {
            let total_score = number(&p.report["totalScore"]);
            let misdiagnosed = p.correct == Some(false);
            let treated_effective = p.treatment_complete();
            let breakdown_wrong = i32::from(!treated_effective)
                + i32::from(p.correct.is_none())
                + i32::from(
                    p.report["breakdown"]
                        .as_array()
                        .and_then(|arr| arr.iter().find(|item| item["key"] == "exams"))
                        .is_some_and(|item| number(&item["score"]) == 0),
                );
            let penalty_wrong = p.report["penalties"].as_array().map_or(0, Vec::len) as i32;
            Some((
                p.name.clone(),
                total_score,
                breakdown_wrong + penalty_wrong,
                misdiagnosed,
                treated_effective,
            ))
        } else {
            None
        };
        let summary = format!(
            "{} {} · 完整性 {} 分（{}）",
            p.name,
            if op { "结束诊断" } else { "已出院" },
            p.report["totalScore"],
            p.report["grade"].as_str().unwrap()
        );
        p.monitor = create_monitor(p, self.now, easy, op);
        p.status = "discharged".into();
        p.pending_exams.clear();
        p.slot.clear();
        p.followup_done = false;
        p.followup = 0;
        let start = if self.level % 2 == 0 { 1020 } else { 480 };
        let earliest = ((start + self.end) / 2).max(self.now + 5);
        let latest = self.end - 30;
        let mut rng = rand::thread_rng();
        if !self.overtime
            && !self.exam_overtime
            && earliest < latest
            && rng.gen_bool(if unstable { 0.15 } else { 0.05 })
        {
            p.followup = rng.gen_range(earliest..latest);
        }
        let raw_delta = self.raw_rating() - raw;
        self.refresh_rating();
        let net = self.rating - before;
        let score_net = self.score - score;
        let receipt = json!({
            "ratingBefore":before,"rawBefore":raw,"scoreBefore":score,"previousRating":previous_rating,
            "previousScore":previous_score,"ratingAfter":self.rating,"ratingNet":net,"scoreAfter":self.score,
            "scoreNet":score_net,"loadDelta":raw_delta-adjustment,"adjustment":net-raw_delta,
            "baseDelta":base_delta,"multiplier":(self.multiplier()*10000.).round()/10000.,
            "monitoring":self.patients[i].monitor["shouldDeteriorate"],"windowMinutes":5
        });
        self.patients[i].report["receipt"] = receipt;
        if let Some((name, total_score, wrong_items, misdiagnosed, treated_effective)) =
            discharge_settlement
        {
            self.doctor.settle_discharge(
                &mut self.coins,
                self.now,
                &name,
                total_score,
                wrong_items,
                misdiagnosed,
                treated_effective,
            );
            self.check_stress();
        }
        self.emit(
            "followup",
            Some(i),
            format!("{summary} · 当班净变化 {net:+} · 总分 {score_net:+}"),
        );
    }
}

fn create_monitor(p: &Patient, now: i32, easy: bool, op: bool) -> V {
    let resolved = p.treatment_complete() || (p.surgery_done && p.stabilized);
    let critical = p.critical && !p.stabilized;
    let worsened = p.outcome == "worsened" || p.wrong_surgeries > 0;
    let unmet = p.needs_admission && op && !resolved && !p.stabilized;
    let potential = p.data()["canBecomeCritical"] == true && !p.prevented;
    let mut risk: f64 = 0.;
    if critical {
        risk += 3.5;
    }
    if worsened {
        risk += 2.8;
    }
    if !resolved {
        risk += 2.2;
    }
    risk += match p.correct {
        None => 1.,
        Some(false) => 1.4,
        Some(true) => 0.,
    };
    if unmet {
        risk += 1.6;
    }
    if potential && !p.stabilized {
        risk += 1.;
    }
    if (unstable_face(p) || p.severity >= 3) && !resolved && !p.stabilized {
        risk += 1.;
    }
    let safe = resolved && !critical && !unmet && !worsened;
    let rate = if safe {
        0.
    } else {
        (risk * if easy { 75. } else { 100. }).round() / 100.
    };
    let chance = if rate == 0. {
        0.
    } else if critical || worsened {
        0.6
    } else if unmet || (!resolved && p.correct != Some(true)) {
        0.55
    } else if !resolved {
        0.45
    } else {
        0.3
    };
    json!({
        "active":true,"source":if op {"finish_diagnosis"}else{"discharge"},
        "dischargedAt":now,"windowMinutes":5,"elapsedMinutes":0,
        "baselineComplexity":p.complexity,"baselineSeverityTier":p.severity,"baselineCritical":p.critical,
        "currentComplexity":p.complexity,"currentSeverityTier":p.severity,"currentCritical":p.critical,
        "canBecomeCritical":potential,"stabilizedAtDischarge":p.stabilized,
        "shouldDeteriorate":rate>0.,"deteriorationRatePerMin":rate,"returnProbability":chance,
        "returnRolled":false,"returnRoll":null,"deterioratedWithoutReturn":false,
        "triggered":false,"triggerReason":null
    })
}

impl Game {
    pub(crate) fn monitor_triggered(&mut self, i: usize, delta: i32) -> bool {
        let m = &mut self.patients[i].monitor;
        if m["active"] != true || m["triggered"] == true || delta <= 0 {
            return false;
        }
        let elapsed = number(&m["elapsedMinutes"]);
        let window = number(&m["windowMinutes"]);
        let step = delta.min((window - elapsed).max(0));
        m["elapsedMinutes"] = json!(elapsed + step);
        if elapsed + step >= window {
            m["active"] = false.into();
        }
        if m["shouldDeteriorate"] != true || step == 0 {
            return false;
        }
        let drop = m["deteriorationRatePerMin"].as_f64().unwrap_or(0.) * step as f64;
        let accumulated =
            ((m["accumulatedDrop"].as_f64().unwrap_or(0.) + drop) * 100.).round() / 100.;
        m["accumulatedDrop"] = json!(accumulated);
        // 与 JS Math.round 一致，负半数向正无穷取整。
        let complexity =
            ((number(&m["currentComplexity"]) as f64 - drop + 0.5).floor() as i32).max(-100);
        let mut severity = number(&m["currentSeverityTier"]).max(tier(complexity));
        if m["canBecomeCritical"] == true && complexity <= -85 {
            severity = 5;
            m["currentCritical"] = true.into();
        }
        m["currentComplexity"] = json!(complexity);
        m["currentSeverityTier"] = json!(severity);
        let loss = (number(&m["baselineComplexity"]) - complexity).max(accumulated.round() as i32);
        let critical = if m["baselineCritical"] == true {
            m["stabilizedAtDischarge"] != true && loss >= 5
        } else {
            m["currentCritical"] == true
        };
        let reason = if critical {
            "危重病情迅速恶化"
        } else if loss >= 10 {
            "离院后短时间内病情急剧下滑"
        } else if severity > number(&m["baselineSeverityTier"]) && loss >= 6 {
            "离院后病情分级加重"
        } else if complexity <= -70 && loss >= 4 {
            "离院后病情跌破警戒线"
        } else {
            return false;
        };
        // 即使本次未返院也结束监测，避免短时操作增加抽取机会。
        let chance = m["returnProbability"]
            .as_f64()
            .unwrap_or(0.6)
            .clamp(0., 0.6);
        let roll = m["returnRoll"]
            .as_f64()
            .unwrap_or_else(|| rand::thread_rng().gen());
        m["returnRoll"] = json!(roll);
        m["returnRolled"] = true.into();
        m["active"] = false.into();
        if roll < chance {
            m["triggered"] = true.into();
            m["triggerReason"] = reason.into();
            true
        } else {
            m["deterioratedWithoutReturn"] = true.into();
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game() -> Game {
        let mut g = Game {
            phase: "game".into(),
            now: 480,
            end: 1020,
            level: 1,
            next_arrival: 2000,
            ..Game::default()
        };
        g.patients.push(Patient {
            case: 0,
            name: "患者甲".into(),
            slot: "op-01".into(),
            status: "active".into(),
            complexity: -24,
            severity: 1,
            face: "F2".into(),
            spawn: 480,
            ..Patient::default()
        });
        g
    }

    fn act(g: &mut Game, kind: &str, choices: &[&str]) {
        g.clinical(0, kind, choices.iter().map(|s| s.to_string()).collect())
            .unwrap();
    }

    #[test]
    fn queued_exams_do_not_move_the_clock_and_return_at_individual_due_times() {
        let mut g = game();
        let start = g.now;
        act(&mut g, "exam", &["psych_mood", "tsh"]);
        assert_eq!(g.now, start);
        assert!(g.patients[0].exams.is_empty());
        assert!(!g.notices.iter().any(|m| m.contains("检查结果已回")));

        let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        act(&mut g, "exam", &["psych_mood"]);
        g.advance(5, false);
        assert_eq!(g.patients[0].exams.len(), 1);
        assert_eq!(g.patients[0].exams[0]["id"], "psych_mood");
        // 尚有未完成检查时，不提前发送回报通知。
        assert!(!g.notices.iter().any(|m| m.contains("检查结果已回")));
        g.advance(15, true);
        assert_eq!(g.patients[0].exams.len(), 2);
        assert_eq!(g.patients[0].exams[1]["id"], "tsh");
        g.advance(5, false);
        assert_eq!(
            g.notices
                .iter()
                .filter(|m| m.contains("检查结果已回"))
                .count(),
            1
        );
        assert!(g.notices.iter().any(|m| m.contains("检查结果已回")
            && m.contains("情绪与情感评估")
            && m.contains("甲状腺")));
    }

    #[test]
    fn examining_patient_frees_room_and_checkout_waits_for_return_without_new_arrivals() {
        let mut g = game();
        g.now = g.end - 5;
        g.next_arrival = g.end;
        act(&mut g, "exam", &["tsh"]);
        assert_eq!(g.patients[0].status, "examining");
        assert!(g.patients[0].slot.is_empty());
        assert_eq!(g.free_slot(false, false).as_deref(), Some("op-01"));
        assert!(g.apply(&json!({"kind":"physical","i":0})).is_err());

        g.advance(5, false);
        assert_eq!((g.now, g.phase.as_str()), (g.end, "game"));
        assert_eq!(g.patients.len(), 1);
        let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        g.apply(&json!({"kind":"standby","minutes":15})).unwrap();
        assert_eq!(g.patients[0].status, "active");
        assert_eq!(g.patients[0].exams.len(), 1);
        assert!(g.patients[0].slot.starts_with("op-"));
        assert_eq!(g.patients.len(), 1);
        g.advance(5, false);
        assert_eq!(g.phase, "game");
        act(&mut g, "discharge", &[]);
        assert_eq!(g.phase, "handoff");
    }

    #[test]
    fn exam_return_takes_an_available_room_when_original_room_was_reused() {
        let mut g = game();
        act(&mut g, "exam", &["tsh"]);
        g.spawn(3);
        assert_eq!(g.patients[1].slot, "op-01");
        g.advance(20, false);
        assert_eq!(g.patients[0].status, "active");
        assert_eq!(g.patients[0].slot, "op-02");
        assert_eq!(g.patients[1].slot, "op-01");
    }

    #[test]
    fn examination_score_requires_any_authored_exam_and_charges_only_excess_workup() {
        for (ids, check_score, penalty) in [
            (vec![], 0, 0),
            (vec!["crp", "hba1c"], 0, 0),
            (vec!["ecg"], 20, 0),
            (vec!["ecg", "tsh", "cbc"], 20, 0),
            (vec!["ecg", "crp", "hba1c"], 20, 0),
            (vec!["phq9", "panss", "ymrs", "ybocs", "mmse_moca"], 0, 0),
            (vec!["gad7", "phq9", "panss", "crp", "hba1c"], 20, 0),
            (vec!["gad7", "phq9", "crp", "hba1c", "psg"], 20, 2),
            (vec!["phq9", "crp", "hba1c", "tdm_lithium_valproate"], 0, 2),
            (vec!["ecg", "crp", "hba1c", "bun", "bun"], 20, 2),
            (vec!["crp", "hba1c", "bun", "albumin"], 0, 4),
        ] {
            let mut g = game();
            act(&mut g, "exam", &ids);
            g.advance(60, true);
            let p = &g.patients[0];
            let result = completeness(p);
            assert_eq!(result["breakdown"][2]["score"], check_score);
            assert_eq!(result["penaltyTotal"], penalty);
            if p.exams.iter().any(|e| e["id"] == "crp") {
                assert!(p
                    .exams
                    .iter()
                    .any(|e| e["id"] == "crp" && e["result"] != "未见异常"));
            }
        }
    }

    #[test]
    fn physical_and_interview_do_not_change_discharge_scoring_or_money() {
        let mut seed = game();
        act(&mut seed, "diagnosis", &["anxiety"]);
        act(&mut seed, "drug", &["sertraline", "lorazepam"]);
        act(&mut seed, "device", &["bp_monitor"]);
        seed.coins = 100;
        let mut baseline = seed.clone();
        act(&mut baseline, "discharge", &[]);
        assert_eq!(baseline.patients[0].report["totalScore"], 78);
        for (physical, interviewed) in [(true, false), (false, true), (true, true)] {
            let mut g = seed.clone();
            g.patients[0].physical = physical;
            g.patients[0].interviewed = interviewed;
            act(&mut g, "discharge", &[]);
            assert_eq!(g.patients[0].report, baseline.patients[0].report);
            assert_eq!(g.coins, baseline.coins);
            assert_eq!(
                g.stats.completeness_score,
                baseline.stats.completeness_score
            );
            assert_eq!(
                serde_json::to_value(&g.doctor).unwrap(),
                serde_json::to_value(&baseline.doctor).unwrap()
            );
        }
        act(&mut seed, "exam", &["ecg"]);
        seed.advance(60, true);
        act(&mut seed, "discharge", &[]);
        assert_eq!(seed.patients[0].report["totalScore"], 100);
        assert_eq!(
            seed.patients[0].report["breakdown"]
                .as_array()
                .unwrap()
                .len(),
            3
        );
    }

    #[test]
    fn ward_workup_deduction_is_capped_and_not_charged_again_on_return() {
        assert_eq!(workup_penalty(12), 10);
        let mut g = game();
        g.patients[0].slot = "wd-01".into();
        act(&mut g, "exam", &["crp", "hba1c", "bun"]);
        g.advance(60, true);
        act(&mut g, "discharge", &[]);
        assert_eq!(g.patients[0].report["penaltyTotal"], 2);
        let first_score = g.stats.completeness_score;
        assert_eq!(first_score, -72);
        g.patients[0].status = "active".into();
        g.patients[0].slot = "wd-01".into();
        act(&mut g, "discharge", &[]);
        assert_eq!(g.stats.completeness_score, first_score);
        assert_eq!(g.stats.finished, 1);
    }

    #[test]
    fn clinical_corrected_diagnosis_and_combination() {
        let mut g = game();
        act(&mut g, "diagnosis", &["hyperthyroid"]);
        act(&mut g, "consult", &["endocrinology"]);
        assert_eq!(g.stats.consults, 1);
        act(&mut g, "diagnosis", &["anxiety"]);
        assert_eq!((g.stats.correct_diagnoses, g.stats.wrong_diagnoses), (1, 0));
        assert_eq!(g.collection, vec![0]);
        act(&mut g, "drug", &["sertraline", "lorazepam"]);
        assert_eq!(g.stats.correct_treatments, 0);
        assert_eq!(completeness(&g.patients[0])["totalScore"], 47);
        act(&mut g, "device", &["bp_monitor"]);
        assert_eq!(g.stats.correct_treatments, 1);
        assert!(g.clinical(0, "device", vec![]).is_err());
        assert_eq!(g.now, 525);
    }

    #[test]
    fn clinical_wrong_then_retry() {
        let mut g = game();
        act(&mut g, "diagnosis", &["anxiety"]);
        act(&mut g, "device", &["bp_monitor"]);
        act(&mut g, "drug", &["donepezil"]);
        assert_eq!(g.stats.wrong_treatments, 1);
        assert_eq!(g.patients[0].complexity, -28);
        act(&mut g, "drug", &["sertraline", "lorazepam"]);
        assert_eq!(g.stats.correct_treatments, 0);
        act(&mut g, "device", &["bp_monitor"]);
        assert_eq!(g.stats.correct_treatments, 1);
        assert_eq!(g.patients[0].outcome, "improved");
    }

    #[test]
    fn clinical_short_exam_returns_at_shift_end_and_the_long_exam_continues() {
        let mut g = game();
        g.now = g.end - 5;
        act(&mut g, "exam", &["psych_mood", "ecg"]);
        g.advance(5, false);
        assert_eq!(g.phase, "game");
        assert!(g.exam_overtime);
        assert_eq!(g.patients[0].exams.len(), 1);
        assert_eq!(
            g.patients[0].exams[0]["result"],
            workup_results(g.patients[0].data())["psych_mood"]
        );
    }

    #[test]
    fn clinical_discharge_replaces_prior_grade() {
        let mut g = game();
        act(&mut g, "discharge", &[]);
        assert_eq!(
            (g.stats.completeness_rating, g.stats.completeness_score),
            (-14, -70)
        );
        let p = &mut g.patients[0];
        p.status = "active".into();
        p.slot = "op-01".into();
        p.monitor = V::Null;
        act(&mut g, "physical", &[]);
        act(&mut g, "exam", &["ecg", "tsh", "glu", "cbc", "cmp"]);
        g.advance(30, true);
        act(&mut g, "diagnosis", &["anxiety"]);
        act(&mut g, "drug", &["sertraline", "lorazepam"]);
        act(&mut g, "device", &["bp_monitor"]);
        act(&mut g, "discharge", &[]);
        let p = &g.patients[0];
        assert_eq!(p.report["totalScore"], 100);
        assert_eq!(p.report["receipt"]["baseDelta"], 110);
        assert_eq!(
            (g.stats.completeness_rating, g.stats.completeness_score),
            (8, 40)
        );
        assert_eq!(p.monitor["shouldDeteriorate"], false);
    }

    #[test]
    fn clinical_monitor_rolls_once() {
        let mut g = game();
        act(&mut g, "discharge", &[]);
        assert_eq!(g.patients[0].monitor["returnProbability"], 0.55);
        g.patients[0].monitor["returnRoll"] = json!(0.54);
        assert!(!g.monitor_triggered(0, 2));
        assert!(g.monitor_triggered(0, 3));
        assert_eq!(g.patients[0].monitor["currentComplexity"], -40);
        assert!(!g.monitor_triggered(0, 5));
    }

    #[test]
    fn clinical_every_case_can_be_treated_through_the_action_api() {
        for difficulty in ["easy", "normal"] {
            for (case, c) in cases().iter().enumerate() {
                let mut g = game();
                g.difficulty = difficulty.into();
                g.patients.clear();
                g.spawn(case);
                g.apply(&json!({"kind":"diagnosis","i":0,"choices":[c["correctDiagnosisId"]]}))
                    .unwrap();
                if regimens::requires_review(c) {
                    g.apply(&json!({"kind":"interview","i":0})).unwrap();
                    g.apply(&json!({"kind":"physical","i":0})).unwrap();
                }
                let drugs = if c["id"] == "ext_psychiatry_9694f079" {
                    if !g.patients[0].physical {
                        g.apply(&json!({"kind":"physical","i":0})).unwrap();
                    }
                    json!(["quetiapine"])
                } else {
                    c["correctDrugIds"].clone()
                };
                let has_drugs = drugs.as_array().is_some_and(|orders| !orders.is_empty());
                if has_drugs {
                    g.apply(&json!({"kind":"drug","i":0,"choices":drugs}))
                        .unwrap();
                }
                if !ids(c, "correctDeviceIds").is_empty() {
                    g.apply(&json!({"kind":"device","i":0,"choices":c["correctDeviceIds"]}))
                        .unwrap();
                }
                if c["wardPlan"].is_object() {
                    assert!(g.patients[0].ward_monitor_ready());
                    assert_eq!(g.patients[0].outcome, "partial");
                    assert_eq!(g.stats.correct_treatments, 0);
                    continue; // The entire staged path is covered by the ward-specific test.
                }
                if !has_drugs && g.patients[0].outcome != "improved" {
                    let route = c["carePlan"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .find(|row| row["correct"] == true)
                        .unwrap();
                    if !g.patients[0].interviewed {
                        g.apply(&json!({"kind":"interview","i":0,"choices":[]}))
                            .unwrap();
                    }
                    g.apply(&json!({"kind":"care","i":0,"choices":[route["id"]]}))
                        .unwrap();
                    g.advance(10, true);
                }
                let p = &g.patients[0];
                assert_eq!(p.correct, Some(true), "{}", c["id"]);
                assert_eq!(p.outcome, "improved", "{}", c["id"]);
                assert!(!p.critical || p.stabilized);
                assert_eq!(g.stats.correct_treatments, 1);
            }
        }
    }

    #[test]
    fn surgery_history_retains_completed_and_handoff_operations() {
        let mut g = game();
        act(&mut g, "admit", &[]);
        act(&mut g, "surgery", &["burr_hole_drainage"]);
        g.advance(40, false);
        act(&mut g, "surgery", &["burr_hole_drainage"]);
        g.finish(true);
        let history = &g.patients[0].surgery_history;
        assert_eq!(history.len(), 2);
        assert_eq!(history[0]["completedAt"], "09:00");
        assert_eq!(history[0]["earlyAtHandoff"], false);
        assert_eq!(history[0]["kind"], "unindicated");
        assert_eq!(history[1]["completedAt"], "09:15");
        assert_eq!(history[1]["earlyAtHandoff"], true);
        assert!(history[1]["summary"].as_str().unwrap().contains("-60"));
    }

    #[test]
    fn clinical_ward_surgery_settles_only_once() {
        let mut g = game();
        g.patients[0].complexity = -35;
        g.patients[0].severity = 2;
        act(&mut g, "admit", &[]);
        assert!(g.clinical(0, "admit", vec![]).is_err());
        act(&mut g, "surgery", &["burr_hole_drainage"]);
        assert_eq!(g.patients[0].surgery_until, 540);
        g.settle_surgery(0);
        g.settle_surgery(0);
        assert_eq!(g.stats.wrong_surgeries, 1);
        assert_eq!(g.patients[0].complexity, -51);
        act(&mut g, "discharge", &[]);
        assert_eq!(g.stats.unstable_discharges, 1);
        assert_eq!(g.stats.finished, 1);
    }

    #[test]
    fn improved_patient_discharges_without_penalty_in_ward_and_outpatient() {
        // 1. 病房中原本 F4 且 needs_admission 的患者好转后出院：不扣不稳定出院分、不触发恶化监测。
        let mut g = game();
        g.patients[0].slot = "wd-01".into();
        g.patients[0].face = "F4".into();
        g.patients[0].needs_admission = true;
        act(&mut g, "diagnosis", &["anxiety"]);
        act(&mut g, "drug", &["sertraline"]);
        act(&mut g, "device", &["bp_monitor"]);
        assert_eq!(g.patients[0].outcome, "improved");
        assert!(g.patients[0].stabilized);
        assert_eq!(g.patients[0].face, "F1");
        act(&mut g, "discharge", &[]);
        assert_eq!(g.stats.unstable_discharges, 0);
        // 仅诊断 + 治疗 = 70 分（70–79 档 -20），不附加 -30 不稳定出院惩罚。
        assert_eq!(g.patients[0].report["receipt"]["baseDelta"], -20);
        assert_eq!(g.patients[0].monitor["shouldDeteriorate"], false);

        // 2. 门诊中 needs_admission 且 critical 的患者好转后直接离院：不扣未收治入院/危重离院惩罚。
        let mut g = game();
        g.patients[0].slot = "op-01".into();
        g.patients[0].face = "F6".into();
        g.patients[0].needs_admission = true;
        g.patients[0].critical = true;
        g.patients[0].countdown = 70; // A live normal critical period, not an expired one.
        act(&mut g, "physical", &[]);
        act(&mut g, "exam", &["ecg"]);
        g.advance(30, true);
        act(&mut g, "diagnosis", &["anxiety"]);
        act(&mut g, "drug", &["sertraline"]);
        act(&mut g, "device", &["bp_monitor"]);
        g.patients[0].slot = "op-01".into();
        act(&mut g, "discharge", &[]);
        assert_eq!(g.patients[0].report["penaltyTotal"], 0);
        assert_eq!(g.patients[0].report["totalScore"], 100);
        assert_eq!(g.patients[0].monitor["shouldDeteriorate"], false);
    }

    #[test]
    fn exam_return_keeps_the_original_area_regardless_of_admission_need() {
        for (origin, critical, needs_admission) in [
            ("op-01", false, true),
            ("op-01", true, false),
            ("wd-01", false, true),
        ] {
            let mut g = game();
            let p = &mut g.patients[0];
            p.slot = origin.into();
            p.admitted = origin.starts_with("wd-");
            p.needs_admission = needs_admission;
            p.critical = critical;
            p.countdown = if critical { 60 } else { 0 };
            act(&mut g, "exam", &["psych_mood"]);
            g.advance(10, true);
            let p = &g.patients[0];
            assert_eq!(p.status, "active");
            assert_eq!(p.slot, origin);
            assert_eq!(p.admitted, origin.starts_with("wd-"));
            assert_eq!(p.countdown, if critical { 50 } else { 0 }); // includes four minutes in testing
            assert!(g.notice_log.iter().any(|n| n.kind == "lab"
                && n.at == 484
                && n.slot == p.slot
                && n.text.contains("返回续诊")));
        }
    }

    #[test]
    fn exam_return_waits_for_a_slot_in_the_original_area() {
        let mut g = game();
        g.patients[0].needs_admission = true;
        act(&mut g, "exam", &["psych_mood"]);
        for _ in 0..9 {
            g.spawn(0);
        }
        g.advance(10, true);
        assert_eq!(g.patients[0].status, "waiting");
        assert!(g.patients[0].exam_returning);
        assert!(g.patients[0].slot.is_empty());
        let mut at_close = g.clone();
        at_close.now = at_close.end - 5;
        at_close.advance(10, true);
        assert!(at_close.exam_overtime && at_close.patients[0].exam_followthrough);
        assert_eq!(at_close.patients[0].status, "waiting");
        g.patients[1].status = "left".into();
        g.assign_waiting();
        assert_eq!(g.patients[0].slot, "op-01");
        assert!(!g.patients[0].admitted);
        act(&mut g, "admit", &[]);
        assert_eq!(g.patients[0].slot, "wd-01");
        assert!(g.patients[0].admitted);
    }
}

#[cfg(test)]
mod treatment_feedback_tests;

#[cfg(test)]
mod feedback_state_tests;

#[cfg(test)]
mod catalog_feedback_tests;

#[cfg(test)]
mod referral_timing_tests;

#[cfg(test)]
mod rescue_extension_tests;
