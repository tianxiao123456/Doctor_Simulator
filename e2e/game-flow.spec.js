const { test, expect } = require('@playwright/test');

test('player can start a shift, treat a patient, and hand off', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    // Enable in-game hints so the test can choose case-authored correct options
    // through the same visible controls a player uses.
    await page.goto('/');
    await page.evaluate(() => {
        localStorage.setItem('dutyDoctorSim.save.v1', JSON.stringify({
            version: 1,
            tutorialPromptSeen: true,
            settings: { hintsEnabled: true, reduceMotion: true }
        }));
    });
    await page.reload();
    await expect(page).toHaveTitle('值班医生模拟器');
    await expect(page.locator('#btnCampaign')).toBeEnabled();

    await page.locator('#btnCampaign').click();
    await page.locator('[data-diff="easy"]').click();
    await page.locator('#btnDiffNext').click();
    await page.locator('#btnDeptNext').click();
    await page.locator('#btnStartShift').click();

    await expect(page.locator('.game-header')).toBeVisible();
    const firstPatientSlot = page.locator('.slot-cell:not(.empty-slot)').first();
    await expect(firstPatientSlot).toBeVisible();
    await firstPatientSlot.click();
    await expect(page.locator('#btnDiag')).toBeVisible();

    // Read only the selected synthetic case's authored answer IDs; all actions
    // below are still performed through the rendered game UI.
    const patient = await page.evaluate(() => {
        const selected = gameState.patients.find(item => item.uid === gameState.selectedPatientId);
        if (!selected) return null;
        return {
            uid: selected.uid,
            correctDrugIds: selected.caseData.correctDrugIds || [],
            correctDeviceIds: selected.caseData.correctDeviceIds || [],
            correctDiagnosisId: (selected.caseData.diagnosisOptions || []).find(option => option.correct)?.id
        };
    });
    expect(patient).not.toBeNull();
    expect(patient.correctDiagnosisId).toBeTruthy();

    await page.locator('#btnDiag').click();
    const correctDiagnosis = page.locator('.diag-option:has(.hint-badge)').first();
    await expect(correctDiagnosis).toBeVisible();
    await correctDiagnosis.click();
    await page.locator('#diagConfirm').click();
    await expect(page.locator('#leftNarrative')).toContainText('诊断');

    if (patient.correctDrugIds.length > 0 || patient.correctDeviceIds.length === 0) {
        await page.locator('#btnDrug').click();
        const correctDrugs = page.locator('.short-list-option[data-drug-choice]:has(.hint-badge)');
        await expect(correctDrugs.first()).toBeVisible();
        const drugCount = await correctDrugs.count();
        for (let index = 0; index < drugCount; index++) {
            await correctDrugs.nth(index).click();
        }
        await page.locator('#drugConfirm').click();
    }

    if (patient.correctDeviceIds.length > 0) {
        await page.locator('#btnDevice').click();
        const correctDevices = page.locator('.short-list-option[data-device-choice]:has(.hint-badge)');
        await expect(correctDevices.first()).toBeVisible();
        const deviceCount = await correctDevices.count();
        for (let index = 0; index < deviceCount; index++) {
            await correctDevices.nth(index).click();
        }
        await page.locator('#devConfirm').click();
    }

    const treatmentState = await page.evaluate(() => {
        const selected = gameState.patients.find(item => item.uid === gameState.selectedPatientId);
        return {
            diagnosisCorrect: selected?.diagnosisCorrect,
            treatmentResolved: selected?.treatmentResolved,
            correctDiagnoses: gameState.correctDiagnoses,
            correctTreatments: gameState.correctTreatments
        };
    });
    expect(treatmentState.diagnosisCorrect).toBe(true);
    expect(treatmentState.treatmentResolved).toBe(true);
    expect(treatmentState.correctDiagnoses).toBe(1);
    expect(treatmentState.correctTreatments).toBe(1);

    page.once('dialog', dialog => dialog.accept());
    await page.locator('#btnMenuLeave').click();
    await expect(page.locator('#screenContainer h2')).toHaveText('提前离岗结算');
    await expect(page.locator('#btnNextAction')).toBeVisible();

    expect(pageErrors).toEqual([]);
});

test('outpatient finish diagnosis scores in real time, shows detail modal, and returns patient if deteriorating within 5 min', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    await page.goto('/');
    await page.evaluate(() => {
        localStorage.setItem('dutyDoctorSim.save.v1', JSON.stringify({
            version: 1,
            tutorialPromptSeen: true,
            settings: { hintsEnabled: true, reduceMotion: true }
        }));
    });
    await page.reload();

    await page.locator('#btnCampaign').click();
    await page.locator('[data-diff="normal"]').click();
    await page.locator('#btnDiffNext').click();
    await page.locator('#btnDeptNext').click();
    await page.locator('#btnStartShift').click();

    // Ensure an outpatient (op-*) exists deterministically regardless of initial random draw,
    // and also verify ward patients still show "办理出院".
    const wardSlot = page.locator('.slot-cell[data-slot^="wd-"]:not(.empty-slot)').first();
    if (await wardSlot.count() > 0) {
        await wardSlot.click();
        await expect(page.locator('#btnDischarge')).toBeVisible();
        await expect(page.locator('#btnFinishDiagnosis')).toHaveCount(0);
    }

    await page.evaluate(() => {
        const hasOp = gameState.patients.some(p => p.status === 'active' && p.slotKey?.startsWith('op-'));
        if (!hasOp) {
            const opCase = getCasePool(gameState.department).find(c => !c.critical && !c.needsAdmission);
            if (opCase) spawnPatient(opCase, { allowVariant: true });
        }
    });

    // Pick an outpatient slot (op-*)
    const opSlot = page.locator('.slot-cell[data-slot^="op-"]:not(.empty-slot)').first();
    await expect(opSlot).toBeVisible();
    await opSlot.click();

    await expect(page.locator('#btnFinishDiagnosis')).toBeVisible();
    await expect(page.locator('#btnDischarge')).toHaveCount(0);

    // Do a diagnosis first so we can verify records are retained after return
    await page.locator('#btnDiag').click();
    await page.locator('.diag-option:has(.hint-badge)').first().click();
    await page.locator('#diagConfirm').click();

    const beforeFinish = await page.evaluate(() => {
        const p = gameState.patients.find(item => item.uid === gameState.selectedPatientId);
        return { uid: p.uid, name: p.name, minutes: gameState.gameMinutes, diagId: p.diagnosisId };
    });

    // Click finish diagnosis without treatment -> immediate discharge, 0 time cost, notification appears
    await page.locator('#btnFinishDiagnosis').click();

    const afterFinish = await page.evaluate((uid) => {
        const p = gameState.patients.find(item => item.uid === uid);
        const prob = p?.postDischargeMonitor?.returnProbability;
        if (p?.postDischargeMonitor) {
            // Pin the probability draw in E2E after asserting the production probability cap (<= 60%).
            p.postDischargeMonitor.returnRoll = 0.1;
        }
        return {
            status: p?.status,
            minutes: gameState.gameMinutes,
            hasMonitor: !!p?.postDischargeMonitor?.active,
            returnProbability: prob
        };
    }, beforeFinish.uid);
    expect(afterFinish.status).toBe('discharged');
    expect(afterFinish.minutes).toBe(beforeFinish.minutes);
    expect(afterFinish.hasMonitor).toBe(true);
    expect(afterFinish.returnProbability).toBeGreaterThan(0);
    expect(afterFinish.returnProbability).toBeLessThanOrEqual(0.6);

    // Click finish_diag notification to open completeness detail modal
    const finishNotif = page.locator('.notification-card[data-notif-type="finish_diag"]').first();
    await expect(finishNotif).toBeVisible();
    await expect(finishNotif).toContainText('诊断结束');
    await expect(finishNotif).toContainText(beforeFinish.name);
    await finishNotif.click();
    await expect(page.locator('#completenessDetailClose')).toBeVisible();
    await page.locator('#completenessDetailClose').click();

    // Advance 15 minutes -> crosses 5-minute window -> untreated patient deteriorates severely and returns
    await page.locator('#btnStandby15').click();

    const returnNotif = page.locator('.notification-card[data-notif-type="return_urgent"]').first();
    await expect(returnNotif).toBeVisible();
    await expect(returnNotif).toContainText('病情恶化返院');
    await expect(returnNotif).toContainText('基础分 -50');
    await expect(returnNotif).toContainText(beforeFinish.name);

    // Clicking urgent return notification jumps directly to returned patient with retained diagnosis
    await returnNotif.click();
    const returnedState = await page.evaluate((uid) => {
        const p = gameState.patients.find(item => item.uid === uid);
        return {
            selectedId: gameState.selectedPatientId,
            status: p?.status,
            slotKey: p?.slotKey,
            isReturned: p?.isReturned,
            diagId: p?.diagnosisId,
            returnHospitalCount: gameState.returnHospitalCount
        };
    }, beforeFinish.uid);
    expect(returnedState.selectedId).toBe(beforeFinish.uid);
    expect(returnedState.status).toBe('active');
    expect(returnedState.slotKey?.startsWith('op-')).toBe(true);
    expect(returnedState.isReturned).toBe(true);
    expect(returnedState.diagId).toBe(beforeFinish.diagId);
    expect(returnedState.returnHospitalCount).toBeGreaterThanOrEqual(1);

    expect(pageErrors).toEqual([]);
});

test('mobile viewport shows homepage GitHub link, bottom drawer, 4x2 actions, and circular more menu', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.evaluate(() => {
        localStorage.setItem('dutyDoctorSim.save.v1', JSON.stringify({
            version: 1,
            tutorialPromptSeen: true,
            settings: { hintsEnabled: true, reduceMotion: true }
        }));
    });
    await page.reload();

    // Homepage shows redesigned hero, ECG monitor, career stats, switchable tips, and GitHub link; global disclaimer footer is removed.
    await expect(page.locator('.home-hero-card')).toBeVisible();
    await expect(page.locator('.home-ecg-monitor')).toBeVisible();
    await expect(page.locator('.home-stat-tile')).toHaveCount(4);
    const tipText = page.locator('#homeTipText');
    const firstTip = await tipText.textContent();
    await page.locator('#btnRefreshHomeTip').click();
    await expect(tipText).not.toHaveText(firstTip || '');

    const githubLink = page.locator('#githubRepoLink');
    await expect(githubLink).toBeVisible();
    await expect(githubLink).toContainText('开源仓库 · GitHub');
    await expect(githubLink).toHaveAttribute('href', 'https://github.com/tianxiao123456/Doctor_Simulator');
    await expect(githubLink).toHaveAttribute('target', '_blank');
    await expect(page.locator('.disclaimer-footer')).toHaveCount(0);

    await page.locator('#btnCampaign').click();
    await page.locator('[data-diff="normal"]').click();
    await page.locator('#btnDiffNext').click();

    // Department grid uses 2 columns on phones.
    const deptCols = await page.locator('.dept-grid').evaluate(el =>
        getComputedStyle(el).gridTemplateColumns.split(' ').length
    );
    expect(deptCols).toBe(2);

    await page.locator('#btnDeptNext').click();
    await page.locator('#btnStartShift').click();

    // GitHub link is hidden in game screen.
    await expect(page.locator('#githubRepoLink')).toHaveCount(0);

    // Slot grid uses 3 columns on mobile.
    const slotCols = await page.locator('.slot-grid').first().evaluate(el =>
        getComputedStyle(el).gridTemplateColumns.split(' ').length
    );
    expect(slotCols).toBe(3);

    // Circular more button opens standby/leave menu upward.
    const moreTrigger = page.locator('#btnMobileMore');
    await expect(moreTrigger).toBeVisible();
    await expect(page.locator('#hudMoreMenu')).not.toHaveClass(/open/);
    await moreTrigger.click();
    await expect(page.locator('#hudMoreMenu')).toHaveClass(/open/);
    await expect(page.locator('#btnStandby15')).toBeVisible();
    await page.locator('#btnStandby15').click();
    await expect(page.locator('#hudMoreMenu')).not.toHaveClass(/open/);

    // Clicking a patient opens the bottom drawer with 4x2 action grid and hides the bottom dock; closing restores it.
    const bottomDock = page.locator('#hudBottomDock');
    await expect(bottomDock).not.toHaveClass(/dock-hidden/);
    const firstPatient = page.locator('.slot-cell:not(.empty-slot)').first();
    await expect(firstPatient).toBeVisible();
    await firstPatient.click();
    const drawer = page.locator('#leftNarrative');
    await expect(drawer).toHaveClass(/drawer-open/);
    await expect(bottomDock).toHaveClass(/dock-hidden/);
    await expect(bottomDock).toHaveAttribute('aria-hidden', 'true');
    const actionCols = await page.locator('#patientActionButtons').evaluate(el =>
        getComputedStyle(el).gridTemplateColumns.split(' ').length
    );
    expect(actionCols).toBe(4);
    await expect(page.locator('#btnDiag')).toBeVisible();

    // Top notifications support swipe left/right to dismiss and safe pointercancel snap-back.
    await page.evaluate(() => {
        const active = gameState.patients.find(p => p.status === 'active');
        if (active) {
            pushNotification('lab', active.uid, active.slotKey, '血常规检验结果已回报');
            pushNotification('change', active.uid, active.slotKey, '患者生命体征出现波动');
        }
    });
    const topCard = page.locator('.notification-card.notif-top-card').first();
    await expect(topCard).toBeVisible();
    const topNotifId = await topCard.getAttribute('data-notif-id');

    // pointercancel mid-drag snaps back safely without dismissing the notification.
    await topCard.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const y = rect.top + rect.height / 2;
        el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 11, clientX: rect.left + 120, clientY: y, button: 0, bubbles: true }));
        el.dispatchEvent(new PointerEvent('pointermove', { pointerId: 11, clientX: rect.left + 185, clientY: y, button: 0, bubbles: true }));
        el.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 11, clientX: rect.left + 185, clientY: y, bubbles: true }));
    });
    await expect(page.locator(`.notification-card[data-notif-id="${topNotifId}"]`)).toBeVisible();

    // Swiping past threshold dismisses the top notification cleanly.
    await topCard.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const y = rect.top + rect.height / 2;
        el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 12, clientX: rect.left + 180, clientY: y, button: 0, bubbles: true }));
        el.dispatchEvent(new PointerEvent('pointermove', { pointerId: 12, clientX: rect.left + 30, clientY: y, button: 0, bubbles: true }));
        el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 12, clientX: rect.left + 30, clientY: y, button: 0, bubbles: true }));
    });
    await expect(page.locator(`.notification-card[data-notif-id="${topNotifId}"]`)).toHaveCount(0);
    // Remaining stacked notification promotes to top card cleanly.
    await expect(page.locator('.notification-card.notif-top-card')).toHaveCount(1);

    await page.locator('#btnCloseDrawer').click();
    await expect(drawer).not.toHaveClass(/drawer-open/);
    await expect(bottomDock).not.toHaveClass(/dock-hidden/);

    expect(pageErrors).toEqual([]);
});

test('schedule surgery workflow: outpatient prompt, 3 choices, in-surgery lock, completion, and repeat warning', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.evaluate(() => {
        localStorage.setItem('dutyDoctorSim.save.v1', JSON.stringify({
            version: 1,
            tutorialPromptSeen: true,
            settings: { hintsEnabled: true, reduceMotion: true }
        }));
    });
    await page.reload();

    await page.locator('#btnCampaign').click();
    await page.locator('[data-diff="normal"]').click();
    await page.locator('#btnDiffNext').click();
    await page.locator('[data-dept="general_surgery"]').click();
    await page.locator('#btnDeptNext').click();
    await page.locator('#btnStartShift').click();

    // Ensure a non-critical outpatient exists to test soft-disabled surgery prompt -> admit flow.
    await page.evaluate(() => {
        let op = gameState.patients.find(p => p.status === 'active' && p.slotKey?.startsWith('op-') && !p.critical);
        if (!op) {
            const opCase = getCasePool('general_surgery').find(c => !c.critical && !c.needsAdmission);
            if (!opCase) throw new Error('No outpatient case found in general_surgery');
            op = spawnPatient(opCase, { allowVariant: true });
        }
        selectPatient(op.uid, op.slotKey);
    });

    const btnSurgery = page.locator('#btnSurgery');
    await expect(btnSurgery).toBeVisible();
    await expect(btnSurgery).toHaveClass(/btn-soft-disabled/);
    await expect(btnSurgery).toHaveAttribute('data-soft-disabled', 'true');
    await expect(page.locator('#btnFinishDiagnosis')).toHaveClass(/btn-exit-full/);

    await btnSurgery.click();
    await expect(page.locator('.modal-panel')).toContainText('门诊患者需先收治入院，再安排手术');
    await page.locator('.modal-actions button', { hasText: '去收治入院' }).click();
    // Complete the admission modal opened by "去收治入院" so the modal backdrop closes cleanly.
    const admitConfirmBtn = page.locator('.modal-actions button', { hasText: '收治入院' });
    await expect(admitConfirmBtn).toBeVisible();
    await admitConfirmBtn.click();
    await expect(page.locator('.modal-backdrop')).toHaveCount(0);

    // Ensure a ward surgical patient (急性阑尾炎) is selected and test the 3-option surgery modal.
    const wardSetup = await page.evaluate(() => {
        const pool = getCasePool('general_surgery');
        const appendicitis = pool.find(c => c.id === 'gs_appendicitis_01');
        if (!appendicitis) throw new Error('gs_appendicitis_01 not found in general_surgery pool');
        let wardP = gameState.patients.find(p =>
            p.status === 'active' &&
            p.slotKey?.startsWith('wd-') &&
            getSurgeryChoicesForCase(p.caseData).hasSurgicalIndication
        );
        if (!wardP) {
            wardP = spawnPatient(appendicitis, { allowVariant: true });
            if (wardP && (!wardP.slotKey || !wardP.slotKey.startsWith('wd-'))) {
                const freeWard = findFreeSlot(true, false);
                if (freeWard) {
                    wardP.slotKey = freeWard;
                    wardP.status = 'active';
                }
            }
        }
        if (!wardP || !wardP.slotKey) throw new Error('Failed to prepare ward surgical patient');
        selectPatient(wardP.uid, wardP.slotKey);
        return { uid: wardP.uid, slotKey: wardP.slotKey, beforeComplexity: wardP.complexity };
    });

    await expect(page.locator('#btnDischarge')).toHaveClass(/btn-exit-full/);
    await expect(page.locator('#btnSurgery')).not.toHaveClass(/btn-soft-disabled/);
    await page.locator('#btnSurgery').click();

    const surgeryOptions = page.locator('.surgery-option');
    await expect(surgeryOptions).toHaveCount(3);
    const hintedOption = page.locator('.surgery-option.hint-highlight').first();
    await expect(hintedOption).toBeVisible();
    await hintedOption.click();
    await page.locator('#surgeryConfirm').click();

    // Verify in-surgery state: same slot, controls locked, full chart remains enabled.
    await expect(page.locator('.pill-surgery')).toBeVisible();
    await expect(page.locator('.surgery-status-banner')).toBeVisible();
    await expect(page.locator('#btnExam')).toBeDisabled();
    await expect(page.locator('#btnSurgery')).toBeDisabled();
    await expect(page.locator('#btnDischarge')).toBeDisabled();
    await expect(page.locator('#btnFullChart')).toBeEnabled();
    await expect(page.locator(`.slot-cell[data-slot="${wardSetup.slotKey}"]`)).toHaveClass(/in-surgery-slot/);

    // Advance time until surgery completes.
    await page.locator('#btnStandby30').click();
    await page.locator('#btnStandby30').click();

    const completed = await page.evaluate((uid) => {
        const p = gameState.patients.find(item => item.uid === uid);
        return {
            inSurgery: p?.inSurgery,
            surgeryResolved: p?.surgeryResolved,
            slotKey: p?.slotKey,
            complexity: p?.complexity,
            successfulSurgeries: gameState.successfulSurgeries
        };
    }, wardSetup.uid);
    expect(completed.inSurgery).toBe(false);
    expect(completed.surgeryResolved).toBe(true);
    expect(completed.slotKey).toBe(wardSetup.slotKey);
    expect(completed.complexity).toBeGreaterThan(wardSetup.beforeComplexity);
    expect(completed.successfulSurgeries).toBeGreaterThanOrEqual(1);

    const okNotif = page.locator('.notification-card[data-notif-type="surgery_ok"]').first();
    await expect(okNotif).toBeVisible();
    await expect(page.locator('.info-block').filter({ hasText: '手术记录' })).toContainText('术后好转');

    // Button stays enabled after success; reopening shows -30 repeat surgery warning.
    await expect(page.locator('#btnSurgery')).toBeEnabled();
    await page.locator('#btnSurgery').click();
    await expect(page.locator('.surgery-repeat-warn')).toBeVisible();
    await page.locator('#surgeryCancel').click();

    // A critical patient with only 5 minutes on the clock must still deteriorate
    // during the 10-minute pre-op preparation instead of receiving a free pause.
    const prepPatient = await page.evaluate(() => {
        const appendicitis = getCasePool('general_surgery').find(c => c.id === 'gs_appendicitis_01');
        const patient = spawnPatient(appendicitis, { allowVariant: true });
        if (!patient) throw new Error('Failed to spawn pre-op countdown patient');
        const wardSlot = findFreeSlot(true, false);
        if (!wardSlot) throw new Error('No free ward slot for pre-op countdown patient');
        patient.slotKey = wardSlot;
        patient.status = 'active';
        patient.critical = true;
        patient.stabilized = false;
        patient.severityTier = 5;
        patient.complexity = -95;
        patient.deathCountdown = 5;
        patient.surgeryResolved = false;
        selectPatient(patient.uid, patient.slotKey);

        // End the overtime window exactly as the 10-minute preparation expires.
        // This exercises handoff while the patient has died but prep is not yet
        // cleaned up by schedulePatientSurgery's post-advanceTime guard.
        gameState.overtimeActive = true;
        gameState.endMinutes = gameState.gameMinutes - 50;
        return {
            uid: patient.uid,
            slotKey: patient.slotKey,
            successfulSurgeriesBefore: gameState.successfulSurgeries || 0
        };
    });
    await page.locator('#btnSurgery').click();
    const prepOption = page.locator('.surgery-option.hint-highlight').first();
    await expect(prepOption).toBeVisible();
    await prepOption.click();
    await page.locator('#surgeryConfirm').click();
    const prepResult = await page.evaluate(uid => {
        const patient = gameState.patients.find(item => item.uid === uid);
        return {
            status: patient?.status,
            inSurgery: patient?.inSurgery,
            preparingSurgery: patient?.preparingSurgery,
            surgeryState: patient?.surgeryState,
            deathCountdown: patient?.deathCountdown,
            surgeryHistoryCount: patient?.surgeryHistory?.length || 0,
            successfulSurgeries: gameState.successfulSurgeries || 0,
            screen: gameState.screen
        };
    }, prepPatient.uid);
    expect(prepResult.status).toBe('deceased');
    expect(prepResult.inSurgery).toBe(false);
    expect(prepResult.preparingSurgery).toBe(false);
    expect(prepResult.surgeryState).toBeNull();
    expect(prepResult.surgeryHistoryCount).toBe(0);
    expect(prepResult.successfulSurgeries).toBe(prepPatient.successfulSurgeriesBefore);
    expect(prepResult.screen).toBe('handoff');

    expect(pageErrors).toEqual([]);
});

test('first-time department selection prompts tutorial, runs spotlight tour, toggles hints, and supports replay entries', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();

    // First-time user selects department -> clicking Next prompts tutorial confirmation.
    await page.locator('#btnCampaign').click();
    await page.locator('[data-diff="normal"]').click();
    await page.locator('#btnDiffNext').click();
    await page.locator('[data-dept="general_surgery"]').click();
    await page.locator('#btnDeptNext').click();

    await expect(page.locator('.modal-panel')).toContainText('首次值班 · 新手教程');
    await page.locator('#btnTutorialAccept').click();

    // Accepting enters shift immediately and opens interactive 10-step spotlight tutorial at 1 / 10.
    await expect(page.locator('#tutorialLayer')).toBeVisible();
    await expect(page.locator('.tutorial-step-count')).toHaveText('1 / 10');
    await page.locator('#btnTutorialNext').click();
    await expect(page.locator('.tutorial-step-count')).toHaveText('2 / 10');
    await expect(page.locator('#tutorialTaskPill')).toHaveClass(/is-pending/);

    // Step 2 hands-on: click the highlighted patient slot through the 4-pane hole-punch mask -> auto advances to 3 / 10.
    await page.locator('.slot-cell:not(.empty-slot)').first().click();
    await expect(page.locator('.tutorial-step-count')).toHaveText('3 / 10');

    // Step 3 hands-on: click physical exam -> auto advances to 4 / 10.
    await page.locator('#btnPhysicalExam').click();
    await expect(page.locator('.tutorial-step-count')).toHaveText('4 / 10');

    // Step 5 hands-on: skip swipe step via button, then verify temporary exam modal hint does NOT mark shift as hints-penalized.
    await page.locator('#btnTutorialNext').click();
    await expect(page.locator('.tutorial-step-count')).toHaveText('5 / 10');
    await page.locator('#btnExam').click();
    await expect(page.locator('.modal-hint-banner')).toBeVisible();
    await page.locator('[data-exam-id]').first().click();
    await page.locator('#examConfirm').click();
    await expect(page.locator('.tutorial-step-count')).toHaveText('6 / 10');
    const tutorialDiagnosisScoring = await page.evaluate(() =>
        TUTORIAL_STEPS.find(step => step.id === 'make_diagnosis').bodyHtml
    );
    expect(tutorialDiagnosisScoring).toContain('确诊正确 <strong>+50</strong>');
    expect(tutorialDiagnosisScoring).toContain('误诊 <strong>-80</strong>');
    const penalizedByTutorial = await page.evaluate(() => Boolean(gameState.usedHintsThisShift));
    expect(penalizedByTutorial).toBe(false);

    // Jump straight to scoring & hints summary (step 10 / 10) and toggle hints on.
    await page.locator('#btnTutorialJumpScore').click();
    await expect(page.locator('.tutorial-step-count')).toHaveText('10 / 10');
    await expect(page.locator('.tutorial-score-grid')).toBeVisible();
    const hintsToggle = page.locator('#btnTutorialHintsToggle');
    await expect(hintsToggle).not.toHaveClass(/on/);
    const toggleSize = await hintsToggle.evaluate(el => ({ width: el.offsetWidth, height: el.offsetHeight }));
    expect(toggleSize.width).toBe(48);
    expect(toggleSize.height).toBe(28);
    await hintsToggle.click();
    await expect(hintsToggle).toHaveClass(/on/);

    const hintsEnabledNow = await page.evaluate(() => Boolean(gameState.settings.hintsEnabled));
    expect(hintsEnabledNow).toBe(true);

    // Finish tutorial -> overlay closes cleanly, clinical hint banner & workflow progress strip render with single primary focus.
    await page.locator('#btnTutorialNext').click();
    await expect(page.locator('#tutorialLayer')).toHaveCount(0);
    await expect(page.locator('#clinicalHintBanner')).toBeVisible();
    await expect(page.locator('#workflowProgressStrip')).toBeVisible();
    await expect(page.locator('.action-pending-primary')).toHaveCount(1);

    // In-game header '?' button reopens tutorial in place without resetting shift time.
    await page.locator('#btnHudHelp').click();
    await expect(page.locator('#tutorialLayer')).toBeVisible();
    await expect(page.locator('.tutorial-step-count')).toHaveText('1 / 10');
    await page.keyboard.press('Escape');
    await expect(page.locator('#tutorialLayer')).toHaveCount(0);

    // Second time selecting department does NOT re-prompt the first-time tutorial modal.
    await page.evaluate(() => {
        gameState.screen = 'select_dept';
        renderScreen();
    });
    await page.locator('#btnDeptNext').click();
    await expect(page.locator('#btnStartShift')).toBeVisible();

    // Opening Settings from homepage and clicking "开始教程" enters shift & starts spotlight tour.
    await page.evaluate(() => {
        gameState.screen = 'menu';
        renderScreen();
    });
    await page.locator('#btnSettings').click();
    await page.locator('#btnOpenTutorialFromSettings').click();
    await expect(page.locator('#tutorialLayer')).toBeVisible();
    await expect(page.locator('.tutorial-step-count')).toHaveText('1 / 10');
    await page.locator('#btnTutorialSkip').click();
    await expect(page.locator('#tutorialLayer')).toHaveCount(0);

    // Verify animated wizard transitions (with reduceMotion disabled) clean up enter classes and preserve wizard background.
    await page.evaluate(() => {
        gameState.settings.reduceMotion = false;
        applyMotionPreference();
        gameState.screen = 'menu';
        renderScreen();
    });
    await expect(page.locator('body')).toHaveClass(/screen-wizard-active/);
    await page.locator('#btnEndless').click();
    await expect(page.locator('#btnDiffNext')).toBeVisible();
    await expect(page.locator('body')).toHaveClass(/screen-wizard-active/);
    await page.locator('#btnDiffNext').click();
    await expect(page.locator('#btnDeptNext')).toBeVisible();
    await page.locator('#btnDeptNext').click();
    await expect(page.locator('#btnStartShift')).toBeVisible();
    await page.locator('#btnStartShift').click();
    await expect(page.locator('.game-header')).toBeVisible();
    await expect(page.locator('body')).not.toHaveClass(/screen-wizard-active/);
    await expect(page.locator('.game-shell')).not.toHaveClass(/screen-enter-game/);

    // Verify 8-bit dynamic music scene priority (error > critical > crowded > daily) and quick mute button.
    const musicScenes = await page.evaluate(() => {
        audioEngine.clearErrorMusic();
        const prevPatients = gameState.patients;
        const prevQueue = gameState.waitingQueue;
        const prevCap = gameState.slotCap;

        gameState.slotCap = 12;
        gameState.waitingQueue = [];
        gameState.patients = [
            { uid: 'm1', status: 'active', critical: false, stabilized: false }
        ];
        const daily = audioEngine.computeMusicScene(gameState);

        // 9 / 12 = 75% occupancy -> crowded
        gameState.patients = Array.from({ length: 9 }, (_, i) => ({
            uid: 'c' + i, status: 'active', critical: false, stabilized: false
        }));
        const crowded = audioEngine.computeMusicScene(gameState);

        // Unstable critical overrides crowded -> critical
        gameState.patients[0].critical = true;
        const critical = audioEngine.computeMusicScene(gameState);

        // Error music temporarily overrides critical -> error
        audioEngine.triggerErrorMusic(10000);
        const errorScene = audioEngine.computeMusicScene(gameState);

        audioEngine.clearErrorMusic();
        gameState.patients = prevPatients;
        gameState.waitingQueue = prevQueue;
        gameState.slotCap = prevCap;
        return { daily, crowded, critical, errorScene };
    });
    expect(musicScenes).toEqual({
        daily: 'daily',
        crowded: 'crowded',
        critical: 'critical',
        errorScene: 'error'
    });

    const hudMusicBtn = page.locator('#btnHudMusic');
    await expect(hudMusicBtn).toBeVisible();
    await expect(hudMusicBtn).not.toHaveClass(/is-muted/);
    await hudMusicBtn.click();
    await expect(hudMusicBtn).toHaveClass(/is-muted/);
    await hudMusicBtn.click();
    await expect(hudMusicBtn).not.toHaveClass(/is-muted/);

    expect(pageErrors).toEqual([]);
});

test('iPhone 16 Pro (402x874 @3x) and compressed iOS Chrome viewport lock settings horizontal scroll and prevent bottom occlusion', async ({ browser, baseURL }) => {
    const context = await browser.newContext({
        baseURL,
        viewport: { width: 402, height: 874 },
        deviceScaleFactor: 3,
        hasTouch: true,
        isMobile: true
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    try {
        await page.goto('/');
        await page.evaluate(() => {
            localStorage.setItem('dutyDoctorSim.save.v1', JSON.stringify({
                version: 1,
                tutorialPromptSeen: true,
                settings: { hintsEnabled: true, reduceMotion: true, fontScale: 100 }
            }));
        });
        await page.reload();

        const dpr = await page.evaluate(() => window.devicePixelRatio);
        expect(dpr).toBe(3);

        // Homepage has zero horizontal overflow and inline continue subtitle.
        const homeMetrics = await page.evaluate(() => ({
            scrollW: document.documentElement.scrollWidth,
            innerW: window.innerWidth,
            outsideNotes: document.querySelectorAll('.menu-entry-note').length
        }));
        expect(homeMetrics.scrollW).toBeLessThanOrEqual(homeMetrics.innerW);
        expect(homeMetrics.outsideNotes).toBe(0);

        // Settings modal on iPhone 16 Pro (<= 1023px): clean rows (no .settings-desc), 2 continuous 0-100 volume sliders, zero horizontal overflow at 100% and 110% font scale, and horizontal wheel/touch blocked outside sliders.
        await page.locator('#btnSettings').click();
        await expect(page.locator('.modal-panel--settings')).toBeVisible();
        await expect(page.locator('.modal-panel--settings .settings-desc')).toHaveCount(0);
        await expect(page.locator('.settings-danger-zone p')).toContainText('此操作不可恢复');
        await expect(page.locator('.seg-btn[data-seg-key="notifAutoDismissSec"][data-seg-val="8"]')).toHaveText('8秒');
        await expect(page.locator('.seg-btn[data-seg-key="fontScale"][data-seg-val="100"]')).toHaveText('100%');

        const sfxSlider = page.locator('#slider_sfxVolume');
        const musicSlider = page.locator('#slider_musicVolume');
        await expect(sfxSlider).toHaveAttribute('step', '1');
        await expect(musicSlider).toHaveAttribute('step', '1');
        await expect(page.locator('[data-slider-val="sfxVolume"]')).toHaveText('80%');
        await expect(page.locator('[data-slider-val="musicVolume"]')).toHaveText('70%');

        // Adjusting sliders updates audio settings & readouts, and dragging to 0% mutes cleanly.
        await sfxSlider.fill('42');
        await sfxSlider.dispatchEvent('input');
        await sfxSlider.dispatchEvent('change');
        await expect(page.locator('[data-slider-val="sfxVolume"]')).toHaveText('42%');

        await musicSlider.fill('55');
        await musicSlider.dispatchEvent('input');
        await musicSlider.dispatchEvent('change');
        await expect(page.locator('[data-slider-val="musicVolume"]')).toHaveText('55%');

        await musicSlider.fill('0');
        await musicSlider.dispatchEvent('input');
        await musicSlider.dispatchEvent('change');
        await expect(page.locator('[data-slider-val="musicVolume"]')).toHaveText('0%');
        const mutedState = await page.evaluate(() => ({
            sfx: gameState.settings.sfx,
            sfxVolume: gameState.settings.sfxVolume,
            music: gameState.settings.music,
            musicVolume: gameState.settings.musicVolume,
            lastMusicVolume: gameState.settings.lastMusicVolume
        }));
        expect(mutedState).toEqual({
            sfx: true,
            sfxVolume: 42,
            music: false,
            musicVolume: 0,
            lastMusicVolume: 55
        });

        for (const scale of [100, 110]) {
            await page.locator(`.seg-btn[data-seg-key="fontScale"][data-seg-val="${scale}"]`).click();
            const settingsMetrics = await page.evaluate(() => {
                const panel = document.querySelector('.modal-panel--settings');
                const body = document.querySelector('.modal-body--settings');
                const wheelEv = new WheelEvent('wheel', { deltaX: 120, deltaY: 0, cancelable: true, bubbles: true });
                panel.dispatchEvent(wheelEv);
                return {
                    panelOverflow: panel.scrollWidth - panel.clientWidth,
                    bodyOverflow: body.scrollWidth - body.clientWidth,
                    panelScrollLeft: panel.scrollLeft,
                    bodyScrollLeft: body.scrollLeft,
                    touchAction: getComputedStyle(body).touchAction,
                    wheelPrevented: wheelEv.defaultPrevented
                };
            });
            expect(settingsMetrics.panelOverflow).toBeLessThanOrEqual(0);
            expect(settingsMetrics.bodyOverflow).toBeLessThanOrEqual(0);
            expect(settingsMetrics.panelScrollLeft).toBe(0);
            expect(settingsMetrics.bodyScrollLeft).toBe(0);
            expect(settingsMetrics.touchAction).toContain('pan-y');
            expect(settingsMetrics.wheelPrevented).toBe(true);
        }

        // Compressed viewport simulating iOS Chrome top/bottom chrome (402x730): primary bottom buttons clear the bottom 34px zone (y <= 696).
        await page.setViewportSize({ width: 402, height: 730 });
        await expect.poll(async () =>
            page.locator('#settingsClose').evaluate(el => el.getBoundingClientRect().bottom)
        ).toBeLessThanOrEqual(696);
        await page.locator('#settingsClose').click();

        // Enter shift and verify HUD, notification clearance, patient drawer, deduplicated exam modal, and handoff screen on 402x730.
        await page.locator('#btnCampaign').click();
        await page.locator('[data-diff="normal"]').click();
        await page.locator('#btnDiffNext').click();
        await page.locator('#btnDeptNext').click();
        await page.locator('#btnStartShift').click();
        await expect(page.locator('.game-header')).toBeVisible();

        // Top header quick-mute button restores the remembered non-zero music volume (55%) from 0%.
        const hudMusicQuick = page.locator('#btnHudMusic');
        await expect(hudMusicQuick).toHaveClass(/is-muted/);
        await hudMusicQuick.click();
        await expect(hudMusicQuick).not.toHaveClass(/is-muted/);
        const restoredMusicVol = await page.evaluate(() => gameState.settings.musicVolume);
        expect(restoredMusicVol).toBe(55);

        const dockBottom = await page.locator('#btnMobileMore').evaluate(el => el.getBoundingClientRect().bottom);
        expect(dockBottom).toBeLessThanOrEqual(696);

        // Active notification shifts .main-hud down so outpatient heading is not occluded.
        await page.evaluate(() => {
            const active = gameState.patients.find(p => p.status === 'active');
            if (active) pushNotification('admit', active.uid, active.slotKey, '新患者入院测试通知');
        });
        await expect(page.locator('.game-shell')).toHaveClass(/has-active-notifs/);
        const notifClearance = await page.evaluate(() => {
            const band = document.querySelector('.notification-band');
            const firstHeading = document.querySelector('.slot-section h3');
            return {
                bandBottom: band.getBoundingClientRect().bottom,
                headingTop: firstHeading.getBoundingClientRect().top
            };
        });
        expect(notifClearance.headingTop).toBeGreaterThanOrEqual(notifClearance.bandBottom - 2);

        // Patient drawer bottom exit button clears bottom 34px zone, and exam modal has zero duplicate display names.
        await page.locator('.slot-cell:not(.empty-slot)').first().click();
        await expect(page.locator('#leftNarrative')).toHaveClass(/drawer-open/);
        await expect.poll(async () =>
            page.locator('#btnFinishDiagnosis, #btnDischarge').first().evaluate(el => el.getBoundingClientRect().bottom)
        ).toBeLessThanOrEqual(696);

        await page.locator('#btnExam').click();
        const examCheck = await page.evaluate(() => {
            const labels = Array.from(document.querySelectorAll('[data-exam-id] > span:first-child'))
                .map(el => el.textContent.trim());
            return { total: labels.length, unique: new Set(labels).size };
        });
        expect(examCheck.total).toBe(examCheck.unique);
        await expect.poll(async () =>
            page.locator('#examClose').evaluate(el => el.getBoundingClientRect().bottom)
        ).toBeLessThanOrEqual(696);
        await page.locator('#examClose').click();

        // Drug & device modals (normal short cards + hard full lists) show SVG check badges, selection count badges, and update in place without scroll jump.
        await page.locator('#btnDrug').click();
        await expect(page.locator('.treatment-choice-card .select-check-badge').first()).toBeVisible();
        const drugChoice0 = page.locator('[data-drug-choice]').nth(0);
        const drugChoice1 = page.locator('[data-drug-choice]').nth(1);
        await drugChoice0.click();
        await expect(drugChoice0).toHaveClass(/selected/);
        await expect(drugChoice0).toHaveAttribute('aria-checked', 'true');
        await expect(page.locator('#drugConfirm .confirm-count-badge')).toHaveText('1');
        await drugChoice1.click();
        await expect(page.locator('#drugConfirm .confirm-count-badge')).toHaveText('2');
        await drugChoice0.click();
        await expect(drugChoice0).not.toHaveClass(/selected/);
        await expect(page.locator('#drugConfirm .confirm-count-badge')).toHaveText('1');
        await page.locator('#drugClose').click();

        await page.locator('#btnDevice').click();
        const devChoice0 = page.locator('[data-device-choice]').first();
        await expect(devChoice0.locator('.select-check-badge')).toBeVisible();
        await devChoice0.click();
        await expect(devChoice0).toHaveClass(/selected/);
        await expect(page.locator('#devConfirm .confirm-count-badge')).toHaveText('1');
        await page.locator('#devClose').click();

        // Hard mode full pharmacy & device lists toggle selection in place without resetting scrollTop.
        await page.evaluate(() => { gameState.difficulty = 'hard'; });
        await page.locator('#btnDrug').click();
        const pharmScrollBefore = await page.evaluate(() => {
            const list = document.getElementById('pharmList');
            list.scrollTop = 180;
            return list.scrollTop;
        });
        const hardDrugRow = page.locator('#pharmList .pharmacy-row').nth(5);
        await hardDrugRow.click();
        await expect(hardDrugRow).toHaveClass(/selected/);
        await expect(page.locator('#drugConfirm .confirm-count-badge')).toHaveText('1');
        const pharmScrollAfter = await page.evaluate(() => document.getElementById('pharmList').scrollTop);
        expect(Math.abs(pharmScrollAfter - pharmScrollBefore)).toBeLessThanOrEqual(2);
        await page.locator('#drugClose').click();

        await page.locator('#btnDevice').click();
        const hardDevRow = page.locator('#devList .pharmacy-row').nth(3);
        await hardDevRow.click();
        await expect(hardDevRow).toHaveClass(/selected/);
        await expect(page.locator('#devConfirm .confirm-count-badge')).toHaveText('1');
        await page.locator('#devClose').click();

        // Handoff settlement screen fits cleanly within 402x730 with action buttons above bottom 34px zone.
        await page.evaluate(() => {
            gameState.endedEarly = true;
            gameState.screen = 'handoff';
            renderScreen();
        });
        await expect(page.locator('#btnNextAction')).toBeVisible();
        await expect.poll(async () =>
            page.locator('#btnSettleMenu').evaluate(el => el.getBoundingClientRect().bottom)
        ).toBeLessThanOrEqual(696);

        // Narrow desktop / iPad portrait boundary (900x800 <= 1023px) also locks settings horizontal wheel.
        await page.setViewportSize({ width: 900, height: 800 });
        await page.locator('#btnSettleMenu').click();
        await page.locator('#btnSettings').click();
        const tabletWheelPrevented = await page.evaluate(() => {
            const panel = document.querySelector('.modal-panel--settings');
            const wheelEv = new WheelEvent('wheel', { deltaX: 100, deltaY: 0, cancelable: true, bubbles: true });
            panel.dispatchEvent(wheelEv);
            return wheelEv.defaultPrevented && panel.scrollWidth <= panel.clientWidth;
        });
        expect(tabletWheelPrevented).toBe(true);

        expect(pageErrors).toEqual([]);
    } finally {
        await context.close();
    }
});
