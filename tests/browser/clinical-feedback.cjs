const {enterSelectedShift,dismissStartupAnnouncement} = require('../support/browser.cjs');
// Real offline browser regression: isolated contexts and synthetic save fixtures only.
'use strict';
const {launchClinicBrowser,createClinicContext,settleAction} = require('../support/browser.cjs');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const key='com.antares.clinic-in-session.web.demo-v1';
const url=pathToFileURL(path.resolve(__dirname,'../../index.html')).href;
async function run(browser,width,height){
    const touch=width<1024,ctx=await createClinicContext(browser,{viewport:{width,height},isMobile:touch,hasTouch:touch,reducedMotion:'reduce',offline:true});
    const page=await ctx.newPage();page.setDefaultTimeout(12000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const click=s=>page.locator(s).first()[touch?'tap':'click']();
    const settle=()=>settleAction(page);
    const correction=page.locator('.clinical-correction');
    const state=()=>page.evaluate(()=>snapshot.patients[0]);
    const readCorrection=async re=>{assert(await correction.isVisible(),'latest correction must be visible: '+re);assert.match(await correction.innerText(),re)};
    const reload=async()=>{await page.reload();await dismissStartupAnnouncement(page);await click('#btnContinue');await page.waitForSelector('#btnDoctor');await click('[data-slot="wd-01"]');if(touch)await page.waitForSelector('#leftNarrative.drawer-open');await page.waitForSelector('#btnDrug')};
    await page.goto(url);await dismissStartupAnnouncement(page);await click('#btnCampaign');await click('[data-diff=hard]');await click('#btnDiffNext');await click('[data-dept=general_surgery]');await enterSelectedShift(page, click);await page.waitForSelector('#btnDoctor');await settle();
    const template=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
    async function seed(id,hints=false,extras={}){
        const c=await page.evaluate(({key,template,id,hints,extras})=>{
            const index=snapshot.cases.findIndex(c=>c.id===id),c=snapshot.cases[index],p=template.patients.find(p=>p.status==='active');
            const fixture={...p,case:index,slot:'wd-01',status:'active',critical:false,unstable:false,stabilized:false,countdown:0,progression:1e6,deterioration:1e6,variant:0,diagnosis:c.correctDiagnosisId,correct:true,physical:true,interviewed:true,outcome:'',drugs:[],devices:[],drugs_confirmed:false,devices_confirmed:false,settled_drugs:[],settled_devices:[],settled_score:0,treatment_tier:'',surgery_until:0,ward_plan_due_at:0,...extras};
            delete fixture.clinical_feedback;
            localStorage.setItem(key,JSON.stringify({...template,department:c.department,next_arrival:0,notices:[],notice_log:[],next_notice_id:0,settings:{...template.settings,hintsEnabled:hints},patients:[fixture]}));return c;
        },{key,template,id,hints,extras});
        await reload();return c;
    }
    async function order(kind,ids){
        await click(kind==='drug'?'#btnDrug':'#btnDevice');
        for(const id of ids)await click(`[data-${kind}-choice="${id}"]`);
        await click(kind==='drug'?'#drugConfirm':'#devConfirm');await settle();
    }
    try{
        const c=await seed('gs_appendicitis_01');
        await order('drug',[c.correctDrugIds[0]]);await order('device',['infusion_pump']);
        await readCorrection(/药物方案不完整.*缺少必需/);
        assert.doesNotMatch(await correction.innerText(),/0.9%氯化钠注射液/);
        if(!touch){
            // Toggle through the actual settings UI while the failure is still current.
            await click('#btnHudSettings');await click('[data-settings-tab="general"]');
            await click('[data-setting="hintsEnabled"]');await click('#settingsClose');await settle();
            await readCorrection(/0.9%氯化钠注射液/);
            await click('#btnHudSettings');await click('[data-settings-tab="general"]');
            await click('[data-setting="hintsEnabled"]');await click('#settingsClose');await settle();
            assert.doesNotMatch(await correction.innerText(),/0.9%氯化钠注射液/);
        }
        const firstState=await state();assert.equal(firstState.clinical_feedback.kind,'treatment');
        // Remove old history without changing patient state, like a long shift and reload.
        await page.evaluate(key=>{const g=JSON.parse(localStorage.getItem(key));g.notice_log=[];g.notices=[];g.settings.hintsEnabled=false;localStorage.setItem(key,JSON.stringify(g));},key);
        await reload();await readCorrection(/药物方案不完整.*缺少必需/);assert.doesNotMatch(await correction.innerText(),/0.9%氯化钠注射液/);
        await order('device',c.correctDeviceIds);
        assert.equal(await correction.count(),0,'pending new order clears previous failure');
        await order('drug',c.correctDrugIds);assert.equal((await state()).outcome,'improved');assert.equal(await correction.count(),0);

        await seed('gs_appendicitis_01');
        await order('drug',[...c.correctDrugIds,'omeprazole']);await order('device',[...c.correctDeviceIds,'infusion_pump']);
        assert.equal((await state()).outcome,'improved');await readCorrection(/风险.*额外/);
        const warned=await state();
        await click('#btnDiag');await click('[data-diag-id="'+c.correctDiagnosisId+'"]');await click('#diagConfirm');await settle();
        const reconfirmed=await state();
        assert.equal(reconfirmed.settled_score,warned.settled_score);
        assert.equal(reconfirmed.harmful,warned.harmful);
        assert.deepEqual(reconfirmed.clinical_feedback,warned.clinical_feedback);
        await readCorrection(/风险.*额外/);
        await reload();await readCorrection(/风险.*额外/);

        const referral=await seed('ext_general_surgery_perianal_fistula');
        const wrong=referral.carePlan.find(x=>!x.correct),right=referral.carePlan.find(x=>x.correct);
        const chooseCare=async id=>{
            await click('#btnCareJump');
            // Radio controls use diagnosis-independent authored option IDs.
            await click(`#careForm input[value="${id}"]`);
            const before=await page.evaluate(()=>snapshot.now);
            await click('#careConfirm');await settle();
            const away=await state();assert.equal(away.status,'referring');
            assert.equal(away.slot,'');assert.equal(before,await page.evaluate(()=>snapshot.now));
            assert(away.clinical_feedback == null, 'accepted referral replaces earlier referral correction');
            const row=page.locator('[data-referring-patient="0"]');
            assert(await row.isVisible());assert.match(await row.innerText(),/预计.*完成/);
            const due=away.pending_referral.due_at;
            await page.reload();await dismissStartupAnnouncement(page);await click('#btnContinue');await page.waitForSelector('[data-referring-patient]');
            assert.equal((await state()).pending_referral.due_at,due);
            if(touch)await click('#btnMobileMore');await click('#btnWait');await settle();
            assert.equal((await state()).status,'active');assert.equal(await row.count(),0);
            // Returning referral notices should reopen the correct patient's bed.
            const returnNotice=await page.evaluate(()=>gameState.notifications.find(n=>n.type==='referral'&&n.text.includes('已返回续诊'))?.id);
            assert(returnNotice,'referral return notification missing');
            await page.evaluate(id=>handleNotifClick(id),returnNotice);
            assert.equal(await page.evaluate(()=>gameState.selectedPatientId),'0','return notice did not select patient');
            await page.waitForSelector('#btnCareJump');
        };
        await chooseCare(wrong.id);
        assert.equal((await state()).outcome,'');await readCorrection(/转介方向不符/);
        await chooseCare(right.id);assert.equal(await correction.count(),0);
        assert.deepEqual(errors,[]);
        console.log(`Clinical feedback ${width}x${height}: persistence, hints, supersession, risk and referral OK`);
    }finally{await ctx.close()}
}
(async()=>{const b=await launchClinicBrowser();try{for(const [w,h] of [[1366,768],[390,844],[320,568],[844,390]])await run(b,w,h)}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
