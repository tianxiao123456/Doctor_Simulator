'use strict';
const assert = require('node:assert/strict');
const {test, before, after} = require('node:test');
const {launchClinicBrowser, openClinicPage, dismissStartupAnnouncement} = require('../support/browser.cjs');
const {SAVE_KEY} = require('../support/wasm.cjs');

let browser;
before(async () => { browser = await launchClinicBrowser(); });
after(async () => { await browser?.close(); });

async function openCase(viewport, dpr = 1) {
    const app = await openClinicPage({browser,contextOptions:{viewport,deviceScaleFactor:dpr}});
    const {page} = app;
    try {
        await app.actionAndWait({kind:'start',mode:'campaign',difficulty:'normal',department:'psychiatry',level:1});
        await page.evaluate(key => {
            // Seed the existing isolated save with a real catalogue patient and report.
            const save = JSON.parse(localStorage.getItem(key));
            const index = snapshot.cases.findIndex(c => c.id === 'ext_psychiatry_048d81d8');
            const c = snapshot.cases[index];
            const base = save.patients.find(p => p.status === 'active');
            const p = {...base,case:index,variant:0,slot:'op-01',status:'active',critical:false,
                unstable:false,stabilized:false,needs_admission:false,admitted:false,countdown:0,
                progression:0,deterioration:90,severity:1,diagnosis:'',correct:null,physical:false,
                interviewed:false,exams:c.exams.filter(e=>e.id==='panss'),drugs:[],devices:[],
                settled_drugs:[],settled_devices:[],drugs_confirmed:false,devices_confirmed:false,
                pending_exams:[],pending_referral:null,exam_returning:false,referral_returning:false,
                surgery_until:0,surgery_prep_until:0,surgery_preparing:false,surgery_id:'',ward_plan_due_at:0,outcome:''};
            localStorage.setItem(key,JSON.stringify({...save,tutorial:false,
                settings:{...save.settings,abbrevTipsEnabled:true,plainLabGuide:'auto'},patients:[p]}));
        }, SAVE_KEY);
        await page.reload();
        await dismissStartupAnnouncement(page);
        await app.clickAndSettle('#btnContinue');
        await page.waitForSelector('#btnDoctor');
        await app.clickAndSettle('[data-slot="op-01"]');
        if(viewport.width<1024)await page.waitForSelector('#leftNarrative.drawer-open');
        await page.waitForSelector('#btnReassessment');
        await page.evaluate(async()=>{
            await Promise.all(document.querySelector('#leftNarrative').getAnimations({subtree:true})
                .filter(a=>a.effect.getComputedTiming().endTime!==Infinity).map(a=>a.finished));
        });
        return app;
    }catch(e){await app.close();throw e;}
}

for (const width of [320,390,1280,1833]) test('transfer and reassessment fit the same row at '+width+'px', async () => {
    const app = await openCase({width,height:849});
    try {
        const {page} = app;
        const positions = await page.evaluate(() => {
            const box = s => {
                const e=document.querySelector(s),r=e.getBoundingClientRect();
                return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height,
                    scrollWidth:e.scrollWidth,clientWidth:e.clientWidth,scrollHeight:e.scrollHeight,
                    clientHeight:e.clientHeight,disabled:e.disabled};
            };
            return {care:box('#btnCareJump'),review:box('#btnReassessment'),grid:box('#patientActionButtons')};
        });
        const {care,review,grid}=positions;
        assert.ok(Math.abs(care.top-review.top)<=0.1,'care and reassessment rows differ: '+JSON.stringify(positions));
        assert.ok(Math.abs(care.width-review.width)<=0.1,'button widths differ');
        assert.ok(care.right<=review.left && care.left>=grid.left && review.right<=grid.right,'non-overlapping buttons inside grid');
        for(const btn of [care,review]){
            assert.equal(btn.disabled,false);
            assert.ok(btn.scrollWidth<=btn.clientWidth+1,'button label is clipped horizontally');
            assert.ok(btn.scrollHeight<=btn.clientHeight+1,'button label is clipped vertically');
        }
        const before=await app.readSave();
        for(const [id,panel,cancel] of [['#btnCareJump','.care-referral-panel','#careCancel'],
            ['#btnReassessment','.reassessment-panel','#reassessCancel']]){
            await app.clickAndSettle(id);
            assert.ok(await page.locator(panel).isVisible());
            await app.clickAndSettle(cancel);
        }
        assert.equal(await app.readSave(),before,'inspecting and cancelling actions must preserve saved clinical state');
    }finally{await app.close();}
});

test('changing viewport preserves the real PANSS result and its 2px text underline', async()=>{
    const app=await openCase({width:1833,height:849},1.5625);
    try{
        async function check(selector){
            const terms=await app.page.locator(selector+' .abbrev-tip').evaluateAll(all=>all.map(e=>{
                const s=getComputedStyle(e),r=e.getBoundingClientRect();
                return {text:e.textContent,style:s.textDecorationStyle,decoration:s.textDecorationLine,
                    offset:s.textUnderlineOffset,border:s.borderBottomWidth,minHeight:s.minHeight,height:r.height,lineHeight:parseFloat(s.lineHeight)};
            }));
            assert.ok(terms.some(e=>e.text==='PANSS'),'actual report has marked PANSS in '+selector);
            for(const term of terms){
                assert.deepEqual([term.decoration,term.style,term.offset,term.border,term.minHeight],
                    ['underline','dotted','2px','0px','0px'],selector+': '+term.text);
                assert.ok(term.height<=term.lineHeight+1,'inline word exceeds the inherited line height');
            }
        }
        const report='[role=tabpanel][data-kind=lab]';
        assert.equal(await app.page.locator('[role=tab] .abbrev-tip').count(),0,'closed overview must not display full results');
        await app.clickAndSettle('[role=tab][data-kind=lab],[role=tab][data-kind=imaging]');
        await check(report);
        await app.page.setViewportSize({width:1280,height:849});
        await app.clickAndSettle('[role=tab][data-kind=chart]');
        await app.clickAndSettle('[role=tab][data-kind=lab]');
        await check(report);
    }finally{await app.close();}
});
