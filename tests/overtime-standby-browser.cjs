// Actual shipped WebAssembly and UI, in isolated browser contexts only.
'use strict';
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const url = pathToFileURL(path.resolve(__dirname, '../index.html')).href;
const key = 'com.antares.clinic-in-session.web.demo-v1';
async function run(browser, width, height) {
    const touch = width < 1024;
    const ctx = await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,offline:true,reducedMotion:'reduce'});
    try {
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        const click = selector => page.locator(selector).first()[touch?'tap':'click']();
        const settle = () => page.evaluate(async () => { await sequence; });
        await page.goto(url);
        for (const s of ['#btnCampaign','[data-diff=normal]','#btnDiffNext','[data-dept=psychiatry]','#btnDeptNext','#btnTutorialDecline','#btnStartShift']) await click(s);
        await page.waitForSelector('#btnDoctor'); await settle();
        const template = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
        for (const minutes of [15,30,60]) {
            await page.evaluate(({key,template}) => {
                const p = template.patients.find(p=>p.status==='active');
                const ci = snapshot.cases.findIndex(c=>c.department==='psychiatry'&&c.canBecomeCritical);
                const patient = {...p,case:ci,variant:0,name:'抢救加班回归',slot:'wd-01',status:'active',critical:true,unstable:true,stabilized:false,countdown:200,progression:0,deterioration:1e6,spawn:1020,visit:1020,exams:[],pending_exams:[],pending_referral:null,surgery_until:0,ward_plan_due_at:0,exam_followthrough:false,referral_returning:false};
                localStorage.setItem(key,JSON.stringify({...template,phase:'game',now:1020,end:1020,next_arrival:0,critical_enabled:true,overtime:true,overtime_settled:false,exam_overtime:false,patients:[patient]}));
            },{key,template});
            await page.reload(); await click('#btnContinue'); await page.waitForSelector('#btnDoctor'); await settle();
            assert.equal(await page.evaluate(()=>snapshot.overtime),true);
            assert.equal(await page.evaluate(()=>snapshot.patients[0].countdown),200);
            if (touch) await click('#btnMobileMore');
            const button = page.locator('#btnStandby'+minutes);
            assert(await button.isEnabled(), `rescue overtime must permit ${minutes}m standby`);
            await click('#btnStandby'+minutes); await settle();
            const result = await page.evaluate(()=>({now:snapshot.now,phase:snapshot.phase,countdown:snapshot.patients[0].countdown,unstable:snapshot.stats.unstable_prognosis}));
            assert.equal(result.now, 1020+minutes);
            assert.equal(result.countdown,200-minutes);
            assert.equal(result.phase,minutes===60?'handoff':'game');
            assert.equal(result.unstable,minutes===60?1:0);
        }
        assert.deepEqual(errors,[]);
        console.log(`PASS ${width}x${height}: rescue overtime standby 15/30/60, countdown and cap`);
    } finally { await ctx.close(); }
}
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM});try{for(const [w,h] of [[1366,768],[390,844]])await run(browser,w,h);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
