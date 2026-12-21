use std::{env, fs, path::PathBuf};

fn main() {
    // Save slots are assigned by database/case-index.json, independently of load order.
    let departments = [
        "cardiology", "nephrology", "neurology", "neurosurgery", "endocrinology",
        "gastroenterology", "oncology", "immunology", "pulmonology", "ent",
        "dermatology", "general_internal", "general_surgery", "hematology", "hepatobiliary",
    ];
    let db = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap()).join("../database");
    println!("cargo:rerun-if-changed={}", db.display());
    let mut code = String::from("const SPECIALTIES: &[(&str, &str, &str, &str)] = &[\n");
    for department in departments {
        let dir = db.join(department);
        if !dir.exists() {
            continue; // Data completeness tests require all catalogs in the release branch.
        }
        let [cases, drugs, exams] = ["cases.json", "drugs.json", "exams.json"].map(|name| {
            dir.join(name).canonicalize().expect("incomplete specialty directory")
        });
        code.push_str(&format!(
            "({department:?}, include_str!({cases:?}), include_str!({drugs:?}), include_str!({exams:?})),\n"
        ));
    }
    code.push_str("];\n");
    fs::write(PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("specialty_index.rs"), code).unwrap();
}
