//! Cosmetic achievement and commit-scoped audio cues. No scoring changes.
use super::*;

const LAST_CAMPAIGN_STAGE: i32 = 8;

const fn legacy_bit(stage: i32) -> u8 { 1u8 << (stage - 1) }

impl Game {
    pub(crate) fn record_naiwa_completion(&mut self, stage: i32) {
        if !(1..=LAST_CAMPAIGN_STAGE).contains(&stage) || !playable(&self.department) {
            return;
        }
        let stages = self.naiwa_completed.entry(self.department.clone()).or_default();
        stages.insert(stage);
        if (1..=LAST_CAMPAIGN_STAGE).all(|n| stages.contains(&n) || self.naiwa_legacy_stages & legacy_bit(n) != 0) {
            self.grant_naiwa();
        }
    }

    fn grant_naiwa(&mut self) {
        if !self.naiwa_unlocked {
            self.naiwa_unlocked = true;
            self.naiwa_unlock_pending = true;
        }
    }

    pub(crate) fn migrate_naiwa(&mut self) {
        // Older saves did not record department-specific campaign completions.
        // Grandfather confirmed global full completion exactly once, as agreed.
        if self.naiwa_progress_version == 0 {
            let current_finished = self.mode == "campaign" && self.phase == "handoff" && !self.early;
            if self.unlocked == LAST_CAMPAIGN_STAGE &&
                (self.progress[(LAST_CAMPAIGN_STAGE - 1) as usize] > 0
                    || (current_finished && self.level == LAST_CAMPAIGN_STAGE)) {
                self.grant_naiwa();
            }
            if self.mode == "campaign" && self.level > 1 &&
                self.patients.iter().any(|p| p.carried ||
                    p.inherited_critical(self.level, self.phase == "fail")) {
                self.record_naiwa_completion(self.level - 1);
            }
            if current_finished {
                self.record_naiwa_completion(self.level);
            }
        }
        if self.naiwa_progress_version < 2 {
            // Only inherit stages proven cleared before per-department recording.
            // Unlocking N proves clears of 1..N-1 even at zero stars. Fresh v1
            // saves always have a department record for every such clear.
            for n in 1..self.unlocked {
                if !self.naiwa_completed.values().any(|stages| stages.contains(&n)) {
                    self.naiwa_legacy_stages |= legacy_bit(n);
                }
            }
            // A positive final-stage score without a v1 record also proves
            // historical global completion. The v0 zero-star handoff is above.
            if self.unlocked == LAST_CAMPAIGN_STAGE &&
                self.progress[(LAST_CAMPAIGN_STAGE - 1) as usize] > 0 &&
                !self.naiwa_completed.values().any(|stages| stages.contains(&LAST_CAMPAIGN_STAGE)) {
                self.grant_naiwa();
            }
            self.naiwa_progress_version = 2;
        }
        if !self.naiwa_unlocked && self.naiwa_completed.iter().any(|(dept, stages)|
            playable(dept) && (1..=LAST_CAMPAIGN_STAGE).all(|n|
                stages.contains(&n) || self.naiwa_legacy_stages & legacy_bit(n) != 0)) {
            self.grant_naiwa();
        }
        if !self.naiwa_unlocked {
            self.naiwa_unlock_pending = false;
            if self.settings["patientFaceSkin"] == "naiwa" {
                self.settings["patientFaceSkin"] = "zhapi".into();
            }
        }
    }

    pub(crate) fn naiwa_cue(&mut self, kind: &str, patient: usize) {
        self.naiwa_events.push(json!({"kind":kind,"patient":patient}));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn finish(g: &mut Game, department: &str, stage: i32, difficulty: &str) {
        g.phase = "game".into();
        g.mode = "campaign".into();
        g.department = department.into();
        g.level = stage;
        g.difficulty = difficulty.into();
        g.finish(false);
    }

    fn old_save(g: &Game) -> Game {
        let mut old = serde_json::to_value(g).unwrap();
        for field in ["naiwa_progress_version", "naiwa_completed", "naiwa_unlocked", "naiwa_unlock_pending"] {
            old.as_object_mut().unwrap().remove(field);
        }
        Game::load(&old.to_string()).unwrap()
    }

    #[test]
    fn one_department_cross_difficulty_unlocks_and_persists_after_ack() {
        let mut g = Game::default();
        assert!(g.apply(&json!({"kind":"settings","settings":{"patientFaceSkin":"naiwa"}})).is_err());
        for stage in 1..=7 {
            finish(&mut g, "psychiatry", stage, ["easy","normal","hard","hell"][(stage%4) as usize]);
        }
        finish(&mut g, "nephrology", 8, "hell");
        assert!(!g.naiwa_unlocked);
        // Current-save global progression cannot exploit legacy grandfathering.
        let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        assert!(!g.naiwa_unlocked);
        finish(&mut g, "psychiatry", 8, "normal");
        assert!(g.naiwa_unlocked && g.naiwa_unlock_pending);
        let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        assert!(g.naiwa_unlock_pending);
        g.apply(&json!({"kind":"ack_naiwa_unlock"})).unwrap();
        g.apply(&json!({"kind":"settings","settings":{"patientFaceSkin":"naiwa"}})).unwrap();
        // A future larger campaign or catalog expansion cannot revoke unlock.
        g.naiwa_completed.clear();
        finish(&mut g, "nephrology", 1, "easy");
        let g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        assert!(g.naiwa_unlocked && !g.naiwa_unlock_pending);
        assert_eq!(g.settings["patientFaceSkin"],"naiwa");
    }

    #[test]
    fn legacy_gift_only_when_global_completion_is_proven() {
        let mut g = Game::default();
        g.unlocked = 8;
        g.progress = [3,3,3,3,3,3,3,0];
        g.level = 8;
        let before = old_save(&g);
        assert!(!before.naiwa_unlocked);
        g.progress[7] = 1;
        assert!(old_save(&g).naiwa_unlock_pending);
        g.progress[7] = 0;
        g.phase = "handoff".into();
        assert!(old_save(&g).naiwa_unlocked); // a zero-star normal handoff still completes the stage
        g.early = true;
        assert!(!old_save(&g).naiwa_unlocked);
        g.early = false;
        g.mode = "endless".into();
        assert!(!old_save(&g).naiwa_unlocked);
    }

    #[test]
    fn old_save_finishing_after_upgrade_gets_legacy_gift() {
        let mut g = Game::default();
        g.unlocked = 8;
        g.progress = [0; 8]; // zero-star clears are valid
        let g = old_save(&g);
        assert!(!g.naiwa_unlocked);
        let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        finish(&mut g,"psychiatry",8,"hard");
        assert!(g.naiwa_unlocked && g.naiwa_unlock_pending);
    }

    #[test]
    fn v1_legacy_history_repaired_but_new_mixed_departments_not_gifted() {
        let mut g = Game::default();
        for n in 1..=8 { finish(&mut g, if n == 8 {"nephrology"} else {"psychiatry"}, n, "easy"); }
        g.naiwa_progress_version = 1;
        let reload = |g: &Game| Game::load(&serde_json::to_string(g).unwrap()).unwrap();
        assert!(!reload(&g).naiwa_unlocked);
        g.naiwa_completed.get_mut("psychiatry").unwrap().remove(&3); // proves legacy provenance
        assert!(!reload(&g).naiwa_unlocked); // stages 1, 2, 4..7 and 8 belong to different departments
        g.naiwa_completed.remove("psychiatry"); // 1..7 are entirely legacy
        let mut restored = reload(&g);
        assert!(restored.naiwa_unlocked && restored.naiwa_unlock_pending);
        restored.apply(&json!({"kind":"ack_naiwa_unlock"})).unwrap();
        assert!(!reload(&restored).naiwa_unlock_pending);
    }

    #[test]
    fn legacy_credit_never_turns_future_mixed_clears_into_one_department() {
        let mut g = Game::default();
        g.unlocked = 2;
        let mut g = old_save(&g);
        for n in 2..=8 { finish(&mut g, if n == 8 {"nephrology"} else {"psychiatry"}, n, "easy"); }
        assert!(!g.naiwa_unlocked);
        finish(&mut g, "psychiatry", 8, "hard");
        assert!(g.naiwa_unlocked);
    }

    #[test]
    fn durable_complete_department_reconciled_on_load() {
        let mut g = Game::default();
        for n in 1..=8 { finish(&mut g, "psychiatry", n, "normal"); }
        g.naiwa_unlocked = false;
        g.naiwa_unlock_pending = false;
        let g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        assert!(g.naiwa_unlocked && g.naiwa_unlock_pending);
    }

    #[test]
    fn no_early_failure_endless_or_duplicate_progress() {
        let mut g=Game::default();
        finish(&mut g,"psychiatry",1,"easy");
        finish(&mut g,"psychiatry",1,"hard");
        g.phase="game".into();g.level=2;g.finish(true);
        g.phase="fail".into();g.finish(false);
        g.phase="game".into();g.mode="endless".into();g.finish(false);
        assert_eq!(g.naiwa_completed["psychiatry"].iter().copied().collect::<Vec<_>>(), vec![1]);
        assert!(!g.naiwa_unlocked);
    }

    #[test]
    fn legacy_partial_can_recover_current_and_carried_previous() {
        let mut g=Game::default();
        g.unlocked=4;g.level=3;g.phase="handoff".into();
        g.spawn(0);
        g.patients[0].carried=true;
        let g=old_save(&g);
        assert_eq!(g.naiwa_completed["psychiatry"].iter().copied().collect::<Vec<_>>(), vec![2,3]);
        assert!(!g.naiwa_unlocked);
    }

    #[test]
    fn valid_treatment_and_settlement_cues_are_transient() {
        let mut g=Game{phase:"game".into(),now:480,end:1020,next_arrival:2000,..Game::default()};
        g.patients.push(Patient{case:0,name:"患者甲".into(),slot:"wd-01".into(),status:"active".into(),complexity:-24,severity:1,face:"F2".into(),spawn:480,..Patient::default()});
        g.apply(&json!({"kind":"diagnosis","i":0,"choices":["anxiety"]})).unwrap();
        assert!(g.naiwa_events.is_empty());
        g.apply(&json!({"kind":"drug","i":0,"choices":["sertraline"]})).unwrap();
        assert!(g.naiwa_events.is_empty()); // first half of required joint order
        g.apply(&json!({"kind":"device","i":0,"choices":["bp_monitor"]})).unwrap();
        assert_eq!(g.naiwa_events,vec![json!({"kind":"laugh","patient":0})]);
        assert_eq!(g.view()["naiwa_events"],json!([]));
        let mut g=Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        assert!(g.naiwa_events.is_empty());
        g.apply(&json!({"kind":"discharge","i":0})).unwrap();
        assert_eq!(g.naiwa_events,vec![json!({"kind":"hola","patient":0})]);
        assert!(g.apply(&json!({"kind":"discharge","i":0})).is_err());
        assert!(g.naiwa_events.is_empty());
    }
}

#[cfg(test)]
mod negative_tests {
    use super::*;

    fn fixture(id: &str) -> Game {
        let index = all_cases().iter().position(|c| c["id"] == id).unwrap();
        let mut game = Game {
            phase:"game".into(), now:480, end:1200, next_arrival:2000,
            department:all_cases()[index]["department"].as_str().unwrap().into(),
            difficulty:"hard".into(), ..Game::default()
        };
        game.spawn(index);
        let p=&mut game.patients[0];
        p.critical=false; p.countdown=0;
        p.deterioration=10000.; p.progression=10000.;
        game
    }

    #[test]
    fn wrong_treatment_and_incomplete_discharge_are_silent() {
        let mut g=Game{phase:"game".into(),now:480,end:1020,next_arrival:2000,..Game::default()};
        g.patients.push(Patient{case:0,name:"患者甲".into(),slot:"wd-01".into(),status:"active".into(),
            complexity:-24,severity:1,face:"F2".into(),spawn:480,..Patient::default()});
        let wrong=g.patients[0].data()["decoyDrugIds"][0].clone();
        assert!(wrong.is_string());
        g.apply(&json!({"kind":"diagnosis","i":0,"choices":["anxiety"]})).unwrap();
        g.apply(&json!({"kind":"drug","i":0,"choices":[wrong]})).unwrap();
        g.apply(&json!({"kind":"device","i":0,"choices":["bp_monitor"]})).unwrap();
        assert!(g.naiwa_events.is_empty());
        assert_ne!(g.patients[0].outcome,"improved");
        g.apply(&json!({"kind":"discharge","i":0})).unwrap();
        assert!(g.naiwa_events.is_empty());
    }

    #[test]
    fn async_referral_sounds_only_when_right_direction_settles() {
        let mut g=fixture("ext_general_surgery_perianal_fistula");
        let rows=g.patients[0].data()["carePlan"].as_array().unwrap();
        let wrong=rows.iter().find(|row|row["correct"]!=true).unwrap()["id"].clone();
        let right=rows.iter().find(|row|row["correct"]==true).unwrap()["id"].clone();
        g.apply(&json!({"kind":"diagnosis","i":0,"choices":[g.patients[0].data()["correctDiagnosisId"]]})).unwrap();
        g.apply(&json!({"kind":"care","i":0,"choices":[wrong]})).unwrap();
        assert!(g.naiwa_events.is_empty());
        g.advance(10,false);
        assert!(g.naiwa_events.is_empty());
        g.apply(&json!({"kind":"care","i":0,"choices":[right]})).unwrap();
        assert!(g.naiwa_events.is_empty());
        g.advance(10,false);
        assert_eq!(g.naiwa_events,vec![json!({"kind":"laugh","patient":0})]);
        g.apply(&json!({"kind":"view"})).unwrap();
        assert!(g.naiwa_events.is_empty());
        g.advance(10,false);
        assert!(g.naiwa_events.is_empty());
    }

    #[test]
    fn an_explicit_delete_all_save_resets_achievement_and_does_not_grandfather_again() {
        // The UI explicitly describes reset as clearing all progress and settings.
        // Ordinary navigation, retry, and stage additions do not use this reset.
        let mut g=Game{naiwa_unlocked:true,naiwa_unlock_pending:true, ..Game::default()};
        g.settings["patientFaceSkin"]="naiwa".into();
        g.apply(&json!({"kind":"reset"})).unwrap();
        assert_eq!(g.naiwa_progress_version,2);
        assert_eq!(g.naiwa_legacy_stages, 0);
        assert!(!g.naiwa_unlocked && !g.naiwa_unlock_pending);
        assert_eq!(g.settings["patientFaceSkin"],"zhapi");
    }

    #[test]
    fn invalid_locked_skin_in_save_is_repaired_without_unlock() {
        let mut g=Game::default();
        g.settings["patientFaceSkin"]="naiwa".into();
        g.naiwa_unlock_pending=true;
        let loaded=Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        assert_eq!(loaded.settings["patientFaceSkin"],"zhapi");
        assert!(!loaded.naiwa_unlock_pending);
        assert!(!loaded.naiwa_unlocked);
    }
}
