const {enterSelectedShift,dismissStartupAnnouncement} = require('../support/browser.cjs');

const {launchClinicBrowser,createClinicContext,settleAction} = require('../support/browser.cjs');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const url = pathToFileURL(path.resolve(__dirname, '../../index.html')).href;
const key = 'com.antares.clinic-in-session.web.demo-v1';

async function run(browser, width, height) {
    const touch = width < 1024;
    const context = await createClinicContext(browser,{viewport:{width,height}, isMobile:touch,
        hasTouch:touch, reducedMotion:'reduce', offline:true});
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const click = sel => page.locator(sel).first()[touch ? 'tap' : 'click']();
    const settle = () => settleAction(page);
    const state = () => page.evaluate(() => ({ patient: snapshot.patients[0], treatment: snapshot.options[0].treatment }));
    const status = async re => {
        const el = page.locator('#medicationStatus');
        assert(await el.isVisible());
        assert.match(await el.innerText(), re);
        if(touch) {
            // drawer-open is applied when the transition starts, not when the
            // translated sheet reaches its final position. Inspect settled layout.
            await page.evaluate(async () => {
                const sheet = document.querySelector('#leftNarrative');
                await new Promise(resolve => requestAnimationFrame(resolve));
                await Promise.allSettled(sheet.getAnimations({subtree:true})
                    .filter(a => a.effect.getComputedTiming().endTime !== Infinity)
                    .map(a => a.finished));
            });
            await el.scrollIntoViewIfNeeded();
            const rect = await el.boundingBox();
            assert(rect && rect.y >= -1 && rect.y + rect.height <= height + 1,
                `medication status clipped at ${width}x${height}: ${JSON.stringify(rect)}`);
            // Discharge now shares the compact action grid. On short screens
            // the workbench can scroll, but the final button must be reachable.
            const exitBtn = page.locator('.btn-exit-action');
            await exitBtn.scrollIntoViewIfNeeded();
            const exit = await exitBtn.boundingBox();
            assert(exit && exit.y >= -1 && exit.y + exit.height <= height + 1,
                `exit action clipped at ${width}x${height}: ${JSON.stringify(exit)}`);
            await el.scrollIntoViewIfNeeded();
        }
    };
    const next = page.locator('#medicationStatus #medicationNextAction');
    const unchanged = () => page.evaluate(key => ({
        now:snapshot.now, score:snapshot.score, coins:snapshot.coins,
        patient:snapshot.patients[0], save:localStorage.getItem(key)
    }), key);
    const navigate = async ({label, cancel, focus}) => {
        assert(await next.isVisible(), 'medication status needs a clickable next step: ' + label);
        assert.match(await next.innerText(), label);
        const before = await unchanged();
        await click('#medicationNextAction');
        await settle();
        if (cancel) {
            assert(await page.locator(cancel).isVisible(), 'wrong modal for ' + label);
            assert.equal(await page.locator('.modal-panel .hint-highlight, .modal-panel .hint-badge').count(), 0);
        } else {
            assert.equal(await page.locator('.modal-panel').count(),0);
            const hit = await page.locator(focus).evaluate(el => {
                const r = el.getBoundingClientRect();
                return el === document.activeElement &&
                    el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
            });
            assert(hit, 'navigation must focus a visible, clickable ' + focus);
        }
        assert.deepEqual(await unchanged(), before, 'navigation must not dispatch a clinical action');
        if (cancel) {
            await click(cancel);
            await settle();
            assert.deepEqual(await unchanged(), before, 'cancelling must leave the original save untouched');
        }
    };
    // Exercise the actual engine requirement code/label contract, then change
    // only presentation labels to prove navigation does not parse the text.
    // The authoritative snapshot and raw persisted game remain untouched.
    const requireCode = async (section, code) => {
        const current = await page.evaluate(name => snapshot.options[0][name], section);
        assert(Array.isArray(current.missingCodes), section + ' must publish C1 codes');
        assert.equal(current.missingCodes.length, current.missing.length);
        assert(current.missingCodes.includes(code), JSON.stringify({section,code,current}));
    };
    const translatedLabels = async (section, exercise) => {
        const before = await unchanged();
        await page.evaluate(section => {
            const p = getSelectedPatient();
            const original = p.options[section];
            p.options = {...p.options, [section]: {...original,
                missing: original.missing.map((_,i)=>'TEST_LABEL_'+i)}};
            renderHUD();
        }, section);
        try { await exercise(); }
        finally {
            await page.evaluate(() => {
                const p = getSelectedPatient();
                p.options = snapshot.options[Number(p.uid)];
                renderHUD();
            });
        }
        assert.deepEqual(await unchanged(), before, 'changing display labels must not persist or dispatch');
    };
    const diagnose = async (id, correct = true) => {
        await click('#btnDiag');
        await click(`[data-diag-id="${id}"]`);
        await click('#diagConfirm');
        await settle();
        assert.equal((await state()).patient.correct, correct);
    };
    try {
        await page.goto(url);await dismissStartupAnnouncement(page);
        await click('#btnCampaign');
        await click('[data-diff=easy]');
        await click('#btnDiffNext');
        await click('[data-dept=cardiology]');
        await enterSelectedShift(page, click);
        await page.waitForSelector('#btnDoctor');
        await settle();
        const template = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
        assert(template.patients.some(p => p.status === 'active'));
        const seed = async (id, ward = false, extra = {}) => {
            const slot = ward ? 'wd-01' : 'op-01';
            const c = await page.evaluate(({key, id, ward, template, slot, extra}) => {
                const index = snapshot.cases.findIndex(c => c.id === id);
                const c = snapshot.cases[index];
                if (!c) throw Error('Missing fixture ' + id);
                const p = template.patients.find(p => p.status === 'active');
                template.department = c.department;
                template.settings.hintsEnabled = false;
                template.patients = [{...p, case:index, slot, critical:false, unstable:false,
                    stabilized:false, needs_admission:ward, admitted:ward, countdown:0,
                    progression:0, deterioration:90, severity:1, variant:0, outcome:'',
                    diagnosis:'', correct:null, physical:false, interviewed:false,
                    exams:ward ? c.exams.filter(e => (c.wardPlan?.requiredExamIds || c.reassessment?.requiredExamIds || []).includes(e.id)) : [],
                    drugs:[], devices:[], drugs_confirmed:false, devices_confirmed:false,
                    settled_drugs:[], settled_devices:[], ward_plan_due_at:0, ward_order_penalty:0, ...extra}];
                localStorage.setItem(key, JSON.stringify(template));
                return c;
            }, {key,id,ward,template,slot,extra});
            await page.reload();await dismissStartupAnnouncement(page);
            await click('#btnContinue');
            await page.waitForSelector('#btnDoctor');
            await click(`[data-slot="${slot}"]`);
            if (touch) await page.waitForSelector('#leftNarrative.drawer-open');
            await page.waitForSelector('#btnDrug');
            return c;
        };
        const devices = async c => {
            await click('#btnDevice');
            for (const id of c.correctDeviceIds) await click(`[data-device-choice="${id}"]`);
            await click('#devConfirm');
            await settle();
        };

        const inspectObservation = async (button, panel, cancel, text, confirm, ready) => {
            const before = await unchanged();
            assert(await page.locator(button).isEnabled());
            await click(button);
            await settle();
            assert(await page.locator(panel).isVisible());
            assert.match(await page.locator(panel).innerText(), text);
            assert.equal(await page.locator(confirm).count(), ready ? 1 : 0);
            assert.deepEqual(await unchanged(), before, 'opening observation must not dispatch any clinical action');
            await click(cancel);
            await settle();
            assert.deepEqual(await unchanged(), before, 'cancelling observation must not change the save');
        };

        // The ordinary-surgery fistula has a real referral, but no observation plan.
        let c = await seed('ext_general_surgery_perianal_fistula');
        assert(await page.locator('#btnCareJump').isEnabled());
        assert.equal(await page.locator('#btnReassessment, #btnWardPlan').count(), 0,
            'a referral-only surgical case must not show an inoperative observation button');
        await diagnose(c.correctDiagnosisId);
        assert.equal(await page.locator('#btnReassessment, #btnWardPlan').count(), 0,
            'diagnosis must not create unavailable observation options');
        await inspectObservation('#btnCareJump', '.care-referral-panel', '#careCancel', /评估转介/, '#careConfirm', true);

        // The psychiatry fallback is still an intentional, selectable engine option.
        await seed('psy_anxiety_01');
        assert.equal(await page.evaluate(() => snapshot.options[0].reassessment.fallback), true);
        assert.equal(await page.locator('#btnWardPlan').count(), 0);
        await inspectObservation('#btnReassessment', '.reassessment-panel', '#reassessCancel', /安排留观复评/, '#reassessConfirm', true);

        // Authored reassessment remains accessible while waiting for prerequisites.
        c = await seed('psy_delirium_01');
        assert.equal(await page.locator('#btnWardPlan').count(), 0);
        await requireCode('reassessment','correct_diagnosis_required');
        await inspectObservation('#btnReassessment', '.reassessment-panel', '#reassessCancel', /待完成.*确认首诊诊断/, '#reassessConfirm', false);
        await diagnose(c.correctDiagnosisId);
        await requireCode('reassessment','initial_treatment_stability_required');
        await inspectObservation('#btnReassessment', '.reassessment-panel', '#reassessCancel', /待完成.*完成首诊治疗/, '#reassessConfirm', true);

        // Fulfilled prerequisites allow an explicit submission, and the result can be reopened.
        c = await seed('psy_delirium_01', true, {outcome:'improved', stabilized:true,
            diagnosis:c.correctDiagnosisId, correct:true, interviewed:true});
        assert.deepEqual(await page.evaluate(() => snapshot.options[0].reassessment.missing), []);
        await inspectObservation('#btnReassessment', '.reassessment-panel', '#reassessCancel', /留观时/, '#reassessConfirm', true);
        await click('#btnReassessment');
        assert.equal(await page.locator('#reassessForm :checked').count(), 0);
        assert(await page.locator('#reassessConfirm').isDisabled());
        await click(`#reassessForm input[value="${c.reassessment.options.find(x=>x.points===10).id}"]`);
        await click('#reassessConfirm');
        await settle();
        assert.equal((await state()).patient.reassessment_result.points, 10);
        assert.match(await page.locator('#btnReassessment').innerText(), /已完成/);
        await inspectObservation('#btnReassessment', '.reassessment-panel', '#reassessCancel', /交班加分 10 \/ 10/, '#reassessConfirm', false);

        c = await seed('ext_oncology_lung_adeno');
        assert(await page.locator('#btnDrug').isDisabled());
        // Specialty referral requires a confirmed diagnosis, but do not change
        // the manual referral button or the diagnosis candidates.
        await navigate({label:/诊断/, cancel:'#diagClose'});
        assert(await page.locator('#btnCareJump').isEnabled());
        const wrongSpecialty = await page.evaluate(() => snapshot.options[0].diagnosis.find(d =>
            d.id !== snapshot.cases[snapshot.patients[0].case].correctDiagnosisId).id);
        await diagnose(wrongSpecialty, false);
        await navigate({label:/诊断/, cancel:'#diagClose'});
        await diagnose(c.correctDiagnosisId);
        assert.equal((await state()).treatment.drugBlockReason,'no_route');
        await status(/无普通用药.*评估转介/);
        await navigate({label:/评估转介/, cancel:'#careCancel'});
        await click('#medicationNextAction');
        assert.equal(await page.locator('#careForm :checked').count(), 0);
        await click(`#careForm input[value="${c.carePlan.find(x=>x.correct).id}"]`);
        await click('#careConfirm');
        await settle();
        assert.equal((await state()).patient.status,'referring');
        const awayBefore = await unchanged();
        await page.evaluate(() => {
            const history = gameState.patients.find(p=>p.uid==="0");
            if (!history || history.status !== "referring") throw Error("referring history not found");
            openDrugModal(history.uid); openDeviceModal(history.uid); openCareReferralModal(history.uid);
        });
        assert.equal(await page.locator('.modal-panel').count(), 0, 'historical options do not grant actions');
        assert.deepEqual(await unchanged(), awayBefore);
        if(touch)await click('#btnMobileMore');
        await click('#btnWait');await settle();
        await click('[data-slot="'+(await state()).patient.slot+'"]');
        assert.equal((await state()).patient.treatment_tier,'referral');

        assert.equal(await next.count(), 0);

        c = await seed('exp_psy_tic_quiet_reading');
        assert(await page.locator('#btnDrug').isDisabled());
        await navigate({label:/评估转介/, cancel:'#careCancel'});

        c = await seed('card_flutter_cti_01');
        assert(await page.locator('#btnDrug').isDisabled());
        await navigate({label:/仪器/, cancel:'#devClose'});
        await devices(c); // Devices remain available even before diagnosis.
        assert.equal((await state()).patient.treatment_tier, 'monitoring');
        await navigate({label:/诊断/, cancel:'#diagClose'});
        await diagnose(c.correctDiagnosisId);
        await navigate({label:/评估转介/, cancel:'#careCancel'});

        c = await seed('exp_psy_old_carpenter');
        assert(await page.locator('#btnDrug').isDisabled());
        await status(/开药前.*诊断.*知情人访谈/);
        assert.doesNotMatch(await page.locator('#medicationStatus').innerText(), /查体/);
        await requireCode('treatment','correct_diagnosis_required');
        await translatedLabels('treatment', async () => {
            await status(/TEST_LABEL_0/);
            await navigate({label:/诊断/, cancel:'#diagClose'});
        });
        await navigate({label:/诊断/, cancel:'#diagClose'});
        const wrong = await page.evaluate(() => snapshot.options[0].diagnosis.find(d =>
            d.id !== snapshot.cases[snapshot.patients[0].case].correctDiagnosisId).id);
        await diagnose(wrong, false);
        assert(await page.locator('#btnDrug').isDisabled());
        await navigate({label:/诊断/, cancel:'#diagClose'});
        await diagnose(c.correctDiagnosisId);
        assert(await page.locator('#btnDrug').isDisabled());
        await status(/知情人访谈/);
        await requireCode('treatment','informant_interview_required');
        await translatedLabels('treatment', async () => {
            await status(/TEST_LABEL_0/);
            await navigate({label:/访谈/, focus:'#btnInterview'});
        });
        await navigate({label:/访谈/, focus:'#btnInterview'});
        await click('#btnInterview');
        await settle();
        assert(await page.locator('#btnDrug').isEnabled());
        assert(await page.locator('#btnCareJump').isEnabled(), 'prescribing and authored care coexist');
        await click('#btnDrug');
        await page.fill('#drugSearch', c.correctDrugIds[0]);
        assert(await page.locator(`[data-drug-choice="${c.correctDrugIds[0]}"]`).isVisible());
        await click(`[data-drug-choice="${c.correctDrugIds[0]}"]`);
        await click('#drugConfirm');
        await settle();
        const withoutPhysical = (await state()).patient;
        assert.equal(withoutPhysical.physical, false);
        assert.equal(withoutPhysical.outcome, 'improved');
        assert.equal(withoutPhysical.settled_score, 45);

        c = await seed('card_hfpef_02');
        await diagnose(c.correctDiagnosisId);
        await click('#btnDrug');
        for (const id of c.correctDrugIds) await click(`[data-drug-choice="${id}"]`);
        await click('#drugConfirm');
        await settle();
        await status(/医嘱已记录.*确认仪器后结算/);
        const pending = await state();
        assert.equal(pending.patient.drugs_confirmed,true);
        assert.notEqual(pending.patient.outcome,'improved');
        assert(!(await page.locator('#medicationStatus').innerText()).includes('血压监测'));
        await navigate({label:/仪器/, cancel:'#devClose'});
        await devices(c);
        assert.equal((await state()).patient.outcome,'improved');
        await status(/治疗已完成/);
        assert.equal(await next.count(), 0);

        c = await seed('card_hfpef_02');
        await devices(c);
        await navigate({label:/诊断/, cancel:'#diagClose'});
        const wrongOrdinary = await page.evaluate(() => snapshot.options[0].diagnosis.find(d =>
            d.id !== snapshot.cases[snapshot.patients[0].case].correctDiagnosisId).id);
        await diagnose(wrongOrdinary, false);
        assert(await page.locator('#btnDrug').isEnabled(), 'ordinary prescriptions do not require a correct diagnosis');
        await devices(c);
        await navigate({label:/药/, cancel:'#drugClose'});
        await diagnose(c.correctDiagnosisId); // Changing diagnosis clears any pending old orders.
        await devices(c);
        await status(/仪器医嘱已记录.*药物/);
        assert(!(await page.locator('#medicationStatus').innerText()).includes('恩格列净'));
        await click('#medicationNextAction');
        assert.equal(await page.locator('[data-drug-choice][aria-checked="true"]').count(), 0);
        for (const id of c.correctDrugIds) await click(`[data-drug-choice="${id}"]`);
        await click('#drugConfirm');
        await settle();
        assert.equal((await state()).patient.outcome,'improved');

        c = await seed('ext_general_internal_hp_dyspepsia');
        await diagnose(c.correctDiagnosisId);
        await click('#btnDrug');
        for (const id of c.correctDrugIds) await click(`[data-drug-choice="${id}"]`);
        await click('#drugConfirm');
        await settle();
        assert.equal((await state()).patient.outcome,'improved');
        assert.equal((await state()).patient.settled_score,45);

        c = await seed('psy_acute_toxic_delirium_huang', true);
        assert.equal(await page.locator('#btnReassessment').count(), 0);
        await inspectObservation('#btnWardPlan', '.ward-plan-panel', '#wardPlanCancel', /待完成.*确认首诊诊断/, '#wardPlanConfirm', false);
        await diagnose(c.correctDiagnosisId);
        assert(await page.locator('#btnDrug').isDisabled());
        assert.equal((await state()).treatment.drugBlockReason,'ward_plan');
        await status(/留观处置.*开立/);
        await navigate({label:/留观处置/, cancel:'#wardPlanCancel'});
        const treatmentPill = page.locator('.workflow-pill').filter({hasText:'治疗'});
        await requireCode('wardPlan','initial_monitoring_required');
        await translatedLabels('wardPlan', async () => {
            assert.equal(await treatmentPill.getAttribute('data-focus-action'), 'btnDevice');
        });
        assert.equal(await treatmentPill.getAttribute('data-focus-action'), 'btnDevice',
            'ward workflow should point to initial monitoring before ward orders');
        const beforePill = await unchanged();
        await click('.workflow-pill[data-focus-action="btnDevice"]');
        await settle();
        assert.equal(await page.locator('.modal-panel').count(), 0);
        assert.deepEqual(await unchanged(), beforePill);
        await devices(c);
        assert.equal(await treatmentPill.getAttribute('data-focus-action'), 'btnWardPlan',
            'ward workflow should point to ward orders after initial monitoring');
        await click('#medicationNextAction');
        for (const choice of c.wardPlan.options.filter(x => x.points === 10 || x.group === 'care' && x.points > 0)) {
            await click(`[data-ward-choice="${choice.id}"]`);
        }
        await click('#wardPlanConfirm');
        await settle();
        const started = await state();
        assert(started.patient.ward_plan_due_at > 0);
        assert.equal(started.patient.ward_order_penalty,0);
        await status(/留观处置执行中/);
        assert.equal(await next.count(), 0);

        // An older first-visit save can say improved without ever completing
        // the independent ward treatment. Use the engine's wardPlan.complete.
        const legacyWard = {outcome:'improved', diagnosis:c.correctDiagnosisId, correct:true,
            stabilized:true, ward_plan_result:null, treated_wrong_dx:false};
        await seed('psy_acute_toxic_delirium_huang', true, legacyWard);
        assert.equal((await state()).patient.outcome, 'improved');
        assert.equal((await state()).treatment.drugBlockReason, 'ward_plan');
        await navigate({label:/留观处置/, cancel:'#wardPlanCancel'});
        assert(await page.evaluate(() => snapshot.options[0].wardPlan.missing.includes('完成首诊监护')));
        assert.equal(await treatmentPill.getAttribute('data-focus-action'), 'btnDevice',
            'legacy stabilized flag must not bypass missing ward monitoring');
        await seed('psy_acute_toxic_delirium_huang', true, {...legacyWard,
            ward_plan_result:{medication:10, care:10, labels:[], choices:[]}});
        assert.equal((await state()).treatment.drugBlockReason, 'completed');
        await status(/治疗已完成/);
        assert.equal(await next.count(), 0);
        assert.equal(await treatmentPill.getAttribute('data-focus-action'), null);
        assert.match(await page.locator('#btnWardPlan').innerText(), /已完成/);
        await inspectObservation('#btnWardPlan', '.ward-plan-panel', '#wardPlanCancel', /病情已稳定/, '#wardPlanConfirm', false);

        await seed('card_hfpef_02', false, {surgery_until:9999});
        await status(/手术/);
        assert.equal(await next.count(), 0);

        // Inactive patients cannot be selected in the HUD. Exercise the same presentation
        // boundary for inactive and no-candidate views without manufacturing a new case.
        const guards = await page.evaluate(() => {
            const p = getSelectedPatient();
            const model = (patient, treatment) => {
                const item = {...p, ...patient, options:{...p.options, careFallback:true,
                    care:[{id:'unplanned_referral'}], treatment:{...p.options.treatment, ...treatment}}};
                return {status:medicationStatusText(item),
                    action:getPatientWorkflowGuidance(item).steps.find(s=>s.key==='treat')?.actionId ?? null};
            };
            return [
                model({status:'examining'}, {drugBlockReason:'inactive'}),
                model({inSurgery:false}, {drugBlockReason:'no_options',hasDrugRoute:true,canOrderDrug:false,missing:[]}),
                model({inSurgery:false}, {drugBlockReason:'no_route',hasDrugRoute:false,canOrderDrug:false,canOrderDevice:false})
            ];
        });
        assert.match(guards[0].status, /不在接诊/);
        assert.match(guards[1].status, /没有可开立.*选项/);
        assert.doesNotMatch(guards[2].status, /评估转介/);
        assert(guards.every(g => g.action === null), 'never recommend fallback care or repeated orders');
        assert.deepEqual(errors, []);
        console.log(`Medication workbench ${width}x${height}: referral, prerequisites, pending orders, staged ward OK`);
    } finally { await context.close(); }
}
(async () => {
    const browser = await launchClinicBrowser();
    try { for (const [w,h] of [[1366,768],[390,844],[320,568],[844,390]]) await run(browser,w,h); }
    finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
