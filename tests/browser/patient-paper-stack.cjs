'use strict';
// Real returned WASM records in disposable, offline Chromium profiles.
const assert=require('node:assert/strict');
const {test,before,after}=require('node:test');
const {join}=require('node:path');
const {launchClinicBrowser,openClinicPage}=require('../support/browser.cjs');
const {SAVE_KEY,createWasmHarness}=require('../support/wasm.cjs');
let browser;
const fixtures=new Map(), TAB='#patientFolderTabsHost [role=tab]',PANEL='#patientPaperHost .patient-folder-panel[role=tabpanel]';
const tab=k=>TAB+'[data-kind="'+k+'"]';
function fixture(id){
    if(fixtures.has(id))return fixtures.get(id);
    const e=createWasmHarness({seed:42}),cases=e.view().cases;
    for(let attempt=0;attempt<120;attempt++){
        const v=e.act({kind:'start',mode:'endless',department:'dept67',difficulty:'easy',level:1});
        const i=v.patients.findIndex(p=>cases[p.case].id===id && p.status==='active' && (id!=='dept67_matou'||p.slot.startsWith('wd-')));
        if(i>=0){const r={save:e.saved,i,slot:v.patients[i].slot,c:cases[v.patients[i].case]};fixtures.set(id,r);return r;}
    }
    throw Error('No seed for '+id);
}
before(async()=>{browser=await launchClinicBrowser();});
after(async()=>{await browser?.close();});
async function openCase(width,height,{motion='reduce',id='dept67_matou',reports=true,zoom=1}={}){
    const r=fixture(id),d=JSON.parse(r.save),p=d.patients[r.i];
    p.exams=reports?r.c.exams.filter(e=>['cbc','ct'].includes(e.id)):[];
    d.tutorial=false;d.settings={...d.settings,reduceMotion:false,hintsEnabled:true,plainLabGuide:'auto',fontScale:Math.round(zoom*100)};
    const touch=width<1024;
    const a=await openClinicPage({browser,contextOptions:{viewport:{width,height},reducedMotion:motion,isMobile:touch,hasTouch:touch},
        fixture:page=>page.addInitScript(({key,save})=>{if(!localStorage.getItem(key))localStorage.setItem(key,save);},{key:SAVE_KEY,save:JSON.stringify(d)})});
    try{
        a.page.setDefaultTimeout(7000);a.errors=[];a.page.on('pageerror',e=>a.errors.push(e.message));a.r=r;

        await a.clickAndSettle('#btnContinue');await a.clickAndSettle('[data-slot="'+r.slot+'"]');
        await a.page.locator(tab('chart')).waitFor(); await settlePresentation(a.page);return a;
    }catch(e){await a.close();throw e;}
}
async function settlePresentation(page){
    await page.evaluate(async()=>{const h=document.querySelector('#leftNarrative');
        await Promise.allSettled((h?.getAnimations({subtree:true})||[]).filter(a=>a.effect?.getComputedTiming().endTime<1500).map(a=>a.finished));
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
}
async function shot(page,name){
    if(process.env.DOCTOR_PAPER_SHOTS)await page.screenshot({path:join(process.env.DOCTOR_PAPER_SHOTS,name+'.png')});
}
async function selected(page,k){
    await page.waitForFunction(()=>document.querySelector('#fullChartBody')?.dataset.busy==='false');
    await page.locator(PANEL+'[data-kind="'+k+'"]').waitFor();
    assert.equal(await page.locator(PANEL).count(),1,'one reading pane');
    assert.equal(await page.locator(TAB+'[aria-selected=true]').count(),1,'one current tab');
    assert.equal(await page.locator(tab(k)).getAttribute('aria-selected'),'true');
    const rel=await page.locator(tab(k)).evaluate(e=>({controls:e.getAttribute('aria-controls'),panel:document.querySelector('#patientPaperHost .patient-folder-panel[role=tabpanel]')?.id}));
    assert(rel.controls && rel.controls===rel.panel,'ARIA control relationship '+JSON.stringify(rel));
}
async function hit(e){
    return e.evaluate(b=>{const r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
        return {hit:b.contains(document.elementFromPoint(x,y)),w:r.width,h:r.height,x,y,text:b.textContent.trim(),
            over:(()=>{const label=b.querySelector('.folder-tab-label');if(!label)return false;const range=document.createRange();range.selectNodeContents(label);const t=range.getBoundingClientRect();return t.left<r.left-1||t.right>r.right+1||t.top<r.top-1||t.bottom>r.bottom+1;})(),el:document.elementFromPoint(x,y)?.id};});
}
async function contrast(el) {
    return el.evaluate(b=>{
        const label=b.querySelector('.folder-tab-label'),style=getComputedStyle(label);
        const bg=style.backgroundColor==='rgba(0, 0, 0, 0)'?getComputedStyle(b,'::after').backgroundColor:style.backgroundColor;
        const lum=v=>v.match(/[\d.]+/g).slice(0,3).map(n=>Number(n)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((acc,x,i)=>acc+x*[.2126,.7152,.0722][i],0);
        const light=lum(bg),dark=lum(style.color);
        return (+Math.max(light,dark)+.05)/(Math.min(light,dark)+.05);
    });
}
async function openDock(page) {
    const handle=page.locator('#patientWorkbenchHandle');
    if(await page.locator('#patientWorkbench').getAttribute('data-dock-state')==='collapsed'){
        await handle.click();await settlePresentation(page);
    }
}
async function initialReadingArea(page) {
    const report=await page.locator(PANEL).evaluate(panel=>{
        function visibleRows(el) {
            if(!el)return [];
            const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),ys=[];
            while(walker.nextNode()){
                const text=walker.currentNode,parent=text.parentElement;
                if(!text.textContent.trim()||!parent)continue;
                const range=document.createRange();range.selectNodeContents(text);
                for(const r of range.getClientRects()){
                    if(r.width<2||r.height<2)continue;
                    const cx=(r.left+r.right)/2,cy=(r.top+r.bottom)/2;
                    if(parent.contains(document.elementFromPoint(cx,r.top+2)) && parent.contains(document.elementFromPoint(cx,r.bottom-2)) && !ys.some(v=>Math.abs(v-cy)<3))ys.push(cy);
                }
                if(ys.length>=2)break;
            }
            return ys;
        }
        const rows=panel.dataset.kind==='chart'?visibleRows(panel.querySelector('.folder-quote p')||panel.querySelector('.paper-entry')):visibleRows(panel.querySelector('.paper-results dd,.paper-results td'));
        return {heading:visibleRows(panel.querySelector('.folder-page-head h3')).length, rows:rows.length,kind:panel.dataset.kind,
            height:document.querySelector('#narrativeScroll').getBoundingClientRect().height};
    });
    assert(report.heading&&report.rows>=2,'heading and at least two content lines must be visible before scrolling: '+JSON.stringify(report));
}
async function noOverlay(page){
    assert.equal(await page.locator('#modalBackdrop:visible,.modal-backdrop:visible').count(),0);
    assert.equal(await page.locator('#btnFullChart,#btnDesktopFullChart,#patientExamResults,#fullChartClose,.paper-desk').count(),0,'old duplicated launcher or stack remains');
}
for(const [w,h] of [[320,568],[390,844],[844,390],[1024,768],[1280,800],[1833,849]]){
    test('real patient folder: target geometry, all released documents and read-only operation '+w+'x'+h,async()=>{
        const a=await openCase(w,h),{page,r}=a,touch=w<1024;
        try{
            await selected(page,'chart');await noOverlay(page);await initialReadingArea(page);
            const instant=await page.locator(tab('history')).evaluate(b=>{
                b.click();return {busy:document.querySelector('#fullChartBody').dataset.busy,kind:document.querySelector('#fullChartBody .patient-folder-panel').dataset.kind};
            });
            assert.deepEqual(instant,{busy:'false',kind:'history'},'reduced motion must be immediate');
            await page.locator(tab('chart')).click();await selected(page,'chart');
            const before=await a.readSave(),dims=await page.evaluate(()=>({vw:innerWidth,scroll:document.documentElement.scrollWidth,origin:[scrollX,scrollY]}));
            assert(dims.scroll<=dims.vw+1,'page overflows horizontally');
            const tabs=page.locator(TAB),keys=await tabs.evaluateAll(xs=>xs.map(e=>e.dataset.kind));
            assert.deepEqual(new Set(keys),new Set(['lab','imaging','history','chart']));
            assert.equal(await page.locator('#patientWorkbench #clinicalHintBanner').count(),1);
            assert.equal(await page.locator('#narrativeScroll #clinicalHintBanner,#carePrerequisiteStatus:visible').count(),0);
            await shot(page,'folder-'+w+'x'+h);
            await openDock(page);
            const allTargets=['#btnExam','#btnPhysicalExam','#btnInterview','#btnDischarge'];
            const geom=await page.evaluate(ids=>ids.map(id=>{const el=document.querySelector(id),r=el.getBoundingClientRect();
                return {within:!!el.closest('#patientActionButtons'),w:r.width,h:r.height,cut:el.scrollWidth>el.clientWidth+1};}),allTargets);
            for(const g of geom){assert(g.within&&!g.cut,'workbench button clipped or misplaced '+JSON.stringify(geom));assert(Math.abs(g.w-geom[0].w)<2&&Math.abs(g.h-geom[0].h)<2,'inconsistent clinical grid footprints '+JSON.stringify(geom));}
            for(const k of keys){
                const btn=page.locator(tab(k));await btn.scrollIntoViewIfNeeded();const t=await hit(btn);
                assert(t.hit&&!t.over,'folder blocked/clipped '+k+' '+JSON.stringify(t));
                assert(await contrast(btn)>=4.5,'low tab contrast: '+k);
                if(touch)assert(t.w>=43.5&&t.h>=43.5,'short of 44 px touch target: '+JSON.stringify(t));
                await btn[touch?'tap':'click']();await selected(page,k);await noOverlay(page);
                const content=await page.locator(PANEL).innerText();
                if(k==='lab')assert.match(content,/血常规|CBC/i);if(k==='imaging')assert.match(content,/CT|断层/);
                for(const ex of r.c.exams.filter(e=>!['ct','cbc'].includes(e.id)))if(ex.result?.length>20)assert(!content.includes(ex.result),'unreturned '+ex.id);
                const selectedHit=await hit(btn);assert(selectedHit.hit,'selection auto-scrolls its tab out of reach');
            }
            await page.locator(tab('chart')).click();await selected(page,'chart');
            const panel=page.locator(PANEL);const tail=panel.locator('p,dd,td,li').last();
            assert(await tail.count(),'actual full chart contains readable text');
            await tail.scrollIntoViewIfNeeded();
            const line=await tail.evaluate(e=>{const r=e.getClientRects()[0],s=getComputedStyle(e);return {height:r?.height,line:parseFloat(s.lineHeight),size:parseFloat(s.fontSize),clip:e.scrollWidth>e.clientWidth+1};});
            assert(line.height>0&&!line.clip&&line.size>=13,'illegible record tail: '+JSON.stringify(line));
            assert(line.line>=line.size*1.3,'clinical body line height: '+JSON.stringify(line));
            assert.deepEqual(await page.evaluate(()=>[scrollX,scrollY]),dims.origin,'record scroll moved the whole game');
            await openDock(page);
            for(const b of await page.locator('#patientActionButtons button:enabled').all()){
                if(!await b.isVisible())continue;
                await b.scrollIntoViewIfNeeded();await b.click({trial:true});
                const target=await hit(b);assert(target.hit,'clinical action blocked: '+JSON.stringify(target));
                if(touch)assert(target.h>=43.5&&target.w>=43.5,'clinical action under 44px: '+JSON.stringify(target));
            }
            await a.clickAndSettle('#btnCareJump');assert(await page.locator('.care-referral-panel [data-care-requirements]').isVisible());
            await a.clickAndSettle('#careCancel');await selected(page,'chart');
            assert.equal(await a.readSave(),before,'reading must not advance clinical time, change score or save');
            assert.deepEqual(a.errors,[]);
        }finally{await a.close();}
    });
}
test('rapid selection, keyboard routing, patient identity and same-patient repaint',async()=>{
    const a=await openCase(1280,800,{motion:'no-preference'}),{page,r}=a;
    try{
        const before=await a.readSave();
        // Inspect real rendered animation frames, not just data attributes: the old leaf
        // must actually move and rotate before the selected document changes.
        const frames=await page.locator(tab('lab')).evaluate(target=>new Promise(resolve=>{
            const drawer=document.querySelector('#fullChartBody'),tabs=document.querySelector('#patientFolderTabsHost'),sample=[];
            const start=performance.now();let collided=false;
            function tick(){
                const phase=drawer.dataset.phase,leaf=drawer.querySelector('.patient-folder-panel'),
                    flying=phase==='lift'?drawer.querySelector('.folder-transit-sheet'):leaf,
                    s=getComputedStyle(flying),m=new DOMMatrixReadOnly(s.transform==='none'?undefined:s.transform),
                    a=flying.getAnimations().find(x=>x.effect.getKeyframes().some(f=>f.transform));
                sample.push({phase,kind:leaf.dataset.kind,flying:flying.dataset.kind,hidden:flying.inert&&flying.getAttribute('aria-hidden')==='true',t:performance.now()-start,
                    x:m.m41,rot:Math.atan2(m.m12,m.m11),shadow:s.boxShadow,
                    duration:a?.effect.getTiming().duration,ease:a?.effect.getTiming().easing,
                    selected:tabs.querySelector('[aria-selected=true]').dataset.kind,
                    active:drawer.querySelectorAll('.patient-folder-panel').length});
                if(phase==='lift'&&!collided&&sample.at(-1).x>6){collided=true;tabs.querySelector('[data-kind=history]').click();}
                if((sample.length>1&&phase==='idle')||performance.now()-start>2200)resolve(sample);
                else requestAnimationFrame(tick);
            }
            target.click();tick();
        }));
        const lift=frames.filter(f=>f.phase==='lift'),land=frames.filter(f=>f.phase==='land');
        assert(lift.length&&land.length,'two visible animation phases');
        assert(lift.every(f=>f.kind==='chart'&&f.selected==='chart'&&f.flying==='lab'&&f.hidden)&&land.every(f=>f.kind==='lab'&&f.selected==='lab'&&f.flying==='lab'));
        assert(lift.some(f=>f.x>12&&Math.abs(f.rot)>.008)&&land.some(f=>f.x>12&&Math.abs(f.rot)>.008),'active paper must move and rotate in both phases');
        assert(new Set(frames.map(f=>f.shadow)).size>2,'shadow changes with paper height');
        assert(frames.every(f=>f.active===1),'duplicate foreground leaf');
        const d=Number(lift.find(f=>f.duration)?.duration)+Number(land.find(f=>f.duration)?.duration);
        assert(d>=550&&d<=650&&lift[0].duration/d>=.40&&lift[0].duration/d<=.50,'600ms, 45/55 split: '+d);
        assert(lift.some(f=>f.ease.includes('cubic-bezier'))&&land.some(f=>f.ease.includes('cubic-bezier')));
        assert.equal(frames.at(-1).phase,'idle');assert.equal(frames.at(-1).kind,'lab');
        await page.locator(tab('chart')).click();await selected(page,'chart');
        await page.locator(tab('chart')).focus(); await page.keyboard.press('End');
        const last=await page.locator(TAB).last().getAttribute('data-kind');await selected(page,last);
        await page.keyboard.press('Home');const first=await page.locator(TAB).first().getAttribute('data-kind');await selected(page,first);
        await page.keyboard.press('ArrowRight');const second=await page.locator(TAB).nth(1).getAttribute('data-kind');await selected(page,second);
        await page.keyboard.press('ArrowLeft');await selected(page,first);
        await page.evaluate(t=>{for(let i=0;i<24;i++)document.querySelector(t+'[data-kind='+(i%2?'lab':'history')+']').click();},TAB);
        await selected(page,'history');await page.locator(tab('imaging')).click();await selected(page,'imaging');
        await page.evaluate(()=>renderHUD());await selected(page,'imaging');assert.equal(await a.readSave(),before);
        // A chart refresh mid-flight must preserve the intended page, clean the detached
        // transition, and leave the other occupants' records unaffected.
        await page.evaluate(t=>{document.querySelector(t+'[data-kind=history]').click();renderHUD();},TAB);
        await selected(page,'history');
        const next=await page.evaluate(slot=>gameState.patients.find(e=>e.slotKey!==slot&&e.status==='active')?.slotKey,r.slot);
        assert(next,'needs a second active patient');
        await page.locator(tab('imaging')).click();
        await page.waitForFunction(()=>document.querySelector('#fullChartBody')?.dataset.phase==='lift');
        await a.clickAndSettle('[data-slot="'+next+'"]');await selected(page,'chart');
        // Let the detached animation's original deadline expire.
        await page.waitForTimeout(650);await selected(page,'chart');
        assert.equal(await page.locator('.folder-transit-sheet').count(),0);
        assert.equal(await page.locator(tab('lab')+','+tab('imaging')).count(),0,'other patient inherited returned reports');assert.deepEqual(a.errors,[]);
    }finally{await a.close();}
});
test('unearned clinical evidence withheld; bedside observations activate once and are not repeated',async()=>{
    const a=await openCase(390,844),{page,r}=a;
    try{
        assert.equal(await page.locator(tab('vitals')).count(),0);
        assert.equal(r.c.formalChart.physicalExam,r.c.physicalExam);
        const physical=r.c.physicalExam.slice(75,145),interview=r.c.interview.text.slice(-42);
        const txt=await page.locator(PANEL).textContent();assert(!txt.includes(physical)&&!txt.includes(interview));
        for(const id of ['#btnPhysicalExam','#btnInterview'])await a.clickAndSettle(id);
        const before=await a.readSave(),p=JSON.parse(before).patients[r.i];assert(p.physical&&p.interviewed);
        assert.equal(await page.locator(TAB).count(),5);await page.locator(tab('vitals')).tap();await selected(page,'vitals');
        const text=await page.locator(PANEL).innerText();assert(text.includes(physical)&&text.includes(interview));await shot(page,'folder-five-390');
        assert.equal(await a.readSave(),before);assert.deepEqual(a.errors,[]);
    }finally{await a.close();}
});
test('genuine long 67科 narrative fits small viewport; no fictional report and no horizontal page overflow',async()=>{
    const a=await openCase(390,844,{reports:false,id:'dept67_tomori'}),{page,r}=a;
    try{
        assert.equal(await page.locator(tab('lab')+','+tab('imaging')+','+tab('vitals')).count(),0);
        for(const ex of r.c.exams)if(ex.result?.length>20)assert(!(await page.locator(PANEL).innerText()).includes(ex.result));
        assert(!(await page.locator(PANEL).innerText()).includes('WBC 16.4'));
        await shot(page,'folder-long-tomori-390');
        await page.setViewportSize({width:320,height:568});
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        await page.locator(tab('history')).tap();await selected(page,'history');
        await shot(page,'folder-long-tomori-320');assert.deepEqual(a.errors,[]);
    }finally{await a.close();}
});
for (const [w,h] of [[1280,800],[1024,768]]) test('125% desktop content zoom: selected tab and result text stay readable '+w+'x'+h,async()=>{
    const a=await openCase(w,h,{zoom:1.25}),{page}=a;
    try{
        await selected(page,'chart');await initialReadingArea(page);
        await page.locator(tab('imaging')).click();await selected(page,'imaging');await settlePresentation(page);await initialReadingArea(page);const p=await hit(page.locator(tab('imaging')));
        assert.equal(await page.evaluate(()=>+getComputedStyle(document.documentElement).zoom),1.25);
        assert(p.hit&&!p.over);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        await shot(page,'folder-125pct-'+w);
        await openDock(page);
        for(const b of await page.locator('#patientActionButtons button:enabled').all()){
            if(!await b.isVisible())continue;await b.scrollIntoViewIfNeeded();await b.click({trial:true});
            assert((await hit(b)).hit,'workbench action blocked at 125%');
        }
        assert.deepEqual(a.errors,[]);
    }finally{await a.close();}
});

for(const [w,h] of [[390,844],[1280,800]]) test('whole patient page, apex promotion and real re-stacking: chart to bedside '+w+'x'+h,async()=>{
    const a=await openCase(w,h,{motion:'no-preference'}),{page}=a;
    try{
        await a.clickAndSettle('#btnPhysicalExam');await selected(page,'chart');await settlePresentation(page);
        const before=await a.readSave();
        const proof=await page.evaluate(async()=>{
            const deck=document.querySelector('#fullChartBody'),rail=document.querySelector('#patientFolderTabsHost'),
                hud=document.querySelector('.game-header'),work=document.querySelector('#patientWorkbench'),
                scroller=document.querySelector('#narrativeScroll'),tab=rail.querySelector('[data-kind="vitals"]'),
                layers=Array.from(deck.querySelectorAll('.folder-sheet[data-kind]')),
                el=k=>layers.find(e=>e.dataset.kind===k),chart=el('chart'),bed=el('vitals');
            const r=e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height,b:b.bottom};};
            if(!bed||!chart||layers.length!==rail.querySelectorAll('[role=tab]').length)
                return {complete:false,layers:layers.length,tabs:rail.querySelectorAll('[role=tab]').length};
            const matrix=e=>{const m=getComputedStyle(e).transform;return new DOMMatrixReadOnly(m==='none'?undefined:m);};
            const snapshot=()=>Object.fromEntries(layers.map(e=>[e.dataset.kind,{depth:Number(e.dataset.depth),box:r(e),z:Number(getComputedStyle(e).zIndex),hidden:e.hidden,inert:e.inert,aria:e.getAttribute('aria-hidden')}]));
            const geometry={before:snapshot(),deck:r(deck),rail:r(rail),work:r(work),hud:r(hud),scroll:r(scroller)};
            // Drive the real Web Animations clock to exact fractions. This makes the ordering invariant
            // observable even on a busy/low-refresh CI host (a separate test runs uninterrupted rAF).
            const tick=()=>new Promise(resolve=>requestAnimationFrame(resolve));
            const animation=()=>bed.getAnimations().find(a=>a.effect?.target===bed&&a.effect.getKeyframes().some(f=>f.transform));
            const symptom=chart.querySelector('.folder-quote p')?.textContent,identity=chart.querySelector('.folder-page-identity')?.textContent;
            const upfront=layers.every(e=>Math.max(0,r(e).h)>=Math.min(r(deck).h*.78,135));
            tab.click();let lift=animation();
            if(!lift)return {complete:false,animation:false,phase:deck.dataset.phase};
            lift.pause();await lift.ready;
            const sample=()=>{
                const m=matrix(bed),css=getComputedStyle(bed),style=css.boxShadow;
                return {phase:deck.dataset.phase,selected:rail.querySelector('[aria-selected=true]')?.dataset.kind,
                    patientId:bed.querySelector('.folder-page-identity')?.textContent,kind:deck.dataset.kind,
                    layers:snapshot(),rot:Math.atan2(m.m12,m.m11)*180/Math.PI,scale:Math.hypot(m.m11,m.m12),x:m.m41,y:m.m42,
                    shadow:style,hud:r(hud),work:r(work),vw:innerWidth,sw:document.documentElement.scrollWidth};
            };
            const ms=Number(lift.effect.getTiming().duration);lift.currentTime=ms*.40;const pulling=sample();
            lift.currentTime=ms*.995;const apex=sample();
            for(const kind of ['history','imaging','lab'])rail.querySelector('[data-kind="'+kind+'"]').click();
            lift.finish();await lift.finished;
            for(let i=0;i<8&&deck.dataset.phase==='lift';i++)await tick();
            const land=animation();if(!land||deck.dataset.phase!=='land')return {complete:false,missingLand:true};
            land.pause();await land.ready;land.currentTime=0;const promoted=sample();
            // Exercise real time for secondary layer transitions while the incoming leaf is held at the apex.
            // Real visible positions, not merely a changed data-depth, must interpolate.
            const neighborSamples=[snapshot()];for(let i=0;i<12;i++){await tick();neighborSamples.push(snapshot());}
            land.currentTime=Number(land.effect.getTiming().duration)*.67;const gliding=sample();
            const ms2=Number(land.effect.getTiming().duration);land.finish();await land.finished;
            for(let i=0;i<8&&deck.dataset.phase!=='idle';i++)await tick();
            // Permit secondary compositor transitions to settle before inspecting their final slots.
            await Promise.allSettled(deck.getAnimations({subtree:true}).filter(a=>a.effect?.getComputedTiming().endTime<750).map(a=>a.finished));
            const final=sample();
            return {complete:true,upfront,geometry,pulling,apex,promoted,gliding,final,neighborSamples,ms,ms2,
                symptom,identity,stable:layers.every(e=>e.isConnected&&e===deck.querySelector('.folder-sheet[data-kind="'+e.dataset.kind+'"]')),
                locked:deck.dataset.busy,entered:bed.textContent.includes('本次查体'), accessible:document.querySelectorAll('#fullChartBody [role=tabpanel]:not([aria-hidden=true]):not([inert])').length};
        });
        assert(proof.complete,'must render a full-page layer for each real patient document: '+JSON.stringify(proof));
        const {geometry:g,pulling,apex,promoted,gliding,final,ms,ms2}=proof,init=g.before;
        assert(proof.upfront&&proof.stable,'persistent pages are full-size rather than small detached report clones');
        assert(g.deck.w>=g.scroll.w*.80 && g.deck.y-g.rail.b<=32,'reading surface must start below tabs, not below a fixed patient overview');
        assert(g.deck.h>=Math.min(g.scroll.b-g.rail.b-18,180),'deck is only a small inner report');
        assert(proof.symptom&&proof.identity&&pulling.patientId&&promoted.patientId,'whole sheet contains patient heading and main chart contains its quote');
        const depths=Object.values(init).map(x=>x.depth).sort((a,b)=>a-b);
        assert.deepEqual(depths,[0,1,2,3,4]);assert.equal(init.chart.depth,0);
        assert(Object.values(init).every(s=>!s.hidden),'all layers have a real rendered paper surface');
        assert(new Set(Object.values(init).map(s=>s.box.y.toFixed(1))).size>=3,'stack is not vertically staggered');
        assert(ms+ms2>=550&&ms+ms2<=650&&Math.abs(ms/(ms+ms2)-.45)<.03);
        assert(pulling.selected==='chart'&&apex.selected==='chart'&&promoted.selected==='vitals'&&final.selected==='vitals');
        assert(pulling.layers.vitals.z<pulling.layers.chart.z&&apex.layers.vitals.z<apex.layers.chart.z,'no lift-layer promotion before the extremum');
        assert(promoted.layers.vitals.z>promoted.layers.chart.z&&promoted.layers.vitals.depth===0,'new foreground at apex');
        assert(apex.x>init.vitals.box.w*.55&&apex.y<0&&apex.rot>=4&&apex.rot<12&&apex.scale>1.008,'genuine right/up, rotated and lifted extraction: '+JSON.stringify([apex.x,apex.y,apex.rot,apex.scale,init.vitals.box.w]));
        assert(Math.abs(apex.x-promoted.x)<init.vitals.box.w*.10,'position jumped at the layer switch');
        assert(gliding.x<apex.x&&gliding.x>0&&Math.abs(final.x)<16,'landed back at a natural reading position');
        assert(apex.shadow!==final.shadow,'shadow tightens on touchdown');
        const shifted=Object.keys(init).filter(k=>k!=='vitals'&&init[k].depth!==final.layers[k].depth);
        assert(shifted.length,'remaining paper did not fill the vacated slot');
        assert(shifted.some(k=>{const positions=proof.neighborSamples.map(s=>s[k].box.y),start=init[k].box.y,end=final.layers[k].box.y;
            return Math.abs(end-start)>.5&&positions.some(y=>Math.min(start,end)+.08<y&&y<Math.max(start,end)-.08);}),
            'hard jump of backing pages instead of smooth stair reflow');
        assert.equal(proof.accessible,1);assert.equal(proof.locked,'false');assert(proof.entered);
        for(const f of [pulling,apex,promoted,gliding,final]){
            assert(f.sw<=f.vw+1,'flight expanded page viewport');
            for(const k of f===final?['hud']:['work','hud'])assert(Math.abs(f[k].y-g[k].y)<=2&&Math.abs(f[k].x-g[k].x)<=2,'page flight moved fixed '+k);
        }
        await selected(page,'vitals');assert.equal(await a.readSave(),before);assert.deepEqual(a.errors,[]);
    }finally{await a.close();}
});

test('actual exposed paper edges work without activating a hidden control, at phone and desktop zoom',async()=>{
    for(const [w,h,zoom] of [[390,844,1],[1024,768,1.25]]){
        const a=await openCase(w,h,{zoom}),{page}=a;
        try{
            await a.clickAndSettle('#btnPhysicalExam');await selected(page,'chart');
            const before=await a.readSave();
            for(const k of ['history','imaging','vitals']){
                await settlePresentation(page);
                const edge=await page.evaluate(kind=>{
                    const deck=document.querySelector('#fullChartBody'),layers=Array.from(deck.querySelectorAll('.folder-sheet')).sort((a,b)=>+a.dataset.depth-+b.dataset.depth);
                    const x=Math.round(deck.getBoundingClientRect().left+deck.getBoundingClientRect().width*.50);
                    // Intersect the exact upper edge of each transformed page with a shared
                    // x-coordinate. getBoundingClientRect().top alone describes a rotated corner.
                    function entry(e){
                        const b=e.getBoundingClientRect(),m=new DOMMatrixReadOnly(getComputedStyle(e).transform),r=Math.atan2(m.m12,m.m11);
                        const z=b.width/(Math.abs(e.offsetWidth*Math.cos(r))+Math.abs(e.offsetHeight*Math.sin(r)));
                        return b.y+b.height/2-e.offsetHeight*z/(2*Math.cos(r))+(x-b.x-b.width/2)*Math.tan(r);
                    }
                    const i=layers.findIndex(e=>e.dataset.kind===kind),tops=layers.map(entry);
                    const hi=Math.min(...tops.slice(0,i)),lo=tops[i],y=Math.round((hi+lo)/2);
                    const trace=[];for(const type of ['pointerdown','click'])document.addEventListener(type,e=>trace.push({type,x:e.clientX,y:e.clientY,target:e.target.id||e.target.className}),{capture:true,once:true});window.__paperEdgeTrace=trace;
                    return {x,y,i,span:hi-lo,tops,poses:layers.map(e=>[e.dataset.kind,e.dataset.depth,e.style.transform,getComputedStyle(e).transform,rnd(e.getBoundingClientRect().top)]),hit:document.elementFromPoint(x,y)===deck,kind};
                    function rnd(x){return Math.round(x*10)/10;}
                },k);
                assert(edge.i>0&&edge.span>1&&edge.hit,'no exposed underlying sheet between the tabs and top page: '+JSON.stringify(edge));
                if(w<1024)await page.touchscreen.tap(edge.x,edge.y);else await page.mouse.click(edge.x,edge.y);
                const observed=await page.evaluate(()=>({active:document.querySelector('#fullChartBody').dataset.kind,trace:window.__paperEdgeTrace}));
                assert.equal(observed.active,k,JSON.stringify({w,zoom,edge,observed}));await selected(page,k);
            }
            const last=page.locator(TAB).last();await last.focus();await page.keyboard.press('End');
            await selected(page,await last.getAttribute('data-kind'));
            await page.keyboard.press('ArrowRight');await selected(page,await page.locator(TAB).first().getAttribute('data-kind'));
            assert.equal(await a.readSave(),before);assert.deepEqual(a.errors,[]);
        }finally{await a.close();}
    }
});

// Capture the live dock and the visually transformed reading surface on each
// compositor frame; start on the real page-finished or handle-click event.
async function recordDockFrames(page,opening){
    await page.evaluate(open=>{
        const host=document.querySelector('#leftNarrative'),dock=document.querySelector('#patientWorkbench');
        const trigger=open?document.querySelector('#patientWorkbenchHandle'):host;
        trigger.addEventListener(open?'click':'patient-page-turned',()=>{
            const anim=dock.getAnimations()[0],timing=anim?.effect.getTiming();
            window.__dockFlight={timing:timing&&[timing.duration,timing.easing],samples:[]};
            const sample=()=>{
                const rr=document.querySelector('#patientPaperHost').getBoundingClientRect();
                window.__dockFlight.samples.push([dock.getBoundingClientRect().height,Math.round(rr.height*rr.width),rr.width]);
                if(dock.dataset.dockAnimating)requestAnimationFrame(sample);
            };sample();
        },{once:true});
    },opening);
}
async function assertDockFrames(page,twoColumns){
    const f=await page.evaluate(()=>window.__dockFlight);
    assert(f?.timing&&f.timing[0]>=230&&f.timing[0]<=350&&f.timing[1]!=='linear','dock must ease independently '+JSON.stringify(f));
    for(const n of twoColumns?[0,1,2]:[0,1]){
        const vs=f.samples.map(x=>x[n]),lo=Math.min(...vs),hi=Math.max(...vs);
        assert(hi-lo>=10&&vs.some(v=>v>lo+1&&v<hi-1),'missing intermediate dock/reader resize '+JSON.stringify(f));
    }
}

for(const [w,h,zoom] of [[320,568,1],[390,844,1],[844,390,1],[1024,768,1.25],[1280,800,1],[1833,849,1]])
test('independent procedure dock: first open, one-sixth after reading, real reopen '+w+'x'+h+' @'+zoom,async()=>{
    const motion=[390,844,1833].includes(w)?'no-preference':'reduce',a=await openCase(w,h,{motion,zoom}),{page,r}=a;
    try{
        const dock=page.locator('#patientWorkbench'),handle=page.locator('#patientWorkbenchHandle'),contents=dock.locator('.workbench-controls');
        const box=async()=>page.evaluate(()=>{
            const b=sel=>{const r=document.querySelector(sel).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom,r:r.right};};
            return {dock:b('#patientWorkbench'),reading:b('#patientPaperHost'),area:b('#leftNarrative'),hud:b('.game-header'),
                 vw:innerWidth,vh:innerHeight,sw:document.documentElement.scrollWidth,
                 state:document.querySelector('#patientWorkbench').dataset.dockState};
        });
        await selected(page,'chart');const original=await box(),save=await a.readSave();
        assert.equal(original.state,'expanded');assert(!(await contents.evaluate(e=>e.inert)));
        const actions=await page.locator('#patientActionButtons button').evaluateAll(bs=>bs.map(b=>[b.id,b.disabled]));
        assert(actions.length>=8);
        if(motion==='no-preference'){
            await recordDockFrames(page,false);
            await page.locator(tab('history')).click();
            await page.waitForFunction(()=>document.querySelector('#fullChartBody').dataset.phase==='land');
            assert.equal(await dock.getAttribute('data-dock-state'),'expanded','must not collapse while the page is still airborne');
        }else{await page.locator(tab('history')).click();}
        await selected(page,'history');await page.waitForFunction(()=>document.querySelector('#patientWorkbench').dataset.dockState==='collapsed');
        await settlePresentation(page);const small=await box(),visible=await hit(handle);
        // 44 CSS pixels remains an absolute floor for touch; game zoom scales the target too.
        const target=Math.max(44*zoom,original.dock.h/6);
        assert(Math.abs(small.dock.h-target)<=Math.max(5,target*.18),'unexpected dock collapse relative to expanded size '+JSON.stringify({original,small,target}));
        assert(visible.hit&&visible.h>=43.5&&visible.w>=43.5,'collapsed strip is not reachable '+JSON.stringify(visible));
        assert.equal(await handle.getAttribute('aria-expanded'),'false');assert.equal(await contents.getAttribute('aria-hidden'),'true');
        assert(await contents.evaluate(e=>e.inert),'collapsed buttons still receive input');
        const attempted=await contents.locator('button:enabled').first().evaluate(e=>{e.focus({preventScroll:true});return e.contains(document.activeElement);});assert(!attempted,'concealed button grabbed keyboard focus');
        assert(small.reading.h*small.reading.w>original.reading.h*original.reading.w*1.02,'reading space was not returned to the record '+JSON.stringify({original,small}));
        assert(small.sw<=small.vw+1&&small.dock.b<=small.vh+1&&small.dock.y>=small.hud.b-1,'dock leaked outside the game');
        if(motion==='no-preference'){
            await assertDockFrames(page,w===844||w===1833);
        }else assert.equal(await dock.getAttribute('data-dock-animating'),null);
        await page.evaluate(()=>renderHUD());await selected(page,'history');await settlePresentation(page);
        assert.equal((await box()).state,'collapsed','same patient repaint reopened the workbench');
        if(w===390){
            // Advance JS time only after motion settles, using an isolated local game.
            await page.clock.install();await page.clock.pauseAt(new Date(Date.now()+1000));
            await page.evaluate(()=>document.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})));
            await page.clock.runFor(5999);assert.equal(await page.locator('.idle-action-nudge').count(),0);
            await page.clock.runFor(1);const hint=page.locator('.idle-action-nudge');
            assert.equal(await hint.count(),1,'missing guidance while reading');
            assert.equal(await hint.getAttribute('id'),'patientWorkbenchHandle','hint points to a concealed clinical control');
            await page.clock.resume();
        }
        // Keyboard and ordinary tap/click both have a recovery path back to the actual buttons.
        if(motion==='no-preference')await recordDockFrames(page,true);
        if(w===1280){await handle.focus();await page.keyboard.press('Enter');}else{await handle[w<1024?'tap':'click']();}
        await settlePresentation(page);const reopened=await box();assert.equal(reopened.state,'expanded');
        if(motion==='no-preference')await assertDockFrames(page,w===844||w===1833);
        if(w===1280){
            const f=await contents.evaluate(el=>{
                const active=document.activeElement,r=active.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
                return {id:active.id,tag:active.tagName,hit:hit?.id||hit?.className,x:r.x,y:r.y,ok:el.contains(active)&&active.matches('button:enabled')&&active.contains(hit)};
            });
            assert(f.ok,'keyboard expansion did not focus a reachable clinical action: '+JSON.stringify(f));
        }
        assert(!(await contents.evaluate(e=>e.inert)));assert.notEqual(await contents.getAttribute('aria-hidden'),'true');
        assert(Math.abs(reopened.dock.h-original.dock.h)<=4,'dock failed to restore original grid geometry '+JSON.stringify({original,reopened}));
        assert.deepEqual(await page.locator('#patientActionButtons button').evaluateAll(bs=>bs.map(b=>[b.id,b.disabled])),actions);
        await page.locator('#btnExam').scrollIntoViewIfNeeded();await page.locator('#btnExam')[w<1024?'tap':'click']();
        assert(await page.locator('#modalBackdrop').isVisible());await a.clickAndSettle('#modalClose');
        assert.equal(await a.readSave(),save,'opening/closing dock or browsing must not alter clinical data');
        await page.locator(tab('chart')).click();await selected(page,'chart');assert.equal((await box()).state,'collapsed');
        const next=await page.evaluate(slot=>gameState.patients.find(e=>e.slotKey!==slot&&e.status==='active')?.slotKey,r.slot);
        assert(next);if(w<1024)await a.clickAndSettle('#btnCloseDrawer');
        await a.clickAndSettle('[data-slot="'+next+'"]');await selected(page,'chart');
        assert.equal((await box()).state,'expanded','a new patient inherited the previous collapsed dock');assert.deepEqual(a.errors,[]);
    }finally{await a.close();}
});
