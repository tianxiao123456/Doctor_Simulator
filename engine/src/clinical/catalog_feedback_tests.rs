use super::*;

fn game_for(case_id: &str) -> Game {
    let case = all_cases().iter().position(|c| c["id"] == case_id).unwrap();
    let c = &all_cases()[case];
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        next_arrival: 1000,
        department: c["department"].as_str().unwrap().into(),
        difficulty: "hard".into(),
        ..Game::default()
    };
    g.spawn(case);
    g.apply(&json!({"kind":"diagnosis","i":0,"choices":[c["correctDiagnosisId"]]})).unwrap();
    if regimens::requires_review(c) {
        g.apply(&json!({"kind":"physical","i":0})).unwrap();
        g.apply(&json!({"kind":"interview","i":0})).unwrap();
    }
    g
}

fn order(g: &mut Game, kind: &str, choices: V) -> String {
    let before = g.next_notice_id;
    g.apply(&json!({"kind":kind,"i":0,"choices":choices})).unwrap();
    g.notice_log.iter().find(|n| n.id > before && n.kind == "change" && n.patient == Some(0))
        .map(|n| n.text.clone()).unwrap_or_default()
}

#[test]
fn catalog_feedback_labels_and_monitor_classes_match_game_roles() {
    for (id, terms) in [
        ("surgical_tray", &["手术准备", "清创", "引流"][..]),
        ("suction", &["吸痰", "胃肠减压"][..]),
        ("defib", &["除颤", "同步复律"][..]),
        ("isolation_kit", &["保护性隔离", "感染隔离"][..]),
    ] {
        let row = devices().iter().find(|d| d["id"] == id).unwrap();
        let text = format!("{} {}", row["displayName"], row["purpose"]);
        assert!(terms.iter().all(|term| text.contains(term)), "{id}: {text}");
    }
    for id in ["bp_monitor", "pulse_oximeter"] {
        assert_eq!(devices().iter().find(|d| d["id"] == id).unwrap()["category"], "监护", "{id}");
    }
}

#[test]
fn catalog_feedback_all_device_then_care_stages_describe_monitor_and_support() {
    let monitors = ["monitor_multi", "ecg_machine", "urine_monitor", "bp_monitor", "pulse_oximeter"];
    let mut counts = [0, 0, 0];
    let mut emergency_counts = [0, 0, 0];
    let mut dept67_counts = [0, 0, 0];
    let mut mismatches = Vec::new();
    for c in all_cases() {
        let ds = ids(c, "correctDeviceIds");
        if ds.is_empty() || regimens::has_medication_route(c)
            || !c["carePlan"].as_array().is_some_and(|r| !r.is_empty())
            || c["wardPlan"].is_object() { continue; }
        let id = c["id"].as_str().unwrap();
        let mut g = game_for(id);
        let notice = order(&mut g, "device", c["correctDeviceIds"].clone());
        let p = &g.patients[0];
        assert_eq!(p.treatment_tier, "monitoring", "{id}");
        assert_eq!(p.settled_score, 25, "{id}");
        let (score, report) = treatment_score(p);
        assert_eq!(score, 25, "{id}");
        let has_monitor = ds.iter().any(|d| monitors.contains(&d.as_str()));
        let has_other = ds.iter().any(|d| !monitors.contains(&d.as_str()));
        let group_counts = if c["department"] == "emergency" { &mut emergency_counts } else if c["department"] == "dept67" { &mut dept67_counts } else { &mut counts };
        let expected = match (has_monitor, has_other) {
            (true, false) => { group_counts[0] += 1; "已完成监护稳定" },
            (true, true) => { group_counts[1] += 1; "已完成监护与其他仪器处置" },
            (false, true) => { group_counts[2] += 1; "已完成辅助仪器处置" },
            _ => unreachable!(),
        };
        if !notice.contains(expected) || !report.contains(expected)
            || !notice.contains("仍需评估转介") || !report.contains("仍需评估转介") {
            mismatches.push((id, expected, notice, report));
        }
    }
    assert_eq!(counts, [123, 33, 12]);
    assert_eq!(dept67_counts, [1,3,0]);
    let source: Vec<V> = serde_json::from_str(include_str!("../../../database/departments/emergency/cases.json")).unwrap();
    let mut expected_emergency = [0, 0, 0];
    for c in &source {
        let ds = ids(c, "correctDeviceIds");
        if ds.is_empty() || regimens::has_medication_route(c)
            || !c["carePlan"].as_array().is_some_and(|r| !r.is_empty())
            || c["wardPlan"].is_object() { continue; }
        let has_monitor = ds.iter().any(|d| monitors.contains(&d.as_str()));
        let has_other = ds.iter().any(|d| !monitors.contains(&d.as_str()));
        expected_emergency[match (has_monitor, has_other) {
            (true, false) => 0, (true, true) => 1, (false, true) => 2, _ => unreachable!()
        }] += 1;
    }
    assert_eq!(emergency_counts, expected_emergency);
    assert!(mismatches.is_empty(), "{mismatches:#?}");
}

#[test]
fn catalog_feedback_monitor_gap_classifies_pressure_and_pulse_oxygen() {
    for id in ["bp_monitor", "pulse_oximeter"] {
        let g = game_for("psy_acute_toxic_delirium_huang");
        let p = &g.patients[0];
        let text = incomplete_order_clue(p, &[], true, &[id.to_owned()], true);
        assert!(text.contains("缺少必需的监护类仪器"), "{id}: {text}");
        assert!(!text.contains("缺少必需的其他仪器"), "{id}: {text}");
    }
}

#[test]
fn catalog_feedback_completed_support_and_no_drug_do_not_claim_causal_treatment() {
    for (id, expected) in [
        ("card_myocarditis_fulminant_01", "支持处置"),
        ("onc_rectal_01", "暂不开药"),
        ("gs_appendicitis_01", "病因治疗"),
    ] {
        let mut g = game_for(id);
        let c = g.patients[0].data();
        let mut notice = order(&mut g, "drug", c["correctDrugIds"].clone());
        if !ids(c, "correctDeviceIds").is_empty() {
            notice = order(&mut g, "device", c["correctDeviceIds"].clone());
        }
        let p = &g.patients[0];
        assert_eq!(p.outcome, "improved", "{id}");
        assert_eq!(p.settled_score, 45, "{id}");
        assert_eq!(g.stats.correct_treatments, 1, "{id}");
        let (score, report) = treatment_score(p);
        assert_eq!(score, 45, "{id}");
        assert!(notice.contains(expected), "{id}: {notice}");
        assert!(report.contains(expected), "{id}: {report}");
        if expected != "病因治疗" {
            assert!(!notice.contains("病因治疗好转"), "{id}: {notice}");
            assert!(!report.starts_with("病因治疗"), "{id}: {report}");
        }
    }
}

#[test]
fn catalog_feedback_all_six_device_only_cases_report_device_completion() {
    let mut count = 0;
    let mut emergency_count = 0;
    let mut mismatches = Vec::new();
    for c in all_cases() {
        if regimens::has_medication_route(c) || ids(c, "correctDeviceIds").is_empty()
            || c["carePlan"].as_array().is_some_and(|plans| !plans.is_empty())
            || c["wardPlan"].is_object() { continue; }
        if c["department"] == "emergency" { emergency_count += 1; } else { count += 1; }
        let id = c["id"].as_str().unwrap();
        let mut g = game_for(id);
        let notice = order(&mut g, "device", c["correctDeviceIds"].clone());
        let p = &g.patients[0];
        assert_eq!(p.outcome, "improved", "{id}");
        assert_eq!(p.treatment_tier, "first_line", "{id}");
        assert_eq!(p.settled_score, 45, "{id}");
        assert_eq!(g.stats.correct_treatments, 1, "{id}");
        let (score, report) = treatment_score(p);
        assert_eq!(score, 45, "{id}");
        if !notice.contains("仪器处置完成") || !report.starts_with("仪器处置 ·")
            || notice.contains("病因治疗好转") || report.starts_with("病因治疗") {
            mismatches.push((id, notice, report));
        }
    }
    assert_eq!(count, 6);
    let source: Vec<V> = serde_json::from_str(include_str!("../../../database/departments/emergency/cases.json")).unwrap();
    let expected_emergency = source.iter().filter(|c| !regimens::has_medication_route(c)
        && !ids(c,"correctDeviceIds").is_empty()
        && !c["carePlan"].as_array().is_some_and(|plans| !plans.is_empty())
        && !c["wardPlan"].is_object()).count();
    assert_eq!(emergency_count, expected_emergency);
    assert!(mismatches.is_empty(), "{mismatches:#?}");
}

#[test]
fn no_drug_disposition_ledger_describes_the_credited_route_not_the_risky_extra() {
    let case = all_cases().iter().position(|c| c["id"] == "onc_rectal_01").unwrap();
    let c = &all_cases()[case];
    for (choices, points, coins, correct, harmful, expected_reasons) in [
        (json!(["no_drug"]), 45, 29, 1, 0, vec![("治疗好转 · 70 分", 20), ("有效处置", 9)]),
        (json!(["loperamide"]), 0, 0, 0, 0, vec![]),
        (json!(["no_drug","loperamide"]), 35, 26, 1, 1,
            vec![("治疗好转 · 60 分", 20), ("有效处置", 9), ("多余治疗 × 1", -3)]),
    ] {
        let mut g = Game {
            phase: "game".into(),
            now: 480,
            end: 1020,
            next_arrival: 1000,
            department: "oncology".into(),
            difficulty: "normal".into(),
            ..Game::default()
        };
        g.spawn(case);
        g.apply(&json!({"kind":"diagnosis","i":0,"choices":[c["correctDiagnosisId"]]})).unwrap();
        let before = g.coins;
        let before_ledger = serde_json::to_value(&g.doctor).unwrap()["entries"].as_array().unwrap().len();
        let notice = order(&mut g, "drug", choices.clone());
        assert_eq!(g.patients[0].settled_score, points, "{choices}");
        assert_eq!(g.coins - before, coins + if correct > 0 { 15 } else { 0 }, "{choices}");
        assert_eq!(g.doctor.pending_diagnosis, if correct > 0 { 0 } else { 15 });
        assert_eq!(g.stats.correct_treatments, correct, "{choices}");
        assert_eq!(g.patients[0].harmful, harmful, "{choices}");
        if correct > 0 {
            assert!(notice.contains("暂不开药方案已选"), "{notice}");
            assert_eq!(notice.contains("处方包含不适用或存在风险"), harmful > 0, "{notice}");
        }
        let ledger = serde_json::to_value(&g.doctor).unwrap();
        let entries: Vec<_> = ledger["entries"].as_array().unwrap()[before_ledger..].iter()
            .map(|e| (e["reason"].as_str().unwrap(), e["delta"].as_i64().unwrap() as i32))
            .collect();
        let mut expected = expected_reasons;
        if correct > 0 { expected.insert(0, ("诊断奖励 · 暂存结算", 15)); }
        assert_eq!(entries, expected, "{choices}");
    }
}
