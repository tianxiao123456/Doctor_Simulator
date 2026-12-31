use serde_json::Value as V;
use std::sync::LazyLock;

fn catalogs_data() -> &'static V {
    static DATA: LazyLock<V> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../database/shared/catalogs.json")).unwrap()
    });
    &DATA
}

fn drugs_data() -> &'static V {
    static DATA: LazyLock<V> = LazyLock::new(|| {
        serde_json::from_str(PRIMARY_DRUGS).unwrap()
    });
    &DATA
}

fn exams_data() -> &'static V {
    static DATA: LazyLock<V> = LazyLock::new(|| {
        serde_json::from_str(PRIMARY_EXAMS)
            .expect("invalid psychiatry exams data")
    });
    &DATA
}

// Psychiatry data is also used separately to build its examination catalog.
pub(crate) fn cases() -> &'static Vec<V> {
    static DATA: LazyLock<Vec<V>> = LazyLock::new(|| {
        serde_json::from_str(PRIMARY_CASES).unwrap()
    });
    &DATA
}

macro_rules! catalog_list {
    ($name:ident, $source:ident, $key:literal) => {
        pub(crate) fn $name() -> &'static Vec<V> {
            $source()[$key].as_array().unwrap()
        }
    };
}

catalog_list!(devices, catalogs_data, "devices");
catalog_list!(departments, catalogs_data, "departments");
catalog_list!(surgeries, catalogs_data, "surgeries");
catalog_list!(abbreviations, catalogs_data, "abbreviations");
catalog_list!(drugs, drugs_data, "items");
catalog_list!(drug_rules, drugs_data, "rules");

fn general() -> &'static V {
    static DATA: LazyLock<V> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../database/shared/general.json")).unwrap()
    });
    &DATA
}

catalog_list!(general_drugs, general, "drugs");
catalog_list!(general_cases, general, "cases");
catalog_list!(all_surgeries, general, "surgeries");

include!(concat!(env!("OUT_DIR"), "/specialty_index.rs"));

struct Specialty {
    cases_source: &'static str,
    drugs_source: &'static str,
    exams_source: &'static str,
    cases: std::sync::OnceLock<Vec<V>>,
    drugs: std::sync::OnceLock<V>,
    exams: std::sync::OnceLock<V>,
    checks: std::sync::OnceLock<Vec<V>>,
}

impl Specialty {
    fn cases(&self) -> &Vec<V> {
        self.cases.get_or_init(|| serde_json::from_str(self.cases_source).expect("invalid specialty cases"))
    }
    fn drugs(&self) -> &V {
        self.drugs.get_or_init(|| serde_json::from_str(self.drugs_source).expect("invalid specialty drugs"))
    }
    fn exams(&self) -> &V {
        self.exams.get_or_init(|| serde_json::from_str(self.exams_source).expect("invalid specialty exams"))
    }
    fn checks(&self) -> &Vec<V> {
        self.checks.get_or_init(|| {
            let mut rows = Vec::new();
            for (i, group) in self.exams()["groups"].as_array().unwrap().iter().enumerate() {
                for mut option in group["options"].as_array().unwrap().iter().cloned() {
                    let id = option["id"].as_str().unwrap();
                    let frequency = self.cases().iter().filter(|c| is_recommended_exam(c, id)).count();
                    option["frequency"] = frequency.into();
                    option["category"] = (if i == 0 { "bedside" } else { "general" }).into();
                    rows.push(option);
                }
            }
            rows
        })
    }
}

fn specialties() -> &'static Vec<(&'static str, Specialty)> {
    static DATA: LazyLock<Vec<(&str, Specialty)>> = LazyLock::new(|| {
        SPECIALTIES.iter().map(|(dept, cases, drugs, exams)| (*dept, Specialty {
            cases_source: cases, drugs_source: drugs, exams_source: exams,
            cases: Default::default(), drugs: Default::default(),
            exams: Default::default(), checks: Default::default(),
        })).collect()
    });
    &DATA
}

fn specialty(dept: &str) -> Option<&'static Specialty> {
    specialties().iter().find(|(id, _)| *id == dept).map(|(_, s)| s)
}

pub(crate) fn has_specialty(c: &V) -> bool {
    c["department"].as_str().and_then(specialty).is_some()
}

pub(crate) fn prescribing_catalog(dept: &str) -> &'static Vec<V> {
    specialty(dept).map_or_else(general_drugs, |s| s.drugs()["items"].as_array().unwrap())
}

/// Exact duplicate in the game's own catalog, not a general medical equivalence.
/// Current orders and display catalog use the one ID referenced by the case rules.
pub(crate) fn canonical_drug_id(id: &str) -> &str {
    match id {
        "epoetin_alpha" => "epoetin",
        _ => id,
    }
}

pub(crate) fn specialty_rules() -> impl Iterator<Item = &'static V> {
    specialties().iter().flat_map(|(_, s)| s.drugs()["rules"].as_array().unwrap().iter())
}

struct CaseCatalog {
    rows: Vec<V>,
    legacy_slots: Vec<usize>,
}

// Each entry is [stable ID, pre-versioning slot]. Append new IDs with a null old slot.
static CASE_CATALOG: LazyLock<CaseCatalog> = LazyLock::new(|| {
    let slots: Vec<(&str, Option<usize>)> =
        serde_json::from_str(include_str!("../../database/manifests/case-index.json")).unwrap();
    let mut by_id = std::collections::HashMap::new();
    for case in cases().iter().chain(specialties().iter().flat_map(|(_, s)| s.cases())) {
        let id = case["id"].as_str().unwrap();
        assert!(by_id.insert(id, case).is_none(), "duplicate case {id}");
    }
    let mut rows = Vec::with_capacity(slots.len());
    let mut legacy_slots = vec![usize::MAX; LEGACY_SLOT_COUNT];
    for (index, (id, old)) in slots.into_iter().enumerate() {
        rows.push(by_id.remove(id).unwrap_or_else(|| panic!("missing or repeated case {id}")).clone());
        if let Some(old) = old {
            assert_eq!(legacy_slots[old], usize::MAX, "duplicate legacy slot {old}");
            legacy_slots[old] = index;
        }
    }
    assert!(!legacy_slots.contains(&usize::MAX), "incomplete legacy case index");
    assert!(by_id.is_empty(), "append new cases to database/manifests/case-index.json");
    CaseCatalog { rows, legacy_slots }
});

pub(crate) fn all_cases() -> &'static [V] {
    &CASE_CATALOG.rows
}

pub(crate) fn legacy_case_index(old: usize) -> Option<usize> {
    CASE_CATALOG.legacy_slots.get(old).copied()
}

#[test]
fn published_slots_match_both_catalog_orders() {
    // Release facts are independent of the editable department manifests. New
    // cases can be appended without re-numbering this original publication.
    let baseline: V = serde_json::from_str(include_str!("../../database/manifests/release-baseline.json")).unwrap();
    let count = |dept: &str| baseline["departmentCounts"][dept].as_u64().unwrap() as usize;
    let original: Vec<_> = cases().iter().take(count(PRIMARY_DEPARTMENT)).chain(general_cases()).collect();
    let ids: std::collections::HashSet<_> =
        original.iter().map(|c| c["id"].as_str().unwrap()).collect();
    let mut legacy = original;
    let mut next = count(PRIMARY_DEPARTMENT);
    for (dept, specialty) in specialties() {
        // The release baseline does not have entries for later departments.
        if baseline["departmentCounts"].get(*dept).is_none() { continue; }
        for case in specialty.cases().iter().take(count(dept)) {
            assert_eq!(all_cases()[next]["id"], case["id"], "{dept} slot {next}");
            next += 1;
            if !ids.contains(case["id"].as_str().unwrap()) {
                legacy.push(case);
            }
        }
    }
    assert_eq!(next, baseline["caseCount"].as_u64().unwrap() as usize);
    assert_eq!(legacy.len(), LEGACY_SLOT_COUNT);
    for (old, case) in legacy.iter().enumerate() {
        assert_eq!(all_cases()[legacy_case_index(old).unwrap()]["id"], case["id"], "{old}");
    }
    assert_eq!(legacy_case_index(LEGACY_SLOT_COUNT), None);
}

pub(crate) fn playable(dept: &str) -> bool {
    departments().iter().any(|d| d["id"] == dept)
        && all_cases().iter().any(|c| c["department"] == dept)
}

pub(crate) fn all_drugs() -> &'static [V] {
    static ALL: LazyLock<Vec<V>> = LazyLock::new(|| {
        let mut seen = std::collections::HashSet::new();
        drugs()
            .iter()
            .chain(general_drugs())
            .chain(specialties().iter().flat_map(|(_, s)| s.drugs()["items"].as_array().unwrap()))
            .filter(|d| {
                let id = d["id"].as_str().unwrap();
                canonical_drug_id(id) == id && seen.insert(id)
            })
            .cloned()
            .collect()
    });
    &ALL
}

// Preserve the canonical catalog for rules and the global drug reference.
// The browser additionally needs the prescribing catalog's label even when
// an order is archived and the patient's current drug options are disabled.
pub(crate) fn display_drugs() -> &'static [V] {
    static DISPLAY: LazyLock<Vec<V>> = LazyLock::new(|| {
        let mut rows = all_drugs().to_vec();
        let index: std::collections::HashMap<_, _> = rows.iter().enumerate()
            .map(|(i, row)| (row["id"].as_str().unwrap().to_owned(), i)).collect();
        for department in departments() {
            let dept = department["id"].as_str().unwrap();
            let catalog = if dept == PRIMARY_DEPARTMENT { drugs() } else { prescribing_catalog(dept) };
            for local in catalog {
                let Some(&i) = local["id"].as_str().and_then(|id| index.get(id)) else { continue };
                if let Some(label) = local["displayName"].as_str() {
                    if rows[i]["displayName"].as_str() != Some(label) {
                        rows[i]["prescribingLabels"][dept] = label.into();
                    }
                }
            }
        }
        rows
    });
    &DISPLAY
}

pub(crate) fn surgery_plan(c: &V) -> &'static V {
    if let Some(s) = c["department"].as_str().and_then(specialty) {
        // Only explicit plans for the upgraded case are playable.
        if let Some(row) = s.cases().iter().find(|row| row["id"] == c["id"]) {
            return &row["surgeryPlan"];
        }
    }
    &general()["plans"][c["id"].as_str().unwrap()]
}

pub(crate) fn surgery_choices(c: &V) -> Vec<&'static V> {
    if c["department"] == PRIMARY_DEPARTMENT {
        return surgeries().iter().collect();
    }
    let plan = surgery_plan(c);
    if has_specialty(c) && plan.is_null() {
        return Vec::new();
    }
    let choices = match plan["correctId"].as_str() {
        Some(correct) => {
            let mut choices = ids(plan, "decoyIds");
            choices.push(correct.to_owned());
            choices
        }
        None => ids(&general()["decoys"], c["department"].as_str().unwrap()),
    };
    choices
        .into_iter()
        .map(|id| {
            all_surgeries()
                .iter()
                .find(|s| s["id"] == id)
                .expect("unknown surgery")
        })
        .collect()
}

/// The additional serotonin assay is an authored, case-local optional workup.
pub(crate) fn exam_available_for_case(c: &V, id: &str) -> bool {
    id != "serotonin_assay" || matches!(c["id"].as_str(), Some("psy_acute_toxic_delirium_huang" | "dept67_huang"))
}

pub(crate) fn checks_for(dept: &str) -> &'static Vec<V> {
    if dept == PRIMARY_DEPARTMENT {
        return checks();
    }
    if let Some(s) = specialty(dept) {
        return s.checks();
    }
    static BY_DEPT: LazyLock<std::collections::HashMap<String, Vec<V>>> = LazyLock::new(|| {
        let mut catalogs = std::collections::HashMap::new();
        for case in general_cases() {
            let dept = case["department"].as_str().unwrap();
            let list = catalogs
                .entry(dept.to_owned())
                .or_insert_with(|| general()["checks"].as_array().unwrap().clone());
            for check in list {
                if is_recommended_exam(case, check["id"].as_str().unwrap()) {
                    check["frequency"] = (check["frequency"].as_u64().unwrap_or(0) + 1).into();
                }
            }
        }
        catalogs
    });
    &BY_DEPT[dept]
}

pub(crate) fn workup_results(c: &V) -> &V {
    let data = c["department"].as_str().and_then(specialty).map_or_else(exams_data, Specialty::exams);
    &data["resultsByCase"][c["id"].as_str().unwrap_or_default()]
}

pub(crate) fn is_recommended_exam(c: &V, id: &str) -> bool {
    c["exams"]
        .as_array()
        .is_some_and(|items| items.iter().any(|e| e["id"] == id))
}

pub(crate) fn is_standardized_scale(id: &str) -> bool {
    matches!(
        id,
        "phq9" | "gad7" | "panss" | "ymrs" | "ybocs" | "mmse_moca"
    )
}

pub(crate) fn counts_as_workup(c: &V, id: &str) -> bool {
    // Full synthetic coverage is not an indication to order every test.
    !has_specialty(c)
        && !is_standardized_scale(id) && !is_recommended_exam(c, id) && workup_results(c)[id].is_string()
}

pub(crate) fn checks() -> &'static Vec<V> {
    static DATA: LazyLock<Vec<V>> = LazyLock::new(|| {
        let source = exams_data();
        let mut list: Vec<V> = vec![];
        for g in source["groups"].as_array().unwrap() {
            for mut item in g["options"].as_array().unwrap().clone() {
                item["category"] = match g["title"].as_str() {
                    Some("精神状态评估") => "mental_state",
                    Some("精神科常用量表与专项检查") => "psychiatry_scale",
                    _ => "general",
                }
                .into();
                list.push(item);
            }
        }
        // 补足病历独有的项目。检查目录只带名称和耗时，绝不跨患者复用结果。
        for c in cases() {
            for e in c["exams"].as_array().unwrap() {
                if !list.iter().any(|o| o["id"] == e["id"]) {
                    list.push(serde_json::json!({"id":e["id"],"displayName":e["displayName"],"timeCost":e["timeCost"],"category":"general"}));
                }
            }
        }
        // Optional workup only expands the order menu, never the recommended frequency.
        for exam in source["checks"].as_array().expect("missing workup checks") {
            if !list.iter().any(|item| item["id"] == exam["id"]) {
                let mut item = exam.clone();
                item["category"] = "general".into();
                list.push(item);
            }
        }
        for item in &mut list {
            let frequency = cases()
                .iter()
                .filter(|c| {
                    c["exams"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .any(|e| e["id"] == item["id"])
                })
                .count();
            item["frequency"] = frequency.into();
        }
        list.sort_by_key(|v| std::cmp::Reverse(v["frequency"].as_u64()));
        list
    });
    &DATA
}
fn simulated_lab_data() -> &'static V {
    static DATA: LazyLock<V> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../database/generated/simulated-labs.json"))
            .expect("invalid simulated lab reports")
    });
    &DATA
}

fn lab_alias(id: &str) -> &'static [&'static str] {
    match id {
        "renal" | "bun" => &["renal", "bun"],
        "cmp" | "electrolytes" => &["cmp", "electrolytes"],
        "ctn" | "trop" => &["ctn", "trop"],
        "hepatic" | "lf_panel" => &["hepatic", "lf_panel"],
        _ => &[],
    }
}

// Read-only report resolution: recommendations, scoring, scheduling and the arrival chart
// deliberately do not consult the simulated table.
pub(crate) fn exam_result(c: &V, id: &str) -> String {
    let key = c["id"].as_str().unwrap_or_default();
    let table = simulated_lab_data();
    if has_specialty(c) {
        return c["exams"].as_array().unwrap().iter()
            .find(|row| row["id"] == id)
            .and_then(|row| row["result"].as_str())
            .or_else(|| workup_results(c)[id].as_str())
            .unwrap_or("暂无检查结果").to_owned();
    }
    let authored = |requested: &str| {
        let result = c["exams"]
            .as_array()?
            .iter()
            .find(|e| e["id"] == requested)
            .and_then(|e| e["result"].as_str())
            .filter(|s| !s.trim().is_empty())?;
        let patch = &table["refinementsByCase"][key][requested];
        if patch["prior"].as_str() == Some(result) {
            return patch["result"].as_str().or(Some(result));
        }
        Some(result)
    };

    authored(id)
        .or_else(|| workup_results(c)[id].as_str().filter(|s| !s.trim().is_empty()))
        .or_else(|| {
            // Only the general catalog has no separate workup reports. Psychiatry can
            // author distinct timing/notes for aliases, including intentional gaps.
            if c["department"] != PRIMARY_DEPARTMENT {
                return lab_alias(id).iter().find_map(|alias| authored(alias));
            }
            None
        })
        .or_else(|| {
            let canonical = lab_alias(id).first().copied().unwrap_or(id);
            table["fillsByCase"][key][canonical].as_str()
        })
        .unwrap_or("暂无检查结果")
        .into()
}
pub(crate) fn ids(c: &V, key: &str) -> Vec<String> {
    c[key]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|v| v.as_str().map(str::to_owned))
        .collect()
}
