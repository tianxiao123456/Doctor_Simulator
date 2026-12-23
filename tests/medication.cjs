
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const url = pathToFileURL(path.resolve(__dirname, '../index.html')).href;
const key = 'com.antares.clinic-in-session.web.demo-v1';

async function run(browser, width, height) {
    const touch = width < 1024;
    const context = await browser.newContext({viewport:{width,height}, isMobile:touch,
        hasTouch:touch, reducedMotion:'reduce', offline:true});
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const click = sel => page.locator(sel).first()[touch ? 'tap' : 'click']();
    const settle = () => page.evaluate(async () => { await sequence; });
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
            const rect = await el.boundingBox(), exit = await page.locator('.btn-exit-full').boundingBox();
            assert(rect && rect.y >= -1 && exit && exit.y + exit.height <= height + 1,
                `patient workbench clipped at ${width}x${height}: ${JSON.stringify({rect,exit})}`);
        }
    };
    const diagnose = async id => {
        await click('#btnDiag');
        await click(`[data-diag-id="${id}"]`);
        await click('#diagConfirm');
        await settle();
        assert.equal((await state()).patient.correct, true);
    };
    try {
        await page.goto(url);
        await click('#btnCampaign');
        await click('[data-diff=easy]');
        await click('#btnDiffNext');
        await click('[data-dept=cardiology]');
        await click('#btnDeptNext');
        await click('#btnTutorialDecline');
        await click('#btnStartShift');
        await page.waitForSelector('#btnDoctor');
        await settle();
        const template = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
        assert(template.patients.some(p => p.status === 'active'));
        const seed = async (id, ward = false) => {
            const slot = ward ? 'wd-01' : 'op-01';
            const c = await page.evaluate(({key, id, ward, template, slot}) => {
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
                    exams:ward ? c.exams.filter(e => c.wardPlan.requiredExamIds.includes(e.id)) : [],
                    drugs:[], devices:[], drugs_confirmed:false, devices_confirmed:false,
                    settled_drugs:[], settled_devices:[], ward_plan_due_at:0, ward_order_penalty:0}];
                localStorage.setItem(key, JSON.stringify(template));
                return c;
            }, {key,id,ward,template,slot});
            await page.reload();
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

        let c = await seed('ext_oncology_lung_adeno');
        assert(await page.locator('#btnDrug').isDisabled());
        await status(/无普通用药.*评估转介/);
        await diagnose(c.correctDiagnosisId);
        assert.equal((await state()).treatment.drugBlockReason,'no_route');
        await click('#btnCareJump');
        await click(`#careForm input[value="${c.carePlan.find(x=>x.correct).id}"]`);
        await click('#careConfirm');
        await settle();
        assert.equal((await state()).patient.treatment_tier,'referral');

        c = await seed('exp_psy_adhd_lost_handoffs');
        assert(await page.locator('#btnDrug').isDisabled());
        await status(/开药前.*诊断.*查体.*知情人访谈/);
        await diagnose(c.correctDiagnosisId);
        await click('#btnPhysicalExam');
        await settle();
        assert(await page.locator('#btnDrug').isDisabled());
        await status(/知情人访谈/);
        await click('#btnInterview');
        await settle();
        assert(await page.locator('#btnDrug').isEnabled());
        await click('#btnDrug');
        await page.fill('#drugSearch', c.correctDrugIds[0]);
        assert(await page.locator(`[data-drug-choice="${c.correctDrugIds[0]}"]`).isVisible());
        await click('#drugClose');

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
        await devices(c);
        assert.equal((await state()).patient.outcome,'improved');
        await status(/治疗已完成/);

        c = await seed('ext_general_internal_hp_dyspepsia');
        await diagnose(c.correctDiagnosisId);
        await click('#btnDrug');
        for (const id of c.correctDrugIds) await click(`[data-drug-choice="${id}"]`);
        await click('#drugConfirm');
        await settle();
        assert.equal((await state()).patient.outcome,'improved');
        assert.equal((await state()).patient.settled_score,45);

        c = await seed('psy_acute_toxic_delirium_huang', true);
        await diagnose(c.correctDiagnosisId);
        assert(await page.locator('#btnDrug').isDisabled());
        assert.equal((await state()).treatment.drugBlockReason,'ward_plan');
        await status(/留观处置.*开立/);
        await devices(c);
        await click('#btnWardPlan');
        for (const choice of c.wardPlan.options.filter(x => x.points === 10 || x.group === 'care' && x.points > 0)) {
            await click(`[data-ward-choice="${choice.id}"]`);
        }
        await click('#wardPlanConfirm');
        await settle();
        const started = await state();
        assert(started.patient.ward_plan_due_at > 0);
        assert.equal(started.patient.ward_order_penalty,0);
        await status(/留观处置执行中/);
        assert.deepEqual(errors, []);
        console.log(`Medication workbench ${width}x${height}: referral, prerequisites, pending orders, staged ward OK`);
    } finally { await context.close(); }
}
(async () => {
    const browser = await chromium.launch({executablePath:process.env.CHROMIUM});
    try { for (const [w,h] of [[1366,768],[390,844],[320,568],[844,390]]) await run(browser,w,h); }
    finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
