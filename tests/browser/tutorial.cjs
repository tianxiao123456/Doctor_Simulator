const {enterSelectedShift,dismissStartupAnnouncement} = require('../support/browser.cjs');
// Run in an isolated, offline browser with the same environment as tests/browser/web.cjs.
const {launchClinicBrowser,settleAction} = require('../support/browser.cjs');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const url = pathToFileURL(path.resolve(__dirname, '../../index.html')).href;

async function tutorial(browser, width, height, dept, fixture) {
    const page = await browser.newPage({offline:true, viewport:{width,height}, reducedMotion:width === 390 ? 'no-preference' : 'reduce',
        hasTouch:width < 1024, isMobile:width < 1024});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(4500);
    const click = async selector => {
        await page.locator(selector).first().click();
        await settleAction(page);
    };
    const clickVisibleTarget = async selector => {
        // Dynamic treatment actions can move after renderGameHUD updates the
        // sticky mobile action bar. Wait for the tutorial spotlight to catch up
        // before sending a real pointer click to the target.
        await page.waitForFunction(selector => {
            const el = document.querySelector(selector);
            if (!el) return false;
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return false;
            const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
            return hit === el || el.contains(hit);
        }, selector);
        const point = await page.locator(selector).first().evaluate(el => {
            const rect = el.getBoundingClientRect();
            const x = rect.left + rect.width / 2;
            const y = rect.top + rect.height / 2;
            const hit = document.elementFromPoint(x, y);
            const describe = node => node ? {
                tag: node.tagName, id: node.id, className: typeof node.className === 'string' ? node.className : ''
            } : null;
            if (hit !== el && !el.contains(hit)) {
                const masks = [...document.querySelectorAll('.tutorial-mask-pane')].map(node => ({
                    className: node.className, rect: (() => { const r = node.getBoundingClientRect(); return {top:r.top,left:r.left,right:r.right,bottom:r.bottom}; })()
                }));
                const popover = document.querySelector('.tutorial-popover');
                const pr = popover?.getBoundingClientRect();
                throw Error(JSON.stringify({
                    target: describe(el), targetRect: {top:rect.top,left:rect.left,right:rect.right,bottom:rect.bottom},
                    hit: describe(hit), point:{x,y}, masks,
                    popoverRect: pr ? {top:pr.top,left:pr.left,right:pr.right,bottom:pr.bottom} : null,
                    layerRect: (() => { const r = document.querySelector('#tutorialLayer')?.getBoundingClientRect(); return r ? {top:r.top,left:r.left,right:r.right,bottom:r.bottom,width:r.width,height:r.height} : null; })(),
                    bodyRect: (() => { const r = document.body.getBoundingClientRect(); return {top:r.top,left:r.left,right:r.right,bottom:r.bottom,width:r.width,height:r.height}; })(),
                    htmlRect: (() => { const r = document.documentElement.getBoundingClientRect(); return {top:r.top,left:r.left,right:r.right,bottom:r.bottom,width:r.width,height:r.height}; })(),
                    gameShellRect: (() => { const el = document.querySelector('.game-shell'); const r = el?.getBoundingClientRect(); return r ? {top:r.top,left:r.left,right:r.right,bottom:r.bottom,width:r.width,height:r.height} : null; })(),
                    layerStyle: (() => { const el = document.querySelector('#tutorialLayer'); if (!el) return null; const s = getComputedStyle(el); return {position:s.position,inset:s.inset,top:s.top,bottom:s.bottom,height:s.height,transform:s.transform}; })(),
                    bodyStyle: (() => { const s = getComputedStyle(document.body); return {position:s.position,transform:s.transform,contain:s.contain}; })(),
                    targetAncestors: (() => { const out=[]; let node=el; while(node && out.length<7){ const s=getComputedStyle(node); const r=node.getBoundingClientRect(); out.push({tag:node.tagName,id:node.id,className:typeof node.className==='string'?node.className:'',rect:{top:r.top,bottom:r.bottom,height:r.height},position:s.position,transform:s.transform,contain:s.contain}); node=node.parentElement;} return out; })(),
                    viewport:{width:innerWidth,height:innerHeight,visual:window.visualViewport ? {height:visualViewport.height,offsetTop:visualViewport.offsetTop} : null}
                }));
            }
            return {x, y};
        });
        await page.mouse.click(point.x, point.y);
        await settleAction(page);
    };
    const next = () => click('#btnTutorialNext');
    const step = async id => {
        await page.waitForSelector(`[data-step="${id}"]`);
        await page.waitForTimeout(260);
        if (id === 'core_treatment') {
            // Wait until the mobile drawer has settled and the tutorial cut-out
            // exposes the current dynamic treatment action to real pointer input.
            try {
                await page.waitForFunction(() => {
                    const selector = tutorialStep()?.selector;
                    if (!selector) return true;
                    const target = document.querySelector(selector);
                    if (!target) return true;
                    const rect = target.getBoundingClientRect();
                    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
                    return hit === target || target.contains(hit);
                });
            } catch (error) {
                const diagnostic = await page.evaluate(() => {
                    const selector = tutorialStep()?.selector;
                    const target = selector ? document.querySelector(selector) : null;
                    const rect = element => {
                        if (!element) return null;
                        const r = element.getBoundingClientRect();
                        return {top:r.top,left:r.left,right:r.right,bottom:r.bottom,width:r.width,height:r.height};
                    };
                    const targetRect = rect(target);
                    const hit = targetRect
                        ? document.elementFromPoint(targetRect.left + targetRect.width / 2, targetRect.top + targetRect.height / 2)
                        : null;
                    return {
                        step: tutorialStep()?.id, selector, target: rect(target),
                        hit: hit ? {tag:hit.tagName,id:hit.id,className:typeof hit.className === 'string' ? hit.className : ''} : null,
                        popover: rect(document.querySelector('.tutorial-popover')),
                        layer: rect(document.querySelector('#tutorialLayer')),
                        drawer: rect(document.querySelector('#leftNarrative.drawer-open')),
                        viewport:{width:innerWidth,height:innerHeight}
                    };
                });
                console.error('Tutorial target visibility diagnostic:', JSON.stringify(diagnostic));
                throw error;
            }
        }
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
        await page.goto(url);await dismissStartupAnnouncement(page);
        for (const sel of ['#btnCampaign','[data-diff=easy]','#btnDiffNext',`[data-dept=${dept}]`]) await click(sel);
        await enterSelectedShift(page, click, {tutorial:true});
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
            await page.reload();await dismissStartupAnnouncement(page);
            await click('#btnContinue');
            await click('#btnHudHelp');
        }
        await step('header_notif');
        for (const key of ['Tab','Tab','Tab','Tab','Shift+Tab']) {
            await page.keyboard.press(key);
            assert(await page.evaluate(()=>!!document.activeElement.closest('#tutorialLayer')),
                'keyboard focus escaped the tutorial');
        }
        await next();
        await step('select_patient');
        await click('.slot-cell.tutorial-target-bounce');
        await step('read_chart');
        const uid = await page.evaluate(() => getSelectedPatient().uid);
        await page.waitForSelector('[role=tabpanel][data-kind=chart] .chart-section');
        const history=page.locator('#patientFolderTabsHost [role=tab][data-kind=history]');
        if(await history.count()){
            await click('#patientFolderTabsHost [role=tab][data-kind=history]');
            await page.waitForSelector('[role=tabpanel][data-kind=history]:visible');
            await page.waitForFunction(()=>document.querySelector('#fullChartBody').dataset.busy==='false');
        }
        await click('#patientFolderTabsHost [role=tab][data-kind=chart]');
        await page.waitForSelector('[role=tabpanel][data-kind=chart]:visible');
        await page.waitForFunction(()=>document.querySelector('#fullChartBody').dataset.busy==='false');
        assert.equal(await page.locator('.modal-backdrop').count(),0,'reading stays inline during the lesson');
        await step('read_chart');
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
        await page.waitForSelector('[role=tab][data-kind=lab],[role=tab][data-kind=imaging]');
        await click('#btnDiag');
        await click('[data-diag-id].hint-highlight');
        await click('#diagConfirm');
        await step('core_treatment');
        let referralWaitSeen = false;
        for (let i = 0; i < 12 && await page.locator('[data-step="core_treatment"]').count(); i++) {
            const selector = await page.evaluate(() => tutorialStep().selector);
            assert(selector, 'treatment route');
            if (await page.locator('#btnTutorialWait').count()) {
                if (await page.evaluate(() => gameState.patients[tutorialState.patientId]?.status === 'referring')) {
                    await page.getByText(/正在转介评估/).waitFor({state:'visible'});
                    referralWaitSeen = true;
                }
                await click('#btnTutorialWait');
                await page.waitForFunction(() => !tutorialState.autoAdvanceTimer);
                continue;
            }
            await clickVisibleTarget(selector);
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
                else {
                    // Admission dispatch is asynchronous under the cross-tab save lock.
                    // Wait for the patient to move and the tutorial target to be recomputed.
                    await settleAction(page);
                    assert.match(await page.evaluate(() => getSelectedPatient()?.slotKey), /^wd-/);
                }
                await page.waitForFunction(() => !document.getElementById('modalBackdrop'));
            }
            await page.waitForFunction(() => !tutorialState.autoAdvanceTimer);
        }
        if (fixture === 'ext_general_surgery_perianal_fistula') assert(referralWaitSeen, 'referral tutorial must guide the player through waiting for the return');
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
        assert.equal(await page.evaluate(() => snapshot.used_hints),true);
        assert.equal(await page.locator('#btnTutorialHintsToggle.on').count(),1);
        await next();
        await page.reload();await dismissStartupAnnouncement(page);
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
        await page.goto(url);await dismissStartupAnnouncement(page);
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
        await page.reload();await dismissStartupAnnouncement(page);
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
            document.querySelector('[role=tab][data-kind=lab],[role=tab][data-kind=imaging]').click();
            const guide = Boolean(document.querySelector('[role=tabpanel] .lab-plain-note'));
            document.querySelector('[role=tab][data-kind=chart]').click();
            openSettingsModal('general');
            document.querySelector('[data-seg-key=plainLabGuide][data-seg-val=off]').click();
            await sequence;
            closeModal();
            document.querySelector('[role=tab][data-kind=lab],[role=tab][data-kind=imaging]').click();
            const disabled = Boolean(document.querySelector('[role=tabpanel] .paper-results :is(dd,td)'))
                && !document.querySelector('[role=tabpanel] .lab-plain-note');
            document.querySelector('[role=tab][data-kind=chart]').click();
            for (let i=0;i<3;i++) await act('diagnosis',i,'anxiety');
            const pending = snapshot.doctor.pending_diagnosis;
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
            return {pending,cleared:snapshot.doctor.pending_diagnosis ?? 0,reaction,guide,disabled,diagnosis,treatment,glow,tag,bonus,fanfares,feedback:view.feedback,
                streaks:snapshot.streaks,settings:view.settings.plainLabGuide};
        });
        assert.deepEqual(result, {reaction:true,guide:true,disabled:true,
            pending:71,cleared:0,diagnosis:'诊疗顺手！诊断 3 连击 · +20 诊断奖励（按暂存规则结算） · 压力 -8',
            treatment:'诊疗顺手！治疗 3 连击 · +20 金币 · 压力 -8',
            glow:true,tag:'+6',bonus:[0,20],fanfares:2,feedback:[],
            streaks:{diagnosis:3,treatment:3},settings:'off'});
        await page.reload();await dismissStartupAnnouncement(page);
        await page.click('#btnContinue');
        await page.waitForSelector('#btnDoctor');
        assert.equal(await page.locator('.streak-banner').count(),0);
        assert.deepEqual(errors,[]);
        console.log('Dual streaks, reaction, settings and no replay OK');
    } finally { await page.close(); }
}


(async () => {
    const browser = await launchClinicBrowser();
    try {
        await feedback(browser);
        const results = await Promise.allSettled([[1366,768,'general_surgery','ext_general_surgery_perianal_fistula'],[390,844,'psychiatry'],
            [320,568,'cardiology'],[844,390,'psychiatry'],
            [320,568,'cardiology','ext_cardiology_chestwall_pain'],
            [390,844,'psychiatry','psy_acute_toxic_delirium_huang']].map(args => tutorial(browser,...args)));
        for (const r of results) if (r.status === 'rejected') console.error(r.reason);
        assert(results.every(r => r.status === 'fulfilled'));
        // These long-chart cases used to hide the interview button behind the workbench at 320px.
        await tutorial(browser, 320, 568, 'cardiology', 'card_afib_01');
        await tutorial(browser, 320, 568, 'cardiology', 'card_native_valve_endocarditis_01');
    } finally { await browser.close(); }
})().catch(e => {console.error(e); process.exitCode = 1;});
