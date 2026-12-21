// Run in an isolated, offline browser with the same environment as tests/web.cjs.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const url = pathToFileURL(path.resolve(__dirname, '../index.html')).href;

async function tutorial(browser, width, height, dept, fixture) {
    const page = await browser.newPage({offline:true, viewport:{width,height}, reducedMotion:width === 390 ? 'no-preference' : 'reduce',
        hasTouch:width < 1024, isMobile:width < 1024});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(4500);
    const click = async selector => {
        await page.locator(selector).first().click();
        await page.evaluate(async () => { await sequence; });
    };
    const next = () => click('#btnTutorialNext');
    const step = async id => {
        await page.waitForSelector(`[data-step="${id}"]`);
        await page.waitForTimeout(260);
        const info = await page.evaluate(() => {
            const popover = document.querySelector('.tutorial-popover');
            const box = popover.getBoundingClientRect();
            const font = selector => getComputedStyle(popover.querySelector(selector)).fontSize;
            return {font:font('.tutorial-popover-headline'), sub:font('.tutorial-popover-subtitle'),
                fits:box.top >= -1 && box.left >= -1 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1 &&
                    popover.scrollWidth <= popover.clientWidth + 1};
        });
        assert.deepEqual(info, {font:width < 681 || height < 521 ? '20px' : '22px',
            sub:width < 681 || height < 521 ? '14px' : '15px', fits:true}, id);
    };
    try {
        await page.goto(url);
        for (const sel of ['#btnCampaign','[data-diff=easy]','#btnDiffNext',`[data-dept=${dept}]`,
            '#btnDeptNext','#btnTutorialAccept']) await click(sel);
        if (fixture) {
            await page.waitForSelector('[data-step="header_notif"]');
            await page.evaluate(async id => {
                await sequence;
                const key = 'com.antares.clinic-in-session.web.demo-v1';
                const save = JSON.parse(localStorage.getItem(key));
                const index = snapshot.cases.findIndex(c => c.id === id);
                if (index < 0) throw Error(id);
                save.patients = [{...save.patients[0], case:index, critical:false, countdown:0, slot:'op-01'}];
                save.next_arrival = 1000;
                localStorage.setItem(key, JSON.stringify(save));
            }, fixture);
            await page.reload();
            await click('#btnContinue');
            await click('#btnHudHelp');
        }
        await step('header_notif');
        await next();
        await step('select_patient');
        await click('.slot-cell.tutorial-target-bounce');
        await step('read_chart');
        const uid = await page.evaluate(() => getSelectedPatient().uid);
        await next();
        await step('physical_exam');
        await click('#btnPhysicalExam');
        assert.equal(await page.evaluate(() => snapshot.coins),10);
        await step('swipe_notif');
        const rect = await page.locator('.notif-top-card').first().boundingBox();
        await page.mouse.move(rect.x + rect.width * .75, rect.y + rect.height * .5);
        await page.mouse.down();
        await page.mouse.move(rect.x + rect.width * .1, rect.y + rect.height * .5, {steps:10});
        await page.mouse.up();
        await step('order_exam');
        await click('#btnExam');
        await click('[data-exam-id].hint-highlight');
        await click('#examConfirm');
        await step('make_diagnosis');
        await click('#btnTutorialWait');
        for (let i=0; i<3 && await page.locator('#btnTutorialWait').count(); i++) await click('#btnTutorialWait');
        assert.equal(await page.evaluate(() => getSelectedPatient()?.uid),uid);
        await page.waitForSelector('#patientExamResults .lab-plain-note');
        await click('#btnDiag');
        await click('[data-diag-id].hint-highlight');
        await click('#diagConfirm');
        await step('core_treatment');
        for (let i = 0; i < 12 && await page.locator('[data-step="core_treatment"]').count(); i++) {
            const selector = await page.evaluate(() => tutorialStep().selector);
            assert(selector, 'treatment route');
            if (await page.locator('#btnTutorialWait').count()) {
                await click('#btnTutorialWait');
                await page.waitForFunction(() => !tutorialState.autoAdvanceTimer);
                continue;
            }
            await click(selector);
            const modal = {
                '#btnDrug':['[data-drug-choice].hint-highlight','#drugConfirm'],
                '#btnDevice':['[data-device-choice].hint-highlight','#devConfirm'],
                '#btnCareJump':['.care-choice.hint-highlight','#careConfirm'],
                '#btnTransfer':['[data-modal-action="收治入院"]'],
                '#btnExam':['[data-exam-id="renal"]:enabled, [data-exam-id="abg"]:enabled','#examConfirm'],
                '#btnWardPlan':['[data-ward-choice].hint-highlight','#wardPlanConfirm']
            }[selector];
            if (modal) {
                const choices = page.locator(modal[0]);
                assert(await choices.count() > 0, selector);
                for (const choice of await choices.all()) await choice.click();
                if (modal[1]) await click(modal[1]);
            }
            await page.waitForFunction(() => !tutorialState.autoAdvanceTimer);
        }
        await step('surgery_exit');
        const balance = await page.evaluate(() => snapshot.coins);
        assert(balance >= 60);
        await next();
        await step('bottom_dock');
        await next();
        await step('doctor_skills');
        await click('#btnDoctor');
        await click('#btnSkills.tutorial-learning');
        await click('[data-upgrade="insight"].tutorial-learning');
        await step('scoring_hints');
        assert.equal(await page.evaluate(() => snapshot.used_hints),false);
        await next();
        await page.reload();
        await page.waitForSelector('#btnContinue');
        assert.deepEqual(await page.evaluate(() => [snapshot.skills.insight,snapshot.coins]), [1,balance-60]);
        assert.deepEqual(errors,[]);
        console.log(width, fixture || dept, '12 steps, balance', balance, 'skill persisted');
    } catch (error) {
        console.error(width, errors, await page.evaluate(() => [document.querySelector('.tutorial-popover')?.innerText,
            document.querySelector('.modal-header')?.innerText, getSelectedPatient()?.caseData.id]));
        throw error;
    } finally {
        await page.close();
    }
}

async function feedback(browser) {
    const page = await browser.newPage({offline:true, viewport:{width:1366,height:768}, reducedMotion:'reduce'});
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    try {
        await page.goto(url);
        await page.waitForSelector('#btnCampaign');
        const key = 'com.antares.clinic-in-session.web.demo-v1';
        // Seed three visits in an isolated browser save. Every reward goes through the WASM dispatcher.
        await page.evaluate(async key => {
            await dispatch({kind:'start',department:'psychiatry',difficulty:'easy',level:1,mode:'campaign'});
            const data = JSON.parse(localStorage.getItem(key));
            const index = snapshot.cases.findIndex(c => c.id === 'psy_anxiety_01');
            data.patients = [1,2,3].map(n => ({...data.patients[0],case:index,slot:'op-0'+n,name:'患者'+n}));
            data.next_arrival = 1000;
            data.doctor.stress = 60;
            localStorage.setItem(key,JSON.stringify(data));
        },key);
        await page.reload();
        await page.click('#btnContinue');
        await page.waitForSelector('#btnDoctor');
        const result = await page.evaluate(async () => {
            let fanfares = 0;
            const fanfare = audioEngine.playStreakFanfare.bind(audioEngine);
            audioEngine.playStreakFanfare = () => { fanfares++; fanfare(); };
            const act = (kind,i,...choices) => dispatch({kind,i,choices});
            selectPatient('0','op-01');
            await act('physical',0);
            const reaction = Boolean(document.querySelector('.patient-reaction'));
            await act('exam',0,'ecg');
            await dispatch({kind:'standby',minutes:15});
            selectPatient('0',snapshot.patients[0].slot);
            const guide = Boolean(document.querySelector('#patientExamResults .lab-plain-note'));
            openSettingsModal('general');
            document.querySelector('[data-seg-key=plainLabGuide][data-seg-val=off]').click();
            await sequence;
            closeModal();
            const disabled = !document.querySelector('.lab-plain-note');
            for (let i=0;i<3;i++) await act('diagnosis',i,'anxiety');
            const diagnosis = document.querySelector('.streak-banner')?.textContent;
            const glow = document.querySelector('#btnDoctor').classList.contains('is-streak-glow');
            const tag = document.querySelector('#btnDoctor .coin-gain')?.textContent;
            for (let i=0;i<3;i++) {
                await act('drug',i,'buspirone');
                await act('device',i,'bp_monitor');
            }
            const treatment = document.querySelector('.streak-banner:last-child')?.textContent;
            const bonus = snapshot.doctor.entries.filter(e => e.reason.includes('诊疗顺手')).map(e => e.delta);
            const view = await window.__TAURI__.core.invoke('action',{a:{kind:'view'}});
            return {reaction,guide,disabled,diagnosis,treatment,glow,tag,bonus,fanfares,feedback:view.feedback,
                streaks:snapshot.streaks,settings:view.settings.plainLabGuide};
        });
        assert.deepEqual(result, {reaction:true,guide:true,disabled:true,
            diagnosis:'诊疗顺手！诊断 3 连击 · +20 金币 · 压力 -8',
            treatment:'诊疗顺手！治疗 3 连击 · +20 金币 · 压力 -8',
            glow:true,tag:'+38',bonus:[20,20],fanfares:2,feedback:[],
            streaks:{diagnosis:3,treatment:3},settings:'off'});
        await page.reload();
        await page.click('#btnContinue');
        await page.waitForSelector('#btnDoctor');
        assert.equal(await page.locator('.streak-banner').count(),0);
        assert.deepEqual(errors,[]);
        console.log('Dual streaks, reaction, settings and no replay OK');
    } finally { await page.close(); }
}


(async () => {
    const browser = await chromium.launch({executablePath:process.env.CHROMIUM});
    try {
        await feedback(browser);
        const results = await Promise.allSettled([[1366,768,'general_surgery'],[390,844,'psychiatry'],
            [320,568,'cardiology'],[844,390,'psychiatry'],
            [320,568,'cardiology','ext_cardiology_chestwall_pain'],
            [390,844,'psychiatry','psy_acute_toxic_delirium_huang']].map(args => tutorial(browser,...args)));
        for (const r of results) if (r.status === 'rejected') console.error(r.reason);
        assert(results.every(r => r.status === 'fulfilled'));
    } finally { await browser.close(); }
})().catch(e => {console.error(e); process.exitCode = 1;});
