// Offline, fresh browser context per viewport. Only the initial synthetic
// visit is seeded; every diagnosis and order below goes through a real modal.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const url = pathToFileURL(path.resolve(__dirname, '../index.html')).href;
const key = 'com.antares.clinic-in-session.web.demo-v1';
const message = '本次已争取 10 分钟 · 仍需完成处置';

async function run(browser, width, height) {
    const touch = width < 1024;
    const context = await browser.newContext({viewport:{width,height}, isMobile:touch,
        hasTouch:touch, offline:true, reducedMotion:'reduce'});
    try {
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        const click = s => page.locator(s).first()[touch ? 'tap' : 'click']();
        const settle = () => page.evaluate(async () => { await sequence; });
        const chart = page.locator('#narrativeScroll');
        const marker = chart.getByText(message, {exact:true});
        const state = () => page.evaluate(() => snapshot.patients[0]);
        const remaining = minutes => chart.getByText('危重 · 剩余约 ' + minutes + ' 分钟', {exact:true});
        const resume = async () => {
            await page.reload();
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

        await page.goto(url);
        assert.equal(await page.evaluate(k => localStorage.getItem(k), key), null);
        for (const sel of ['#btnCampaign','[data-diff=hard]','#btnDiffNext','[data-dept=psychiatry]',
            '#btnDeptNext','#btnTutorialDecline','#btnStartShift']) await click(sel);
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
        assert.equal(await chart.getByText(/危重 · 剩余约/).count(), 0);
        await resume(); assert.equal(await marker.count(), 0);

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
            '危重 · 手术中（倒计时已暂停，剩余约 ' + inSurgery.countdown + ' 分钟）', {exact:true}).count(), 1);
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
        assert.deepEqual(errors, []);
        console.log(`${width}x${height}: real diagnosis/drug/device, countdown, persistence, correction, surgery pause, expiry, risk and completion OK.`);
    } finally { await context.close(); }
}
(async () => {
    const browser = await chromium.launch({executablePath:process.env.CHROMIUM});
    try { for (const [w,h] of [[390,844],[1366,768]]) await run(browser,w,h); }
    finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
