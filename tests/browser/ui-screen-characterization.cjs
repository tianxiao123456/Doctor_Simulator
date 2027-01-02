// Real-page, deterministic screen boundary characterization. Use --json <path>
// before an extraction and --compare <path> afterwards to assert canonical DOM,
// visible controls, and persisted engine state under the same four viewports.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const crypto=require('node:crypto');
const {launchClinicBrowser,openClinicPage,settleAction}=require('../support/browser.cjs');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const url=pathToFileURL(path.resolve(__dirname,'../../index.html')).href;
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');

async function characterize(browser,width,height){
    const touch=width<1024, rows=[], errors=[];
    const clinic=await openClinicPage({browser,url,contextOptions:{
        viewport:{width,height},isMobile:touch,hasTouch:touch,reducedMotion:'reduce'
    },fixture:async page=>{
        page.on('pageerror',e=>errors.push(e.message));
        page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
        await page.addInitScript(()=>{
        // WASM scenarios are repeatable; deterministic UI randomness is not
        // shared with the engine random stream.
        Object.defineProperty(crypto,'getRandomValues',{value:array=>{array.fill(21);return array;}});
        let seed=0x2e91343a;
        Math.random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;};
        });
    }});
    const {page}=clinic;
    page.setDefaultTimeout(20000);
    async function click(selector){
        const target=page.locator(selector).first();
        await target[touch?'tap':'click']();
        await settleAction(page);
    }
    async function capture(label){
        await page.evaluate(async()=>{await sequence;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
        if(process.env.DOCTOR_FOLDER_SCREENS) await page.screenshot({path:path.join(process.env.DOCTOR_FOLDER_SCREENS,width+'x'+height+'-'+label+'.png')});
        const record=await page.evaluate(()=>{
            const clean=s=>s.replace(/notif_\d+_[\d.]+/g,'notif_<id>');
            function dom(node){
                if (node.nodeType===Node.TEXT_NODE) return node.textContent.replace(/\s+/g,' ').trim() || null;
                if (node.nodeType!==Node.ELEMENT_NODE) return null;
                const attrs=Array.from(node.attributes).map(a=>[a.name,clean(a.value)]).sort(([a],[b])=>a.localeCompare(b));
                // Notification cards have wall-clock animation styles; capture
                // their content, identity-normalized attributes and accessibility
                // without frame-dependent transforms.
                if (node.classList.contains('notification-card')){
                    const i=attrs.findIndex(([k])=>k==='style');if(i>=0)attrs.splice(i,1);
                }
                const children=Array.from(node.childNodes,dom).filter(v=>v!==null);
                return [node.tagName,attrs,children];
            }
            const ids=['screenContainer','modalContainer','tutorialLayer'];
            const tree=ids.map(id=>[id,dom(document.getElementById(id)||document.createElement('span'))]);
            const focus=document.activeElement;
            const controls=Array.from(document.querySelectorAll('#screenContainer button[id],#modalContainer button[id],#tutorialLayer button[id]')).map(el=>{
                const rect=el.getBoundingClientRect();
                return [el.id,el.disabled,el.getAttribute('aria-pressed'),el.getAttribute('aria-expanded'),!!(rect.width&&rect.height)];
            });
            const key='com.antares.clinic-in-session.web.demo-v1';
            return {tree, controls, focus:focus?.id||focus?.dataset?.dept||focus?.tagName,
                screen:gameState.screen,phase:snapshot.phase,now:snapshot.now,
                selected:gameState.selectedPatientId, save:localStorage.getItem(key),
                queue:[...document.querySelectorAll('#examiningPatientList li,#referringPatientList li')].map(el=>el.textContent.trim()),
                slots:[...document.querySelectorAll('.slot-cell')].map(el=>[el.dataset.slot,el.classList.contains('empty-slot'),el.textContent.replace(/\s+/g,' ').trim()])};
        });
        rows.push({label,...record,treeHash:hash(JSON.stringify(record.tree)),saveHash:hash(record.save||'')});
    }
    async function moreIfNeeded(){
        if(!await page.locator('#btnWait').isVisible()) await click('#btnMobileMore');
        await page.waitForSelector('#btnWait:visible');
    }
    async function closeDrawer(){
        if(touch&&await page.locator('#leftNarrative.drawer-open').count()){
            await click('#btnCloseDrawer');
            await page.waitForFunction(()=>!document.querySelector('#leftNarrative:is(.drawer-open,.drawer-entering)'));
        }
    }
    try{
        await capture('home');
        await click('#btnCampaign');await capture('difficulty');
        await click('[data-diff=normal]');await click('#btnDiffNext');await capture('departments');
        const selectedBefore=await page.evaluate(()=>gameState.department);
        await page.keyboard.press('ArrowRight');
        const focused=await page.evaluate(()=>document.activeElement.dataset.dept);
        assert(focused);
        await page.keyboard.press('Enter');
        assert.equal(await page.evaluate(()=>gameState.department),focused);
        await capture('department-keyboard');
        assert.notEqual(selectedBefore,undefined);
        // Enter confirms the focused department; the first-time tutorial
        // prompt therefore may already be open. Return to the department
        // chooser via its public Back action before selecting psychiatry.
        if(await page.locator('#btnTutorialDecline').count()) await click('#btnTutorialDecline');
        if(await page.locator('#btnBriefBack').count()) await click('#btnBriefBack');
        await click('[data-dept=psychiatry]');if(!touch) await click('#btnDeptNext');
        if(await page.locator('#btnTutorialDecline').count()) await click('#btnTutorialDecline');
        await capture('briefing');
        await click('#btnStartShift');
        if(await page.locator('#btnTutorialDecline').isVisible()) await click('#btnTutorialDecline');
        await page.waitForSelector('#btnDoctor');await capture('idle-hud');
        assert.equal(await page.locator('.slot-cell').count(),await page.evaluate(()=>snapshot.outpatientCapacity+6));
        await click('.slot-cell:not(.empty-slot)');if(touch)await page.waitForSelector('#leftNarrative.drawer-open');
        await capture('patient-chart');
        await click('[role=tab][data-kind=history]');await capture('history-folder');await click('[role=tab][data-kind=chart]');await closeDrawer();
        await click('#btnHudSettings');await capture('settings-display');
        await click('[data-settings-tab=general]');await capture('settings-general');
        await click('#settingsClose');
        await click('#btnHudHelp');await capture('tutorial-first');
        await click('#btnTutorialJumpScore');await capture('tutorial-scores');await click('#btnTutorialNext');
        await click('.slot-cell:not(.empty-slot)');if(touch)await page.waitForSelector('#leftNarrative.drawer-open');
        await click('#btnExam');await capture('exam-modal');
        await click('[data-exam-id]:enabled');await click('#examConfirm');
        await page.waitForSelector('#examiningPatientList [data-examining-patient]');await capture('exam-queue');
        await closeDrawer();
        await click('#btnHudMsgbox');await capture('notice-box');await click('#msgboxClose');
        await moreIfNeeded();await click('#btnWait');await capture('wait-result');
        await closeDrawer();
        await moreIfNeeded();await click('#btnMenuLeave');await capture('leave-modal');
        const leave=page.getByRole('button',{name:'提前离岗',exact:true});await leave[touch?'tap':'click']();await settleAction(page);
        await page.waitForSelector('#btnShiftReview');await capture('handoff');
        await click('#btnShiftReview');await capture('shift-review');
        await click('#btnReviewBack');await capture('handoff-return');
        assert.deepEqual(errors,[]);
        return {width,height,rows};
    }finally{await clinic.close()}
}

(async()=>{
    const browser=await launchClinicBrowser();
    try{
        const result=[];
        const single=process.argv.indexOf('--viewport');
        const sizes=[[1366,768],[390,844],[320,568],[844,390]].filter(([w,h])=>single<0||`${w}x${h}`===process.argv[single+1]);
        assert(sizes.length,'Unknown viewport');
        for(const [w,h] of sizes){
            const value=await characterize(browser,w,h);result.push(value);
            console.log(`UI screen characterization ${w}×${h}: ${value.rows.length} canonical screens`);
        }
        const output=process.argv.indexOf('--json'),compare=process.argv.indexOf('--compare');
        if(output>=0)fs.writeFileSync(process.argv[output+1],JSON.stringify(result,null,2));
        if(compare>=0){
            const expected=JSON.parse(fs.readFileSync(process.argv[compare+1],'utf8')).filter(row=>sizes.some(([w,h])=>row.width===w&&row.height===h));
            assert.equal(result.length,expected.length);
            for(let i=0;i<result.length;i++){
                assert.equal(result[i].width,expected[i].width);assert.equal(result[i].height,expected[i].height);
                assert.equal(result[i].rows.length,expected[i].rows.length);
                for(let j=0;j<result[i].rows.length;j++){
                    const got=result[i].rows[j],want=expected[i].rows[j],label=`${result[i].width}×${result[i].height}:${got.label}`;
                    for(const key of Object.keys(want)){
                        if(key==='tree'||key==='save')continue; // compared via canonical SHA-256
                        assert.deepEqual(got[key],want[key],`${label}: ${key}`);
                    }
                }
            }
            console.log(`All ${result.reduce((sum,row)=>sum+row.rows.length,0)} canonical screen states match the baseline`);
        }
    }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
