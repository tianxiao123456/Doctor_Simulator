'use strict';
// All drug IDs and labels below are game catalog fixtures. The selected extra
// item is intentionally a decoy, exercising history, not medical advice.
const assert = require('node:assert/strict');
const {createWasmHarness,loadWasmBundle,SAVE_KEY,readDepartmentJson} = require('../support/wasm.cjs');
const {launchClinicBrowser,openClinicPage} = require('../support/browser.cjs');
const LOCAL = '氟哌啶醇注射液';
const GLOBAL = '氟哌啶醇注射液/片';
const artifact = loadWasmBundle();

function nativeFixture(department, caseId) {
    const engine = createWasmHarness({artifact,seed:0x66656564});
    const cases = engine.view().cases;
    for (let attempt=0;attempt<800;attempt++) {
        const game = engine.act({kind:'start',mode:'endless',department,difficulty:'easy',level:1});
        const i = game.patients.findIndex(p => cases[p.case].id===caseId && p.status==='active');
        if(i>=0) return {save:engine.saved,i,slot:game.patients[i].slot,caseData:cases[game.patients[i].case]};
    }
    throw new Error('native seeded fixture not reached: '+caseId);
}

async function openFixture(browser, fixture) {
    return openClinicPage({browser, contextOptions:{viewport:{width:1440,height:900}},
        fixture:page=>page.addInitScript(({key,save})=>{
            if (!localStorage.getItem(key)) localStorage.setItem(key,save);
        },{key:SAVE_KEY,save:fixture.save})});
}

function medicationTextIncludesLocal(text) {
    assert(text.includes(LOCAL), text);
    assert(!text.includes(GLOBAL), 'wrong global formulation in a local prescribing chart: '+text);
}

async function liveChartText(page, click) {
    await click('[role=tab][data-kind=chart]');
    const text = await page.locator('#fullChartBody [role=tabpanel] .chart-supplement').innerText();
    return text;
}

async function neurologicalHistory(browser) {
    const f=nativeFixture('neurology','neuro_seizure_01');
    const {page,clickAndSettle:click,close} = await openFixture(browser,f);
    try {
        await click('#btnContinue');
        await page.waitForSelector('#btnDoctor');
        await click(`[data-slot="${f.slot}"]`);
        await click('#btnDiag');
        await click(`[data-diag-id="${f.caseData.correctDiagnosisId}"]`);
        await click('#diagConfirm');
        await click('#btnDrug');
        const label=await page.locator('[data-drug-choice=haloperidol] .choice-label-text').textContent();
        assert.equal(label,LOCAL,'actual local picker uses the injection-only label');
        await click('[data-drug-choice=valproate]');
        await click('[data-drug-choice=haloperidol]');
        await click('#drugConfirm');
        const pending=await page.evaluate(i=>({id:snapshot.cases[snapshot.patients[i].case].id,
            drugs:snapshot.patients[i].drugs, confirmed:snapshot.patients[i].drugs_confirmed}),f.i);
        assert.deepEqual(pending,{id:'neuro_seizure_01',drugs:['valproate','haloperidol'],confirmed:true});
        const liveChart=await liveChartText(page,click);
        medicationTextIncludesLocal(liveChart);
        const pendingNote=await page.evaluate(i=>formatPendingOrderNote(gameState.patients[i]),f.i);
        medicationTextIncludesLocal(pendingNote);

        await click('#btnDevice');
        for(const id of f.caseData.correctDeviceIds) await click(`[data-device-choice="${id}"]`);
        await click('#devConfirm');
        const settled=await page.evaluate(i=>({drugs:snapshot.patients[i].settled_drugs,
            harmful:snapshot.patients[i].harmful,score:snapshot.patients[i].settled_score}),f.i);
        assert(settled.drugs.includes('haloperidol')&&settled.harmful>0,'decoy remains the same scored game ID');
        medicationTextIncludesLocal(await liveChartText(page,click));
        const discharge=await page.evaluate(()=>getSelectedPatient()?.slotKey?.startsWith('op-')?'#btnFinishDiagnosis':'#btnDischarge');
        await click(discharge);
        const report=await page.evaluate(i=>snapshot.patients[i].report,f.i);
        assert(report.finalDrugs.includes('haloperidol') && report.receipt);
        // The receipt stores drug IDs (not labels). Context is still available
        // after drug choices are disabled, so the archived chart resolves them.
        const archive=await page.evaluate(i=>({status:snapshot.patients[i].status,
            choices:snapshot.options[i].drug.length, html:renderVisitSupplement(gameState.patients[i])}),f.i);
        assert.equal(archive.status,'discharged');
        assert.equal(archive.choices,0);
        medicationTextIncludesLocal(archive.html);

        await page.evaluate(async()=>{await dispatch({kind:'finish'});await sequence;});
        await click('#btnShiftReview');
        await click(`[data-review-uid="${f.i}"]`);
        await page.waitForSelector('#reviewPatientChart');
        const review=await page.locator('.review-kv').filter({hasText:'治疗用药'}).innerText();
        medicationTextIncludesLocal(review);
        medicationTextIncludesLocal(await page.locator('#reviewPatientChart .chart-supplement').innerText());
        const after=await page.evaluate(i=>snapshot.patients[i].report,f.i);
        assert.deepEqual(after,report,'review did not change the prior settlement');
        const variants=await page.evaluate(()=>{
            const get=dept=>snapshot.cases.find(c=>c.department===dept);
            // Use actual case identities, never ambient gameState.department.
            return ['neurology','cardiology','general_internal','neurosurgery','psychiatry','nephrology']
                .map(dept=>drugDisplayName('haloperidol',get(dept)));
        });
        assert.deepEqual(variants,[LOCAL,LOCAL,LOCAL,LOCAL,GLOBAL,GLOBAL]);
        assert.equal(await page.evaluate(()=>drugDisplayName('missing-game-id',null)),'missing-game-id');
        assert.equal(await page.evaluate(()=>drugDisplayName('haloperidol',null)),GLOBAL);
        const reference=await page.evaluate(()=>getCorrectTreatmentText(snapshot.cases.find(c=>c.id==='ext_psychiatry_19e11556')));
        assert(reference.includes(GLOBAL),'case reference text uses that case, not the current neurology department');
        // Actual global drug-reference UI must not inherit the current department label.
        await page.evaluate(()=>openDrugReference());
        await page.locator('#drugReferenceSearch').fill('氟哌啶醇');
        const names=await page.locator('#drugReferenceResults summary').allTextContents();
        assert(names.includes(GLOBAL),JSON.stringify(names));
        assert(!names.includes(LOCAL));
        console.log('neurology local picker, draft and settled chart, discharge history, cross-department fallback, global reference PASS');
    } finally { await close(); }
}

async function psychiatryPicker(browser) {
    const f=nativeFixture('psychiatry','ext_psychiatry_19e11556');
    const {page,clickAndSettle:click,close}=await openFixture(browser,f);
    try {
        await click('#btnContinue');await page.waitForSelector('#btnDoctor');
        await click(`[data-slot="${f.slot}"]`);await click('#btnDiag');
        await click(`[data-diag-id="${f.caseData.correctDiagnosisId}"]`);await click('#diagConfirm');
        await click('#btnDrug');
        assert.equal(await page.locator('[data-drug-choice=haloperidol] .choice-label-text').textContent(),GLOBAL);
        await click('[data-drug-choice=haloperidol]');await click('[data-drug-choice=lorazepam]');await click('#drugConfirm');
        assert((await liveChartText(page,click)).includes(GLOBAL));
        console.log('independent psychiatry local picker and live history keep its original formulation PASS');
    } finally {await close();}
}

function inspectProjection() {
    const engine=createWasmHarness({artifact,seed:0x66656564});
    const first=engine.view();
    const rows=new Map(first.drugs.map(d=>[d.id,d]));
    const expected=new Map();
    for(const {id:department} of first.departments) {
        const data=readDepartmentJson(department,'drugs.json');
        for(const local of data.items) {
            const global=rows.get(local.id);
            if(!global || local.displayName===global.displayName)continue;
            if(!expected.has(local.id))expected.set(local.id,{});
            expected.get(local.id)[department]=local.displayName;
        }
    }
    assert.equal(rows.get('haloperidol').displayName,GLOBAL);
    assert.deepEqual(expected.get('haloperidol'),{
        cardiology:LOCAL,general_internal:LOCAL,neurology:LOCAL,neurosurgery:LOCAL
    });
    for(const d of first.drugs) {
        const names=expected.get(d.id);
        if(names)assert.deepEqual(d.prescribingLabels,names,d.id);
        else assert(!Object.hasOwn(d,'prescribingLabels'),'unchanged entries must not grow: '+d.id);
    }
    const action=engine.act({kind:'start',mode:'endless',department:'neurology',difficulty:'easy',level:1});
    assert(!Object.hasOwn(action,'drugs'),'additional catalog fields remain initial-load only');
    assert(!engine.saved.includes('\"prescribingLabels\"'),'display metadata is not persisted');
    console.log('sparse initial-only catalog matches independent authored department data');
}

(async()=>{
    const browser=await launchClinicBrowser();
    try {
        await neurologicalHistory(browser);
        await psychiatryPicker(browser);
        inspectProjection();
    } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
