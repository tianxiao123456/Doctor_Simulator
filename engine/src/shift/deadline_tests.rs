use super::*;

const SHOCK: &str = "card_stemi_shock_01";

fn case_index(id: &str) -> usize {
    all_cases().iter().position(|c| c["id"] == id).unwrap()
}

fn spawn(index: usize, difficulty: &str) -> Game {
    let mut g = Game {
        phase: "game".into(),
        department: all_cases()[index]["department"].as_str().unwrap().into(),
        difficulty: difficulty.into(),
        level: 1,
        critical_enabled: true,
        now: 480,
        end: 1020,
        ..Game::default()
    };
    g.spawn(index);
    g
}

fn command(g: &mut Game, kind: &str) -> Result<(), String> {
    let c = g.patients[0].data();
    let choices = match kind {
        "diagnosis" => json!([c["correctDiagnosisId"]]),
        "drug" => c["correctDrugIds"].clone(),
        "device" => c["correctDeviceIds"].clone(),
        _ => json!([]),
    };
    g.apply(&json!({"i":0, "kind":kind, "choices":choices}))
}

#[test]
fn new_reviewed_drug_and_device_spawns_have_a_difficulty_rounded_floor() {
    for (difficulty, ordinary, reviewed) in [
        ("easy", 90, 90),
        ("normal", 70, 70),
        ("hard", 55, 55),
        ("hell", 40, 55),
    ] {
        for (i, c) in all_cases()
            .iter()
            .enumerate()
            .filter(|(_, c)| c["critical"] == true)
        {
            let g = spawn(i, difficulty);
            let p = &g.patients[0];
            let in_group = c["department"] == "cardiology"
                && c["requiresMedicationReview"] == true
                && c["correctDrugIds"]
                    .as_array()
                    .is_some_and(|a| !a.is_empty())
                && c["correctDeviceIds"]
                    .as_array()
                    .is_some_and(|a| !a.is_empty());
            let expected = if !p.critical {
                0
            } else if in_group {
                reviewed
            } else {
                ordinary
            };
            assert_eq!(p.countdown, expected, "{difficulty} {}", c["id"]);
        }
    }
}

#[test]
fn both_order_sequences_from_each_authored_fresh_hell_case_succeed_once() {
    let mut tested = 0;
    for (i, c) in all_cases().iter().enumerate().filter(|(_, c)| {
        c["department"] == "cardiology"
            && regimens::requires_review(c)
            && !ids(c, "correctDrugIds").is_empty()
            && !ids(c, "correctDeviceIds").is_empty()
            && !c["wardPlan"].is_object()
    }) {
        for sequence in [
            ["diagnosis", "physical", "interview", "drug", "device"],
            ["diagnosis", "device", "physical", "interview", "drug"],
        ] {
            let mut g = spawn(i, "hell");
            let p = &g.patients[0];
            assert!(p.diagnosis.is_empty() && !p.physical && !p.interviewed);
            for (step, kind) in sequence.iter().enumerate() {
                command(&mut g, kind).unwrap();
                assert_eq!(
                    g.patients[0].status, "active",
                    "{} {sequence:?} after {kind}",
                    c["id"]
                );
                let finished = step == sequence.len() - 1;
                assert_eq!(g.stats.correct_treatments, i32::from(finished));
                assert_eq!(g.patients[0].settled_score, if finished { 45 } else { 0 });
            }
            assert_eq!(g.patients[0].outcome, "improved");
            assert!(command(&mut g, sequence[4]).is_err());
            assert_eq!(g.stats.correct_treatments, 1);
            tested += 1;
        }
    }
    assert_eq!(tested, 34);
}

#[test]
fn authentic_mid_visit_conversion_opens_window_only_after_threshold() {
    let mut g = spawn(case_index("card_ppcm_02"), "hell");
    assert!(!g.patients[0].critical);
    let now = g.now;
    // Native progression is 28; Hell consumes two units per actual minute.
    g.advance_patients_to(now + 13, None);
    assert!(!g.patients[0].critical);
    g.advance_patients_to(now + 14, None);
    assert!(g.patients[0].critical);
    assert_eq!(g.patients[0].countdown, 55);
    g.advance_patients_to(now + 20, None);
    assert_eq!(g.patients[0].countdown, 49);
}

#[test]
fn urgent_return_and_scheduled_followup_start_fresh_windows() {
    for urgent in [true, false] {
        let mut g = spawn(case_index(SHOCK), "hell");
        command(&mut g, "physical").unwrap();
        command(&mut g, "discharge").unwrap();
        let at = g.now + 5;
        // Use the actual discharge/monitor record; fix only its random scheduling decisions.
        let p = &mut g.patients[0];
        assert_eq!(p.status, "discharged");
        p.monitor["returnRoll"] = json!(if urgent { 0.0 } else { 1.0 });
        p.followup = at;
        g.process_events(at, false, false, false);
        let i = usize::from(!urgent);
        assert_eq!(g.stats.returns, i32::from(urgent));
        assert_eq!(g.patients.len(), 1 + i);
        let returned = &g.patients[i];
        assert!(returned.critical);
        assert_eq!(
            (returned.status.as_str(), returned.spawn, returned.countdown),
            ("active", at, 55)
        );
        assert_eq!(returned.physical, urgent);
    }
}

#[test]
fn old_live_window_survives_reloads_reads_incorrect_corrections_and_pending_orders() {
    let mut g = spawn(case_index(SHOCK), "hell");
    g.patients[0].countdown = 40; // legacy period already in progress
    for _ in 0..2 {
        let save = serde_json::to_string(&g).unwrap();
        g = Game::load(&save).unwrap();
        g.apply(&json!({"kind":"view"})).unwrap();
        assert_eq!(g.patients[0].countdown, 40);
    }
    g.apply(&json!({"i":0,"kind":"diagnosis","choices":["aortic_dissection"]}))
        .unwrap();
    assert_eq!(g.patients[0].countdown, 30);
    command(&mut g, "diagnosis").unwrap();
    assert_eq!(g.patients[0].countdown, 20);
    assert!(command(&mut g, "drug").is_err());
    assert_eq!(g.patients[0].countdown, 20);
    command(&mut g, "device").unwrap();
    assert!(g.patients[0].devices_confirmed);
    assert_eq!(g.patients[0].countdown, 15); // 20 + 10 rescue minutes - 15 for this order
    assert!(g.patients[0].critical_rescue_extension_used);
    command(&mut g, "device").unwrap();
    assert_eq!(g.patients[0].status, "deceased");
    assert_eq!(
        g.notice_log.iter()
            .filter(|n| n.patient == Some(0) && n.text.contains("抢救时间 +10"))
            .count(),
        1
    );
    let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert!(command(&mut g, "device").is_err());
    g.advance_patients_to(g.now + 10, None);
    assert_eq!((g.patients[0].countdown, g.stats.deaths), (0, 1));
}

#[test]
fn already_expired_critical_save_cannot_receive_a_new_window_on_deterioration() {
    let mut g = spawn(case_index(SHOCK), "hell");
    g.patients[0].countdown = 0;
    g.patients[0].deterioration = 1.;
    let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert_eq!(g.patients[0].countdown, 0);
    g.advance_patients_to(g.now + 1, None);
    assert_eq!(
        (g.patients[0].status.as_str(), g.patients[0].countdown),
        ("deceased", 0)
    );
}

#[test]
fn failed_surgery_cannot_lengthen_a_live_window() {
    let mut g = spawn(case_index(SHOCK), "hell");
    let p = &mut g.patients[0];
    p.surgery_until = g.now;
    p.surgery_id = "unindicated".into();
    p.countdown = 4;
    g.settle_surgery(0);
    assert!(g.patients[0].countdown <= 4);
    assert_eq!(g.stats.wrong_surgeries, 1);
}

#[test]
fn wrong_final_order_cannot_restart_an_expired_legacy_window() {
    let mut g = spawn(case_index(SHOCK), "normal");
    for kind in ["diagnosis", "physical", "interview", "device"] {
        command(&mut g, kind).unwrap();
    }
    let wrong = g.options(&g.patients[0])["drug"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| {
            !ids(g.patients[0].data(), "correctDrugIds")
                .contains(&o["id"].as_str().unwrap().to_owned())
        })
        .unwrap()["id"]
        .clone();
    g.patients[0].countdown = 0;
    g.apply(&json!({"i":0,"kind":"drug","choices":[wrong]}))
        .unwrap();
    assert_eq!(g.stats.wrong_treatments, 0);
    assert_eq!(
        (g.patients[0].status.as_str(), g.patients[0].countdown),
        ("deceased", 0)
    );
}

#[test]
fn floor_is_structural_not_a_cardiology_id_or_department_list() {
    let g = spawn(case_index(SHOCK), "hell");
    // Older explicit review and a non-primary medication route still qualify.
    let candidate = json!({"id":"future_template","department":"neurology","medicationReview":"review",
                         "effectiveDrugIds":["test_rx"],"correctDeviceIds":["monitor"]});
    assert_eq!(g.critical_windows().for_case(&candidate), 55);
    for (key, value) in [
        ("requiresMedicationReview", json!(false)),
        ("wardPlan", json!({})),
        ("effectiveDrugIds", json!([])),
        ("correctDeviceIds", json!([])),
    ] {
        let mut excluded = candidate.clone();
        excluded[key] = value;
        assert_eq!(g.critical_windows().for_case(&excluded), 40, "{key}");
    }
}

#[test]
fn expired_saved_period_cannot_collect_final_order_reward_at_current_time() {
    let mut g = spawn(case_index(SHOCK), "hell");
    for kind in ["diagnosis", "physical", "interview", "device"] {
        command(&mut g, kind).unwrap();
    }
    assert!(g.patients[0].devices_confirmed);
    assert!(!g.patients[0].stabilized);
    g.patients[0].countdown = 0;
    let now = g.now;
    let coins = g.coins;
    let mut restored = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert_eq!(restored.patients[0].status, "deceased");
    assert!(command(&mut restored, "drug").is_err());
    assert_eq!(restored.now, now);
    assert_eq!(restored.coins, coins);
    assert_eq!(restored.stats.correct_treatments, 0);
    assert_eq!(restored.stats.deaths, 1);
    let again = Game::load(&serde_json::to_string(&restored).unwrap()).unwrap();
    assert_eq!(again.stats.deaths, 1);
}

#[test]
fn restored_stabilized_zero_countdown_is_not_an_expired_period() {
    let mut g = spawn(case_index(SHOCK), "hell");
    let p = &mut g.patients[0];
    p.stabilized = true;
    p.countdown = 0;
    let restored = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert_eq!(restored.patients[0].status, "active");
    assert!(restored.patients[0].stabilized);
    assert_eq!(restored.patients[0].countdown, 0);
    assert_eq!(restored.stats.deaths, 0);
}
