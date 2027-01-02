// Offline real controls: entering step 03 is not starting a shift or accepting a tutorial.
'use strict';
const assert = require('node:assert/strict');
const {mkdir} = require('node:fs/promises');
const {join} = require('node:path');
const {launchClinicBrowser,openClinicPage,dismissStartupAnnouncement} = require('../support/browser.cjs');
const {SAVE_KEY} = require('../support/wasm.cjs');

async function run(browser, width, height, mode, motion) {
    const compact = width < 1024;
    const f = await openClinicPage({browser,contextOptions:{
        viewport:{width,height},isMobile:compact,hasTouch:compact,reducedMotion:motion,
    }});
    const {page} = f;
    const activate = (selector) => page.locator(selector)[compact?'tap':'click']();
    const errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    const state = () => page.evaluate(key => ({
        phase:snapshot.phase,screen:gameState.screen,department:gameState.department,
        difficulty:gameState.difficulty,mode:gameState.mode,save:localStorage.getItem(key),
        modal:!!document.querySelector('#modalBackdrop'),promptSeen:gameState.tutorialPromptSeen,
    }), SAVE_KEY);
    const capture = async name => {
        const dir = process.env.DEPT_FLOW_SCREENSHOTS;
        if (!dir) return;
        await mkdir(dir,{recursive:true});
        await page.screenshot({path:join(dir,`${width}x${height}-${name}.png`),animations:'disabled'});
    };
    try {
        await activate(mode==='campaign'?'#btnCampaign':'#btnEndless');
        await activate('[data-diff=hard]');
        await activate('#btnDiffNext');
        const target = page.locator('[data-dept=dept67]');
        await target.waitFor();
        const initial = await state();
        assert(!initial.promptSeen);
        assert.equal(await page.locator('#btnDeptNext').isVisible(),!compact);
        assert(await page.locator('#btnDeptBack').isVisible());
        // A disabled option and arrow navigation cannot submit on their own.
        await page.locator('[data-dept=ent]').evaluate(b=>{b.disabled=true;b.click();b.disabled=false;});
        assert.equal((await state()).department,initial.department);
        await target.focus();
        await page.keyboard.press('ArrowRight');
        assert.equal((await state()).screen,'select_dept');
        assert.equal(await page.locator('[data-dept]:focus').count(),1);
        await capture('departments');
        const stale = await target.elementHandle();
        // Reuse the real first tap location so the second tap hits whatever the new page
        // actually placed underneath, including with reduced motion (no exit animation).
        if (compact) await target.evaluate(b=>b.addEventListener('click',event=>{
            window.__lastDeptTestPoint = [event.clientX,event.clientY];
        }, {once:true}));
        await activate('[data-dept=dept67]');
        if (!compact) {
            assert.equal((await state()).screen,'select_dept');
            assert.equal(await target.getAttribute('aria-pressed'),'true');
            await activate('#btnDeptNext');
            assert(await page.locator('#btnTutorialDecline').isVisible());
            await activate('#btnTutorialDecline');
        }
        await page.locator('#btnStartShift').waitFor();
        if (compact) await page.touchscreen.tap(...await page.evaluate(()=>window.__lastDeptTestPoint));
        // Sending queued activations to the detached previous card must do nothing.
        await stale.evaluate(b=>{b.click();b.click();});
        await stale.dispose();
        let result = await state();
        assert.deepEqual([result.screen,result.department,result.difficulty,result.mode],
                         ['briefing','dept67','hard',mode]);
        assert.match(await page.locator('.brief-summary').innerText(),/67科/);
        assert.equal(result.phase,initial.phase);
        assert.equal(result.modal,false);
        if (compact) assert.equal(result.save,initial.save);
        assert.equal(await page.locator('[data-stage="1"]').count(),mode==='campaign'?1:0);
        await capture('shifts');
        await activate('#btnBriefBack');
        await target.waitFor();
        assert.equal(await target.getAttribute('aria-pressed'),'true');
        // Keyboard is also an explicit selection; arrows alone must not advance.
        const different = page.locator('[data-dept=emergency]');
        await different.focus();
        await page.keyboard.press(compact && width===320 ? 'Space' : 'Enter');
        if (!compact) {
            assert.equal((await state()).screen,'select_dept');
            await activate('#btnDeptNext');
        }
        await page.locator('#btnStartShift').waitFor();
        result = await state();
        assert.equal(result.screen,'briefing');
        assert.equal(result.department,'emergency');
        assert.equal(result.phase,initial.phase);
        if (compact) {
            assert.equal(result.save,initial.save);
            await activate('#btnStartShift');
            assert(await page.locator('#btnTutorialAccept').isVisible());
            assert.equal((await state()).phase,initial.phase);
            await activate('#btnTutorialDecline');
        } else {
            await activate('#btnStartShift');
        }
        await page.locator('#btnDoctor').waitFor();
        await f.settle();
        assert.deepEqual(await page.evaluate(()=>[snapshot.phase,snapshot.department,snapshot.mode,
            snapshot.difficulty,snapshot.level,snapshot.settings.tutorialPromptSeen]),['game','emergency',mode,'hard',1,true]);
        if (width===390) {
            // A returning player may inspect another department without overwriting their running shift.
            const bytes = await f.readSave();
            await page.reload();
            await dismissStartupAnnouncement(page);
            await activate('#btnCampaign');
            await activate('#btnDiffNext');
            await activate('[data-dept=dept67]');
            await page.locator('#btnStartShift').waitFor();
            assert.equal(await f.readSave(),bytes);
            assert.equal(await page.locator('#modalBackdrop').count(),0);
            await capture('campaign-shifts');
            await activate('#btnStartShift');
            assert(await page.locator('[data-modal-action="开始新班次"]').isVisible());
            assert.equal(await page.locator('#btnTutorialAccept').count(),0);
            await activate('[data-modal-action="取消"]');
            assert.equal(await f.readSave(),bytes);
        }
        assert.deepEqual(errors,[]);
        console.log('PASS',width,height,mode,motion);
    } finally { await f.close(); }
}
(async()=>{
    const b=await launchClinicBrowser();
    try {
        for (const [w,h,m,motion] of [[320,568,'campaign','reduce'],[390,844,'endless','no-preference'],
            [844,390,'campaign','reduce'],[1280,800,'campaign','reduce']]) await run(b,w,h,m,motion);
    } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
