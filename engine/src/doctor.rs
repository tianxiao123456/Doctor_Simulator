use super::*;

pub(super) const UNSUPPORTED_ORDER_STRESS: i32 = 10;
const UNSUPPORTED_ORDER_FINE: i32 = 12;

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Entry {
    at: i32,
    patient: String,
    reason: String,
    requested: i32,
    delta: i32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub(super) struct Doctor {
    stress: i32,
    energy: i32,
    focus: i32,
    morale: i32,
    net: i32,
    reward_tenths: i32,
    entries: Vec<Entry>,
}

impl Default for Doctor {
    fn default() -> Self {
        Self {
            stress: 10,
            energy: 100,
            focus: 90,
            morale: 75,
            net: 0,
            reward_tenths: 0,
            entries: vec![],
        }
    }
}

pub(super) enum Activity {
    Work,
    Standby,
    Diagnosis { correct: bool },
}

impl Doctor {
    pub(super) fn clear_ledger(&mut self) {
        self.net = 0;
        self.reward_tenths = 0;
        self.entries.clear();
    }
    pub(super) fn exhausted(&self) -> bool {
        self.stress >= 100
    }
    pub(super) fn time_tenths(&self) -> i32 {
        12 - (self.energy.clamp(0, 100) / 20).min(4)
    }
    fn income_tenths(&self) -> i32 {
        match self.morale {
            ..=19 => 8,
            20..=39 => 9,
            40..=79 => 10,
            _ => 12,
        }
    }
    pub(super) fn effects(&self) -> V {
        let mask = match self.focus {
            ..=19 => 45,
            20..=39 => 30,
            40..=59 => 15,
            _ => 0,
        };
        json!({"mask":mask,"timeTenths":self.time_tenths(),"incomeTenths":self.income_tenths()})
    }
    pub(super) fn adjust(&mut self, stress: i32, energy: i32, focus: i32, morale: i32) {
        self.stress = self.stress.saturating_add(stress).clamp(0, 100);
        self.energy = self.energy.saturating_add(energy).clamp(0, 100);
        self.focus = self.focus.saturating_add(focus).clamp(0, 100);
        self.morale = self.morale.saturating_add(morale).clamp(0, 100);
    }

    pub(super) fn elapse(&mut self, minutes: i32, activity: Activity) {
        let units = minutes.max(0) / 5;
        match activity {
            Activity::Work => self.adjust(units, -units, -units, 0),
            Activity::Standby => {
                let rest = units.max(1);
                // 降低待命恢复速率（每 5 分钟减压 1、回精 1、回专 1、回士气 1），增强跨班续航压力。
                self.adjust(-rest, rest, rest, (rest + 1) / 2);
            }
            // 诊断按次结算，不能再叠加这 5 分钟的普通工作消耗。
            Activity::Diagnosis { correct: true } => self.adjust(-2, 0, 2, 2),
            Activity::Diagnosis { correct: false } => {
                let mut rng = rand::thread_rng();
                let stress = rng.gen_range(3..=5);
                let mut cost = || rng.gen_range(1..=3);
                self.adjust(stress, -cost(), -cost(), -cost());
            }
        }
    }

    pub(super) fn night_fatigue(&mut self, minutes: i32) {
        let extra = minutes.max(0) / 10;
        if extra > 0 {
            self.adjust(extra, -extra, 0, 0);
        }
    }

    pub(super) fn record_flat(
        &mut self,
        coins: &mut i32,
        at: i32,
        patient: &str,
        reason: String,
        requested: i32,
    ) {
        let balance = coins.saturating_add(requested).max(0);
        let delta = balance - *coins;
        *coins = balance;
        self.net += delta;
        self.entries.push(Entry {
            at,
            patient: patient.to_owned(),
            reason,
            requested,
            delta,
        });
    }

    pub(super) fn record(
        &mut self,
        coins: &mut i32,
        at: i32,
        patient: &str,
        reason: String,
        base: i32,
    ) {
        // 小额奖励也享受士气倍率，未满一枚的部分在同一班内累计。罚金和技能价格始终按原值。
        let requested = if base > 0 {
            let tenths = base * self.income_tenths() + self.reward_tenths;
            self.reward_tenths = tenths % 10;
            tenths / 10
        } else {
            base
        };
        self.record_flat(coins, at, patient, reason, requested);
    }

    pub(super) fn exam(&mut self, coins: &mut i32, at: i32, p: &Patient, name: &str) {
        self.record(coins, at, &p.name, format!("推荐检查 · {name}"), 6);
    }

    pub(super) fn success(
        &mut self,
        coins: &mut i32,
        at: i32,
        p: &Patient,
        score: i32,
        extra: i32,
    ) {
        if !p.prior_success {
            self.record(
                coins,
                at,
                &p.name,
                format!("治疗好转 · {score} 分"),
                if p.treated_wrong_dx { (score / 5).clamp(1, 20) } else { 20 },
            );
            if p.drugs.iter().any(|id| id != "no_drug") {
                self.record(coins, at, &p.name, "有效用药".into(), if p.treated_wrong_dx { 5 } else { 9 });
            } else if !p.treated_wrong_dx {
                self.record(coins, at, &p.name, "有效处置".into(), 9);
            }
        }
        self.excess(coins, at, p, extra);
        self.adjust(-6, 0, 3, 4);
    }

    fn excess(&mut self, coins: &mut i32, at: i32, p: &Patient, extra: i32) {
        if extra > 0 {
            self.record(
                coins,
                at,
                &p.name,
                format!("多余治疗 × {extra}"),
                -3 * extra,
            );
        }
    }

    pub(super) fn worsening(
        &mut self,
        coins: &mut i32,
        at: i32,
        p: &Patient,
        wrong_drugs: usize,
        extra_devices: i32,
    ) {
        self.adjust(10, 0, -5, -6);
        if wrong_drugs > 0 {
            self.record(coins, at, &p.name, "错药致病情恶化".into(), -8);
        }
        // 已按恶化处罚第一种错药，避免同一药物再算一次多开。
        let extra = extra_devices + wrong_drugs.saturating_sub(1) as i32;
        self.excess(coins, at, p, extra);
    }

    pub(super) fn unsupported_order(
        &mut self,
        coins: &mut i32,
        at: i32,
        p: &Patient,
        order: &str,
    ) -> i32 {
        self.adjust(UNSUPPORTED_ORDER_STRESS, 0, 0, 0);
        let before = *coins;
        self.record_flat(
            coins,
            at,
            &p.name,
            format!("无需{order}"),
            -UNSUPPORTED_ORDER_FINE,
        );
        before - *coins
    }

    pub(super) fn surgery(&mut self, coins: &mut i32, at: i32, p: &Patient) {
        self.adjust(6, 0, -3, -4);
        self.record(coins, at, &p.name, "无指征手术".into(), -3);
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) fn settle_discharge(
        &mut self,
        coins: &mut i32,
        at: i32,
        patient: &str,
        score: i32,
        wrong_items: i32,
        misdiagnosed: bool,
        treated_effective: bool,
    ) {
        match score {
            90.. => {
                self.adjust(-4, 0, 2, 3);
                // 结诊固定奖励不叠加士气倍率，避免高士气下经济膨胀过快。
                self.record_flat(coins, at, patient, format!("结诊优秀 · {score} 分"), 15);
            }
            80..=89 => {
                self.adjust(0, 0, 1, 1);
                self.record_flat(coins, at, patient, format!("结诊良好 · {score} 分"), 8);
            }
            70..=79 => {
                self.adjust(6, 0, -2, -2);
            }
            50..=69 => {
                self.adjust(14, 0, -4, -5);
                if wrong_items > 0 {
                    self.record(
                        coins,
                        at,
                        patient,
                        format!("结诊偏低（{score} 分 · 缺漏/错误 {wrong_items} 项）"),
                        -8 * wrong_items,
                    );
                }
            }
            _ => {
                self.adjust(20, 0, -6, -8);
                if wrong_items > 0 {
                    self.record(
                        coins,
                        at,
                        patient,
                        format!("结诊严重偏低（{score} 分 · 缺漏/错误 {wrong_items} 项）"),
                        -12 * wrong_items,
                    );
                }
            }
        }
        if misdiagnosed {
            if treated_effective {
                self.adjust(6, 0, -2, -2);
                self.record(coins, at, patient, "误诊（治疗有效减免）".into(), -8);
            } else {
                self.adjust(18, 0, -6, -8);
                self.record(coins, at, patient, "误诊且治疗无效".into(), -25);
            }
        }
    }
}
