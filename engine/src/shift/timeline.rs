//! Single clinical-time orchestration: schedule due events, advance each actual
//! elapsed minute, settle complete same-boundary returns before bed assignment,
//! then run stable-ordered business events. Service query/state, bed ownership,
//! and patient progression belong to their dedicated modules.
use super::{services::ServiceKind, *};

enum Event {
    Handoff,
    Arrival,
    SurgeryReady(usize),
    Surgery(usize),
    WardPlan(usize),
    Exams(usize),
    Referral(usize),
    Followup(usize),
    Monitor(usize),
    PressureCheckpoint,
}

impl Event {
    fn priority(&self) -> u8 {
        match self {
            Self::Handoff => 0,
            Self::Exams(_) | Self::Referral(_) => 1,
            _ => 2,
        }
    }
}

impl Game {
    fn initial_timeline_events(&self, start: i32, end: i32) -> std::collections::VecDeque<(i32, Event)> {
        // 一次操作可能跨过多个事件。按各自时点落床，之后只扣患者实际入场后的时间。
        // Stable insertion order matters for same-time priority-2 events.
        let mut events = vec![];
        if end >= self.end {
            // Register patients actually still pending at handoff (including a
            // report due exactly then), before allowing same-time arrivals/results.
            events.push((self.end.max(start), Event::Handoff));
        }
        if self.next_arrival > 0 && self.next_arrival <= end {
            events.push((self.next_arrival, Event::Arrival));
        }
        for (i, p) in self.patients.iter().enumerate() {
            events.extend(p.pending_services_until(i, end).into_iter().map(|service| {
                let i = service.patient;
                let event = match service.kind {
                    ServiceKind::Exams => Event::Exams(i),
                    ServiceKind::Referral => Event::Referral(i),
                    ServiceKind::WardPlan => Event::WardPlan(i),
                    ServiceKind::SurgeryReady => Event::SurgeryReady(i),
                    ServiceKind::Surgery => Event::Surgery(i),
                };
                (service.due_at, event)
            }));
            if let Some(due) = p.scheduled_followup_due(end) {
                events.push((due, Event::Followup(i)));
            }
            if let Some(at) = p.monitor_checkpoint(start, end) {
                events.push((at, Event::Monitor(i)));
            }
        }
        let checkpoint = if self.night() { 1380 } else { 696 };
        #[cfg(test)]
        let allow_unscheduled = !self.isolate_case_route;
        #[cfg(not(test))]
        let allow_unscheduled = true;
        if allow_unscheduled && self.pressure_shift() && start < checkpoint && checkpoint <= end && checkpoint < self.end
        {
            events.push((checkpoint, Event::PressureCheckpoint));
        }
        events.sort_by_key(|e| e.0);
        std::collections::VecDeque::from(events)
    }

    pub(super) fn process_events(&mut self, end: i32, standby: bool, work: bool, interrupt_on_event: bool) {
        let start = self.now;
        let work_from = work.then_some(start);
        let mut events = self.initial_timeline_events(start, end);
        let enqueue = |events: &mut std::collections::VecDeque<(i32, Event)>, at, event| {
            if at <= end {
                let index = events.partition_point(|(due, _)| *due <= at);
                events.insert(index, (at, event));
            }
        };
        // A completed resting minute is elapsed time, not a business event.
        // It settles even when the patient's deadline makes this boundary terminal.
        let advance = |game: &mut Game, to| {
            if standby {
                game.advance_elapsed_minutes(to, None, Some(start), interrupt_on_event)
            } else {
                game.advance_patients_to_inner(to, work_from, interrupt_on_event)
            }
        };
        let mut interrupted = false;
        while let Some(&(due, _)) = events.front() {
            // Advance to the next clock boundary exactly once. Overdue tasks
            // belong to this same boundary, not a rewound clock.
            let at = due.max(self.now);
            if !interrupted {
                interrupted = advance(self, at);
            }
            if self.phase != "game" {
                return;
            }
            if interrupted && at > self.now {
                self.assign_available_waiters();
                // The shortened wait still ages discharge monitors to now, not
                // to the abandoned synthetic end-of-action event.
                if !self.exam_overtime {
                    for (_, event) in events {
                        if let Event::Monitor(i) = event {
                            self.sync_monitor_to_clock(i);
                            self.try_followup(i);
                        }
                    }
                }
                break;
            }

            // Completing the last exam/referral does not place the patient yet.
            // Gather *all* same-minute returns before assigning the freed beds,
            // then allow walk-ins, followups, and other events to proceed.
            let mut boundary = Vec::new();
            while events.front().is_some_and(|(due, _)| *due <= self.now) {
                boundary.push(events.pop_front().unwrap());
            }
            boundary.sort_by_key(|(due, event)| (event.priority(), *due));
            let mut returning = Vec::new();
            let mut assigned = false;
            for (due, event) in boundary {
                if event.priority() == 2 && !assigned {
                    self.assign_boundary_waiters(&returning);
                    assigned = true;
                }
                match event {
                    Event::Handoff => {
                        self.register_exam_followthrough();
                        if !standby && !self.overtime_settled && self.rescuing() {
                            self.overtime = true;
                        }
                    }
                    Event::Arrival => {
                        self.next_arrival = 0;
                        if !self.overtime && at < self.end {
                            let count = self.patients.len();
                            self.arrival();
                            interrupted |= interrupt_on_event && self.patients.len() > count;
                            if !self.exam_overtime {
                                self.schedule_arrival();
                                enqueue(&mut events, self.next_arrival, Event::Arrival);
                            }
                        }
                    }
                    Event::SurgeryReady(i) => {
                        let p = &mut self.patients[i];
                        if p.surgery_preparing && matches!(p.status.as_str(),"active" | "waiting") {
                            let duration = (p.surgery_until - p.surgery_prep_until).max(1);
                            p.surgery_preparing = false;
                            p.surgery_prep_until = 0;
                            p.surgery_until = self.now.saturating_add(duration);
                            enqueue(&mut events, p.surgery_until, Event::Surgery(i));
                            self.emit("surgery_sched", Some(i), format!("术前准备完成 · 预计 {duration} 分钟后回床"));
                            interrupted |= interrupt_on_event;
                        }
                    }
                    Event::Surgery(i) => {
                        let pending = matches!(self.patients[i].status.as_str(),"active" | "waiting") && self.patients[i].surgery_until > 0;
                        self.settle_surgery(i);
                        interrupted |= interrupt_on_event && pending;
                    }
                    Event::WardPlan(i) => {
                        let pending = self.patients[i].status == "active" && self.patients[i].ward_plan_due_at > 0;
                        self.settle_ward_plan(i);
                        interrupted |= interrupt_on_event && pending;
                    }
                    Event::Exams(i) => {
                        let examining = self.patients[i].status == "examining";
                        self.settle_exams(i, due);
                        let p = &self.patients[i];
                        let finished = examining && p.pending_exams.is_empty()
                            && matches!(p.status.as_str(), "active" | "waiting");
                        if finished { returning.push(i); }
                        interrupted |= interrupt_on_event && finished;
                    }
                    Event::Referral(i) => {
                        let referring = self.patients[i].status == "referring" && self.patients[i].pending_referral.is_some();
                        self.settle_referral(i);
                        let p = &self.patients[i];
                        let finished = referring && matches!(p.status.as_str(), "active" | "waiting");
                        if finished { returning.push(i); }
                        interrupted |= interrupt_on_event && finished;
                    }
                    Event::Followup(i) => {
                        let count = self.patients.len();
                        self.try_followup(i);
                        interrupted |= interrupt_on_event && self.patients.len() > count;
                    }
                    Event::Monitor(i) if !self.exam_overtime => {
                        let count = self.patients.len();
                        let discharged = self.patients[i].status == "discharged";
                        self.sync_monitor_to_clock(i);
                        self.try_followup(i);
                        interrupted |= interrupt_on_event && (self.patients.len() > count
                            || (discharged && matches!(self.patients[i].status.as_str(), "active" | "waiting")));
                    }
                    Event::Monitor(_) => {}
                    Event::PressureCheckpoint => {
                        if self.occupied_critical_slots() < 2 {
                            let count = self.patients.len();
                            self.critical_arrival();
                            interrupted |= interrupt_on_event && self.patients.len() > count;
                        }
                    }
                }
            }
            if !assigned { self.assign_boundary_waiters(&returning); }
        }
        if !interrupted {
            interrupted = advance(self, end);
            self.assign_available_waiters();
        }
        if interrupted && self.phase == "game" {
            self.notify(format!("等待结束：已等待 {} 分钟，有新的接诊事件", self.now - start));
        }

    }

    // Old saves can contain a live, already expired critical period. Resolve
    // it at the current clock boundary before a clinical action can settle it.
    pub(crate) fn expire_current_critical_deadlines(&mut self) -> bool {
        if self.phase != "game" {
            return false;
        }
        let mut expired = false;
        for i in 0..self.patients.len() {
            let p = &mut self.patients[i];
            if !matches!(p.status.as_str(), "active" | "waiting" | "examining" | "referring")
                || (p.surgery_until > 0 && !p.surgery_preparing)
                || !p.critical || p.stabilized || p.countdown > 0
            {
                continue;
            }
            if self.record_patient_death(i) {
                expired = true;
                self.emit("change", Some(i), "不幸去世".into());
            }
        }
        if expired {
            if (self.mode == "endless" && self.endless_deaths >= 3)
                || (self.mode != "endless" && self.stats.deaths >= 2)
            {
                self.doctor.settle_diagnosis(&mut self.coins, self.now, false);
                self.phase = "fail".into();
            }
            self.refresh_rating();
        }
        expired
    }

    // The clinical clock runs in actual game minutes. A minute finishes before
    // any results due on its boundary. Surgery and newly opened critical windows
    // therefore never inherit time that elapsed in the preceding state.
    #[cfg(test)]
    pub(super) fn advance_patients_to(&mut self, end: i32, work_from: Option<i32>) {
        self.advance_patients_to_inner(end, work_from, false);
        self.assign_available_waiters();
    }

    // Stop only after completing the minute for every patient. A result or
    // arrival later than that time must not be dispatched early by the caller.
    fn advance_patients_to_inner(&mut self, end: i32, work_from: Option<i32>, interrupt: bool) -> bool {
        self.advance_elapsed_minutes(end, work_from, None, interrupt)
    }

    fn advance_elapsed_minutes(&mut self, end: i32, work_from: Option<i32>, rest_from: Option<i32>, interrupt: bool) -> bool {
        let rate = match self.difficulty.as_str() {
            "easy" => 0.5,
            "hard" => 1.5,
            "hell" => 2.0,
            _ => 1.0,
        };
        let windows = self.critical_windows();
        let night = self.night();
        while self.now < end {
            self.now += 1;
            if rest_from.is_some_and(|start| (self.now - start + self.rest_minutes).rem_euclid(5) == 0) {
                self.doctor.elapse(5, doctor::Activity::Standby);
            }
            if let Some(start) = work_from {
                // Complete each work unit once across the entire action, even
                // across report boundaries. No cost for time after a failure.
                let elapsed = self.now - start;
                if elapsed % 5 == 0 {
                    self.doctor.elapse(5, doctor::Activity::Work);
                }
                if night && elapsed % 10 == 0 {
                    self.doctor.night_fatigue(10);
                }
            }
            // Capacity for this elapsed minute is shared in patient order. A death
            // frees a place for the next minute, not retroactively for this one.
            let mut free = self.remaining_critical_slots();
            let mut freed_bed = false;
            let mut newly_critical = false;
            let mut critical_warning = false;
            for i in 0..self.patients.len() {
                let p = &mut self.patients[i];
                if self.now <= p.spawn {
                    continue;
                }
                let queue_clock_only = p.status == "waiting" && !p.referral_returning && !p.surgery_preparing;
                if p.status == "waiting" {
                    p.wait += 1;
                } else if !matches!(p.status.as_str(), "active" | "examining" | "referring") {
                    continue;
                }
                if p.surgery_until != 0 && !p.surgery_preparing {
                    continue;
                }
                let was_critical = p.critical;
                let old_countdown = p.countdown;
                let mut messages = Vec::new();
                let expired = if queue_clock_only {
                    // Ordinary and exam-return queues keep an existing critical clock,
                    // but do not start a new disease progression before admission.
                    was_critical && !p.stabilized && p.tick_countdown(&mut messages)
                } else {
                    p.progress_minute(rate, &windows, free != Some(0), &mut messages)
                };
                if !was_critical && p.critical {
                    newly_critical = true;
                    if let Some(slots) = &mut free {
                        *slots -= 1;
                    }
                }
                if was_critical && !p.stabilized && old_countdown > 20 && p.countdown <= 20 {
                    critical_warning = true;
                }
                if expired && self.record_patient_death(i) {
                    freed_bed = true;
                }
                for msg in messages {
                    self.emit("change", Some(i), msg);
                }
            }
            if (self.mode == "endless" && self.endless_deaths >= 3)
                || (self.mode != "endless" && self.stats.deaths >= 2)
            {
                self.doctor.settle_diagnosis(&mut self.coins, self.now, false);
                self.phase = "fail".into();
                return false;
            }
            if self.check_stress() {
                return false;
            }
            if freed_bed && self.now < end {
                self.assign_waiting();
            }
            if interrupt && (newly_critical || critical_warning || freed_bed) {
                return true;
            }
        }
        false
    }

    pub(crate) fn advance(&mut self, minutes: i32, standby: bool) {
        let activity = if standby {
            doctor::Activity::Standby
        } else {
            doctor::Activity::Work
        };
        self.advance_for(minutes, activity);
    }

    fn cancel_preparations_on_failure(&mut self) {
        if self.phase == "fail" {
            for p in &mut self.patients {
                if p.surgery_preparing { p.cancel_surgery(); }
            }
        }
    }

    pub(crate) fn check_stress(&mut self) -> bool {
        if self.phase == "game" && self.doctor.exhausted() {
            self.doctor.settle_diagnosis(&mut self.coins, self.now, false);
            self.phase = "fail".into();
            self.refresh_score();
            return true;
        }
        false
    }

    // Wait to the next actual event, not a fixed duration. Normal shifts
    // stop no later than handoff, rescue overtime at its existing cap, and
    // extension-only followthrough has a finite horizon of outstanding work.
    pub(crate) fn standby_until_event(&mut self) -> Result<(), String> {
        let target = self.standby_horizon()?;
        self.advance_to(target, doctor::Activity::Standby, true);
        Ok(())
    }

    pub(crate) fn advance_for(&mut self, minutes: i32, activity: doctor::Activity) {
        self.advance_to(self.now.saturating_add(self.minutes(minutes)), activity, false);
    }

    pub(super) fn advance_to(&mut self, requested_target: i32, activity: doctor::Activity, interrupt_on_event: bool) {
        let standby = matches!(activity, doctor::Activity::Standby);
        if self.phase != "game" {
            return;
        }
        // Admission, expedited bed transfer, and transfer-out have already
        // updated bed occupancy; finish their placement before assigning returns.
        let old = self.now;
        let limit = if self.overtime {
            self.end + 60
        } else if self.exam_overtime {
            i32::MAX
        } else {
            self.end
        };
        let target = requested_target.min(limit).max(old);
        let before = self.overtime;
        let work = matches!(activity, doctor::Activity::Work);
        // Diagnosis adjusts the doctor once when submitted. Work/rest, unlike
        // diagnoses, are charged only for time actually advanced.
        if matches!(activity, doctor::Activity::Diagnosis { .. }) {
            self.doctor.elapse(target - old, activity);
        }
        if self.check_stress() {
            self.cancel_preparations_on_failure();
            return;
        }
        self.assign_available_waiters();
        self.process_events(target, standby, work, interrupt_on_event);
        if standby {
            // A return can interrupt the planned wait. Carry only elapsed minutes.
            self.rest_minutes = (self.rest_minutes.rem_euclid(5) + self.now - old) % 5;
        }
        if self.phase != "game" {
            self.cancel_preparations_on_failure();
            self.refresh_rating();
            return;
        }
        #[cfg(test)]
        let allow_unscheduled = !self.isolate_case_route;
        #[cfg(not(test))]
        let allow_unscheduled = true;
        if allow_unscheduled && standby
            && self.department != "psychiatry"
            && self.now < self.end
            && matches!(self.difficulty.as_str(), "hard" | "hell")
            && rand::thread_rng().gen_bool((f64::from(self.now - old) / 60.).clamp(0., 1.))
        {
            self.arrival();
        }
        self.settle_waiting_departures();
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

}
