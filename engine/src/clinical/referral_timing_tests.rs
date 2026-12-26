use super::*;

fn game() -> Game {
    let case = all_cases()
        .iter()
        .position(|c| c["id"] == "exp_psy_old_carpenter")
        .unwrap();
    let mut g = Game {
        phase: "game".into(),
        department: "psychiatry".into(),
        difficulty: "normal".into(),
        now: 480,
        end: 1020,
        ..Game::default()
    };
    g.spawn(case);
    let p = &mut g.patients[0];
    p.status = "active".into();
    p.slot = "wd-01".into();
    p.admitted = true;
    p.critical = false;
    p.progression = 1e5;
    p.deterioration = 1e5;
    g
}
fn order(g: &mut Game, id: &str) -> Result<(), String> {
    g.apply(&json!({"kind":"care","i":0,"choices":[id]}))
}
#[test]
fn referral_leaves_now_returns_at_deadline_and_awards_only_once_after_reload() {
    let mut g = game();
    order(&mut g, "assessment").unwrap();
    assert_eq!(g.now, 480);
    assert_eq!(g.patients[0].status, "referring");
    assert!(g.patients[0].slot.is_empty());
    assert_eq!(g.stats.correct_treatments, 0);
    assert_eq!(g.free_slot(true, false).as_deref(), Some("wd-01"));
    assert!(order(&mut g, "assessment").is_err());
    assert!(g.apply(&json!({"kind":"discharge","i":0})).is_err());
    g.advance(5, true);
    assert_eq!(g.patients[0].status, "referring");
    assert_eq!(g.stats.correct_treatments, 0);
    let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    g.advance(5, true);
    assert_eq!(g.patients[0].slot, "wd-01");
    assert_eq!(g.patients[0].status, "active");
    assert_eq!(g.patients[0].outcome, "improved");
    assert_eq!(g.stats.correct_treatments, 1);
    assert!(order(&mut g, "assessment").is_err());
    g.advance(15, true);
    assert_eq!(g.stats.correct_treatments, 1);
}
#[test]
fn smart_wait_returns_referral_at_actual_deadline() {
    let mut g = game();
    order(&mut g, "assessment").unwrap();
    let due = g.patients[0].pending_referral.as_ref().unwrap().due_at;
    g.apply(&json!({"kind":"standby_until_event"})).unwrap();
    assert_eq!(g.now, due);
    assert_eq!(g.patients[0].status, "active");
    assert_eq!(g.stats.correct_treatments, 1);
}

#[test]
fn wrong_referral_waits_and_can_be_retried_after_return() {
    let mut g = game();
    order(&mut g, "choice_a").unwrap();
    assert_eq!(g.stats.wrong_treatments, 0);
    g.advance(10, true);
    assert_eq!(g.stats.wrong_treatments, 1);
    assert_eq!(
        g.patients[0].clinical_feedback.as_ref().unwrap().kind,
        ClinicalFeedbackKind::Referral
    );
    let previous = serde_json::to_value(&g.patients[0].clinical_feedback).unwrap();
    assert!(order(&mut g, "invented").is_err());
    assert_eq!(
        serde_json::to_value(&g.patients[0].clinical_feedback).unwrap(),
        previous
    );
    order(&mut g, "assessment").unwrap();
    assert!(
        g.patients[0].clinical_feedback.is_none(),
        "accepted retry supersedes old referral warning"
    );
    assert_eq!(g.stats.correct_treatments, 0);
    let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert!(g.patients[0].clinical_feedback.is_none());
    g.advance(10, true);
    assert_eq!(g.stats.correct_treatments, 1);
    assert_eq!(g.stats.wrong_treatments, 1);
}
#[test]
fn referral_death_on_deadline_wins_instead_of_settling() {
    let mut g = game();
    g.patients[0].critical = true;
    g.patients[0].stabilized = false;
    g.patients[0].countdown = 10;
    order(&mut g, "assessment").unwrap();
    g.advance(15, true);
    assert_eq!(g.patients[0].status, "deceased");
    assert_eq!(g.stats.deaths, 1);
    assert_eq!(g.stats.correct_treatments, 0);
    assert!(serde_json::to_value(&g.patients[0]).unwrap()["pending_referral"].is_null());
}
#[test]
fn referral_followthrough_at_shift_end_keeps_patient_and_wins_waiting_priority() {
    let mut g = game();
    g.now = g.end - 5;
    order(&mut g, "assessment").unwrap();
    for i in 1..=6 {
        let mut p = g.patients[0].clone();
        p.pending_referral = None;
        p.status = "active".into();
        p.slot = format!("wd-{i:02}");
        g.patients.push(p);
    }
    g.advance(5, true);
    assert!(g.exam_overtime);
    assert_eq!(g.phase, "game");
    g.advance(5, true);
    assert_eq!(g.phase, "game");
    assert_eq!(g.patients[0].status, "waiting");
    assert_eq!(g.stats.correct_treatments, 1);
    let mut waiting = g.patients[1].clone();
    waiting.status = "waiting".into();
    waiting.slot.clear();
    waiting.spawn = g.now - 100;
    g.patients.push(waiting);
    g.patients[1].status = "discharged".into();
    g.patients[1].slot.clear();
    g.assign_waiting();
    assert_eq!(g.patients[0].slot, "wd-01");
    assert_eq!(g.stats.correct_treatments, 1);
    g.apply(&json!({"kind":"discharge","i":0})).unwrap();
    assert_eq!(g.phase, "handoff");
}

#[test]
fn earlier_exam_or_referral_claims_first_available_bed_in_long_standby() {
    for (check_due, expected_winner) in [(485, 1usize), (495, 0usize)] {
        let mut g = game();
        let seed = g.patients[0].clone();
        order(&mut g, "assessment").unwrap(); // due 490
        let mut examiner = seed.clone();
        examiner.status = "examining".into();
        examiner.slot.clear();
        examiner.exam_from_ward = true;
        examiner.pending_exams = vec![PendingExam {
            id: "tsh".into(),
            due_at: check_due,
        }];
        g.patients.push(examiner);
        for bed in 2..=6 {
            let mut p = seed.clone();
            p.slot = format!("wd-{bed:02}");
            g.patients.push(p);
        }
        g.apply(&json!({"kind":"standby","minutes":30})).unwrap();
        assert_eq!(g.patients[expected_winner].slot, "wd-01");
        assert_eq!(g.patients[1 - expected_winner].status, "waiting");
        assert_eq!(g.stats.correct_treatments, 1);
        assert!(g.patients[0].pending_referral.is_none());
        assert!(g.patients[1].pending_exams.is_empty());
    }
}

#[test]
fn last_rescue_bed_can_refer_after_handoff_and_wait_for_return() {
    let mut g = game();
    g.now = g.end;
    g.overtime = true;
    g.patients[0].critical = true;
    g.patients[0].countdown = 50;
    g.patients[0].stabilized = false;
    g.patients[0].slot = "op-01".into();
    order(&mut g, "assessment").unwrap();
    assert!(g.exam_overtime);
    assert!(!g.overtime);
    assert_eq!(g.now, g.end);
    assert!(g.apply(&json!({"kind":"finish"})).is_err());
    g.apply(&json!({"kind":"standby","minutes":15})).unwrap();
    assert!(g.patients[0].stabilized);
    assert_eq!(g.patients[0].slot, "op-01");
    assert_eq!(g.stats.correct_treatments, 1);
    assert_eq!(g.phase, "game");
    g.apply(&json!({"kind":"discharge","i":0})).unwrap();
    assert_eq!(g.phase, "handoff");
}

#[test]
fn outpatient_referral_waits_for_original_type_despite_empty_general_wards() {
    let mut g = game();
    g.department = "cardiology".into();
    g.patients[0].slot = "op-01".into();
    let seed = g.patients[0].clone();
    order(&mut g, "assessment").unwrap();
    for bed in 1..=g.outpatient_capacity() {
        let mut p = seed.clone();
        p.slot = format!("op-{bed:02}");
        g.patients.push(p);
    }
    g.advance(10, true);
    assert_eq!(g.patients[0].status, "waiting");
    assert!(g.patients[0].referral_returning);
    assert!(g.patients[0].slot.is_empty());
    assert_eq!(g.free_slot(true, false).as_deref(), Some("wd-01"));
    g.patients[1].status = "discharged".into();
    g.patients[1].slot.clear();
    g.assign_waiting();
    assert_eq!(g.patients[0].slot, "op-01");
}

fn full_ward_referral(assessment: &str) -> Game {
    let mut g = game();
    let seed = g.patients[0].clone();
    g.patients[0].critical = true;
    g.patients[0].stabilized = false;
    g.patients[0].countdown = 20;
    order(&mut g, assessment).unwrap();
    for bed in 1..=6 {
        let mut p = seed.clone();
        p.slot = format!("wd-{bed:02}");
        g.patients.push(p);
    }
    g.advance(10, true);
    assert_eq!(g.now, 490);
    assert_eq!(g.patients[0].status, "waiting");
    assert!(g.patients[0].referral_returning);
    g
}

#[test]
fn wrong_referral_cannot_freeze_critical_countdown_while_waiting_for_bed() {
    let mut g = full_ward_referral("choice_a");
    assert_eq!(g.stats.wrong_treatments, 1);
    assert_eq!(g.patients[0].countdown, 10);
    let deterioration = g.patients[0].deterioration;
    g.advance(5, true);
    assert_eq!(g.patients[0].countdown, 5);
    assert_eq!(g.patients[0].deterioration, deterioration - 5.);
    assert_eq!(g.patients[0].wait, 5);
    g.apply(&json!({"kind":"standby","minutes":15})).unwrap();
    assert_eq!(g.stats.deaths, 1);
    assert_eq!(g.stats.wrong_treatments, 1);
    assert_eq!(g.stats.correct_treatments, 0);
    assert_eq!(g.patients[0].status, "deceased");
    assert!(!g.patients[0].referral_returning);
    assert!(g.patients[0].pending_referral.is_none());
    assert!(g
        .notice_log
        .iter()
        .any(|n| n.text.contains("不幸去世") && n.at == 500));
    g.patients[1].status = "discharged".into();
    g.patients[1].slot.clear();
    g.assign_waiting();
    assert!(g.patients[0].slot.is_empty());
    assert_eq!(g.free_slot(true, false).as_deref(), Some("wd-01"));
}

#[test]
fn stabilized_referral_survives_wait_for_bed_without_duplicate_reward() {
    let mut g = full_ward_referral("assessment");
    assert!(g.patients[0].stabilized);
    assert_eq!(g.patients[0].countdown, 0);
    let coins = g.coins;
    g.apply(&json!({"kind":"standby","minutes":30})).unwrap();
    assert_eq!(g.stats.deaths, 0);
    assert_eq!(g.stats.correct_treatments, 1);
    assert_eq!(g.coins, coins);
    assert_eq!(g.patients[0].status, "waiting");
    g.patients[1].status = "discharged".into();
    g.patients[1].slot.clear();
    g.assign_waiting();
    assert_eq!(g.patients[0].slot, "wd-01");
    assert_eq!(g.patients[0].status, "active");
    assert_eq!(g.stats.correct_treatments, 1);
    assert_eq!(g.coins, coins);
}

#[test]
fn ordinary_and_exam_return_waiting_keep_their_previous_progression_rule() {
    for exam_returning in [false, true] {
        let mut g = full_ward_referral("choice_a");
        let p = &mut g.patients[0];
        p.referral_returning = false;
        p.exam_returning = exam_returning;
        p.exam_from_ward = true;
        // Waiting ordinary/returning examinations retain their old countdown behavior.
        // Fill OP as well; an ordinary waiting psychiatry patient otherwise gets OP.
        let seed = g.patients[1].clone();
        for bed in 1..=g.outpatient_capacity() {
            let mut p = seed.clone();
            p.slot = format!("op-{bed:02}");
            g.patients.push(p);
        }
        g.apply(&json!({"kind":"standby","minutes":15})).unwrap();
        assert_eq!(g.patients[0].status, "waiting");
        assert_eq!(g.patients[0].countdown, 10);
        assert_eq!(g.stats.deaths, 0);
    }
}

#[test]
fn discharge_assigns_referral_return_to_freed_bed_without_wait_or_time() {
    let mut g = game();
    g.patients[0].critical = true;
    g.patients[0].stabilized = false;
    g.patients[0].countdown = 15;
    let mut filler = g.patients[0].clone();
    filler.critical = false;
    filler.stabilized = true;
    order(&mut g, "choice_a").unwrap();
    for bed in 1..=6 {
        let mut p = filler.clone();
        p.slot = format!("wd-{bed:02}");
        g.patients.push(p);
    }
    g.advance(10, true);
    assert_eq!(g.patients[0].status, "waiting");
    assert_eq!(g.patients[0].countdown, 5);
    let at = g.now;
    g.apply(&json!({"kind":"discharge","i":1})).unwrap();
    assert_eq!(g.now, at);
    assert_eq!(g.patients[0].status, "active");
    assert_eq!(g.patients[0].slot, "wd-01");
    assert_eq!(g.patients[0].countdown, 5);
    assert!(!g.patients[0].referral_returning);
    assert_eq!(g.rating, g.raw_rating().clamp(-100, 100));
}

#[test]
fn transfer_and_admission_assign_referral_before_their_elapsed_time() {
    for (kind, original_ward) in [("transfer", true), ("admit", false), ("expedite", false)] {
        let mut g = game();
        g.patients[0].slot = if original_ward {"wd-01"} else {"op-01"}.into();
        g.patients[0].critical = true;
        g.patients[0].stabilized = false;
        g.patients[0].countdown = 50;
        let mut filler = g.patients[0].clone();
        filler.critical = false;
        filler.stabilized = true;
        order(&mut g, "choice_a").unwrap();
        let n = if original_ward {6} else {g.outpatient_capacity()};
        for bed in 1..=n {
            let mut p = filler.clone();
            p.slot = format!("{}-{bed:02}", if original_ward {"wd"} else {"op"});
            g.patients.push(p);
        }
        let mut choices = vec![];
        if kind == "expedite" {
            choices.push(g.patients.len().to_string());
            for bed in 1..=6 {
                let mut p = filler.clone();
                p.slot = format!("wd-{bed:02}");
                g.patients.push(p);
            }
        }
        g.advance(10, true);
        assert_eq!(g.patients[0].status, "waiting");
        let at = g.now;
        g.apply(&json!({"kind":kind,"i":1,"choices":choices})).unwrap();
        if kind == "expedite" {
            assert_eq!(g.patients[1].slot, "wd-01", "expedited bed must remain reserved");
        }
        assert_eq!(g.patients[0].status, "active");
        assert_eq!(g.patients[0].slot, if original_ward {"wd-01"} else {"op-01"});
        assert_eq!(g.patients[0].countdown, 25);
        let returned = g.notice_log.iter().find(|n| n.patient == Some(0) && n.kind == "referral" && n.text.contains("已返回续诊")).unwrap();
        assert_eq!(returned.at, at, "return was delayed until transfer/admission finished");
    }
}
