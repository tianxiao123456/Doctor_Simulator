        function selectPatient(patientId, slotKey) {
            const p = gameState.patients.find(pp => pp.uid === patientId);
            if (!p || (p.status !== 'active' && p.status !== 'waiting')) return;
            gameState.selectedPatientId = patientId;
            if (typeof openMobileDrawerState === 'function') {
                openMobileDrawerState();
            }
            renderHUD();
            if (typeof notifyTutorialAction === 'function') {
                notifyTutorialAction('select_patient', { patientId, slotKey });
            }
        }

        function getSelectedPatient() {
            return gameState.patients.find(p => p.uid === gameState.selectedPatientId && p.status === 'active') ||
                null;
        }

        function getPatientBySlot(slotKey) {
            return gameState.patients.find(p => p.slotKey === slotKey && p.status === 'active') || null;
        }

        // ========== SPAWN PATIENTS ==========
        function addScheduledEvent(type, atMinutes, data = {}) {
            gameState.scheduledEvents.push({
                id: 'event_' + Date.now() + '_' + Math.random(),
                type,
                atMinutes,
                ...data
            });
            gameState.scheduledEvents.sort((a, b) => a.atMinutes - b.atMinutes);
        }

        // ========== DISCHARGE CYCLE IDENTITY ==========
        // One discharge encounter is one cycle. A cycle token is shared by the
        // post-discharge monitor and by any legacy follow-up event scheduled for
        // that discharge, so that a follow-up which becomes due while the monitor
        // is still open can be resolved against the encounter it belongs to
        // instead of against the patient's current status alone. A patient UID is
        // not enough: the same patient can be discharged more than once.
        function nextDischargeCycleId(p) {
            const seq = Number(p.dischargeCycleSeq || 0) + 1;
            p.dischargeCycleSeq = seq;
            p.dischargeCycleId = p.uid + '#' + seq;
            return p.dischargeCycleId;
        }

        function adoptLegacyDischargeCycleId(p) {
            const seq = Math.max(1, Number(p.dischargeCycleSeq || 1));
            p.dischargeCycleSeq = seq;
            if (!p.dischargeCycleId) p.dischargeCycleId = p.uid + '#' + seq;
            return p.dischargeCycleId;
        }

        function getFollowupCycleId(event, source) {
            if (event?.cycleId) return event.cycleId;
            if (event?.snapshot?.cycleId) return event.snapshot.cycleId;
            if (!source) return null;
            return source.dischargeCycleId || source.postDischargeMonitor?.cycleId || null;
        }

        // Saves written before the cycle token existed have a monitor and possibly
        // a pending follow-up event but no identity linking them. Adopt one from
        // the stored monitor so old saves keep resolving against their own
        // discharge. Idempotent: it never re-tokenises an existing cycle.
        function relinkDischargeCycles() {
            (gameState.patients || []).forEach(p => {
                if (!p || (p.status !== 'discharged' && !p.postDischargeMonitor)) return;
                adoptLegacyDischargeCycleId(p);
                if (p.postDischargeMonitor && !p.postDischargeMonitor.cycleId) {
                    p.postDischargeMonitor.cycleId = p.dischargeCycleId;
                }
            });
            (gameState.scheduledEvents || []).forEach(event => {
                if (!event || event.type !== 'followup' || event.cycleId) return;
                const sourceUid = event.snapshot?.sourceUid;
                const source = sourceUid ?
                    gameState.patients.find(p => p.uid === sourceUid) : null;
                const cycleId = getFollowupCycleId(event, source);
                if (cycleId) {
                    event.cycleId = cycleId;
                    if (event.snapshot) event.snapshot.cycleId = cycleId;
                }
            });
        }

        function scheduleNextPatient(delayMin) {
            if (gameState.overtimeActive) return;
            const unused = getCasePool(gameState.department).filter(c => !gameState.usedCaseIds.has(c.baseCaseId || c.id));
            if (unused.length === 0) return;
            let atMinutes = gameState.gameMinutes + Math.round(Math.max(40, Math.min(70, delayMin)));
            if (gameState.shiftType === 'day' &&
                (gameState.difficulty === 'easy' || gameState.difficulty === 'normal') &&
                atMinutes >= 12 * 60 && atMinutes < 13 * 60 + 30) {
                atMinutes = 13 * 60 + 30;
            }
            addScheduledEvent('normal', atMinutes);
        }

        function scheduleCriticalCheckpoint() {
            if (!usesCriticalCheckpoint()) return;
            const duration = gameState.endMinutes - gameState.startMinutes;
            addScheduledEvent('criticalCheckpoint', gameState.startMinutes + Math.floor(duration * 0.4));
        }

        function usesCriticalCheckpoint() {
            return gameState.difficulty === 'hell' ||
                (gameState.mode === 'campaign' && gameState.shiftNumber === 8);
        }

        function getCurrentCriticalCount() {
            return gameState.patients.filter(p =>
                p.critical && (p.status === 'active' || p.status === 'waiting')
            ).length;
        }

        function getUnusedCriticalCases() {
            return getCasePool(gameState.department).filter(c =>
                c.critical && !gameState.usedCaseIds.has(c.baseCaseId || c.id)
            );
        }

        function getSeenCriticalCases() {
            return getCasePool(gameState.department).filter(c =>
                c.critical && gameState.usedCaseIds.has(c.baseCaseId || c.id)
            );
        }

        function spawnCriticalForPressure() {
            const unseen = getUnusedCriticalCases();
            if (unseen.length) {
                const chosen = unseen[Math.floor(Math.random() * unseen.length)];
                return spawnPatient(chosen, { allowVariant: false });
            }
            const seen = getSeenCriticalCases();
            if (seen.length) {
                const chosen = seen[Math.floor(Math.random() * seen.length)];
                return spawnPatient(chosen, { allowVariant: true });
            }
            return null;
        }

        function spawnInitialPatients() {
            const count = gameState.shiftType === 'day' ?
                (gameState.difficulty === 'hard' || gameState.difficulty === 'hell' ? 3 : 2) : 3;
            const mustHaveTwoCritical = usesCriticalCheckpoint();
            const criticalCases = getCasePool(gameState.department)
                .filter(c => c.critical)
                .sort(() => Math.random() - 0.5);
            if (mustHaveTwoCritical) {
                const uniqueCritical = [];
                const usedBases = new Set();
                for (const c of criticalCases) {
                    const baseId = c.baseCaseId || c.id;
                    if (usedBases.has(baseId)) continue;
                    usedBases.add(baseId);
                    uniqueCritical.push(c);
                    if (uniqueCritical.length === 2) break;
                }
                uniqueCritical.forEach(c => spawnPatient(c));
            }
            const available = getCasePool(gameState.department)
                .filter(c => !gameState.usedCaseIds.has(c.baseCaseId || c.id));
            while (gameState.patients.length < count && available.length) {
                const index = Math.floor(Math.random() * available.length);
                const chosen = available.splice(index, 1)[0];
                spawnPatient(chosen);
            }
            scheduleNextPatient(40 + Math.random() * 30);
            scheduleCriticalCheckpoint();
        }

        function spawnRandomPatient(options = {}) {
            const unused = getCasePool(gameState.department).filter(c =>
                !gameState.usedCaseIds.has(c.baseCaseId || c.id)
            );
            if (unused.length === 0) {
                if (!options.allowVariant) return null;
                const seen = getCasePool(gameState.department).filter(c =>
                    gameState.usedCaseIds.has(c.baseCaseId || c.id)
                );
                if (!seen.length) return null;
                return spawnPatient(seen[Math.floor(Math.random() * seen.length)], { allowVariant: true });
            }
            const caseData = unused[Math.floor(Math.random() * unused.length)];
            return spawnPatient(caseData);
        }

        function makeCaseVariant(caseData) {
            let variantNumber = 1;
            let variantId = (caseData.baseCaseId || caseData.id) + '__v' + variantNumber;
            while (getCaseById(variantId)) {
                variantNumber++;
                variantId = (caseData.baseCaseId || caseData.id) + '__v' + variantNumber;
            }
            return {
                ...caseData,
                id: variantId,
                baseCaseId: caseData.baseCaseId || caseData.id,
                title: caseData.title + '（变体）',
                ageRange: [...(caseData.ageRange || [30, 50])]
            };
        }

        function spawnPatient(caseData, options = {}) {
            const baseCaseId = caseData.baseCaseId || caseData.id;
            if (gameState.usedCaseIds.has(baseCaseId)) {
                if (!options.allowVariant) return null;
                caseData = makeCaseVariant(caseData);
            } else {
                gameState.usedCaseIds.add(baseCaseId);
            }
            const needsWard = gameState.shiftType === 'night' || caseData.critical || caseData.needsAdmission;
            const freeSlot = findFreeSlot(needsWard, gameState.shiftType === 'night');
            const patient = {
                uid: makeUid(),
                caseId: caseData.id,
                baseCaseId,
                caseData,
                name: randomName(caseData.sex),
                age: randomAge(caseData.ageRange),
                sex: caseData.sex,
                slotKey: freeSlot,
                status: freeSlot ? 'active' : 'waiting',
                visitMinutes: gameState.gameMinutes,
                spawnMinutes: gameState.gameMinutes,
                phase: 'HISTORY',
                label: caseData.initialLabel,
                complexity: caseData.initialComplexity,
                faceId: caseData.initialFace,
                severityTier: getSeverityTier(caseData.initialComplexity),
                critical: caseData.critical,
                canBecomeCritical: !!caseData.canBecomeCritical,
                criticalPrevented: false,
                criticalProgressionTimer: caseData.canBecomeCritical ?
                    Math.max(20, (caseData.deteriorationInterval || 50) * 0.8) : null,
                stabilized: false,
                examsDone: [],
                diagnosisId: null,
                diagnosisCorrect: null,
                diagnosisScored: false,
                drugsUsed: [],
                devicesUsed: [],
                drugsConfirmed: false,
                devicesConfirmed: false,
                deteriorationTimer: caseData.deteriorationInterval || 50,
                deathCountdown: caseData.critical ? getDeathCountdown(gameState.difficulty) : null,
                countdownNotified: false,
                waitTimer: 0,
                needsAdmission: caseData.needsAdmission,
                hasSeenPhysicalExam: false,
                treatOutcome: null,
                treatmentResolved: false,
                consultCompleted: false,
                lastTreatmentHarmfulCount: 0,
                lastTreatmentSuboptimalCount: 0,
                completenessScored: false,
                completenessScoreDelta: 0,
                completenessRatingDelta: 0,
                lastCompletenessReport: null,
                postDischargeMonitor: null,
                returnCount: 0,
                isReturned: false,
                inSurgery: false,
                surgeryState: null,
                surgeryResolved: false,
                unoffsetWrongSurgeries: 0,
                lastSurgeryOutcome: null,
                surgeryHistory: [],
                followupDone: false,
                isFollowup: false
            };
            if (caseData.critical) {
                gameState.criticalSpawned++;
            }
            gameState.patients.push(patient);
            if (freeSlot) {
                pushNotification('admit', patient.uid, patient.slotKey, caseData.title);
            } else {
                gameState.waitingQueue.push(patient.uid);
                pushNotification('admit', patient.uid, 'waiting', caseData.title + '（候诊）');
            }
            renderHUD();
            return patient;
        }

        function processScheduledEvents() {
            if (gameState.screen !== 'game') return;
            const due = gameState.scheduledEvents
                .filter(event => event.atMinutes <= gameState.gameMinutes && !event.deferred)
                .sort((a, b) => a.atMinutes - b.atMinutes);
            if (due.length === 0) return;
            const dueIds = new Set(due.map(event => event.id));
            // Deferred follow-ups stay scheduled (and therefore persisted) until the
            // discharge cycle they belong to resolves.
            const deferredIds = new Set();
            let handledNormalEvent = false;
            const finalMinutes = gameState.gameMinutes;
            due.forEach(event => {
                gameState.gameMinutes = event.atMinutes;
                if (gameState.overtimeActive && (event.type === 'followup' || event.type === 'normal')) return;
                if (event.type === 'normal') {
                    spawnRandomPatient({ allowVariant: false });
                    handledNormalEvent = true;
                } else if (event.type === 'criticalCheckpoint') {
                    if (usesCriticalCheckpoint() && getCurrentCriticalCount() < 2) {
                        spawnCriticalForPressure();
                    }
                } else if (event.type === 'followup') {
                    if (isStaleFollowupEvent(event)) return;
                    if (deferFollowupEvent(event)) {
                        deferredIds.add(event.id);
                        return;
                    }
                    spawnFollowup(event.snapshot, event);
                } else if (event.type === 'surgery_complete') {
                    completePatientSurgery(event.patientId, { earlyAtHandoff: false });
                }
            });
            gameState.gameMinutes = finalMinutes;
            gameState.scheduledEvents = gameState.scheduledEvents.filter(event =>
                !dueIds.has(event.id) || deferredIds.has(event.id)
            );
            if (handledNormalEvent && !gameState.overtimeActive) {
                scheduleNextPatient(40 + Math.random() * 30);
            }
        }

        function getEventCycleId(event) {
            return event?.cycleId || event?.snapshot?.cycleId || null;
        }

        function findDischargeCycleSource(event) {
            const cycleId = getEventCycleId(event);
            if (cycleId) {
                const byCycle = gameState.patients.find(p => p.dischargeCycleId === cycleId);
                if (byCycle) return byCycle;
            }
            const sourceUid = event?.snapshot?.sourceUid;
            return sourceUid ? gameState.patients.find(p => p.uid === sourceUid) || null : null;
        }

        // The monitor of the same discharge cycle, or null when the event has no
        // cycle of its own (saves written before the cycle token existed).
        function getCycleMonitor(source, event) {
            const monitor = source?.postDischargeMonitor;
            if (!monitor) return null;
            const cycleId = getEventCycleId(event);
            if (cycleId && monitor.cycleId && monitor.cycleId !== cycleId) return null;
            return monitor;
        }

        // An event whose cycle is no longer the patient's current discharge cycle
        // belongs to a finished encounter and must never spawn.
        function isStaleFollowupEvent(event) {
            const cycleId = getEventCycleId(event);
            if (!cycleId) return false;
            if (gameState.patients.some(p => p.dischargeCycleId === cycleId)) return false;
            if (gameState.patients.some(p => p.followupSourceCycleId === cycleId)) return false;
            const sourceUid = event?.snapshot?.sourceUid;
            if (!sourceUid) return false;
            const source = gameState.patients.find(p => p.uid === sourceUid);
            if (!source) return false;
            return source.dischargeCycleId !== cycleId;
        }

        // A due legacy follow-up must not spawn a clone while the monitor of its
        // own discharge cycle can still recall the original patient: the clone and
        // the recalled original would otherwise coexist. Deferred events stay in
        // scheduledEvents (and therefore in the save) until the cycle resolves.
        function deferFollowupEvent(event) {
            const source = findDischargeCycleSource(event);
            const monitor = getCycleMonitor(source, event);
            if (!monitor || !monitor.active) return false;
            event.deferred = true;
            if (event.snapshot) event.snapshot.cycleId = getEventCycleId(event);
            return true;
        }

        // Runs after tickPatients(): by then every monitor that could have
        // recalled the original patient has advanced for this time step.
        function resolveDeferredFollowups() {
            if (gameState.screen !== 'game') return;
            const deferred = gameState.scheduledEvents.filter(event =>
                event && event.type === 'followup' && event.deferred
            );
            if (!deferred.length) return;
            const removed = new Set();
            deferred.forEach(event => {
                const source = findDischargeCycleSource(event);
                const monitor = getCycleMonitor(source, event);
                if (monitor && monitor.active) return; // window still open: keep waiting
                removed.add(event.id);
                // A triggered monitor recalls the original patient, so the legacy
                // follow-up of that same discharge cycle is void.
                if (monitor && monitor.triggered) return;
                // Window closed without a return: the legacy follow-up happens once.
                // It is stamped with the moment its cycle actually resolved, not with
                // the (possibly much later) end of the current time increment, so one
                // large step and several small ones produce the same record.
                const nowMinutes = gameState.gameMinutes;
                const resolvedAt = Math.min(
                    nowMinutes,
                    Math.max(Number(event.atMinutes) || nowMinutes, getMonitorExpiryMinutes(monitor))
                );
                gameState.gameMinutes = resolvedAt;
                try {
                    spawnFollowup(event.snapshot, event);
                } finally {
                    gameState.gameMinutes = nowMinutes;
                }
            });
            if (removed.size) {
                gameState.scheduledEvents = gameState.scheduledEvents.filter(event => !removed.has(event.id));
            }
        }

        function getMonitorExpiryMinutes(monitor) {
            if (!monitor) return 0;
            const dischargedAt = Number(monitor.dischargedAt);
            if (!Number.isFinite(dischargedAt)) return 0;
            return dischargedAt + Number(monitor.windowMinutes || 5);
        }

        // Terminal state of a discharge cycle: no follow-up of that cycle may
        // spawn afterwards, when it is due or deferred.
        function cancelFollowupEventsForCycle(cycleId) {
            if (!cycleId) return false;
            const before = gameState.scheduledEvents.length;
            gameState.scheduledEvents = gameState.scheduledEvents.filter(event =>
                !(event && event.type === 'followup' && getEventCycleId(event) === cycleId)
            );
            return gameState.scheduledEvents.length !== before;
        }

        function cancelFollowupEventsForOtherCycles(sourceUid, keepCycleId) {
            if (!sourceUid) return false;
            const before = gameState.scheduledEvents.length;
            gameState.scheduledEvents = gameState.scheduledEvents.filter(event => {
                if (!event || event.type !== 'followup') return true;
                if (event.snapshot?.sourceUid !== sourceUid) return true;
                const cycleId = getEventCycleId(event);
                if (cycleId && cycleId === keepCycleId) return true;
                return false;
            });
            return gameState.scheduledEvents.length !== before;
        }

        // One patient can be discharged more than once. Starting a new cycle
        // invalidates whatever an earlier discharge left pending for that patient.
        function beginDischargeCycle(p) {
            const cycleId = nextDischargeCycleId(p);
            cancelFollowupEventsForOtherCycles(p.uid, cycleId);
            return cycleId;
        }

        function createDischargeMonitor(p, options) {
            const cycleId = beginDischargeCycle(p);
            const monitor = GameScoring.createPostDischargeMonitor(p, options);
            monitor.cycleId = cycleId;
            return monitor;
        }

        function spawnFollowup(snapshot, event) {
            if (!snapshot || gameState.overtimeActive) return null;
            if (snapshot.sourceUid) {
                const existing = gameState.patients.find(p =>
                    p.uid === snapshot.sourceUid && (p.status === 'active' || p.status === 'waiting')
                );
                if (existing) return null;
            }
            const cycleId = snapshot.cycleId || getEventCycleId(event);
            if (cycleId) {
                // Either the original patient of that cycle is live again (returned
                // by its monitor) or a clone of it already exists: one live record
                // per discharge cycle.
                const liveForCycle = gameState.patients.find(p =>
                    (p.dischargeCycleId === cycleId || p.followupSourceCycleId === cycleId) &&
                    (p.status === 'active' || p.status === 'waiting')
                );
                if (liveForCycle) return null;
            }
            const baseCaseId = snapshot.baseCaseId || String(snapshot.caseId || '').split('__')[0];
            const caseData = getCaseById(baseCaseId);
            if (!caseData) return null;
            const worsened = snapshot.critical || (snapshot.severityTier || 0) >= 3 ||
                ['F3', 'F4', 'F5', 'F6', 'F7'].includes(snapshot.faceId);
            const needsWard = worsened;
            const freeSlot = findFreeSlot(
                needsWard,
                gameState.shiftType === 'night' && !needsWard
            );
            const followup = {
                uid: makeUid(),
                caseId: baseCaseId,
                baseCaseId,
                caseData,
                name: snapshot.name + '（复诊）',
                age: snapshot.age,
                sex: snapshot.sex,
                slotKey: freeSlot,
                status: freeSlot ? 'active' : 'waiting',
                visitMinutes: gameState.gameMinutes,
                spawnMinutes: gameState.gameMinutes,
                phase: 'HISTORY',
                label: '复诊：' + snapshot.label,
                complexity: Math.max(-100, snapshot.complexity || -30),
                faceId: snapshot.faceId || caseData.initialFace,
                severityTier: Math.max(snapshot.severityTier || 2, 2),
                critical: !!snapshot.critical || snapshot.severityTier >= 5,
                stabilized: false,
                canBecomeCritical: !!caseData.canBecomeCritical,
                criticalPrevented: false,
                criticalProgressionTimer: null,
                examsDone: [],
                diagnosisId: null,
                diagnosisCorrect: null,
                drugsUsed: [],
                devicesUsed: [],
                drugsConfirmed: false,
                devicesConfirmed: false,
                deteriorationTimer: 50,
                deathCountdown: (!!snapshot.critical || snapshot.severityTier >= 5) ?
                    getDeathCountdown(gameState.difficulty) : null,
                countdownNotified: false,
                waitTimer: 0,
                needsAdmission: needsWard,
                hasSeenPhysicalExam: false,
                treatOutcome: null,
                followupDone: false,
                isFollowup: true,
                // The clone belongs to the discharge cycle it was created from, but
                // it is not that patient: it carries no cycle token of its own, so it
                // cannot be mistaken for the source of the cycle.
                sourceUid: snapshot.sourceUid || null,
                followupSourceCycleId: cycleId || null,
                dischargeCycleSeq: 0,
                dischargeCycleId: null
            };
            gameState.patients.push(followup);
            if (freeSlot) {
                pushNotification('followup', followup.uid, followup.slotKey, '复诊：' + snapshot.label);
            } else {
                gameState.waitingQueue.push(followup.uid);
                pushNotification('followup', followup.uid, 'waiting', '复诊候诊：' + snapshot.label);
            }
            renderHUD();
            return followup;
        }

        function scheduleLegacyFollowupIfNeeded(p, isUnstable) {
            if (gameState.overtimeActive) return;
            const probability = isUnstable ? 0.15 : 0.05;
            if (Math.random() >= probability) return;
            const cycleId = p.dischargeCycleId || adoptLegacyDischargeCycleId(p);
            const snapshot = {
                sourceUid: p.uid,
                cycleId,
                name: p.name,
                age: p.age,
                sex: p.sex,
                caseId: p.caseId,
                baseCaseId: getBaseCaseId(p),
                label: p.label,
                complexity: p.complexity,
                faceId: p.faceId,
                severityTier: p.severityTier,
                critical: p.critical
            };
            const midpoint = gameState.startMinutes +
                Math.floor((gameState.endMinutes - gameState.startMinutes) / 2);
            const latest = gameState.endMinutes - 30;
            const earliest = Math.max(midpoint, gameState.gameMinutes + 5);
            if (earliest < latest) {
                const atMinutes = Math.floor(earliest + Math.random() * (latest - earliest));
                addScheduledEvent('followup', atMinutes, { snapshot, cycleId });
            }
        }

        function findReturnSlot() {
            const opCount = gameState.shiftType === 'night' ? 2 : 6;
            for (let i = 1; i <= opCount; i++) {
                const key = 'op-' + String(i).padStart(2, '0');
                if (!gameState.patients.some(p => p.slotKey === key && p.status === 'active')) return key;
            }
            for (let i = 1; i <= 6; i++) {
                const key = 'wd-' + String(i).padStart(2, '0');
                if (!gameState.patients.some(p => p.slotKey === key && p.status === 'active')) return key;
            }
            return null;
        }

        function returnDischargedPatientToHospital(p, monitor) {
            if (!p || p.status !== 'discharged') return;
            const freeSlot = findReturnSlot();
            const prevComplexity = Number(monitor?.baselineComplexity ?? p.complexity ?? -20);
            const nextComplexity = Math.max(-100, Math.min(prevComplexity - 4, Number(monitor?.currentComplexity ?? prevComplexity - 10)));
            p.complexity = nextComplexity;
            p.severityTier = Math.max(
                getSeverityTier(nextComplexity),
                Number(monitor?.currentSeverityTier ?? getSeverityTier(nextComplexity))
            );
            if (monitor?.currentCritical || p.severityTier >= 5) {
                p.critical = true;
                p.stabilized = false;
                p.deathCountdown = getDeathCountdown(gameState.difficulty);
                p.countdownNotified = false;
            } else {
                p.stabilized = false;
                p.unstable = true;
            }
            if (p.caseData?.faceProgression?.length) {
                const fp = p.caseData.faceProgression;
                p.faceId = p.severityTier >= 4 ? (fp[0] || 'F6') : (fp[1] || fp[0] || getDisplayFace(null, p.severityTier));
            } else {
                p.faceId = getDisplayFace(null, p.severityTier);
            }
            p.slotKey = freeSlot;
            p.status = freeSlot ? 'active' : 'waiting';
            p.isReturned = true;
            // The cycle ends with a return: a legacy follow-up of the same cycle
            // must never spawn afterwards, whether it is still pending or was
            // deferred while the window was open.
            cancelFollowupEventsForCycle(monitor?.cycleId || p.dischargeCycleId);
            p.returnCount = (p.returnCount || 0) + 1;
            p.spawnMinutes = gameState.gameMinutes;
            p.waitTimer = 0;
            p.deteriorationTimer = p.critical ? 35 : 45;
            if (!freeSlot && !gameState.waitingQueue.includes(p.uid)) {
                gameState.waitingQueue.push(p.uid);
            }
            gameState.returnHospitalCount = (gameState.returnHospitalCount || 0) + 1;
            calculateShiftRating();
            updateShiftRatingDisplay();
            calculateScore();
            pushNotification(
                'return_urgent',
                p.uid,
                freeSlot || 'waiting',
                '病情恶化返院 · 基础分 ' + GameScoring.getReturnHospitalPenalty(1) + '（复杂度 ' + prevComplexity + ' → ' + p.complexity + '）',
                {
                    prevComplexity,
                    currentComplexity: p.complexity,
                    reason: monitor?.triggerReason || '离院后短时间内病情恶化',
                    returnCount: p.returnCount
                }
            );
            if (typeof audioEngine !== 'undefined' && typeof audioEngine.triggerErrorMusic === 'function') {
                audioEngine.triggerErrorMusic();
            }
        }

        function schedulePatientSurgery(patientId, chosenSurgery, hasSurgicalIndication) {
            const p = gameState.patients.find(pp => pp.uid === patientId);
            if (!p || p.status !== 'active' || p.inSurgery || !chosenSurgery) return;

            const durationMin = Math.max(15, Number(chosenSurgery.durationMin || 35));
            const wasAlreadyResolved = Boolean(p.surgeryResolved);
            // Preparation is not surgery: the patient's deterioration and critical
            // countdown must continue during these 10 minutes.
            p.preparingSurgery = true;
            p.inSurgery = false;
            p.surgeryState = {
                surgeryId: chosenSurgery.id,
                displayName: chosenSurgery.displayName,
                correct: Boolean(chosenSurgery.correct),
                hasSurgicalIndication: Boolean(hasSurgicalIndication),
                wasAlreadyResolved,
                preparing: true,
                scheduledAt: gameState.gameMinutes,
                durationMin,
                completeAt: gameState.gameMinutes + 10 + durationMin
            };

            advanceTime(10, 'surgery_prep');

            // Handoff may settle a preparation in progress; a patient may also
            // deteriorate or die before the operation actually begins.
            if (gameState.screen !== 'game' || p.status !== 'active' ||
                !p.preparingSurgery || !p.surgeryState) {
                if (p.preparingSurgery) {
                    p.preparingSurgery = false;
                    p.surgeryState = null;
                }
                return;
            }

            p.preparingSurgery = false;
            p.inSurgery = true;
            p.surgeryState.preparing = false;

            const completeAt = gameState.gameMinutes + durationMin;
            p.surgeryState.completeAt = completeAt;
            addScheduledEvent('surgery_complete', completeAt, { patientId: p.uid });
            pushNotification(
                'surgery_sched',
                p.uid,
                p.slotKey,
                `已预约手术：${chosenSurgery.displayName} · 预计 ${formatTime(completeAt)} 回床`
            );
            saveGame();
            renderHUD();
        }

        function completePatientSurgery(patientId, options = {}) {
            const p = gameState.patients.find(pp => pp.uid === patientId);
            if (!p || (!p.inSurgery && !p.preparingSurgery) || !p.surgeryState) return null;

            const state = p.surgeryState;
            const earlyAtHandoff = Boolean(options.earlyAtHandoff);
            p.inSurgery = false;
            p.preparingSurgery = false;
            p.surgeryState = null;
            if (!Array.isArray(p.surgeryHistory)) p.surgeryHistory = [];

            // Remove any leftover scheduled surgery_complete events for this patient.
            gameState.scheduledEvents = gameState.scheduledEvents.filter(
                event => !(event && event.type === 'surgery_complete' && event.patientId === p.uid)
            );

            const outcome = GameScoring.applySurgeryOutcome(p, gameState, {
                correct: state.correct,
                hasSurgicalIndication: state.hasSurgicalIndication,
                wasAlreadyResolved: state.wasAlreadyResolved
            });

            let summaryText = '';
            let notifType = 'surgery_ok';

            if (outcome.kind === 'redundant') {
                p.complexity = Math.max(-100, (p.complexity || -20) - 6);
                p.severityTier = getSeverityTier(p.complexity);
                notifType = 'surgery_warn';
                summaryText = `${state.displayName}（重复手术，基础分 -30）`;
            } else if (outcome.kind === 'success') {
                const wasCriticalUnstable = Boolean(p.critical && !p.stabilized);
                p.complexity = Math.min(-10, (p.complexity || -50) + 35);
                p.severityTier = getSeverityTier(p.complexity);
                p.stabilized = true;
                p.unstable = false;
                if (p.critical) {
                    if (wasCriticalUnstable) gameState.stabilizedCriticals++;
                    p.deathCountdown = null;
                    p.countdownNotified = false;
                } else if (p.canBecomeCritical) {
                    p.criticalPrevented = true;
                }
                p.faceId = getDisplayFace(null, p.severityTier);
                notifType = 'surgery_ok';
                const offsetNote = outcome.offsetWrongCount > 0 ? '，已抵消此前手术失误扣分' : '';
                summaryText = `${state.displayName} 术式得当，病情明显好转（+50分${offsetNote}）`;
            } else {
                p.complexity = Math.max(-100, (p.complexity || -30) - 16);
                p.severityTier = Math.min(5, Math.max(getSeverityTier(p.complexity), (p.severityTier || 0) + 1));
                p.stabilized = false;
                p.unstable = true;
                p.faceId = getDisplayFace(null, p.severityTier);
                if (p.critical) {
                    const baseCd = p.deathCountdown ?? getDeathCountdown(gameState.difficulty);
                    p.deathCountdown = Math.max(15, baseCd - 15);
                    p.countdownNotified = false;
                }
                notifType = 'surgery_warn';
                summaryText = outcome.kind === 'unindicated'
                    ? `${state.displayName} 无手术指征过度手术，病情加重（-60分）`
                    : `${state.displayName} 术式不当，术后病情恶化（-60分，可重新预约补救）`;
            }

            p.surgeryHistory.push({
                surgeryId: state.surgeryId,
                displayName: state.displayName,
                kind: outcome.kind,
                summary: summaryText,
                completedAt: formatTime(gameState.gameMinutes),
                earlyAtHandoff
            });

            calculateShiftRating();
            updateShiftRatingDisplay();
            calculateScore();

            if (!earlyAtHandoff && gameState.screen === 'game') {
                pushNotification(notifType, p.uid, p.slotKey, summaryText);
                if ((outcome.kind === 'wrong' || outcome.kind === 'unindicated') &&
                    typeof audioEngine !== 'undefined' && typeof audioEngine.triggerErrorMusic === 'function') {
                    audioEngine.triggerErrorMusic();
                }
                saveGame();
                renderHUD();
            }
            return outcome;
        }

        function settlePendingSurgeriesForHandoff() {
            gameState.patients.forEach(p => {
                if (!p) return;

                // A patient who died or otherwise left active care during pre-op
                // preparation must not receive a surgery outcome at handoff.
                if (p.status !== 'active') {
                    if (p.preparingSurgery || p.inSurgery) {
                        p.preparingSurgery = false;
                        p.inSurgery = false;
                        p.surgeryState = null;
                        gameState.scheduledEvents = gameState.scheduledEvents.filter(
                            event => !(event && event.type === 'surgery_complete' && event.patientId === p.uid)
                        );
                    }
                    return;
                }

                if ((p.inSurgery || p.preparingSurgery) && p.surgeryState) {
                    completePatientSurgery(p.uid, { earlyAtHandoff: true });
                }
            });
        }

        function signedPoints(value) {
            return value > 0 ? '+' + value : String(value);
        }

        // The cached total may predate the last action. Price both sides with
        // the same scoring rules while retaining the rating the player saw.
        function startDischargeReceipt(p) {
            return {
                ratingBefore: gameState.shiftRating,
                rawBefore: getRawShiftRating(),
                scoreBefore: calculateScore(),
                previousRating: p.completenessScored ? p.completenessRatingDelta || 0 : 0,
                previousScore: p.completenessScored ? p.completenessScoreDelta || 0 : 0
            };
        }

        function settleDischarge(before, p, report = null, unstable = false) {
            const ratingAfter = calculateShiftRating();
            updateShiftRatingDisplay();
            const scoreAfter = calculateScore();
            const ratingNet = ratingAfter - before.ratingBefore;
            const completeness = report ? report.ratingDelta - before.previousRating : 0;
            // Only patient load, occupancy and completeness change at discharge.
            // Separate the displayed limit from the uncapped change.
            const rawDelta = getRawShiftRating() - before.rawBefore;
            return {
                ...before, ratingAfter, ratingNet, scoreAfter,
                scoreNet: scoreAfter - before.scoreBefore,
                loadDelta: rawDelta - completeness,
                adjustment: ratingNet - rawDelta,
                baseDelta: report ? report.scoreDelta - before.previousScore : unstable ? -30 : 0,
                multiplier: Number(getScoreMultiplier().toFixed(4)),
                monitoring: p.postDischargeMonitor?.shouldDeteriorate === true,
                windowMinutes: p.postDischargeMonitor?.windowMinutes
            };
        }

        function receiptSummary(receipt) {
            return `当班净变化 ${signedPoints(receipt.ratingNet)} · 总分 ${signedPoints(receipt.scoreNet)} · 查看明细`;
        }

        function renderDischargeReceipt(r, report) {
            if (!r) return '';
            const row = (label, value) => `<div><span>${label}</span><span>${value}</span></div>`;
            const points = signedPoints;
            return `<section class="score-receipt">
                ${row('离院后负荷与床位压力变化', points(r.loadDelta))}
                ${report && r.previousRating ? row('撤销上次完整性奖惩', points(-r.previousRating)) : ''}
                ${report ? row('本次诊断完整性', points(report.ratingDelta)) : ''}
                ${r.adjustment ? row('评分上下限与刷新修正', points(r.adjustment)) : ''}
                ${row('<strong>当班净变化</strong>', `<strong>${points(r.ratingBefore)} → ${points(r.ratingAfter)}（${points(r.ratingNet)}）</strong>`)}
                ${row(report ? '完整性基础分净变化' : '不稳定出院基础分', points(r.baseDelta))}
                ${row('<strong>累计总分变化</strong>', `<strong>${r.scoreBefore} → ${r.scoreAfter}（${points(r.scoreNet)}）</strong>`)}
                <p>总分计入当班净变化和基础分变动，按 ×${r.multiplier} 计算后向下取整，最低为 0。</p>
                <p>${r.monitoring ? `离院后 ${r.windowMinutes} 分钟内若恶化返院，另计返院基础分 ${GameScoring.getReturnHospitalPenalty(1)}，本次未扣。返院会重新计算在院负荷。` : '本次无恶化返院扣分。'}</p>
            </section>`;
        }

        function handleFinishDiagnosis(patientId) {
            const p = gameState.patients.find(pp => pp.uid === patientId);
            if (!p || p.status !== 'active' || p.inSurgery) return;
            const isOutpatientOrER = !!(p.slotKey && p.slotKey.startsWith('op-'));
            if (!isOutpatientOrER) {
                handleDischarge(patientId);
                return;
            }
            const report = GameScoring.evaluateDiagnosisCompleteness(p, {
                department: gameState.department,
                isOutpatientOrER: true
            });
            const before = startDischargeReceipt(p);
            GameScoring.applyCompletenessScore(p, gameState, report);
            gameState.finishedDiagnosesCount = (gameState.finishedDiagnosesCount || 0) + 1;

            const unstableFaceIds = ['F3', 'F4', 'F5', 'F6', 'F7'];
            const isUnstable = unstableFaceIds.includes(p.faceId) ||
                (p.faceId === 'F8' && !p.stabilized) ||
                (p.critical && !p.stabilized) ||
                !GameScoring.isTreatmentResolved(p);

            const dischargedFrom = p.slotKey;
            p.status = 'discharged';
            p.slotKey = null;
            p.postDischargeMonitor = createDischargeMonitor(p, {
                nowMinutes: gameState.gameMinutes,
                deteriorationMultiplier: getDeteriorationMultiplier(gameState.difficulty),
                source: 'finish_diagnosis',
                isOutpatientOrER: true
            });

            report.receipt = settleDischarge(before, p, report);
            const deltaText = receiptSummary(report.receipt);
            pushNotification(
                'finish_diag',
                p.uid,
                dischargedFrom || '已出院',
                `诊断完整性 ${report.totalScore}分（${report.grade}）· ${deltaText}`,
                { report }
            );

            scheduleLegacyFollowupIfNeeded(p, isUnstable);
            saveGame();
            renderHUD();
        }

        function openCompletenessDetailModal(report) {
            if (!report) return;
            const ratingSign = report.ratingDelta > 0 ? '+' : '';
            const scoreSign = report.scoreDelta > 0 ? '+' : '';
            const gradeClass = `completeness-grade-${report.gradeLevel || 'pass'}`;
            const breakdownHtml = (report.breakdown || []).map(item => `
                <div class="completeness-row">
                    <div class="completeness-row-head">
                        <span class="completeness-row-title">${escapeHtml(item.label)}</span>
                        <span class="completeness-row-score">${item.score} / ${item.max}</span>
                    </div>
                    <div class="completeness-row-detail">${escapeHtml(item.detail)}</div>
                </div>
            `).join('');
            const penaltiesHtml = (report.penalties && report.penalties.length > 0)
                ? `<div class="completeness-penalties">
                    <h4>额外扣分项</h4>
                    ${report.penalties.map(pen => `<div class="completeness-penalty-item"><span>${escapeHtml(pen.reason)}</span><span>-${pen.points} 分</span></div>`).join('')}
                </div>`
                : '';

            showModalHTML(`
                <div class="modal-header">
                    <h2>诊断完整性明细 · ${escapeHtml(report.patientName)}</h2>
                    <button class="modal-close" id="modalClose" aria-label="关闭">×</button>
                </div>
                <div class="modal-body">
                    <div class="completeness-summary ${gradeClass}">
                        <div class="completeness-score-num">${report.totalScore}<span>分</span></div>
                        <div class="completeness-summary-meta">
                            <div class="completeness-grade-badge">${escapeHtml(report.grade)}</div>
                            <div class="completeness-impact">完整性奖惩 · 当班 ${ratingSign}${report.ratingDelta} / 基础分 ${scoreSign}${report.scoreDelta}</div>
                        </div>
                    </div>
                    ${renderDischargeReceipt(report.receipt, report)}
                    <div class="completeness-list">${breakdownHtml}</div>
                    ${penaltiesHtml}
                </div>
                <div class="modal-actions">
                    <button class="btn-primary" id="completenessDetailClose">知道了</button>
                </div>
            `);
            document.getElementById('modalClose')?.addEventListener('click', closeModal);
            document.getElementById('completenessDetailClose')?.addEventListener('click', closeModal);
        }

        function handleDischarge(patientId) {
            const p = gameState.patients.find(pp => pp.uid === patientId);
            if (!p || p.status !== 'active' || p.inSurgery) return;
            const before = startDischargeReceipt(p);
            const unstableFaceIds = ['F3', 'F4', 'F5', 'F6', 'F7'];
            const isUnstable = unstableFaceIds.includes(p.faceId) ||
                (p.faceId === 'F8' && !p.stabilized);
            p.status = 'discharged';
            const dischargedFrom = p.slotKey;
            p.slotKey = null;
            p.postDischargeMonitor = createDischargeMonitor(p, {
                nowMinutes: gameState.gameMinutes,
                deteriorationMultiplier: getDeteriorationMultiplier(gameState.difficulty),
                source: 'discharge',
                isOutpatientOrER: false
            });
            if (isUnstable) gameState.unstableDischarges++;
            const receipt = settleDischarge(before, p, null, isUnstable);
            pushNotification('followup', p.uid, dischargedFrom || '已出院', receiptSummary(receipt), { receipt });
            scheduleLegacyFollowupIfNeeded(p, isUnstable);
            saveGame();
            renderHUD();
        }

        function movePatientToWard(p, wardKey) {
            p.slotKey = wardKey;
            p.status = 'active';
            p.needsAdmission = true;
            pushNotification('admit', p.uid, p.slotKey, p.name + ' 已转至' + getSlotLabel(wardKey));
            closeModal();
            advanceTime(15, 'admit');
            renderHUD();
        }

        function transferPatientOut(p) {
            p.status = 'transferred_out';
            p.slotKey = null;
            pushNotification('followup', p.uid, '已转科', p.name + ' 已申请转科');
            closeModal();
            advanceTime(15, 'transfer');
            renderHUD();
        }

        function showUrgentWardVacate(p) {
            const wardPatients = gameState.patients
                .filter(item => item.status === 'active' && item.slotKey?.startsWith('wd-') && !item.inSurgery)
                .sort((a, b) => a.slotKey.localeCompare(b.slotKey));
            let html = `<div class="modal-header"><h2>加急腾床 · ${escapeHtml(p.name)}</h2>
                <button class="modal-close" id="modalClose" aria-label="关闭">×</button></div>
                <div class="modal-body">${wardPatients.length
                    ? '<p>请选择一名当前病房患者办理出院：</p>'
                    : '<p>当前病房患者均在手术中，暂无法加急腾床。</p>'}`;
            wardPatients.forEach(patient => {
                html += `<div class="short-list-option" data-urgent-discharge-uid="${escapeHtml(patient.uid)}" role="button" tabindex="0" style="cursor:pointer;">
                    <span>${escapeHtml(patient.name)}</span>
                    <span style="color:var(--muted);font-size:12px;">${escapeHtml(getSlotLabel(patient.slotKey))}</span>
                </div>`;
            });
            html += `</div><div class="modal-actions"><button class="btn-secondary" id="urgentVacateCancel">取消</button></div>`;
            showModalHTML(html);
            document.getElementById('modalClose').addEventListener('click', closeModal);
            document.getElementById('urgentVacateCancel').addEventListener('click', closeModal);
            document.querySelectorAll('[data-urgent-discharge-uid]').forEach(row => {
                const choosePatient = () => {
                    const chosen = gameState.patients.find(item =>
                        item.uid === row.dataset.urgentDischargeUid
                    );
                    if (!chosen || chosen.status !== 'active' ||
                        !chosen.slotKey?.startsWith('wd-')) return;
                    const freedWard = chosen.slotKey;
                    handleDischarge(chosen.uid);
                    if (!gameState.patients.some(item => item.uid === p.uid &&
                            item.status === 'active')) return;
                    movePatientToWard(p, freedWard);
                };
                row.addEventListener('click', choosePatient);
                row.addEventListener('keydown', event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        choosePatient();
                    }
                });
            });
        }

        function handleTransfer(patientId) {
            const p = gameState.patients.find(pp => pp.uid === patientId);
            if (!p || p.status !== 'active' || p.inSurgery) return;
            const freeWard = findFreeSlot(true, false);
            const alreadyInWard = p.slotKey?.startsWith('wd-');
            if (!alreadyInWard) {
                if (freeWard) {
                    showModal('收治入院', '患者将转入当前空病房床。', [{
                        label: '收治入院',
                        action: () => movePatientToWard(p, freeWard)
                    }, {
                        label: '申请转科',
                        action: () => transferPatientOut(p),
                        cls: 'btn-secondary'
                    }, {
                        label: '取消',
                        action: () => closeModal(),
                        cls: 'btn-secondary'
                    }]);
                } else {
                    showModal('病房满员', '病房已满，可以申请转科或加急腾床。', [{
                        label: '加急腾床',
                        action: () => showUrgentWardVacate(p)
                    }, {
                        label: '申请转科',
                        action: () => transferPatientOut(p),
                        cls: 'btn-secondary'
                    }, {
                        label: '取消',
                        action: () => closeModal(),
                        cls: 'btn-secondary'
                    }]);
                }
                return;
            }
            if (!freeWard) {
                // 已在病房的患者保持原有转科流程。
                showModal('病房满员', '病房已满，可以申请转科或加急腾床。', [{
                    label: '申请转科',
                    action: () => transferPatientOut(p),
                    cls: 'btn-secondary'
                }, { label: '取消', action: () => closeModal(), cls: 'btn-secondary' }]);
                return;
            }
            movePatientToWard(p, freeWard);
        }

        function renderVisitSupplement(p) {
            const sections = [];
            function addNote(title, text) {
                sections.push(`<section><h4>${title}</h4><p>${escapeHtml(text)}</p></section>`);
            }
            if (p.hasSeenPhysicalExam) {
                addNote('本次查体', p.caseData.physicalExam || '已完成查体');
            }
            if (p.examsDone.length) {
                const rows = p.examsDone.map(exam => {
                    // Keep simulated reports distinct from actual case findings.
                    const example = exam.result === '检查结果已回报（示例）';
                    return `<div><dt>${escapeHtml(exam.displayName)}</dt>
                        <dd>${example ? '<span class="chart-example">已回报（示例）</span>' : escapeHtml(exam.result)}</dd></div>`;
                }).join('');
                sections.push(`<section><h4>已回报检查 <span>${p.examsDone.length} 项</span></h4>
                    <dl class="chart-results">${rows}</dl></section>`);
            }
            if (p.diagnosisId) {
                const diagnosis = p.caseData.diagnosisOptions.find(d => d.id === p.diagnosisId);
                addNote('值班医师诊断', diagnosis?.label || p.diagnosisId);
            }
            if (p.inSurgery && p.surgeryState) {
                addNote('手术中', `${p.surgeryState.displayName}（预计 ${formatTime(p.surgeryState.completeAt)} 回床）`);
            }
            if (p.surgeryHistory?.length) {
                const rows = p.surgeryHistory.map(s => `<div><dt>${escapeHtml(s.completedAt)}</dt>
                    <dd>${escapeHtml(s.summary)}</dd></div>`).join('');
                sections.push(`<section><h4>手术记录</h4><dl class="chart-results chart-operations">${rows}</dl></section>`);
            }
            return `<section class="chart-supplement"><h3>本次就诊补充</h3>
                ${sections.join('') || '<p>暂无补充记录。</p>'}</section>`;
        }

        function renderPatientChart(p, body, type = p.slotKey?.startsWith('wd-') ? 'admission' : 'outpatient', animate = false) {
            const caseData = p.caseData;
            const chart = caseData.formalChart || {};
            const commonFields = [
                ['chiefComplaintFormal', '主诉'],
                ['presentIllness', '现病史'],
                ['pastHistory', '既往史'],
                ['allergyHistory', '过敏史']
            ];
            const admissionExtraAfterAllergy = [
                ['personalHistory', '个人史'],
                ['maritalObstetricHistory', p.sex === 'female' ? '婚育史/月经史' : '婚育史'],
                ['familyHistory', '家族史']
            ];
            const afterAllergy = [
                ['physicalExam', '体格检查']
            ];
            const admissionExam = [['specialtyExam', '专科情况']];
            const ending = [
                ['auxExamsOnArrival', '辅助检查'],
                ['preArrivalImpression', '初步诊断（接诊前印象）'],
                ['arrivalPlanNote', '处理意见'],
                ['recordSignedBy', '医师签名']
            ];

            const fields = [];
            fields.push(['__visitTime', '就诊时间'], ['__deptLabel', '科别']);
            if (type === 'admission') fields.push(['demographics', '一般项目']);
            fields.push(...commonFields);
            if (type === 'admission') fields.push(...admissionExtraAfterAllergy);
            fields.push(...afterAllergy);
            if (type === 'admission') fields.push(...admissionExam);
            fields.push(...ending);
            let html = `<div class="chart-type-switch" role="group" aria-label="病历类型">
                <button data-chart-type="outpatient" class="${type === 'outpatient' ? 'selected' : ''}" aria-pressed="${type === 'outpatient'}">门急诊</button>
                <button data-chart-type="admission" class="${type === 'admission' ? 'selected' : ''}" aria-pressed="${type === 'admission'}">入院记录</button>
            </div>`;
            fields.forEach(([key, label]) => {
                let value = key === '__visitTime' ? formatTime(p.visitMinutes ?? gameState.gameMinutes) :
                    key === '__deptLabel' ? getDeptName(caseData.department || gameState.department) :
                    chart[key];
                if (!value && key === 'demographics') {
                    value = `${p.sex === 'female' ? '女' : '男'}，年龄 ${p.age} 岁；病史由本人或家属陈述。`;
                }
                if (!value) return;
                html += `<section class="chart-section"><h3>${label}</h3><p>${escapeHtml(value)}</p></section>`;
            });
            html += `${renderVisitSupplement(p)}
            ${chart.sourceNote ? `<p class="chart-source">资料来源：${escapeHtml(chart.sourceNote)}</p>` : ''}
            <p class="chart-disclaimer">虚构教学病例 · 非真实诊疗建议</p>`;
            body.innerHTML = html;
            body.dataset.chartType = type;
            body.querySelectorAll('[data-chart-type]').forEach(button => {
                button.addEventListener('click', () => {
                    const nextType = button.dataset.chartType;
                    if (nextType === type) return;
                    renderPatientChart(p, body, nextType, animate);
                    body.scrollTop = 0;
                    body.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
                });
            });
            if (animate) applyStaggerEntrance(body, '.chart-section', 8);
        }

        function openFullChart(patientId) {
            const p = gameState.patients.find(pp => pp.uid === patientId);
            if (!p) return;
            const sidebar = document.getElementById('patientHistory');
            if (sidebar?.dataset.patientId === p.uid && sidebar.getClientRects().length) {
                sidebar.focus({ preventScroll: true });
                sidebar.scrollIntoView({ block: 'nearest' });
                return;
            }
            const title = `完整病历 · ${p.name} · ${getSlotLabel(p.slotKey)}`;
            showModalHTML(`
                <div class="modal-header"><h2>${escapeHtml(title)}</h2>
                  <button class="modal-close" id="modalClose" aria-label="关闭病历">×</button></div>
                <div class="modal-body" id="fullChartBody"></div>
                <div class="modal-actions"><button class="btn-secondary" id="fullChartClose">关闭</button></div>
            `);
            renderPatientChart(p, document.getElementById('fullChartBody'), undefined, true);
            document.getElementById('fullChartClose').addEventListener('click', closeModal);
            document.getElementById('modalClose').addEventListener('click', closeModal);
        }
