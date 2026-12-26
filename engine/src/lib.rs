mod catalog;
use catalog::*;
#[cfg(test)]
mod tests;
use rand::{seq::SliceRandom, Rng};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value as V};
mod clinical;
mod doctor;
mod options;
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
    stabilized: bool,
    countdown: i32,
    #[serde(default)]
    critical_rescue_extension_used: bool,
    progression: f64,
    deterioration: f64,
    wait: i32,
    physical: bool,
    #[serde(default)]
    diag_rewarded: bool,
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
    surgery_id: String,
    surgery_done: bool,
    wrong_surgeries: i32,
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
    notices: Vec<String>,
    #[serde(default)]
    notice_log: Vec<Notice>,
    #[serde(default)]
    next_notice_id: u64,
    next_arrival: i32,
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
            endless_best: 0,
            endless_deaths: 0,
            recent_cases: Default::default(),
            collection: Default::default(),
            variants: Default::default(),
            settings: json!({"plainLabGuide":"auto","hintsEnabled":false,"abbrevTipsEnabled":true,"sfx":true,"sfxVolume":80,"music":true,"musicVolume":70,"lastMusicVolume":70,"masterVolume":100,"windowMode":"windowed","resolution":"1280x850","language":"zh-CN","reduceMotion":false,"notifAutoDismissSec":8,"fontScale":100,"keepUnreadInStack":false,"tutorialPromptSeen":false}),
            diag_streak: 0,
            tx_streak: 0,
            last_feedback_events: Vec::new(),
            used_hints: Default::default(),
            notices: Default::default(),
            notice_log: Default::default(),
            next_notice_id: 0,
            next_arrival: Default::default(),
            critical_enabled: false,
            tutorial: Default::default(),
        }
    }
}
impl Patient {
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
        if self.department != "psychiatry" {
            return None;
        }
        if !self.critical_enabled || self.easy() {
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
        if g.coins < 0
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
        // 为旧存档补齐新增的默认设置字段，确保白名单可正常写入。
        if let (Some(defaults), Some(target)) = (
            Self::default().settings.as_object(),
            g.settings.as_object_mut(),
        ) {
            for (k, v) in defaults {
                target.entry(k.clone()).or_insert_with(|| v.clone());
            }
        }
        // 旧版可能保存了强制双危重开局。保留患者、医嘱和进度，只撤销超出限制的危重状态。
        let expired = g.expire_current_critical_deadlines();
        let mut available = g.critical_capacity();
        for patient in &mut g.patients {
            if patient.status == "examining" && patient.pending_exams.is_empty() {
                patient.status = "waiting".into();
                patient.slot.clear();
                patient.exam_returning = true;
                patient.wait = 0;
            }
            if patient.critical
                && matches!(patient.status.as_str(), "active" | "waiting" | "examining" | "referring")
            {
                if let Some(remaining) = &mut available {
                    if *remaining == 0 {
                        patient.critical = false;
                        patient.countdown = 0;
                    } else {
                        *remaining -= 1;
                    }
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
    pub fn apply(&mut self, a: &V) -> Result<(), String> {
        let kind = a["kind"].as_str().ok_or("缺少操作")?;
        self.last_feedback_events.clear();
        match kind {
            "view" => {}
            "reset" => *self = Self::default(),
            "settings" => {
                let input = a["settings"].as_object().ok_or("设置格式错误")?;
                for (k, v) in input {
                    let existing = &self.settings[k];
                    let allowed_string = matches!(
                        (k.as_str(), v.as_str()),
                        ("windowMode", Some("windowed" | "fullscreen" | "borderless"))
                            | (
                                "resolution",
                                Some(
                                    "1024x640"
                                        | "1280x720"
                                        | "1280x850"
                                        | "1440x900"
                                        | "1600x900"
                                        | "1920x1080",
                                ),
                            )
                            | ("plainLabGuide", Some("auto" | "on" | "off"))
                            | ("language", Some("zh-CN" | "en"))
                    );
                    if existing.is_boolean() && v.is_boolean()
                        || existing.is_number() && v.as_u64().is_some_and(|n| n <= 200)
                        || allowed_string
                    {
                        self.settings[k] = v.clone();
                    }
                }
                if self.phase == "game" && self.settings["hintsEnabled"] == true {
                    self.used_hints = true;
                }
            }
            "tutorial" => {
                self.tutorial = a["enabled"] == true;
                self.settings["tutorialPromptSeen"] = true.into();
            }
            "start" => {
                let mode = a["mode"].as_str().unwrap_or_default();
                let department = a["department"].as_str().unwrap_or_default();
                let level = a["level"].as_i64().unwrap_or(1);
                let valid_level = match mode {
                    "campaign" => (1..=self.unlocked as i64).contains(&level),
                    "endless" => level >= 1 && level <= i32::MAX as i64,
                    _ => false,
                };
                if !valid_level
                    || !playable(department)
                    || !matches!(
                        a["difficulty"].as_str(),
                        Some("easy" | "normal" | "hard" | "hell")
                    )
                {
                    return Err("请选择有效的科室、难度、模式和班次".into());
                }
                self.department = department.into();
                self.mode = mode.into();
                self.difficulty = a["difficulty"].as_str().unwrap().into();
                self.level = level as i32;
                self.begin()
            }
            "next"
                if self.phase == "handoff"
                    && !self.early
                    && (self.mode == "endless" || self.level < self.unlocked) =>
            {
                if self.mode == "endless" {
                    if let Some(dept) = a["department"].as_str() {
                        if !playable(dept) {
                            return Err("请选择有效的科室".into());
                        }
                        self.department = dept.into();
                    }
                }
                self.level += 1;
                self.used_hints = self.settings["hintsEnabled"] == true;
                self.tutorial = false;
                self.continue_shift()
            }
            "retry" if matches!(self.phase.as_str(), "handoff" | "fail") => self.begin(),
            _ if self.phase != "game" => return Err("请先开始值班".into()),
            "upgrade" => self.upgrade(a["skill"].as_str().ok_or("请选择技能")?)?,
            "finish" => {
                if self.patients.iter().any(|p| p.pending_referral.is_some() || p.referral_returning) {
                    return Err("还有转介患者尚未返回床位，不能离岗".into());
                }
                if self.patients.iter().any(|p| p.ward_plan_due_at > 0) {
                    return Err("还有留观处置正在执行，完成后才能离岗".into());
                }
                self.finish(true);
            }
            "standby_until_event" => self.standby_until_event()?,
            "standby" => {
                match a["minutes"].as_i64() {
                    Some(n @ (15 | 30 | 60)) => self.advance(n as i32, true),
                    _ => return Err("无效的待命时长".into()),
                }
            }
            _ => {
                if self.expire_current_critical_deadlines() {
                    if self.phase == "game" {
                        self.assign_waiting();
                        if self.now >= self.end {
                            self.register_exam_followthrough();
                            self.finish_empty_overtime();
                        }
                    }
                    return Ok(());
                }
                let i = a["i"].as_u64().ok_or("请选择患者")? as usize;
                let p = self.patients.get(i).ok_or("患者不存在")?;
                if p.status == "referring" {
                    return Err("患者正在转介，回来后才能继续接诊".into());
                }
                if p.status == "examining" {
                    return Err("患者正在检查，回来后才能继续接诊".into());
                }
                if p.status != "active" || p.surgery_until > 0 {
                    return Err("患者不在床位或正在手术".into());
                }
                if p.ward_plan_due_at > 0 {
                    return Err("留观处置正在执行，床位保留；完成后可继续接诊".into());
                }
                if kind == "insight" {
                    return self.use_insight(i);
                }
                let off_bed_order = kind == "exam" || kind == "care"
                    && p.data()["carePlan"].as_array().is_some_and(|rows| !rows.is_empty());
                if off_bed_order && self.exam_overtime && !p.exam_followthrough {
                    return Err("延时接诊期间仅处理续诊患者的新增检查或转介".into());
                }
                let mut choices = ids(a, "choices");
                if kind == "drug" {
                    // Resolve exact legacy aliases before checking the offered
                    // options and duplicate IDs, so both aliases cannot be ordered.
                    for id in &mut choices {
                        if canonical_drug_id(id) != id.as_str() {
                            *id = canonical_drug_id(id).to_owned();
                        }
                    }
                }
                if matches!(kind, "diagnosis" | "drug" | "device" | "exam" | "surgery") {
                    let opts = self.options(p);
                    if kind == "drug" {
                        if let Some(reason) = opts["treatment"]["drugBlockReason"].as_str() {
                            let message = match reason {
                                "ward_plan" => clinical::WARD_DRUG_REDIRECT.into(),
                                "no_route" => "本病例没有普通用药治疗路线".into(),
                                "completed" => "患者已完成有效治疗".into(),
                                "prerequisites" => format!(
                                    "用药前请完成：{}",
                                    p.medication_missing().join("、")
                                ),
                                _ => "当前没有可开立的普通用药".into(),
                            };
                            return Err(message);
                        }
                    }
                    let available = opts[kind].as_array().ok_or("该操作不可用")?;
                    for (n, id) in choices.iter().enumerate() {
                        if choices[..n].contains(id) || !available.iter().any(|v| v["id"] == *id) {
                            return Err("选项重复或不可用".into());
                        }
                    }
                }
                // 诊断可能推进到交班，先保留本次接诊的身份。
                let identity = (p.case, p.variant);
                self.clinical(i, kind, choices)?;
                if kind == "diagnosis" {
                    let (case, variant) = identity;
                    let mut id = all_cases()[case]["id"].as_str().unwrap().to_owned();
                    if variant > 0 {
                        id.push_str(&format!("__v{variant}"));
                    }
                    let seen = self.variants.entry(case).or_default();
                    if !seen.contains(&id) {
                        seen.push(id);
                    }
                }
            }
        }
        Ok(())
    }
}
