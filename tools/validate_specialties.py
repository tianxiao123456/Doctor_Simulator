#!/usr/bin/env python3
"""Validate all independent specialty databases against the engine's catalogs."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "database"


def unique_fields(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key: {key}")
        result[key] = value
    return result


def read(file):
    return json.loads((ROOT / file).read_text(encoding="utf-8"), object_pairs_hook=unique_fields)


def check(ok, message):
    if not ok:
        raise ValueError(message)


def index(rows, label):
    result = {row["id"]: row for row in rows}
    check(len(result) == len(rows), f"{label} has duplicated IDs")
    return result


def validate_department(department):
    cases = read(f"{department}/cases.json")
    exams = read(f"{department}/exams.json")
    drugs = read(f"{department}/drugs.json")
    general = read("general.json")
    psychiatry = read("psychiatry/cases.json")
    references = read("catalogs.json")
    old = index(general["cases"], "general case")
    old_department = {key: case for key, case in old.items() if case["department"] == department}
    by_case = index(cases, f"{department} case")
    by_exam = index(exams["checks"], "specialty exam")
    by_drug = index(drugs["items"], "specialty drug")
    by_option = index([x for group in exams["groups"] for x in group["options"]], "grouped exam")
    by_device = index(references["devices"], "device")
    by_dept = index(references["departments"], "department")
    surgeries = index(general["surgeries"], "surgery")
    new = set(by_case) - set(old_department)
    check(
        set(old_department) <= set(by_case)
        and len(by_case) == len(old_department) + 50
        and len(new) == 50
        and not new.intersection(set(old) | {row["id"] for row in psychiatry}),
        f"{department}: original IDs and 50 unique new case IDs required",
    )
    check(all(by_case[k]["baseCaseId"] == c["baseCaseId"] for k, c in old_department.items()), "legacy baseCaseId changed")
    check(set(by_exam) == set(by_option), "exam groups and checks disagree")
    check(set(exams["resultsByCase"]) == set(by_case), "exam result case IDs disagree")
    check({e["id"] for e in general["checks"]} <= set(by_exam), "general checks missing")
    for key, item in by_exam.items():
        check(set(item) == {"id", "displayName", "timeCost"}, f"{key} check fields")
        check(item["timeCost"] > 0 and set(by_option[key]) == set(item) | {"pinyinInitials"}
              and all(by_option[key][k] == item[k] for k in item), f"{key} option/check mismatch")
    for key, item in by_drug.items():
        check(
            set(item) == {"id", "displayName", "indication", "category", "pinyin", "pinyinInitials", "tags", "harmful"}
            and item["indication"].endswith("【审】")
            and all(re.fullmatch("[a-z]+", item[k]) for k in ("pinyin", "pinyinInitials")),
            f"{key} invalid drug entry",
        )
    check(isinstance(drugs["rules"], list), "invalid regimen container")
    required = set.intersection(*(set(x) for x in psychiatry))
    for cid, c in by_case.items():
        check(required <= set(c) and c["department"] == department, f"{cid}: case schema")
        check(c["sex"] in {"female", "male"} and len(c["ageRange"]) == 2 and
              0 <= c["ageRange"][0] <= c["ageRange"][1] <= 120, f"{cid}: demographics")
        check(all(type(c[k]) is bool for k in ("critical", "canBecomeCritical", "needsAdmission", "requiresMedicationReview")), cid)
        check((c["needsAdmission"] and c["chartType"] == "admission") or (not c["needsAdmission"] and c["chartType"] == "outpatient"), cid)
        check(all(len(c[k]) == 3 for k in ("faceProgression", "complexityProgression", "labelProgression")), f"{cid}: progression")
        check(1 <= len(c["referenceUrls"]) <= 3 and all(x.startswith("https://") for x in c["referenceUrls"]), f"{cid}: sources")
        fc = c["formalChart"]
        flags = {k for k, v in fc.items() if isinstance(v, str) and v.startswith("【虚构补充】")}
        check(flags == set(fc["fictionalFields"]), f"{cid}: fictionalFields disagrees with markers")
        dx = index(c["diagnosisOptions"], f"{cid} diagnosis")
        check(len(dx) in (4, 5) and [k for k, v in dx.items() if v["correct"]] == [c["correctDiagnosisId"]], f"{cid}: exactly one matching diagnosis")
        check({v["primaryDept"] for v in dx.values()} <= set(by_dept) and
              set(c.get("wardConsultDeptIds", [])) <= set(by_dept), f"{cid}: unknown department")
        check(set(c["correctDeviceIds"]) <= set(by_device), f"{cid}: unknown device")
        positive = set()
        for field in ("correctDrugIds", "effectiveDrugIds", "secondaryDrugIds", "decoyDrugIds"):
            ids = c[field]
            check(len(ids) == len(set(ids)) and set(ids) <= set(by_drug), f"{cid}: {field}")
            if field != "decoyDrugIds":
                positive.update(ids)
        for regimen in c.get("effectiveRegimens", []):
            check(regimen and len(set(regimen)) == len(regimen) and set(regimen) <= set(by_drug), f"{cid}: regimen")
            positive.update(regimen)
        check(not positive.intersection(c["decoyDrugIds"]), f"{cid}: positive/decoy overlap")
        if plan := c.get("surgeryPlan"):
            ids = [plan["correctId"], *plan["decoyIds"]]
            check(len(ids) == len(set(ids)) == 3 and set(ids) <= set(surgeries), f"{cid}: invalid surgery IDs")
        recommended = index(c["exams"], f"{cid} exams")
        optional = exams["resultsByCase"][cid]
        check((3 <= len(recommended) <= 7 if cid in new else bool(recommended)) and not set(recommended) & set(optional)
              and set(recommended) | set(optional) == set(by_exam), f"{cid}: incomplete or conflicting result coverage")
        for exam_id, item in recommended.items():
            check(set(item) == set(by_exam[exam_id]) | {"result"} and all(
                by_exam[exam_id][k] == item[k] for k in by_exam[exam_id]), f"{cid}: {exam_id} exam metadata")
        for result in [*optional.values(), *(x["result"] for x in recommended.values())]:
            check(isinstance(result, str) and result.startswith("【游戏模拟") and len(result.strip()) > 10,
                  f"{cid}: missing or unmarked report")
    print(f"OK [{department}]: {len(by_case)} cases, {len(new)} new, {len(by_drug)} drugs, {len(by_exam)} exams, {len(by_case)*len(by_exam)} case/exam combinations")
    return set(by_case), len(by_case)*len(by_exam)


def main():
    known = {d["id"] for d in read("catalogs.json")["departments"]} - {"psychiatry"}
    filter_depts = set(sys.argv[1:])
    check(filter_depts <= known, "unknown department")
    seen = {c["id"] for c in read("psychiatry/cases.json")}
    n_returns = 0
    for department in sorted(filter_depts or known):
        case_ids, returns = validate_department(department)
        check(not seen & case_ids, f"{department}: global ID collision")
        seen.update(case_ids)
        n_returns += returns
    if not filter_depts:
        check(len(known) == 15 and len(seen) == 1082, "unexpected total")
    print(f"OK: {len(seen)} case IDs including psychiatry, {n_returns} specialty combinations")


if __name__ == "__main__":
    main()
