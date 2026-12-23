// Node-only fallback for the real browser bridge and shipped WebAssembly bundle.
// DOM rendering and browser interaction are tested separately in tests/web.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const key = 'com.antares.clinic-in-session.web.demo-v1';
const storage = new Map();

function loadBrowserBridge(writeSave = (k, v) => storage.set(k, v)) {
    const window = { addEventListener() {}, visualViewport: null, innerWidth: 1366 };
    const document = {
        documentElement: {style: {setProperty() {}}, classList: {toggle() {}}},
        elementFromPoint: () => null,
        querySelector: () => null
    };
    const localStorage = {
        getItem: k => storage.get(k) ?? null,
        setItem: writeSave,
        removeItem: k => storage.delete(k)
    };
    const context = vm.createContext({
        window, document, localStorage, WebAssembly, TextEncoder, TextDecoder, Uint8Array, atob, Blob, Response, DecompressionStream,
        crypto: webcrypto
    });
    vm.runInContext(read('engine.js'), context, {filename: 'engine.js'});
    vm.runInContext(read('browser.js'), context, {filename: 'browser.js'});
    return a => window.__TAURI__.core.invoke('action', {a});
}


(async () => {
    const init = loadBrowserBridge();
    const base = await init({kind:'view'});
    assert.equal(base.cases.length,1082);
    await init({kind:'start',mode:'campaign',difficulty:'easy',level:1,department:'cardiology'});
    const template = JSON.parse(storage.get(key));
    const patient = template.patients.find(p=>p.status==='active');
    assert(patient);
    const seed = async (id, extra={}) => {
        const i=base.cases.findIndex(c=>c.id===id),c=base.cases[i];
        assert(i>=0);
        const p={...patient, case:i,slot:'op-01',status:'active',critical:false,unstable:false,
            countdown:0,progression:0,deterioration:90,needs_admission:false,admitted:false,
            variant:0,diagnosis:c.correctDiagnosisId,correct:true,physical:true,interviewed:true,
            outcome:'',drugs:[],devices:[],drugs_confirmed:false,devices_confirmed:false,
            settled_drugs:[],settled_devices:[],settled_score:0,treatment_tier:'',...extra};
        storage.set(key,JSON.stringify({...template,department:c.department,patients:[p]}));
        const call=loadBrowserBridge();
        return {c,call,view:await call({kind:'view'})};
    };
    let available=0, blocked=0, ward=0;
    // One multi-patient snapshot for all authored case IDs. Loading fixtures uses stable
    // current indices; this is a test-only save and never reads real user storage.
    for (const dept of new Set(base.cases.map(c=>c.department))) {
        const candidates=base.cases.map((c,i)=>({c,i})).filter(({c})=>c.department===dept);
        const patients=candidates.map(({c,i},n)=>({...patient,case:i,slot:'wd-01',status:'active',
            critical:false,unstable:false,variant:0,diagnosis:c.correctDiagnosisId,correct:true,
            physical:true,interviewed:true,outcome:'',surgery_until:0,ward_plan_due_at:0,
            drugs:[],devices:[],drugs_confirmed:false,devices_confirmed:false,
            settled_drugs:[],settled_devices:[],settled_score:0,treatment_tier:''}));
        storage.set(key,JSON.stringify({...template,department:dept,patients}));
        const view=await loadBrowserBridge()({kind:'view'});
        assert.equal(view.patients.length,patients.length);
        candidates.forEach(({c},n)=>{
            const o=view.options[n]; assert(o);
            assert.equal(o.treatment.canOrderDrug,o.drug.length>0,c.id);
            assert.equal(o.treatment.canOrderDrug,o.treatment.drugBlockReason===null,c.id);
            if(o.treatment.canOrderDrug) {
                available++;
                for(const d of c.correctDrugIds||[]) assert(o.drug.some(x=>x.id===d),c.id+':'+d);
            } else {
                if(c.wardPlan) { ward++; assert.equal(o.treatment.drugBlockReason,'ward_plan',c.id); }
                else {blocked++; assert.equal(o.treatment.drugBlockReason,'no_route',c.id);}
            }
        });
    }
    assert.equal(available,502); assert.equal(blocked,579); assert.equal(ward,1);
    console.log('All 1082 authored cases: 502 available, 579 without an ordinary route, 1 ward');

    const repairs=['ext_general_internal_hp_dyspepsia','ext_gastroenterology_hp_duodenal_ulcer',
        'ext_general_internal_asthma_cough_variant','ext_general_internal_abx_diarrhea'];
    for(const id of repairs){
        let {c,call,view}=await seed(id);
        assert(view.options[0].treatment.canOrderDrug,id);
        assert(!view.options[0].care,id+' must not bypass prescription through care');
        if(c.correctDrugIds.length>1){
            let partial=await call({kind:'drug',i:0,choices:[c.correctDrugIds[0]]});
            assert.notEqual(partial.patients[0].outcome,'improved',id+' incomplete regimen');
        }
        ({c,call}=await seed(id));
        let result=await call({kind:'drug',i:0,choices:c.correctDrugIds});
        if(c.correctDeviceIds.length){
            assert.notEqual(result.patients[0].outcome,'improved');
            assert(result.patients[0].drugs_confirmed);
            result=await call({kind:'device',i:0,choices:c.correctDeviceIds});
            let reverse=await seed(id);
            let r=await reverse.call({kind:'device',i:0,choices:c.correctDeviceIds});
            assert.notEqual(r.patients[0].outcome,'improved');
            r=await reverse.call({kind:'drug',i:0,choices:c.correctDrugIds});
            assert.equal(r.patients[0].settled_score,45);
        }
        assert.equal(result.patients[0].outcome,'improved',id);
        assert.equal(result.patients[0].settled_score,45,id);
    }
    // Old monitoring-only save created before its case acquired a drug route.
    const legacy = await seed('ext_general_internal_abx_diarrhea', {
        outcome:'partial',treatment_tier:'monitoring',stabilized:true,
        settled_score:25,settled_devices:['isolation_kit']
    });
    const oldResult = await legacy.call({kind:'drug',i:0,choices:legacy.c.correctDrugIds});
    assert.equal(oldResult.patients[0].settled_score,45);
    assert.deepEqual(Array.from(oldResult.patients[0].settled_devices),['isolation_kit']);
    await assert.rejects(legacy.call({kind:'drug',i:0,choices:legacy.c.correctDrugIds}),/已完成/);
    const prevCompleted=await seed('ext_general_internal_abx_diarrhea', {
        outcome:'improved',treatment_tier:'referral',stabilized:true,settled_score:45
    });
    assert.equal(prevCompleted.view.patients[0].settled_score,45);
    assert.equal(prevCompleted.view.options[0].treatment.drugBlockReason,'completed');
    let {call,view}=await seed('ext_general_internal_asymptomatic_bacteriuria');
    assert.equal(view.options[0].treatment.drugBlockReason,'no_route');
    const before=storage.get(key);
    await assert.rejects(call({kind:'drug',i:0,choices:['omeprazole']}),/没有普通用药/);
    assert.equal(storage.get(key),before);
    ({call,view}=await seed('psy_acute_toxic_delirium_huang'));
    assert.equal(view.options[0].treatment.drugBlockReason,'ward_plan');
    const wardBefore=storage.get(key);
    await assert.rejects(call({kind:'drug',i:0,choices:['sertraline']}),/留观处置/);
    assert.equal(storage.get(key),wardBefore);
    console.log('Four repaired cases, complete/incomplete regimen, two order directions and blocked command persistence OK');
})().catch(error=>{console.error(error);process.exitCode=1});
