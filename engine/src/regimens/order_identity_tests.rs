use super::super::*;

const AFFECTED: [(&str, usize); 9] = [
    ("ext_psychiatry_0ef4c4e1", 8),
    ("ext_psychiatry_29ba1ed3", 3),
    ("ext_psychiatry_2b86c564", 4),
    ("ext_psychiatry_488f8c7c", 2),
    ("ext_psychiatry_8ee3cd41", 6),
    ("ext_psychiatry_aabbd318", 28),
    ("ext_psychiatry_de06fcb2", 5),
    ("ext_psychiatry_dfe3a2e3", 2),
    ("ext_psychiatry_fb5ca0bf", 2),
];

fn reviewed_game(id: &str) -> Game {
    let index = all_cases().iter().position(|c| c["id"] == id).unwrap();
    let c = &all_cases()[index];
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        next_arrival: 1000,
        department: c["department"].as_str().unwrap().into(),
        difficulty: "hard".into(),
        ..Game::default()
    };
    g.spawn(index);
    g.patients[0].critical = false;
    g.patients[0].countdown = 0;
    g.patients[0].deterioration = 1e6;
    g.patients[0].progression = 1e6;
    g.apply(&json!({"kind":"diagnosis","i":0,"choices":[c["correctDiagnosisId"]]}))
        .unwrap();
    if regimens::requires_review(c) {
        g.apply(&json!({"kind":"physical","i":0,"choices":[]}))
            .unwrap();
        g.apply(&json!({"kind":"interview","i":0,"choices":[]}))
            .unwrap();
    }
    g
}

#[test]
fn previously_unsubmittable_sixty_authored_regimens_can_all_settle_for_45() {
    let mut rejected = Vec::new();
    let mut attempted = 0;
    for (id, expectation) in AFFECTED {
        let base = reviewed_game(id);
        let c = base.patients[0].data();
        let rows = c["effectiveRegimens"].as_array().unwrap();
        assert_eq!(rows.len(), expectation, "{id}: authored alternatives");
        let opts = base.options(&base.patients[0]);
        for plan in rows {
            let selected = plan.as_array().unwrap();
            assert!(selected.len() > 1, "{id}: expected combination");
            assert!(
                selected.iter().all(|drug| opts["drug"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|o| o["id"] == *drug)),
                "{id}: option unavailable"
            );
            attempted += 1;
            let mut g = base.clone();
            if let Err(error) = g.apply(&json!({"kind":"drug","i":0,"choices":plan})) {
                rejected.push(format!("{id}:{plan}: {error}"));
                continue;
            }
            if !c["correctDeviceIds"].as_array().unwrap().is_empty() {
                g.apply(&json!({"kind":"device","i":0,"choices":c["correctDeviceIds"]}))
                    .unwrap();
            }
            assert_eq!(g.patients[0].outcome, "improved", "{id}:{plan}");
            assert_eq!(g.patients[0].settled_score, 45, "{id}:{plan}");
            assert_eq!(g.stats.correct_treatments, 1, "{id}:{plan}");
            assert_eq!(
                g.patients[0].settled_drugs,
                serde_json::from_value::<Vec<String>>(plan.clone()).unwrap(),
                "{id}:{plan}"
            );
        }
    }
    assert_eq!(attempted, 60);
    assert!(
        rejected.is_empty(),
        "{} rejected of {attempted}, first: {:?}",
        rejected.len(),
        rejected.first()
    );
    for (id, _) in AFFECTED {
        let g = reviewed_game(id);
        assert_eq!(
            g.options(&g.patients[0])["treatment"]["selectionMode"],
            "multiple",
            "{id}"
        );
    }
}

#[test]
fn unaffected_single_selection_cases_reject_combined_choices_without_mutation() {
    let unaffected: Vec<_> = all_cases()
        .iter()
        .filter(|c| {
            c["department"] != "dept67" && c["medicationSelectionMode"] == "single"
                && !AFFECTED.iter().any(|(id, _)| c["id"] == *id)
        })
        .collect();
    assert_eq!(unaffected.iter().filter(|c| c["department"] != "emergency").count(), 116);
    let source: Vec<V> = serde_json::from_str(include_str!("../../../database/departments/emergency/cases.json")).unwrap();
    let emergency_single = source.iter().filter(|c| c["medicationSelectionMode"] == "single").count();
    assert_eq!(unaffected.len(), 116 + emergency_single);
    for c in unaffected {
        let id = c["id"].as_str().unwrap();
        let mut g = reviewed_game(id);
        let options = g.options(&g.patients[0]);
        if options["treatment"]["canOrderDrug"] != true {
            continue;
        }
        assert_eq!(options["treatment"]["selectionMode"], "single", "{id}");
        let choices: Vec<_> = options["drug"]
            .as_array()
            .unwrap()
            .iter()
            .take(2)
            .map(|d| d["id"].clone())
            .collect();
        assert_eq!(choices.len(), 2, "{id}");
        let before = serde_json::to_value(&g).unwrap();
        assert_eq!(
            g.apply(&json!({"kind":"drug","i":0,"choices":choices})),
            Err("请选择一项".into()),
            "{id}"
        );
        assert_eq!(serde_json::to_value(&g).unwrap(), before, "{id}");
    }
}

#[test]
fn duplicate_legacy_drug_label_is_one_prescription_option_in_each_affected_catalog() {
    for id in ["neph_dkd_01", "onc_fn_01", "hem_aml_01"] {
        let g = reviewed_game(id);
        let label = "重组人促红素注射液（益比奥）";
        // The two authored entries are exactly equal apart from their IDs.
        let catalog = prescribing_catalog(&g.department);
        let mut canonical = catalog
            .iter()
            .find(|d| d["id"] == "epoetin")
            .unwrap()
            .clone();
        let mut alias = catalog
            .iter()
            .find(|d| d["id"] == "epoetin_alpha")
            .unwrap()
            .clone();
        canonical.as_object_mut().unwrap().remove("id");
        alias.as_object_mut().unwrap().remove("id");
        assert_eq!(canonical, alias, "{id}");
        let choices = g.options(&g.patients[0])["drug"]
            .as_array()
            .unwrap()
            .clone();
        let offered: Vec<_> = choices
            .iter()
            .filter(|d| d["displayName"] == label)
            .map(|d| d["id"].clone())
            .collect();
        assert_eq!(offered, vec![json!("epoetin")], "{id}");
    }
    // The current encyclopedia/display catalogue also contains only one row.
    let shown: Vec<_> = all_drugs()
        .iter()
        .filter(|d| d["displayName"] == "重组人促红素注射液（益比奥）")
        .map(|d| d["id"].clone())
        .collect();
    assert_eq!(shown, vec![json!("epoetin")]);
}

#[test]
fn duplicate_drug_id_and_canonical_id_have_identical_nephropathy_score() {
    for hints in [false, true] {
        let base = reviewed_game("neph_dkd_01");
        for id in ["epoetin", "epoetin_alpha"] {
            let mut g = base.clone();
            g.apply(&json!({"kind":"settings","settings":{"hintsEnabled":hints}}))
                .unwrap();
            g.apply(&json!({"kind":"drug","i":0,"choices":["irbesartan","dapagliflozin",id]}))
                .unwrap();
            assert_eq!(g.patients[0].outcome, "improved", "{id}");
            assert_eq!(g.patients[0].settled_score, 45, "{id}");
            assert_eq!(
                g.patients[0].settled_drugs,
                ["irbesartan", "dapagliflozin", "epoetin"],
                "{id}"
            );
        }
    }
}

#[test]
fn a_canonical_drug_and_its_alias_cannot_be_double_selected() {
    let mut g = reviewed_game("neph_dkd_01");
    let before = serde_json::to_value(&g).unwrap();
    assert!(g.apply(&json!({"kind":"drug","i":0,"choices":["irbesartan","dapagliflozin","epoetin","epoetin_alpha"]})).is_err());
    assert_eq!(serde_json::to_value(&g).unwrap(), before);
}

#[test]
fn stale_alias_cannot_open_a_drug_absent_from_the_current_catalog() {
    let mut g = reviewed_game("gs_appendicitis_01");
    let before = serde_json::to_value(&g).unwrap();
    assert!(g
        .apply(&json!({"kind":"drug","i":0,"choices":["epoetin_alpha"]}))
        .is_err());
    assert_eq!(serde_json::to_value(&g).unwrap(), before);
}
