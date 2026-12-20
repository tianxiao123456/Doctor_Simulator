use serde_json::Value as V;
use std::sync::LazyLock;

fn catalogs_data() -> &'static V {
    static DATA: LazyLock<V> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../database/catalogs.json")).unwrap()
    });
    &DATA
}

fn drugs_data() -> &'static V {
    static DATA: LazyLock<V> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../database/psychiatry/drugs.json")).unwrap()
    });
    &DATA
}

fn exams_data() -> &'static V {
    static DATA: LazyLock<V> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../database/psychiatry/exams.json"))
            .expect("invalid psychiatry exams data")
    });
    &DATA
}

// The original 220 indices are part of the save format. Never interleave
// imported cases with this block or reorder them by department.
pub(crate) fn cases() -> &'static Vec<V> {
    static DATA: LazyLock<Vec<V>> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../database/psychiatry/cases.json")).unwrap()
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
        serde_json::from_str(include_str!("../../database/general.json")).unwrap()
    });
    &DATA
}

catalog_list!(general_drugs, general, "drugs");
catalog_list!(general_cases, general, "cases");
catalog_list!(all_surgeries, general, "surgeries");

pub(crate) fn all_cases() -> &'static [V] {
    static ALL: LazyLock<Vec<V>> =
        LazyLock::new(|| cases().iter().chain(general_cases()).cloned().collect());
    &ALL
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
            .filter(|d| seen.insert(d["id"].as_str().unwrap()))
            .cloned()
            .collect()
    });
    &ALL
}

pub(crate) fn surgery_plan(c: &V) -> &'static V {
    &general()["plans"][c["id"].as_str().unwrap()]
}

pub(crate) fn surgery_choices(c: &V) -> Vec<&'static V> {
    if c["department"] == "psychiatry" {
        return surgeries().iter().collect();
    }
    let plan = surgery_plan(c);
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

pub(crate) fn checks_for(dept: &str) -> &'static Vec<V> {
    if dept == "psychiatry" {
        return checks();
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
    &exams_data()["resultsByCase"][c["id"].as_str().unwrap_or_default()]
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
    !is_standardized_scale(id) && !is_recommended_exam(c, id) && workup_results(c)[id].is_string()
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
        serde_json::from_str(include_str!("../../database/simulated-labs.json"))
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
            if c["department"] != "psychiatry" {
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
