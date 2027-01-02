const {enterSelectedShift,dismissStartupAnnouncement} = require('../support/browser.cjs');
// Disposable unlocked campaign profile, otherwise real stage 8 spawn, UI and shipped WASM.
// No injected diagnoses, completed reports, scoring, clock advances or server access.
'use strict';
const assert = require('node:assert/strict');
const {createWasmHarness, SAVE_KEY} = require('../support/wasm.cjs');
const {launchClinicBrowser, createClinicContext, settleAction, clinicUrl} = require('../support/browser.cjs');

async function run(browser, difficulty, mobile, retry, extraDrug=false) {
  const ctx = await createClinicContext(browser, {viewport: mobile ? {width:390,height:844} : {width:1366,height:900},isMobile:mobile,hasTouch:mobile});
  try {
    const page = await ctx.newPage(), errors=[];
    page.setDefaultTimeout(5500);
    page.on('pageerror', e => errors.push(e.message));
    const action = async loc => { await loc[mobile ? 'tap':'click'](); await settleAction(page); };
    const tap = sel => action(page.locator(sel).first());
    const actNamed = name => action(page.getByRole('button',{name,exact:true}));
    const p = () => page.evaluate(() => snapshot.patients[0]);
    const open = async () => {
      const patient=await p();
      assert.equal(patient.name,'黄春风'); assert.equal(patient.status,'active');
      if (await page.evaluate(() => getSelectedPatient()?.name==='黄春风') && (!mobile || await page.locator('#leftNarrative.drawer-open').isVisible())) return;
      await tap('[data-slot="'+patient.slot+'"]');
      if (mobile) await page.waitForSelector('#leftNarrative.drawer-open');
    };
    const waitGlobal = async () => {
      if (mobile) {
        if (await page.locator('#leftNarrative.drawer-open').isVisible()) await tap('#btnCloseDrawer');
        await tap('#btnMobileMore');
      }
      await tap('#btnWait');
    };
    const fixture = createWasmHarness({seed:42});
    fixture.act({kind:'settings',settings:difficulty==='easy' ? {} : {hintsEnabled:false}});
    const save = JSON.parse(fixture.saved);
    save.unlocked=8;
    await page.goto(clinicUrl);await dismissStartupAnnouncement(page);
    await page.evaluate(({key,save})=>localStorage.setItem(key,JSON.stringify(save)),{key:SAVE_KEY,save});
    await page.reload();await dismissStartupAnnouncement(page);
    for (const s of ['#btnCampaign','[data-diff="'+difficulty+'"]','#btnDiffNext','[data-dept=psychiatry]']) await tap(s);
    await enterSelectedShift(page, tap); await page.waitForSelector('#btnDoctor');
    const c = await page.evaluate(()=>snapshot.cases[snapshot.patients[0].case]);
    assert.equal(c.id,'psy_acute_toxic_delirium_huang');
    assert.equal(await page.evaluate(()=>snapshot.level),8);
    assert.equal(await page.evaluate(()=>snapshot.settings.hintsEnabled),difficulty==='easy');
    // The emergency stabilization/monitoring entry is usable even before diagnosis.
    await open(); await tap('#btnDevice');
    for (const id of c.correctDeviceIds) await tap('[data-device-choice="'+id+'"]');
    await tap('#devConfirm'); assert((await p()).stabilized);
    assert.equal((await p()).settled_score,25);
    await open(); await tap('#btnDiag'); await tap('[data-diag-id="'+c.correctDiagnosisId+'"]'); await tap('#diagConfirm');
    await open(); await tap('#btnExam');
    for(const id of [...c.wardPlan.requiredExamIds,...(extraDrug?[]:['psych_behavior','serotonin_assay'])]) await tap('[data-exam-id="'+id+'"]');
    await tap('#examConfirm');
    for(let n=0;n<32 && (await p()).status!=='active';n++) await waitGlobal();
    await open();
    if (!(await p()).slot.startsWith('wd-')) {
      await tap('#btnTransfer'); await actNamed('收治入院'); await open();
    }
    const bed=(await p()).slot;
    assert.match(bed,/^wd-/);
    const select = id=>tap('[data-ward-choice="'+id+'"]');
    const checkWaiting = async () => {
      const before=await p();
      assert(before.ward_plan_due_at > 0 && before.status==='active' && before.slot===bed);
      assert(await page.locator('#btnDischarge').isDisabled());
      const wait=page.locator('#patientWorkbench #btnWardWait');
      assert(await wait.isVisible(), 'no actionable wait on the patient workbench after ward submission');
      assert(await wait.isEnabled());
      assert.match(await wait.innerText(),/等待下一事件/);
      assert.equal(await page.locator('[data-ward-plan-result]').count(),0,'an old incomplete record must not read as the current result while new orders run');
    };
    const waitUntilSettled = async () => {
      let visits=0;
      while ((await p()).ward_plan_due_at>0 && visits++<32) {
        await open(); await checkWaiting();
        const times=await page.evaluate(()=>[snapshot.now,snapshot.patients[0].ward_plan_due_at]);
        const beforeButton=await page.locator('#btnWardWait').elementHandle();
        await tap('#btnWardWait');
        const time=await page.evaluate(()=>snapshot.now);
        assert(time>times[0] && time<=times[1], 'wait must stop at or before this order, not skip the clock');
        // Simulate delayed delivery of a queued click to the just-replaced control.
        await beforeButton.evaluate(el=>{if(el.isConnected) throw Error('expected fresh workbench'); el.click();});
        await beforeButton.dispose(); await settleAction(page);
        assert.equal(await page.evaluate(()=>snapshot.now),time,'a stale click must not advance twice');
      }
      assert.equal((await p()).ward_plan_due_at,0); assert.equal((await p()).slot,bed); await open();
    };
    if(retry) {
      await tap('#btnWardPlan'); await select('diazepam_iv'); await tap('#wardPlanConfirm');
      await checkWaiting(); await waitUntilSettled();
      assert.equal((await p()).ward_plan_result.care,0);
      assert.match(await page.locator('[data-ward-plan-result]').innerText(),/调整|重试/);
    }
    await tap('#btnWardPlan');
    if (!retry) await select('diazepam_iv');
    else assert.equal(await page.locator('[data-ward-choice="diazepam_iv"]').getAttribute('aria-checked'),'true');
    if (extraDrug) await select('lorazepam_iv');
    await select('nicardipine_iv');
    await select('icu'); await select('renal_support'); await select('supportive_care');
    if (!extraDrug) {
      // Valid optional adjunct after clinical review; incompatibility is a true UI blocker.
      await select('dexmedetomidine');
      await select('propranolol');
      assert(await page.locator('#wardPlanConfirm').isDisabled());
      assert.match(await page.locator('#wardSafetyMessage').innerText(), /互斥/);
      await select('propranolol');
      assert(await page.locator('#wardPlanConfirm').isEnabled());
    }
    await tap('#wardPlanConfirm');
    await checkWaiting();
    const due=(await p()).ward_plan_due_at;
    await page.reload();await dismissStartupAnnouncement(page); await tap('#btnContinue'); await page.waitForSelector('#btnDoctor'); await open();
    assert.equal((await p()).ward_plan_due_at,due); await checkWaiting(); await waitUntilSettled();
    if (extraDrug) {
      const failed=await p(); assert.deepEqual([failed.ward_plan_result.medication,failed.ward_plan_result.care],[0,10]);
      assert(failed.ward_order_penalty>0 && failed.outcome!=='improved');
      await tap('#btnWardPlan');
      assert.equal(await page.locator('[data-ward-choice="lorazepam_iv"]').getAttribute('aria-checked'),'true');
      await select('lorazepam_iv'); await tap('#wardPlanConfirm');
      await waitUntilSettled();
    }
    const done=await p(); assert.deepEqual([done.ward_plan_result.medication,done.ward_plan_result.care],[10,10]);
    assert.match(await page.locator('[data-ward-plan-result]').innerText(),/出院/);
    assert(await page.locator('#btnDischarge').isEnabled()); await tap('#btnDischarge');
    const r=(await p()).report;
    if (extraDrug) {
      assert(r.totalScore<100 && r.penaltyTotal>0 && r.rawMax===90,JSON.stringify(r));
    } else {
      assert.deepEqual([r.totalScore,r.rawScore,r.rawMax,r.penaltyTotal],[100,90,90,0],JSON.stringify(r));
      assert.deepEqual(r.breakdown.map(x=>x.score),[45,25,20]);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS '+difficulty+' '+(mobile?'touch':'desktop')+' restored ward, '+(retry?'partial→retry, ':'')+(extraDrug?'invalid combination scored 0 medication; corrected, retained penalty '+r.penaltyTotal+'; final '+r.totalScore+'/100':'45+25+20 = 90/90 → 100/100'));
  } finally { await ctx.close(); }
}
(async()=>{const b=await launchClinicBrowser();try{
  for(const [diff,m,r] of [['normal',true,true],['hard',false,false],['hell',true,false],['easy',false,false]]) await run(b,diff,m,r);
  await run(b,'normal',false,false,true);
} finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
