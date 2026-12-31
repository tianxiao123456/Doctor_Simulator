#!/usr/bin/env python3
"""Data schema and published baseline regression tests; fixtures never edit real data."""
import copy
import json
import os
import re
import shutil
import unicodedata
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VALIDATOR = ROOT / "tools/validate_specialties.py"


class SpecialtyManifestTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="clinic-specialties-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.db = self.root / "database"
        shutil.copytree(ROOT / "database", self.db)

    def read(self, file):
        return json.loads((self.db / file).read_text(encoding="utf-8"))

    def write(self, file, value):
        (self.db / file).write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")

    def mutate_case(self, department, action, predicate=lambda c: True):
        directory = next(entry["directory"] for entry in self.read("manifests/specialties.json")["departments"]
                         if entry["id"] == department)
        path = f"{directory}/cases.json"
        cases = self.read(path)
        case = next(c for c in cases if predicate(c))
        action(case)
        self.write(path, cases)
        return case["id"]

    def result(self, *args):
        return subprocess.run([sys.executable, str(VALIDATOR), "--database", str(self.db), *args],
                              capture_output=True, text=True)

    def reject(self, expected, *args):
        result = self.result(*args)
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertIn(expected, result.stderr, result.stderr)

    def build_result(self):
        path = self.root / "engine"
        path.mkdir(exist_ok=True)
        output = self.root / "out"
        output.mkdir(exist_ok=True)
        env = dict(os.environ, CARGO_MANIFEST_DIR=str(path), OUT_DIR=str(output))
        return subprocess.run([os.environ["SPECIALTY_BUILD_SCRIPT"]], env=env,
                              text=True, capture_output=True)

    def verify_build(self, expected_error=None):
        # The local validation runner supplies the actual compiled build script.
        # Ordinary schema tests remain runnable with Python alone.
        if not os.environ.get("SPECIALTY_BUILD_SCRIPT"):
            return
        result = self.build_result()
        if expected_error is None:
            self.assertEqual(result.returncode, 0, result.stderr)
        else:
            self.assertNotEqual(result.returncode, 0, result.stdout)
            self.assertIn(expected_error, result.stderr)

    def test_device_alternatives_reject_unknown_required_slot(self):
        self.mutate_case("general_internal", lambda c: c.update(
            deviceAlternatives={"glucometer": ["monitor_multi"]}),
            lambda c: c["id"] == "ext_general_internal_dehydration_heat")
        self.reject("deviceAlternatives: unknown required slot")

    def test_device_alternatives_reject_conflicts(self):
        for mapping, message in [
            ({"bp_monitor": ["__invalid__"]}, "unknown ID"),
            ({"bp_monitor": ["bp_monitor"]}, "required/decoy"),
            ({"bp_monitor": ["monitor_multi", "monitor_multi"]}, "duplicated IDs"),
            ({"bp_monitor": []}, "empty"),
        ]:
            with self.subTest(mapping=mapping):
                self.mutate_case("general_internal", lambda c: c.update(deviceAlternatives=mapping),
                    lambda c: c["id"] == "ext_general_internal_dehydration_heat")
                self.reject(message)

    def test_device_alternatives_reject_same_alias_for_multiple_slots(self):
        self.mutate_case("general_internal", lambda c: c.update(
            deviceAlternatives={"bp_monitor": ["monitor_multi"], "glucometer": ["monitor_multi"]}),
            lambda c: c["id"] == "gim_fever_01")
        self.reject("alias reused across slots")

    def test_layout_separates_source_generated_and_frozen_metadata(self):
        manifest_path = self.db / "manifests/specialties.json"
        self.assertTrue(manifest_path.is_file(), "department authority belongs in manifests/")
        manifest = self.read("manifests/specialties.json")
        expected_sources = set()
        frozen_sources = set()
        baseline = self.read("manifests/release-baseline.json")
        for entry in manifest["departments"]:
            directory = entry["directory"]
            directory_name = "otorhinolaryngology" if entry["id"] == "ent" else entry["id"]
            self.assertEqual(directory, f"departments/{directory_name}")
            files = {f"{directory}/{name}" for name in ("cases.json", "drugs.json", "exams.json")}
            expected_sources.update(files)
            if entry["id"] in baseline["departmentOrder"]:
                frozen_sources.update(files)
        shared = {"shared/catalogs.json", "shared/general.json",
                  "shared/simulated-lab-refinements.json", "generated/simulated-labs.json",
                  "manifests/case-index.json"}
        expected_sources.update(shared)
        frozen_sources.update(shared)
        self.assertEqual(set(baseline["fileSha256"]), frozen_sources)
        self.assertEqual(len(frozen_sources), 53)
        self.assertEqual(len(expected_sources), 59)
        self.assertEqual([e["id"] for e in manifest["departments"]], baseline["departmentOrder"] + ["emergency", "dept67"])
        expected_files = expected_sources | {"manifests/specialties.json", "manifests/release-baseline.json"}
        self.assertEqual({p.relative_to(self.db).as_posix() for p in self.db.rglob("*.json")}, expected_files)
        result = self.result()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.verify_build()

    def test_existing_release_and_primary_exceptions(self):
        result = self.result()
        self.assertEqual(result.returncode, 0, result.stderr)
        emergency = self.read("departments/emergency/cases.json")
        emergency_exams = self.read("departments/emergency/exams.json")["checks"]
        self.assertEqual(len(emergency), 200)
        self.assertIn("2047 case IDs", result.stdout)
        self.assertIn(f"{124336 + 200 * len(emergency_exams) + 15 * len(self.read("departments/dept67/exams.json")["checks"])} specialty combinations", result.stdout)
        self.reject("release baseline counts differ", "--release-baseline")

    def test_emergency_has_unique_case_sources_and_diagnoses(self):
        """Audit exact source and diagnosis duplication independently of validator."""
        normalize = lambda value: ''.join(ch for ch in unicodedata.normalize('NFKC',value).casefold() if ch.isalnum())
        def correct_name(c):
            return normalize(next(o["label"] for o in c["diagnosisOptions"] if o["correct"]))

        manifest = self.read("manifests/specialties.json")
        old = [c for entry in manifest["departments"] if entry["id"] not in {"emergency","dept67"}
               for c in self.read(f'{entry["directory"]}/cases.json')]
        self.assertEqual(len(old), 1832)
        existing_names = {correct_name(c) for c in old}
        prior_sources = json.dumps(old,ensure_ascii=False).casefold()
        emergency = self.read("departments/emergency/cases.json")
        self.assertEqual(len(emergency), 200)
        seen_names, seen_sources = set(), set()
        for c in emergency:
            correct = correct_name(c)
            self.assertNotIn(correct, existing_names, c["id"])
            self.assertNotIn(correct, seen_names, c["id"])
            seen_names.add(correct)
            # Published clinical reports, not just "based on example" placeholders.
            provenance = " ".join([c["sourceNote"], *c["referenceUrls"]])
            # Each source has a unique PubMed Central identifier in its citation.
            match = re.search(r"(?<![A-Za-z0-9])PMC\d+(?![A-Za-z0-9])", provenance, re.IGNORECASE)
            self.assertIsNotNone(match, c["id"] + ": missing original report identifier")
            source = match.group(0).casefold()
            self.assertNotIn(source, seen_sources, c["id"])
            self.assertNotIn(source, prior_sources, c["id"])
            seen_sources.add(source)
        self.assertEqual(len(seen_sources), 200)

    def test_legal_append_is_not_constrained_by_historical_50_new_cases(self):
        path = "departments/cardiology/cases.json"
        cases = self.read(path)
        new = copy.deepcopy(cases[0])
        prior = new["id"]
        new["id"] = new["baseCaseId"] = "manifest_fixture_card_append"
        cases.append(new)
        self.write(path, cases)
        path = "departments/cardiology/exams.json"
        exams = self.read(path)
        exams["resultsByCase"][new["id"]] = copy.deepcopy(exams["resultsByCase"][prior])
        self.write(path, exams)
        slots = self.read("manifests/case-index.json")
        self.write("manifests/case-index.json", slots + [[new["id"], None]])
        result = self.result()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("2048 case IDs", result.stdout)
        self.reject("release baseline counts differ", "--release-baseline")
        self.verify_build()

    def test_complete_unregistered_specialty_directory_rejected(self):
        # A document or one non-specialty JSON file isn't itself a catalog.
        (self.db / "reference").mkdir()
        self.write("reference/cases.json", {"description": "standalone fixture"})
        result = self.result()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.verify_build()

        # An actual complete three-file source, accidentally left unregistered.
        forgotten = self.db / "proposal" / "unregistered"
        shutil.copytree(self.db / "departments/cardiology", forgotten)
        self.reject("unregistered specialty directory")
        self.reject("unregistered specialty directory", "--release-baseline")
        self.verify_build("unregistered specialty directory")

    def test_missing_department_directory_has_explicit_source(self):
        shutil.rmtree(self.db / "departments/nephrology")
        self.reject("nephrology: missing/invalid database source")

    def test_missing_catalog_has_explicit_department_file(self):
        (self.db / "departments/cardiology/drugs.json").unlink()
        self.reject("cardiology: missing/invalid database source")

    def test_duplicate_manifest_id(self):
        path = "manifests/specialties.json"
        manifest = self.read(path)
        manifest["departments"].append(manifest["departments"][1])
        self.write(path, manifest)
        self.reject("duplicate ID cardiology")

    def test_duplicate_case_id(self):
        path = "departments/cardiology/cases.json"
        cases = self.read(path)
        self.write(path, cases + [cases[0]])
        self.reject(f"duplicate ID {cases[0]['id']}")

    def test_global_collision_cannot_be_hidden_by_department_filter(self):
        # Editing a case identity also edits its result map so only global
        # uniqueness is incorrect.
        id_in_primary = self.read("departments/psychiatry/cases.json")[0]["id"]
        path = "departments/cardiology/cases.json"
        cases = self.read(path)
        previous = cases[0]["id"]
        cases[0]["id"] = id_in_primary
        self.write(path, cases)
        path = "departments/cardiology/exams.json"
        exams = self.read(path)
        exams["resultsByCase"][id_in_primary] = exams["resultsByCase"].pop(previous)
        self.write(path, exams)
        self.reject("global ID collision", "cardiology")

    def test_diagnosis_must_have_one_correct_id(self):
        cid = self.mutate_case("cardiology", lambda c: c.update(correctDiagnosisId="unknown_dx"))
        self.reject(f"{cid}: exactly one matching diagnosis")

    def test_unknown_drug_device_and_exam_references(self):
        for key, expected in [("correctDrugIds", "correctDrugIds: unknown ID"),
                              ("correctDeviceIds", "correctDeviceIds: unknown ID")]:
            with self.subTest(key=key):
                path = "departments/cardiology/cases.json"
                original = self.read(path)
                self.mutate_case("cardiology", lambda c: c[key].append("unknown_reference"))
                self.reject(expected)
                self.write(path, original)
        self.mutate_case("cardiology", lambda c: c["exams"][0].update(id="unknown_exam"))
        self.reject("incomplete, unknown or conflicting result coverage")

    def test_explicit_required_field(self):
        cid = self.mutate_case("cardiology", lambda c: c.pop("title"))
        self.reject(f"{cid}: missing/invalid required field title")

    def test_care_plan_requires_typed_choices(self):
        self.mutate_case("cardiology", lambda c: c["carePlan"][0].pop("correct"), lambda c: "carePlan" in c)
        self.reject("carePlan option requires label and correct bool")

    def test_ward_plan_exam_reference(self):
        self.mutate_case("psychiatry", lambda c: c["wardPlan"]["requiredExamIds"].append("missing_exam"),
                         lambda c: "wardPlan" in c)
        self.reject("wardPlan.requiredExamIds: unknown ID")

    def test_supplemental_surgery_marker_requires_explicit_true(self):
        self.mutate_case("general_surgery", lambda c: c["surgeryPlan"].update(supplemental="true"),
                         predicate=lambda c: c.get("surgeryPlan") is not None)
        self.reject("surgeryPlan.supplemental must be true")

    def test_observation_route_conflict(self):
        cases = self.read("departments/psychiatry/cases.json")
        review = next(c["reassessment"] for c in cases if "reassessment" in c)
        self.mutate_case("psychiatry", lambda c: c.update(reassessment=review), lambda c: "wardPlan" in c)
        self.reject("staged wardPlan and reassessment are distinct observation routes")

    def test_exact_release_audit_detects_valid_nonstructural_edits(self):
        self.mutate_case("cardiology", lambda c: c.update(title=c["title"] + " synthetic fixture"))
        ordinary = self.result()
        self.assertEqual(ordinary.returncode, 0, ordinary.stderr)
        self.reject("release baseline counts differ", "--release-baseline")

    def test_duplicate_json_key_is_reported_with_source(self):
        path = self.db / "departments/cardiology" / "cases.json"
        raw = path.read_text(encoding="utf-8")
        # Duplicate a key in a single case rather than duplicating an ID row.
        raw = raw.replace('"id":', '"id": "duplicate-field-fixture", "id":', 1)
        path.write_text(raw, encoding="utf-8")
        self.reject("duplicate JSON key: id")

    def test_published_index_prefix_is_immutable(self):
        slots = self.read("manifests/case-index.json")
        slots[0], slots[1] = slots[1], slots[0]
        self.write("manifests/case-index.json", slots)
        self.reject("published prefix changed")
        self.verify_build("published prefix changed")

    def test_frozen_prefix_list_matches_existing_release_fingerprint(self):
        baseline = self.read("manifests/release-baseline.json")
        prefix = baseline["caseIndexPrefix"]
        self.assertEqual(prefix, self.read("manifests/case-index.json")[:baseline["caseCount"]])
        prefix[0], prefix[1] = prefix[1], prefix[0]
        self.write("manifests/release-baseline.json", baseline)
        self.reject("release baseline caseIndexPrefix digest changed")
        self.verify_build("published prefix changed")

    @unittest.skipUnless(os.environ.get("SPECIALTY_BUILD_SCRIPT"), "set SPECIALTY_BUILD_SCRIPT to the compiled Cargo build.rs executable")
    def test_actual_build_generator_reports_missing_file(self):
        path = self.root / "engine"
        path.mkdir()
        output = self.root / "out"
        output.mkdir()
        env = dict(os.environ, CARGO_MANIFEST_DIR=str(path), OUT_DIR=str(output))
        executable = os.environ["SPECIALTY_BUILD_SCRIPT"]
        good = subprocess.run([executable], env=env, text=True, capture_output=True)
        self.assertEqual(good.returncode, 0, good.stderr)
        generated = (output / "specialty_index.rs").read_text()
        self.assertIn("PRIMARY_CASES", generated)
        self.assertIn("cardiology", generated)
        (self.db / "departments/cardiology/cases.json").unlink()
        bad = subprocess.run([executable], env=env, text=True, capture_output=True)
        self.assertNotEqual(bad.returncode, 0, bad.stdout)
        self.assertIn("specialty cardiology: missing database source", bad.stderr)
        self.assertIn("cases.json", bad.stderr)
        # Restore the source and verify the Rust generator independently detects
        # a duplicated stable case identifier before compiling engine code.
        shutil.copy(ROOT / "database" / "departments/cardiology" / "cases.json", self.db / "departments/cardiology")
        path = "departments/cardiology/cases.json"
        cases = self.read(path)
        self.write(path, cases + [cases[0]])
        bad = subprocess.run([executable], env=env, text=True, capture_output=True)
        self.assertNotEqual(bad.returncode, 0)
        self.assertIn(f"duplicate case {cases[0]['id']}", bad.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
