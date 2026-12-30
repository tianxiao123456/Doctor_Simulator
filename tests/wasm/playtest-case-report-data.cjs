'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const {repoRoot, SAVE_KEY, loadWasmBundle, createWasmHarness, readDepartmentJson} = require('../support/wasm.cjs');
const artifact = loadWasmBundle();
const catalog = createWasmHarness({artifact, seed: 7}).view();
const before = '【游戏模拟检查·未实施或未出值】';
const after = '【游戏模拟检查·已回报无值】';
const sourceChest = before + '本场景未提供明确的胸片影像描述，没有可判读结果；无值不等于阴性。';
const genericLactate = before + '血乳酸：本关未安排该项检查，没有可判读结果；未查不等于阴性。';
const completedLactate = after + '血乳酸：本场景未配置可判读的模拟结果；无值不等于阴性。';
function fixture(caseId) {
    const c = catalog.cases.find(x => x.id === caseId);
    assert(c, caseId);
    const storage = new Map();
    const h = createWasmHarness({artifact, storage, seed: 0x45251});
    h.act({kind:'start',mode:'endless',department:c.department,difficulty:'hard',level:1});
    const g = JSON.parse(h.saved);
    const p = {...g.patients[0],case:catalog.cases.indexOf(c),name:'case report fixture',
        slot:'wd-01',status:'active',spawn:480,visit:480,variant:0,
        critical:false,countdown:0,stabilized:false,unstable:false,progression:1e6,deterioration:1e6,
        diagnosis:'',correct:null,exams:[],pending_exams:[],pending_referral:null,
        exam_returning:false,referral_returning:false,surgery_until:0,surgery_preparing:false,
        surgery_prep_until:0,surgery_id:'',ward_plan_due_at:0};
    const state = {...g,next_arrival:0,patients:[p]};
    storage.set(SAVE_KEY, JSON.stringify(state));
    h.restore(state);
    return {h,c};
}
const exam = (v,id) => v.patients[0].exams.find(e=>e.id===id);
function orderAndReturn(h, ids) {
    const start = h.view();
    for (const id of ids) assert.equal(exam(start,id),undefined, 'unordered exam must not yet be reported');
    let v = h.act({kind:'exam',i:0,choices:ids});
    assert.equal(v.now,start.now,'exam order departs without advancing game time');
    assert.equal(v.patients[0].status,'examining');
    const pending = new Map(v.patients[0].pending_exams.map(e=>[e.id,e.due_at]));
    assert.equal(pending.size,ids.length);
    for(const id of ids) assert.equal(exam(v,id),undefined,'queued exam has no completed report yet');
    for (let attempts=0; v.patients[0].status==='examining' && attempts<20; attempts++) {
        v = h.act({kind:'standby_until_event'});
        for (const id of ids) {
            const e = exam(v,id);
            if (v.now < pending.get(id)) assert.equal(e,undefined,'not due cannot appear in results');
            if (e) assert.equal(e.completedAt,pending.get(id),'exact completion time unchanged');
        }
    }
    assert.equal(v.patients[0].status,'active','return to actual slot at batch completion');
    assert.equal(v.patients[0].pending_exams.length,0);
    assert(ids.every(id=>exam(v,id)), 'every completed exam has a recorded result');
    assert.equal(v.now,Math.max(...pending.values()));
    return {start,v,pending};
}
test('active and legacy records contain the two specific corrected charts, not a wrong specialty template', () => {
    const active=readDepartmentJson('general_internal','cases.json');
    const legacy=JSON.parse(fs.readFileSync(path.join(repoRoot,'database/shared/general.json'),'utf8')).cases;
    const wanted={
        gim_fever_01:'咽充血可有；双肺呼吸音清或少许啰音；无发绀。',
        gim_hyponatremia_01:'脱水或水肿貌需鉴别；神志可淡漠。'
    };
    for (const [id,value] of Object.entries(wanted)) {
        for (const source of [active,legacy,catalog.cases])
            assert.equal(source.find(c=>c.id===id).formalChart.specialtyExam,value,id);
    }
    for (const id of ['gi_pancreatitis_01','gi_ugib_01']) {
        const data=readDepartmentJson('gastroenterology','cases.json');
        for (const source of [data,legacy,catalog.cases])
            assert.equal(source.find(c=>c.id===id).formalChart.specialtyExam,
                '消化专科：腹部压痛/反跳痛等见查体。');
    }
    for (const source of [active,legacy,catalog.cases])
        assert.equal(source.find(c=>c.id==='gim_fever_01').exams.find(e=>e.id==='cxr').result,sourceChest);
    const slots=JSON.parse(fs.readFileSync(path.join(repoRoot,'database/manifests/case-index.json'),'utf8'));
    assert.equal(catalog.cases.length,2047);
    assert.deepEqual(catalog.cases.map(c=>c.id),slots.map(row=>row[0]));
});
test('ambiguous chest image is a no-value completed report; unchanged real CBC is not altered', () => {
    const {h,c}=fixture('gim_fever_01');
    const {v}=orderAndReturn(h,['cxr','cbc']);
    assert.equal(exam(v,'cxr').result,after+sourceChest.slice(before.length));
    assert.equal(exam(v,'cbc').result,c.exams.find(e=>e.id==='cbc').result);
});
test('optional surgical lactate no-value is reported only at due time without earning a reward or inventing ABG data', () => {
    const {h,c}=fixture('gs_strangulated_obstruction_01');
    const source=readDepartmentJson('general_surgery','exams.json').resultsByCase[c.id];
    assert.equal(source.surg_lactate,genericLactate,'source holdout must not be modified');
    const original = h.view().options[0].exam.find(e=>e.id==='surg_lactate');
    assert(original && original.countsAsWorkup===false);
    let {start,v}=orderAndReturn(h,['surg_lactate']);
    assert.equal(v.coins,start.coins,'unrecommended placeholder has no exam reward');
    assert.equal(exam(v,'surg_lactate').result,completedLactate);
    assert(!/4\.3|mmol\/L/.test(exam(v,'surg_lactate').result),'no borrowed ABG lactate value');
    ({start,v}=orderAndReturn(h,['abg','cbc']));
    assert(v.coins>start.coins,'real recommended exams preserve rewards');
    assert.equal(exam(v,'abg').result,c.exams.find(e=>e.id==='abg').result);
    assert.equal(exam(v,'cbc').result,c.exams.find(e=>e.id==='cbc').result);
    assert.match(exam(v,'abg').result,/乳酸 4\.3 mmol\/L/);
    assert.equal(exam(v,'surg_lactate').result,completedLactate);
});
test('specific no-sample and inapplicable reasons survive completed-report wording unchanged', () => {
    const {h,c}=fixture('ext_nephrology_aki_volume');
    const src=readDepartmentJson('nephrology','exams.json').resultsByCase[c.id];
    assert.equal(src.abg,before+'未采动脉标本；不从指脉氧反推血气。');
    assert.equal(src.hcg,before+'妊娠检测在本病例不适用；不生成浓度。');
    const {v}=orderAndReturn(h,['abg','hcg']);
    assert.equal(exam(v,'abg').result,after+src.abg.slice(before.length));
    assert.equal(exam(v,'hcg').result,after+src.hcg.slice(before.length));
});
