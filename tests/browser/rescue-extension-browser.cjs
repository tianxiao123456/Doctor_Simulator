const {enterSelectedShift,dismissStartupAnnouncement} = require('../support/browser.cjs');
// Offline, fresh browser context per viewport. Only the initial synthetic
// visit is seeded; every diagnosis and order below goes through a real modal.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {launchClinicBrowser,createClinicContext,settleAction} = require('../support/browser.cjs');
const url = pathToFileURL(path.resolve(__dirname, '../../index.html')).href;
const key = 'com.antares.clinic-in-session.web.demo-v1';
const message = '本次已争取 10 分钟 · 仍需完成处置';

async function run(browser, width, height) {
    const touch = width < 1024;
    const context = await createClinicContext(browser,{viewport:{width,height}, isMobile:touch,
        hasTouch:touch, offline:true, reducedMotion:'reduce'});
    try {
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        const click = s => page.locator(s).first()[touch ? 'tap' : 'click']();
        const settle = () => settleAction(page);
        const chart = page.locator('#narrativeScroll');
        const marker = chart.getByText(message, {exact:true});
        const state = () => page.evaluate(() => snapshot.patients[0]);
        // Critical severity and exact countdown are separate adjacent labels, each unique.
        const remaining = minutes => chart.locator('.narrative-meta').filter({has:page.locator('.pill-critical',{hasText:'危重'})}).getByText('剩余约 ' + minutes + ' 分钟', {exact:true});
        const resume = async () => {
            await page.reload();await dismissStartupAnnouncement(page);
            await click('#btnContinue'); await page.waitForSelector('#btnDoctor');
            await click('[data-slot="op-01"]'); await page.waitForSelector('#btnDrug');
            if (touch) await page.waitForSelector('#leftNarrative.drawer-open');
        };
        const diagnose = async (id, expected) => {
            await click('#btnDiag'); await click(`[data-diag-id="${id}"]`); await click('#diagConfirm');
            await settle(); assert.equal((await state()).correct, expected);
        };
        const order = async (kind, ids) => {
            await click(kind === 'drug' ? '#btnDrug' : '#btnDevice');
            assert.equal(await page.locator('.modal-panel .hint-highlight, .modal-panel .hint-badge').count(), 0);
            for (const id of ids) await click(`[data-${kind}-choice="${id}"]`);
            await click(kind === 'drug' ? '#drugConfirm' : '#devConfirm'); await settle();
        };
        const checkActive = async minutes => {
            const p = await state();
            assert.equal(p.countdown, minutes);
            assert(p.critical && !p.stabilized && p.critical_rescue_extension_used);
            assert.equal(await remaining(minutes).count(), 1, 'original countdown disappeared');
            assert.equal(await marker.count(), 1, 'one persistent marker must appear beside the active countdown');
            await marker.scrollIntoViewIfNeeded();
            assert(await marker.isVisible());
            // Scrolling the chart must expose the notice at either viewport,
            // not clip it behind the fixed patient controls.
            const accessible = await marker.evaluate(el => {
                const r = el.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
                return r.left >= 0 && r.right <= innerWidth + 1 && el.contains(document.elementFromPoint(x,y));
            });
            assert(accessible, 'rescue marker is clipped or occluded');
        };

        await page.goto(url);await dismissStartupAnnouncement(page);
        assert.equal(await page.evaluate(k => localStorage.getItem(k), key), null);
        for (const sel of ['#btnCampaign','[data-diff=hard]','#btnDiffNext','[data-dept=psychiatry]']) await click(sel);
        await enterSelectedShift(page, click);
        await page.waitForSelector('#btnDoctor'); await settle();
        const template = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
        const seed = async (diagnosed = false) => {
            const c = await page.evaluate(({key,template,diagnosed}) => {
                const idx = snapshot.cases.findIndex(c => c.id === 'psy_nms_01'), c = snapshot.cases[idx];
                const base = template.patients.find(p => p.status === 'active');
                const fixture = {...base, case:idx, variant:0, slot:'op-01', status:'active', critical:true,
                    countdown:55, critical_rescue_extension_used:false, stabilized:false, unstable:false,
                    spawn:1020, visit:1020, progression:0, deterioration:25, complexity:c.initialComplexity,
                    severity:5, admitted:false, needs_admission:true, outcome:'', diagnosis:diagnosed ? c.correctDiagnosisId : '',
                    correct:diagnosed ? true : null, drugs:[], devices:[], drugs_confirmed:false, devices_confirmed:false};
                const g = {...template, mode:'endless', level:2, now:1020, end:1920, next_arrival:0,
                    tutorial:false, critical_enabled:true, notices:[], notice_log:[], next_notice_id:0,
                    settings:{...template.settings, hintsEnabled:false}, patients:[fixture]};
                localStorage.setItem(key, JSON.stringify(g)); return c;
            }, {key,template,diagnosed});
            await resume(); assert.equal(await remaining(55).count(), 1);
            assert.equal(await marker.count(), 0);
            return c;
        };

        const c = await seed();
        await diagnose(c.correctDiagnosisId, true);
        await order('drug', c.correctDrugIds);
        await checkActive(45);
        await resume(); await checkActive(45);
        await order('device', c.correctDeviceIds);
        const treated = await state();
        assert(treated.stabilized && treated.critical_rescue_extension_used);
        assert.equal(treated.settled_score, 45);
        assert.equal(await marker.count(), 0);
        assert.equal(await chart.locator('.narrative-meta').getByText(/^剩余约 \d+ 分钟$/).count(), 0);
        await resume(); assert.equal(await marker.count(), 0);

        // Reproduce a genuine second episode, not a synthetic countdown edit.
        await click('#btnSurgery'); await click('[data-surgery-id]'); await click('#surgeryConfirm'); await settle();
        if (touch) await click('#btnCloseDrawer');
        for (let waits = 0; (await state()).surgery_until > 0; waits++) {
            assert(waits < 10, 'booked operation did not return');
            if (touch) await click('#btnMobileMore');
            await click('#btnWait'); await settle();
        }
        await resume();
        assert.equal((await state()).countdown, 40);
        assert(await page.locator('#btnDrug').isEnabled() && await page.locator('#btnDevice').isEnabled());
        const pill = page.locator('#patientWorkbench .workflow-pill').filter({hasText:'治疗'});
        assert.doesNotMatch(await pill.getAttribute('class'), /is-done/);
        assert.match(await chart.locator('.pill-info').innerText(), /待重新处置/);
        const relapsed = await page.evaluate(k => localStorage.getItem(k), key);
        const coins = await page.evaluate(() => snapshot.coins);
        await order('drug', c.correctDrugIds); await checkActive(40);
        await resume(); await order('device', c.correctDeviceIds);
        assert.equal((await state()).countdown, 0);
        assert.equal(await marker.count(), 0);
        assert.match(await pill.getAttribute('class'), /is-done/);
        assert.match(await chart.locator('.pill-info').innerText(), /已完成补救处置/);
        assert.deepEqual(await page.evaluate(() => [snapshot.stats.correct_treatments, snapshot.stats.stabilized,
            snapshot.stats.wrong_surgeries, snapshot.tx_streak, snapshot.coins]), [1, 2, 1, 1, coins]);

        assert.equal(await chart.locator('.clinical-correction').count(), 0, 'resolved surgery warning must not remain current');
        assert.match(await chart.locator('.info-block').filter({has: page.locator('h4', {hasText:'手术记录'})}).innerText(), /术后恶化/);
        await page.evaluate(({key,relapsed}) => localStorage.setItem(key, relapsed), {key,relapsed});
        await resume();
        await diagnose('heat_stroke', false);
        await order('drug', ['ns_iv','lorazepam']); await order('device', c.correctDeviceIds);
        await resume();
        const feedback = chart.locator('.info-block').filter({has: page.locator('h4', {hasText:'治疗反馈'})});
        assert.match(await feedback.innerText(), /本次仅对症改善.*首次治疗得分 45\/45/);
        assert.match(await chart.locator('.clinical-correction').innerText(), /本次仅对症改善/);
        assert.deepEqual((await state()).settled_drugs.sort(), ['lorazepam','ns_iv']);
        assert.equal((await state()).settled_score, 45);

        // A legitimately earned grant can coexist with an incomplete-order
        // correction. No missing device names are exposed while hints are off.
        await seed(true);
        await order('device', [c.correctDeviceIds[0]]);
        assert.equal(await marker.count(), 0);
        await order('drug', c.correctDrugIds);
        await checkActive(40); // 55 - 15 (partial device) + 10 - 10 (drug)
        const correction = chart.locator('.clinical-correction');
        const checkCorrection = async () => {
            const feedback = (await state()).clinical_feedback;
            assert.match(feedback.text, /不完整/);
            assert(feedback.hint_text && feedback.hint_text !== feedback.text);
            assert(await correction.isVisible());
            assert.equal(await correction.innerText(), feedback.text);
        };
        await checkCorrection();
        await resume(); await checkActive(40); await checkCorrection();

        const earned = await page.evaluate(k => localStorage.getItem(k), key);
        await click('#btnSurgery'); await click('[data-surgery-id]'); await click('#surgeryConfirm'); await settle();
        const inSurgery = await state();
        assert(inSurgery.surgery_until > 0 && inSurgery.critical_rescue_extension_used);
        assert.equal(await chart.getByText(
            '手术中（倒计时已暂停，剩余约 ' + inSurgery.countdown + ' 分钟）', {exact:true}).count(), 1);
        assert.equal(await marker.count(), 1);
        // Replay instead of resolving the operation: at real expiry the chart
        // must no longer present an active rescue, but keep its historical notice.
        await page.evaluate(({key,earned}) => localStorage.setItem(key, earned), {key,earned});
        await resume();
        if (touch) await click('#btnCloseDrawer');
        for (let n = 0; n < 2; n++) {
            if (touch) await click('#btnMobileMore');
            await click('#btnWait'); await settle();
        }
        assert.equal((await state()).status, 'deceased');
        assert.equal(await marker.count(), 0);
        assert.equal(await page.evaluate(() => snapshot.notice_log.filter(n => n.patient === 0 &&
            n.text === '病情暂时稳定，抢救时间 +10 分钟（仍需完成治疗）').length), 1);

        await seed();
        await diagnose(c.diagnosisOptions.find(d => !d.correct).id, false);
        await order('device', c.correctDeviceIds);
        assert.equal((await state()).critical_rescue_extension_used, false);
        assert.equal(await marker.count(), 0);

        await seed(true);
        await order('drug', [c.decoyDrugIds[0]]);
        await order('device', c.correctDeviceIds);
        assert.equal((await state()).critical_rescue_extension_used, false);
        assert.equal(await marker.count(), 0);
        assert.match(await correction.innerText(), /风险/);
        // In a separate controlled two-patient opening, the first actual module
        // earns +10 and the second +25. Use real chart actions and a save/reload,
        // not a synthetic extension field or source-string assertion.
        const pair = await page.evaluate(({key,template}) => {
            const ids = ['card_hf_shock_02','card_native_valve_endocarditis_01'];
            const idxs = ids.map(id => snapshot.cases.findIndex(c => c.id === id));
            const cases = idxs.map(i => snapshot.cases[i]);
            const base = template.patients.find(p => p.status === 'active');
            const patients = idxs.map((idx,i) => ({...base,case:idx,name:['甲','乙'][i],
                variant:0,slot:'wd-0'+(i+1),status:'active',critical:true,countdown:55,
                critical_rescue_extension_used:false,critical_rescue_extension_minutes:0,
                stabilized:false,unstable:false,spawn:1020,visit:1020,progression:0,
                deterioration:25,complexity:cases[i].initialComplexity,severity:4,
                admitted:true,needs_admission:true,outcome:'',diagnosis:'',correct:null,
                interviewed:false,drugs:[],devices:[],drugs_confirmed:false,devices_confirmed:false}));
            localStorage.setItem(key,JSON.stringify({...template,department:'cardiology',mode:'endless',
                level:2,now:1020,end:1920,next_arrival:0,tutorial:false,critical_enabled:true,
                notices:[],notice_log:[],next_notice_id:0,settings:{...template.settings,hintsEnabled:false},patients}));
            return cases;
        },{key,template});
        const openPairPatient = async i => {
            await page.reload();await dismissStartupAnnouncement(page); await click('#btnContinue'); await page.waitForSelector('#btnDoctor');
            await click('[data-slot="wd-0'+(i+1)+'"]');
            if(touch) await page.waitForSelector('#leftNarrative.drawer-open');
        };
        for (const [i,c] of pair.entries()) {
            await openPairPatient(i);
            await click('#btnDiag'); await click(`[data-diag-id="${c.correctDiagnosisId}"]`); await click('#diagConfirm'); await settle();
            await click('#btnInterview'); await settle();
            await order('drug',c.correctDrugIds);
            // Actual visible wording must distinguish the two earned amounts.
            const amount = i===0 ? 10 : 25;
            const getMarker = () => chart.getByText(`本次已争取 ${amount} 分钟 · 仍需完成处置`,{exact:true});
            assert.equal(await getMarker().count(),1);
            let p = await page.evaluate(i=>snapshot.patients[i],i);
            assert.equal(p.critical_rescue_extension_minutes,amount);
            await openPairPatient(i);
            assert.equal(await getMarker().count(),1);
            await getMarker().scrollIntoViewIfNeeded();
            assert(await getMarker().isVisible());
            assert.equal(await chart.getByText(`本次已争取 ${i===0?25:10} 分钟 · 仍需完成处置`,{exact:true}).count(),0);
            p = await page.evaluate(i=>snapshot.patients[i],i);
            assert.equal(p.critical_rescue_extension_minutes,amount);
            assert.equal(await chart.locator('.hint-badge').count(),0);
        }
        for (const [i,c] of pair.entries()) {
            await openPairPatient(i);
            await order('device',c.correctDeviceIds);
            assert.equal(await chart.getByText(/本次已争取/).count(),0);
            assert.equal(await page.evaluate(i=>snapshot.patients[i].settled_score,i),45);
        }
        assert.deepEqual(await page.evaluate(()=>[snapshot.stats.correct_treatments,snapshot.stats.deaths]),[2,0]);
        assert.deepEqual(errors, []);
        console.log(`${width}x${height}: real diagnosis/drug/device, countdown, persistence, correction, surgery pause, expiry, risk and completion OK.`);
    } finally { await context.close(); }
}
(async () => {
    const browser = await launchClinicBrowser();
    try { for (const [w,h] of [[390,844],[1366,768]]) await run(browser,w,h); }
    finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
