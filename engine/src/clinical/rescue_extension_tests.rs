use super::*;

const NMS: &str = "psy_nms_01";
const DELIRIUM: &str = "psy_delirium_01";
const NOTICE: &str = "病情暂时稳定，抢救时间 +10 分钟（仍需完成治疗）";

fn index(id: &str) -> usize {
    all_cases().iter().position(|c| c["id"] == id).unwrap()
}

fn game(ids: &[&str], difficulty: &str) -> Game {
    let mut g = Game {
        phase: "game".into(),
        department: all_cases()[index(ids[0])]["department"]
            .as_str()
            .unwrap()
            .into(),
        mode: "endless".into(),
        level: 2,
        critical_enabled: true,
        difficulty: difficulty.into(),
        now: 1020,
        end: 1560,
        next_arrival: 2000,
        ..Game::default()
    };
    for id in ids {
        g.spawn(index(id));
    }
    g
}

fn submit(g: &mut Game, i: usize, kind: &str, choices: V) -> Result<(), String> {
    g.apply(&json!({"i":i, "kind":kind, "choices":choices}))
}

fn order(g: &mut Game, i: usize, kind: &str) -> Result<(), String> {
    let c = g.patients[i].data();
    let choices = match kind {
        "diagnosis" => json!([c["correctDiagnosisId"]]),
        "drug" => c["correctDrugIds"].clone(),
        "device" => c["correctDeviceIds"].clone(),
        _ => json!([]),
    };
    submit(g, i, kind, choices)
}

fn used(g: &Game, i: usize) -> bool {
    g.patients[i].critical_rescue_extension_used
}

fn extra_device(g: &Game) -> String {
    let required = ids(g.patients[0].data(), "correctDeviceIds");
    let options = g.options(&g.patients[0]);
    options["device"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|o| o["id"].as_str())
        .find(|id| !required.iter().any(|d| d == id))
        .unwrap()
        .to_owned()
}

fn notices(g: &Game, i: usize) -> usize {
    g.notice_log
        .iter()
        .filter(|n| n.patient == Some(i) && n.kind == "change" && n.text == NOTICE)
        .count()
}

#[test]
fn dual_critical_correct_orders_survive() {
    for cases in [[NMS, DELIRIUM], [DELIRIUM, NMS]] {
        for (first, last) in [("drug", "device"), ("device", "drug")] {
            let mut g = game(&cases, "hard");
            assert!(g
                .patients
                .iter()
                .all(|p| p.status == "active" && p.critical && p.countdown == 55));
            let start = g.now;
            for i in 0..2 {
                order(&mut g, i, "diagnosis").unwrap();
                let (before, other, at) =
                    (g.patients[i].countdown, g.patients[1 - i].countdown, g.now);
                order(&mut g, i, first).unwrap();
                let elapsed = g.now - at;
                assert_eq!(
                    g.patients[i].countdown,
                    before + 10 - elapsed,
                    "{cases:?} {first} {i}"
                );
                if i == 0 {
                    assert_eq!(g.patients[1].countdown, other - elapsed);
                    assert_eq!(notices(&g, 1), 0);
                }
                assert!(used(&g, i) && !g.patients[i].stabilized);
                order(&mut g, i, last).unwrap();
                let p = &g.patients[i];
                assert!(p.status == "active" && p.stabilized && p.countdown == 0);
                assert_eq!((p.settled_score, notices(&g, i)), (45, 1));
            }
            assert_eq!(
                (g.now - start, g.stats.correct_treatments, g.stats.deaths),
                (70, 2, 0)
            );
        }
    }
}

#[test]
fn partial_valid_module_grants_once_before_cost() {
    for (selection, score) in [
        (json!(["ns_iv", "bromocriptine"]), 45),
        (json!(["amantadine"]), 35),
    ] {
        let mut g = game(&[NMS], "hard");
        order(&mut g, 0, "diagnosis").unwrap();
        let coins = g.coins;
        for expected_gain in [10, 0] {
            let (before, at) = (g.patients[0].countdown, g.now);
            submit(&mut g, 0, "drug", selection.clone()).unwrap();
            let p = &g.patients[0];
            assert_eq!(p.countdown - before, expected_gain - (g.now - at));
            assert!(used(&g, 0) && !p.stabilized);
            assert_eq!(
                (
                    p.settled_score,
                    g.stats.correct_treatments,
                    g.coins,
                    notices(&g, 0)
                ),
                (0, 0, coins, 1)
            );
        }
        order(&mut g, 0, "device").unwrap();
        assert_eq!(
            (
                g.patients[0].settled_score,
                g.stats.correct_treatments,
                notices(&g, 0)
            ),
            (score, 1, 1)
        );
    }
}

#[test]
fn reviewed_device_first_grants_without_unlocking_drugs() {
    for difficulty in ["easy", "normal", "hard", "hell"] {
        let mut g = game(&["card_stemi_shock_01"], difficulty);
        order(&mut g, 0, "diagnosis").unwrap();
        let (before, at) = (g.patients[0].countdown, g.now);
        order(&mut g, 0, "device").unwrap();
        assert_eq!(
            g.patients[0].countdown,
            before + 10 - (g.now - at),
            "{difficulty}"
        );
        let at = g.now;
        assert!(order(&mut g, 0, "drug").unwrap_err().contains("知情人访谈"));
        assert_eq!(g.now, at);
        assert!(!g.patients[0].interviewed && used(&g, 0));
        order(&mut g, 0, "interview").unwrap();
        order(&mut g, 0, "drug").unwrap();
        assert_eq!((g.patients[0].settled_score, notices(&g, 0)), (45, 1));
    }
}

#[test]
fn device_cannot_qualify_an_unreviewed_pending_drug() {
    let mut g = game(&["card_stemi_shock_01"], "hard");
    order(&mut g, 0, "diagnosis").unwrap();
    // A partial drug in a restored record is not evidence that its review was done.
    g.patients[0].drugs = vec!["aspirin".into()];
    g.patients[0].drugs_confirmed = true;
    order(&mut g, 0, "device").unwrap();
    assert!(!used(&g, 0) && !g.patients[0].interviewed);
    assert_eq!((g.stats.wrong_treatments, notices(&g, 0)), (1, 0));
}

#[test]
fn valid_pending_subset_preserves_corrective_feedback_and_grants() {
    for (partial, choices, exact) in [
        ("drug", json!(["ns_iv"]), "device"),
        ("device", json!(["monitor_multi"]), "drug"),
    ] {
        let mut g = game(&[NMS], "hard");
        order(&mut g, 0, "diagnosis").unwrap();
        submit(&mut g, 0, partial, choices).unwrap();
        assert!(!used(&g, 0));
        let (before, at) = (g.patients[0].countdown, g.now);
        order(&mut g, 0, exact).unwrap();
        assert_eq!(g.patients[0].countdown, before + 10 - (g.now - at));
        assert_eq!(g.patients[0].outcome, "partial");
        assert!(g.patients[0]
            .clinical_feedback
            .as_ref()
            .unwrap()
            .text
            .contains("不完整"));
        assert_eq!((g.stats.wrong_treatments, notices(&g, 0)), (0, 1));
    }
}

#[test]
fn invalid_empty_and_incomplete_modules_never_grant() {
    let mut g = game(&[NMS], "hard");
    order(&mut g, 0, "device").unwrap(); // Not yet diagnosed.
    assert!(!used(&g, 0));
    submit(&mut g, 0, "diagnosis", json!(["heat_stroke"])).unwrap();
    order(&mut g, 0, "drug").unwrap(); // Allowed by ordinary prescription rules, not by rescue.
    assert!(!used(&g, 0));
    for (kind, choices) in [
        ("device", json!(["monitor_multi"])),
        ("drug", json!(["ns_iv"])), // part of a scored combination, never a whole plan alone
        ("drug", json!(["haloperidol"])),
        ("drug", json!(["ns_iv", "lorazepam", "sertraline"])), // complete regimen plus unrelated medication
        ("drug", json!([])),
        ("device", json!([])),
        ("unknown", json!([])),
    ] {
        let mut g = game(&[NMS], "hard");
        order(&mut g, 0, "diagnosis").unwrap();
        let invalid = choices.as_array().unwrap().is_empty();
        let result = submit(&mut g, 0, kind, choices);
        assert_eq!(result.is_err(), invalid, "{kind}: {result:?}");
        assert!(!used(&g, 0));
        assert_eq!(notices(&g, 0), 0);
    }
    let mut g = game(&[NMS], "hard");
    order(&mut g, 0, "diagnosis").unwrap();
    let mut all = ids(g.patients[0].data(), "correctDeviceIds");
    all.push(extra_device(&g));
    submit(&mut g, 0, "device", json!(all)).unwrap();
    assert!(!used(&g, 0));
    assert_eq!(notices(&g, 0), 0);
}

#[test]
fn incompatible_other_module_keeps_existing_wrong_order_penalty() {
    for (case, partial, choices, exact) in [
        (NMS, "drug", json!(["ns_iv", "haloperidol"]), "device"),
        (NMS, "drug", json!(["ns_iv", "sertraline"]), "device"),
        (NMS, "device", V::Null, "drug"),
        // Each drug belongs to a real plan, but no single plan contains both.
        (
            "card_ant_stemi_01",
            "drug",
            json!(["ticagrelor", "clopidogrel"]),
            "device",
        ),
    ] {
        let mut g = game(&[case], "hard");
        order(&mut g, 0, "diagnosis").unwrap();
        let choices = if partial == "device" {
            json!([extra_device(&g)])
        } else {
            choices
        };
        submit(&mut g, 0, partial, choices).unwrap();
        let (before, at) = (g.patients[0].countdown, g.now);
        order(&mut g, 0, exact).unwrap();
        assert_eq!(g.patients[0].countdown, before - 20 - (g.now - at));
        assert_eq!(g.patients[0].outcome, "worsened");
        assert!(!used(&g, 0));
        assert!(g.patients[0].clinical_feedback.is_some());
        assert_eq!((notices(&g, 0), g.stats.wrong_treatments), (0, 1));
    }
}

#[test]
fn sentinel_care_ward_noncritical_and_expired_do_not_grant() {
    for (case, kind) in [
        ("onc_rectal_01", "drug"),
        ("exp_psy_acute_hypona_rowing", "device"),
        ("psy_acute_toxic_delirium_huang", "device"),
    ] {
        let mut g = game(&[case], "hard");
        order(&mut g, 0, "diagnosis").unwrap();
        order(&mut g, 0, kind).unwrap();
        assert!(!used(&g, 0));
        assert_eq!(notices(&g, 0), 0);
    }
    let mut g = game(&[NMS], "easy"); // Psychiatry Easy natively disables critical spawns.
    assert!(!g.patients[0].critical);
    order(&mut g, 0, "diagnosis").unwrap();
    order(&mut g, 0, "drug").unwrap();
    assert!(!used(&g, 0));
    assert_eq!(notices(&g, 0), 0);

    let mut g = game(&[NMS], "hard");
    order(&mut g, 0, "diagnosis").unwrap();
    g.patients[0].countdown = 0; // Recovery at the exact deadline dispatches death, not the order.
    order(&mut g, 0, "drug").unwrap();
    assert_eq!(
        (
            g.patients[0].status.as_str(),
            g.stats.deaths,
            notices(&g, 0)
        ),
        ("deceased", 1, 0)
    );
    assert!(!used(&g, 0));
}

#[test]
fn full_treatment_does_not_grant_again() {
    // Bedside equipment is ordered while noncritical; this real case deteriorates
    // during the order's normal cost. The final prescription has no prior grant to mask a bug.
    let mut g = game(&["card_ppcm_02"], "hell");
    order(&mut g, 0, "diagnosis").unwrap();
    assert!(!g.patients[0].critical);
    order(&mut g, 0, "device").unwrap();
    assert!(g.patients[0].critical && g.patients[0].devices_confirmed);
    order(&mut g, 0, "interview").unwrap();
    let coins = g.coins;
    order(&mut g, 0, "drug").unwrap();
    let p = &g.patients[0];
    assert!(p.stabilized && p.countdown == 0);
    assert_eq!((p.settled_score, g.stats.correct_treatments), (45, 1));
    assert_eq!(g.coins - coins, 29); // existing treatment and medication rewards
    let coins = g.coins;
    assert!(order(&mut g, 0, "drug").is_err());
    assert_eq!(
        (g.coins, g.stats.correct_treatments, notices(&g, 0)),
        (coins, 1, 0)
    );
    assert!(!used(&g, 0));
}

#[test]
fn extension_survives_save_and_reorder() {
    let mut g = game(&[NMS, DELIRIUM], "hard");
    order(&mut g, 0, "diagnosis").unwrap();
    order(&mut g, 0, "drug").unwrap();
    let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert_eq!(
        (g.now, g.patients[0].countdown, g.patients[1].countdown),
        (1040, 45, 35)
    );
    assert!(used(&g, 0) && !used(&g, 1));
    // An independent grant on the other patient must neither refresh nor consume this one.
    let mut other = g.clone();
    order(&mut other, 1, "diagnosis").unwrap();
    order(&mut other, 1, "drug").unwrap();
    assert_eq!(
        (other.patients[0].countdown, other.patients[1].countdown),
        (25, 25)
    );
    assert_eq!((notices(&other, 0), notices(&other, 1)), (1, 1));

    submit(&mut g, 0, "diagnosis", json!(["heat_stroke"])).unwrap();
    assert_eq!(g.patients[0].correct, Some(false));
    order(&mut g, 0, "diagnosis").unwrap();
    assert_eq!(g.patients[0].correct, Some(true));
    order(&mut g, 0, "drug").unwrap();
    assert_eq!(
        (g.now, g.patients[0].countdown, g.patients[1].countdown),
        (1070, 15, 5)
    );
    assert!(used(&g, 0) && !used(&g, 1));
    assert_eq!((notices(&g, 0), notices(&g, 1)), (1, 0));
}

#[test]
fn off_bed_service_and_handoff_preserve_the_same_rescue_episode() {
    for (case, service, choice, status) in [
        (NMS, "exam", "psych_mood", "examining"),
        (
            "exp_psy_acute_serotonin_clonus",
            "care",
            "choice_a",
            "referring",
        ),
    ] {
        let mut g = game(&[case], "normal");
        order(&mut g, 0, "diagnosis").unwrap();
        order(&mut g, 0, "drug").unwrap();
        let start = g.now;
        let bed = g.patients[0].slot.clone();
        let remaining = g.patients[0].countdown;
        assert_eq!(remaining, 70);
        g.end = start + 2; // the real service deadline falls after handoff
        submit(&mut g, 0, service, json!([choice])).unwrap();
        assert_eq!((g.now, g.patients[0].status.as_str()), (start, status));
        assert!(g.patients[0].slot.is_empty() && used(&g, 0));
        let due = if service == "exam" {
            g.patients[0].pending_exams[0].due_at
        } else {
            g.patients[0].pending_referral.as_ref().unwrap().due_at
        };
        assert!(due > g.end);
        g.apply(&json!({"kind":"standby_until_event"})).unwrap();
        assert_eq!(g.now, g.end);
        assert!(g.exam_overtime && g.patients[0].exam_followthrough);
        let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        assert!(order(&mut g, 0, "drug").is_err());
        g.apply(&json!({"kind":"standby_until_event"})).unwrap();
        assert_eq!((g.now, g.patients[0].status.as_str()), (due, "active"));
        assert_eq!(g.patients[0].slot, bed);
        assert_eq!(g.patients[0].countdown, remaining - (due - start));
        assert!(used(&g, 0) && !g.patients[0].stabilized);
        order(&mut g, 0, "drug").unwrap();
        assert_eq!(g.patients[0].countdown, remaining - (due - start) - 5);
        assert_eq!(notices(&g, 0), 1);
    }
}

#[test]
fn smart_wait_honors_extended_warning_and_exact_death_once() {
    let mut g = game(&[NMS], "hard"); // 1020 + 55 native minutes + 10 earned
    order(&mut g, 0, "diagnosis").unwrap();
    order(&mut g, 0, "drug").unwrap();
    g.apply(&json!({"kind":"standby_until_event"})).unwrap();
    assert_eq!(
        (g.now, g.patients[0].countdown, g.stats.deaths),
        (1065, 20, 0)
    );
    assert!(g
        .notice_log
        .iter()
        .any(|n| n.patient == Some(0) && n.text.contains("剩余约 20 分钟")));
    g.apply(&json!({"kind":"standby_until_event"})).unwrap();
    assert_eq!(
        (g.now, g.patients[0].countdown, g.stats.deaths),
        (1085, 0, 1)
    );
    let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert!(order(&mut g, 0, "device").is_err());
    assert_eq!(
        (g.now, g.stats.deaths, g.patients[0].status.as_str()),
        (1085, 1, "deceased")
    );
    assert_eq!(notices(&g, 0), 1);
}
