const {enterSelectedShift,dismissStartupAnnouncement} = require('../support/browser.cjs');
// Real offline file:// browser + shipped WASM; wall-clock is controlled only
// after game boot, not simulation minutes. No clinical state is forged.
'use strict';
const assert = require('node:assert/strict');
const {launchClinicBrowser,createClinicContext,settleAction,clinicUrl} = require('../support/browser.cjs');
const {SAVE_KEY,createWasmHarness} = require('../support/wasm.cjs');

async function run(browser, mobile, reducedMotion) {
    const context = await createClinicContext(browser,{
        viewport:mobile ? {width:390,height:844} : {width:1366,height:900},
        isMobile:mobile,hasTouch:mobile,reducedMotion
    });
    try {
        const page = await context.newPage(), errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        page.setDefaultTimeout(8000);
        const click = async selector => {
            await page.evaluate(sel=>{
                const button = document.querySelector(sel);
                if (!button || button.disabled) throw Error('Unavailable '+sel);
                button.click();
            },selector);
            await settleAction(page);
        };
        const count = () => page.locator('.idle-action-nudge').count();
        const target = () => page.locator('.idle-action-nudge').getAttribute('id');
        const run = ms => page.clock.runFor(ms);
        const activity = () => page.evaluate(()=>document.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})));
        const noHint = async () => assert.equal(await count(),0);
        const capture = () => page.evaluate(key=>({save:localStorage.getItem(key),now:snapshot.now,coins:snapshot.coins,stats:snapshot.stats}),SAVE_KEY);
        // CSS transitions run against the renderer clock, independent of
        // Playwright's controlled JS clock. Settle the actual drawer transition
        // before measuring an exact six-second inactivity interval.
        const settleDrawer=async()=>{
            if(!mobile)return;
            await run(32);
            for(let i=0;i<30;i++){
                if(await page.evaluate(()=>document.querySelector('#leftNarrative').getBoundingClientRect().bottom<=innerHeight+1)) return;
                await new Promise(resolve=>setTimeout(resolve,25));
            }
            throw Error('drawer CSS transition did not settle');
        };
        const select = async slot => {await click(`[data-slot="${slot}"]`);await settleDrawer();};
        const firstCase = () => page.evaluate(()=>gameState.patients.find(p=>p.status==='active'&&!p.critical)?.slotKey);
        await page.goto(clinicUrl);await dismissStartupAnnouncement(page);
        await page.waitForSelector('#btnCampaign');
        // Use real controls before freezing the clock to preserve transitions.
        for(const s of ['#btnEndless','[data-diff=easy]','#btnDiffNext','[data-dept=psychiatry]']) {
            await page.locator(s).click(); await settleAction(page);
        }
        await enterSelectedShift(page, async s=>{await page.locator(s).click();await settleAction(page);});
        await page.waitForSelector('#btnDoctor');
        await page.waitForSelector('#loadingOverlay.is-active,#loadingOverlay.is-fading',{state:'detached'});
        await page.clock.install();
        await page.clock.pauseAt(new Date(Date.now()+1000));
        await activity();
        assert.equal(await page.evaluate(()=>getSelectedPatient()),null);
        const firstSlot=await firstCase();
        await run(5999);await noHint();
        await run(1);assert.equal(await count(),1);
        assert.equal(await page.locator('.idle-action-nudge').getAttribute('data-slot'),firstSlot);
        await select(firstSlot);await activity();
        assert.equal(await page.evaluate(()=>idleHintTarget()?.id),'btnPhysicalExam');
        const before=await capture();
        await run(5999); await noHint();
        await run(1); assert.equal(await count(),1); assert.equal(await target(),'btnPhysicalExam');
        const style = await page.locator('.idle-action-nudge').evaluate(el=>({
            animation:getComputedStyle(el).animationName,outline:getComputedStyle(el).outlineStyle
        }));
        assert.equal(style.animation,reducedMotion==='reduce'?'none':'idle-clinical-nudge');
        assert.equal(style.outline,'solid');
        await run(900);await noHint();
        await run(5099);await noHint();
        await run(1);assert.equal(await count(),1);
        assert.deepEqual(await capture(),before,'idle visual changed game clock/prices/score/save');
        // Input is captured immediately, and only one timer remains after
        // repeated install/reset calls. Keyboard is a separate input path.
        await page.evaluate(()=>document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Shift',bubbles:true})));
        await noHint();
        await page.evaluate(()=>{installIdleActionHints();installIdleActionHints();resetIdleActionHint();resetIdleActionHint();});
        await run(5999);await noHint();await run(1);assert.equal(await count(),1);
        await click('#btnExam');await noHint();await run(12000);await noHint();
        await click('#modalClose');await run(5999);await noHint();await run(1);assert.equal(await count(),1);
        // Real progression chooses the next high-level module, not an answer.
        await click('#btnPhysicalExam');await noHint();
        await run(6000);assert.equal(await count(),1);
        assert.equal(await target(),'btnExam');
        assert.equal(await page.locator('.idle-action-nudge [data-exam-id],.idle-action-nudge [data-diag-id],.idle-action-nudge [data-drug-choice]').count(),0);
        // Settings save is acknowledged by the real WASM, then closes the modal.
        await click('#btnHudSettings');await click('[data-settings-tab=general]');
        await click('[data-setting=hintsEnabled]');
        assert.equal(await page.evaluate(()=>gameState.settings.hintsEnabled),false);
        await click('#modalClose');await run(18000);await noHint();
        assert.equal(await page.evaluate(()=>idleActionHint.timer),null);
        await click('#btnHudSettings');await click('[data-settings-tab=general]');
        await click('[data-setting=hintsEnabled]');
        assert.equal(await page.evaluate(()=>gameState.settings.hintsEnabled),true);
        await click('#modalClose');await run(6000);assert.equal(await count(),1);
        if(mobile) await click('#btnCloseDrawer');
        await click('#btnHudHelp');await run(12000);await noHint();
        await click('#btnTutorialSkip');
        if(mobile){
            const slot = await page.evaluate(()=>getSelectedPatient()?.slotKey || gameState.patients.find(p=>p.status==='active'&&!p.critical)?.slotKey);
            // The tutorial may have just moved the drawer; close and reopen
            // from the real bed control, then measure a fresh idle interval.
            if(await page.evaluate(()=>mobileUIState.drawerOpen)) await click('#btnCloseDrawer');
            await click(`[data-slot="${slot}"]`);
            await settleDrawer();await activity();
        }
        await run(6000);assert.equal(await count(),1);
        // Actual asynchronous exam: while the active patient's result is
        // pending or the patient is out of bed, no nudge may be offered.
        await click('#btnExam');
        const exam=await page.evaluate(()=>getSelectedPatient().options.exam.find(e=>e.id==='tsh')?.id);
        if(exam){
            await click(`[data-exam-id="${exam}"]`);
            await click('#examConfirm');
            const waiting=await page.evaluate(()=>!getSelectedPatient() || getSelectedPatient().pending_exams?.length>0 ||
                getSelectedPatient().options.exam.some(e=>Number.isFinite(e.dueAt)));
            assert(waiting,'expected genuine asynchronous exam waiting');
            await run(6000);
            // The waiting patient cannot be hinted. If a different active
            // patient is available, the next step is selecting that bed.
            if(await count()) {
                assert.equal(await page.locator('.slot-cell.idle-action-nudge').count(),1);
                assert.equal(await page.evaluate(()=>idlePatientReady(getPatientBySlot(document.querySelector('.idle-action-nudge').dataset.slot))),true);
            }
        }else throw Error('missing TSH test fixture');
        // Send the remaining active patients to the same actual asynchronous
        // lab; the shift now has only patients awaiting return, so no bed or
        // clinical module is eligible. This creates no artificial patient state.
        for(let i=0;i<5;i++){
            const active=await page.evaluate(()=>gameState.patients.find(p=>p.status==='active')?.slotKey);
            if(!active)break;
            await select(active);await click('#btnExam');await click('[data-exam-id=tsh]');await click('#examConfirm');
        }
        assert.equal(await page.evaluate(()=>gameState.patients.filter(p=>p.status==='active').length),0);
        assert(await page.evaluate(()=>gameState.patients.some(p=>p.status==='examining')));
        await run(18000);await noHint();assert.equal(await page.evaluate(()=>idleActionHint.timer),null);
        // Spawn another real patient if necessary, then switch charts and
        // require an entirely new idle interval rather than a stale pulse.
        const other=await page.evaluate(async()=>{
            for(let i=0;i<6&&gameState.patients.filter(p=>p.status==='active'&&!p.critical).length<2;i++)
                await dispatch({kind:'standby_until_event'});
            return gameState.patients.filter(p=>p.status==='active'&&!p.critical).slice(0,2).map(p=>p.slotKey);
        });
        assert.equal(other.length,2,'need two natural active patients');
        await select(other[0]);await activity();await run(5999);
        if(mobile) await click('#btnCloseDrawer');
        await click(`[data-slot="${other[1]}"]`);
        if(mobile){await settleDrawer();await activity();}
        await run(5999);await noHint();await run(1);assert.equal(await count(),1);
        assert.equal(await page.evaluate(()=>getSelectedPatient().slotKey),other[1]);
        if(mobile){
            await click('#btnCloseDrawer');await noHint();await run(5999);await noHint();
            await run(1);
            assert.equal(await page.locator('.slot-cell.idle-action-nudge').count(),1);
            assert.equal(await page.evaluate(()=>idlePatientReady(getPatientBySlot(document.querySelector('.idle-action-nudge').dataset.slot))),true);
            await select(other[1]);
        }
        // Reload is a true startup. Resume the test clock so the queued
        // announcement may render, then freeze time again for the idle check.
        await page.clock.resume();
        await page.reload();await dismissStartupAnnouncement(page);await page.waitForSelector('#btnCampaign');
        await settleAction(page);
        await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+1000));
        await run(18000);await noHint();
        assert.equal(await page.evaluate(()=>idleActionHint.timer),null);
        assert.deepEqual(errors,[]);
        console.log('PASS idle hint',mobile?'mobile':'desktop',reducedMotion);
    } finally {await context.close();}
}

async function criticalPriority(browser){
    const context=await createClinicContext(browser,{viewport:{width:1366,height:900}});
    try{
        const h=createWasmHarness({seed:3});
        const view=h.act({kind:'start',mode:'endless',difficulty:'normal',department:'emergency',level:1});
        assert.equal(view.patients[0].critical,false);
        assert.equal(view.patients[1].critical,true);
        const criticalSlot=view.patients[1].slot;
        const page=await context.newPage(),errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        await page.goto(clinicUrl);await dismissStartupAnnouncement(page);await page.waitForSelector('#btnCampaign');await settleAction(page);
        await page.evaluate(({key,save})=>localStorage.setItem(key,save),{key:SAVE_KEY,save:h.saved});
        await page.reload();await dismissStartupAnnouncement(page);await page.locator('#btnContinue').click();await settleAction(page);
        await page.waitForSelector('#btnDoctor');
        await page.waitForSelector('#loadingOverlay.is-active,#loadingOverlay.is-fading',{state:'detached'});
        await page.clock.install();await page.clock.pauseAt(new Date(Date.now()+1000));
        await page.evaluate(()=>document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})));
        await page.clock.runFor(5999);assert.equal(await page.locator('.idle-action-nudge').count(),0);
        await page.clock.runFor(1);assert.equal(await page.locator('.idle-action-nudge').count(),1);
        assert.equal(await page.locator('.idle-action-nudge').getAttribute('data-slot'),criticalSlot);
        assert.deepEqual(errors,[]);
        console.log('PASS critical bed priority (native seeded emergency shift)');
    }finally{await context.close();}
}

(async()=>{
    const browser=await launchClinicBrowser();
    try{
        await run(browser,false,'no-preference');
        await run(browser,true,'reduce');
        await criticalPriority(browser);
    }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
