mod catalog;
use catalog::*;
#[cfg(test)]
mod tests;
use rand::{seq::SliceRandom, Rng};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value as V};
mod action;
mod clinical;
mod doctor;
mod options;
mod naiwa;
mod regimens;
mod save;
mod shift;
mod skills;
#[derive(Clone, Debug, Serialize, Deserialize, Default)]
struct Stats {
    correct_diagnoses: i32,
    wrong_diagnoses: i32,
    correct_treatments: i32,
    wrong_treatments: i32,
    deaths: i32,
    left: i32,
    unstable_discharges: i32,
    harmful: i32,
    extras: i32,
    consults: i32,
    stabilized: i32,
    unstable_prognosis: i32,
    completeness_score: i32,
    completeness_rating: i32,
    returns: i32,
    successful_surgeries: i32,
    wrong_surgeries: i32,
    redundant_surgeries: i32,
    finished: i32,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
struct PendingExam {
    id: String,
    due_at: i32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct PendingReferral {
    id: String,
    due_at: i32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Notice {
    id: u64,
    at: i32,
    kind: String,
    patient: Option<usize>,
    slot: String,
    text: String,
}

// Corrective feedback belongs to this visit, not to a transient notification or bed.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum ClinicalFeedbackKind {
    Diagnosis,
    Treatment,
    Referral,
    Reassessment,
    Ward,
    Consult,
    Surgery,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct ClinicalFeedback {
    kind: ClinicalFeedbackKind,
    // The base wording never contains answer names. The richer variant is optional
    // and may only be shown when the player currently enables hints.
    text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    hint_text: Option<String>,
}

// A new illness episode on the same chart can require treatment again. Its
// clinical outcome is live; its first successful treatment award is final.
#[derive(Clone, Debug, Serialize, Deserialize)]
struct FirstTreatmentCredit {
    score: i32,
    wrong_dx: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
struct CriticalHandoff {
    from_level: i32,
    surgery_id: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
struct Patient {
    case: usize,
    // Only migrated visits keep their original diagnosis and masking seed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    legacy_display_index: Option<usize>,
    name: String,
    age: i32,
    slot: String,
    status: String,
    spawn: i32,
    visit: i32,
    surgery_history: Vec<V>,
    complexity: i32,
    severity: i32,
    critical: bool,
    // Provenance for an existing surgical visit, never a grant of treatment credit.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    critical_handoff: Option<CriticalHandoff>,
    stabilized: bool,
    countdown: i32,
    #[serde(default)]
    critical_rescue_extension_used: bool,
    #[serde(default)]
    critical_rescue_extension_minutes: i32,
    progression: f64,
    deterioration: f64,
    wait: i32,
    physical: bool,
    #[serde(default)]
    diag_rewarded: bool,
    // Only this shift's booked diagnosis can be subtracted from its counters.
    #[serde(default)]
    current_shift_diagnosis: Option<bool>,
    #[serde(default)]
    prior_shift_correct_diagnosis: bool,
    #[serde(default)]
    first_wrong_tx_forgiven: bool,
    exams: Vec<V>,
    // 复诊会另建病历，仅继承去重信息，不把上次医嘱带入新一轮评分。
    #[serde(default)]
    prior_exams: Vec<String>,
    #[serde(default)]
    prior_success: bool,
    #[serde(default)]
    insight: u8,
    #[serde(default)]
    clues: Vec<String>,
    #[serde(default)]
    pending_exams: Vec<PendingExam>,
    #[serde(default)]
    pending_referral: Option<PendingReferral>,
    #[serde(default)]
    referral_returning: bool,
    #[serde(default)]
    exam_batch_done: Vec<String>,
    #[serde(default)]
    exam_from_ward: bool,
    #[serde(default)]
    exam_returning: bool,
    // Keep service completion order even when several overdue reports settle
    // at the same actual clock boundary; never backdate clinical progression.
    #[serde(default)]
    return_queue_due: Option<i32>,
    #[serde(default)]
    exam_followthrough: bool,
    diagnosis: String,
    correct: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    clinical_feedback: Option<ClinicalFeedback>,
    drugs: Vec<String>,
    devices: Vec<String>,
    #[serde(default)]
    settled_drugs: Vec<String>,
    #[serde(default)]
    settled_devices: Vec<String>,
    #[serde(default)]
    settled_score: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    first_treatment_credit: Option<FirstTreatmentCredit>,
    #[serde(default, skip_serializing_if = "V::is_null")]
    ward_plan_result: V,
    #[serde(default)]
    ward_plan_due_at: i32,
    #[serde(default)]
    ward_plan_orders: Vec<String>,
    #[serde(default)]
    ward_order_penalty: i32,
    outcome: String,
    #[serde(default)]
    treatment_tier: String,
    #[serde(default)]
    treated_wrong_dx: bool,
    harmful: i32,
    extras: i32,
    #[serde(default)]
    helpful_extras: i32,
    consulted: bool,
    surgery_until: i32,
    #[serde(default)]
    surgery_preparing: bool,
    #[serde(default)]
    surgery_prep_until: i32,
    surgery_id: String,
    surgery_done: bool,
    wrong_surgeries: i32,
    // Prior operations remain clinical history; only today's penalties are refundable.
    #[serde(default)]
    shift_wrong_surgeries: i32,
    report: V,
    monitor: V,
    returns: i32,
    followup: i32,
    followup_done: bool,
    admitted: bool,
    variant: i32,
    unstable: bool,
    prevented: bool,
    face: String,
    needs_admission: bool,
    #[serde(default)]
    interviewed: bool,
    #[serde(default)]
    referral: String,
    #[serde(default, skip_serializing_if = "V::is_null")]
    reassessment_result: V,
    #[serde(default)]
    carried: bool,
    drugs_confirmed: bool,
    devices_confirmed: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Game {
    case_index_version: u32,
    mode: String,
    department: String,
    difficulty: String,
    phase: String,
    level: i32,
    now: i32,
    end: i32,
    overtime: bool,
    #[serde(default)]
    overtime_settled: bool,
    #[serde(default)]
    exam_overtime: bool,
    early: bool,
    patients: Vec<Patient>,
    stats: Stats,
    #[serde(default)]
    coins: i32,
    #[serde(default)]
    doctor: doctor::Doctor,
    #[serde(default)]
    skills: skills::Skills,
    rating: i32,
    #[serde(default)]
    rating_clamp_offset: i32,
    score: i32,
    stars: i32,
    progress: [i32; 8],
    unlocked: i32,
    #[serde(default)]
    naiwa_progress_version: u32,
    #[serde(default)]
    naiwa_legacy_stages: u8,
    #[serde(default)]
    naiwa_completed: std::collections::BTreeMap<String, std::collections::BTreeSet<i32>>,
    #[serde(default)]
    naiwa_unlocked: bool,
    #[serde(default)]
    naiwa_unlock_pending: bool,
    #[serde(default, skip)]
    naiwa_events: Vec<V>,
    #[serde(default)]
    endless_best: i32,
    #[serde(default)]
    endless_deaths: i32,
    #[serde(default)]
    recent_cases: Vec<usize>,
    collection: Vec<usize>,
    #[serde(default)]
    variants: std::collections::BTreeMap<usize, Vec<String>>,
    pub settings: V,
    #[serde(default)]
    diag_streak: i32,
    #[serde(default)]
    tx_streak: i32,
    #[serde(default, skip)]
    last_feedback_events: Vec<V>,
    used_hints: bool,
    #[serde(default)]
    rest_minutes: i32,
    #[serde(default)]
    physical_count: i32,
    #[serde(default)]
    paid_physicals: i32,
    notices: Vec<String>,
    #[serde(default)]
    notice_log: Vec<Notice>,
    #[serde(default)]
    next_notice_id: u64,
    next_arrival: i32,
    // Single-patient route matrices must not acquire unrelated random patients.
    // This fixture flag never exists in a production build or serialized save.
    #[cfg(test)]
    #[serde(skip)]
    isolate_case_route: bool,
    #[serde(default)]
    critical_enabled: bool,
    tutorial: bool,
}
impl Default for Game {
    fn default() -> Self {
        Self {
            case_index_version: save::INDEX_VERSION,
            mode: "campaign".into(),
            department: "psychiatry".into(),
            difficulty: "normal".into(),
            phase: "menu".into(),
            level: 1,
            now: Default::default(),
            end: Default::default(),
            overtime: Default::default(),
            overtime_settled: false,
            exam_overtime: false,
            early: Default::default(),
            patients: Default::default(),
            stats: Default::default(),
            coins: 0,
            doctor: Default::default(),
            skills: Default::default(),
            rating: 100,
            rating_clamp_offset: 0,
            score: Default::default(),
            stars: Default::default(),
            progress: Default::default(),
            unlocked: 1,
            naiwa_progress_version: 2,
            naiwa_legacy_stages: 0,
            naiwa_completed: Default::default(),
            naiwa_unlocked: false,
            naiwa_unlock_pending: false,
            naiwa_events: Vec::new(),
            endless_best: 0,
            endless_deaths: 0,
            recent_cases: Default::default(),
            collection: Default::default(),
            variants: Default::default(),
            settings: json!({"plainLabGuide":"auto","hintsEnabled":true,"abbrevTipsEnabled":true,"sfx":true,"sfxVolume":80,"music":true,"musicVolume":70,"lastMusicVolume":70,"masterVolume":100,"windowMode":"windowed","resolution":"1280x850","language":"zh-CN","reduceMotion":false,"notifAutoDismissSec":8,"fontScale":100,"keepUnreadInStack":false,"tutorialPromptSeen":false,"patientFaceSkin":"zhapi"}),
            diag_streak: 0,
            tx_streak: 0,
            last_feedback_events: Vec::new(),
            used_hints: Default::default(),
            rest_minutes: 0,
            physical_count: 0,
            paid_physicals: 0,
            notices: Default::default(),
            notice_log: Default::default(),
            next_notice_id: 0,
            next_arrival: Default::default(),
            #[cfg(test)]
            isolate_case_route: false,
            critical_enabled: false,
            tutorial: Default::default(),
        }
    }
}
impl Patient {
    fn occupies_critical_slot(&self) -> bool {
        self.critical && matches!(self.status.as_str(), "active" | "waiting" | "examining" | "referring")
    }

    fn inherited_critical(&self, level: i32, failed: bool) -> bool {
        self.critical_handoff.as_ref().is_some_and(|origin| {
            level > 1 && origin.from_level == level - 1
                && all_surgeries().iter().any(|s| s["id"] == origin.surgery_id)
                && ((self.surgery_until > 0 && self.surgery_id == origin.surgery_id)
                    || self.surgery_history.iter().any(|s| s["surgeryId"] == origin.surgery_id)
                    // Failure cancels pending preparation; a failed shift cannot continue.
                    || failed)
        })
    }

    fn data(&self) -> &'static V {
        &all_cases()[self.case]
    }
}
fn tier(complexity: i32) -> i32 {
    [-15, -30, -50, -70, -90]
        .iter()
        .filter(|&&n| complexity < n)
        .count() as i32
}
impl Game {
    fn emit(&mut self, kind: &str, patient: Option<usize>, text: String) {
        let (slot, legacy) = match patient.and_then(|idx| self.patients.get(idx)) {
            Some(p) => {
                let s = if p.status == "waiting" {
                    "waiting".to_owned()
                } else {
                    p.slot.clone()
                };
                (s, format!("{} · {text}", p.name))
            }
            None => (String::new(), text.clone()),
        };
        self.next_notice_id += 1;
        self.notice_log.push(Notice {
            id: self.next_notice_id,
            at: self.now,
            kind: kind.into(),
            patient,
            slot,
            text,
        });
        if self.notice_log.len() > 80 {
            self.notice_log.remove(0);
        }
        self.notices.push(legacy);
        if self.notices.len() > 80 {
            self.notices.remove(0);
        }
    }
    fn notify(&mut self, msg: String) {
        self.emit("system", None, msg);
    }
    fn easy(&self) -> bool {
        self.difficulty == "easy"
    }
    fn difficulty_percent(&self) -> i32 {
        match self.difficulty.as_str() {
            "easy" => 80,
            "hard" => 110,
            "hell" => 125,
            _ => 100,
        }
    }
    // None means the shift admits critical cases without a concurrent count limit.
    fn critical_capacity(&self) -> Option<usize> {
        if self.department == "psychiatry" && !self.critical_enabled {
            return Some(0);
        }
        self.critical_limit()
    }
    // A new shift's random admission gate does not retroactively cancel prior crises.
    fn critical_limit(&self) -> Option<usize> {
        if self.department != "psychiatry" {
            return None;
        }
        if self.easy() {
            return Some(0);
        }
        match self.difficulty.as_str() {
            "hell" => None,
            "hard" => Some(2),
            _ => Some(1),
        }
    }
    fn minutes(&self, base: i32) -> i32 {
        // 整数上取整到 5 分钟，避免浮点边界产生额外耗时。
        (base * self.difficulty_percent() + 499) / 500 * 5
    }
}
impl Game {
    fn allowed(&self) -> bool {
        let valid_level = match self.mode.as_str() {
            "campaign" => (1..=self.unlocked).contains(&self.level),
            "endless" => self.level >= 1,
            _ => false,
        };
        valid_level
            && playable(&self.department)
            && matches!(
                self.difficulty.as_str(),
                "easy" | "normal" | "hard" | "hell"
            )
            && (1..=8).contains(&self.unlocked)
    }
    pub fn settings(&self) -> &V {
        &self.settings
    }
    fn validate_save(mut g: Self) -> Result<Self, String> {
        if g.coins < 0 || g.doctor.pending_diagnosis < 0
            || g.coins.checked_add(g.doctor.pending_diagnosis).is_none()
            || !(0..=1).contains(&g.doctor.ordinary_rounding_shortfall)
            || g.doctor.ordinary_reward_tenths.is_some_and(|r| !(0..=9).contains(&r))
            || ((g.doctor.pending_diagnosis > 0 || g.doctor.ordinary_rounding_shortfall > 0)
                && g.doctor.ordinary_reward_tenths.is_none())
            || (g.doctor.ordinary_reward_tenths.is_some() &&
                (g.phase != "game" || g.stats.correct_treatments > 0 || g.stats.successful_surgeries > 0))
            || !g.skills.valid()
            || g.patients.iter().any(|p| p.insight > g.skills.insight)
            || !g.allowed()
            || !matches!(g.phase.as_str(), "menu" | "game" | "handoff" | "fail")
            || g.patients
                .iter()
                .any(|p| p.case >= all_cases().len() || p.data()["department"] != g.department)
            || g.collection.iter().chain(&g.recent_cases).chain(g.variants.keys())
                .any(|&id| id >= all_cases().len())
            || !g.settings.is_object()
        {
            return Err("存档中的科室或游戏数据无效".into());
        }
        // Only live visits can resume off-bed work. A settled shift may still
        // describe a referral whose order was cancelled at handoff.
        if g.progress.iter().any(|stars| !(0..=3).contains(stars)) {
            return Err("存档中的班次星级无效".into());
        }
        if g.phase == "game" {
            let mut occupied = std::collections::HashSet::new();
            for patient in &g.patients {
                if patient.status == "active" && !patient.slot.is_empty()
                    && !occupied.insert(patient.slot.as_str())
                {
                    return Err("存档中有重复占用的床位".into());
                }
                match (&patient.pending_referral, patient.status.as_str()) {
                    (Some(order), "referring") if patient.slot.is_empty()
                        && patient.data()["carePlan"].as_array()
                            .is_some_and(|plan| plan.iter().any(|row| row["id"] == order.id)) => {}
                    (Some(_), _) | (None, "referring") => return Err("存档中的转介任务与患者状态不符".into()),
                    (None, _) => {}
                }
            }
        }
        // 为旧存档补齐新增的默认设置字段，确保白名单可正常写入。
        if let (Some(defaults), Some(target)) = (
            Self::default().settings.as_object(),
            g.settings.as_object_mut(),
        ) {
            for (k, v) in defaults {
                if v.is_boolean() && target.get(k).is_some_and(|item| !item.is_boolean()) {
                    return Err("存档中的开关设置无效".into());
                }
                target.entry(k.clone()).or_insert_with(|| v.clone());
            }
        }
        g.migrate_naiwa();
        // 旧版可能保存了强制双危重开局。保留患者、医嘱和进度，只撤销超出限制的危重状态。
        let expired = g.expire_current_critical_deadlines();
        let failed = g.phase == "fail";
        let mut inherited = g.patients.iter()
            .filter(|p| p.occupies_critical_slot() && p.inherited_critical(g.level, failed))
            .count().min(g.critical_limit().unwrap_or(usize::MAX));
        // Reserve legitimate carryovers before considering ordinary charts, regardless
        // of save ordering. A closed gate still admits zero new crises.
        let mut fresh = g.critical_capacity().unwrap_or(usize::MAX).saturating_sub(inherited);
        let live_shift = g.phase == "game";
        for patient in &mut g.patients {
            // Only a live chart can resume a stranded service. Early handoff
            // cancels the pending orders but keeps the patient's historical
            // examination status; reading that settled snapshot must not mark
            // the cancelled examination as completed or queue a new return.
            if live_shift && patient.status == "examining" && patient.pending_exams.is_empty() {
                patient.status = "waiting".into();
                patient.slot.clear();
                patient.exam_returning = true;
                patient.wait = 0;
            }
            if patient.occupies_critical_slot() {
                let remaining = if patient.inherited_critical(g.level, failed) {
                    &mut inherited
                } else {
                    patient.critical_handoff = None;
                    &mut fresh
                };
                if *remaining == 0 {
                    patient.critical = false;
                    patient.countdown = 0;
                    patient.critical_handoff = None;
                } else {
                    *remaining -= 1;
                }
            }
        }
        // Repair old saves stranded in rescue overtime after ordering the last exam.
        if g.phase == "game" && g.now >= g.end && g.patients.iter().any(Patient::awaits_followthrough)
        {
            g.register_exam_followthrough();
            if g.overtime {
                g.finish_empty_overtime();
            }
        }
        if expired && g.phase == "game" {
            g.assign_waiting();
            if g.now >= g.end {
                g.register_exam_followthrough();
                g.finish_empty_overtime();
            }
        }
        g.check_stress();
        Ok(g)
    }
    fn begin(&mut self) {
        self.endless_deaths = 0;
        self.used_hints = self.settings["hintsEnabled"] == true;
        self.tutorial = false;
        self.start_shift();
    }
}
