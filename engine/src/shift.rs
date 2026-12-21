use super::*;

fn random_name(male: bool) -> String {
    let mut rng = rand::thread_rng();
    let surnames = "王李张刘陈杨黄赵周吴徐孙马朱胡郭何林高罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程魏苏吕丁任卢";
    let given = if male {
        "伟 强 磊 军 勇 明 超 辉 建 文 华 平 宇 浩 凯 俊 杰 涛 鹏 飞 鑫 祥 瑞 博 泽 晨 阳 航 宁 志强 建国 海峰 永强 大伟 文博"
    } else {
        "芳 娜 敏 静 丽 艳 娟 霞 秀英 桂英 婷 雪 倩 琳 欣 颖 洁 璐 梓涵 雨萌 悦 雅 彤 琪 妍 佳 慧 晓丽 玉梅 爱玲 淑珍 文静"
    };
    let surname = surnames
        .chars()
        .nth(rng.gen_range(0..surnames.chars().count()))
        .unwrap();
    let names: Vec<_> = given.split_whitespace().collect();
    format!("{}{}", surname, names.choose(&mut rng).unwrap())
}

fn arrival_weight(case: &V, night: bool, easy: bool) -> f64 {
    let complexity = case["initialComplexity"].as_i64().unwrap_or(0);
    if case["critical"] == true {
        if night {
            8.
        } else {
            6.
        }
    } else if !easy && case["canBecomeCritical"] == true {
        if night {
            5.
        } else {
            4.
        }
    } else if complexity <= -60 || case["needsAdmission"] == true {
        if night {
            4.
        } else {
            3.
        }
    } else {
        1.
    }
}

fn arrival_totals(rows: impl Iterator<Item = &'static V>, night: bool) -> (f64, f64) {
    rows.fold((0., 0.), |(critical, other), c| {
        let weight = arrival_weight(c, night, false);
        if c["critical"] == true {
            (critical + weight, other)
        } else {
            (critical, other + weight)
        }
    })
}

fn normal_critical_scale(candidates: &[usize], night: bool) -> f64 {
    let (base_critical, base_other) = arrival_totals(
        cases().iter().filter(|c| c["expansionCategory"].is_null()),
        night,
    );
    let (critical, other) = arrival_totals(candidates.iter().map(|&i| &all_cases()[i]), night);
    if critical == 0. || base_other == 0. || other == 0. {
        return 1.;
    }
    // Keep adding urgent scenarios from increasing the chance of an immediate
    // critical arrival in Normal. Do not boost a pool below the legacy ratio.
    (base_critical * other / (base_other * critical)).clamp(f64::MIN_POSITIVE, 1.)
}

impl Game {
    fn night(&self) -> bool {
        self.level % 2 == 0
    }
    pub(super) fn death_limit(&self) -> i32 {
        match self.difficulty.as_str() {
            "easy" => 90,
            "hard" => 55,
            "hell" => 40,
            _ => 70,
        }
    }

    pub(crate) fn start_shift(&mut self) {
        self.open_shift(None);
    }

    pub(crate) fn continue_shift(&mut self) {
        // 只有正常交班的「下一班」继承一张留观床。重试和新开局不继承。
        let handoff = self
            .patients
            .iter()
            .find(|p| p.data()["department"] == self.department && p.can_carry())
            .cloned();
        self.open_shift(handoff);
    }

    fn open_shift(&mut self, handoff: Option<Patient>) {
        self.phase = "game".into();
        (self.now, self.end) = if self.night() {
            (1020, 1920)
        } else {
            (480, 1020)
        };
        self.stats = Stats::default();
        // 按 1 周 = 7 班（第 1、8 班开始）重置医生四项数值；过劳失败后重试也重置以避免死循环。
        if self.level <= 1 || (self.level - 1) % 7 == 0 || self.doctor.exhausted() {
            self.doctor = doctor::Doctor::default();
        } else {
            self.doctor.clear_ledger();
        }
        self.rating = 100;
        self.rating_clamp_offset = 0;
        self.score = 0;
        self.stars = 0;
        self.overtime = false;
        self.overtime_settled = false;
        self.exam_overtime = false;
        self.early = false;
        self.notices.clear();
        self.notice_log.clear();
        self.diag_streak = 0;
        self.tx_streak = 0;
        self.last_feedback_events.clear();
        self.next_notice_id = 0;
        self.patients.clear();
        // 每班只抽一次，读档或频繁操作不会提高危重概率；夜班危重概率高于白班。
        let critical_chance = if self.night() { 0.55 } else { 0.35 };
        self.critical_enabled = self.department != "psychiatry"
            || (!self.easy() && rand::thread_rng().gen_bool(critical_chance));
        let count = if self.night() || self.difficulty_percent() > 100 {
            3
        } else {
            2
        };
        if self.pressure_shift() {
            self.critical_arrival();
            self.critical_arrival();
        }
        // Reserve one existing opening slot for a campaign's scripted case.
        if self.mode == "campaign" {
            let opener = all_cases().iter().position(|case| {
                case["department"] == self.department
                    && case["campaignOpeningLevel"].as_i64() == Some(i64::from(self.level))
            });
            if let Some(index) = opener {
                self.spawn(index);
            }
        }
        if let Some(mut p) = handoff {
            // 首诊和监护已结算，保留回报与访谈，不再占用新班危重名额。
            p.carried = true;
            p.prior_success = true;
            p.critical = false;
            p.countdown = 0;
            p.spawn = self.now;
            p.exam_followthrough = false;
            p.exam_returning = false;
            self.place(p, true, false);
            self.emit(
                "change",
                Some(self.patients.len() - 1),
                "上班留观交接 · 继续复评".into(),
            );
        }
        for _ in self.patients.len()..count {
            self.arrival();
        }
        self.schedule_arrival();
    }

    fn schedule_arrival(&mut self) {
        let delay = rand::thread_rng().gen_range(40.0_f64..70.0).round() as i32;
        let due = self.now + delay;
        self.next_arrival = if !self.night() && (720..810).contains(&due) {
            810
        } else {
            due
        };
    }

    fn critical_slot_free(&self) -> bool {
        let Some(capacity) = self.critical_capacity() else {
            return true;
        };
        self.patients
            .iter()
            .filter(|p| {
                p.critical && matches!(p.status.as_str(), "active" | "waiting" | "examining")
            })
            .count()
            < capacity
    }

    fn pressure_shift(&self) -> bool {
        self.department != "psychiatry"
            && (self.difficulty == "hell" || (self.mode == "campaign" && self.level == 8))
    }

    fn critical_arrival(&mut self) {
        let pool: Vec<_> = all_cases()
            .iter()
            .enumerate()
            .filter(|(_, c)| c["department"] == self.department && c["critical"] == true)
            .map(|(i, _)| i)
            .collect();
        let fresh: Vec<_> = pool
            .iter()
            .copied()
            .filter(|i| !self.patients.iter().any(|p| p.case == *i))
            .collect();
        let candidates = if fresh.is_empty() { &pool } else { &fresh };
        if let Some(&index) = candidates.choose(&mut rand::thread_rng()) {
            self.spawn(index);
        }
    }

    fn arrival(&mut self) {
        let allow_critical = self.critical_slot_free();
        let mut pool: Vec<_> = all_cases()
            .iter()
            .enumerate()
            .filter(|(_, c)| {
                c["department"] == self.department && (allow_critical || c["critical"] != true)
            })
            .map(|(i, _)| i)
            .collect();
        // A small specialty may exhaust its templates before handoff. Cycle
        // through the least-used ones; spawn assigns a distinct variant ID.
        let seen = |index: usize| self.patients.iter().filter(|p| p.case == index).count();
        let minimum = if self.department == "psychiatry" {
            0
        } else {
            pool.iter().map(|&i| seen(i)).min().unwrap_or(0)
        };
        pool.retain(|&i| seen(i) == minimum);
        if self.department != "psychiatry" {
            if let Some(&index) = pool.choose(&mut rand::thread_rng()) {
                self.spawn(index);
            }
            return;
        }
        // 跨班优先避开近期已出现过的病例模板，防止连续两班抽到高度重复的病例。
        let fresh: Vec<_> = pool
            .iter()
            .copied()
            .filter(|i| !self.recent_cases.contains(i))
            .collect();
        let candidates = if fresh.is_empty() { &pool } else { &fresh };
        let night = self.night();
        let easy = self.easy();
        let mut rng = rand::thread_rng();
        let critical_scale = if self.difficulty == "normal" && allow_critical {
            normal_critical_scale(candidates, night)
        } else {
            1.
        };
        let picked = candidates
            .choose_weighted(&mut rng, |&i| {
                let c = &all_cases()[i];
                let weight = arrival_weight(c, night, easy);
                if c["critical"] == true {
                    weight * critical_scale
                } else {
                    weight
                }
            })
            .ok()
            .copied()
            .or_else(|| candidates.choose(&mut rng).copied());
        if let Some(index) = picked {
            self.spawn(index);
        }
    }

    pub(crate) fn spawn(&mut self, index: usize) {
        let c = &all_cases()[index];
        let complexity = c["initialComplexity"].as_i64().unwrap() as i32;
        let interval = c["deteriorationInterval"].as_f64().unwrap_or(50.);
        let critical = c["critical"] == true && self.critical_slot_free();
        let needs_admission = c["needsAdmission"] == true;
        let lo = c["ageRange"][0].as_i64().unwrap() as i32;
        let hi = c["ageRange"][1].as_i64().unwrap() as i32;
        // 通知按姓名关联患者，避免同一班内两名患者重名。
        let mut name = c["fixedName"]
            .as_str()
            .filter(|name| !name.trim().is_empty())
            .map(str::to_owned)
            .unwrap_or_else(|| random_name(c["sex"] == "male"));
        if self.patients.iter().any(|p| p.name == name) {
            name.push_str(&format!("（{}）", self.patients.len() + 1));
        }
        let p = Patient {
            case: index,
            variant: self.patients.iter().filter(|p| p.case == index).count() as i32,
            name,
            // 病历首句明确写出年龄时，避免随机档案与病历冲突。
            age: c["medicalRecord"]
                .as_str()
                .and_then(|s| s.trim_start_matches("患者").split_once('岁'))
                .and_then(|(age, _)| age.trim().parse().ok())
                .unwrap_or_else(|| rand::thread_rng().gen_range(lo..=hi)),
            visit: self.now,
            spawn: self.now,
            complexity,
            severity: tier(complexity),
            critical,
            needs_admission,
            face: c["initialFace"].as_str().unwrap_or("F0").into(),
            countdown: if critical { self.death_limit() } else { 0 },
            deterioration: interval,
            progression: if c["canBecomeCritical"] == true {
                (interval * 0.8).max(20.)
            } else {
                0.
            },
            ..Patient::default()
        };
        let classic = self.department != "psychiatry";
        let ward = classic && (self.night() || critical || needs_admission);
        self.place(p, ward, classic && self.night());
    }

    fn place(&mut self, mut p: Patient, ward: bool, fallback: bool) {
        p.slot = self.free_slot(ward, fallback).unwrap_or_default();
        let waiting = p.slot.is_empty();
        p.status = if waiting { "waiting" } else { "active" }.into();
        let chief = p.data()["chiefComplaint"]
            .as_str()
            .unwrap_or("")
            .trim()
            .trim_matches(&['「', '」'][..]);
        let preview: String = if chief.chars().count() > 20 {
            format!("{}…", chief.chars().take(20).collect::<String>())
        } else if !chief.is_empty() {
            chief.to_owned()
        } else {
            "待接诊".into()
        };
        let is_followup = p.name.contains("（复诊）");
        let text = format!(
            "{}{}{}",
            preview,
            if p.variant > 0 { "（变体）" } else { "" },
            if waiting { "（候诊）" } else { "" }
        );
        let case_idx = p.case;
        self.patients.push(p);
        let idx = self.patients.len() - 1;
        if !is_followup {
            self.recent_cases.retain(|&c| c != case_idx);
            self.recent_cases.push(case_idx);
            if self.recent_cases.len() > 28 {
                let drop = self.recent_cases.len() - 28;
                self.recent_cases.drain(0..drop);
            }
        }
        self.emit(
            if is_followup { "followup" } else { "admit" },
            Some(idx),
            text,
        );
    }

    pub(crate) fn outpatient_capacity(&self) -> i32 {
        match (self.department.as_str(), self.night()) {
            ("psychiatry", false) => 9,
            ("psychiatry", true) => 4,
            (_, false) => 6,
            (_, true) => 2,
        }
    }

    pub(crate) fn free_slot(&self, prefer_ward: bool, fallback: bool) -> Option<String> {
        let available = |kind: &str, n: i32| {
            (1..=n).map(|i| format!("{kind}-{i:02}")).find(|key| {
                !self
                    .patients
                    .iter()
                    .any(|p| p.status == "active" && p.slot == *key)
            })
        };
        let op = || available("op", self.outpatient_capacity());
        let wd = || available("wd", 6);
        if prefer_ward {
            wd().or_else(|| if fallback { op() } else { None })
        } else if self.department != "psychiatry" {
            op().or_else(wd)
        } else {
            op()
        }
    }

    pub(crate) fn assign_waiting(&mut self) {
        // Returning from testing is the continuation of the same visit.
        let mut queue: Vec<_> = self
            .patients
            .iter()
            .enumerate()
            .filter(|(_, p)| p.status == "waiting" && (!self.exam_overtime || p.exam_followthrough))
            .map(|(i, p)| {
                (
                    !p.exam_returning,
                    p.spawn,
                    i,
                    if p.exam_returning {
                        p.exam_from_ward
                    } else {
                        self.department != "psychiatry"
                            && (self.night() || p.critical || p.needs_admission)
                    },
                )
            })
            .collect();
        queue.sort_unstable();
        for (_, _, i, ward) in queue {
            // A test is part of the same visit, not an admission or transfer order.
            let fallback = self.department != "psychiatry" && self.night();
            if let Some(slot) = self.free_slot(ward, fallback) {
                let p = &mut self.patients[i];
                p.slot = slot;
                p.status = "active".into();
                let done = std::mem::take(&mut p.exam_batch_done);
                let prefix = if done.is_empty() {
                    String::new()
                } else {
                    format!("检查结果已回报：{}，", done.join("、"))
                };
                let notice = if p.exam_returning {
                    (!done.is_empty()).then(|| ("lab", format!("{prefix}已返回续诊")))
                } else {
                    Some(("admit", "已入格".into()))
                };
                p.exam_returning = false;
                if let Some((kind, event)) = notice {
                    self.emit(kind, Some(i), event);
                }
            }
        }
    }

    fn process_events(&mut self, rest_from: Option<i32>) {
        enum Event {
            Rest,
            Arrival,
            Surgery(usize),
            WardPlan(usize),
            Exams(usize),
            Followup(usize),
        }
        let end = self.now;
        // 一次操作可能跨过多个事件。按各自时点落床，之后只扣患者实际入场后的时间。
        let mut events = vec![];
        // 按检查实际回报时的士气发奖，整段待命与拆分待命应等价。
        if let Some(start) = rest_from {
            for at in (start.saturating_add(5)..=end).step_by(5) {
                events.push((at, Event::Rest));
            }
            if end - start < 5 {
                events.push((end, Event::Rest));
            }
        }
        if self.next_arrival > 0 && self.next_arrival <= end {
            events.push((self.next_arrival, Event::Arrival));
            self.next_arrival = 0;
        }
        for (i, p) in self.patients.iter().enumerate() {
            let times: std::collections::BTreeSet<_> = p
                .pending_exams
                .iter()
                .map(|exam| exam.due_at)
                .filter(|&at| at <= end)
                .collect();
            events.extend(times.into_iter().map(|at| (at, Event::Exams(i))));
            if p.ward_plan_due_at > 0 && p.ward_plan_due_at <= end {
                events.push((p.ward_plan_due_at, Event::WardPlan(i)));
            }
            if p.surgery_until > 0 && p.surgery_until <= end {
                events.push((p.surgery_until, Event::Surgery(i)));
            }
            if p.status == "discharged" && !p.followup_done && p.followup > 0 && p.followup <= end {
                events.push((p.followup, Event::Followup(i)));
            }
        }
        events.sort_by_key(|e| e.0);
        let mut schedule = false;
        for (at, event) in events {
            self.now = at;
            match event {
                Event::Rest => self.doctor.elapse(5, doctor::Activity::Standby),
                Event::Arrival => {
                    if !self.overtime && (!self.exam_overtime || at < self.end) {
                        self.arrival();
                        schedule = !self.exam_overtime;
                    }
                }
                Event::Surgery(i) => self.settle_surgery(i),
                Event::WardPlan(i) => self.settle_ward_plan(i),
                Event::Exams(i) => self.settle_exams(i),
                Event::Followup(i) => {
                    if self.overtime || (self.exam_overtime && at >= self.end) {
                        self.patients[i].followup_done = true
                    } else if self.patients[i].monitor["active"] != true {
                        self.followup(i, at)
                    }
                }
            }
        }
        self.now = end;
        if schedule {
            self.schedule_arrival()
        }
    }

    fn followup(&mut self, i: usize, at: i32) {
        let allow_critical = self.critical_slot_free();
        let p = &mut self.patients[i];
        p.followup_done = true;
        if p.monitor["triggered"] == true {
            return;
        }
        let ward = p.critical
            || p.severity >= 3
            || matches!(p.face.as_str(), "F3" | "F4" | "F5" | "F6" | "F7");
        let critical = allow_critical && (p.critical || p.severity >= 5);
        let mut prior_exams = p.prior_exams.clone();
        for id in p.exams.iter().filter_map(|e| e["id"].as_str()) {
            if is_recommended_exam(p.data(), id) && !prior_exams.iter().any(|done| done == id) {
                prior_exams.push(id.to_owned());
            }
        }
        let visit = Patient {
            prior_exams,
            diag_rewarded: p.diag_rewarded,
            first_wrong_tx_forgiven: p.first_wrong_tx_forgiven,
            prior_success: p.prior_success || p.outcome == "improved",
            case: p.case,
            name: format!("{}（复诊）", p.name),
            age: p.age,
            visit: at,
            spawn: at,
            face: p.face.clone(),
            complexity: p.complexity,
            severity: p.severity.max(2),
            needs_admission: ward,
            critical,
            deterioration: 50.,
            progression: (p.data()["deteriorationInterval"].as_f64().unwrap_or(50.) * 0.8).max(20.),
            countdown: if critical { self.death_limit() } else { 0 },
            ..Patient::default()
        };
        self.place(visit, false, false);
    }

    pub(crate) fn tick_discharged(&mut self, i: usize, delta: i32) {
        let p = &self.patients[i];
        if p.status != "discharged" || p.monitor["active"] != true {
            return;
        }
        let discharged = p.monitor["dischargedAt"]
            .as_i64()
            .unwrap_or(self.now as i64) as i32;
        let elapsed = delta.min(self.now - discharged);
        if elapsed <= 0 || !self.monitor_triggered(i, elapsed) {
            return;
        }
        // 本次离院监测与复诊共用同一患者记录。触发返院时只重置床位、计时和病情。
        let allow_critical = self.critical_slot_free();
        let slot = self.free_slot(false, false);
        let limit = self.death_limit();
        let p = &mut self.patients[i];
        let m = &p.monitor;
        let base = m["baselineComplexity"]
            .as_i64()
            .unwrap_or(p.complexity as i64) as i32;
        let current = m["currentComplexity"]
            .as_i64()
            .unwrap_or((base - 10) as i64) as i32;
        p.complexity = current.min(base - 4).max(-100);
        p.severity = tier(p.complexity).max(m["currentSeverityTier"].as_i64().unwrap_or(0) as i32);
        if p.data()["wardPlan"].is_object() {
            // The return is a new treatment attempt. Keep the previous discharge report,
            // but do not let an old plan lock or score the new round.
            p.outcome.clear();
            p.ward_plan_result = V::Null;
            p.settled_score = 0;
        }
        p.stabilized = false;
        p.critical = allow_critical && (m["currentCritical"] == true || p.severity >= 5);
        p.countdown = 0;
        if p.critical {
            p.countdown = limit;
        } else {
            p.unstable = true;
        }
        let faces = &p.data()["faceProgression"];
        p.face = faces[usize::from(p.severity < 4)]
            .as_str()
            .or(faces[0].as_str())
            .map(str::to_owned)
            .unwrap_or_else(|| format!("F{}", p.severity));
        p.status = if slot.is_some() { "active" } else { "waiting" }.into();
        p.slot = slot.unwrap_or_default();
        p.followup_done = true;
        p.followup = 0;
        p.returns += 1;
        p.spawn = self.now;
        p.wait = 0;
        p.deterioration = if p.critical { 35. } else { 45. };
        self.stats.returns += 1;
        let message = format!(
            "病情恶化返院 · 基础分 -50（复杂度 {} → {}）",
            base, p.complexity
        );
        self.emit("return_urgent", Some(i), message);
    }

    fn tick_patients(&mut self, delta: i32) {
        let rate = match self.difficulty.as_str() {
            "easy" => 0.5,
            "hard" => 1.5,
            "hell" => 2.0,
            _ => 1.0,
        };
        let limit = self.death_limit();
        let mut messages = Vec::new();
        let mut deferred = Vec::new();
        for i in 0..self.patients.len() {
            // 同一轮可能有多名患者同时恶化或返院，逐人重新检查名额。
            let allow_critical = self.critical_slot_free();
            let p = &mut self.patients[i];
            let dt = delta.min(self.now - p.spawn).max(0);
            match p.status.as_str() {
                "discharged" => {
                    if self.exam_overtime {
                        continue;
                    }
                    self.tick_discharged(i, delta);
                    let p = &self.patients[i];
                    if !p.followup_done
                        && p.followup > 0
                        && p.followup <= self.now
                        && p.monitor["active"] != true
                    {
                        let expiry = p.monitor["dischargedAt"].as_i64().unwrap_or(0)
                            + p.monitor["windowMinutes"].as_i64().unwrap_or(5);
                        deferred.push((p.followup.max(expiry as i32).min(self.now), i));
                    }
                }
                "waiting" => {
                    p.wait += dt;
                    if p.wait > 30
                        && !p.exam_returning
                        && !p.critical
                        && p.severity < 3
                        && rand::thread_rng().gen_bool(0.18)
                    {
                        p.status = "left".into();
                        p.pending_exams.clear();
                        self.stats.left += 1;
                        messages.push((i, "候诊超时离院".to_owned()));
                    }
                }
                "active" | "examining" if p.surgery_until == 0 => {
                    let mut local = Vec::new();
                    p.progress(dt, rate, limit, allow_critical, &mut local);
                    for m in local {
                        let clean = m
                            .strip_prefix(&p.name)
                            .unwrap_or(&m)
                            .trim_start()
                            .to_owned();
                        messages.push((i, clean));
                    }
                    if p.status == "deceased" {
                        p.pending_exams.clear();
                        self.stats.deaths += 1;
                        if self.mode == "endless" {
                            self.endless_deaths += 1;
                        }
                    }
                }
                _ => {}
            }
        }
        for (idx, msg) in messages {
            self.emit("change", Some(idx), msg);
        }
        if (self.mode == "endless" && self.endless_deaths >= 3)
            || (self.mode != "endless" && self.stats.deaths >= 2)
        {
            self.phase = "fail".into();
            return;
        }
        deferred.sort_unstable();
        for (at, i) in deferred {
            self.followup(i, at)
        }
        self.assign_waiting();
    }

    fn rescuing(&self) -> bool {
        self.patients
            .iter()
            .any(|p| p.status == "active" && p.critical && !p.stabilized && p.surgery_until == 0)
    }

    // 两种加班各自独立结算：
    // - 检查延时结束不中断仍在进行的抢救；
    // - 抢救达到 60 分钟上限或无可操作患者时照常结算，但不踢走仍在续诊的检查患者。
    pub(crate) fn finish_empty_overtime(&mut self) {
        if self.phase != "game" {
            return;
        }
        if self.exam_overtime {
            self.assign_waiting();
            if !self.patients.iter().any(|p| {
                p.exam_followthrough
                    && matches!(p.status.as_str(), "examining" | "waiting" | "active")
            }) {
                self.exam_overtime = false;
            }
        }
        if self.overtime {
            self.assign_waiting();
            let capped = self.now >= self.end + 60;
            let no_operable = !self
                .patients
                .iter()
                .any(|p| p.status == "active" && p.surgery_until == 0);
            if capped || no_operable {
                if capped
                    && !self.overtime_settled
                    && self
                        .patients
                        .iter()
                        .any(|p| p.status == "active" && p.critical && !p.stabilized)
                {
                    self.stats.unstable_prognosis += 1;
                }
                self.overtime = false;
                self.overtime_settled = true;
                if self.exam_overtime {
                    self.notify("抢救加班已结算，继续等待检查返诊患者完成接诊".into());
                }
            }
        }
        if self.now >= self.end && !self.overtime && !self.exam_overtime {
            self.finish(false);
        }
    }

    pub(crate) fn advance(&mut self, minutes: i32, standby: bool) {
        let activity = if standby {
            doctor::Activity::Standby
        } else {
            doctor::Activity::Work
        };
        self.advance_for(minutes, activity);
    }

    pub(super) fn check_stress(&mut self) -> bool {
        if self.phase == "game" && self.doctor.exhausted() {
            self.phase = "fail".into();
            self.refresh_score();
            return true;
        }
        false
    }

    pub(super) fn advance_for(&mut self, minutes: i32, activity: doctor::Activity) {
        let standby = matches!(activity, doctor::Activity::Standby);
        if self.phase != "game" || (standby && self.overtime) {
            return;
        }
        let old = self.now;
        let limit = if self.overtime {
            self.end + 60
        } else if self.exam_overtime {
            i32::MAX
        } else {
            self.end
        };
        self.now = old.saturating_add(self.minutes(minutes)).min(limit);
        if old <= self.end && self.now >= self.end && !self.exam_overtime {
            let mut count = 0;
            for p in &mut self.patients {
                if (p.status == "examining" && !p.pending_exams.is_empty())
                    || (p.status == "waiting" && p.exam_returning)
                    || (p.status == "active" && p.ward_plan_due_at > 0)
                {
                    p.exam_followthrough = true;
                    count += 1;
                }
            }
            if count > 0 {
                self.exam_overtime = true;
                if self.next_arrival >= self.end {
                    self.next_arrival = 0;
                }
                self.notify(format!(
                    "延时接诊：等待 {count} 位患者完成检查或留观处置，不再接收新患者"
                ));
            }
        }
        let before = self.overtime;
        if self.now >= self.end && !standby && !self.overtime_settled && self.rescuing() {
            self.overtime = true;
        }
        if !standby {
            let night_work = self.night() && matches!(activity, doctor::Activity::Work);
            self.doctor.elapse(self.now - old, activity);
            if night_work {
                self.doctor.night_fatigue(self.now - old);
            }
        }
        if self.check_stress() {
            return;
        }
        self.process_events(standby.then_some(old));
        if self.department != "psychiatry" && self.now < self.end {
            let checkpoint = if self.night() { 1380 } else { 696 };
            if self.pressure_shift()
                && old < checkpoint
                && self.now >= checkpoint
                && self
                    .patients
                    .iter()
                    .filter(|p| {
                        p.critical
                            && matches!(p.status.as_str(), "active" | "waiting" | "examining")
                    })
                    .count()
                    < 2
            {
                self.critical_arrival();
            }
            if standby
                && matches!(self.difficulty.as_str(), "hard" | "hell")
                && rand::thread_rng().gen_bool((f64::from(self.now - old) / 60.).clamp(0., 1.))
            {
                self.arrival();
            }
        }
        self.tick_patients(self.now - old);
        self.refresh_rating();
        if self.phase != "game" || self.now < self.end {
            return;
        }
        if !self.overtime && !self.overtime_settled && self.rescuing() {
            self.overtime = true;
        }
        self.finish_empty_overtime();
        if self.phase != "game" {
            return;
        }
        if self.overtime && !before {
            self.notify("已进入加班，仍有危重患者在抢救".into());
        }
    }

    pub(crate) fn raw_rating(&self) -> i32 {
        let s = &self.stats;
        let baseline = 100
            - 6 * s.wrong_diagnoses
            - 5 * s.wrong_treatments
            - 18 * s.deaths
            - 10 * i32::from(s.unstable_prognosis > 0)
            + (4 * s.consults).min(12)
            + (5 * s.stabilized).min(15)
            + s.completeness_rating
            + self.rating_clamp_offset;
        let (count, total) = self
            .patients
            .iter()
            .filter(|p| p.status == "active")
            .fold((0, 0), |(n, sum), p| (n + 1, sum + p.complexity));
        if count == 0 {
            return baseline;
        }
        let cap = f64::from(self.outpatient_capacity() + 6);
        let occupancy = (count as f64 / cap).min(1.);
        // 按总容量累计负荷，避免“治好轻症患者出院反而拉低剩余患者均值导致当班扣分”的倒挂。
        let load = total as f64 / cap;
        // JS Math.round 遇到负半数时向正无穷取整。
        (baseline as f64 + load - (occupancy * 15.).floor() + 0.5).floor() as i32
    }

    pub(crate) fn multiplier(&self) -> f64 {
        let difficulty = f64::from(self.difficulty_percent()) / 100.;
        if self.used_hints {
            difficulty * 0.80
        } else {
            difficulty
        }
    }

    pub(crate) fn refresh_rating(&mut self) {
        let raw = self.raw_rating();
        let clamped = raw.clamp(-100, 100);
        if raw != clamped {
            // 丢弃超出 [-100, 100] 的溢出缓冲，使后续加减分立即生效。
            self.rating_clamp_offset += clamped - raw;
        }
        self.rating = clamped;
        self.refresh_score();
    }

    // 交班和离院前的收据以当前显示的当班评价计分，避免提前计入尚未刷新的负荷。
    pub(crate) fn refresh_score(&mut self) {
        let s = &self.stats;
        let raw = 1000
            + 50 * s.correct_diagnoses
            + 40 * s.correct_treatments
            + 30 * s.stabilized
            + 20 * s.consults
            - 80 * s.wrong_diagnoses
            - 60 * s.wrong_treatments
            - 200 * s.deaths
            - 30 * s.left
            - 30 * s.unstable_discharges
            - 30 * s.harmful
            - 10 * s.extras
            + s.completeness_score
            - 50 * s.returns
            + 50 * s.successful_surgeries
            - 60 * s.wrong_surgeries
            - 30 * s.redundant_surgeries
            + self.rating;
        self.score = (raw.max(0) as f64 * self.multiplier()).floor() as i32;
        self.stars = match self.score {
            900.. => 3,
            700.. => 2,
            500.. => 1,
            400.. if self.easy() => 1,
            _ => 0,
        };
    }

    pub(crate) fn finish(&mut self, early: bool) {
        if self.phase != "game" {
            return;
        }
        for i in 0..self.patients.len() {
            self.patients[i].pending_exams.clear();
            if self.patients[i].surgery_until > 0 {
                self.settle_surgery(i)
            }
        }
        self.early = early;
        self.phase = "handoff".into();
        self.refresh_score();
        if !early {
            if self.mode == "endless" {
                self.endless_best = self.endless_best.max(self.level);
            } else if (1..=8).contains(&self.level) {
                let best = &mut self.progress[(self.level - 1) as usize];
                *best = (*best).max(self.stars);
                self.unlocked = self.unlocked.max((self.level + 1).min(8));
            }
        }
    }
}

impl Patient {
    fn progress(
        &mut self,
        minutes: i32,
        rate: f64,
        limit: i32,
        allow_critical: bool,
        messages: &mut Vec<String>,
    ) {
        let elapsed = minutes as f64 * rate;
        let c = self.data();
        if allow_critical
            && !self.critical
            && c["canBecomeCritical"] == true
            && !self.stabilized
            && !self.prevented
        {
            let penalty = if self.outcome == "worsened" { 1.6 } else { 1. };
            self.progression -= elapsed
                * penalty
                * if self.correct == Some(false) {
                    1.25
                } else {
                    1.
                };
            if self.progression <= 0. {
                self.critical = true;
                self.severity = 5;
                self.complexity = (self.complexity - 12).clamp(-100, -91);
                self.face = "F6".into();
                self.countdown = limit;
                messages.push(format!("{} 已转为危重，需立即处理", self.name));
            }
        }
        if (self.critical || self.unstable) && !self.ward_plan_complete() {
            self.deterioration -= elapsed;
            if self.deterioration <= 0. {
                // Preserve easy's legacy grace period, without applying the higher
                // difficulty rates twice (elapsed is already scaled above).
                self.deterioration = if self.critical { 35. } else { 50. } / rate.min(1.);
                if self.severity < 5 {
                    self.severity += 1;
                    self.complexity = (self.complexity
                        + c["deteriorationStep"].as_i64().unwrap_or(-12) as i32)
                        .max(-100);
                    for i in [1, 0] {
                        if c["complexityProgression"][i]
                            .as_i64()
                            .is_some_and(|t| self.complexity as i64 <= t)
                        {
                            if let Some(face) = c["faceProgression"][i + 1].as_str() {
                                self.face = face.into();
                            }
                            break;
                        }
                    }
                    messages.push(format!("{} 病情加重", self.name));
                }
                if self.critical && !self.stabilized && self.severity >= 5 && self.countdown <= 0 {
                    self.countdown = limit;
                }
            }
        }
        if self.critical && !self.stabilized && self.countdown > 0 {
            let old = self.countdown;
            self.countdown -= minutes;
            if self.countdown <= 0 {
                self.status = "deceased".into();
                self.slot.clear();
                messages.push(format!("{} 不幸去世", self.name));
            } else if old > 20 && self.countdown <= 20 {
                messages.push(format!(
                    "{} 危重 · 剩余约 {} 分钟",
                    self.name, self.countdown
                ));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day() -> Game {
        Game {
            phase: "game".into(),
            level: 1,
            critical_enabled: true,
            now: 480,
            end: 1020,
            ..Game::default()
        }
    }

    #[test]
    fn score_includes_load_surgery_and_return_penalties() {
        let mut g = day();
        g.spawn(0); // 首例复杂度 -24，日班容量 15（占用率 1/15）。
        g.stats = Stats {
            correct_diagnoses: 1,
            correct_treatments: 1,
            stabilized: 1,
            consults: 1,
            wrong_diagnoses: 1,
            wrong_treatments: 1,
            deaths: 1,
            left: 1,
            unstable_discharges: 1,
            harmful: 1,
            extras: 1,
            completeness_score: 40,
            completeness_rating: 8,
            unstable_prognosis: 1,
            returns: 1,
            successful_surgeries: 1,
            wrong_surgeries: 1,
            redundant_surgeries: 1,
            ..Stats::default()
        };
        g.refresh_rating();
        assert_eq!((g.rating, g.score, g.stars), (75, 725, 2));
        g.used_hints = true;
        g.difficulty = "easy".into();
        g.finish(true);
        assert_eq!((g.score, g.stars, g.unlocked), (464, 1, 1));
    }

    #[test]
    fn discharging_mild_patient_with_good_score_never_lowers_rating() {
        let mut g = day();
        g.spawn(0); // 轻症（焦虑）
        let mild_idx = 0;
        let severe_idx = 1;
        // 放入一名高复杂度重症患者，模拟原先“均值负荷倒挂”场景。
        g.spawn(1);
        g.patients[mild_idx].complexity = 0;
        g.patients[severe_idx].complexity = -60;
        g.refresh_rating();

        // 给轻症患者完成查体、检查、正确诊断与有效治疗后出院。
        g.apply(&serde_json::json!({"kind":"physical","i":mild_idx}))
            .unwrap();
        g.apply(&serde_json::json!({"kind":"exam","i":mild_idx,"choices":["ecg"]}))
            .unwrap();
        g.advance(60, true);
        g.apply(&serde_json::json!({"kind":"diagnosis","i":mild_idx,"choices":["anxiety"]}))
            .unwrap();
        g.apply(
            &serde_json::json!({"kind":"drug","i":mild_idx,"choices":["sertraline","lorazepam"]}),
        )
        .unwrap();
        g.apply(&serde_json::json!({"kind":"device","i":mild_idx,"choices":["bp_monitor"]}))
            .unwrap();
        let before = g.rating;
        g.apply(&serde_json::json!({"kind":"discharge","i":mild_idx}))
            .unwrap();
        let receipt = &g.patients[mild_idx].report["receipt"];
        let total = g.patients[mild_idx].report["totalScore"].as_i64().unwrap();
        assert!(total >= 75, "expected good score, got {total}");
        assert!(
            receipt["loadDelta"].as_i64().unwrap() >= 0,
            "discharging mild patient should not worsen load: {receipt}"
        );
        assert!(
            receipt["ratingNet"].as_i64().unwrap() > 0 && g.rating > before,
            "good discharge should increase shift rating: before={before}, after={}, receipt={receipt}",
            g.rating
        );
    }

    #[test]
    fn rating_has_no_overflow_buffer_above_hundred_or_below_minus_hundred() {
        let mut g = day();
        g.stats.completeness_rating = 40;
        g.refresh_rating();
        assert_eq!(g.rating, 100);
        assert_eq!(g.raw_rating(), 100);
        // 扣 10 分后应立刻掉到 90，而不是停留在 100。
        g.stats.completeness_rating -= 10;
        g.refresh_rating();
        assert_eq!(g.rating, 90);

        // 下限同样不保留负向溢出缓冲。
        g.stats.completeness_rating -= 300;
        g.refresh_rating();
        assert_eq!(g.rating, -100);
        assert_eq!(g.raw_rating(), -100);
        g.stats.completeness_rating += 8;
        g.refresh_rating();
        assert_eq!(g.rating, -92);
    }

    #[test]
    fn opening_score_keeps_displayed_rating_for_handoff_and_receipt() {
        let mut g = day();
        g.spawn(0);
        let mut handoff = g.clone();
        handoff.finish(true);
        assert_eq!((handoff.rating, handoff.score), (100, 1100));
        g.clinical(0, "discharge", vec![]).unwrap();
        assert_eq!(g.patients[0].report["receipt"]["scoreBefore"], 1100);
    }

    #[test]
    fn early_handoff_does_not_record_progress() {
        let mut g = day();
        g.finish(true);
        assert_eq!((g.stars, g.progress[0], g.unlocked), (3, 0, 1));
        g.phase = "game".into();
        g.now = 1015;
        g.advance(15, true);
        assert_eq!(g.phase, "handoff");
        assert_eq!((g.now, g.progress[0], g.unlocked), (1020, 3, 2));
    }

    #[test]
    fn campaign_eighth_opens_with_huang_without_forcing_endless_or_extra_arrivals() {
        let huang = cases()
            .iter()
            .position(|c| c["id"] == "psy_acute_toxic_delirium_huang")
            .unwrap();
        let mut g = Game {
            unlocked: 8,
            ..Game::default()
        };
        for difficulty in ["easy", "normal", "hard", "hell"] {
            let start = json!({"kind":"start","mode":"campaign","department":"psychiatry","difficulty":difficulty,"level":8});
            g.apply(&start).unwrap();
            assert_eq!(
                (
                    g.patients[0].case,
                    g.patients[0].name.as_str(),
                    g.patients[0].spawn
                ),
                (huang, "黄春风", 1020)
            );
            assert_eq!(g.patients.len(), 3);
            assert_eq!(g.patients.iter().filter(|p| p.case == huang).count(), 1);
            assert_eq!(g.patients[0].critical, g.critical_enabled);
        }
        for (mode, level) in [("endless", 8), ("campaign", 7)] {
            g.apply(&json!({"kind":"start","mode":mode,"department":"psychiatry","difficulty":"easy","level":level})).unwrap();
            assert!(g.patients.iter().all(|p| p.case != huang));
        }
    }

    #[test]
    fn enlarged_pool_cannot_raise_normal_critical_draw_probability() {
        let expanded: Vec<_> = (0..cases().len()).collect();
        for night in [false, true] {
            let (reference_critical, reference_ordinary) = arrival_totals(
                cases().iter().filter(|c| c["expansionCategory"].is_null()),
                night,
            );
            let (critical, ordinary) = arrival_totals(cases().iter(), night);
            let scaled = critical * normal_critical_scale(&expanded, night);
            assert!(
                scaled / (scaled + ordinary)
                    <= reference_critical / (reference_critical + reference_ordinary) + 1e-10
            );
        }
    }

    #[test]
    fn normal_no_forced_critical_on_last_night() {
        let mut g = Game {
            level: 8,
            unlocked: 8,
            ..day()
        };
        g.start_shift();
        assert_eq!((g.now, g.end, g.patients.len()), (1020, 1920, 3));
        assert!(g.patients.iter().filter(|p| p.critical).count() <= 1);
        g.next_arrival = 0;
        g.now = 1375;
        g.advance(10, false);
        assert_eq!(g.patients.len(), 3);
    }

    #[test]
    fn sequential_critical_deaths_fail_even_at_handoff() {
        let mut g = day();
        g.now = g.end - 10;
        for i in [1, 4] {
            g.spawn(i);
            g.patients.last_mut().unwrap().countdown = 5;
            g.advance(5, true);
        }
        assert_eq!(g.phase, "fail");
        assert_eq!((g.stats.deaths, g.unlocked), (2, 1));
    }

    #[test]
    fn last_patient_discharge_or_death_finishes_overtime_normally() {
        for discharge in [true, false] {
            let mut g = day();
            g.now = g.end - 5;
            g.spawn(1);
            g.advance(5, false);
            assert!(g.overtime);
            if discharge {
                g.clinical(0, "discharge", vec![]).unwrap();
            } else {
                g.patients[0].countdown = 5;
                g.advance(5, false);
            }
            assert_eq!(g.phase, "handoff");
            assert!(!g.early);
            assert_eq!(g.unlocked, 2);
        }
    }

    #[test]
    fn normal_overtime_caps_and_penalizes_unstable_patient() {
        let mut g = day();
        g.now = g.end - 5;
        g.spawn(1);
        g.advance(15, false);
        assert!(g.overtime);
        g.advance(50, false);
        assert_eq!(g.now, 1070);
        g.advance(15, false);
        assert_eq!(g.phase, "handoff");
        assert_eq!((g.now, g.stats.unstable_prognosis), (1080, 1));
    }

    #[test]
    fn monitor_return_keeps_record_and_cancels_duplicate_visit() {
        let mut g = day();
        g.spawn(0);
        let p = &mut g.patients[0];
        p.status = "discharged".into();
        p.slot.clear();
        p.physical = true;
        p.report = json!({"totalScore":50});
        p.followup = 485;
        p.monitor = json!({"active":true,"dischargedAt":480,"windowMinutes":5,
            "baselineComplexity":-24,"currentComplexity":-24,
            "baselineSeverityTier":1,"currentSeverityTier":1,
            "shouldDeteriorate":true,"deteriorationRatePerMin":4,
            "returnProbability":0.5,"returnRoll":0.0});
        g.advance(5, false);
        g.advance(10, false);
        assert_eq!((g.patients.len(), g.stats.returns), (1, 1));
        let p = &g.patients[0];
        assert_eq!(p.status, "active");
        assert!(p.physical && p.report["totalScore"] == 50);
        assert_eq!(p.complexity, -44);
        assert_eq!((p.visit, p.spawn), (480, 485));
    }

    #[test]
    fn returning_patient_joins_queue_behind_existing_waiters() {
        let mut g = day();
        g.spawn(0);
        let p = &mut g.patients[0];
        p.status = "discharged".into();
        p.slot.clear();
        p.followup = 485;
        p.monitor = json!({"active":true,"dischargedAt":480,"windowMinutes":5,
            "baselineComplexity":-24,"currentComplexity":-24,
            "baselineSeverityTier":1,"currentSeverityTier":1,
            "shouldDeteriorate":true,"deteriorationRatePerMin":4,
            "returnProbability":0.5,"returnRoll":0.0});
        for _ in 0..10 {
            g.spawn(0)
        }
        g.advance(5, false);
        assert_eq!(g.patients.len(), 11);
        assert_eq!(g.patients[0].status, "waiting");
        assert_eq!(g.patients[10].status, "waiting");
        let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        g.patients[1].status = "left".into();
        g.advance(5, false);
        assert_eq!(g.patients[10].slot, "op-01");
        assert_eq!(g.patients[0].status, "waiting");
        g.patients[2].status = "left".into();
        g.advance(5, false);
        assert_eq!(g.patients[0].slot, "op-02");
        assert_eq!((g.patients.len(), g.stats.returns), (11, 1));
    }

    #[test]
    fn followup_waits_for_monitor_expiration() {
        let mut g = day();
        g.spawn(0);
        let p = &mut g.patients[0];
        p.status = "discharged".into();
        p.slot.clear();
        p.followup = 482;
        p.monitor =
            json!({"active":true,"dischargedAt":480,"windowMinutes":5,"shouldDeteriorate":false});
        g.advance(15, false);
        g.advance(15, false);
        assert_eq!(g.patients.len(), 2);
        assert_eq!((g.patients[1].visit, g.patients[1].spawn), (485, 485));
        assert_eq!(g.stats.returns, 0);
    }

    #[test]
    fn ward_only_queue_and_observation_fallback() {
        // 白班门诊 9 位：新患者（含危重/需住院）一律先入门诊，满员候诊不溢出病房。
        let mut g = day();
        for _ in 0..10 {
            g.spawn(1);
        }
        assert_eq!(g.patients[8].slot, "op-09");
        assert_eq!(g.patients[9].status, "waiting");
        assert!(g.free_slot(false, false).is_none());
        assert_eq!(g.free_slot(true, false).as_deref(), Some("wd-01"));
        g.advance(15, false);
        assert_eq!((g.patients[9].wait, g.patients[9].countdown), (15, 0));
        g.patients[2].status = "left".into();
        g.assign_waiting();
        assert_eq!(g.patients[9].slot, "op-03");
        // 夜班急诊留观 4 位：同样先入留观，满员候诊不溢出病房。
        let mut g = Game {
            level: 2,
            now: 1020,
            end: 1920,
            ..day()
        };
        for _ in 0..5 {
            g.spawn(0);
        }
        assert_eq!(g.patients[3].slot, "op-04");
        assert_eq!(g.patients[4].status, "waiting");
        assert!(g.free_slot(false, false).is_none());
        assert_eq!(g.free_slot(true, false).as_deref(), Some("wd-01"));
    }

    #[test]
    fn lunch_and_no_repeated_regular_arrivals() {
        let mut g = day();
        g.now = 690;
        g.schedule_arrival();
        assert_eq!(g.next_arrival, 810);
        g.now = 805;
        g.advance(15, true);
        assert_eq!(g.patients[0].spawn, 810);
        assert!((860..=890).contains(&g.next_arrival));
        for _ in 1..cases().len() {
            g.arrival()
        }
        g.arrival();
        let noncritical = cases().iter().filter(|c| c["critical"] != true).count();
        assert_eq!(g.patients.len(), noncritical + 1);
        assert!(g.patients.iter().all(|p| p.variant == 0));
    }

    #[test]
    fn mistakes_accelerate_progression_and_prevention_blocks_it() {
        let mut g = day();
        // 病例 45 的恶化间隔为 45，转危重阈值为 36。误诊和治疗失误叠加为两倍。
        for _ in 0..3 {
            g.spawn(45)
        }
        g.patients[0].correct = Some(false);
        g.patients[0].outcome = "worsened".into();
        g.patients[2].prevented = true;
        g.advance(20, false);
        assert!(g.patients[0].critical);
        assert_eq!(g.patients[0].countdown, 50);
        assert!(!g.patients[1].critical);
        g.advance(20, false);
        assert!(!g.patients[1].critical);
        g.patients[0].status = "discharged".into();
        g.advance(40, false);
        assert!(g.patients[1].critical);
        assert!(!g.patients[2].critical);
    }
}
