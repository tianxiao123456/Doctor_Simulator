use super::*;

#[test]
fn all_departments_start_resume_and_stay_in_their_own_pool() {
    assert_eq!(departments().len(), 18);
    assert_eq!(all_cases().len(), 2047);
    assert_eq!(departments().last().unwrap()["id"], "dept67");
    assert_eq!(all_cases().iter().filter(|c| c["department"] == "emergency").count(), 200);
    assert!(all_cases()[..1832].iter().all(|c| c["department"] != "emergency"));
    assert!(all_cases()[1832..2032].iter().all(|c| c["department"] == "emergency"));
    assert_eq!(&all_cases()[..cases().len()], cases());
    for d in departments() {
        for mode in ["campaign", "endless"] {
            for difficulty in ["easy", "normal", "hard", "hell"] {
                let mut g = Game::default();
                let level = if mode == "campaign" { 1 } else { 2 };
                g.apply(&json!({"kind":"start", "level":level, "department":d["id"], "mode":mode, "difficulty":difficulty})).unwrap();
                assert!(g.patients.len() >= 2);
                if difficulty == "hell" && d["id"] != "psychiatry" {
                    assert!(g.patients[0].critical && g.patients[1].critical);
                    assert_ne!(g.patients[0].case, g.patients[1].case);
                }
                for _ in 0..4 {
                    g.apply(&json!({"kind":"standby","minutes":15})).unwrap();
                    if g.phase != "game" {
                        break;
                    }
                }
                let restored = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
                assert_eq!(restored.department, d["id"]);
                assert!(restored
                    .patients
                    .iter()
                    .all(|p| p.data()["department"] == d["id"]));
            }
        }
    }
}

#[test]
fn every_imported_case_has_playable_orders_and_surgery_choices() {
    for (index, c) in all_cases().iter().enumerate().skip(cases().len()) {
        if c["department"] == "dept67" { continue; } // covered by the full 67科 route below
        for difficulty in ["easy", "hard"] {
            let mut g = Game {
                phase: "game".into(),
                now: 480,
                end: 1020,
                difficulty: difficulty.into(),
                department: c["department"].as_str().unwrap().into(),
                ..Game::default()
            };
            g.settings["hintsEnabled"] = false.into();
            g.spawn(index);
            let options = g.options(&g.patients[0]);
            for exam in c["exams"].as_array().unwrap() {
                assert!(options["exam"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|e| e["id"] == exam["id"]));
            }
            let surgeries = options["surgery"].as_array().unwrap();
            let expected = if has_specialty(c) && surgery_plan(c).is_null() {
                0
            } else {
                3
            };
            assert_eq!(surgeries.len(), expected, "{}", c["id"]);
            assert!(surgeries.iter().all(|s| s["hint"] == false));
            g.apply(&json!({"kind":"diagnosis","i":0,"choices":[c["correctDiagnosisId"]]}))
                .unwrap();
            if regimens::requires_review(c) && regimens::has_medication_route(c) {
                g.apply(&care_action("physical", json!([]))).unwrap();
                if c["interview"].is_object() {
                    g.apply(&care_action("interview", json!([]))).unwrap();
                }
            }
            let treatment_options = g.options(&g.patients[0]);
            for (kind, key) in [("drug", "correctDrugIds"), ("device", "correctDeviceIds")] {
                if !ids(c, key).is_empty() {
                    for id in ids(c, key) {
                        assert!(treatment_options[kind]
                            .as_array()
                            .unwrap()
                            .iter()
                            .any(|option| option["id"] == id), "{}:{kind}:{id}", c["id"]);
                    }
                    g.apply(&json!({"kind":kind,"i":0,"choices":c[key]}))
                        .unwrap_or_else(|err| panic!("{}:{kind}: {err}", c["id"]));
                }
            }
            if g.patients[0].outcome != "improved" && !regimens::has_medication_route(c) {
                if let Some(correct) = c["carePlan"]
                    .as_array()
                    .and_then(|rows| rows.iter().find(|row| row["correct"] == true))
                {
                    g.apply(&care_action("care", json!([correct["id"]])))
                        .unwrap();
                    g.advance(10, true);
                }
            }
            assert_eq!(g.patients[0].outcome, "improved", "{}", c["id"]);
            if let Some(id) = surgery_plan(c)["correctId"].as_str() {
                if g.patients[0].slot.starts_with("op-") {
                    g.apply(&json!({"kind":"admit","i":0})).unwrap();
                }
                let wrong = surgeries.iter().find(|s| s["id"] != id).unwrap();
                for chosen in [
                    &wrong["id"],
                    &surgery_plan(c)["correctId"],
                    &surgery_plan(c)["correctId"],
                ] {
                    g.apply(&json!({"kind":"surgery","i":0,"choices":[chosen]}))
                        .unwrap();
                    g.now = g.patients[0].surgery_until; // isolate order/settlement scoring at its actual deadline
                    g.settle_surgery(0);
                }
                assert_eq!(
                    (
                        g.stats.wrong_surgeries,
                        g.stats.successful_surgeries,
                        g.stats.redundant_surgeries
                    ),
                    (0, 1, 1)
                );
            }
        }
    }
}

// The desktop database marks unsupported plans unverified and retires their
// selectable options. Verify the retained, authored game routes on every tier.
#[test]
fn desktop_unverified_routes_remain_playable_without_retired_options() {
    let selected: Vec<_> = all_cases().iter().enumerate().filter(|(_, c)|
        c["surgeryReviewStatus"] == "unverified" || c["medicationReviewStatus"] == "unverified"
    ).collect();
    assert_eq!(selected.iter().filter(|(_, c)| c["surgeryReviewStatus"] == "unverified").count(), 48);
    assert_eq!(selected.iter().filter(|(_, c)| c["medicationReviewStatus"] == "unverified").count(), 2);
    assert_eq!(selected.len(), 50);
    let mut completed = 0;
    for difficulty in ["easy", "normal", "hard", "hell"] {
        for &(index, c) in &selected {
            let mut g = Game { phase: "game".into(), now: 480, end: 1020,
                difficulty: difficulty.into(), department: c["department"].as_str().unwrap().into(),
                next_arrival: 2000, isolate_case_route: true, ..Game::default() };
            g.settings["hintsEnabled"] = false.into();
            g.spawn(index);
            let run = |g: &mut Game, kind: &str, choices: V| {
                g.apply(&care_action(kind, choices)).unwrap_or_else(|err|
                    panic!("{} / {difficulty} / {kind}: {err}", c["id"]));
                assert_eq!(g.patients.len(), 1, "{} / {difficulty} / {kind}: unrelated arrival", c["id"]);
                assert_ne!(g.phase, "fail", "{} / {difficulty} / {kind}", c["id"]);
                assert_ne!(g.patients[0].status, "deceased", "{} / {difficulty} / {kind}", c["id"]);
            };
            if c["surgeryReviewStatus"] == "unverified" {
                assert!(surgery_plan(c).is_null(), "{}", c["id"]);
                assert!(g.options(&g.patients[0])["surgery"].as_array().unwrap().is_empty());
            }
            if c["medicationReviewStatus"] == "unverified" {
                assert!(!regimens::has_medication_route(c), "{}", c["id"]);
            }
            run(&mut g, "physical", json!([]));
            run(&mut g, "interview", json!([]));
            run(&mut g, "diagnosis", json!([c["correctDiagnosisId"]]));
            assert_eq!(g.patients[0].correct, Some(true));
            if regimens::has_medication_route(c) {
                run(&mut g, "drug", c["correctDrugIds"].clone());
            } else {
                let plan = c["carePlan"].as_array().unwrap().iter().find(|r| r["correct"] == true).unwrap();
                run(&mut g, "care", json!([plan["id"]]));
                for _ in 0..100 {
                    if g.patients[0].pending_referral.is_none() && !g.patients[0].referral_returning { break; }
                    run(&mut g, "standby_until_event", json!([]));
                }
            }
            assert_eq!(g.patients[0].outcome, "improved", "{} / {difficulty}", c["id"]);
            assert_eq!(g.patients[0].settled_score, 45, "{} / {difficulty}", c["id"]);
            // Stabilize before the time-consuming batch workup on harder tiers.
            let exam_ids: Vec<_> = c["exams"].as_array().unwrap().iter().map(|e| e["id"].clone()).collect();
            run(&mut g, "exam", json!(exam_ids));
            for _ in 0..100 {
                if !g.patients[0].exam_returning && g.patients[0].pending_exams.is_empty() { break; }
                run(&mut g, "standby_until_event", json!([]));
            }
            assert!(exam_ids.iter().all(|id| g.patients[0].exams.iter().any(|r| r["id"] == *id)));
            if c["needsAdmission"] == true && g.patients[0].slot.starts_with("op-") {
                run(&mut g, "admit", json!([]));
            }
            run(&mut g, "discharge", json!([]));
            assert_eq!(g.patients[0].status, "discharged", "{} / {difficulty}", c["id"]);
            assert_eq!(g.patients[0].report["totalScore"], 100, "{} / {difficulty}", c["id"]);
            let restored = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
            assert_eq!(restored.patients[0].case, index);
            assert_eq!(restored.patients[0].report, g.patients[0].report);
            completed += 1;
        }
    }
    assert_eq!(completed, 200);
}

// Emergency routes are authored for this game, not real treatment prescriptions.
// Verify the 200 source cases independently of catalogue output and run real
// actions and event waits all the way to a clean discharge in all four modes.
#[test]
fn emergency_cases_complete_full_authored_routes() {
    let source: Vec<V> = serde_json::from_str(include_str!("../../database/departments/emergency/cases.json")).unwrap();
    assert_eq!(source.len(), 200);
    assert_eq!(&all_cases()[1832..2032], source.as_slice(), "emergency data or indices changed in runtime");
    let mut completed = 0;
    for difficulty in ["easy", "normal", "hard", "hell"] {
        for (offset, c) in source.iter().enumerate() {
            let mut g = Game {
                phase: "game".into(), now: 480, end: 1020,
                difficulty: difficulty.into(), department: "emergency".into(),
                critical_enabled: true, next_arrival: 2000, isolate_case_route: true, ..Game::default()
            };
            g.settings["hintsEnabled"] = false.into();
            g.spawn(1832 + offset);
            let run = |g: &mut Game, kind: &str, choices: V| {
                g.apply(&care_action(kind, choices)).unwrap_or_else(|err| {
                    panic!("{} / {difficulty} / {kind}: {err}", c["id"]);
                });
                assert_eq!(g.patients.len(), 1, "{} / {difficulty} / {kind}: unrelated arrival", c["id"]);
                assert_ne!(g.phase, "fail", "{} / {difficulty} / {kind}", c["id"]);
                assert_ne!(g.patients[0].status, "deceased", "{} / {difficulty} / {kind}", c["id"]);
            };
            let wait = |g: &mut Game, until: fn(&Patient) -> bool| {
                for _ in 0..150 {
                    if !until(&g.patients[0]) { return; }
                    let before = g.now;
                    run(g, "standby_until_event", json!([]));
                    assert!(before < g.now, "{} / {difficulty}: event wait did not advance", c["id"]);
                }
                panic!("{} / {difficulty}: event wait stalled", c["id"]);
            };
            let exam_ids = c["exams"].as_array().unwrap().iter().map(|e| e["id"].clone()).collect::<Vec<_>>();
            let workup = |g: &mut Game| {
                run(g, "physical", json!([]));
                let missing = exam_ids.iter().filter(|id| !g.patients[0].exams.iter().any(|e| e["id"] == **id)).cloned().collect::<Vec<_>>();
                if !missing.is_empty() {
                    run(g, "exam", json!(missing));
                    wait(g, |p| p.status == "examining" || p.exam_returning || !p.pending_exams.is_empty());
                }
                assert!(exam_ids.iter().all(|id| g.patients[0].exams.iter().any(|e| e["id"] == *id)), "{} missing exam", c["id"]);
            };
            let admit = |g: &mut Game| {
                if g.patients[0].slot.starts_with("op-") { run(g, "admit", json!([])); }
                assert!(g.patients[0].slot.starts_with("wd-"), "{} missing admission", c["id"]);
            };
            // Noncritical cases complete evidence collection before diagnostics.
            // A critical episode must stabilize without postponing it for slow
            // off-bed workup; the remaining recommended exams follow stabilization.
            let critical = g.patients[0].critical;
            if !critical { workup(&mut g); }
            run(&mut g, "diagnosis", json!([c["correctDiagnosisId"]]));
            assert_eq!(g.patients[0].correct, Some(true));
            let dx = c["diagnosisOptions"].as_array().unwrap().iter().find(|d| d["correct"] == true).unwrap();
            if dx["primaryDept"] != c["department"] {
                run(&mut g, "consult", json!([dx["primaryDept"]]));
                assert!(g.patients[0].consulted);
            }
            if regimens::requires_review(c) {
                run(&mut g, "interview", json!([]));
            }
            // Stabilize with both authored modules, or with support and the
            // authored referral. Do not use a fallback unplanned treatment.
            if !ids(c,"correctDeviceIds").is_empty() {
                run(&mut g, "device", c["correctDeviceIds"].clone());
            }
            if regimens::has_medication_route(c) {
                assert!(!ids(c,"correctDrugIds").is_empty(), "{} missing primary medication", c["id"]);
                run(&mut g, "drug", c["correctDrugIds"].clone());
            } else if let Some(plan) = c["carePlan"].as_array().and_then(|v| v.iter().find(|r| r["correct"] == true)) {
                // Referral must settle via its actual off-bed event, not a
                // forced status edit or manual clock update.
                run(&mut g, "care", json!([plan["id"]]));
                assert!(g.patients[0].pending_referral.is_some());
                wait(&mut g, |p| p.status == "referring" || p.referral_returning);
            }
            assert_eq!(g.patients[0].outcome, "improved", "{} / {difficulty}", c["id"]);
            assert!(g.patients[0].stabilized);
            assert_eq!(g.patients[0].settled_score, 45);
            if critical { workup(&mut g); }
            if c["needsAdmission"] == true || c["surgeryPlan"].is_object() || c["reassessment"].is_object() {
                admit(&mut g);
            }
            if let Some(id) = c["surgeryPlan"]["correctId"].as_str() {
                run(&mut g, "surgery", json!([id]));
                assert!(g.patients[0].surgery_until > 0);
                wait(&mut g, |p| p.surgery_until > 0);
                assert!(g.patients[0].surgery_done);
                assert_eq!(g.stats.successful_surgeries, 1);
            }
            if let Some(review) = c["reassessment"].as_object() {
                if !g.patients[0].interviewed { run(&mut g, "interview", json!([])); }
                assert!(g.patients[0].reassessment_requirements().is_empty(), "{} prerequisites {:?}", c["id"], review.keys());
                let correct = c["reassessment"]["options"].as_array().unwrap().iter().find(|r| r["points"] == 10).unwrap();
                run(&mut g, "reassess", json!([correct["id"]]));
                assert_eq!(g.patients[0].reassessment_result["points"], 10);
            }
            run(&mut g, "discharge", json!([]));
            assert_eq!(g.patients[0].status,"discharged", "{} / {difficulty}", c["id"]);
            let report = &g.patients[0].report;
            assert_eq!(report["totalScore"],100,"{} / {difficulty}: {report}",c["id"]);
            assert_eq!(report["penaltyTotal"],0);
            assert_eq!(g.stats.finished,1);
            let saved = serde_json::to_string(&g).unwrap();
            let restored = Game::load(&saved).unwrap();
            assert_eq!(restored.patients[0].case,1832 + offset);
            assert_eq!(restored.patients[0].report, *report);
            completed += 1;
        }
    }
    assert_eq!(completed, 800);
}

#[test]
fn migrate_unversioned_visits_and_history_only_once() {
    assert!(Game::load("[]").is_err());
    let mut g = care_game(278);
    g.department = "nephrology".into();
    let mut save = serde_json::to_value(&g).unwrap();
    save.as_object_mut().unwrap().remove("case_index_version");
    save["patients"][0]["case"] = 220.into();
    save["collection"] = json!([0, 219, 220, 230, 332, 1081, 1082, -1]);
    save["recent_cases"] = json!([220, 332, 9999]);
    save["variants"] = json!({"220":["neph_hyperkalemia_01__v1"], "230":["card_acs_01"], "bad":[]});
    let (game, skipped) = Game::load_with_migration(&save.to_string()).unwrap();
    assert_eq!(skipped, Some(4));
    assert_eq!(game.patients[0].case, 278);
    assert_eq!(game.patients[0].legacy_display_index, Some(220));
    assert_eq!(game.collection, [0, 219, 278, 220, 228, 1081]);
    assert_eq!(game.recent_cases, [278, 228]);
    assert_eq!(game.variants[&278], ["neph_hyperkalemia_01__v1"]);
    assert_eq!(game.variants[&220], ["card_acs_01"]);
    let migrated = serde_json::to_string(&game).unwrap();
    let (again, report) = Game::load_with_migration(&migrated).unwrap();
    assert_eq!(report, None);
    assert_eq!(serde_json::to_string(&again).unwrap(), migrated);

    save.as_object_mut().unwrap().remove("recent_cases");
    save.as_object_mut().unwrap().remove("variants");
    assert!(Game::load(&save.to_string()).is_ok());
    save["patients"][0]["case"] = 2047.into();
    assert!(Game::load(&save.to_string()).is_err());
    save["patients"][0]["case"] = 230.into();
    assert!(Game::load(&save.to_string()).is_err());
    let mut future = serde_json::to_value(&game).unwrap();
    future["case_index_version"] = 2.into();
    assert!(Game::load(&future.to_string()).is_err());
}

#[test]
fn specialties_cover_entire_exam_catalog() {
    let db: V = serde_json::from_str(include_str!("../../database/shared/general.json")).unwrap();
    let raw_general = db["cases"].as_array().unwrap();
    assert_eq!(raw_general.len(), 112);
    for (i, raw) in raw_general.iter().enumerate() {
        let live = &all_cases()[legacy_case_index(cases().len() + i).unwrap()];
        assert_eq!(raw["id"], live["id"]);
        assert_eq!(raw["baseCaseId"], live["baseCaseId"]);
        assert!(live["referenceUrls"].is_array(), "{}", raw["id"]);
        assert!(live["interview"].is_object(), "{}", raw["id"]);
    }
    let mut all_ids = std::collections::HashSet::new();
    for c in all_cases() {
        assert!(all_ids.insert(c["id"].as_str().unwrap()), "duplicate case ID: {}", c["id"]);
    }
    for department in departments().iter().filter(|row| row["id"] != "psychiatry") {
        let dept = department["id"].as_str().unwrap();
        let exams = checks_for(dept);
        let relevant: Vec<_> = all_cases().iter().filter(|c| c["department"] == dept).collect();
        let original = raw_general.iter().filter(|c| c["department"] == dept).count();
        assert_eq!(relevant.len(), original + if dept == "emergency" { 200 } else if dept == "dept67" { 15 } else { 100 }, "{dept}");
        assert!(exams.len() >= db["checks"].as_array().unwrap().len(), "{dept}");
        let mut ids = std::collections::HashSet::new();
        for exam in exams {
            let id = exam["id"].as_str().unwrap();
            assert!(ids.insert(id));
            assert!(exam["result"].is_null());
            if let Some(existing) = db["checks"].as_array().unwrap().iter().find(|r| r["id"] == id) {
                assert_eq!(exam["displayName"], existing["displayName"]);
                assert_eq!(exam["timeCost"], existing["timeCost"]);
            }
            for c in &relevant {
                let is_recommended = is_recommended_exam(c, id);
                let result = exam_result(c, id);
                assert!(!matches!(result.trim(), "" | "暂无检查结果"), "{}:{id}", c["id"]);
                if !is_recommended {
                    assert_eq!(workup_results(c)[id], result, "{}:{id}", c["id"]);
                    assert!(!counts_as_workup(c, id), "{}:{id}", c["id"]);
                }
            }
        }
    }
}

#[test]
fn cardiology_specialized_report_is_released_only_after_due_and_unperformed_is_not_workup() {
    let ix = all_cases().iter().position(|c| c["id"] == "card_sinus_node_pause_01").unwrap();
    let c = &all_cases()[ix];
    let mut g = care_game(ix);
    g.department = "cardiology".into();
    let options = g.options(&g.patients[0]);
    let options = options["exam"].as_array().unwrap();
    let exam_id = "holter";
    assert!(options.iter().any(|e| e["id"] == exam_id));
    let deferred = "colonoscopy";
    let not_performed = exam_result(c, deferred);
    assert!(not_performed.starts_with("【游戏模拟检查·未实施或未出值】"));
    assert!(!counts_as_workup(c, deferred));
    assert!(options.iter().any(|e| e["id"] == deferred && e["countsAsWorkup"] == false));
    let report = exam_result(c, exam_id);
    assert!(report.contains("窦性停搏"));
    assert!(g.patients[0].exams.is_empty());
    // The static encyclopedia includes full case definitions; actionable patient
    // updates and order menus must not contain the unavailable patient report.
    assert!(!g.render_state(false).to_string().contains(&report));
    g.apply(&care_action("exam", json!([exam_id]))).unwrap();
    let due = g.patients[0].pending_exams[0].due_at;
    assert!(due > g.now);
    assert!(g.patients[0].exams.is_empty());
    assert!(!g.render_state(false).to_string().contains(&report));
    let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    while g.now + g.minutes(1) < due {
        g.advance(1, true);
    }
    assert!(g.patients[0].exams.is_empty());
    g.advance(1, false);
    assert_eq!(g.patients[0].exams.iter().find(|e| e["id"] == exam_id).unwrap()["result"], report);
}

#[test]
fn cardiology_does_not_offer_or_book_an_unplanned_operation() {
    let ix = all_cases().iter().position(|c| c["id"] == "card_preexcited_af_01").unwrap();
    let mut g = care_game(ix);
    g.department = "cardiology".into();
    g.patients[0].critical = true;
    assert!(g.options(&g.patients[0])["surgery"].as_array().unwrap().is_empty());
    assert!(g.apply(&care_action("surgery", json!(["cardiac_pacemaker"]))).is_err());
    assert_eq!(g.patients[0].surgery_until, 0);
    assert!(g.patients[0].surgery_id.is_empty());
}

#[test]
fn endless_changes_department_without_resetting_progress() {
    let mut g = Game::default();
    g.apply(
        &json!({"kind":"start","department":"nephrology","mode":"endless","difficulty":"normal"}),
    )
    .unwrap();
    g.endless_deaths = 1;
    g.finish(false);
    g.apply(&json!({"kind":"next","department":"cardiology"}))
        .unwrap();
    assert_eq!(
        (g.level, g.endless_deaths, g.outpatient_capacity()),
        (2, 1, 2)
    );
    assert!(g
        .patients
        .iter()
        .all(|p| p.data()["department"] == "cardiology"));
}

#[test]
fn all_exams() {
    assert_eq!((cases().len(), checks().len()), (220, 75));
    assert_eq!(
        cases()
            .iter()
            .take(108)
            .map(|c| c["exams"].as_array().unwrap().len())
            .sum::<usize>(),
        512
    );
    assert_eq!(
        cases()
            .iter()
            .take(108)
            .map(|c| workup_results(c).as_object().unwrap().len())
            .sum::<usize>(),
        7423
    );
    let labs: V = serde_json::from_str(include_str!("../../database/generated/simulated-labs.json")).unwrap();
    for c in cases() {
        for item in checks() {
            let id = item["id"].as_str().unwrap();
            let expected = c["exams"]
                .as_array()
                .unwrap()
                .iter()
                .find(|e| e["id"] == id)
                .and_then(|e| e["result"].as_str())
                .or_else(|| workup_results(c)[id].as_str())
                .unwrap_or("暂无检查结果");
            if c["id"] != "psy_acute_toxic_delirium_huang" && id != "serotonin_assay" {
                assert_ne!(expected, "暂无检查结果");
            }
            let override_value = &labs["refinementsByCase"][c["id"].as_str().unwrap()][id];
            let expected = if override_value["prior"].as_str() == Some(expected) {
                override_value["result"].as_str().unwrap()
            } else {
                expected
            };
            assert_eq!(exam_result(c, id), expected);
        }
    }
}

#[test]
fn simulated_labs_cover_general_catalog_without_rewriting_orders_or_results() {
    let ids = "ua cbc renal bun egfr cmp electrolytes abg ck ctn bnp d_dimer hba1c glu ketone tsh ft4 anca anti_gbm ana coag crp lip amy lipase hepatic plasma_osmo uric_acid hcg hiv_screen pt_inr ferritin serum_iron lf_panel trop urine_protein albumin culture_blood culture_sputum gas_stool complement";
    let labs: V = serde_json::from_str(include_str!("../../database/generated/simulated-labs.json")).unwrap();
    assert_eq!(labs["fillsByCase"].as_object().unwrap().len(), 112);
    assert_eq!(labs["fillsByCase"].as_object().unwrap().values().map(|by_type| by_type.as_object().unwrap().len()).sum::<usize>(), 3801);
    for raw in general_cases().iter().filter(|c| c["department"] != "cardiology") {
        let key = raw["id"].as_str().unwrap();
        let live = all_cases().iter().find(|c| c["id"] == key).unwrap();
        for id in ids.split_whitespace() {
            let result = exam_result(live, id);
            assert!(!matches!(result.as_str(), "" | "暂无检查结果"), "{key}:{id}");
            if let Some(original) = raw["exams"].as_array().unwrap().iter().find(|row| row["id"] == id) {
                let patch = &labs["refinementsByCase"][key][id];
                let expected = if patch["prior"] == original["result"] { &patch["result"] } else { &original["result"] };
                assert!(result.ends_with(expected.as_str().unwrap()), "{key}:{id}");
            }
        }
    }
    let ix = all_cases().iter().position(|c| c["id"] == "derm_zoster_01").unwrap();
    let c = &all_cases()[ix];
    assert_eq!(exam_result(c, "cmp"), exam_result(c, "electrolytes"));
    assert!(exam_result(c, "head_ct").starts_with("【游戏模拟检查·未实施或未出值】"));
    assert!(!is_recommended_exam(c, "crp"));
    assert!(!counts_as_workup(c, "crp"));
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        department: "dermatology".into(),
        difficulty: "normal".into(),
        ..Game::default()
    };
    g.spawn(ix);
    assert!(g.patients[0].exams.is_empty());
    assert!(!g.render_state(true).to_string().contains("C 反应蛋白 3.2 mg/L"));
    g.apply(&json!({"kind":"exam","i":0,"choices":["crp"]})).unwrap();
    assert!(g.patients[0].exams.is_empty());
    g.advance(35, false);
    let reports = &g.patients[0].exams;
    assert_eq!(reports.len(), 1);
    assert_eq!(reports[0]["result"], exam_result(c, "crp"));
    assert!(reports[0]["result"].as_str().unwrap().contains("3.2 mg/L"));
}

#[test]
fn fictional_huang_chunfeng_case_loads_and_scores_initial_monitoring() {
    let index = cases()
        .iter()
        .position(|c| c["id"] == "psy_acute_toxic_delirium_huang")
        .expect("fictional case in live catalog");
    let c = &cases()[index];
    let mut g = Game {
        phase: "game".into(),
        now: 1248,
        end: 1920,
        level: 2,
        critical_enabled: true,
        ..Game::default()
    };
    g.spawn(index);
    assert_eq!((&*g.patients[0].name, g.patients[0].age), ("黄春风", 17));
    assert!(g.patients[0].critical && g.patients[0].needs_admission);
    assert!(c["formalChart"]["arrivalTestsRecorded"]
        .as_str()
        .unwrap()
        .contains("6.4"));
    let course = c["formalChart"]["followupNote"].as_str().unwrap();
    assert!(course.contains("酸中毒") && course.contains("不代表已清除可疑毒物"));
    assert!(exam_result(c, "abg").contains("酸中毒"));
    assert_eq!(exam_result(c, "head_ct"), "暂无检查结果");
    assert_eq!(c["correctDrugIds"], json!([]));
    assert_eq!(
        c["correctDeviceIds"],
        json!(["monitor_multi", "bp_monitor", "pulse_oximeter"])
    );
    g.apply(&json!({"kind":"diagnosis","i":0,"choices":[c["correctDiagnosisId"]]}))
        .unwrap();
    g.apply(&json!({"kind":"device","i":0,"choices":c["correctDeviceIds"]}))
        .unwrap();
    assert!(g.patients[0].stabilized);
    assert_eq!(g.patients[0].outcome, "partial");
    assert_eq!(g.patients[0].settled_score, 25);
    assert_eq!(g.stats.correct_treatments, 0);
    let options = g.options(&g.patients[0]);
    assert_eq!(options["treatment"]["canOrderDrug"], false);
    assert_eq!(options["treatment"]["drugBlockReason"], "ward_plan");
    assert_eq!(options["drug"], json!([]));
    assert_eq!(options["treatment"]["canOrderDevice"], true);
    assert_eq!(options["treatment"]["canOrderConsult"], true);
    let before = serde_json::to_value(&g).unwrap();
    assert_eq!(
        g.apply(&json!({"kind":"drug","i":0,"choices":["sertraline"]})),
        Err(crate::clinical::WARD_DRUG_REDIRECT.into())
    );
    assert_eq!(serde_json::to_value(&g).unwrap(), before);
    for (kind, id) in [("device", "defib"), ("consult", "dermatology")] {
        g.apply(&json!({"kind":kind,"i":0,"choices":[id]})).unwrap();
    }
    assert_eq!(g.patients[0].ward_order_penalty, 6);
    g.apply(&json!({"kind":"consult","i":0,"choices":["nephrology"]}))
        .unwrap();
    assert!(g.patients[0].consulted);
    assert_eq!(g.stats.correct_treatments, 0);
    assert_eq!(g.patients[0].ward_order_penalty, 6);
    g.patients[0].ward_plan_due_at = g.now + 15;
    assert_eq!(g.options(&g.patients[0])["treatment"]["drugBlockReason"], "ward_in_progress");
}

#[test]
fn huang_followup_scores_only_after_evidence_and_does_not_stack_sedatives() {
    let idx = cases()
        .iter()
        .position(|c| c["id"] == "psy_acute_toxic_delirium_huang")
        .unwrap();
    for (orders, expected) in [
        (vec!["diazepam_iv", "nicardipine_iv", "supportive_care", "icu", "renal_support"], 45),
        (vec!["lorazepam_iv", "nicardipine_iv", "supportive_care", "icu", "renal_support"], 43),
        (
            vec!["diazepam_iv", "lorazepam_iv", "nicardipine_iv", "supportive_care", "icu", "renal_support"],
            35,
        ),
        (vec!["propranolol", "supportive_care", "icu", "renal_support"], 35),
        (vec!["diazepam_iv"], 31),
        (vec![], 25),
    ] {
        let mut g = Game {
            phase: "game".into(),
            now: 1248,
            end: 1920,
            level: 2,
            mode: "endless".into(),
            critical_enabled: true,
            ..Game::default()
        };
        g.spawn(idx);
        let order = |kind: &str, choices: V| json!({"kind":kind,"i":0,"choices":choices});
        assert!(g.apply(&order("ward_plan", json!(orders))).is_err());
        g.apply(&order(
            "diagnosis",
            json!([cases()[idx]["correctDiagnosisId"]]),
        ))
        .unwrap();
        g.apply(&order("device", cases()[idx]["correctDeviceIds"].clone()))
            .unwrap();
        g.apply(&order("ward_plan", json!(orders))).unwrap();
        assert!(g.patients[0].ward_plan_result.is_null());
        g.apply(&order("admit", json!([]))).unwrap();
        g.apply(&order("exam", json!(["renal", "abg"]))).unwrap();
        assert!(g.apply(&order("ward_plan", json!(orders))).is_err());
        assert!(g.patients[0].ward_plan_result.is_null());
        g.apply(&json!({"kind":"standby","minutes":30})).unwrap();
        g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        assert!(g.apply(&order("ward_plan", json!(["invalid"]))).is_err());
        if orders.is_empty() {
            assert!(g.apply(&order("ward_plan", json!(orders))).is_err());
        } else {
            let start = g.now;
            let bed = g.patients[0].slot.clone();
            g.apply(&order("ward_plan", json!(orders))).unwrap();
            assert_eq!(g.now, start);
            let due = g.patients[0].ward_plan_due_at;
            assert_eq!(
                due - start,
                if orders.contains(&"renal_support") {
                    60
                } else {
                    10
                }
            );
            assert!(g.patients[0].ward_plan_result.is_null());
            assert_eq!(g.stats.correct_treatments, 0);
            assert!(g.apply(&order("discharge", json!([]))).is_err());
            assert!(g.apply(&order("transfer", json!([]))).is_err());
            assert!(g.apply(&json!({"kind":"finish"})).is_err());
            assert_ne!(g.free_slot(true, false).as_deref(), Some(bed.as_str()));
            let mut handoff = g.clone();
            handoff.now = due - 6;
            handoff.end = due - 4;
            handoff.next_arrival = 0;
            handoff.advance(15, true);
            assert!(handoff.exam_overtime);
            assert!(handoff.patients[0].exam_followthrough);
            assert_eq!(handoff.patients[0].slot, bed);
            handoff.advance(15, true);
            assert_eq!(handoff.patients[0].ward_plan_due_at, 0);
            assert_eq!(handoff.phase, "game");

            g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
            g.now = due - 1;
            assert_eq!(g.patients[0].slot, bed);
            assert_eq!(g.patients[0].ward_plan_due_at, due);
            g.advance(1, true);
            assert_eq!(g.patients[0].ward_plan_due_at, 0);
            assert_eq!(g.patients[0].slot, bed);
            assert_eq!(g.stats.correct_treatments, i32::from(expected >= 43));
            let rejected = orders.contains(&"propranolol")
                || (orders.contains(&"diazepam_iv") && orders.contains(&"lorazepam_iv"));
            assert_eq!(g.patients[0].ward_order_penalty > 0, rejected);
        }
        if expected >= 43 {
            assert!(g.apply(&order("ward_plan", json!(orders))).is_err());
            let p = &mut g.patients[0];
            p.deterioration = 1.0;
            p.severity = 3;
            let complexity = p.complexity;
            g.apply(&json!({"kind":"standby","minutes":30})).unwrap();
            assert_eq!(
                (g.patients[0].severity, g.patients[0].complexity),
                (3, complexity)
            );
            assert_eq!(g.patients[0].countdown, 0);
        } else {
            let mut retry = g.clone();
            assert!(retry.options(&retry.patients[0])["wardPlan"]["choices"].is_array());
            retry
                .apply(&order(
                    "ward_plan",
                    json!(["diazepam_iv", "nicardipine_iv", "supportive_care", "icu", "renal_support"]),
                ))
                .unwrap();
            retry.now = retry.patients[0].ward_plan_due_at - 1;
            retry.advance(1, true);
            assert_eq!(retry.patients[0].settled_score, 45);
        }
        g.apply(&order("discharge", json!([]))).unwrap();
        assert_eq!(g.patients[0].report["breakdown"][0]["score"], expected);
        assert_eq!(g.patients[0].monitor["shouldDeteriorate"], expected < 43);
        if expected < 43 {
            // Force the return roll and verify this new encounter has an actionable restart.
            g.patients[0].monitor["returnRoll"] = json!(0.0);
            g.patients[0].monitor["deteriorationRatePerMin"] = json!(3.0);
            g.now += 5;
            g.tick_discharged(0, 5);
            assert_eq!(g.patients[0].returns, 1);
            assert!(g.patients[0].ward_plan_result.is_null());
            assert!(g.patients[0].outcome.is_empty());
            g.apply(&order("device", cases()[idx]["correctDeviceIds"].clone()))
                .unwrap();
            assert!(g.patients[0].stabilized);
            g.apply(&order("admit", json!([]))).unwrap();
            g.apply(&order(
                "ward_plan",
                json!(["diazepam_iv", "nicardipine_iv", "supportive_care", "icu", "renal_support"]),
            ))
            .unwrap();
            g.now = g.patients[0].ward_plan_due_at - 1;
            g.advance(1, true);
            assert_eq!(g.patients[0].settled_score, 45);
        }
    }
}

#[test]
fn locked_requests_and_saves() {
    let mut g = Game::default();
    for (key, bad) in [
        ("mode", "sandbox"),
        ("difficulty", "invalid"),
        ("department", "unknown_department"),
    ] {
        let mut a = json!({"kind":"start","mode":"campaign","department":"psychiatry","difficulty":"easy","level":1});
        a[key] = bad.into();
        assert!(g.apply(&a).is_err());
        let mut save = serde_json::to_value(&g).unwrap();
        save[key] = bad.into();
        assert!(Game::load(&save.to_string()).is_err());
    }
}
#[test]
fn hard_and_hell_support_new_shifts_timing_and_save_reload() {
    let critical_case = cases().iter().position(|c| c["critical"] == true).unwrap();
    for (difficulty, cap, countdown, exam_minutes, factor) in
        [("hard", 2, 55, 22, 1.1), ("hell", 5, 40, 25, 1.25)]
    {
        let mut g = Game::default();
        g.settings["hintsEnabled"] = false.into();
        for mode in ["campaign", "endless"] {
            g.apply(&json!({"kind":"start","department":"psychiatry","mode":mode,"difficulty":difficulty,"level":1})).unwrap();
            assert_eq!(g.patients.len(), 3);
            assert_eq!(
                g.options(&g.patients[0])["diagnosis"]
                    .as_array()
                    .unwrap()
                    .len(),
                5
            );
            assert_eq!(g.minutes(5), 10);
            assert_eq!(g.minutes(20), 25);
            assert_eq!(g.minutes(30), if difficulty == "hard" { 35 } else { 40 });
            assert_eq!(g.exam_minutes(25), exam_minutes);
            assert_eq!(g.multiplier(), factor);
            g.used_hints = true;
            assert_eq!(g.multiplier(), factor * 0.80);
            g.critical_enabled = true;
            g.patients.clear();
            for _ in 0..5 {
                g.spawn(critical_case);
            }
            assert_eq!(g.patients.iter().filter(|p| p.critical).count(), cap);
            assert!(g
                .patients
                .iter()
                .filter(|p| p.critical)
                .all(|p| p.countdown == countdown));
            g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
            assert_eq!(g.difficulty, difficulty);
            assert_eq!(g.patients.iter().filter(|p| p.critical).count(), cap);
            // A new deterioration cycle is measured in baseline units, not scaled a second time.
            g.patients[0].deterioration = 1.;
            g.advance(5, false); // 10 actual minutes: reset at minute one, then consume nine.
            let rate = if difficulty == "hard" { 1.5 } else { 2. };
            assert_eq!(g.patients[0].deterioration, 35. - 9. * rate);
            g.advance(5, false); // Hell crosses a second threshold at minute 19.
            assert_eq!(g.patients[0].deterioration, if difficulty == "hard" { 6.5 } else { 33. });
        }
    }
}

#[test]
fn settled_prescription_snapshot_survives_order_clear_and_discharge() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        ..Game::default()
    };
    g.spawn(0);
    g.apply(&json!({"kind":"diagnosis","i":0,"choices":["anxiety"]}))
        .unwrap();
    g.apply(&json!({"kind":"drug","i":0,"choices":["buspirone"]}))
        .unwrap();
    g.apply(&json!({"kind":"device","i":0,"choices":["bp_monitor"]}))
        .unwrap();
    assert_eq!(g.patients[0].outcome, "improved");
    assert!(g.patients[0].drugs.is_empty());
    assert_eq!(g.patients[0].settled_drugs, vec!["buspirone"]);
    assert_eq!(g.patients[0].settled_devices, vec!["bp_monitor"]);
    assert_eq!(g.patients[0].settled_score, 35);
    g.apply(&json!({"kind":"discharge","i":0})).unwrap();
    assert_eq!(g.patients[0].report["finalDrugs"], json!(["buspirone"]));
    assert_eq!(g.patients[0].report["finalDevices"], json!(["bp_monitor"]));
}

#[test]
fn recent_cases_deduplicate_across_shifts() {
    let mut g = Game::default();
    g.start_shift();
    let first_shift_cases: Vec<usize> = g.patients.iter().map(|p| p.case).collect();
    assert_eq!(g.recent_cases.len(), first_shift_cases.len());
    g.level = 2;
    g.start_shift();
    for p in &g.patients {
        assert!(
            !first_shift_cases.contains(&p.case),
            "case {} repeated immediately across shift",
            p.case
        );
    }
}

#[test]
fn endless_mode_advances_past_eight_shifts_without_touching_campaign_progress() {
    let mut g = Game::default();
    g.apply(&json!({
        "kind": "start",
        "mode": "endless",
        "department": "psychiatry",
        "difficulty": "normal",
        "level": 8
    }))
    .unwrap();
    assert_eq!(g.mode, "endless");
    assert_eq!(g.level, 8);
    g.finish(false);
    assert_eq!(g.endless_best, 8);
    assert_eq!(g.unlocked, 1);
    assert_eq!(g.progress, [0; 8]);
    g.apply(&json!({"kind": "next"})).unwrap();
    assert_eq!(g.level, 9);
    assert_eq!(g.phase, "game");
    let saved = serde_json::to_string(&g).unwrap();
    let restored = Game::load(&saved).unwrap();
    assert_eq!(
        (
            restored.mode.as_str(),
            restored.level,
            restored.endless_best
        ),
        ("endless", 9, 8)
    );
}

#[test]
fn full_roundtrip() {
    let mut g = Game::default();
    g.apply(&json!({"kind":"start","mode":"campaign","department":"psychiatry","difficulty":"normal","level":1})).unwrap();
    assert_eq!(g.patients.len(), 2);
    // 固定带额外报告的病例，黄春风仅有专项报告。
    g.patients.clear();
    g.spawn(108);
    let c = g.patients[0].data();
    let hit = c["exams"][0]["id"].clone();
    let miss = checks()
        .iter()
        .find(|e| {
            workup_results(c)[e["id"].as_str().unwrap()].is_string()
                && c["exams"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .all(|x| x["id"] != e["id"])
        })
        .unwrap();
    let expected_extra = &workup_results(c)[miss["id"].as_str().unwrap()];
    g.apply(&json!({"kind":"exam","i":0,"choices":[hit,miss["id"]]}))
        .unwrap();
    let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert_eq!(g.patients[0].pending_exams.len(), 2);
    g.advance(30, true);
    let result = |id: &V| &g.patients[0].exams.iter().find(|e| &e["id"] == id).unwrap()["result"];
    assert_eq!(result(&hit), &c["exams"][0]["result"]);
    assert_eq!(result(&miss["id"]), expected_extra);
}

#[test]
fn collection_keeps_diagnosed_variants() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        ..Game::default()
    };
    for i in 0..2 {
        g.spawn(0);
        g.apply(&json!({"kind":"diagnosis","i":i,"choices":["anxiety"]}))
            .unwrap();
    }
    let g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert_eq!(
        g.view()["variants"]["0"],
        json!(["psy_anxiety_01", "psy_anxiety_01__v1"])
    );
    assert_eq!(g.collection, vec![0]);
}

#[test]
fn case_age_is_consistent_with_record() {
    let mut g = Game::default();
    for (i, c) in cases().iter().enumerate() {
        g.spawn(i);
        let age = g.patients[i].age;
        if let Some((prefix, _)) = c["medicalRecord"].as_str().unwrap().split_once('岁') {
            if let Ok(n) = prefix.trim_start_matches("患者").parse::<i32>() {
                assert_eq!(age, n, "{}", c["id"]);
            }
        }
    }
}

#[test]
fn overtime_waits_for_last_surgery_to_complete_before_handoff() {
    let mut g = Game {
        phase: "game".into(),
        now: 1020,
        end: 1020,
        overtime: true,
        critical_enabled: true,
        ..Game::default()
    };
    g.spawn(1);
    g.apply(&json!({"kind":"surgery","i":0,"choices":["burr_hole_drainage"]}))
        .unwrap();
    assert_eq!(g.phase, "game");
    assert_eq!(g.stats.wrong_surgeries, 0);
    assert!(g.patients[0].surgery_until > g.now);
    assert!(g.patients[0].surgery_history.is_empty());
    let remaining = g.patients[0].surgery_until - g.now;
    g.advance(remaining, false);
    assert_eq!(g.phase, "game");
    assert_eq!(g.stats.wrong_surgeries, 1);
    assert_eq!(g.patients[0].surgery_history.len(), 1);
    assert_eq!(g.patients[0].surgery_history[0]["earlyAtHandoff"], false);
    assert!(!g.patients[0].surgery_preparing);
    assert_eq!(g.unlocked, 1);
    // Retain the original overtime handoff and campaign-unlock coverage:
    // settle at the cap, not while the operation is still underway.
    g.advance(60, false);
    assert_eq!((g.phase.as_str(), g.now, g.unlocked), ("handoff", 1080, 2));
    assert_eq!(g.stats.wrong_surgeries, 1);
}

#[test]
fn preoperative_preparation_is_preserved_when_shift_ends_before_it_completes() {
    let mut g = Game {
        phase: "game".into(),
        now: 1015,
        end: 1020,
        critical_enabled: true,
        ..Game::default()
    };
    g.spawn(1);

    g.apply(&json!({"kind":"surgery","i":0,"choices":["burr_hole_drainage"]}))
        .unwrap();

    assert_eq!(g.phase, "handoff");
    assert_eq!(g.now, 1020);
    let remaining = g.patients[0].surgery_until;
    assert!(remaining > 0);
    assert!(g.patients[0].surgery_preparing);
    assert_eq!(g.patients[0].surgery_id, "burr_hole_drainage");
    assert!(g.patients[0].surgery_history.is_empty());
    assert_eq!(g.stats.wrong_surgeries, 0);
    assert_eq!(g.stats.redundant_surgeries, 0);
    g.continue_shift();
    assert_eq!(g.patients[0].surgery_until, g.now + remaining);
    assert!(g.patients[0].surgery_preparing);
}

#[test]
fn critical_transition_starts_countdown_at_its_actual_timeline_minute() {
    let case = all_cases()
        .iter()
        .position(|c| c["department"] != "psychiatry" && c["canBecomeCritical"] == true && c["critical"] != true)
        .expect("a non-critical progressive case is required");
    let department = all_cases()[case]["department"].as_str().unwrap();
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 600,
        department: department.into(),
        critical_enabled: true,
        next_arrival: 2000,
        ..Game::default()
    };
    g.spawn(case);
    g.spawn(case);
    let exam_id = checks_for(&g.department)[0]["id"].as_str().unwrap().to_owned();
    for (i, patient) in g.patients.iter_mut().enumerate() {
        patient.critical = false;
        patient.stabilized = false;
        patient.prevented = false;
        patient.progression = 5.0;
        patient.countdown = 0;
        if i == 0 {
            patient.pending_exams.push(PendingExam {
                id: exam_id.clone(),
                due_at: 555,
            });
        }
    }

    g.advance(10, true);

    assert_eq!(g.now, 490);
    assert!(g.patients.iter().all(|p| p.critical));
    assert!(g.patients.iter().all(|p| p.countdown == 65),
        "the 5 minutes before becoming critical must not consume the 70-minute countdown");

    g.advance(70, true);

    assert_eq!(g.phase, "fail");
    assert_eq!(g.now, 555, "both deaths should be resolved at the exact deadline");
    assert_eq!(g.stats.deaths, 2);
    assert!(g.patients[0].exams.is_empty(),
        "the same-minute exam must not settle after the patient dies");
    assert!(g.patients[0].pending_exams.is_empty());
}

#[test]
fn patient_progression_is_applied_before_same_minute_exam_settlement() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        critical_enabled: true,
        ..Game::default()
    };
    g.spawn(1);
    let exam_id = checks_for(&g.department)[0]["id"].as_str().unwrap().to_owned();
    let patient = &mut g.patients[0];
    // Match the real state while a patient has outstanding test results.
    patient.status = "examining".into();
    patient.critical = true;
    patient.stabilized = false;
    patient.countdown = 5;
    patient.pending_exams.push(PendingExam { id: exam_id, due_at: 485 });

    g.advance(10, true);

    assert_eq!(g.patients[0].status, "deceased");
    assert_eq!(g.stats.deaths, 1);
    assert!(g.patients[0].exams.is_empty(), "an exam must not settle after the patient has died");
    assert!(g.patients[0].pending_exams.is_empty());
}

#[test]
fn failure_at_an_event_boundary_prevents_same_minute_settlements() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        critical_enabled: true,
        ..Game::default()
    };
    for _ in 0..3 {
        g.spawn(1);
    }
    for patient in &mut g.patients[..2] {
        patient.critical = true;
        patient.stabilized = false;
        patient.countdown = 5;
    }
    let third = &mut g.patients[2];
    third.surgery_until = 485;
    third.surgery_id = all_surgeries()[0]["id"].as_str().unwrap().to_owned();
    third.surgery_done = true;

    g.advance(10, true);

    assert_eq!(g.phase, "fail");
    assert_eq!(g.now, 485, "failure should be recorded at the actual death boundary");
    assert_eq!(g.stats.deaths, 2);
    assert_eq!(g.stats.redundant_surgeries, 0);
    assert!(g.patients[2].surgery_history.is_empty());
}

#[test]
fn critical_countdown_resumes_after_surgery_completion_in_the_same_advance() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        critical_enabled: true,
        ..Game::default()
    };
    g.spawn(1);
    let patient = &mut g.patients[0];
    patient.critical = true;
    patient.stabilized = false;
    patient.countdown = 5;
    patient.surgery_until = 500;
    patient.surgery_id = all_surgeries()[0]["id"].as_str().unwrap().to_owned();
    patient.surgery_done = true;

    g.advance(30, true);

    assert_eq!(g.patients[0].status, "deceased");
    assert_eq!(g.stats.deaths, 1);
}

#[test]
fn critical_patient_can_die_during_preoperative_preparation() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        critical_enabled: true,
        ..Game::default()
    };
    g.spawn(1);
    g.patients[0].critical = true;
    g.patients[0].stabilized = false;
    g.patients[0].countdown = 5;
    g.patients[0].deterioration = 100.0;

    g.apply(&json!({"kind":"surgery","i":0,"choices":["burr_hole_drainage"]}))
        .unwrap();

    assert_eq!(g.patients[0].status, "deceased");
    assert_eq!(g.stats.deaths, 1);
    assert_eq!(g.patients[0].surgery_until, 0);
    assert!(!g.patients[0].surgery_preparing);
    assert!(g.patients[0].surgery_id.is_empty());
    assert!(g.patients[0].surgery_history.is_empty());
}

#[test]
fn easy_never_turns_critical_even_on_the_last_night() {
    let mut g = Game {
        difficulty: "easy".into(),
        level: 8,
        unlocked: 8,
        ..Game::default()
    };
    g.start_shift();
    assert_eq!(g.patients.len(), 3);
    assert!(g.patients.iter().all(|p| !p.critical && p.countdown == 0));
    assert!(g
        .patients
        .iter()
        .skip(1)
        .all(|p| p.data()["critical"] != true));
    g.spawn(45);
    for _ in 0..15 {
        g.advance(60, true);
        assert!(g.patients.iter().all(|p| !p.critical && p.countdown == 0));
    }
    assert_eq!(g.stats.deaths, 0);
}
#[test]
fn prescriptions_include_the_entire_psychiatry_catalog_once() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        ..Game::default()
    };
    g.spawn(0);
    assert_eq!(g.options(&g.patients[0])["drug"], json!([]));
    g.apply(&json!({"kind":"diagnosis","i":0,"choices":["anxiety"]}))
        .unwrap();
    let options = g.options(&g.patients[0]);
    let rows = options["drug"].as_array().unwrap();
    for d in drugs() {
        assert_eq!(
            rows.iter().filter(|r| r["id"] == d["id"]).count(),
            1,
            "{}",
            d["id"]
        );
    }
    assert!(rows[0]["common"] == true);
    let other = rows.iter().find(|r| r["id"] == "donepezil").unwrap();
    g.apply(&json!({"kind":"drug","i":0,"choices":[other["id"]]}))
        .unwrap();
    // 该病历需要联合仪器，原版在两个医嘱均确认之后判定。
    assert!(g.patients[0].drugs_confirmed);
    g.apply(&json!({"kind":"device","i":0,"choices":["bp_monitor"]}))
        .unwrap();
    assert_eq!(g.stats.wrong_treatments, 1);
    assert_eq!(g.stats.correct_treatments, 0);
    assert!(g.patients[0].first_wrong_tx_forgiven);
    assert_eq!(g.patients[0].outcome, "partial");
    assert!(g
        .apply(&json!({"kind":"drug","i":0,"choices":["nonexistent-drug"]}))
        .is_err());
}

#[test]
fn one_critical_slot_includes_waiting_surgery_followup_and_return() {
    for (difficulty, enabled) in [("normal", true), ("normal", false), ("easy", true)] {
        let mut g = Game {
            difficulty: difficulty.into(),
            critical_enabled: enabled,
            phase: "game".into(),
            now: 480,
            end: 1020,
            ..Game::default()
        };
        g.spawn(1);
        let allowed = enabled && difficulty == "normal";
        assert_eq!(g.patients[0].critical, allowed);
        g.patients[0].stabilized = true;
        g.patients[0].surgery_until = 600;
        g.spawn(45);
        g.patients[1].progression = 1.;
        g.spawn(0);
        g.patients[2].status = "discharged".into();
        g.patients[2].slot.clear();
        g.patients[2].severity = 5;
        g.patients[2].followup = 485;
        g.spawn(0);
        let p = &mut g.patients[3];
        p.status = "discharged".into();
        p.slot.clear();
        p.monitor = json!({"active":true,"dischargedAt":480,"windowMinutes":5,
        "baselineComplexity":-88,"currentComplexity":-88,
        "baselineSeverityTier":4,"currentSeverityTier":4,
        "shouldDeteriorate":true,"deteriorationRatePerMin":4,
        "returnProbability":0.5,"returnRoll":0.0});
        g.advance(5, false);
        assert_eq!(g.stats.returns, 1);
        assert_eq!(g.patients.len(), 5);
        assert!(g.patients[1..]
            .iter()
            .all(|p| !p.critical && p.countdown == 0));
        g.patients[0].status = "waiting".into();
        g.patients[0].slot.clear();
        g.patients[0].surgery_until = 0;
        g.advance(5, false);
        assert!(!g.patients[1].critical);
    }
}

#[test]
fn old_saves_cannot_restore_two_critical_patients() {
    let mut g = Game {
        phase: "game".into(),
        critical_enabled: true,
        ..Game::default()
    };
    g.spawn(1);
    g.spawn(4);
    g.patients[1].critical = true;
    g.patients[1].countdown = 70;
    for (difficulty, expected) in [("easy", 0), ("normal", 1)] {
        g.difficulty = difficulty.into();
        let restored = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        assert_eq!(
            restored.patients.iter().filter(|p| p.critical).count(),
            expected
        );
        assert!(restored
            .patients
            .iter()
            .all(|p| p.critical || p.countdown == 0));
    }
}

#[test]
fn shift_critical_limits_across_day_and_night() {
    for difficulty in ["easy", "normal"] {
        let mut seen = 0;
        for n in 0..1000 {
            let mut g = Game {
                difficulty: difficulty.into(),
                level: n % 8 + 1,
                unlocked: 8,
                ..Game::default()
            };
            g.start_shift();
            let mut peak = 0;
            while g.phase == "game" {
                let count = g
                    .patients
                    .iter()
                    .filter(|p| p.critical && matches!(p.status.as_str(), "active" | "waiting"))
                    .count();
                peak = peak.max(count);
                assert!(count <= usize::from(!g.easy() && g.critical_enabled));
                // 用固定步长推进，让可能恶化的病例达到阈值，不依赖玩家治疗选择。
                g.advance(15, false);
            }
            if g.easy() {
                assert!(g.patients.iter().all(|p| !p.critical));
            }
            if peak > 0 {
                seen += 1;
            }
        }
        eprintln!("{difficulty}: {seen} / 1000 shifts had a critical patient");
    }
}

#[test]
fn later_line_switch_requires_case_evidence_and_only_one_alternative_scores() {
    let case = cases()
        .iter()
        .position(|c| c["id"] == "ext_psychiatry_9694f079")
        .unwrap();
    for (choices, physical, credited, extras, wrong, expect_synergy) in [
        (vec!["quetiapine"], false, 1, 0, 0, false),
        (vec!["quetiapine"], true, 1, 0, 0, false),
        (vec!["olanzapine"], true, 1, 0, 0, false),
        (vec!["quetiapine", "olanzapine"], true, 1, 0, 0, true),
        (vec!["clozapine"], true, 0, 0, 1, false),
    ] {
        let mut g = Game {
            phase: "game".into(),
            now: 480,
            end: 1020,
            ..Game::default()
        };
        g.spawn(case);
        g.apply(&json!({"kind":"diagnosis","i":0,"choices":["schizophrenia"]}))
            .unwrap();
        if physical {
            g.apply(&json!({"kind":"physical","i":0})).unwrap();
        }
        g.apply(&json!({"kind":"drug","i":0,"choices":choices}))
            .unwrap();
        assert_eq!(
            g.stats.correct_treatments, credited,
            "{choices:?}, physical: {physical}"
        );
        assert_eq!(g.stats.extras, extras);
        assert_eq!(g.stats.wrong_treatments, wrong);
        if credited == 1 {
            g.apply(&json!({"kind":"discharge","i":0})).unwrap();
            let report = g.patients[0].report.to_string();
            assert!(report.contains(if expect_synergy {
                "含有效协同用药"
            } else {
                "治疗完整正确"
            }));
        }
    }
}

#[test]
fn helpful_extra_drugs_add_bonus_without_penalty_while_unrelated_drugs_penalize() {
    let run = |drugs: &[&str]| {
        let mut g = Game {
            phase: "game".into(),
            now: 480,
            end: 1020,
            ..Game::default()
        };
        g.spawn(0); // psy_anxiety_01
        g.apply(&json!({"kind":"diagnosis","i":0,"choices":["anxiety"]}))
            .unwrap();
        g.apply(&json!({"kind":"drug","i":0,"choices":drugs}))
            .unwrap();
        g.apply(&json!({"kind":"device","i":0,"choices":["bp_monitor"]}))
            .unwrap();
        assert_eq!(g.patients[0].outcome, "improved", "{drugs:?}");
        let extras = g.patients[0].extras;
        let helpful = g.patients[0].helpful_extras;
        let coins = g.coins;
        g.apply(&json!({"kind":"discharge","i":0})).unwrap();
        let total = g.patients[0].report["totalScore"].as_i64().unwrap();
        let text = g.patients[0].report.to_string();
        (total, extras, helpful, coins, text)
    };

    let (base_total, base_extras, base_helpful, base_coins, _) = run(&["buspirone"]);
    assert_eq!((base_extras, base_helpful), (0, 0));

    let (help_total, help_extras, help_helpful, help_coins, help_text) =
        run(&["buspirone", "hydroxyzine"]);
    assert_eq!((help_extras, help_helpful), (0, 1));
    assert_eq!(help_total, base_total + 2);
    assert!(help_coins >= base_coins);
    assert!(help_text.contains("含有效辅助加分"), "{help_text}");

    let (bad_total, bad_extras, bad_helpful, bad_coins, bad_text) =
        run(&["buspirone", "bupropion"]);
    assert_eq!((bad_extras, bad_helpful), (1, 0));
    assert_eq!((base_total, bad_total), (67, 63));
    assert!(bad_coins < base_coins);
    assert!(bad_text.contains("含多余用药"), "{bad_text}");
}

#[test]
fn all_case_alternatives_are_valid_and_scored_by_tier() {
    let known: std::collections::HashSet<&str> =
        drugs().iter().filter_map(|d| d["id"].as_str()).collect();
    let mut with_alternatives = 0;
    for (idx, c) in cases().iter().enumerate() {
        let decoys = ids(c, "decoyDrugIds");
        let eff = ids(c, "effectiveDrugIds");
        let sec = ids(c, "secondaryDrugIds");
        for id in eff.iter().chain(&sec) {
            assert!(
                known.contains(id.as_str()),
                "unknown drug {id} in {}",
                c["id"]
            );
            assert!(!decoys.contains(id), "decoy conflict {id} in {}", c["id"]);
        }
        let has_alt = !eff.is_empty()
            || !sec.is_empty()
            || c["effectiveRegimens"]
                .as_array()
                .is_some_and(|a| !a.is_empty());
        if has_alt {
            with_alternatives += 1;
        }
        // 逐例实际走 Game::apply 验证非一线/次选药均可触发得分。
        let try_plan = |choices: Vec<String>, expected_tx: i32| {
            let mut g = Game {
                phase: "game".into(),
                now: 480,
                end: 1020,
                ..Game::default()
            };
            g.spawn(idx);
            g.apply(&json!({"kind":"diagnosis","i":0,"choices":[c["correctDiagnosisId"]]}))
                .unwrap();
            if regimens::requires_review(c) {
                g.apply(&care_action("interview", json!([]))).unwrap();
                g.apply(&care_action("physical", json!([]))).unwrap();
            }
            if c["id"] == "ext_psychiatry_9694f079" {
                g.apply(&json!({"kind":"physical","i":0})).unwrap();
            }
            g.apply(&json!({"kind":"drug","i":0,"choices":choices}))
                .unwrap();
            if !ids(c, "correctDeviceIds").is_empty() {
                g.apply(&json!({"kind":"device","i":0,"choices":c["correctDeviceIds"]}))
                    .unwrap();
            }
            assert_eq!(g.patients[0].outcome, "improved", "{}", c["id"]);
            let expected_coins = 15 + 29 + if g.patients[0].physical { 10 } else { 0 };
            assert_eq!(g.coins, expected_coins, "{}", c["id"]);
            g.patients[0].slot = "op-01".into();
            g.apply(&json!({"kind":"discharge","i":0})).unwrap();
            assert_eq!(
                g.patients[0].report["breakdown"][0]["score"], expected_tx,
                "{}",
                c["id"]
            );
        };
        if let Some(d) = eff.first() {
            try_plan(vec![d.clone()], 45);
        }
        if let Some(d) = sec.first() {
            try_plan(vec![d.clone()], 35);
        }
    }
    assert_eq!(with_alternatives, 136);

    // 病例 0（焦虑障碍）：effective（escitalopram）与一线同分 45；secondary（buspirone）低 10 分 = 35。
    for (drug, expected_tx, expected_tier) in [
        ("escitalopram", 45, "effective"),
        ("buspirone", 35, "secondary"),
    ] {
        let mut g = Game {
            phase: "game".into(),
            now: 480,
            end: 1020,
            ..Game::default()
        };
        g.spawn(0);
        g.apply(&json!({"kind":"diagnosis","i":0,"choices":["anxiety"]}))
            .unwrap();
        g.apply(&json!({"kind":"drug","i":0,"choices":[drug]}))
            .unwrap();
        g.apply(&json!({"kind":"device","i":0,"choices":["bp_monitor"]}))
            .unwrap();
        assert_eq!(g.patients[0].outcome, "improved");
        assert_eq!(g.patients[0].treatment_tier, expected_tier);
        g.apply(&json!({"kind":"discharge","i":0})).unwrap();
        assert_eq!(g.patients[0].report["breakdown"][0]["score"], expected_tx);
    }

    // 禁忌/不可用药物统一按治疗有误/病情加重扣分
    for (idx, dx, drug) in [
        (5, "bipolar_mania", "sertraline"),
        (87, "severe_depression", "amitriptyline"),
        (42, "dx_d022_0", "bupropion"),
    ] {
        let mut g = Game {
            phase: "game".into(),
            now: 480,
            end: 1020,
            ..Game::default()
        };
        g.spawn(idx);
        g.apply(&json!({"kind":"diagnosis","i":0,"choices":[dx]}))
            .unwrap();
        g.apply(&json!({"kind":"drug","i":0,"choices":[drug]}))
            .unwrap();
        assert!(g.patients[0].first_wrong_tx_forgiven);
        assert_eq!(g.patients[0].outcome, "partial");
        assert_eq!(g.stats.wrong_treatments, 1);
    }
}

#[test]
fn concurrent_exam_and_rescue_overtime_settle_independently() {
    // 场景 1：检查返诊患者先离院，不中断仍在进行的危重抢救。
    let mut g = Game {
        phase: "game".into(),
        now: 1015,
        end: 1020,
        critical_enabled: true,
        next_arrival: 2000,
        ..Game::default()
    };
    g.spawn(0); // 在检患者
    g.spawn(1); // 危重患者
    g.patients[1].countdown = 120;
    g.apply(&json!({"kind":"exam","i":0,"choices":["tsh"]}))
        .unwrap();
    g.advance(5, false); // 到达 1020，同时触发 exam_overtime 与 overtime
    assert!(g.exam_overtime && g.overtime);
    let before = g.patients[1].countdown;
    g.apply(&json!({"kind":"standby","minutes":15})).unwrap();
    assert_eq!(g.now, 1035);
    assert_eq!(g.patients[1].countdown, before - 15);

    // 检查完成后患者 0 返回并离院，此时不应提前交班，因患者 1 仍在抢救
    g.advance(20, false);
    assert_eq!(g.patients[0].status, "active");
    g.apply(&json!({"kind":"discharge","i":0})).unwrap();
    assert!(!g.exam_overtime);
    assert!(g.overtime);
    assert_eq!(g.phase, "game");

    // 场景 2：抢救到达 60 分钟上限结算，但不踢走仍在续诊的检查患者
    let mut g = Game {
        phase: "game".into(),
        now: 1015,
        end: 1020,
        critical_enabled: true,
        next_arrival: 2000,
        ..Game::default()
    };
    g.spawn(0);
    g.spawn(1);
    g.patients[1].countdown = 200;
    g.apply(&json!({"kind":"exam","i":0,"choices":["tsh"]}))
        .unwrap();
    g.advance(5, false);
    g.apply(&json!({"kind":"standby","minutes":60})).unwrap(); // 到 1080 结算抢救加班
    assert!(!g.overtime);
    assert!(g.overtime_settled);
    assert_eq!(g.stats.unstable_prognosis, 1);
    assert!(g.exam_overtime);
    assert_eq!(g.phase, "game");
    // 抢救结算后纯检查延时允许待命
    assert!(g.apply(&json!({"kind":"standby","minutes":15})).is_ok());
    // 检查患者离院后正常交班
    g.apply(&json!({"kind":"discharge","i":0})).unwrap();
    assert_eq!(g.phase, "handoff");
}

#[test]
fn rescue_overtime_standby_respects_countdown_and_cap() {
    for minutes in [15, 30, 60] {
        let mut g = Game {
            phase: "game".into(),
            now: 1015,
            end: 1020,
            critical_enabled: true,
            next_arrival: 2000,
            ..Game::default()
        };
        g.spawn(1);
        g.patients[0].countdown = 200;
        g.advance(5, false);
        assert!(g.overtime);
        let before = g.patients[0].countdown;
        g.apply(&json!({"kind":"standby","minutes":minutes})).unwrap();
        assert_eq!(g.now, 1020 + minutes);
        assert_eq!(g.patients[0].countdown, before - minutes);
        assert_eq!(g.patients.len(), 1);
        if minutes < 60 {
            assert!(g.overtime);
            assert_eq!(g.phase, "game");
            g.apply(&json!({"kind":"standby","minutes":60})).unwrap();
            assert_eq!(g.now, 1080);
        }
        assert_eq!(g.phase, "handoff");
        assert_eq!(g.stats.unstable_prognosis, 1);
    }
}

#[test]
fn rescue_overtime_standby_does_not_pause_critical_death() {
    let mut g = Game {
        phase: "game".into(), now: 1015, end: 1020,
        critical_enabled: true, next_arrival: 2000, ..Game::default()
    };
    g.spawn(1);
    g.patients[0].countdown = 10;
    g.advance(5, false);
    assert!(g.overtime);
    g.apply(&json!({"kind":"standby","minutes":15})).unwrap();
    assert_eq!(g.patients[0].status, "deceased");
    assert_eq!(g.stats.deaths, 1);
    assert_eq!(g.phase, "handoff");
}

#[test]
fn smart_wait_respects_rescue_cap_during_concurrent_exam_overtime() {
    let mut g = Game {
        phase: "game".into(), now: 1015, end: 1020,
        critical_enabled: true, next_arrival: 2000, ..Game::default()
    };
    g.spawn(0);
    g.spawn(1);
    g.patients[1].countdown = 200;
    g.apply(&json!({"kind":"exam","i":0,"choices":["tsh"]})).unwrap();
    g.advance(5, false);
    assert!(g.exam_overtime && g.overtime);
    g.patients[0].pending_exams[0].due_at = 1200;
    let countdown_before = g.patients[1].countdown;
    g.apply(&json!({"kind":"standby_until_event"})).unwrap();
    assert_eq!(g.now, 1080);
    assert_eq!(g.patients[1].countdown, countdown_before - 60);
    assert!(!g.overtime);
    assert!(g.exam_overtime);
    assert_eq!(g.phase, "game");
}

#[test]
fn diagnosis_options_are_deterministically_shuffled() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        ..Game::default()
    };
    let mut not_first = 0;
    for i in 0..20 {
        g.spawn(i);
        let p = &g.patients[i];
        let a = g.options(p)["diagnosis"].as_array().unwrap().clone();
        let b = g.options(p)["diagnosis"].as_array().unwrap().clone();
        assert_eq!(a, b, "same patient must keep identical order");
        if a[0]["id"] != p.data()["correctDiagnosisId"] {
            not_first += 1;
        }
    }
    assert!(not_first > 0, "correct diagnosis must not always be first");
}

#[test]
fn changing_diagnosis_clears_pending_orders_and_wrong_dx_reduces_reward() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        ..Game::default()
    };
    g.spawn(0); // psy_anxiety_01，需要 bp_monitor
    g.apply(&json!({"kind":"diagnosis","i":0,"choices":["anxiety"]}))
        .unwrap();
    g.apply(&json!({"kind":"drug","i":0,"choices":["sertraline"]}))
        .unwrap();
    assert!(g.patients[0].drugs_confirmed);
    // 改诊断应清空未结算医嘱
    g.apply(&json!({"kind":"diagnosis","i":0,"choices":["hyperthyroid"]}))
        .unwrap();
    assert!(!g.patients[0].drugs_confirmed);
    assert!(g.patients[0].drugs.is_empty());

    // 在错误诊断下开出有效药 + 仪器：好转但奖励折减
    g.apply(&json!({"kind":"drug","i":0,"choices":["sertraline"]}))
        .unwrap();
    g.apply(&json!({"kind":"device","i":0,"choices":["bp_monitor"]}))
        .unwrap();
    assert_eq!(g.patients[0].outcome, "improved");
    assert!(g.patients[0].treated_wrong_dx);
    assert_eq!(g.stats.correct_treatments, 0);
    g.apply(&json!({"kind":"discharge","i":0})).unwrap();
    assert_eq!(g.patients[0].report["breakdown"][0]["score"], 30);
}

#[test]
fn partial_regimen_reports_incomplete_without_worsening() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        ..Game::default()
    };
    g.spawn(1); // psy_delirium_01，需要 ns_iv + ceftriaxone
    g.patients[0].critical = false;
    g.apply(&json!({"kind":"diagnosis","i":0,"choices":["delirium"]}))
        .unwrap();
    let before_complexity = g.patients[0].complexity;
    g.apply(&json!({"kind":"drug","i":0,"choices":["ns_iv"]}))
        .unwrap();
    g.apply(
        &json!({"kind":"device","i":0,"choices":["monitor_multi","oxygen_therapy","glucometer"]}),
    )
    .unwrap();
    assert_eq!(g.patients[0].outcome, "partial");
    assert_eq!((g.coins, g.doctor.pending_diagnosis), (0, 15));
    assert!(g.notices.iter().any(|n| n.contains("核心对因药物")));
    assert_eq!(g.stats.wrong_treatments, 0);
    assert_eq!(g.patients[0].complexity, before_complexity);
}

#[test]
fn load_recovers_examining_patient_without_pending_exams() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        ..Game::default()
    };
    g.spawn(0);
    g.patients[0].status = "examining".into();
    g.patients[0].slot.clear();
    g.patients[0].pending_exams.clear();
    let restored = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert_eq!(restored.patients[0].status, "waiting");
    assert!(restored.patients[0].exam_returning);
}

#[test]
fn display_audio_language_settings_validate_and_backfill_old_saves() {
    let mut g = Game::default();
    // 旧存档缺少新增设置字段
    g.settings.as_object_mut().unwrap().remove("windowMode");
    g.settings.as_object_mut().unwrap().remove("resolution");
    g.settings.as_object_mut().unwrap().remove("language");
    g.settings.as_object_mut().unwrap().remove("masterVolume");
    let mut restored = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert_eq!(restored.settings["windowMode"], "windowed");
    assert_eq!(restored.settings["resolution"], "1280x850");
    assert_eq!(restored.settings["language"], "zh-CN");
    assert_eq!(restored.settings["masterVolume"], 100);

    // 合法值写入成功
    restored
        .apply(&json!({
            "kind": "settings",
            "settings": {
                "windowMode": "fullscreen",
                "resolution": "1920x1080",
                "language": "en",
                "masterVolume": 65
            }
        }))
        .unwrap();
    assert_eq!(restored.settings["windowMode"], "fullscreen");
    assert_eq!(restored.settings["resolution"], "1920x1080");
    assert_eq!(restored.settings["language"], "en");
    assert_eq!(restored.settings["masterVolume"], 65);

    // 非法值被白名单忽略
    restored
        .apply(&json!({
            "kind": "settings",
            "settings": {
                "windowMode": "invalid",
                "resolution": "9999x9999",
                "language": "fr"
            }
        }))
        .unwrap();
    assert_eq!(restored.settings["windowMode"], "fullscreen");
    assert_eq!(restored.settings["resolution"], "1920x1080");
    assert_eq!(restored.settings["language"], "en");
}

mod doctor {
    use super::*;

    fn shift() -> Game {
        let mut g = Game {
            phase: "game".into(),
            now: 480,
            end: 1020,
            next_arrival: 2000,
            ..Game::default()
        };
        g.spawn(0);
        // 旧版收支测试隔离士气倍率，倍率和累计小数由独立测试覆盖。
        g.doctor = serde_json::from_value(json!({"morale":45})).unwrap();
        g
    }
    fn act(g: &mut Game, kind: &str, choices: &[&str]) {
        g.apply(&json!({"kind":kind,"i":0,"choices":choices}))
            .unwrap();
    }
    fn coins(g: &Game) -> i64 {
        serde_json::to_value(g).unwrap()["coins"]
            .as_i64()
            .expect("余额")
    }
    #[test]
    fn streaks_cycle_independently_and_feedback_is_transient() {
        let mut g = shift();
        let fresh = g.patients[0].clone();
        for n in 1..=6 {
            g.patients[0] = fresh.clone();
            act(&mut g, "diagnosis", &["anxiety"]);
            assert_eq!((g.diag_streak, g.tx_streak), (n, n - 1));
            assert_eq!(g.last_feedback_events.len(), usize::from(n % 3 == 0));
            if n % 3 == 0 {
                assert_eq!(g.last_feedback_events[0]["track"], "diagnosis");
                assert_eq!(g.last_feedback_events[0]["count"], n);
            }
            act(&mut g, "drug", &["buspirone"]);
            assert!(g.last_feedback_events.is_empty());
            act(&mut g, "device", &["bp_monitor"]);
            assert_eq!((g.diag_streak, g.tx_streak), (n, n));
            if n % 3 == 0 {
                let event = &g.render_state(false)["feedback"][0];
                assert_eq!(event["track"], "treatment");
                assert_eq!(event["coinsDelta"], 20);
                assert_eq!(event["stressDelta"], -8);
                g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
                assert!(g.last_feedback_events.is_empty());
            }
        }
        let entries = &g.view()["doctor"]["entries"];
        let bonuses: Vec<_> = entries.as_array().unwrap().iter()
            .filter(|e| e["reason"].as_str().unwrap().starts_with("诊疗顺手")).collect();
        assert_eq!(bonuses.len(), 4);
        assert!(bonuses.iter().all(|e| e["delta"] == 20));
        act(&mut g, "diagnosis", &["hyperthyroid"]);
        assert_eq!((g.diag_streak, g.tx_streak), (0, 6));
        g.start_shift();
        assert_eq!((g.diag_streak, g.tx_streak), (0, 0));
    }

    #[test]
    fn first_error_protection_is_per_patient_and_survives_reload() {
        for difficulty in ["easy", "normal", "hard", "hell"] {
            let mut g = shift();
            g.difficulty = difficulty.into();
            act(&mut g, "diagnosis", &["anxiety"]);
            g.tx_streak = 2;
            for attempt in 0..2 {
                let protected = attempt == 0 && matches!(difficulty, "easy" | "normal");
                let before = g.coins;
                let severity = g.patients[0].severity;
                act(&mut g, "drug", &["methimazole"]);
                act(&mut g, "device", &["bp_monitor"]);
                assert_eq!(g.tx_streak, 0);
                assert_eq!(g.diag_streak, 1);
                assert_eq!(g.coins, before - if protected { 0 } else { 8 }.min(before));
                assert_eq!(g.patients[0].outcome == "worsened", !protected);
                if protected {
                    assert_eq!(g.patients[0].severity, severity);
                    assert!(g.notices.iter().any(|n| n.contains("首次调整提醒")));
                }
                g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
            }
        }
    }

    #[test]
    fn pre_feedback_save_keeps_progress_and_skill_prices() {
        let mut g = shift();
        g.coins = 700;
        g.skills.insight = 2;
        g.progress[0] = 3;
        let mut old = serde_json::to_value(g).unwrap();
        for key in ["diag_streak", "tx_streak"] {
            old.as_object_mut().unwrap().remove(key);
        }
        for key in ["diag_rewarded", "first_wrong_tx_forgiven"] {
            old["patients"][0].as_object_mut().unwrap().remove(key);
        }
        old["settings"].as_object_mut().unwrap().remove("plainLabGuide");
        let mut g = Game::load(&old.to_string()).unwrap();
        assert_eq!((g.coins, g.skills.insight, g.progress[0]), (700, 2, 3));
        assert_eq!(g.settings["plainLabGuide"], "auto");
        for value in ["on", "off", "invalid"] {
            g.apply(&json!({"kind":"settings","settings":{"plainLabGuide":value}})).unwrap();
        }
        assert_eq!(g.settings["plainLabGuide"], "off");
        let costs = &g.view()["skillCosts"];
        assert_eq!(costs["insight"], json!([60,140,240,600,720,840,960,1080,1200,1320]));
        assert_eq!(costs["proficiency"], costs["insight"]);
        assert_eq!(costs["intuition"], json!([60,140,240,600,720]));
    }

    #[test]
    fn recommended_results_once_and_old_save() {
        let mut g = shift();
        let mut old = serde_json::to_value(&g).unwrap();
        old.as_object_mut().unwrap().remove("coins");
        old.as_object_mut().unwrap().remove("doctor");
        g = Game::load(&old.to_string()).unwrap();
        act(&mut g, "exam", &["ecg", "tsh", "crp"]);
        assert_eq!(coins(&g), 0);
        g.advance(60, true);
        assert_eq!(coins(&g), 12);
        let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        act(&mut g, "exam", &["ecg"]);
        g.advance(60, true);
        assert_eq!(coins(&g), 12);
        g.finish(true);
        g.apply(&json!({"kind":"retry"})).unwrap();
        assert_eq!(coins(&g), 12);
        assert_eq!(g.view()["doctor"]["entries"], json!([]));
        g.apply(&json!({"kind":"start","mode":"campaign","department":"psychiatry","difficulty":"easy","level":1})).unwrap();
        assert_eq!(coins(&g), 12);
        g.apply(&json!({"kind":"reset"})).unwrap();
        assert_eq!(coins(&g), 0);
    }

    #[test]
    fn complete_plans_fund_first_skill_before_discharge() {
        for (drugs, total, discharge_bonus) in [
            (vec!["sertraline", "lorazepam"], 60, 15),
            (vec!["escitalopram"], 60, 15),
            (vec!["buspirone"], 60, 8),
        ] {
            let mut g = shift();
            act(&mut g, "physical", &[]);
            act(&mut g, "exam", &["ecg"]);
            g.advance(30, true);
            act(&mut g, "diagnosis", &["anxiety"]);
            act(&mut g, "drug", &drugs);
            assert_eq!((coins(&g), g.doctor.pending_diagnosis), (16, 15));
            act(&mut g, "device", &["bp_monitor"]);
            assert_eq!(coins(&g), total);
            assert_eq!(g.view()["doctor"]["entries"].as_array().unwrap().last().unwrap()["delta"], 9);
            let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
            assert!(g
                .apply(&json!({"kind":"drug","i":0,"choices":drugs}))
                .is_err());
            act(&mut g, "discharge", &[]);
            assert_eq!(coins(&g), total + discharge_bonus);
        }
    }

    #[test]
    fn deterioration_extra_orders_surgery_and_floor() {
        let mut g = shift();
        act(&mut g, "exam", &["ecg", "tsh", "glu", "cbc", "cmp"]);
        g.advance(60, true);
        act(&mut g, "diagnosis", &["anxiety"]);
        act(&mut g, "drug", &["methimazole"]);
        act(&mut g, "device", &["bp_monitor"]);
        assert!(g.patients[0].first_wrong_tx_forgiven);
        assert_eq!(g.patients[0].outcome, "partial");
        assert_eq!((coins(&g), g.doctor.pending_diagnosis), (30, 15));
        g.coins = 2;
        g.doctor.clear_ledger();
        act(&mut g, "drug", &["methimazole"]);
        act(&mut g, "device", &["bp_monitor"]);
        assert_eq!(coins(&g), 0);
        assert_eq!(
            g.view()["doctor"]["entries"]
                .as_array()
                .unwrap()
                .last()
                .unwrap()["delta"],
            -2
        );
        act(&mut g, "admit", &[]);
        // B3 randomizes device presentation; pick a genuinely non-recommended
        // device by identity instead of relying on its visual position.
        let correct_devices = ids(g.patients[0].data(), "correctDeviceIds");
        let extra = g.view()["options"][0]["device"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|row| row["id"].as_str())
            .find(|id| !correct_devices.iter().any(|correct| correct == id))
            .expect("fixture must offer a wrong device")
            .to_owned();
        act(&mut g, "drug", &["sertraline", "lorazepam", "bupropion"]);
        act(&mut g, "device", &["bp_monitor", &extra]);
        // 好转与有效用药奖励 20 + 9，额外无关药品和仪器各扣 3。
        assert_eq!(coins(&g), 23);
        act(&mut g, "surgery", &["burr_hole_drainage"]);
        g.finish(true);
        assert_eq!(coins(&g), 20);
        assert_eq!(g.view()["doctor"]["net"], 18);
    }

    #[test]
    fn followup_only_new_recommended_exams_pay() {
        let mut g = shift();
        for i in 0..=1 {
            for (kind, choices) in [
                (
                    "exam",
                    if i == 0 {
                        vec!["ecg"]
                    } else {
                        vec!["ecg", "tsh"]
                    },
                ),
                ("diagnosis", vec!["anxiety"]),
                ("drug", vec!["buspirone"]),
                ("device", vec!["bp_monitor"]),
            ] {
                g.apply(&json!({"kind":kind,"i":i,"choices":choices}))
                    .unwrap();
                if kind == "exam" {
                    g.advance(30, true);
                }
            }
            assert_eq!(g.patients[i].outcome, "improved");
            if i == 0 {
                assert_eq!(coins(&g), 50);
                act(&mut g, "discharge", &[]);
                g.patients[0].monitor = json!({"active":false});
                g.patients[0].followup = g.now + 5;
                g.advance(5, true);
                g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
            }
        }
        assert_eq!(coins(&g), 64);
    }

    #[test]
    fn incorrect_device_alone_and_multiple_wrong_drugs() {
        // Keep a natural randomized-name fixture and the name that reproduced
        // CI: the latter puts the valid monitor_multi alias first among IDs
        // other than bp_monitor. Neither an alias nor presentation order is an
        // indication of a wrong device.
        for fixed_name in [None, Some("错仪器回归12")] {
            let mut g = shift();
            if let Some(name) = fixed_name {
                g.patients[0].name = name.into();
            }
            g.coins = 30;
            act(&mut g, "diagnosis", &["anxiety"]);
            let c = g.patients[0].data();
            let required = ids(c, "correctDeviceIds");
            let accepted: std::collections::HashSet<String> = required.iter().cloned()
                .chain(required.iter().flat_map(|id| ids(&c["deviceAlternatives"], id)))
                .collect();
            assert_eq!(required, ["bp_monitor"]);
            assert!(accepted.contains("monitor_multi"));

            let view = g.view();
            let offered: Vec<_> = view["options"][0]["device"].as_array().unwrap()
                .iter().filter_map(|row| row["id"].as_str()).collect();
            let wrong_devices: Vec<_> = offered.iter().copied()
                .filter(|id| !accepted.contains(*id)).collect();
            assert!(!wrong_devices.is_empty(), "fixture must offer a genuinely wrong device");

            // Positive controls: both authored alternatives satisfy this one
            // monitoring slot and get the original reward, with the actual ID
            // preserved in the settled order.
            for id in &accepted {
                assert!(offered.contains(&id.as_str()));
                let mut correct = g.clone();
                act(&mut correct, "drug", &["buspirone"]);
                act(&mut correct, "device", &[id]);
                assert_eq!(coins(&correct), 74, "valid device {id}");
                assert_eq!(correct.patients[0].outcome, "improved");
                assert_eq!(correct.patients[0].settled_score, 35);
                assert_eq!(correct.patients[0].treatment_tier, "secondary");
                assert_eq!(correct.patients[0].settled_devices, [id.clone()]);
                assert_eq!(correct.stats.correct_treatments, 1);
            }

            // Each genuinely wrong offered device still follows the original
            // error path. Then the two wrong drugs retain the original fine.
            for extra in wrong_devices {
                let mut wrong = g.clone();
                act(&mut wrong, "drug", &["buspirone"]);
                act(&mut wrong, "device", &[extra]);
                assert_eq!((coins(&wrong), wrong.doctor.pending_diagnosis), (30, 15), "wrong device {extra}");
                assert_eq!(wrong.stats.correct_treatments, 0);
                assert_eq!(wrong.stats.wrong_treatments, 1);
                act(&mut wrong, "drug", &["nitroglycerin", "methimazole"]);
                act(&mut wrong, "device", &["bp_monitor"]);
                // 一次恶化扣 8，第二种方案外用药另扣 3。
                assert_eq!((coins(&wrong), wrong.doctor.pending_diagnosis), (19, 15), "wrong drugs after {extra}");
                assert_eq!(wrong.stats.wrong_treatments, 2);
            }
        }
    }

    #[test]
    fn booked_surgery_cannot_escape_charge_by_starting_over() {
        let mut g = shift();
        g.coins = 6;
        act(&mut g, "admit", &[]);
        act(&mut g, "surgery", &["burr_hole_drainage"]);
        assert!(g.patients[0].surgery_until > g.now);
        let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        g.apply(&json!({"kind":"start","mode":"campaign","department":"psychiatry","difficulty":"normal","level":1})).unwrap();
        assert_eq!(coins(&g), 3);
    }

    #[test]
    fn diagnosis_cost_once_per_submission() {
        let mut g = shift();
        let mut state = serde_json::to_value(&g.doctor).unwrap();
        assert!(g
            .apply(&json!({"kind":"diagnosis","i":0,"choices":[]}))
            .is_err());
        assert_eq!(serde_json::to_value(&g.doctor).unwrap(), state);
        for (index, id) in ["anxiety", "hyperthyroid", "anxiety", "anxiety"].into_iter().enumerate() {
            let now = g.now;
            act(&mut g, "diagnosis", &[id]);
            assert_eq!(g.now, now + 5);
            let next = serde_json::to_value(&g.doctor).unwrap();
            for key in ["energy", "focus", "morale"] {
                let cost = state[key].as_i64().unwrap() - next[key].as_i64().unwrap();
                if id == "anxiety" {
                    assert_eq!(cost, if key == "energy" || index > 0 { 0 } else { -2 });
                } else {
                    assert!((1..=3).contains(&cost), "{key} cost {cost}");
                }
            }
            let stress = next["stress"].as_i64().unwrap() - state["stress"].as_i64().unwrap();
            if id == "anxiety" {
                assert_eq!(stress, if index == 0 { -2 } else { 0 });
            } else {
                assert!((3..=5).contains(&stress));
            }
            state = next;
        }
        assert_eq!((g.coins, g.doctor.pending_diagnosis), (0, 15));
        assert_eq!(g.diag_streak, 0);
    }

    #[test]
    fn diagnosis_clamps_state_at_limits() {
        let mut g = shift();
        g.doctor = serde_json::from_value(json!({
            "stress":99, "energy":1, "focus":0, "morale":1
        }))
        .unwrap();
        act(&mut g, "diagnosis", &["hyperthyroid"]);
        let state = serde_json::to_value(&g.doctor).unwrap();
        assert_eq!(state["stress"], 100);
        for key in ["energy", "focus", "morale"] {
            assert_eq!(state[key], 0);
        }
    }

    #[test]
    fn workload_rest_and_save() {
        let mut g = shift();
        let start = g.view()["doctor"].clone();
        act(&mut g, "physical", &[]);
        let work = g.view()["doctor"].clone();
        assert!(work["stress"].as_i64().unwrap() > start["stress"].as_i64().unwrap());
        assert!(work["energy"].as_i64().unwrap() < start["energy"].as_i64().unwrap());
        assert!(work["focus"].as_i64().unwrap() < start["focus"].as_i64().unwrap());
        g.advance(15, true);
        assert!(g.view()["doctor"]["energy"].as_i64().unwrap() > work["energy"].as_i64().unwrap());
        act(&mut g, "diagnosis", &["anxiety"]);
        let morale = g.view()["doctor"]["morale"].as_i64().unwrap();
        act(&mut g, "drug", &["buspirone"]);
        act(&mut g, "device", &["bp_monitor"]);
        let saved = g.view()["doctor"].clone();
        assert_eq!(saved["morale"].as_i64().unwrap(), morale + 4);
        let g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        assert_eq!(g.view()["doctor"], saved);
    }
}

mod skills {
    use super::*;
    fn game() -> Game {
        let mut g = Game {
            phase: "game".into(),
            now: 480,
            end: 1020,
            next_arrival: 2000,
            coins: 600,
            ..Game::default()
        };
        g.spawn(0);
        g
    }
    fn set(g: &mut Game, key: &str, value: i32) {
        let mut d = serde_json::to_value(&g.doctor).unwrap();
        d[key] = value.into();
        g.doctor = serde_json::from_value(d).unwrap();
    }
    fn upgrade(g: &mut Game, skill: &str) {
        g.apply(&json!({"kind":"upgrade","skill":skill})).unwrap();
    }
    #[test]
    fn standby_rewards_use_morale_at_result_time() {
        let mut full = game();
        full.apply(&json!({"kind":"exam","i":0,"choices":["ecg","glu","cbc"]}))
            .unwrap();
        let mut split = full.clone();
        full.advance(30, true);
        split.advance(15, true);
        split.advance(15, true);
        assert_eq!(full.coins, 618);
        assert_eq!(full.coins, split.coins);
        assert_eq!(
            serde_json::to_value(full.doctor).unwrap(),
            serde_json::to_value(split.doctor).unwrap()
        );
    }

    #[test]
    fn rest_and_stress_failure_before_handoff() {
        let mut g = game();
        for key in ["stress", "energy", "focus", "morale"] {
            set(&mut g, key, 50);
        }
        g.apply(&json!({"kind":"standby","minutes":15})).unwrap();
        let d = g.view()["doctor"].clone();
        assert_eq!(
            [&d["stress"], &d["energy"], &d["focus"], &d["morale"]].map(|v| v.as_i64().unwrap()),
            [47, 53, 53, 53]
        );
        g.now = g.end - 5;
        set(&mut g, "stress", 99);
        g.apply(&json!({"kind":"diagnosis","i":0,"choices":["hyperthyroid"]}))
            .unwrap();
        assert_eq!(g.phase, "fail");
        assert_eq!(g.unlocked, 1);
        assert_eq!(g.view()["failureReason"], "stress");
        assert!(g.apply(&json!({"kind":"standby","minutes":30})).is_err());
        g.apply(&json!({"kind":"retry"})).unwrap();
        assert_eq!(g.view()["doctor"]["stress"], 10);
    }
    #[test]
    fn timing_preview_and_pending_are_consistent() {
        let mut g = game();
        let minutes = |g: &Game| {
            g.options(&g.patients[0])["exam"]
                .as_array()
                .unwrap()
                .iter()
                .find(|e| e["timeCost"] == 20)
                .unwrap()["minutes"]
                .as_i64()
                .unwrap()
        };
        for (energy, expected) in [
            (0, 24),
            (20, 22),
            (40, 20),
            (60, 18),
            (79, 18),
            (80, 16),
            (100, 16),
        ] {
            set(&mut g, "energy", energy);
            assert_eq!(minutes(&g), expected);
        }
        let id = checks().iter().find(|e| e["timeCost"] == 20).unwrap()["id"].clone();
        g.apply(&json!({"kind":"exam","i":0,"choices":[id]}))
            .unwrap();
        upgrade(&mut g, "proficiency");
        assert_eq!(minutes(&g), 16);
        assert_eq!(g.patients[0].pending_exams[0].due_at, 496);
        g.difficulty = "easy".into();
        assert_eq!(minutes(&g), 12);
        g.coins = 8000;
        for _ in 1..10 {
            upgrade(&mut g, "proficiency");
        }
        assert_eq!(minutes(&g), 9);
    }
    #[test]
    fn morale_scales_income_only() {
        for (morale, expected) in [(0, 8), (20, 9), (40, 10), (79, 10), (80, 12), (100, 12)] {
            let mut g = game();
            set(&mut g, "morale", morale);
            for _ in 0..5 {
                g.doctor.exam(&mut g.coins, 480, &g.patients[0], "检查");
            }
            assert_eq!(g.coins, 600 + 3 * expected);
            g.doctor.surgery(&mut g.coins, 480, &g.patients[0]);
            assert_eq!(g.coins, 597 + 3 * expected);
        }
    }
    #[test]
    fn discharge_settlement_bands_and_misdiagnosis_rules() {
        // 70–79 档：减分 + 压力 +6 + 不扣钱
        let mut g = game();
        g.coins = 100;
        let stress_before = g.view()["doctor"]["stress"].as_i64().unwrap();
        g.doctor
            .settle_discharge(&mut g.coins, 480, "甲", 75, 1, false, true);
        assert_eq!(g.coins, 100);
        assert_eq!(
            g.view()["doctor"]["stress"].as_i64().unwrap(),
            stress_before + 6
        );

        // 50–69 档：大量加压 (+14) + 按错误条目扣钱 (-8 * 2 = -16)
        let mut g = game();
        g.coins = 100;
        let stress_before = g.view()["doctor"]["stress"].as_i64().unwrap();
        g.doctor
            .settle_discharge(&mut g.coins, 480, "乙", 60, 2, false, false);
        assert_eq!(g.coins, 84);
        assert_eq!(
            g.view()["doctor"]["stress"].as_i64().unwrap(),
            stress_before + 14
        );

        // 误诊且治疗无效：压力 +18、扣 25
        let mut g = game();
        g.coins = 100;
        let stress_before = g.view()["doctor"]["stress"].as_i64().unwrap();
        g.doctor
            .settle_discharge(&mut g.coins, 480, "丙", 75, 0, true, false);
        assert_eq!(g.coins, 75);
        assert_eq!(
            g.view()["doctor"]["stress"].as_i64().unwrap(),
            stress_before + 6 + 18
        );

        // 误诊但治疗有效：压力 +6、扣 8（显著轻于无效）
        let mut g = game();
        g.coins = 100;
        let stress_before = g.view()["doctor"]["stress"].as_i64().unwrap();
        g.doctor
            .settle_discharge(&mut g.coins, 480, "丁", 75, 0, true, true);
        assert_eq!(g.coins, 92);
        assert_eq!(
            g.view()["doctor"]["stress"].as_i64().unwrap(),
            stress_before + 6 + 6
        );

        // >= 90 档：加钱 (+15 固定，不叠加高士气 1.2x 倍率) + 减压 (-4)
        let mut g = game();
        set(&mut g, "morale", 100);
        g.coins = 100;
        let stress_before = g.view()["doctor"]["stress"].as_i64().unwrap();
        g.doctor
            .settle_discharge(&mut g.coins, 480, "戊", 95, 0, false, true);
        assert_eq!(g.coins, 115);
        assert_eq!(
            g.view()["doctor"]["stress"].as_i64().unwrap(),
            stress_before - 4
        );
    }

    #[test]
    fn doctor_vitals_reset_every_seven_shifts_and_on_exhaustion() {
        let mut g = game();
        g.level = 1;
        g.start_shift();
        set(&mut g, "stress", 45);
        set(&mut g, "energy", 60);
        set(&mut g, "focus", 55);
        set(&mut g, "morale", 50);
        g.doctor
            .record(&mut g.coins, 480, "测试", "收支".into(), 10);

        // 同周第 2 班：保留四项数值，仅清空本班收支明细。
        g.level = 2;
        g.start_shift();
        let d2 = g.view()["doctor"].clone();
        assert_eq!(
            json!([d2["stress"], d2["energy"], d2["focus"], d2["morale"]]),
            json!([45, 60, 55, 50])
        );
        assert_eq!(d2["net"], 0);
        assert!(d2["entries"].as_array().unwrap().is_empty());

        // 同周第 7 班：仍保留。
        g.level = 7;
        g.start_shift();
        let d7 = g.view()["doctor"].clone();
        assert_eq!(d7["stress"], 45);

        // 新一周第 8 班：重置为默认值。
        g.level = 8;
        g.start_shift();
        let d8 = g.view()["doctor"].clone();
        assert_eq!(
            json!([d8["stress"], d8["energy"], d8["focus"], d8["morale"]]),
            json!([10, 100, 90, 75])
        );

        // 过劳失败（stress = 100）后同周重开：重置避免死循环。
        g.level = 3;
        set(&mut g, "stress", 100);
        g.start_shift();
        assert_eq!(g.view()["doctor"]["stress"], 10);
    }

    #[test]
    fn skills_persist_and_reject_invalid_spending() {
        let mut g = game();
        assert!(g.apply(&json!({"kind":"insight","i":0})).is_err());
        assert!(g.apply(&json!({"kind":"upgrade","skill":"fake"})).is_err());
        g.coins = 20000;
        for skill in ["insight", "intuition", "proficiency"] {
            for _ in 0..if skill == "intuition" { 5 } else { 10 } {
                upgrade(&mut g, skill);
            }
            assert!(g.apply(&json!({"kind":"upgrade","skill":skill})).is_err());
        }
        assert_eq!(g.coins, 3920);
        g.apply(&json!({"kind":"insight","i":0})).unwrap();
        assert!(g.apply(&json!({"kind":"insight","i":0})).is_err());
        let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        assert_eq!(g.view()["patients"][0]["insight"], 10);
        assert_eq!(g.view()["doctor"]["net"], -16080);
        g.start_shift();
        assert_eq!(g.view()["skills"]["proficiency"], 10);
        assert_eq!(g.view()["patients"][0]["insight"], 0);
        g.apply(&json!({"kind":"reset"})).unwrap();
        g.start_shift();
        assert!(g
            .apply(&json!({"kind":"upgrade","skill":"insight"}))
            .is_err());
        assert_eq!(g.coins, 0);
    }
    fn marked(opts: &V, kind: &str) -> Vec<String> {
        opts[kind]
            .as_array()
            .unwrap()
            .iter()
            .filter(|o| o["intuition"] == true)
            .map(|o| o["id"].as_str().unwrap().to_owned())
            .collect()
    }

    #[test]
    fn intuition_narrows_without_revealing_a_combination() {
        let mut g = game();
        g.settings["hintsEnabled"] = false.into();
        g.coins = 3000;
        g.patients[0].name = "王明".into();
        g.apply(&json!({"kind":"diagnosis","i":0,"choices":["anxiety"]}))
            .unwrap();
        let mut previous = g.options(&g.patients[0]);
        assert!(marked(&previous, "exam").is_empty());
        for level in 1..=5 {
            upgrade(&mut g, "intuition");
            let opts = g.options(&g.patients[0]);
            for kind in ["drug", "exam"] {
                let ids = marked(&opts, kind);
                assert_eq!(ids.len(), 7 - level);
                if level > 1 {
                    assert!(ids.iter().all(|id| marked(&previous, kind).contains(id)));
                }
                assert!(opts[kind]
                    .as_array()
                    .unwrap()
                    .iter()
                    .all(|o| o["hint"] == false));
            }
            assert_eq!(
                marked(&opts, "drug")
                    .iter()
                    .filter(|id| matches!(id.as_str(), "sertraline" | "lorazepam"))
                    .count(),
                1
            );
            for kind in ["diagnosis", "device", "surgery"] {
                assert!(marked(&opts, kind).is_empty());
            }
            assert!(!g.used_hints);
            previous = opts;
        }
        let mut restored = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        let opts = restored.options(&restored.patients[0]);
        assert_eq!(marked(&opts, "drug"), marked(&previous, "drug"));
        let exam = marked(&opts, "exam")
            .into_iter()
            .find(|id| is_recommended_exam(g.patients[0].data(), id))
            .unwrap();
        restored
            .apply(&json!({"kind":"exam","i":0,"choices":[exam]}))
            .unwrap();
        restored.advance(60, true);
        assert!(marked(&restored.options(&restored.patients[0]), "exam").is_empty());
    }

    #[test]
    fn max_intuition_never_marks_multiple_valid_answers_or_only_the_answer() {
        let mut g = game();
        g.skills.intuition = 5;
        let mut hits = [0; 2];
        for (case, c) in cases().iter().enumerate() {
            let p = Patient {
                case,
                physical: true,
                correct: Some(true),
                diagnosis: c["correctDiagnosisId"].as_str().unwrap().into(),
                status: "active".into(),
                name: "田文".into(),
                ..Patient::default()
            };
            let opts = g.options(&p);
            let plans = regimens::scored_plans(&p);
            for (i, kind) in ["exam", "drug"].iter().enumerate() {
                let selected = marked(&opts, kind);
                if selected.is_empty() {
                    continue;
                }
                hits[i] += 1;
                assert_eq!(selected.len(), 2);
                let useful = selected
                    .iter()
                    .filter(|id| {
                        if i == 0 {
                            is_recommended_exam(c, id)
                        } else {
                            plans.iter().any(|plan| plan.drugs.contains(id))
                        }
                    })
                    .count();
                assert_eq!(useful, 1, "{} {kind}", c["id"]);
            }
        }
        for count in hits {
            assert!(count > 0 && count < cases().len());
        }
    }
}

fn care_game(case: usize) -> Game {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        critical_enabled: true,
        next_arrival: 1000,
        ..Game::default()
    };
    g.spawn(case);
    g
}
fn care_action(kind: &str, choices: V) -> V {
    json!({"kind":kind,"i":0,"choices":choices})
}

#[test]
fn former_care_only_save_reuses_exactly_its_completed_monitoring() {
    let case = all_cases()
        .iter()
        .position(|c| c["id"] == "ext_general_internal_abx_diarrhea")
        .unwrap();
    let mut legacy = care_game(case);
    legacy.department = "general_internal".into();
    let patient = &mut legacy.patients[0];
    let c = patient.data();
    patient.diagnosis = c["correctDiagnosisId"].as_str().unwrap().into();
    patient.correct = Some(true);
    patient.outcome = "partial".into();
    patient.treatment_tier = "monitoring".into();
    patient.stabilized = true;
    patient.unstable = false;
    patient.settled_score = 25;
    patient.settled_devices = ids(c, "correctDeviceIds");
    let action = care_action("drug", c["correctDrugIds"].clone());
    let load = |g: &Game| Game::load(&serde_json::to_string(g).unwrap()).unwrap();

    let mut exact = load(&legacy);
    assert!(!exact.patients[0].devices_confirmed);
    assert_eq!(exact.patients[0].settled_score, 25);
    exact.apply(&action).unwrap();
    assert_eq!(exact.patients[0].settled_score, 45);
    assert_eq!(exact.patients[0].settled_devices, ids(c, "correctDeviceIds"));
    assert_eq!(exact.stats.correct_treatments, 1);
    assert!(exact.apply(&action).is_err());
    assert_eq!(exact.stats.correct_treatments, 1);

    let mut wrong = legacy.clone();
    wrong.patients[0].settled_devices = vec!["bp_monitor".into()];
    let mut wrong = load(&wrong);
    wrong.apply(&action).unwrap();
    assert!(wrong.patients[0].drugs_confirmed);
    assert!(!wrong.patients[0].devices_confirmed);
    assert_ne!(wrong.patients[0].outcome, "improved");
    wrong.apply(&care_action("device", c["correctDeviceIds"].clone())).unwrap();
    assert_eq!(wrong.patients[0].settled_score, 45);

    legacy.patients[0].outcome = "improved".into();
    legacy.patients[0].treatment_tier = "referral".into();
    legacy.patients[0].settled_score = 45;
    let mut completed = load(&legacy);
    let before = serde_json::to_value(&completed).unwrap();
    assert!(completed.apply(&action).is_err());
    assert_eq!(serde_json::to_value(&completed).unwrap(), before);
}

#[test]
fn ordinary_drug_availability_reports_the_current_blocker() {
    let index = all_cases().iter().position(|c| c["id"] == "psy_anxiety_01").unwrap();
    let mut g = care_game(index);
    let reason = |g: &Game| g.options(&g.patients[0])["treatment"]["drugBlockReason"].clone();
    assert_eq!(reason(&g), "prerequisites");
    assert!(g
        .apply(&care_action("drug", json!(["buspirone"])))
        .unwrap_err()
        .contains("开具诊断"));
    let dx = g.patients[0].data()["correctDiagnosisId"].clone();
    g.apply(&care_action("diagnosis", json!([dx]))).unwrap();
    assert!(reason(&g).is_null());
    assert_eq!(g.options(&g.patients[0])["treatment"]["canOrderDrug"], true);
    let prior_dx = std::mem::replace(&mut g.patients[0].diagnosis, "missing-in-catalog".into());
    assert_eq!(reason(&g), "no_options");
    g.patients[0].diagnosis = prior_dx;
    g.patients[0].surgery_until = g.now + 15;
    assert_eq!(reason(&g), "surgery");
    g.patients[0].surgery_until = 0;
    g.patients[0].status = "examining".into();
    assert_eq!(reason(&g), "inactive");
    g.patients[0].status = "active".into();
    g.patients[0].outcome = "improved".into();
    assert_eq!(reason(&g), "completed");

    let care_only_index = all_cases()
        .iter()
        .position(|c| c["id"] == "exp_psy_acute_delirium_hearing")
        .unwrap();
    let mut g = care_game(care_only_index);
    assert_eq!(reason(&g), "no_route");
    let before = serde_json::to_value(&g).unwrap();
    assert!(g
        .apply(&care_action("drug", json!(["buspirone"])))
        .unwrap_err()
        .contains("没有普通用药"));
    assert_eq!(serde_json::to_value(&g).unwrap(), before);
}

#[test]
fn care_catalog_preserves_existing_cases_and_labels_added_history() {
    assert!(cases().len() >= 108);
    assert_eq!(cases()[107]["id"], "psy_acute_toxic_delirium_huang");
    let mut supplemented = 0;
    let mut archived = 0;
    for c in &cases()[..108] {
        let f = &c["formalChart"];
        if let Some(text) = f["archivedExamEvidence"].as_str() {
            archived += 1;
            assert!(f["auxExamsOnArrival"].as_str().unwrap().contains(text));
            assert!(!["可有", "可正常", "未提供", "教学", "待查"]
                .iter()
                .any(|word| text.contains(word)));
        }
        if f["fictionalFields"].is_array() {
            supplemented += 1;
            for field in ids(f, "fictionalFields") {
                assert!(f[&field].as_str().unwrap().starts_with("【虚构补充】"));
            }
            assert!(c["interview"]["text"].is_string());
        }
    }
    assert_eq!((supplemented, archived), (49, 35));
}

#[test]
fn completed_referral_pays_once_without_medication_bonus() {
    let mut g = care_game(92);
    let good = care_action("care", json!(["school_support"]));
    let interview = care_action("interview", json!([]));
    let mut legacy = serde_json::to_value(&g).unwrap();
    for key in ["interviewed", "referral", "reassessment_result", "carried"] {
        legacy["patients"][0].as_object_mut().unwrap().remove(key);
    }
    g = Game::load(&legacy.to_string()).unwrap();
    let mut direct = g.clone();
    direct.apply(&good).unwrap();
    direct.advance(10, true);
    assert!(!direct.patients[0].interviewed);
    assert_eq!(direct.patients[0].correct, None);
    assert_eq!(direct.patients[0].settled_score, 45);
    assert!(direct.apply(&good).is_err());
    direct.apply(&care_action("discharge", json!([]))).unwrap();
    assert_eq!(direct.patients[0].report["breakdown"][1]["score"], 0);

    g.apply(&interview).unwrap();
    assert_eq!(g.now, 485);
    assert!(g.apply(&interview).is_err());
    let mut interview_only = g.clone();
    interview_only.apply(&good).unwrap();
    interview_only.advance(10, true);
    assert_eq!(interview_only.patients[0].correct, None);

    g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    g.apply(&care_action(
        "diagnosis",
        json!(["intellectual_disability"]),
    ))
    .unwrap();
    assert!(g.apply(&care_action("care", json!(["invented"]))).is_err());
    assert!(g
        .apply(&care_action("care", json!(["school_support", "sleep"])))
        .is_err());
    g.apply(&care_action("care", json!(["sleep"]))).unwrap();
    g.advance(10, true);
    assert_eq!(g.stats.wrong_treatments, 1);
    assert_ne!(g.patients[0].outcome, "improved");
    g.apply(&good).unwrap();
    g.advance(10, true);
    assert_eq!(g.stats.correct_treatments, 1);
    assert_eq!(g.patients[0].settled_score, 45);
    // Standby has raised morale into the 1.2× band when the result arrives:
    // 15 prior diagnosis coins + floor((20 treatment + 9 care) × 1.2).
    assert_eq!(g.coins, 49);
    let ledger = serde_json::to_value(&g.doctor).unwrap();
    assert_eq!(ledger["entries"].as_array().unwrap().iter()
        .filter(|entry| entry["reason"] == "有效处置" && entry["at"] == g.now).count(), 1);
    assert!(!serde_json::to_string(&g.doctor)
        .unwrap()
        .contains("有效用药"));
    assert!(g.apply(&good).is_err());
    assert_eq!((g.coins, g.stats.correct_treatments), (49, 1));
    assert!(g
        .apply(&care_action("drug", cases()[92]["correctDrugIds"].clone()))
        .is_err());
    g.apply(&care_action("discharge", json!([]))).unwrap();
    assert_eq!(g.patients[0].report["breakdown"][0]["label"], "评估转介");
    let mut first = care_game(0);
    first.apply(&interview).unwrap();
    let now = first.now;
    assert!(first.apply(&interview).is_err());
    assert_eq!(first.now, now);
}

#[test]
fn observation_choices_are_available_after_wrong_diagnosis_without_awarding_points() {
    for (case, key, kind, answer) in [
        (1, "reassessment", "reassess", "compare_baseline"),
        (107, "wardPlan", "ward_plan", "diazepam_iv"),
    ] {
        let mut g = care_game(case);
        assert!(g.options(&g.patients[0])[key]["choices"].is_null());
        let wrong = g.options(&g.patients[0])["diagnosis"]
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["id"] != cases()[case]["correctDiagnosisId"])
            .unwrap()["id"]
            .clone();
        g.apply(&care_action("diagnosis", json!([wrong]))).unwrap();
        assert_eq!(g.patients[0].correct, Some(false));
        let view = g.options(&g.patients[0]);
        assert!(view[key]["choices"].as_array().is_some());
        assert!(view[key]["situation"].is_null());
        let before = g.stats.completeness_score;
        g.apply(&care_action(kind, json!([answer]))).unwrap();
        assert_eq!(g.stats.completeness_score, before);
        assert!(g.patients[0].reassessment_result.is_null());
        assert!(g.patients[0].ward_plan_result.is_null());
        assert!(g.options(&g.patients[0])[key]["choices"].is_array());
    }
}

#[test]
fn care_reassessment_waits_for_reports_and_can_cross_one_normal_handoff() {
    let mut g = care_game(1);
    let decision = care_action("reassess", json!(["compare_baseline"]));
    assert!(g.apply(&decision).is_err());
    for (kind, choices) in [
        ("diagnosis", json!(["delirium"])),
        ("drug", cases()[1]["correctDrugIds"].clone()),
        ("device", cases()[1]["correctDeviceIds"].clone()),
        ("admit", json!([])),
        ("interview", json!([])),
    ] {
        g.apply(&care_action(kind, choices)).unwrap();
    }
    g.apply(&decision).unwrap();
    assert!(g.patients[0].reassessment_result.is_null());
    g.apply(&care_action("exam", json!(["cmp", "glu"])))
        .unwrap();
    g.apply(&json!({"kind":"standby","minutes":30})).unwrap();
    let name = g.patients[0].name.clone();
    let mut early = g.clone();
    early.apply(&json!({"kind":"finish"})).unwrap();
    assert!(early.apply(&json!({"kind":"next"})).is_err());
    early.apply(&json!({"kind":"retry"})).unwrap();
    assert!(early.patients.iter().all(|p| !p.carried));
    g.now = g.end - 15;
    g.next_arrival = 0;
    g.apply(&json!({"kind":"standby","minutes":15})).unwrap();
    assert_eq!(g.phase, "handoff");
    g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    g.apply(&json!({"kind":"next"})).unwrap();
    assert_eq!(g.patients[0].name, name);
    assert!(g.patients[0].slot.starts_with("wd-"));
    assert!(!g.patients[0].critical);
    assert_eq!(g.patients.len(), 3);
    let mut delayed = g.clone();
    delayed.finish(false);
    delayed.apply(&json!({"kind":"next"})).unwrap();
    assert!(delayed.patients.iter().all(|p| !p.carried));
    assert!(g
        .apply(&care_action("reassess", json!(["invalid"])))
        .is_err());
    let mut wrong = g.clone();
    wrong
        .apply(&care_action("reassess", json!(["sleep_only"])))
        .unwrap();
    assert_eq!(wrong.stats.completeness_score, 0);
    g.apply(&decision).unwrap();
    assert_eq!(g.stats.completeness_score, 10);
    assert!(g.apply(&decision).is_err());
    assert_eq!(g.stats.correct_treatments, 0);
    g.finish(false);
    g.apply(&json!({"kind":"next"})).unwrap();
    assert!(!g
        .patients
        .iter()
        .any(|p| p.name == name && p.slot.starts_with("wd-")));
}

#[test]
fn care_switching_paths_keeps_only_the_successful_final_orders() {
    let mut start = care_game(92);
    start.apply(&care_action("interview", json!([]))).unwrap();
    start
        .apply(&care_action(
            "diagnosis",
            json!(["intellectual_disability"]),
        ))
        .unwrap();
    let mut medication = start.clone();
    medication
        .apply(&care_action("care", json!(["sleep"])))
        .unwrap();
    medication.advance(10, true);
    medication
        .apply(&care_action("drug", cases()[92]["correctDrugIds"].clone()))
        .unwrap();
    assert_eq!(medication.patients[0].outcome, "improved");
    assert!(medication.patients[0].referral.is_empty());
    assert_eq!(medication.coins, 44);
    for drugs in [json!(["mecobalamin"]), json!(["sertraline"])] {
        let mut referral = start.clone();
        referral.apply(&care_action("drug", drugs)).unwrap();
        referral
            .apply(&care_action("care", json!(["school_support"])))
            .unwrap();
        referral.advance(10, true);
        referral
            .apply(&care_action("discharge", json!([])))
            .unwrap();
        assert_eq!(referral.patients[0].report["finalDrugs"], json!([]));
        assert_eq!(referral.patients[0].report["finalDevices"], json!([]));
    }
}

#[test]
fn expansion_data_has_220_unique_playable_cases_and_exact_quotas() {
    use std::collections::{BTreeMap, HashSet};
    let original = 108;
    assert_eq!(cases().len(), 220);
    assert_eq!(cases()[107]["id"], "psy_acute_toxic_delirium_huang");
    assert_eq!(
        cases()
            .iter()
            .map(|row| row["id"].as_str().unwrap())
            .collect::<HashSet<_>>()
            .len(),
        220
    );
    let expected = BTreeMap::from([
        ("children", 12),
        ("older", 12),
        ("personality", 10),
        ("stress", 10),
        ("addiction", 30),
        ("eating", 6),
        ("sleep", 6),
        ("perinatal", 6),
        ("acute", 12),
        ("other", 8),
    ]);
    let mut quotas = BTreeMap::new();
    let (mut interviews, mut referrals, mut reviews, mut followups) = (0, 0, 0, 0);
    for c in &cases()[original..] {
        let id = c["id"].as_str().unwrap();
        *quotas
            .entry(c["expansionCategory"].as_str().unwrap())
            .or_insert(0) += 1;
        assert!(
            c["formalChart"]["sourceNote"]
                .as_str()
                .unwrap()
                .contains("原创虚构"),
            "{id}"
        );
        let options = c["diagnosisOptions"].as_array().unwrap();
        assert_eq!(options.len(), 5, "{id}");
        assert_eq!(
            options
                .iter()
                .map(|o| o["id"].as_str().unwrap())
                .collect::<HashSet<_>>()
                .len(),
            5,
            "{id}"
        );
        assert_eq!(
            options.iter().filter(|o| o["correct"] == true).count(),
            1,
            "{id}"
        );
        assert!(
            options
                .iter()
                .any(|o| o["correct"] == true && o["id"] == c["correctDiagnosisId"]),
            "{id}"
        );
        assert!(c["formalChart"]["reviewAnswer"].is_array(), "{id}");
        let exams = c["exams"].as_array().unwrap();
        assert!(
            exams
                .iter()
                .all(|e| checks().iter().any(|q| q["id"] == e["id"])
                    && e["result"].as_str().is_some_and(|r| !r.trim().is_empty())),
            "{id}"
        );
        assert!(exams.len() >= 3, "{id}");
        for key in [
            "correctDrugIds",
            "effectiveDrugIds",
            "secondaryDrugIds",
            "decoyDrugIds",
        ] {
            assert!(
                ids(c, key)
                    .iter()
                    .all(|d| drugs().iter().any(|x| x["id"] == *d)),
                "{id}:{key}"
            );
        }
        assert!(
            ids(c, "correctDeviceIds")
                .iter()
                .all(|d| devices().iter().any(|x| x["id"] == *d)),
            "{id}"
        );
        if let Some(rows) = c["carePlan"].as_array() {
            assert!(c["interview"]["text"].is_string() && rows.len() >= 3);
            assert!(rows.iter().any(|o| o["correct"] == true));
            referrals += 1;
        } else {
            assert!(
                !ids(c, "correctDrugIds").is_empty() || !ids(c, "correctDeviceIds").is_empty(),
                "{id}"
            );
        }
        interviews += usize::from(c["interview"]["text"].is_string());
        followups += usize::from(c["formalChart"]["followupNote"].is_string());
        if c["reassessment"].is_object() {
            assert!(c["needsAdmission"] == true, "{id}");
            assert!(
                ids(&c["reassessment"], "requiredExamIds")
                    .iter()
                    .all(|req| exams.iter().any(|e| e["id"] == *req)),
                "{id}"
            );
            reviews += 1;
        } else {
            assert_ne!(c["expansionCategory"], "acute", "{id}");
        }
    }
    assert_eq!(quotas, expected);
    assert!(interviews >= 60 && referrals >= 20 && reviews >= 15 && followups >= 20);
}

#[test]
fn each_case_can_complete_its_authored_flow() {
    fn action(g: &mut Game, kind: &str, choices: V) {
        g.apply(&json!({"kind":kind,"i":0,"choices":choices}))
            .unwrap_or_else(|e| panic!("{} {kind}: {e}", g.patients[0].data()["id"]));
    }
    for (idx, c) in cases().iter().enumerate() {
        let mut g = Game {
            phase: "game".into(),
            now: 480,
            end: 1020,
            ..Game::default()
        };
        g.spawn(idx);
        action(&mut g, "physical", json!([]));
        let required = ids(&c["reassessment"], "requiredExamIds");
        let first = c["exams"][0]["id"].as_str().unwrap().to_owned();
        let mut order = vec![first];
        for x in required {
            if !order.contains(&x) {
                order.push(x);
            }
        }
        let authored: Vec<_> = c["exams"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|row| row["id"].as_str())
            .collect();
        let extra = checks()
            .iter()
            .filter_map(|x| x["id"].as_str())
            .find(|x| !authored.contains(x))
            .unwrap();
        order.push(extra.into());
        action(&mut g, "exam", json!(order));
        for _ in 0..3 {
            if g.patients[0].pending_exams.is_empty() {
                break;
            }
            g.apply(&json!({"kind":"standby","minutes":60})).unwrap();
        }
        assert_eq!(g.patients[0].case, idx);
        assert!(g.patients[0].pending_exams.is_empty(), "{}", c["id"]);
        for id in &order {
            assert!(
                g.patients[0]
                    .exams
                    .iter()
                    .any(|result| result["id"] == *id && result["result"] == exam_result(c, id)),
                "{}:{id}",
                c["id"]
            );
        }
        action(&mut g, "diagnosis", json!([c["correctDiagnosisId"]]));
        assert!(g.collection.contains(&idx));
        assert!(g.variants.contains_key(&idx));
        if c["interview"].is_object() {
            action(&mut g, "interview", json!([]));
        }
        let devices = ids(c, "correctDeviceIds");
        let meds = if c["id"] == "ext_psychiatry_9694f079" {
            vec!["quetiapine".to_owned()]
        } else {
            ids(c, "correctDrugIds")
        };
        if let Some(opts) = c["carePlan"].as_array() {
            if devices.is_empty() && meds.is_empty() {
                assert!(g
                    .apply(&json!({"kind":"device","i":0,"choices":[]}))
                    .is_err());
                assert!(g.apply(&json!({"kind":"device","i":0,"choices":[g.options(&g.patients[0])["device"][0]["id"]]})).is_err());
            }
            let mut valid = opts.iter().filter(|row| row["correct"] == true);
            let correct = valid.next().unwrap();
            for alternative in valid {
                let mut alternative_game = g.clone();
                action(&mut alternative_game, "care", json!([alternative["id"]]));
                alternative_game.advance(10, true);
                assert_eq!(alternative_game.patients[0].outcome, "improved");
            }
            action(&mut g, "care", json!([correct["id"]]));
            g.advance(10, true);
            assert_eq!(g.patients[0].treatment_tier, "referral", "{}", c["id"]);
            assert!(g.patients[0].settled_drugs.is_empty());
        } else {
            if !meds.is_empty() {
                action(&mut g, "drug", json!(meds));
            }
            if !devices.is_empty() {
                action(&mut g, "device", json!(devices));
            }
        }
        if c["wardPlan"].is_object() {
            assert!(g.patients[0].ward_monitor_ready());
            assert_eq!(g.stats.correct_treatments, 0);
            continue; // The timed stages are verified independently.
        }
        assert_eq!(g.patients[0].outcome, "improved", "{}", c["id"]);
        assert!(g.coins > 0);
        if c["needsAdmission"] == true && !g.patients[0].slot.starts_with("wd-") {
            action(&mut g, "admit", json!([]));
        }
        if let Some(opts) = c["reassessment"]["options"].as_array() {
            let correct = opts.iter().find(|o| o["points"] == 10).unwrap();
            let mut carry = g.clone();
            let prior_coins = carry.coins;
            carry.finish(false);
            carry.apply(&json!({"kind":"next"})).unwrap();
            assert!(carry.patients[0].carried, "{}", c["id"]);
            action(&mut carry, "reassess", json!([correct["id"]]));
            assert!(carry.coins >= prior_coins);
            assert_eq!(carry.stats.correct_treatments, 0);
            assert_eq!(carry.stats.completeness_score, 10);
            action(&mut g, "reassess", json!([correct["id"]]));
            assert_eq!(g.patients[0].reassessment_result["points"], 10);
            assert!(g
                .apply(&json!({"kind":"reassess","i":0,"choices":[correct["id"]]}))
                .is_err());
        }
        action(&mut g, "discharge", json!([]));
        assert!(g.patients[0].report["totalScore"].is_number());
        let reloaded = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        assert_eq!(reloaded.patients[0].case, idx);
        assert_eq!(reloaded.patients[0].report, g.patients[0].report);
    }
}

#[test]
fn expansion_reports_and_medication_paths() {
    let mut covered = 0;
    let mut count = 0;
    for (i, c) in cases().iter().enumerate().skip(108) {
        let extra = workup_results(c).as_object().expect("expansion workup");
        count += extra.len();
        for exam in checks() {
            let key = exam["id"].as_str().unwrap();
            if !exam_available_for_case(c,key) { continue; }
            assert_ne!(extra.contains_key(key), is_recommended_exam(c, key));
            assert!(!matches!(exam_result(c, key).as_str(), "" | "暂无检查结果"));
        }
        if ids(c, "correctDrugIds").is_empty() {
            continue;
        }
        covered += 1;
        let mut g = care_game(i);
        g.apply(&care_action("diagnosis", json!([c["correctDiagnosisId"]])))
            .unwrap();
        if regimens::requires_review(c) {
            let before = serde_json::to_value(&g).unwrap();
            assert!(g
                .apply(&care_action("drug", c["correctDrugIds"].clone()))
                .is_err());
            assert_eq!(serde_json::to_value(&g).unwrap(), before);
        } else {
            let mut probe = g.clone();
            probe
                .apply(&care_action("drug", c["correctDrugIds"].clone()))
                .unwrap();
        }
        g.apply(&care_action("interview", json!([]))).unwrap();
        g.apply(&care_action("physical", json!([]))).unwrap();
        let mut seen = std::collections::HashSet::new();
        for (key, score) in [
            ("correctDrugIds", 45),
            ("effectiveDrugIds", 45),
            ("secondaryDrugIds", 35),
        ] {
            for id in ids(c, key) {
                assert!(seen.insert(id.clone()));
                let mut trial = g.clone();
                trial.apply(&care_action("drug", json!([id]))).unwrap();
                if !ids(c, "correctDeviceIds").is_empty() {
                    assert_ne!(trial.patients[0].outcome, "improved");
                    trial
                        .apply(&care_action("device", c["correctDeviceIds"].clone()))
                        .unwrap();
                }
                assert_eq!(trial.patients[0].settled_score, score, "{i} {id}");
                assert_eq!(trial.coins, 54);
            }
        }
        assert!(seen.len() >= 2);
    }
    assert_eq!(count, 7890);
    assert_eq!(covered, 30);
}

#[test]
fn expansion_workup_charges_and_route_guards() {
    let mut g = care_game(108);
    g.apply(&care_action(
        "exam",
        json!(["cbc", "ecg", "tsh", "glu", "ua"]),
    ))
    .unwrap();
    g.apply(&json!({"kind":"standby","minutes":60})).unwrap();
    g.apply(&care_action("discharge", json!([]))).unwrap();
    assert!(g.patients[0].report["penalties"]
        .as_array()
        .unwrap()
        .iter()
        .any(|v| v["points"] == 6));
    for (i, c) in cases().iter().enumerate().skip(108) {
        let mut g = care_game(i);
        g.apply(&care_action("diagnosis", json!([c["correctDiagnosisId"]])))
            .unwrap();
        g.apply(&care_action("physical", json!([]))).unwrap();
        g.apply(&care_action("interview", json!([]))).unwrap();
        let opts = g.options(&g.patients[0]);
        assert_eq!(
            opts["drug"].as_array().unwrap().is_empty(),
            ids(c, "correctDrugIds").is_empty()
        );
        assert_eq!(
            opts["device"].as_array().unwrap().is_empty(),
            ids(c, "correctDeviceIds").is_empty()
        );
        if regimens::requires_review(c) {
            let alternatives = ids(c, "effectiveDrugIds")
                .into_iter()
                .chain(ids(c, "secondaryDrugIds"))
                .collect::<Vec<_>>();
            assert!(g
                .apply(&care_action(
                    "drug",
                    json!([c["correctDrugIds"][0], alternatives[0]])
                ))
                .is_err());
        }
        if !ids(c, "correctDeviceIds").is_empty() {
            g.apply(&care_action("device", c["correctDeviceIds"].clone()))
                .unwrap();
            assert!(!serde_json::to_string(&g.doctor)
                .unwrap()
                .contains("有效用药"));
        }
    }
}

#[test]
fn imported_policy_uses_structured_flags_and_specialized_exam_group() {
    let explicit = json!({"requiresMedicationReview":false, "medicationReview":"旧备注", "medicationSelectionMode":"multiple", "medicationNote":"新备注"});
    assert!(!regimens::requires_review(&explicit));
    assert!(!regimens::single_selection(&explicit));
    assert_eq!(regimens::medication_note(&explicit), Some("新备注"));
    let legacy = json!({"medicationReview":"旧备注"});
    assert!(regimens::requires_review(&legacy));
    assert!(regimens::single_selection(&legacy));
    assert_eq!(regimens::medication_note(&legacy), Some("旧备注"));
    assert_eq!(
        checks()
            .iter()
            .filter(|c| c["category"] == "psychiatry_scale")
            .count(),
        8
    );
    assert!(checks()
        .iter()
        .any(|c| c["id"] == "panss" && c["category"] == "psychiatry_scale"));
}

#[test]
fn candidate_routes_validate_catalog_and_dual_orders_in_either_order() {
    use std::collections::{HashMap, HashSet};
    let known_checks: HashMap<_, _> = checks()
        .iter()
        .map(|row| (row["id"].as_str().unwrap(), row))
        .collect();
    let known_drugs: HashSet<_> = drugs()
        .iter()
        .map(|row| row["id"].as_str().unwrap())
        .collect();
    let known_devices: HashSet<_> = devices()
        .iter()
        .map(|row| row["id"].as_str().unwrap())
        .collect();
    for c in cases() {
        let id = &c["id"];
        assert!(
            c["requiresMedicationReview"].is_null() || c["requiresMedicationReview"].is_boolean(),
            "{id}"
        );
        assert!(
            c["medicationSelectionMode"].is_null()
                || matches!(
                    c["medicationSelectionMode"].as_str(),
                    Some("single" | "multiple")
                ),
            "{id}"
        );
        let authored = c["exams"].as_array().unwrap();
        let extra = workup_results(c).as_object().unwrap();
        for row in authored {
            let key = row["id"].as_str().unwrap();
            assert!(
                !extra.contains_key(key) && known_checks.contains_key(key),
                "{id}:{key}"
            );
            assert_eq!(row["timeCost"], known_checks[key]["timeCost"], "{id}:{key}");
            assert!(
                !row["result"].as_str().unwrap().trim().is_empty(),
                "{id}:{key}"
            );
        }
        for (key, value) in extra {
            assert!(
                known_checks.contains_key(key.as_str())
                    && value.as_str().is_some_and(|text| !text.trim().is_empty()),
                "{id}:{key}"
            );
        }
        for key in ["correctDrugIds", "effectiveDrugIds", "secondaryDrugIds"] {
            for drug in ids(c, key) {
                assert!(
                    known_drugs.contains(drug.as_str())
                        && !matches!(drug.as_str(), "clozapine" | "lecanemab"),
                    "{id}:{drug}"
                );
            }
        }
        for dev in ids(c, "correctDeviceIds") {
            assert!(known_devices.contains(dev.as_str()), "{id}:{dev}");
        }
    }
    for case_id in [
        "exp_psy_acute_serotonin_clonus",
        "exp_psy_acute_withdrawal_workshop",
        "exp_psy_acute_catatonic_stillness",
    ] {
        let i = cases().iter().position(|c| c["id"] == case_id).unwrap();
        let c = &cases()[i];
        for (a, b) in [("drug", "device"), ("device", "drug")] {
            let mut g = care_game(i);
            let order = |kind| {
                care_action(
                    kind,
                    if kind == "drug" {
                        c["correctDrugIds"].clone()
                    } else {
                        c["correctDeviceIds"].clone()
                    },
                )
            };
            g.apply(&care_action("diagnosis", json!([c["correctDiagnosisId"]])))
                .unwrap();
            let coins = g.coins;
            g.apply(&order(a)).unwrap();
            assert_eq!(g.coins, coins, "{case_id}:{a}");
            assert_ne!(g.patients[0].outcome, "improved");
            g.apply(&order(b)).unwrap();
            assert_eq!(g.patients[0].settled_score, 45);
            let coins = g.coins;
            assert!(g.apply(&order(b)).is_err());
            assert_eq!(g.coins, coins);
            assert_eq!(g.stats.correct_treatments, 1);
        }
    }
    let c = &cases()[211];
    assert!(!is_recommended_exam(c, "ybocs"));
    assert!(exam_result(c, "ybocs").contains("未安排标准化"));
}

#[test]
fn reviewed_replacement_needs_the_matching_diagnosis_not_a_bedside_exam() {
    let i = cases()
        .iter()
        .position(|c| c["id"] == "ext_psychiatry_9694f079")
        .unwrap();
    let c = &cases()[i];
    let mut g = care_game(i);
    let wrong = c["diagnosisOptions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|d| d["id"] != c["correctDiagnosisId"])
        .unwrap();
    g.apply(&care_action("diagnosis", json!([wrong["id"]])))
        .unwrap();
    assert!(regimens::scored_plans(&g.patients[0]).is_empty());
    g.apply(&care_action("diagnosis", json!([c["correctDiagnosisId"]])))
        .unwrap();
    for id in ["quetiapine", "olanzapine"] {
        let mut trial = g.clone();
        trial.apply(&care_action("drug", json!([id]))).unwrap();
        assert!(!trial.patients[0].physical);
        assert_eq!(trial.patients[0].settled_score, 45);
    }
}

#[test]
fn old_carpenter_can_prescribe_after_interview_without_physical() {
    let i = cases()
        .iter()
        .position(|c| c["id"] == "exp_psy_old_carpenter")
        .unwrap();
    let mut g = care_game(i);
    let dx = cases()[i]["correctDiagnosisId"].clone();
    g.apply(&care_action("diagnosis", json!([dx]))).unwrap();
    let drug = care_action("drug", json!(["rivastigmine"]));
    assert_eq!(
        g.options(&g.patients[0])["treatment"]["missing"],
        json!(["知情人访谈"])
    );
    assert!(g.apply(&drug).unwrap_err().contains("知情人访谈"));
    g.apply(&care_action("interview", json!([]))).unwrap();
    assert_eq!(g.options(&g.patients[0])["treatment"]["canOrderDrug"], true);
    g.apply(&drug).unwrap();
    assert_eq!(g.patients[0].outcome, "improved");
    assert_eq!(g.patients[0].settled_score, 45);
    assert!(
        !g.patients[0].physical,
        "prescribing must not auto-credit a physical exam"
    );
}

#[test]
fn monitoring_does_not_complete_care_only_cases() {
    let mut checked = Vec::new();
    for (index, case) in cases().iter().enumerate() {
        let Some(care) = case["carePlan"].as_array() else {
            continue;
        };
        if regimens::has_medication_route(case) || ids(case, "correctDeviceIds").is_empty() {
            continue;
        }
        let mut g = care_game(index);
        g.patients[0].critical = true;
        g.patients[0].countdown = 60;
        g.apply(&care_action(
            "diagnosis",
            json!([case["correctDiagnosisId"]]),
        ))
        .unwrap();
        let device = care_action("device", case["correctDeviceIds"].clone());
        g.apply(&device).unwrap();
        assert_eq!(g.patients[0].outcome, "partial", "{}", case["id"]);
        assert!(g.patients[0].stabilized);
        assert_eq!(g.stats.correct_treatments, 0);
        assert_eq!(g.patients[0].settled_score, 25);

        let mut early = g.clone();
        early.apply(&care_action("discharge", json!([]))).unwrap();
        assert_eq!(early.patients[0].report["breakdown"][0]["score"], 25);

        g.apply(&care_action("interview", json!([]))).unwrap();
        let correct = care.iter().find(|row| row["correct"] == true).unwrap();
        g.apply(&care_action("care", json!([correct["id"]])))
            .unwrap();
        g.advance(10, true);
        assert_eq!(g.patients[0].treatment_tier, "referral");
        assert_eq!(g.patients[0].settled_devices, ids(case, "correctDeviceIds"));
        assert_eq!(g.patients[0].settled_score, 45);
        assert_eq!(g.stats.correct_treatments, 1);
        assert_eq!(g.stats.stabilized, 1);
        checked.push(case["id"].as_str().unwrap());
    }
    assert_eq!(checked.len(), 7);
    assert!(checked.contains(&"exp_psy_acute_delirium_hearing"));
}

#[test]
fn unsupported_referral_and_observation_cost_points_coins_and_stress() {
    let mut g = care_game(0);
    g.coins = 24;
    let before = serde_json::to_value(&g.doctor).unwrap()["stress"]
        .as_i64()
        .unwrap();
    for (n, (kind, key, id)) in [
        ("care", "care", "unplanned_referral"),
        ("reassess", "reassessment", "unplanned_observation"),
    ]
    .into_iter()
    .enumerate()
    {
        let options = g.options(&g.patients[0]);
        let values = if kind == "care" {
            &options[key]
        } else {
            &options[key]["choices"]
        };
        assert_eq!(values[0]["id"], id);
        assert!(g.apply(&care_action(kind, json!(["bogus"]))).is_err());
        assert_eq!(g.coins, 24 - 12 * n as i32);
        g.apply(&care_action(kind, json!([id]))).unwrap();
        assert_eq!(g.stats.completeness_score, -25 * (n + 1) as i32);
        let order = if kind == "care" {
            "评估转介"
        } else {
            "留观"
        };
        assert!(g
            .notices
            .last()
            .unwrap()
            .contains(&format!("本病例无需{order}：")));
        assert!(
            g.view()["doctor"]["entries"]
                .as_array()
                .unwrap()
                .last()
                .unwrap()["reason"]
                == format!("无需{order}")
        );
        assert_eq!(g.coins, 24 - 12 * (n + 1) as i32);
        assert_eq!(
            serde_json::to_value(&g.doctor).unwrap()["stress"]
                .as_i64()
                .unwrap(),
            before + 10 * (n + 1) as i64
        );
        assert!(g.patients[0].referral.is_empty());
        assert!(g.patients[0].reassessment_result.is_null());
        assert_ne!(g.patients[0].outcome, "improved");
    }
    assert!(g
        .apply(&care_action("care", json!(["unplanned_referral"])))
        .is_ok());
    assert_eq!(g.coins, 0);
    assert_eq!(g.stats.completeness_score, -75);
    assert!(care_game(92)
        .apply(&care_action("care", json!(["unplanned_referral"])))
        .is_err());
    assert!(care_game(1)
        .apply(&care_action("reassess", json!(["unplanned_observation"])))
        .is_err());
    assert!(care_game(107)
        .apply(&care_action("reassess", json!(["unplanned_observation"])))
        .is_err());
}

#[test]
fn tutorial_hints_fund_a_skill_before_discharge_in_every_case() {
    fn hinted(options: &V) -> Vec<V> {
        options.as_array().unwrap().iter()
            .filter(|row| row["hint"] == true)
            .map(|row| row["id"].clone()).collect()
    }
    for (index, case) in all_cases().iter().enumerate() {
        let mut g = Game {
            department: case["department"].as_str().unwrap().into(),
            difficulty: "easy".into(),
            phase: "game".into(),
            now: 480,
            end: 1020,
            next_arrival: 2000,
            ..Game::default()
        };
        g.settings["hintsEnabled"] = false.into();
        g.spawn(index);
        g.apply(&json!({"kind":"tutorial","enabled":true})).unwrap();
        g.apply(&care_action("physical", json!([]))).unwrap();
        let options = g.options(&g.patients[0]);
        let ward = case["wardPlan"].is_object();
        let exams = if ward {
            case["wardPlan"]["requiredExamIds"].clone()
        } else {
            json!([hinted(&options["exam"])[0]])
        };
        g.apply(&care_action("exam", exams)).unwrap();
        while g.patients[0].status == "examining" {
            g.apply(&json!({"kind":"standby","minutes":15})).unwrap();
        }
        g.apply(&care_action("diagnosis", json!(hinted(&options["diagnosis"])))).unwrap();
        if regimens::requires_review(case) && regimens::has_medication_route(case) {
            g.apply(&care_action("interview", json!([]))).unwrap();
        }
        let options = g.options(&g.patients[0]);
        for kind in ["drug", "device"] {
            let choices = hinted(&options[kind]);
            if !choices.is_empty() {
                g.apply(&care_action(kind, json!(choices)))
                    .unwrap_or_else(|err| panic!("{} {kind}: {err}", case["id"]));
            }
        }
        if ward {
            if g.patients[0].slot.starts_with("op-") { g.apply(&care_action("admit", json!([]))).unwrap(); }
            let choices = hinted(&g.options(&g.patients[0])["wardPlan"]["choices"]);
            g.apply(&care_action("ward_plan", json!(choices))).unwrap();
            while g.patients[0].ward_plan_due_at > 0 {
                g.apply(&json!({"kind":"standby","minutes":15})).unwrap();
            }
        } else if g.patients[0].outcome != "improved" && !regimens::has_medication_route(case) {
            g.apply(&care_action("care", json!([hinted(&options["care"])[0]]))).unwrap();
            g.advance(10, true);
        }
        assert_eq!(g.patients[0].outcome, "improved", "{}", case["id"]);
        assert_eq!((g.diag_streak, g.tx_streak, g.used_hints), (1, 1, false));
        assert!(g.coins >= 60, "{} balance {}", case["id"], g.coins);
        g.apply(&json!({"kind":"upgrade","skill":"insight"})).unwrap();
    }
}

#[test]
fn surgery_only_pauses_patient_progression_until_its_completion_time() {
    let case = all_cases()
        .iter()
        .position(|c| c["critical"] == true && surgery_plan(c)["correctId"].is_string())
        .expect("a critical surgical case is required");
    let department = all_cases()[case]["department"].as_str().unwrap();
    let surgery_id = surgery_plan(&all_cases()[case])["correctId"]
        .as_str()
        .unwrap()
        .to_owned();
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        department: department.into(),
        next_arrival: 1000,
        ..Game::default()
    };
    g.spawn(case);
    let patient = &mut g.patients[0];
    patient.critical = true;
    patient.countdown = 100;
    patient.surgery_until = 500;
    patient.surgery_id = surgery_id;
    // Mark it as a repeat operation so settlement does not alter the countdown.
    patient.surgery_done = true;

    g.advance(60, true);

    assert_eq!(g.now, 540);
    assert_eq!(
        g.patients[0].countdown, 60,
        "only the 40 minutes after surgery completion should advance the patient"
    );
}

#[test]
fn next_arrival_delay_is_measured_from_the_actual_arrival_time() {
    let mut g = care_game(0);
    g.next_arrival = 485;

    g.advance(15, true);

    assert!(
        g.patients.iter().any(|p| p.spawn == 485),
        "the scheduled patient should arrive at minute 485"
    );
    let next_delay = g.next_arrival - 485;
    assert!(
        (40..=70).contains(&next_delay),
        "next arrival should be scheduled 40–70 minutes after minute 485, got {next_delay}"
    );
}


#[test]
fn patient_progresses_during_preparation_then_pauses_during_surgery() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        critical_enabled: true,
        ..Game::default()
    };
    g.spawn(1);
    g.patients[0].critical = true;
    g.patients[0].stabilized = false;
    g.patients[0].countdown = 100;
    g.patients[0].deterioration = 100.0;

    g.apply(&json!({"kind":"surgery","i":0,"choices":["burr_hole_drainage"]}))
        .unwrap();

    assert_eq!(g.now, 490);
    assert_eq!(g.patients[0].countdown, 90);
    assert!(!g.patients[0].surgery_preparing);
    assert!(g.patients[0].surgery_until > g.now);

    g.advance(15, true);
    assert_eq!(
        g.patients[0].countdown, 90,
        "formal surgery should pause patient progression"
    );
}


#[test]
fn failed_event_boundary_does_not_spawn_pressure_arrivals() {
    let case = all_cases()
        .iter()
        .position(|c| c["department"] != "psychiatry" && c["critical"] == true)
        .expect("a non-psychiatry critical case is required");
    let department = all_cases()[case]["department"].as_str().unwrap();
    let mut g = Game {
        phase: "game".into(),
        now: 690,
        end: 1020,
        level: 8,
        mode: "campaign".into(),
        difficulty: "hell".into(),
        department: department.into(),
        critical_enabled: true,
        next_arrival: 2000,
        ..Game::default()
    };
    g.spawn(case);
    g.spawn(case);
    for p in &mut g.patients {
        p.status = "active".into();
        p.critical = true;
        p.stabilized = false;
        p.countdown = 10;
    }

    g.advance(20, true);

    assert_eq!(g.phase, "fail");
    assert_eq!(g.now, 700);
    assert_eq!(g.patients.len(), 2, "post-failure pressure arrivals must not be spawned");
}

#[test]
fn followup_created_critical_visit_gets_its_own_deadline() {
    let case = all_cases()
        .iter()
        .position(|c| c["department"] != "psychiatry")
        .expect("a non-psychiatry case is required");
    let department = all_cases()[case]["department"].as_str().unwrap();
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 600,
        level: 1,
        department: department.into(),
        critical_enabled: true,
        next_arrival: 2000,
        ..Game::default()
    };
    g.spawn(case);
    let p = &mut g.patients[0];
    p.status = "discharged".into();
    p.slot.clear();
    p.severity = 5;
    p.critical = false;
    p.followup = 485;
    p.followup_done = false;

    g.advance(120, true);

    let followup = g.patients.iter().position(|p| p.name.contains("（复诊）"))
        .expect("the follow-up visit should be created");
    assert_eq!(g.patients[followup].status, "deceased");
    assert!(g.notice_log.iter().any(|n| {
        n.patient == Some(followup)
            && n.at == 555
            && n.text.contains("不幸去世")
    }), "the follow-up death should be recorded at its actual deadline");
}

#[test]
fn critical_deterioration_timer_does_not_consume_precritical_time() {
    let case = all_cases()
        .iter()
        .position(|c| c["department"] != "psychiatry"
            && c["canBecomeCritical"] == true
            && c["critical"] != true)
        .expect("a progressive non-critical case is required");
    let department = all_cases()[case]["department"].as_str().unwrap();
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 600,
        department: department.into(),
        critical_enabled: true,
        next_arrival: 2000,
        ..Game::default()
    };
    g.spawn(case);
    let p = &mut g.patients[0];
    p.critical = false;
    p.stabilized = false;
    p.progression = 5.0;
    p.deterioration = 50.0;

    g.advance(5, true);

    assert!(g.patients[0].critical);
    assert_eq!(g.patients[0].deterioration, 50.0);
}


#[test]
fn overtime_last_patient_exam_unlocks_wait_and_returns() {
    let mut g = Game {
        phase: "game".into(), now: 1015, end: 1020,
        critical_enabled: true, next_arrival: 2000, ..Game::default()
    };
    g.spawn(1);
    g.patients[0].countdown = 200;
    g.advance(5, false);
    assert!(g.overtime);
    g.apply(&json!({"kind":"exam","i":0,"choices":["tsh"]})).unwrap();
    assert_eq!(g.patients[0].status, "examining");
    assert!(g.exam_overtime, "post-shift exam requires follow-through");
    assert!(!g.overtime, "no operable rescue patient: standby must be available");
    let due = g.patients[0].pending_exams[0].due_at;
    while g.now < due {
        g.apply(&json!({"kind":"standby","minutes":15})).unwrap();
    }
    assert_eq!(g.patients[0].status, "active");
    assert_eq!(g.phase, "game");
    g.apply(&json!({"kind":"discharge","i":0})).unwrap();
    assert_eq!(g.phase, "handoff");
}

#[test]
fn old_stuck_overtime_save_can_resume() {
    let mut g = Game {
        phase: "game".into(), now: 1020, end: 1020, overtime: true,
        critical_enabled: true, next_arrival: 2000, ..Game::default()
    };
    g.spawn(1);
    g.patients[0].countdown = 200;
    g.apply(&json!({"kind":"exam","i":0,"choices":["tsh"]})).unwrap();
    // Re-create persisted flags of the old pre-fix browser.
    g.overtime = true; g.overtime_settled = false;
    g.exam_overtime = false; g.patients[0].exam_followthrough = false;
    let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert!(g.exam_overtime && !g.overtime);
    g.apply(&json!({"kind":"standby","minutes":15})).unwrap();
    assert!(g.now > 1020);
}

fn male_appendicitis_game() -> Game {
    let ix = all_cases()
        .iter()
        .position(|c| c["id"] == "gs_appendicitis_01")
        .unwrap();
    let mut g = Game {
        phase: "game".into(),
        department: "general_surgery".into(),
        difficulty: "hard".into(),
        now: 480,
        end: 1020,
        next_arrival: 1000,
        ..Game::default()
    };
    g.settings["hintsEnabled"] = true.into();
    g.spawn(ix);
    assert_eq!(g.patients[0].data()["sex"], "male");
    g
}

#[test]
fn male_appendicitis_recommends_only_cbc_and_abdominal_ultrasound() {
    let g = male_appendicitis_game();
    let c = g.patients[0].data();
    let options = g.options(&g.patients[0]);
    let exams = options["exam"].as_array().unwrap();
    let mut recommended: Vec<_> = exams
        .iter()
        .filter(|e| e["hint"] == true)
        .map(|e| e["id"].as_str().unwrap())
        .collect();
    recommended.sort_unstable();
    assert_eq!(recommended, ["cbc", "us_abd"]);
    assert!(!is_recommended_exam(c, "hcg"));
    assert!(exams.iter().any(|e| e["id"] == "hcg" && e["hint"] == false));
}

#[test]
fn male_appendicitis_recommended_pair_earns_full_exam_score() {
    let mut g = male_appendicitis_game();
    g.apply(&care_action("exam", json!(["cbc", "us_abd"]))).unwrap();
    g.advance(30, false);
    assert_eq!(g.patients[0].exams.len(), 2);
    assert_eq!(g.coins, 12);

    g.apply(&care_action("discharge", json!([]))).unwrap();
    let exams = g.patients[0].report["breakdown"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["key"] == "exams")
        .unwrap();
    assert_eq!(exams["score"], 20);
    assert_eq!(exams["max"], 20);
    assert_eq!(exams["detail"], "完成 2/2 项推荐检查");
}

#[test]
fn male_appendicitis_optional_hcg_reports_no_sample_without_reward() {
    let mut g = male_appendicitis_game();
    let expected = "【游戏模拟化验】本病例设定为男性；该项目在本病例中不适用，未采样，无检验结果。";
    let coins = g.coins;
    g.apply(&care_action("exam", json!(["hcg"]))).unwrap();
    g.advance(30, false);
    let result = g.patients[0]
        .exams
        .iter()
        .find(|row| row["id"] == "hcg")
        .unwrap();
    assert_eq!(result["result"], expected);
    assert_eq!(g.coins, coins, "Unperformed optional HCG must not earn a recommended-exam reward");
    g.apply(&care_action("discharge", json!([]))).unwrap();
    let exams = g.patients[0].report["breakdown"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["key"] == "exams")
        .unwrap();
    assert_eq!(exams["score"], 0);
    assert_eq!(exams["detail"], "完成 0/2 项推荐检查");
}

fn ready_ward_patient() -> Game {
    let idx = cases().iter().position(|c| c["id"] == "psy_acute_toxic_delirium_huang").unwrap();
    let mut g = Game {
        phase: "game".into(), now: 480, end: 1020, critical_enabled: true,
        ..Game::default()
    };
    g.spawn(idx);
    for (kind, choices) in [
        ("diagnosis", json!([cases()[idx]["correctDiagnosisId"]])),
        ("device", cases()[idx]["correctDeviceIds"].clone()),
        ("admit", json!([])), ("exam", json!(["renal","abg"])),
    ] {
        g.apply(&json!({"kind":kind,"choices":choices,"i":0})).unwrap();
    }
    g.apply(&json!({"kind":"standby","minutes":30})).unwrap();
    g
}

fn submit_ward(g: &mut Game) {
    g.apply(&json!({"kind":"ward_plan","i":0,
        "choices":["diazepam_iv","nicardipine_iv","supportive_care","icu","renal_support"]})).unwrap();
}

#[test]
fn new_ward_order_keeps_overtime_alive_with_or_without_reload() {
    let mut g = ready_ward_patient();
    g.now = 1035;
    g.next_arrival = 0;
    g.exam_overtime = true;
    g.spawn(0);
    g.patients[1].exam_followthrough = true;
    submit_ward(&mut g);
    assert_eq!(g.patients[0].ward_plan_due_at, 1095);
    let reloaded = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    for mut run in [g, reloaded] {
        run.apply(&json!({"kind":"discharge","i":1})).unwrap();
        assert_eq!(run.phase, "game");
        assert!(run.patients[0].exam_followthrough);
        run.apply(&json!({"kind":"standby_until_event"})).unwrap();
        assert_eq!(run.now, 1095);
        assert_eq!(run.stats.correct_treatments, 1);
    }
}

#[test]
fn changing_diagnosis_does_not_reopen_settled_ward_orders() {
    let mut g = ready_ward_patient();
    submit_ward(&mut g);
    g.apply(&json!({"kind":"standby","minutes":60})).unwrap();
    let c = g.patients[0].data();
    let wrong = g.options(&g.patients[0])["diagnosis"].as_array().unwrap().iter()
        .find(|row| row["id"] != c["correctDiagnosisId"]).unwrap()["id"].clone();
    let before = (g.coins, g.tx_streak, g.stats.correct_treatments);
    assert_eq!(before.2, 1);
    g.apply(&care_action("diagnosis", json!([wrong]))).unwrap();
    g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert_eq!(g.patients[0].correct, Some(false));
    assert!(g.apply(&care_action("device", c["correctDeviceIds"].clone())).is_err());
    g.apply(&care_action("diagnosis", json!([c["correctDiagnosisId"]]))).unwrap();
    assert!(g.apply(&care_action("ward_plan", json!(["diazepam_iv","nicardipine_iv","supportive_care","icu","renal_support"]))).is_err());
    assert_eq!((g.coins, g.tx_streak, g.stats.correct_treatments), before);
}

#[test]
fn ordinary_queue_claims_released_bed_before_new_arrival() {
    for action in ["discharge", "transfer", "admit"] {
        let mut g = care_game(0);
        let capacity = g.outpatient_capacity() as usize;
        for _ in 0..capacity {
            g.spawn(0);
        }
        assert_eq!(g.patients[capacity].status, "waiting");
        g.next_arrival = g.now + 1;
        g.apply(&care_action(action, json!([]))).unwrap();
        assert_eq!(g.patients[capacity].slot, "op-01", "{action}");
        assert_eq!(g.patients[capacity].wait, 0);
    }
}

#[test]
fn monitoring_only_charges_new_extra_devices_once() {
    let index = all_cases().iter().position(|c| c["id"] == "card_flutter_cti_01").unwrap();
    let mut g = care_game(index);
    g.department = "cardiology".into();
    g.coins = 100;
    let c = g.patients[0].data();
    g.apply(&care_action("diagnosis", json!([c["correctDiagnosisId"]]))).unwrap();
    let choices = g.options(&g.patients[0])["device"].as_array().unwrap()
        .iter().map(|row| row["id"].clone()).collect::<Vec<_>>();
    assert_eq!(choices.len(), 6);
    for _ in 0..2 {
        g.apply(&care_action("device", json!(choices))).unwrap();
        assert_eq!((g.coins, g.doctor.pending_diagnosis), (85, 15));
    }
    let correct = c["carePlan"].as_array().unwrap().iter().find(|row| row["correct"] == true).unwrap();
    g.apply(&care_action("care", json!([correct["id"]]))).unwrap();
    g.apply(&json!({"kind":"standby_until_event"})).unwrap();
    assert_eq!(g.coins, 129);
}

#[test]
fn rest_requires_five_elapsed_minutes_even_at_handoff() {
    let mut end = care_game(0);
    end.now = 1019;
    end.next_arrival = 0;
    end.advance(15, true);
    assert_eq!(end.view()["doctor"]["stress"], 10);
    let mut g = care_game(0);
    g.next_arrival = 481;
    g.apply(&json!({"kind":"standby_until_event"})).unwrap();
    assert_eq!(g.now, 481);
    let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    g.next_arrival = 484;
    g.apply(&json!({"kind":"standby_until_event"})).unwrap();
    assert_eq!(g.now, 484);
    assert_eq!(g.view()["doctor"]["stress"], 10);
    g.next_arrival = 485;
    g.apply(&json!({"kind":"standby_until_event"})).unwrap();
    assert_eq!(g.now, 485);
    assert_eq!(g.view()["doctor"]["stress"], 9);
}

#[test]
fn stars_require_treatment_coverage_and_a_safe_handoff() {
    for (treated, deaths, stars) in [(0,0,0), (1,0,1), (2,0,2), (4,0,3), (5,1,2)] {
        let mut g = care_game(0);
        g.difficulty = "hell".into();
        for _ in 1..8 { g.spawn(0); }
        g.stats.correct_treatments = treated;
        g.stats.deaths = deaths;
        g.finish(false);
        assert_eq!((g.stars, g.progress[0], g.unlocked), (stars, stars, 2));
    }
}

#[test]
fn referrals_and_devices_do_not_reveal_the_answer_by_position() {
    let mut g = care_game(0);
    g.difficulty = "hell".into();
    let mut referrals = 0;
    let mut emergency_first = 0;
    let mut emergency_referrals = 0;
    let mut prefix = 0;
    for (i,c) in all_cases().iter().enumerate() {
        let care = c["carePlan"].as_array().filter(|v| v.len() > 1);
        let device = c["department"] == "psychiatry" && !ids(c,"correctDeviceIds").is_empty();
        if care.is_none() && !device { continue; }
        g.patients[0].case = i;
        g.department = c["department"].as_str().unwrap().into();
        let opts = g.options(&g.patients[0]);
        if let Some(rows) = care {
            let first = rows.iter().any(|r| r["correct"] == true && r["id"] == opts["care"][0]["id"]);
            if c["department"] == "emergency" {
                emergency_referrals += 1;
                emergency_first += usize::from(first);
            } else if first {
                referrals += 1;
            }
        }
        if device && c["correctDeviceIds"][0] == opts["device"][0]["id"] { prefix += 1; }
        let again = g.options(&g.patients[0]);
        for key in ["care","device"] { assert_eq!(opts[key], again[key]); }
    }
    assert!(referrals < 500 && prefix < 14, "{referrals} {prefix}");
    // Preserve the old anti-position gate and independently reject a biased
    // new referral pool, allowing natural small-sample fluctuations.
    assert!(emergency_first * 2 <= emergency_referrals + 8, "emergency {emergency_first}/{emergency_referrals}");
}

#[test]
fn repeated_diagnosis_keeps_only_first_positive_effect() {
    let mut g = care_game(0);
    for _ in 0..5 {
        g.apply(&care_action("diagnosis", json!(["anxiety"]))).unwrap();
    }
    assert_eq!((g.now,g.coins,g.doctor.pending_diagnosis,g.stats.correct_diagnoses), (505,0,15,1));
    assert_eq!(g.view()["doctor"]["stress"], 8);
}

#[test]
fn early_retry_cannot_loop_physical_income() {
    let mut g = Game::default();
    let start = json!({"kind":"start","mode":"campaign","level":1,
        "department":"psychiatry","difficulty":"easy"});
    for round in 0..5 {
        g.apply(&start).unwrap();
        for i in 0..2 { g.apply(&json!({"kind":"physical","i":i})).unwrap(); }
        if round != 2 { g.apply(&json!({"kind":"finish"})).unwrap(); }
        g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        assert_eq!(g.coins, 20);
    }
    g.apply(&json!({"kind":"retry"})).unwrap();
    g.finish(false);
    g.apply(&start).unwrap();
    g.apply(&care_action("physical", json!([]))).unwrap();
    assert_eq!(g.coins, 30);
}

#[test]
fn default_settings_enable_hints_and_skin_fields_with_legacy_save_compat() {
    let mut g = Game::default();
    assert_eq!(g.settings["hintsEnabled"], true);
    assert_eq!(g.settings["patientFaceSkin"], "zhapi");

    g.apply(&json!({"kind":"start","mode":"campaign","level":1,
        "department":"psychiatry","difficulty":"normal"})).unwrap();
    assert!(g.used_hints);
    assert_eq!(g.multiplier(), 0.80);

    // Valid skin updates apply; invalid strings are ignored.
    g.apply(&json!({"kind":"settings","settings":{
        "patientFaceSkin":"pixel"
    }})).unwrap();
    assert_eq!(g.settings["patientFaceSkin"], "pixel");
    g.apply(&json!({"kind":"settings","settings":{
        "patientFaceSkin":"invalid_face"
    }})).unwrap();
    assert_eq!(g.settings["patientFaceSkin"], "pixel");

    // Older saves with hintsEnabled=false and no skin fields keep hints off and backfill patientFaceSkin.
    let mut legacy = serde_json::to_value(&g).unwrap();
    legacy["settings"]["hintsEnabled"] = false.into();
    let settings_obj = legacy["settings"].as_object_mut().unwrap();
    settings_obj.remove("patientFaceSkin");
    let loaded = Game::load(&serde_json::to_string(&legacy).unwrap()).unwrap();
    assert_eq!(loaded.settings["hintsEnabled"], false);
    assert_eq!(loaded.settings["patientFaceSkin"], "zhapi");
}

/// Cover the real campaign clock: no injected patient, edited due time, forced
/// result, or direct settle_ward_plan() call. Isolate the scripted patient
/// from randomly generated walk-ins; separate shift tests verify concurrent
/// returns and terminal critical deaths while waiting.
#[test]
fn huang_ward_public_actions_return_report_and_score_across_difficulties() {
    fn order(g: &mut Game, kind: &str, choices: V) {
        g.apply(&json!({"kind":kind,"i":0,"choices":choices})).unwrap_or_else(|err| panic!("{kind} at {} in {} ({}): {err}", g.now, g.difficulty, g.phase));
    }
    fn wait_while(g: &mut Game, pending: impl Fn(&Patient) -> bool) {
        for _ in 0..128 {
            if !pending(&g.patients[0]) { return; }
            let before = g.now;
            g.apply(&json!({"kind":"standby_until_event"})).unwrap();
            assert!(g.now > before, "wait made no progress at {before}");
        }
        panic!("patient never received a result by {}", g.now);
    }
    for difficulty in ["easy", "normal", "hard", "hell"] {
        let mut g = Game { unlocked:8, ..Game::default() };
        g.apply(&json!({"kind":"start","mode":"campaign","department":"psychiatry","difficulty":difficulty,"level":8})).unwrap();
        let c = g.patients[0].data();
        assert_eq!(c["id"], "psy_acute_toxic_delirium_huang");
        assert_eq!(g.patients.len(), 3, "campaign opener retains all opening slots");
        // This regression measures Huang’s actual public route, not triage of
        // two unrelated random opening patients. Keep the real opener and clock;
        // exclude unrelated walk-ins only in this test fixture.
        g.patients.truncate(1);
        g.next_arrival = 0;
        order(&mut g, "diagnosis", json!([c["correctDiagnosisId"]]));
        order(&mut g, "device", c["correctDeviceIds"].clone());
        order(&mut g, "admit", json!([]));
        order(&mut g, "exam", json!(["renal","abg"]));
        wait_while(&mut g, |p| p.status != "active");
        let plan = &g.options(&g.patients[0])["wardPlan"];
        assert_eq!(plan["missing"], json!([]), "{difficulty}: {plan}");
        for (choices, complete, points) in [
            (json!(["diazepam_iv","nicardipine_iv","supportive_care","icu","renal_support"]), true, 45),
            (json!(["diazepam_iv","icu"]), false, 34),
            (json!(["propranolol","supportive_care","icu","renal_support"]), false, 35),
            (json!(["diazepam_iv","lorazepam_iv","nicardipine_iv","supportive_care","icu","renal_support"]), false, 35)
        ] {
            // Fork independently from one naturally obtained ready-to-submit chart.
            let mut game = g.clone();
            order(&mut game, "ward_plan", choices.clone());
            let due = game.patients[0].ward_plan_due_at;
            assert!(due > game.now);
            assert_eq!(game.patients[0].settled_score, 25);
            assert!(game.apply(&json!({"kind":"discharge","i":0})).is_err());
            game = Game::load(&serde_json::to_string(&game).unwrap()).unwrap();
            assert_eq!(game.patients[0].ward_plan_due_at, due);
            wait_while(&mut game, |p| p.ward_plan_due_at > 0);
            assert_eq!(game.now, due);
            let p = &game.patients[0];
            assert_eq!(p.ward_plan_result["choices"], choices);
            assert_eq!(p.settled_score, points);
            assert_eq!(game.options(p)["wardPlan"]["complete"], complete);
            assert_eq!(game.stats.correct_treatments, i32::from(complete));
            order(&mut game, "discharge", json!([]));
            let report = &game.patients[0].report;
            if complete {
                assert_eq!(report["totalScore"], 100, "{difficulty}: {report}");
                assert_eq!(report["gradeLevel"], "excellent");
                assert_eq!(report["penaltyTotal"], 0);
                assert_eq!(report["rawMax"], 90);
                assert_eq!(report["rawScore"], 90);
                for (key, expected) in [("treatment", 45), ("diagnosis", 25), ("exams", 20)] {
                    let row = report["breakdown"].as_array().unwrap().iter()
                        .find(|row| row["key"] == key).unwrap();
                    assert_eq!(row["score"], expected);
                }
            } else {
                assert!(report["totalScore"].as_i64().unwrap() < 100);
            }
        }
    }
}

#[test]
fn huang_combination_reassessment_and_conflicts_are_safe_across_save() {
    let mut g = ready_ward_patient();
    let act = |kind: &str, choices: V| json!({"kind":kind,"i":0,"choices":choices});
    let mixed = json!(["propranolol","dexmedetomidine","icu"]);
    let before = serde_json::to_value(&g).unwrap();
    assert!(g.apply(&act("ward_plan", mixed)).unwrap_err().contains("互斥"));
    assert_eq!(serde_json::to_value(&g).unwrap(),before);
    assert!(g.apply(&act("ward_plan",json!(["cyproheptadine","icu"]))).unwrap_err().contains("临床复评"));
    assert_eq!(serde_json::to_value(&g).unwrap(),before);
    // The blood assay is available, but neither confirms toxicity nor replaces
    // clinical reassessment. No actual prescription/dose is authored here.
    assert!(g.options(&g.patients[0])["exam"].as_array().unwrap().iter().any(|e| e["id"]=="serotonin_assay"));
    g.apply(&act("exam",json!(["serotonin_assay","psych_behavior"]))).unwrap();
    while g.patients[0].status=="examining" {
        g.apply(&json!({"kind":"standby_until_event"})).unwrap();
    }
    let base=g.clone();
    for optional in ["cyproheptadine","dexmedetomidine"] {
        let mut x=base.clone();
        x.apply(&act("ward_plan",json!(["diazepam_iv","nicardipine_iv","supportive_care","icu","renal_support",optional]))).unwrap();
        while x.patients[0].ward_plan_due_at>0 {x.apply(&json!({"kind":"standby_until_event"})).unwrap();}
        assert_eq!(x.patients[0].settled_score,45);
        assert_eq!(x.patients[0].ward_order_penalty,0);
        assert_eq!(x.stats.correct_treatments,1);
    }
    // Sequential unsafe attempts remain blocked after a save, and an invalid
    // earlier order cannot be concealed by submitting an intermediate plan.
    let mut x=base;
    x.apply(&act("ward_plan",json!(["propranolol"]))).unwrap();
    while x.patients[0].ward_plan_due_at>0 {x.apply(&json!({"kind":"standby_until_event"})).unwrap();}
    x.apply(&act("ward_plan",json!(["supportive_care"]))).unwrap();
    while x.patients[0].ward_plan_due_at>0 {x.apply(&json!({"kind":"standby_until_event"})).unwrap();}
    x=Game::load(&serde_json::to_string(&x).unwrap()).unwrap();
    let before=serde_json::to_value(&x).unwrap();
    assert!(x.apply(&act("ward_plan",json!(["dexmedetomidine","icu"]))).unwrap_err().contains("互斥"));
    assert_eq!(serde_json::to_value(&x).unwrap(),before);
}

#[test]
fn resume_requires_consistent_live_orders_and_progress() {
    let mut g = Game::default();
    g.apply(&json!({"kind":"start","mode":"campaign","department":"psychiatry","difficulty":"normal","level":1})).unwrap();
    let load = |game: &Game| Game::load(&serde_json::to_string(game).unwrap());
    let case = cases().iter().position(|c| c["carePlan"].as_array().is_some_and(|v| !v.is_empty())).unwrap();
    g.patients.truncate(1);
    let p = &mut g.patients[0];
    p.case = case;
    p.status = "referring".into();
    p.slot.clear();
    p.pending_referral = Some(PendingReferral {
        id: cases()[case]["carePlan"][0]["id"].as_str().unwrap().into(),
        due_at: g.now + 10,
    });
    assert!(load(&g).is_ok());
    let mut damaged = g.clone();
    damaged.patients[0].pending_referral = None;
    assert!(load(&damaged).is_err());
    damaged.phase = "handoff".into();
    assert!(load(&damaged).is_ok(), "settled history may retain a cancelled referral");
    let mut wrong = g.clone();
    wrong.patients[0].pending_referral.as_mut().unwrap().id = "missing-plan".into();
    assert!(load(&wrong).is_err());
    g.patients[0].slot = "op-01".into();
    assert!(load(&g).is_err());
    g.patients[0].status = "active".into();
    assert!(load(&g).is_err());
    g.patients[0].pending_referral = None;
    assert!(load(&g).is_ok());
    g.patients.push(g.patients[0].clone());
    assert!(load(&g).is_err());
    g.patients.pop();
    g.progress[0] = 4;
    assert!(load(&g).is_err());
    g.progress[0] = 3;
    g.settings["hintsEnabled"] = "false".into();
    assert!(load(&g).is_err());
}

#[test]
fn dept67_cases_complete_full_authored_routes() {
    let source: Vec<V> = serde_json::from_str(include_str!("../../database/departments/dept67/cases.json")).unwrap();
    assert_eq!(source.len(), 15);
    assert_eq!(&all_cases()[2032..], source.as_slice(), "emergency data or indices changed in runtime");
    let mut completed = 0;
    for difficulty in ["easy", "normal", "hard", "hell"] {
        for (offset, c) in source.iter().enumerate() {
            let mut g = Game {
                phase: "game".into(), now: 480, end: 1020,
                difficulty: difficulty.into(), department: "dept67".into(),
                critical_enabled: true, next_arrival: 2000, isolate_case_route: true, ..Game::default()
            };
            g.settings["hintsEnabled"] = false.into();
            g.spawn(2032 + offset);
            let run = |g: &mut Game, kind: &str, choices: V| {
                g.apply(&care_action(kind, choices)).unwrap_or_else(|err| {
                    panic!("{} / {difficulty} / {kind}: {err}", c["id"]);
                });
                assert_eq!(g.patients.len(), 1, "{} / {difficulty} / {kind}: unrelated arrival", c["id"]);
                assert_ne!(g.phase, "fail", "{} / {difficulty} / {kind}", c["id"]);
                assert_ne!(g.patients[0].status, "deceased", "{} / {difficulty} / {kind}", c["id"]);
            };
            let wait = |g: &mut Game, until: fn(&Patient) -> bool| {
                for _ in 0..150 {
                    if !until(&g.patients[0]) { return; }
                    let before = g.now;
                    run(g, "standby_until_event", json!([]));
                    assert!(before < g.now, "{} / {difficulty}: event wait did not advance", c["id"]);
                }
                panic!("{} / {difficulty}: event wait stalled", c["id"]);
            };
            let exam_ids = c["exams"].as_array().unwrap().iter().map(|e| e["id"].clone()).collect::<Vec<_>>();
            let workup = |g: &mut Game| {
                if !g.patients[0].physical { run(g, "physical", json!([])); }
                let missing = exam_ids.iter().filter(|id| !g.patients[0].exams.iter().any(|e| e["id"] == **id)).cloned().collect::<Vec<_>>();
                if !missing.is_empty() {
                    run(g, "exam", json!(missing));
                    wait(g, |p| p.status == "examining" || p.exam_returning || !p.pending_exams.is_empty());
                }
                assert!(exam_ids.iter().all(|id| g.patients[0].exams.iter().any(|e| e["id"] == *id)), "{} missing exam", c["id"]);
            };
            let admit = |g: &mut Game| {
                if g.patients[0].slot.starts_with("op-") { run(g, "admit", json!([])); }
                assert!(g.patients[0].slot.starts_with("wd-"), "{} missing admission", c["id"]);
            };
            // Noncritical cases complete evidence collection before diagnostics.
            // A critical episode must stabilize without postponing it for slow
            // off-bed workup; the remaining recommended exams follow stabilization.
            let critical = g.patients[0].critical;
            if !critical { workup(&mut g); }
            run(&mut g, "diagnosis", json!([c["correctDiagnosisId"]]));
            assert_eq!(g.patients[0].correct, Some(true));
            let dx = c["diagnosisOptions"].as_array().unwrap().iter().find(|d| d["correct"] == true).unwrap();
            if dx["primaryDept"] != c["department"] {
                run(&mut g, "consult", json!([dx["primaryDept"]]));
                assert!(g.patients[0].consulted);
            }
            if regimens::requires_review(c) {
                run(&mut g, "interview", json!([]));
            }
            // Stabilize with both authored modules, or with support and the
            // authored referral. Do not use a fallback unplanned treatment.
            if !ids(c,"correctDeviceIds").is_empty() {
                run(&mut g, "device", c["correctDeviceIds"].clone());
            }
            if c["wardPlan"].is_object() {
                admit(&mut g);
                workup(&mut g);
                run(&mut g,"ward_plan",json!(["diazepam_iv","nicardipine_iv","supportive_care","icu","renal_support"]));
                wait(&mut g,|p|p.ward_plan_due_at>0);
                assert!(g.patients[0].ward_plan_complete());
            } else if regimens::has_medication_route(c) {
                assert!(!ids(c,"correctDrugIds").is_empty(), "{} missing primary medication", c["id"]);
                run(&mut g, "drug", c["correctDrugIds"].clone());
            } else if let Some(plan) = c["carePlan"].as_array().and_then(|v| v.iter().find(|r| r["correct"] == true)) {
                // Referral must settle via its actual off-bed event, not a
                // forced status edit or manual clock update.
                run(&mut g, "care", json!([plan["id"]]));
                assert!(g.patients[0].pending_referral.is_some());
                wait(&mut g, |p| p.status == "referring" || p.referral_returning);
            }
            assert_eq!(g.patients[0].outcome, "improved", "{} / {difficulty}", c["id"]);
            assert!(g.patients[0].stabilized);
            assert_eq!(g.patients[0].settled_score, 45);
            if critical { workup(&mut g); }
            if c["needsAdmission"] == true || c["surgeryPlan"].is_object() || c["reassessment"].is_object() {
                admit(&mut g);
            }
            if let Some(id) = c["surgeryPlan"]["correctId"].as_str() {
                run(&mut g, "surgery", json!([id]));
                assert!(g.patients[0].surgery_until > 0);
                wait(&mut g, |p| p.surgery_until > 0);
                assert!(g.patients[0].surgery_done);
                assert_eq!(g.stats.successful_surgeries, 1);
            }
            if let Some(review) = c["reassessment"].as_object() {
                if !g.patients[0].interviewed { run(&mut g, "interview", json!([])); }
                assert!(g.patients[0].reassessment_requirements().is_empty(), "{} prerequisites {:?}", c["id"], review.keys());
                let correct = c["reassessment"]["options"].as_array().unwrap().iter().find(|r| r["points"] == 10).unwrap();
                run(&mut g, "reassess", json!([correct["id"]]));
                assert_eq!(g.patients[0].reassessment_result["points"], 10);
            }
            run(&mut g, "discharge", json!([]));
            assert_eq!(g.patients[0].status,"discharged", "{} / {difficulty}", c["id"]);
            let report = &g.patients[0].report;
            assert_eq!(report["totalScore"],100,"{} / {difficulty}: {report}",c["id"]);
            assert_eq!(report["penaltyTotal"],0);
            assert_eq!(g.stats.finished,1);
            let saved = serde_json::to_string(&g).unwrap();
            let restored = Game::load(&saved).unwrap();
            assert_eq!(restored.patients[0].case,2032 + offset);
            assert_eq!(restored.patients[0].report, *report);
            completed += 1;
        }
    }
    assert_eq!(completed, 60);
}
