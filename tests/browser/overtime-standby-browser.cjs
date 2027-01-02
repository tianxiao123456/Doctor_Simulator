const {enterSelectedShift,dismissStartupAnnouncement} = require('../support/browser.cjs');
// User-facing single smart wait button and actual shipped WASM, isolated saves.
'use strict';
const assert=require('node:assert/strict');
const {launchClinicBrowser,createClinicContext,settleAction} = require('../support/browser.cjs');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const url=pathToFileURL(path.resolve(__dirname,'../../index.html')).href;
const key='com.antares.clinic-in-session.web.demo-v1';
async function run(browser,width,height){
 const touch=width<1024;
 const ctx=await createClinicContext(browser,{viewport:{width,height},isMobile:touch,hasTouch:touch,offline:true,reducedMotion:'reduce'});
 try{
  const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const click=s=>page.locator(s).first()[touch?'tap':'click']();
  const settle=()=>settleAction(page);
  const wait=async()=>{if(touch)await click('#btnMobileMore'); const b=page.locator('#btnWait');await b.waitFor({state:'visible'});assert(await b.isEnabled());assert.equal((await b.textContent()).trim(),'等待');assert.equal(await page.locator('#btnStandby15,#btnStandby30,#btnStandby60').count(),0);await click('#btnWait');await settle();};
  await page.goto(url);await dismissStartupAnnouncement(page);for(const s of ['#btnCampaign','[data-diff=normal]','#btnDiffNext','[data-dept=psychiatry]'])await click(s);
        await enterSelectedShift(page, click);
  await page.waitForSelector('#btnDoctor');await settle();
  const template=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
  const seed=async mode=>{
   await page.evaluate(({key,template,mode})=>{
    const p=template.patients.find(p=>p.status==='active');const ci=snapshot.cases.findIndex(c=>c.department==='psychiatry'&&c.canBecomeCritical);
    const patient={...p,case:ci,variant:0,name:'等待事件回归',slot:'op-01',status:'active',critical:false,unstable:false,stabilized:false,countdown:0,progression:1e6,deterioration:1e6,spawn:480,visit:480,exams:[],pending_exams:[],exam_batch_done:[],exam_returning:false,pending_referral:null,surgery_until:0,ward_plan_due_at:0,exam_followthrough:false,referral_returning:false};
    let save={...template,phase:'game',now:480,end:1020,next_arrival:508,critical_enabled:true,overtime:false,overtime_settled:false,exam_overtime:false,patients:[{...patient,slot:'',status:'examining',pending_exams:[{id:'cbc',due_at:483},{id:'tsh',due_at:507}]}]};
    if(mode==='rescue')save={...save,now:1020,next_arrival:0,overtime:true,patients:[{...patient,slot:'wd-01',critical:true,unstable:true,countdown:200,spawn:1020,visit:1020}]};
    if(mode==='exam-overtime')save={...save,now:1020,next_arrival:0,exam_overtime:true,patients:[{...patient,slot:'',status:'examining',spawn:1018,visit:1018,exam_followthrough:true,pending_exams:[{id:'tsh',due_at:1041}]}]};
    localStorage.setItem(key,JSON.stringify(save));
   },{key,template,mode});
   await page.reload();await dismissStartupAnnouncement(page);await click('#btnContinue');await page.waitForSelector('#btnDoctor');await settle();
  };
  await seed('exam');await wait();let result=await page.evaluate(()=>({now:snapshot.now,p:snapshot.patients[0],length:snapshot.patients.length}));assert.equal(result.now,507);assert.equal(result.p.status,'active');assert.equal(result.p.exams.length,2);assert.equal(result.length,1);
  await wait();result=await page.evaluate(()=>({now:snapshot.now,length:snapshot.patients.length}));assert.equal(result.now,508);assert.equal(result.length,2);
  await seed('exam-overtime');await wait();result=await page.evaluate(()=>({now:snapshot.now,p:snapshot.patients[0],active:snapshot.exam_overtime}));assert.equal(result.now,1041);assert.equal(result.p.status,'active');assert(result.active);
  await seed('rescue');await wait();result=await page.evaluate(()=>({now:snapshot.now,phase:snapshot.phase,countdown:snapshot.patients[0].countdown,unstable:snapshot.stats.unstable_prognosis}));assert.equal(result.now,1080);assert.equal(result.countdown,140);assert.equal(result.phase,'handoff');assert.equal(result.unstable,1);
  assert.deepEqual(errors,[]);console.log(`PASS ${width}x${height}: single wait, final exam >15m, arrival, exam overtime and rescue cap`);
 }finally{await ctx.close()}
}
(async()=>{const browser=await launchClinicBrowser();try{for(const [w,h] of [[1366,768],[390,844]])await run(browser,w,h);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
