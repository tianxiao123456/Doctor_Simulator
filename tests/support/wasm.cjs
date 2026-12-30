// Test-only adapter for the shipped WASM ABI. Never imports production rule logic.
// Each instance has its own Game, random stream, response buffer and storage.
'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { gunzipSync } = require('node:zlib');
const { createHash, randomFillSync } = require('node:crypto');

const repoRoot = resolve(__dirname, '../..');
const SAVE_KEY = 'com.antares.clinic-in-session.web.demo-v1';
function loadWasmBundle(bundle = resolve(repoRoot, 'web/generated/engine.js')) {
    const source = readFileSync(bundle, 'utf8');
    const packed = source.match(/\bconst data\s*=\s*"([A-Za-z0-9+/=]+)"/);
    assert(packed, 'missing embedded WASM payload: ' + bundle);
    const bytes = gunzipSync(Buffer.from(packed[1], 'base64'));
    return {bytes, sha256:createHash('sha256').update(bytes).digest('hex'), module:new WebAssembly.Module(bytes)};
}

// The published specialty manifest is the single authority for data paths.
// A human-readable directory (e.g. otorhinolaryngology) need not equal its ID.
function readDepartmentJson(departmentId, file) {
    const database = resolve(repoRoot,'database');
    const { departments } = JSON.parse(readFileSync(resolve(database,'manifests/specialties.json'),'utf8'));
    const entry = departments.find(department => department.id === departmentId);
    assert(entry, 'unregistered specialty: ' + departmentId);
    assert(['cases.json','drugs.json','exams.json'].includes(file), 'unknown specialty source: ' + file);
    return JSON.parse(readFileSync(resolve(database,entry.directory,file),'utf8'));
}

function emergencyCatalog() {
    const cases = readDepartmentJson('emergency','cases.json');
    const rules = readDepartmentJson('emergency','drugs.json').rules || [];
    assert.equal(cases.length, 200);
    assert(cases.every(c=>c.department==='emergency'));
    assert.equal(new Set(cases.map(c=>c.id)).size, 200);
    const ordinary = c => !c.wardPlan && (
        ['correctDrugIds','effectiveRegimens','effectiveDrugIds','secondaryDrugIds'].some(key=>c[key]?.length) ||
        rules.some(r=>r.reviewedForGame&&r.caseId===c.id&&r.diagnosisId===c.correctDiagnosisId));
    const review = c => c.requiresMedicationReview ?? (typeof c.medicationReview === 'string');
    const routes={cases, ordinary:0, review:0, noRoute:0, ward:0, mixed:0, noDrugOnly:0, alternateTypes:{}};
    for (const c of cases) {
        const care=c.carePlan?.some(x=>x.correct);
        const firstRule=rules.find(r=>r.reviewedForGame&&r.replaceLegacy&&r.caseId===c.id&&r.diagnosisId===c.correctDiagnosisId);
        if (ordinary(c)) {
            routes.ordinary++;
            if (review(c)) routes.review++;
            if (care) routes.mixed++;
            const first=firstRule?.drugIds || (c.correctDrugIds?.length ? c.correctDrugIds :
                c.effectiveRegimens?.[0] || [c.effectiveDrugIds?.[0] || c.secondaryDrugIds?.[0]].filter(Boolean));
            if (first.length===1&&first[0]==='no_drug') routes.noDrugOnly++;
        } else {
            if (c.wardPlan) routes.ward++; else routes.noRoute++;
            const type=[care?'C':'', c.correctDeviceIds?.length?'I':'', c.surgeryPlan?.correctId?'S':'',c.wardPlan?'W':''].join('') || 'NONE';
            routes.alternateTypes[type]=(routes.alternateTypes[type]||0)+1;
        }
    }
    assert.equal(routes.ordinary+routes.noRoute+routes.ward,200);
    return routes;
}

// Compare the entire emergency slice against authored IDs and treatment-relevant
// data. This independent source assertion prevents an engine that drops or
// changes a route from making the coverage oracle silently follow its output.
function assertEmergencyCatalog(runtime, expected=emergencyCatalog()) {
    // Browser bridge values may originate in a distinct VM realm; normalize only the JSON boundary.
    runtime = JSON.parse(JSON.stringify(runtime));
    assert.equal(runtime.length,2047);
    assert.equal(runtime.filter(c=>c.department==="dept67").length,15);
    const actual=runtime.filter(c=>c.department==='emergency');
    assert.deepEqual(actual.map(c=>c.id),expected.cases.map(c=>c.id));
    assert(runtime.slice(0,1832).every(c=>c.department!=='emergency'));
    assert(runtime.slice(1832,2032).every(c=>c.department==='emergency'));
    for(let i=0;i<actual.length;i++) {
        for(const key of ['correctDiagnosisId','correctDrugIds','effectiveRegimens','effectiveDrugIds','secondaryDrugIds','requiresMedicationReview','medicationReview','medicationSelectionMode','carePlan','correctDeviceIds','deviceAlternatives','wardPlan','reassessment','surgeryPlan','critical','needsAdmission'])
            assert.deepEqual(actual[i][key],expected.cases[i][key],actual[i].id+' '+key);
    }
}

function seededRandom(seed) {
    let state = seed | 0;
    return bytes => {
        for (let i=0;i<bytes.length;i++) {
            state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
            bytes[i] = state & 255;
        }
    };
}

function createWasmHarness({
    bundle, artifact = loadWasmBundle(bundle), seed, randomBytes,
    storage = new Map(), saveKey = SAVE_KEY, persist = () => true,
} = {}) {
    assert(storage instanceof Map, 'test storage must be an explicit Map');
    assert(!(randomBytes && seed !== undefined), 'choose a seed or a byte source');
    const fill = randomBytes || (seed === undefined ? randomFillSync : seededRandom(seed));
    let engine, response, rawReply = null, replyBytes = 0, writes = 0;
    const memory = (p,n) => Buffer.from(engine.memory.buffer,p,n);
    engine = new WebAssembly.Instance(artifact.module, {browser:{
        random_bytes(p,n) { fill(new Uint8Array(engine.memory.buffer,p,n)); },
        reply(p,n) {
            rawReply = memory(p,n).toString('utf8');
            response = JSON.parse(rawReply);
            replyBytes = n;
        },
        persist(p,n) {
            const next = memory(p,n).toString('utf8');
            if (!persist(next,storage.get(saveKey) ?? null)) return false;
            storage.set(saveKey,next);
            writes++;
            return true;
        },
    }}).exports;

    function inputRaw(text) {
        const bytes = Buffer.from(text,'utf8'), ptr = engine.input(bytes.length);
        new Uint8Array(engine.memory.buffer,ptr,bytes.length).set(bytes);
        response = null;
        rawReply = null;
        replyBytes = 0;
    }
    function submit(action) {
        inputRaw(JSON.stringify(action));
        engine.action();
        assert(response,'engine action produced no reply');
        return response;
    }
    function act(action) {
        const result = submit(action);
        assert(!result.error, result.error);
        return result;
    }
    function restore(value) {
        inputRaw(typeof value === 'string' ? value : JSON.stringify(value));
        assert(engine.restore(), response?.error || 'restore failed');
        return response;
    }
    return {
        submit, act, restore, view:()=>act({kind:'view'}),
        get saved(){ return storage.get(saveKey) ?? null; },
        get writes(){ return writes; },
        get replyBytes(){ return replyBytes; },
        get memoryCapacity(){ return engine.memory.buffer.byteLength; },
        get lastResponse(){ return response; },
        get rawReply(){ return rawReply; },
    };
}
// Upstream desktop audit intentionally retired exactly these two ordinary
// medication routes. Assert the IDs and retained authored care fallback before
// accepting the corresponding two-row shift in the frozen coverage counts.
function assertDesktopRetiredMedicationCases(cases) {
    const retired=Array.from(cases).filter(c=>c.medicationReviewStatus==='unverified');
    assert.deepEqual(retired.map(c=>c.id).sort(),['add_oncology_breast_her2','add_oncology_mesothelioma']);
    for(const c of retired) {
        assert.equal(c.department,'oncology');
        assert(!['correctDrugIds','effectiveDrugIds','secondaryDrugIds','effectiveRegimens'].some(f=>c[f]?.length),c.id);
        assert(c.carePlan?.some(x=>x.correct===true),c.id+' retained authored care path');
    }
}
module.exports = {repoRoot,SAVE_KEY,loadWasmBundle,createWasmHarness,seededRandom,readDepartmentJson,emergencyCatalog,assertEmergencyCatalog,assertDesktopRetiredMedicationCases};
