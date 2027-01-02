const {enterSelectedShift,dismissStartupAnnouncement} = require('../support/browser.cjs');
'use strict';
// Actual page controls in a new local isolated save; not an automated live game.
const assert=require('node:assert/strict');
const {launchClinicBrowser,createClinicContext,settleAction,clinicUrl}=require('../support/browser.cjs');
const {SAVE_KEY}=require('../support/wasm.cjs');
const onlyDesktop=process.argv.includes('--desktop');
async function run(browser,width,height){
    const touch=width<1024,context=await createClinicContext(browser,{
        viewport:{width,height},isMobile:touch,hasTouch:touch
    });
    const failures=[];
    try{
        const page=await context.newPage(),errors=[];
        page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000);
        const click=s=>page.locator(s).first()[touch?'tap':'click']();
        const settle=()=>settleAction(page);
        const readSave=()=>page.evaluate(k=>localStorage.getItem(k),SAVE_KEY);
        const state=()=>page.evaluate(()=>snapshot.patients[0]);
        const resume=async()=>{
            await page.reload();await dismissStartupAnnouncement(page);await click('#btnContinue');await page.waitForSelector('#btnDoctor');
            await click('[data-slot="wd-01"]');await page.waitForSelector('#btnSurgery');
            if(touch)await page.waitForSelector('#leftNarrative.drawer-open');
        };
        await page.goto(clinicUrl);await dismissStartupAnnouncement(page);assert.equal(await readSave(),null);
        for(const s of ['#btnCampaign','[data-diff=hard]','#btnDiffNext','[data-dept=general_surgery]'])await click(s);
        await enterSelectedShift(page, click);
        await page.waitForSelector('#btnDoctor');await settle();
        const template=JSON.parse(await readSave());
        const seed=async(id,props={})=>{
            const c=await page.evaluate(({k,id,props,template})=>{
                const index=snapshot.cases.findIndex(c=>c.id===id),c=snapshot.cases[index];
                const base=template.patients.find(p=>p.status==='active');
                const p={...base,case:index,variant:0,slot:'wd-01',status:'active',
                    critical:c.critical,stabilized:false,unstable:false,countdown:c.critical?45:0,
                    progression:1e6,deterioration:1e6,diagnosis:c.correctDiagnosisId,correct:true,
                    outcome:'',drugs:[],devices:[],settled_drugs:[],settled_devices:[],drugs_confirmed:false,devices_confirmed:false,
                    treatment_tier:'',settled_score:0,pending_exams:[],pending_referral:null,exam_returning:false,
                    referral_returning:false,surgery_until:0,surgery_prep_until:0,surgery_preparing:false,surgery_id:'',
                    ward_plan_due_at:0,...props};delete p.clinical_feedback;
                localStorage.setItem(k,JSON.stringify({...template,department:c.department,mode:'endless',next_arrival:0,
                    tutorial:false,critical_enabled:true,notices:[],notice_log:[],next_notice_id:0,
                    settings:{...template.settings,hintsEnabled:false},patients:[p]}));
                return c;
            },{k:SAVE_KEY,id,props,template});
            await resume();return c;
        };
        const cases=[
            ['surgery unavailable and offered routes',async()=>{
                await seed('ext_general_surgery_perianal_fistula',{stabilized:true,countdown:0,outcome:'improved'});
                const btn=page.locator('#btnSurgery');
                assert(await btn.isDisabled(),'no actual option must disable the button');
                assert.match(await btn.getAttribute('title'),/本病例未开放手术/);
                const initial=await readSave();
                // Even a stale/programmatic opener explains the unavailable choice.
                await page.evaluate(()=>openSurgeryModal(gameState.selectedPatientId));
                assert.match(await page.locator('.modal-panel').innerText(),/本病例未开放手术/);
                assert.equal(await readSave(),initial);
                await seed('gs_strangulated_obstruction_01');assert(await btn.isEnabled());
                await click('#btnSurgery');assert.equal(await page.locator('[data-surgery-id]').count(),3);
                await click('#surgeryCancel');

                // The real playtest's perforation case previously had no
                // procedure. Its newly approved supplemental plan must open
                // through the actual button and create a normal scheduled order.
                const c=await seed('ext_general_surgery_diverticulitis_perforation');
                assert.equal(c.surgeryPlan.supplemental,true);
                assert(await btn.isEnabled(),'approved procedure must not be disabled by the no-options fix');
                await click('#btnSurgery');
                const choices=await page.locator('[data-surgery-id]').evaluateAll(rows=>rows.map(row=>row.dataset.surgeryId).sort());
                assert.deepEqual(choices,[c.surgeryPlan.correctId,...c.surgeryPlan.decoyIds].sort());
                await click('[data-surgery-id="'+c.surgeryPlan.correctId+'"]');
                assert(await page.locator('#surgeryConfirm').isEnabled());
                await click('#surgeryConfirm');await settle();
                const scheduled=await state();
                assert.equal(scheduled.surgery_id,c.surgeryPlan.correctId);
                assert(scheduled.surgery_until>await page.evaluate(()=>snapshot.now),'booking must schedule a real future completion');
            }],
            ['device empty selection and legal device route',async()=>{
                const c=await seed('ext_general_surgery_gastric_perforation');
                await click('#btnDevice');const confirm=page.locator('#devConfirm');
                assert(await confirm.isDisabled(),'initial empty set must be disabled');
                assert.match(await confirm.innerText(),/请选择仪器/);
                const saved=await readSave();
                const pick='[data-device-choice="'+c.correctDeviceIds[0]+'"]';
                await click(pick);assert(await confirm.isEnabled());
                await click(pick);assert(await confirm.isDisabled(),'deselecting last item must disable');
                // Native disabled controls can't be clicked; direct event still must not submit empty.
                await confirm.evaluate(el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true})));
                await settle();assert.equal(await readSave(),saved);
                await click(pick);await click('#devConfirm');await settle();
                assert.equal((await state()).treatment_tier,'monitoring');
            }],
            ['care prerequisites are shown before committing and unlock after real device use',async()=>{
                const c=await seed('ext_general_surgery_gastric_perforation');
                await click('#btnCareJump');
                const gate=page.locator('[data-care-requirements]');
                assert(await gate.isVisible(),'missing prerequisites must be shown before submitting');
                assert.match(await gate.innerText(),/床旁监护与支持/);
                const choice='#careForm input[value="'+c.carePlan.find(o=>o.correct).id+'"]';
                await click(choice);assert(await page.locator('#careConfirm').isDisabled());
                const saved=await readSave();
                await page.locator('#careForm').evaluate(el=>el.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
                await settle();assert.equal(await readSave(),saved);
                await click('#careCancel');await click('#btnDevice');
                for(const id of c.correctDeviceIds) await click('[data-device-choice="'+id+'"]');
                await click('#devConfirm');await settle();
                assert((await state()).stabilized);
                await click('#btnCareJump');assert.equal(await gate.count(),0);
                assert.equal(await page.locator('[data-care-deadline-risk]').count(),0);
                await click(choice);assert(await page.locator('#careConfirm').isEnabled());
                const now=await page.evaluate(()=>snapshot.now);
                await click('#careConfirm');await settle();
                assert.equal((await state()).status,'referring');assert.equal(await page.evaluate(()=>snapshot.now),now);
            }],
            ['short critical transfer warning is advisory; no false stable/normal warning',async()=>{
                const id='ext_general_surgery_mesenteric_venous';
                for(const [props,warn] of [
                    [{critical:true,countdown:15},true],
                    [{critical:true,countdown:16},false],
                    [{critical:true,countdown:0,stabilized:true},false],
                    [{critical:false,countdown:0},false]
                ]){
                    const c=await seed(id,props);
                    await click('#btnCareJump');
                    const warning=page.locator('[data-care-deadline-risk]');
                    assert.equal(await warning.count(),warn?1:0);
                    if(warn){assert(await warning.isVisible());assert.match(await warning.innerText(),/风险.*15.*15/);}
                    await click('#careForm input[value="'+c.carePlan.find(o=>o.correct).id+'"]');
                    assert(await page.locator('#careConfirm').isEnabled(),'risk must not prohibit a legal transfer');
                    if(warn){
                        const now=await page.evaluate(()=>snapshot.now);
                        await click('#careConfirm');await settle();
                        assert.equal((await state()).status,'referring');
                        assert.equal(await page.evaluate(()=>snapshot.now),now);
                    }else await click('#careCancel');
                }
            }],
            ['critical flag remains historical while workbench badge distinguishes stabilized',async()=>{
                await seed('gs_strangulated_obstruction_01',{critical:true,countdown:45});
                assert.equal(await page.locator('.narrative-meta .pill-critical').innerText(),'危重');
                await seed('gs_strangulated_obstruction_01',{critical:true,countdown:0,stabilized:true});
                assert.equal(await page.locator('.narrative-meta .pill-critical').count(),0);
                assert.match(await page.locator('.narrative-meta .pill-stable').innerText(),/已稳定/);
                assert((await state()).critical,'display change must not clear the critical state');
            }]
        ];
        for(const [name,fn] of cases){
            try{await fn();console.log('PASS',width,height,name);}
            catch(error){console.error('FAIL',width,height,name,error.message);failures.push(name);}
        }
        assert.deepEqual(errors,[],'no browser pageerror');
        assert.deepEqual(failures,[],'all UI contracts must pass');
    }finally{await context.close();}
}
(async()=>{
    const b=await launchClinicBrowser();
    try{for(const [w,h] of onlyDesktop?[[1366,768]]:[[1366,768],[390,844],[320,568]]) await run(b,w,h);}
    finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
