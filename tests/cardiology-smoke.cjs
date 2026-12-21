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

async function checkCaseMigration(current) {
    const backup = `${key}.before-case-index-v1.bak`;
    const legacy = {...current, collection: [230, 332, 1081], recent_cases: [332, 230],
        variants: {230: ['card_acs_01__v1']}, patients: [{...current.patients[0], case: 230}]};
    delete legacy.case_index_version;
    const original = JSON.stringify(legacy);
    storage.set(key, original);
    let refuse = backup;
    const resume = loadBrowserBridge((k, v) => {
        if (k === refuse) throw Error('Storage full');
        storage.set(k, v);
    });
    const view = await resume({kind: 'view'});
    assert.equal(view.restoreWarning, undefined);
    assert.equal(view.patients[0].case, 220);
    assert.equal(view.cases[220].id, 'card_acs_01');
    assert.equal(view.patients[0].legacy_display_index, 230);
    assert.deepEqual(Array.from(view.collection), [220, 228, 1081]);
    assert.equal(storage.get(key), original);
    assert(!storage.has(backup));
    const save = {kind: 'settings', settings: {masterVolume: 65}};
    await assert.rejects(resume(save), /无法保存/);
    assert.equal(storage.get(key), original);
    refuse = key;
    await assert.rejects(resume(save), /无法保存/);
    assert.equal(storage.get(backup), original);
    assert.equal(storage.get(key), original);
    refuse = null;
    await resume(save);
    const migrated = JSON.parse(storage.get(key));
    assert.equal(migrated.case_index_version, 1);
    assert.deepEqual(migrated.recent_cases, [228, 220]);
    assert.deepEqual(migrated.variants, {220: ['card_acs_01__v1']});
    const reload = loadBrowserBridge();
    assert.equal((await reload({kind: 'view'})).patients[0].case, 220);
    await reload(save);
    assert.equal(storage.get(backup), original);

    legacy.collection.push(1082);
    storage.set(key, JSON.stringify(legacy));
    assert.match((await loadBrowserBridge()({kind: 'view'})).restoreWarning, /已跳过 1 条/);
    legacy.patients[0].case = 1082;
    const invalid = JSON.stringify(legacy);
    storage.set(key, invalid);
    assert.match((await loadBrowserBridge()({kind: 'view'})).restoreWarning, /原存档已保留/);
    assert.equal(storage.get(key), invalid);
    storage.set(key, JSON.stringify(current));
}

(async () => {
    const expectedCases = JSON.parse(read('database/cardiology/cases.json'));
    const caseId = 'card_hfpef_02';
    const expectedCore = expectedCases.find(c => c.id === caseId).exams.find(e => e.id === 'echo').result;
    const expectedOptional = JSON.parse(read('database/cardiology/exams.json'))
        .resultsByCase[caseId].nt_probnp;
    const init = loadBrowserBridge();
    const base = await init({kind: 'view'});
    assert.equal(base.cases.length, 1082);
    assert.equal(base.cases.filter(c => c.department === 'cardiology').length, 58);
    const start = await init({kind: 'start', mode: 'campaign', difficulty: 'easy', level: 1, department: 'cardiology'});
    assert.equal(start.department, 'cardiology');
    assert(start.patients.length > 0);
    assert(start.patients.every(p => base.cases[p.case].department === 'cardiology'));

    // Load a stable outpatient fixture through the same persisted format the app uses.
    const saved = JSON.parse(storage.get(key));
    await checkCaseMigration(saved);
    const template = saved.patients.find(p => p.status === 'active');
    const index = base.cases.findIndex(c => c.id === caseId);
    assert(template && index >= 0);
    const i = 0;
    saved.patients = [{...template, case: index, slot: 'op-01', critical: false, unstable: false,
        needs_admission: false, admitted: false, countdown: 0, progression: 0, deterioration: 90,
        age: 73, face: 'F2', complexity: -26, severity: 1, variant: 0}];
    saved.settings.hintsEnabled = true;
    storage.set(key, JSON.stringify(saved));
    const resumed = loadBrowserBridge();
    const fresh = await resumed({kind: 'view'});
    assert.equal(fresh.cases[fresh.patients[i].case].id, caseId);
    const {exam, surgery} = fresh.options[i];
    assert(exam.some(e => e.id === 'echo' && e.hint));
    assert(exam.some(e => e.id === 'nt_probnp' && !e.hint));
    assert(!exam.some(e => e.id === 'phq9'));
    assert(!surgery.some(e => e.hint));
    assert.equal(fresh.patients[i].exams.length, 0);
    let state = await resumed({kind: 'exam', i, choices: ['echo', 'nt_probnp']});
    assert.equal(state.patients[i].status, 'examining');
    assert.equal(state.patients[i].exams.length, 0);
    for (let n = 0; n < 5 && state.patients[i].status === 'examining'; n++) {
        state = await resumed({kind: 'standby', minutes: 30});
    }
    const done = Object.fromEntries(state.patients[i].exams.map(e => [e.id, e.result]));
    assert.equal(done.echo, expectedCore);
    assert.equal(done.nt_probnp, expectedOptional);
    console.log('Cardiology browser/WASM bridge smoke test passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
