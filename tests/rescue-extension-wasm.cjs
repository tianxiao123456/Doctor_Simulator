// A seeded real shift, real WASM actions, and process-local saves only.
// Optionally pass a separately recorded test shift as the first argument.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { gunzipSync } = require('node:zlib');
const script = fs.readFileSync(path.resolve(__dirname, '../engine.js'), 'utf8');
const packed = script.match(/\bconst data\s*=\s*"([A-Za-z0-9+/=]+)"/);
assert(packed, 'missing shipped WASM');
let engine, response, save, seed = 6;
const read = (p, n) => Buffer.from(engine.memory.buffer, p, n).toString('utf8');
engine = new WebAssembly.Instance(new WebAssembly.Module(gunzipSync(Buffer.from(packed[1], 'base64'))), {browser:{
    random_bytes(p, n) {
        const bytes = new Uint8Array(engine.memory.buffer, p, n);
        for (let i = 0; i < n; i++) {
            seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
            bytes[i] = seed & 255;
        }
    },
    reply(p, n) { response = JSON.parse(read(p, n)); },
    persist(p, n) { save = JSON.parse(read(p, n)); return true; },
}}).exports;
function input(data) {
    const buf = Buffer.from(JSON.stringify(data)), ptr = engine.input(buf.length);
    new Uint8Array(engine.memory.buffer, ptr, buf.length).set(buf);
    response = null;
}
function submit(a) { input(a); engine.action(); return response; }
function act(a) { const s = submit(a); assert(!s.error, s.error); return s; }
function restore(s) { input(s); assert(engine.restore(), response?.error); return act({kind:'view'}); }
const cases = act({kind:'view'}).cases;
const nms = 'psy_nms_01', delirium = 'psy_delirium_01';
const notice = '病情暂时稳定，抢救时间 +10 分钟（仍需完成治疗）';
const notices = (state, i) => state.notice_log.filter(n => n.patient === i && n.kind === 'change' && n.text === notice).length;
const caseIndex = (s, id) => s.patients.findIndex(p => cases[p.case].id === id);
function order(state, i, kind, selection) {
    const c = cases[state.patients[i].case];
    const choices = selection ?? (kind === 'diagnosis' ? [c.correctDiagnosisId] :
        kind === 'drug' ? c.correctDrugIds : c.correctDeviceIds);
    return act({kind, i, choices});
}

// Let the real arrivals engine set the opening, including timing, difficulty,
// doctor and unrelated patients. No synthetic countdown or action costs.
function naturalPair() {
    for (let attempt = 1; attempt <= 1000; attempt++) {
        const s = act({kind:'start', mode:'endless', department:'psychiatry', difficulty:'hard', level:2});
        if ([nms, delirium].every(id => s.patients[caseIndex(s,id)]?.critical)) return save;
    }
    assert.fail('deterministic arrivals did not produce the critical NMS/delirium pair');
}
const opening = naturalPair();
function solve(start, first, label) {
    let s = restore(start);
    const pair = [caseIndex(s, nms), caseIndex(s, delirium)];
    assert.deepEqual(pair.map(i => s.patients[i]?.countdown), [55,55]);
    assert.equal(s.stats.deaths, 0);
    for (const i of pair) {
        s = order(s, i, 'diagnosis');
        const before = s;
        s = order(s, i, first);
        const p = s.patients[i];
        assert.equal(p.countdown, before.patients[i].countdown + 10 - (s.now - before.now),
            'one earned +10 before the ordinary action cost');
        assert.equal(p.critical_rescue_extension_used, true);
        assert(!p.stabilized && p.status === 'active');
        assert.equal(notices(s, i), 1);
        if (i === pair[0]) {
            const other = pair[1];
            assert.equal(s.patients[other].countdown, before.patients[other].countdown - (s.now - before.now));
            assert.equal(notices(s, other), 0);
        }
        s = order(s, i, first === 'drug' ? 'device' : 'drug');
        assert(s.patients[i].stabilized && s.patients[i].status === 'active');
        assert.equal(s.patients[i].settled_score, 45);
    }
    assert.deepEqual(pair.map(i => notices(s, i)), [1,1]);
    assert.equal(s.notice_log.filter(n => n.text === notice).length, 2);
    assert.deepEqual([s.now - start.now, s.stats.correct_treatments, s.stats.deaths], [70,2,0]);
    console.log(label + ': 2/2 survived, 45/45 each, 2 notices, 0 deaths, 70 minutes.');
}
solve(opening, 'drug', 'Seeded natural pair (drug first)');
solve(opening, 'device', 'Seeded natural pair (device first)');
if (process.argv[2]) solve(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), 'drug', 'Recorded natural pair');

const i = caseIndex(opening, nms), c = cases[opening.patients[i].case];
let s = order(restore(opening), i, 'diagnosis');
s = order(s, i, 'drug');
const savedMinute = s.now, savedCountdown = s.patients[i].countdown;
s = restore(save);
assert.equal(s.patients[i].countdown, savedCountdown);
assert.equal(s.patients[i].critical_rescue_extension_used, true);
s = order(s, i, 'drug');
assert.equal(s.patients[i].countdown, savedCountdown - (s.now - savedMinute));
assert.equal(notices(s, i), 1);
console.log('Reload + reorder retained one grant and the exact countdown.');

for (const [kind, choose] of [
    ['drug', () => [c.decoyDrugIds[0]]],
    ['drug', () => [c.correctDrugIds[0]]],
    ['device', () => [c.correctDeviceIds[0]]],
    ['device', (s) => [...c.correctDeviceIds, s.options[i].device.find(d => !c.correctDeviceIds.includes(d.id)).id]],
]) {
    s = order(restore(opening), i, 'diagnosis');
    const before = s;
    s = order(s, i, kind, choose(s));
    assert.equal(s.patients[i].countdown, before.patients[i].countdown - (s.now - before.now));
    assert.equal(s.patients[i].critical_rescue_extension_used, false);
    assert.equal(notices(s, i), 0);
}
s = order(restore(opening), i, 'diagnosis', [c.diagnosisOptions.find(d => !d.correct).id]);
s = order(s, i, 'device');
assert.equal(notices(s, i), 0);
assert.equal(s.patients[i].critical_rescue_extension_used, false);
console.log('Wrong diagnosis, decoy, extra or incomplete orders did not grant time.');

// Neither an ordinary noncritical treatment nor an expired order changes the rules.
const control = structuredClone(opening);
control.patients[i].critical = false;
control.patients[i].countdown = 0;
s = order(restore(control), i, 'diagnosis');
s = order(s, i, 'device');
s = order(s, i, 'drug');
assert.equal(s.patients[i].settled_score, 45);
assert.equal(notices(s, i), 0);
order(restore(opening), i, 'diagnosis');
const expired = structuredClone(save);
expired.patients[i].countdown = 0;
s = restore(expired);
assert.equal(s.patients[i].status, 'deceased');
assert.equal(s.stats.deaths, 1);
assert(submit({kind:'drug', i, choices:c.correctDrugIds}).error);
s = act({kind:'view'});
assert.equal(notices(s, i), 0);
assert.deepEqual([s.now,s.stats.correct_treatments,s.stats.deaths], [expired.now,0,1]);
console.log('Ordinary treatment kept 45 points; exact expiry rejected rescue without revival.');
