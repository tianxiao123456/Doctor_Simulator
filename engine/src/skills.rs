use super::*;

pub(super) const COSTS: [i32; 10] = [60, 140, 240, 600, 720, 840, 960, 1080, 1200, 1320];

pub(super) const INTUITION_CHANCE: [u8; 5] = [60, 70, 80, 85, 90];
pub(super) const INTUITION_MAX: u8 = INTUITION_CHANCE.len() as u8;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub(super) struct Skills {
    pub insight: u8,
    pub intuition: u8,
    pub proficiency: u8,
}

impl Skills {
    pub fn valid(&self) -> bool {
        self.intuition <= INTUITION_MAX
            && [self.insight, self.proficiency]
                .iter()
                .all(|&level| usize::from(level) <= COSTS.len())
    }
}

impl Game {
    pub(super) fn upgrade(&mut self, skill: &str) -> Result<(), String> {
        let (level, name) = match skill {
            "insight" => (&mut self.skills.insight, "洞察"),
            "intuition" => (&mut self.skills.intuition, "直觉"),
            "proficiency" => (&mut self.skills.proficiency, "熟练"),
            _ => return Err("未知技能".into()),
        };
        if skill == "intuition" && *level >= INTUITION_MAX {
            return Err("技能已满级".into());
        }
        let price = *COSTS.get(*level as usize).ok_or("技能已满级")?;
        if self.coins < price {
            return Err("经济不足".into());
        }
        *level += 1;
        self.doctor.record(
            &mut self.coins,
            self.now,
            "医生",
            format!("{name} · 升至 {level} 级"),
            -price,
        );
        Ok(())
    }

    pub(super) fn use_insight(&mut self, i: usize) -> Result<(), String> {
        let p = &mut self.patients[i];
        if self.skills.insight == 0 {
            return Err("尚未学习洞察".into());
        }
        if p.insight >= self.skills.insight {
            return Err("本次接诊已使用该等级的洞察".into());
        }
        p.insight = self.skills.insight;
        // 只摘录病例原有、尚未回报的条目。记录 ID，防止重开页面或检查完成后滚动解锁。
        let count = 1 + usize::from(p.insight >= 5) + usize::from(p.insight >= 10);
        p.clues = ids_of_unreported(p).take(count).collect();
        Ok(())
    }

    pub(super) fn exam_minutes(&self, base: i32) -> i32 {
        // 所有倍率相乘后只取整一次，短检查也能得到精力和熟练加成。
        let difficulty = self.difficulty_percent();
        let proficiency = 100 - 3 * i32::from(self.skills.proficiency);
        ((base * difficulty * self.doctor.time_tenths() * proficiency + 50_000) / 100_000).max(1)
    }
}

pub(super) fn ids_of_unreported(p: &Patient) -> impl Iterator<Item = String> + '_ {
    p.data()["exams"]
        .as_array()
        .unwrap()
        .iter()
        .filter(move |row| {
            !p.exams.iter().any(|done| done["id"] == row["id"])
                && !p
                    .pending_exams
                    .iter()
                    .any(|pending| pending.id == row["id"])
        })
        .filter_map(|row| row["id"].as_str().map(str::to_owned))
}

// 触发、线索和干扰项排序都随患者固定，重开列表或升级不会换一套答案。
pub(super) fn highlight<'a>(
    rows: impl IntoIterator<Item = &'a mut V>,
    targets: &[String],
    level: u8,
    seed: u64,
    exclude: impl Fn(&str) -> bool,
) {
    if level == 0
        || targets.is_empty()
        || seed % 100 >= u64::from(INTUITION_CHANCE[usize::from(level - 1)])
    {
        return;
    }
    // 从原始列表中固定选一项。该项目完成后不再轮换到下一项。
    let target = &targets[(seed.rotate_right(16) % targets.len() as u64) as usize];
    let mut clue = None;
    let mut candidates = vec![];
    for row in rows {
        let Some(id) = row["id"].as_str() else {
            continue;
        };
        if id == target {
            clue = Some(row);
        } else if !exclude(id) {
            let rank = id.bytes().fold(seed, |h, b| {
                (h ^ u64::from(b)).wrapping_mul(0x100_0000_01b3)
            });
            candidates.push((rank, row));
        }
    }
    // 只剩有效项时不提示，避免单项高光直接暴露答案。
    let Some(row) = clue else { return };
    if candidates.is_empty() {
        return;
    }
    row["intuition"] = true.into();
    candidates.sort_by_key(|(rank, _)| *rank);
    for (_, row) in candidates
        .into_iter()
        .take(usize::from(INTUITION_MAX + 1 - level))
    {
        row["intuition"] = true.into();
    }
}
