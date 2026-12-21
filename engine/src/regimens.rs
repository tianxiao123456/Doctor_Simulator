use super::*;
use std::collections::HashSet;
use std::sync::LazyLock;

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Evidence {
    field: String,
    excerpt: String,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "snake_case")]
enum TrialOutcome {
    Intolerance,
    InadequateResponse,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Trial {
    drug_id: String,
    outcome: TrialOutcome,
    evidence: Vec<Evidence>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Rule {
    id: String,
    case_id: String,
    diagnosis_id: String,
    label: String,
    drug_ids: Vec<String>,
    line: usize,
    reviewed_for_game: bool,
    replace_legacy: bool,
    requires_physical: bool,
    source: String,
    trials: Vec<Trial>,
}

impl Rule {
    fn supports_case(&self, case: &V, known: &HashSet<&str>) -> bool {
        if !self.reviewed_for_game
            || !(2..=3).contains(&self.line)
            || self.id.trim().is_empty()
            || self.label.trim().is_empty()
            || !self.source.starts_with("https://")
            || case["id"] != self.case_id
            || case["correctDiagnosisId"] != self.diagnosis_id
            || self.drug_ids.is_empty()
            || self.drug_ids.iter().collect::<HashSet<_>>().len() != self.drug_ids.len()
            || !self.drug_ids.iter().all(|id| {
                id != "no_drug"
                    && known.contains(id.as_str())
                    && !ids(case, "decoyDrugIds").contains(id)
            })
        {
            return false;
        }
        let distinct_trials: HashSet<_> = self
            .trials
            .iter()
            .filter(|trial| {
                !trial.drug_id.trim().is_empty()
                    && matches!(
                        trial.outcome,
                        TrialOutcome::Intolerance | TrialOutcome::InadequateResponse
                    )
                    && !trial.evidence.is_empty()
                    && trial.evidence.iter().all(|e| {
                        matches!(
                            e.field.as_str(),
                            "pastHistory" | "presentIllness" | "specialtyExam"
                        ) && !e.excerpt.trim().is_empty()
                            && case["formalChart"][&e.field]
                                .as_str()
                                .is_some_and(|text| text.contains(&e.excerpt))
                    })
            })
            .map(|trial| &trial.drug_id)
            .collect();
        distinct_trials.len() >= self.line - 1
    }
}

fn rules() -> &'static [Rule] {
    static RULES: LazyLock<Vec<Rule>> = LazyLock::new(|| {
        drug_rules()
            .iter()
            .chain(specialty_rules())
            .cloned()
            .map(|row| serde_json::from_value(row).expect("invalid reviewed medication rule"))
            .collect()
    });
    &RULES
}

fn known_drugs() -> &'static HashSet<&'static str> {
    static KNOWN: LazyLock<HashSet<&str>> =
        LazyLock::new(|| all_drugs().iter().filter_map(|d| d["id"].as_str()).collect());
    &KNOWN
}

#[derive(Clone, Debug)]
pub(crate) struct ScoredPlan {
    pub(crate) drugs: Vec<String>,
    pub(crate) penalty: i32,
    pub(crate) tier: &'static str,
}

pub(crate) fn requires_review(case: &V) -> bool {
    case["requiresMedicationReview"]
        .as_bool()
        .unwrap_or_else(|| case["medicationReview"].is_string())
}

pub(crate) fn single_selection(case: &V) -> bool {
    match case["medicationSelectionMode"].as_str() {
        Some("single") => true,
        Some("multiple") => false,
        _ => case["medicationReview"].is_string(),
    }
}

pub(crate) fn medication_note(case: &V) -> Option<&str> {
    case["medicationNote"]
        .as_str()
        .or_else(|| case["medicationReview"].as_str())
}

fn declared_rules(case: &V) -> impl Iterator<Item = &'static Rule> + '_ {
    rules().iter().filter(|rule| {
        rule.reviewed_for_game
            && case["id"] == rule.case_id
            && case["correctDiagnosisId"] == rule.diagnosis_id
    })
}

pub(crate) fn restricted_drug(case: &V, id: &str) -> bool {
    declared_rules(case).any(|rule| rule.drug_ids.iter().any(|drug| drug == id))
}

pub(crate) fn has_medication_route(case: &V) -> bool {
    ["correctDrugIds", "effectiveDrugIds", "secondaryDrugIds"]
        .into_iter()
        .any(|key| !ids(case, key).is_empty())
        || case["effectiveRegimens"]
            .as_array()
            .is_some_and(|rows| !rows.is_empty())
        || declared_rules(case).next().is_some()
}

fn rule_ready(rule: &Rule, p: &Patient) -> bool {
    p.medication_ready()
        && p.correct == Some(true)
        && p.diagnosis == rule.diagnosis_id
        && (!rule.requires_physical || p.physical)
}

fn supported_rules(case: &V) -> Vec<&'static Rule> {
    rules()
        .iter()
        .filter(|r| r.supports_case(case, known_drugs()))
        .collect()
}

// Keep the legacy answer unless explicitly replaced for this exact case.
// Used for "common drugs" and hints so alternatives are not spoiled in the UI.
pub(crate) fn primary_plans(p: &Patient) -> Vec<Vec<String>> {
    let case = p.data();
    let supported = supported_rules(case);
    let mut result = Vec::new();
    let legacy = ids(case, "correctDrugIds");
    if !declared_rules(case).any(|r| r.replace_legacy)
        && !legacy.iter().any(|id| restricted_drug(case, id))
    {
        result.push(legacy);
    }
    result.extend(
        supported
            .into_iter()
            .filter(|r| rule_ready(r, p))
            .map(|r| r.drug_ids.clone()),
    );
    result
}

pub(crate) fn scored_plans(p: &Patient) -> Vec<ScoredPlan> {
    let case = p.data();
    let supported = supported_rules(case);
    let decoys = ids(case, "decoyDrugIds");
    let mut result = Vec::new();
    if has_medication_route(case) && !p.medication_ready() {
        return result;
    }
    let legacy = ids(case, "correctDrugIds");
    let replaced = declared_rules(case).any(|r| r.replace_legacy);
    if !replaced && !legacy.iter().any(|id| restricted_drug(case, id)) {
        result.push(ScoredPlan {
            drugs: legacy,
            penalty: 0,
            tier: "first_line",
        });
    }
    for r in &supported {
        if rule_ready(r, p) {
            result.push(ScoredPlan {
                drugs: r.drug_ids.clone(),
                penalty: 0,
                tier: "effective",
            });
        }
    }
    // If a reviewed replacement rule gates this case on physical exam (e.g. EPS detection),
    // also require diagnosis + physical exam before activating case-level alternatives.
    let requires_gate = declared_rules(case).any(|r| r.replace_legacy && r.requires_physical);
    if requires_gate && !(p.correct == Some(true) && p.physical) {
        return result;
    }
    if let Some(regimens) = case["effectiveRegimens"].as_array() {
        for reg in regimens {
            let list: Vec<String> = reg
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|v| v.as_str().map(str::to_owned))
                .collect();
            if !list.is_empty()
                && !list
                    .iter()
                    .any(|id| decoys.contains(id) || restricted_drug(case, id))
            {
                result.push(ScoredPlan {
                    drugs: list,
                    penalty: 0,
                    tier: "effective",
                });
            }
        }
    }
    for id in ids(case, "effectiveDrugIds") {
        if !decoys.contains(&id) && !restricted_drug(case, &id) {
            result.push(ScoredPlan {
                drugs: vec![id],
                penalty: 0,
                tier: "effective",
            });
        }
    }
    for id in ids(case, "secondaryDrugIds") {
        if !decoys.contains(&id) && !restricted_drug(case, &id) {
            result.push(ScoredPlan {
                drugs: vec![id],
                penalty: 10,
                tier: "secondary",
            });
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn third_line_requires_two_distinct_documented_trials_and_rejects_unreviewed_or_conflicting_rules(
    ) {
        let rule = &rules()[0];
        let case = cases().iter().find(|c| c["id"] == rule.case_id).unwrap();
        assert!(rules().iter().all(|r| r.supports_case(case, known_drugs())));
        let mut a = rule.clone();
        a.line = 3;
        a.trials.push(a.trials[0].clone());
        assert!(!a.supports_case(case, known_drugs()));
        a.trials[1].drug_id = "drug_b".into();
        a.trials[1].outcome = TrialOutcome::InadequateResponse;
        a.trials[1].evidence = vec![Evidence {
            field: "pastHistory".into(),
            excerpt: "已记录另一种药的足量足疗程治疗无效".into(),
        }];
        assert!(!a.supports_case(case, known_drugs()));
        let mut fixture = case.clone();
        fixture["formalChart"]["pastHistory"] = json!("已记录另一种药的足量足疗程治疗无效");
        assert!(a.supports_case(&fixture, known_drugs()));
        a.reviewed_for_game = false;
        assert!(!a.supports_case(&fixture, known_drugs()));
        a.reviewed_for_game = true;
        a.drug_ids.push("haloperidol".into());
        assert!(!a.supports_case(&fixture, known_drugs()));
    }
}
