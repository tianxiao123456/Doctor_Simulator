const {enterSelectedShift,dismissStartupAnnouncement} = require('../support/browser.cjs');
// Regression for the reported case. Offline context uses a synthetic game save only.
'use strict';
const assert=require('node:assert/strict');
const {launchClinicBrowser,createClinicContext,settleAction} = require('../support/browser.cjs');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const url=pathToFileURL(path.resolve(__dirname,'../../index.html')).href;
const key='com.antares.clinic-in-session.web.demo-v1';
async function run(browser,width,height){
    const mobile=width<1024;
    const context=await createClinicContext(browser,{viewport:{width,height},isMobile:mobile,hasTouch:mobile,offline:true,reducedMotion:'reduce'});
    try {
        const page=await context.newPage();
        const click=s=>page.locator(s).first()[mobile?'tap':'click']();
        const settle=()=>settleAction(page);
        const check=async expected=>{
            const label=await page.locator('.narrative-meta .pill-info').allTextContents();
            assert.deepEqual(label,[expected],JSON.stringify(await page.evaluate(()=>({stage:getSelectedPatient()?.label,meta:document.querySelector('.narrative-meta')?.textContent,bed:document.querySelector('[data-slot="wd-01"] .slot-label')?.textContent}))));
            assert.equal(await page.locator('[data-slot="wd-01"] .slot-label').textContent(),expected);
        };
        const resume=async()=>{
            await page.reload();await dismissStartupAnnouncement(page); await click('#btnContinue'); await page.waitForSelector('#btnDoctor');
            await click('[data-slot="wd-01"]'); await page.waitForSelector('#btnReassessment');
        };
        await page.goto(url);await dismissStartupAnnouncement(page);
        for(const s of ['#btnCampaign','[data-diff=hard]','#btnDiffNext','[data-dept=psychiatry]'])await click(s);
        await enterSelectedShift(page, click);
        await page.waitForSelector('#btnDoctor'); await settle();
        const choice=await page.evaluate(key=>{
            const g=JSON.parse(localStorage.getItem(key)),i=snapshot.cases.findIndex(c=>c.id==='exp_psy_old_carpenter'),c=snapshot.cases[i];
            const p=g.patients.find(p=>p.status==='active');
            g.patients=[{...p,case:i,variant:0,slot:'wd-01',status:'active',admitted:true,needs_admission:true,critical:false,unstable:false,stabilized:true,countdown:0,progression:1e6,deterioration:1e6,
                diagnosis:c.correctDiagnosisId,correct:true,interviewed:true,physical:false,outcome:'improved',treatment_tier:'referral',settled_score:45,referral:c.carePlan.find(x=>x.correct).label,
                exams:c.exams.filter(e=>c.reassessment.requiredExamIds.includes(e.id)),pending_exams:[],surgery_until:0,ward_plan_due_at:0,reassessment_result:null}];
            g.next_arrival=0;g.tutorial=false;g.settings.hintsEnabled=false;localStorage.setItem(key,JSON.stringify(g));
            return c.reassessment.options.find(x=>x.points===10).id;
        },key);
        await resume();await check('首轮处置完成 · 待留观复评');
        await click('#btnReassessment');await click('#reassessForm input[value="'+choice+'"]');await click('#reassessConfirm');await settle();
        assert.equal(await page.evaluate(()=>snapshot.patients[0].reassessment_result.points),10);
        await check('已完成首轮处置');await resume();await check('已完成首轮处置');
        // Persist each actual phase in a real game save, then reload. The preparation
        // deadline and expected return are different and must not be interchanged.
        for (const preparing of [true,false]) {
            const expected=await page.evaluate(({key,preparing})=>{
                const g=JSON.parse(localStorage.getItem(key)),p=g.patients[0],s=snapshot.surgeries[0];
                g.critical_enabled=true;
                Object.assign(p,{surgery_id:s.id,surgery_until:g.now+43,surgery_preparing:preparing,
                    surgery_prep_until:preparing ? g.now+8 : 0,critical:true,unstable:true,stabilized:false,countdown:26});
                localStorage.setItem(key,JSON.stringify(g));
                return formatTime(preparing ? g.now+8 : g.now+43);
            },{key,preparing});
            await resume();
            const phase=preparing?'术前准备':'手术中';
            assert.equal(await page.locator('.narrative-meta .pill-info').innerText(),phase);
            assert.equal(await page.locator('[data-slot="wd-01"] .slot-surgery-badge').innerText(),phase);
            const banner=await page.locator('.surgery-status-banner').innerText();
            assert(banner.includes(expected));assert(banner.includes(preparing?'8 分钟':'43 分钟'));
            assert(banner.includes(preparing?'继续':'暂停'));
            assert.equal(await page.locator('[data-slot="wd-01"] .bed-alert').count(),preparing?1:0);
            for (const sel of ['#btnSurgery','#btnTransfer','#btnDrug','#btnDischarge'])
                assert(await page.locator(sel).isDisabled(),sel);
            assert(await page.locator('[role=tab][data-kind=chart]').isEnabled());
        }
        console.log(width+'x'+height+': drawer and bed label track reassessment before, after, and on reload.');
    }finally{await context.close();}
}
(async()=>{
    const browser=await launchClinicBrowser();
    try{for(const [w,h] of [[390,844],[1366,768]])await run(browser,w,h);}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
