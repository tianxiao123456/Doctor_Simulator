const assert=require('node:assert/strict');
const {launchClinicBrowser,createClinicContext,dismissStartupAnnouncement,settleAction}=require('../support/browser.cjs');
const {pathToFileURL}=require('node:url'); const path=require('node:path');
(async()=>{const browser=await launchClinicBrowser();try{
 for(const [width,height] of [[1366,768],[844,390],[390,844],[320,568]]){
  const mobile=width<1024;const context=await createClinicContext(browser,{viewport:{width,height},isMobile:mobile,hasTouch:mobile});
  const page=await context.newPage();let errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{await page.goto(pathToFileURL(path.resolve(__dirname,'../../index.html')).href);await dismissStartupAnnouncement(page);
  const click=async sel=>page.locator(sel).first()[mobile?'tap':'click']();
  await click('#btnCampaign');await click('[data-diff=easy]');await click('#btnDiffNext');
  await page.waitForSelector('[data-dept=dept67]');
  const buttons=await page.locator('[data-dept]').evaluateAll(rows=>rows.map(r=>({id:r.dataset.dept,top:r.getBoundingClientRect().top,bottom:r.getBoundingClientRect().bottom,width:r.getBoundingClientRect().width,glitch:r.classList.contains('dept-glitch')})));
  assert.equal(buttons.length,18);assert.equal(buttons[0].id,'dept67');assert(buttons[0].glitch);assert(buttons.slice(1).every(r=>r.top>=buttons[0].bottom-1&&!r.glitch));
  await click('[data-dept=dept67]');assert.equal(await page.locator('[data-dept=dept67]').getAttribute('aria-pressed'),'true');
  await click('#btnDeptNext');if(await page.locator('#btnTutorialDecline').isVisible())await click('#btnTutorialDecline');await click('#btnStartShift');await settleAction(page);
  await page.waitForSelector('#btnDoctor');
  const actual=await page.evaluate(()=>({department:snapshot.department,cases:snapshot.cases.filter(c=>c.department==='dept67').length,patients:snapshot.patients.map(p=>snapshot.cases[p.case].department)}));
  assert.equal(actual.department,'dept67');assert.equal(actual.cases,15);assert(actual.patients.length>0&&actual.patients.every(d=>d==='dept67'));assert.deepEqual(errors,[]);
  console.log('PASS',width,height,actual);
  }finally{await context.close()}
 }
 }finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
