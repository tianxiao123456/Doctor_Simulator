// Case-scoped monitoring equivalents. Uses real case data and real WASM
// actions, isolated solely to reproduce the clinical contract deterministically.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {loadWasmBundle, createWasmHarness, seededRandom} = require('../support/wasm.cjs');
const artifact=loadWasmBundle(process.env.DEVICE_EQ_BUNDLE || undefined);
let random=seededRandom(0x42504d);
let h=createWasmHarness({artifact,randomBytes:bytes=>random(bytes)});
const allCases=h.view().cases, cases=allCases.filter(c=>c.department!=='emergency'), bp='bp_monitor', multi='monitor_multi';
const special=new Set(['ext_general_internal_hypertension_home','ext_general_internal_masked_hypertension',
    'ext_endocrinology_ad_primary','ext_nephrology_gn_amyloid','card_vasovagal_syncope_01']);
const eligible=c=>c.correctDeviceIds?.length===1&&c.correctDeviceIds[0]===bp&&!special.has(c.id);
const approved=cases.filter(eligible), excluded=cases.filter(c=>c.correctDeviceIds?.includes(bp)&&!eligible(c));
assert.equal(approved.length,46);
assert.equal(excluded.filter(c=>c.department!=='dept67').length,19);
assert.deepEqual(excluded.filter(c=>c.department==='dept67').map(c=>c.id),['dept67_huang']);
assert.equal(excluded.length,20);
h.act({kind:'start',mode:'endless',department:'general_internal',difficulty:'hard',level:1});
const initial=JSON.parse(h.saved), src=initial.patients.find(p=>p.status==='active');
const act=(kind,choices=[])=>h.act({kind,i:0,choices});
function fixture(c,difficulty,critical=false){
 // The production RNG is an imported byte source; reset it for each paired replay.
 random=seededRandom(0x42504d);
 // The actual WASM's thread_rng persists across restore. A referral wait
 // may create a random arrival on Hard/Hell; reinstantiate only these
 // scenarios to consume exactly the same seeded bytes across the pair.
 if(c.carePlan?.length && ['hard','hell'].includes(difficulty))
   h=createWasmHarness({artifact,randomBytes:bytes=>random(bytes)});
 const p={...src,case:allCases.indexOf(c),variant:0,name:'测试患者',age:c.ageRange[0],slot:'wd-01',status:'active',
  critical,unstable:critical,stabilized:false,countdown:critical?55:0,complexity:c.initialComplexity,
  progression:1e6,deterioration:1e6,diagnosis:c.correctDiagnosisId,correct:true,physical:true,interviewed:true,
  needs_admission:true,admitted:true,outcome:'',drugs:[],devices:[],drugs_confirmed:false,devices_confirmed:false,
  settled_drugs:[],settled_devices:[],settled_score:0,treatment_tier:'',exams:[],pending_exams:[],exam_batch_done:[],
  exam_returning:false,exam_followthrough:false,surgery_until:0,ward_plan_due_at:0,followup:0,followup_done:false,
  carried:false,spawn:initial.now,visit:initial.now,first_wrong_tx_forgiven:false,referral:'',harmful:0,extras:0,helpful_extras:0};
 const save={...initial,department:c.department,difficulty,phase:'game',coins:1000,next_arrival:1000000,patients:[p],
  settings:{...initial.settings,hintsEnabled:false},used_hints:false,tutorial:false,notices:[],notice_log:[],next_notice_id:0};
 assert.equal(h.restore(save).skipped,null); return h.view();
}
function state(v) {
 const p=v.patients[0]; return {now:v.now,coins:v.coins,score:v.score,stats:v.stats,status:p.status,stable:p.stabilized,
  unstable:p.unstable,countdown:p.countdown,outcome:p.outcome,settled:p.settled_score,tier:p.treatment_tier,
  extras:p.extras,harmful:p.harmful,feedback:p.clinical_feedback,extension:p.critical_rescue_extension_minutes,
  notice:v.notice_log.map(n=>[n.kind,n.text]),treatment:v.options[0]?.treatment?.drugBlockReason};
}
function compareRoute(c,difficulty,device,critical=false) {
 const v=fixture(c,difficulty,critical);
 assert(v.options[0].device.some(x=>x.id===multi)&&v.options[0].device.some(x=>x.id===bp),c.id+': menu availability');
 const states=[], first=act('device',device); states.push(state(first));
 const stored=JSON.parse(h.saved);
 assert.equal(h.restore(stored).skipped,null);
 assert.deepEqual(state(h.view()),states[0],c.id+': reload');
 if(c.correctDrugIds?.length) {
   const final=act('drug',c.correctDrugIds);states.push(state(final));
   assert.deepEqual(final.patients[0].settled_devices,device,c.id+': actual settled IDs');
 }else if(c.carePlan?.some(x=>x.correct)){
   assert.deepEqual(first.patients[0].settled_devices,device,c.id+': actual monitoring IDs');
   const care=c.carePlan.find(x=>x.correct).id;
   const depart=act('care',[care]); states.push(state(depart));
   assert.equal(depart.now,first.now);
   let finish=depart; for(let n=0;n<4&&finish.patients[0].status==='referring';n++)finish=act('standby_until_event');states.push(state(finish));
   assert.equal(finish.patients[0].outcome,'improved');
   assert.equal(finish.patients[0].settled_score,45);
 }else { assert.equal(first.patients[0].outcome,'improved'); assert.deepEqual(first.patients[0].settled_devices,device); }
 return states;
}
function exclusionStates(){
const out=[];
for(const c of excluded){
 fixture(c,'hard');const required=c.correctDeviceIds;
 const withoutBp=[...new Set([...required.filter(x=>x!==bp),multi])];
 let v=act('device',withoutBp);
 if(c.correctDrugIds?.length) v=act('drug',c.correctDrugIds);
 assert.notEqual(v.patients[0].outcome,'improved',c.id+': unapproved substitution accepted');
 assert(!v.patients[0].stabilized,c.id+': unapproved substitution stabilized');
 out.push({id:c.id,choices:withoutBp,state:state(v)});
}
return out;
}
if(process.argv.includes('--excluded-only')){
  const out=exclusionStates();
  console.log(JSON.stringify(out));
  process.exit(0);
}
// Minimal actual previous failure: the heat case's documented BP-capable multi
// is accepted as the single required monitoring slot and can begin referral.
const heat=cases.find(c=>c.id==='ext_general_internal_dehydration_heat');
fixture(heat,'hard',true);
let v=act('device',[multi]);
assert.equal(v.patients[0].treatment_tier,'monitoring','heat must accept the authored equivalent BP monitor');
assert.equal(v.patients[0].settled_score,25);assert(v.patients[0].stabilized);
assert.equal(v.options[0].careRequirements.missingCodes.length,0);
const monitorCoins=v.coins, monitorScore=v.patients[0].settled_score;
v=act('device',[multi]);
assert.equal(v.coins,monitorCoins,'repeat monitoring minted/spent coins');
assert.equal(v.patients[0].settled_score,monitorScore);
const care=heat.carePlan.find(x=>x.correct).id;
v=act('care',[care]);for(let n=0;n<4&&v.patients[0].status==='referring';n++)v=act('standby_until_event');
assert.equal(v.patients[0].settled_score,45);
const after=h.saved;
assert(h.submit({kind:'care',i:0,choices:[care]}).error);
assert.equal(h.saved,after,'duplicate referral changed save');
const exactOnly=process.argv.includes('--heat-only');
if(exactOnly){console.log('heat gate passed');process.exit(0);}
const results=[];
for(const c of approved)for(const diff of ['easy','normal','hard','hell']){
 const a=compareRoute(c,diff,[bp]),b=compareRoute(c,diff,[multi]);
 assert.deepEqual(a,b,c.id+'/'+diff+': equivalent route changed time, credit, or feedback');
 fixture(c,diff);
 const extra=act('device',[bp,multi]);
 assert.deepEqual(extra.patients[0].devices_confirmed?extra.patients[0].devices:extra.patients[0].settled_devices,[bp,multi]);
 // Finish drug route as in direct-device-first scenario; one repeated
 // instrument must still be an extra, never a second required hit.
 const settled=c.correctDrugIds?.length?act('drug',c.correctDrugIds):extra;
 assert.match(settled.patients[0].clinical_feedback?.text||'',/额外仪器 1 项/,c.id+': both choice must warn');
 assert.equal(settled.patients[0].settled_score,c.carePlan?.length?25:45,c.id+': extra cannot gain score');
 const exactAtSameStage=c.carePlan?.length?a[0]:a.at(-1);
 assert.equal(settled.coins,exactAtSameStage.coins-3,c.id+': extra must retain one existing charge');
 const cost=JSON.parse(h.saved).doctor.entries.filter(x=>x.reason==='多余治疗 × 1');
 assert.equal(cost.length,1,c.id+': one duplicate equipment ledger entry');
 assert.equal(cost[0].requested,-3);
 if(c.carePlan?.length){
   const repeated=act('device',[multi,bp]);
   assert.equal(repeated.coins,settled.coins,c.id+': repeated identical extra should not charge again');
 }
 results.push({id:c.id,diff,exact:a,alternative:b,both:{score:settled.patients[0].settled_score,coins:settled.coins}});
}
let criticalPairs=0;
for(const c of approved.filter(c=>c.canBecomeCritical)) for(const diff of ['hard','hell']) {
  const a=compareRoute(c,diff,[bp],true),b=compareRoute(c,diff,[multi],true);
  assert.deepEqual(a,b,c.id+' critical '+diff);criticalPairs++;
  if(c.correctDrugIds?.length) {
    assert.equal(a[0].extension,10,c.id+' clean first module extension');
    fixture(c,diff,true);const redundant=act('device',[bp,multi]);
    assert.equal(redundant.patients[0].critical_rescue_extension_used,false,c.id+' dual selection must not grant rescue time');
  }
}
const exclusions=exclusionStates();
assert.deepEqual(cases.filter(c=>c.deviceAlternatives).map(c=>c.id).sort(),approved.map(c=>c.id).sort());
assert.equal(allCases.filter(c=>c.department==='emergency'&&c.deviceAlternatives).length,0,'emergency device equivalences must be explicitly authored and tested');
const out=process.argv[2];if(out)fs.writeFileSync(out,JSON.stringify({sha:artifact.sha256,results,exclusions,criticalPairs},null,2));
console.log('Device equivalence:',results.length,'same-route pairs,',criticalPairs,'critical pairs,',exclusions.length,'preserved exclusions, dual choice extras, reloaded actual IDs');
