use super::*;

pub(super) const INDEX_VERSION: u32 = 1;

fn old_slot(value: &V) -> Option<usize> {
    value.as_u64()?.try_into().ok()
}

// All unversioned releases used the same slots, including the original 332
// and subsequent append-only releases. Never infer the version from a maximum.
fn migrate_cases(data: &mut V) -> Result<usize, String> {
    let patients = data.get_mut("patients").and_then(V::as_array_mut).ok_or("缺少患者记录")?;
    for patient in patients {
        let old = old_slot(&patient["case"]).ok_or("患者的病例编号无效")?;
        let index = legacy_case_index(old).ok_or("无法匹配患者的病例编号")?;
        patient["legacy_display_index"] = old.into();
        patient["case"] = index.into();
    }

    let mut skipped = 0;
    for field in ["collection", "recent_cases"] {
        if let Some(entries) = data.get_mut(field).and_then(V::as_array_mut) {
            let before = entries.len();
            entries.retain_mut(|slot| {
                if let Some(index) = old_slot(slot).and_then(legacy_case_index) {
                    *slot = index.into();
                    true
                } else {
                    false
                }
            });
            skipped += before - entries.len();
        }
    }
    if let Some(variants) = data.get_mut("variants").and_then(V::as_object_mut) {
        // Move into a fresh map so a new slot cannot overwrite another old key.
        for (key, ids) in std::mem::take(variants) {
            if let Some(index) = key.parse().ok().and_then(legacy_case_index) {
                variants.insert(index.to_string(), ids);
            } else {
                skipped += 1;
            }
        }
    }
    data["case_index_version"] = INDEX_VERSION.into();
    Ok(skipped)
}

impl Game {
    pub fn load(s: &str) -> Result<Self, String> {
        Self::load_with_migration(s).map(|(game, _)| game)
    }

    // Some(count) means the browser must preserve the original before saving.
    pub(crate) fn load_with_migration(s: &str) -> Result<(Self, Option<usize>), String> {
        let mut data: V = serde_json::from_str(s).map_err(|e| e.to_string())?;
        let skipped = match data.get("case_index_version") {
            None => Some(migrate_cases(&mut data)?),
            Some(version) if version == INDEX_VERSION => None,
            _ => return Err("无法识别存档的病例索引版本".into()),
        };
        let game = serde_json::from_value(data).map_err(|e| e.to_string())?;
        Ok((Self::validate_save(game)?, skipped))
    }
}
