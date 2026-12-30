// R9: authorized additional in-game procedures. Real embedded WASM and native
// opening patients; never use or edit a real player save. Isolated fixtures keep
// each generated target untouched, removing unrelated arrivals only.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),{createHash}=require('node:crypto');
const {loadWasmBundle,createWasmHarness,readDepartmentJson}=require('../support/wasm.cjs');
const arg=k=>process.argv.find(x=>x.startsWith(`--${k}=`))?.split('=')[1];
const artifact=loadWasmBundle(arg('bundle')),mode=arg('mode')||'all',output=arg('out');
const hash=b=>createHash('sha256').update(b).digest('hex');
const expected={
 ext_general_surgery_diverticulitis_perforation:'gi_perforation_repair',
 card_dissection_a_01:'game_aortic_source_control',card_pericardial_tamponade_01:'game_pericardial_relief',
 ext_gastroenterology_crohn_abscess:'game_deep_infection_source_control',
 ext_general_surgery_cecal_volvulus:'strangulated_bowel_resection',ext_general_surgery_blunt_bowel_injury:'gi_perforation_repair',
 ext_general_surgery_femoral_strangulated:'strangulated_bowel_resection',ext_general_surgery_obturator_hernia:'strangulated_bowel_resection',
 ext_general_surgery_nec_fasciitis:'game_deep_infection_source_control',ext_general_surgery_fournier:'game_deep_infection_source_control',
 ext_general_surgery_anastomotic_leak:'game_abdominal_source_control',ext_general_surgery_fascial_dehiscence:'game_abdominal_wall_revision',
 ext_general_surgery_deep_surgical_site:'game_deep_infection_source_control',ext_general_surgery_intersphincteric_abscess:'game_deep_infection_source_control',
 ext_hepatobiliary_emphysematous_chole:'game_gallbladder_source_control',ext_hepatobiliary_variceal_bleeding:'endoscopic_hemostasis',
 ext_neurosurgery_obstructive_aqueduct:'burr_hole_drainage',ext_neurosurgery_subdural_empyema:'game_intracranial_infection_control',
 ext_ent_retropharyngeal:'game_deep_infection_source_control',ext_pulmonology_empyema_after_pna:'chest_tube_drainage',
};
const exclusions=['ext_general_surgery_perianal_fistula','ext_general_surgery_sbo_adhesive','ext_general_surgery_nomi','ext_general_surgery_pilonidal_abscess','ext_general_surgery_stable_splenic_injury','ext_neurosurgery_incidental_aneurysm','ext_neurosurgery_spinal_metastasis','ext_oncology_lung_adeno'];
const levels=['easy','normal','hard','hell'];
const cat=createWasmHarness({artifact,seed:81}).view(),cases=cat.cases;
const selected=Object.keys(expected).map(id=>{const c=cases.find(c=>c.id===id);assert(c,id);return c;});
assert.equal(cases.length,2047);assert.equal(new Set(cases.map(c=>c.id)).size,2047);assert.equal(selected.length,20);
const report={artifact:artifact.sha256,mode,legacy:[],routes:[],overlap:[],crossShift:[],metadata:[],failures:[]};
function fixtureEngine(seed){return createWasmHarness({artifact,seed});}
function snapshot(h,v,label){const p=v.patients[0];return {label,now:v.now,phase:v.phase,save:hash(h.saved),patient:[p.status,p.slot,p.critical,p.stabilized,p.countdown,p.settled_score,p.outcome,p.surgery_done],stats:v.stats,score:v.score,coins:v.coins};}
function nativeFixtures(difficulty){
 const out=new Map();
 for(const dept of [...new Set(selected.map(c=>c.department))]){
  const h=fixtureEngine(0x5100+levels.indexOf(difficulty));const wanted=new Set(selected.filter(c=>c.department===dept).map(c=>c.id));let n=0;
  while(n++<6000 && [...wanted].some(id=>!out.has(id))){
   h.act({kind:'start',mode:'endless',department:dept,difficulty,level:1});const g=JSON.parse(h.saved);
   for(const p of g.patients){const c=cases[p.case];if(!wanted.has(c.id)||out.has(c.id)||p.status!=='active'||c.critical&&!p.critical)continue;
    assert.equal(p.correct,null);assert.equal(p.diagnosis,'');assert(!p.surgery_done);assert.equal(p.critical,p.countdown>0);
    out.set(c.id,{...g,patients:[p],next_arrival:0,notices:[],notice_log:[],next_notice_id:0});
   }
  }
  assert([...wanted].every(id=>out.has(id)),'missing native case '+[...wanted].filter(id=>!out.has(id)));
 }
 return out;
}
function board(c,difficulty,g,seed=0x7777){
 const h=fixtureEngine(seed);let s=h.restore(g);const trace=[];
 const mark=label=>trace.push(snapshot(h,s,label));const act=(kind,choices=[],extra={})=>{s=h.act({kind,i:0,choices,...extra});mark(kind);assert.notEqual(s.patients[0].status,'deceased',`${c.id}/${difficulty}: died at ${kind}`);return s;};
 function waitWhile(pred){for(let n=0;pred(s.patients[0]);n++){assert(n<80,'wait did not finish');let before=s.now;act('standby_until_event');assert(s.now>before||!pred(s.patients[0]),'zero-time wait');}}
 act('diagnosis',[c.correctDiagnosisId]);assert.equal(s.patients[0].correct,true);
 return {h,act,waitWhile,trace,get s(){return s;}};
}
function offered(s,kind,ids){assert(ids.every(id=>s.options[0][kind].some(x=>x.id===id)),`${kind} ${ids.join(',')} unavailable`);}
function legacyTreatment(b,c){
 const {act,waitWhile}=b;
 if(b.s.options[0].treatment.hasDrugRoute){
  if(b.s.options[0].treatment.requiresReview&&!b.s.patients[0].interviewed)act('interview');
  const replacement=readDepartmentJson(c.department,'drugs.json').rules?.find(r=>r.reviewedForGame&&r.replaceLegacy&&r.caseId===c.id&&r.diagnosisId===c.correctDiagnosisId);
  const drugs=replacement?.drugIds||c.correctDrugIds;offered(b.s,'drug',drugs);act('drug',drugs);
  if(c.correctDeviceIds?.length){offered(b.s,'device',c.correctDeviceIds);act('device',c.correctDeviceIds);}
 }else{
  if(c.correctDeviceIds?.length){offered(b.s,'device',c.correctDeviceIds);act('device',c.correctDeviceIds);}
  const correct=c.carePlan?.find(x=>x.correct);assert(correct,'original route absent '+c.id);offered(b.s,'care',[correct.id]);const now=b.s.now;act('care',[correct.id]);assert.equal(b.s.now,now);waitWhile(p=>p.pending_referral||p.status==='referring'||p.referral_returning);
 }
 assert.equal(b.s.patients[0].outcome,'improved');assert.equal(b.s.patients[0].settled_score,45);assert.equal(b.s.stats.correct_treatments,1);
}
function admitIfRequired(b){if(!b.s.patients[0].slot.startsWith('wd-'))b.act('admit');}
function discharge(b){admitIfRequired(b);const r=b.act('discharge');assert.equal(r.patients[0].status,'discharged');assert.equal(r.stats.finished,1);assert.equal(r.patients[0].report.breakdown.find(x=>x.key==='treatment').score,45);}
function checkPlan(c){
 const plan=c.surgeryPlan;assert(plan?.correctId,`${c.id}: expected actual authored supplemental surgery plan (missing from shipped WASM)`);
 assert.equal(plan.correctId,expected[c.id]);assert.equal(plan.supplemental,true);assert.equal(new Set([plan.correctId,...plan.decoyIds]).size,3);assert(plan.decoyIds.every(id=>cat.surgeries.some(x=>x.id===id)));assert(cat.surgeries.some(x=>x.id===plan.correctId));
 report.metadata.push({id:c.id,plan});
}
function testMetadata(){
 selected.forEach(checkPlan);
 for(const id of exclusions){const c=cases.find(c=>c.id===id);assert(c,id);assert(!c.surgeryPlan,id+' should remain no-plan');}
 assert.equal(cases.filter(c=>c.surgeryPlan?.supplemental===true).length,20);
 const before={C:[],CI:[],ordinary:[]};
 for(const c of selected){
  const replacement=readDepartmentJson(c.department,'drugs.json').rules?.find(r=>r.reviewedForGame&&r.replaceLegacy&&r.caseId===c.id&&r.diagnosisId===c.correctDiagnosisId);
  const ordinary=(replacement?.drugIds?.length||['correctDrugIds','effectiveRegimens','effectiveDrugIds','secondaryDrugIds'].some(k=>c[k]?.length))&&!c.wardPlan;
  const category=ordinary?'ordinary':[c.carePlan?.some(x=>x.correct)?'C':'',c.correctDeviceIds?.length?'I':''].join('');
  assert(before[category],c.id+' unexpected original route');before[category].push(c.id);
 }
 assert.deepEqual(before.C.sort(),['ext_general_surgery_deep_surgical_site','ext_general_surgery_intersphincteric_abscess']);
 assert.deepEqual(before.ordinary.sort(),['card_dissection_a_01','ext_general_surgery_diverticulitis_perforation','ext_hepatobiliary_variceal_bleeding']);
 assert.deepEqual(before.CI.sort(),Object.keys(expected).filter(id=>!before.C.includes(id)&&!before.ordinary.includes(id)).sort());
 report.routeCategoryDelta=before;
}
function testLegacy(){for(const difficulty of levels){const starts=nativeFixtures(difficulty);for(const c of selected){const b=board(c,difficulty,starts.get(c.id));legacyTreatment(b,c);discharge(b);report.legacy.push({id:c.id,difficulty,trace:b.trace});}console.log('legacy',difficulty,selected.length);}}
function testRoute(c,difficulty,g){
 const b=board(c,difficulty,g,0x8844);const before=b.s.patients[0];if(!before.critical)admitIfRequired(b);
 const ids=b.s.options[0].surgery;assert.equal(ids.length,3);offered(b.s,'surgery',[expected[c.id],...c.surgeryPlan.decoyIds]);
 const order=ids.map(x=>x.id);const now=b.s.now,remaining=b.s.patients[0].countdown,crit=b.s.patients[0].critical,base=b.s.stats.successful_surgeries;
 let s=b.act('surgery',[expected[c.id]]);const p=s.patients[0];assert(p.surgery_until>s.now,'surgery must be asynchronous');assert.equal(p.surgery_preparing,false,'prep should settle before doctor next action');assert(s.now>now);if(crit)assert.equal(p.countdown,remaining-(s.now-now),'prep consumes only elapsed critical time');assert.equal(s.stats.successful_surgeries,base);
 const pause=p.countdown;b.act('standby',[],{minutes:15});s=b.s;assert(s.patients[0].surgery_until>s.now);if(crit)assert.equal(s.patients[0].countdown,pause,'operation must pause existing live countdown');
 b.waitWhile(p=>p.surgery_until>0);s=b.s;assert(s.patients[0].surgery_done&&s.patients[0].stabilized);assert.equal(s.patients[0].countdown,0);assert.equal(s.stats.successful_surgeries,base+1);assert.equal(s.stats.correct_treatments,0,'operation must not duplicate ordinary credit');assert(s.notice_log.some(n=>n.kind==='surgery_ok'&&n.text.includes('+50')));
 legacyTreatment(b,c);assert.equal(b.s.stats.successful_surgeries,1);assert.equal(b.s.stats.correct_treatments,1);
 b.act('surgery',[expected[c.id]]);b.waitWhile(p=>p.surgery_until>0);assert.equal(b.s.stats.successful_surgeries,1);assert.equal(b.s.stats.redundant_surgeries,1);assert.equal(b.s.stats.correct_treatments,1);assert(b.s.notice_log.some(n=>n.kind==='surgery_warn'&&n.text.includes('-30')));
 discharge(b);report.routes.push({id:c.id,difficulty,optionOrder:order,trace:b.trace,repeatChecked:true});
 const wrong=board(c,difficulty,g,0x8844);if(!wrong.s.patients[0].critical)admitIfRequired(wrong);const decoy=c.surgeryPlan.decoyIds[0];wrong.act('surgery',[decoy]);wrong.waitWhile(p=>p.surgery_until>0);assert(!wrong.s.patients[0].surgery_done);assert.equal(wrong.s.stats.wrong_surgeries,1);assert.equal(wrong.s.stats.successful_surgeries,0);assert(wrong.s.notice_log.some(n=>n.kind==='surgery_warn'&&n.text.includes('-60')));report.routes.at(-1).wrong=wrong.trace;
}
function testAfterLegacy(c,difficulty,g){
 const b=board(c,difficulty,g,0x8844);legacyTreatment(b,c);admitIfRequired(b);
 b.act('surgery',[expected[c.id]]);b.waitWhile(p=>p.surgery_until>0);
 assert.equal(b.s.stats.successful_surgeries,1);assert.equal(b.s.stats.correct_treatments,1);assert.equal(b.s.patients[0].settled_score,45);discharge(b);
 return b.trace;
}
function testRoutes(){for(const difficulty of levels){const starts=nativeFixtures(difficulty);for(const c of selected){testRoute(c,difficulty,starts.get(c.id));report.routes.at(-1).afterLegacy=testAfterLegacy(c,difficulty,starts.get(c.id));}console.log('surgery',difficulty,selected.length);}assert(report.routes.some(r=>r.optionOrder[0]!==expected[r.id]));}
function testHandoff(){
 // This is a near-end regression fixture derived from a real generated patient:
 // only the test clock and relative queue timestamps move to the end of shift.
 // The production procedure preparation/operation, save restore, next shift and
 // event sequence are processed by the actual embedded game engine.
 const c=selected.find(c=>c.id==='ext_general_surgery_diverticulitis_perforation');
 for(const difficulty of ['hard','hell']){
  const g=nativeFixtures(difficulty).get(c.id),b=board(c,difficulty,g,0x8817);
  if(!b.s.patients[0].critical)admitIfRequired(b);
  const state=JSON.parse(b.h.saved),offset=state.end-5-state.now;
  state.now+=offset;state.patients[0].spawn+=offset;state.patients[0].visit+=offset;
  const h=fixtureEngine(0x9215);h.restore(state);let s=h.view(),trace=[];
  const original=s.patients[0],name=original.name;
  function record(label){const p=s.patients.find(p=>p.name===name&&p.case===original.case);assert(p,'handoff lost target');trace.push({label,now:s.now,phase:s.phase,countdown:p.countdown,preparing:p.surgery_preparing,prep:p.surgery_prep_until,until:p.surgery_until,done:p.surgery_done,critical:p.critical,stabilized:p.stabilized,slot:p.slot,stats:s.stats,save:hash(h.saved??JSON.stringify(state))});return p;}
  record('before');s=h.act({kind:'surgery',i:0,choices:[expected[c.id]]});let p=record('handoff');
  assert.equal(s.phase,'handoff');assert.equal(s.now,state.end);assert(p.surgery_preparing&&p.surgery_until>p.surgery_prep_until&&p.surgery_prep_until>0);assert.equal(s.stats.successful_surgeries,0);
  const saved=h.saved;h.restore(JSON.parse(saved));s=h.view();p=record('restored handoff');const rem=p.surgery_until,prep=p.surgery_prep_until;
  s=h.act({kind:'next'});p=record('next');const start=s.now;assert.equal(s.phase,'game');assert.equal(p.surgery_until,start+rem);assert.equal(p.surgery_prep_until,start+prep);
  for(let k=0;p.surgery_until>0;k++){assert(k<80,'handoff procedure did not complete');s=h.act({kind:'standby_until_event'});p=record('wait');assert.notEqual(p.status,'deceased');}
  assert(p.surgery_done&&p.stabilized);assert.equal(p.countdown,0);assert.equal(s.stats.successful_surgeries,1);
  report.crossShift.push({id:c.id,difficulty,trace});
 }
 console.log('actual new surgery cross-shift: hard/hell preparation+save+next');
}
function forced(c, reviewed){return c.critical&&c.correctDeviceIds?.length&&c.correctDrugIds?.length&&!c.carePlan?.length&&!c.wardPlan&&(!c.surgeryPlan||c.surgeryPlan.supplemental===true)&&!!c.requiresMedicationReview===reviewed&&c.diagnosisOptions.find(o=>o.correct).primaryDept===c.department;}
function jointNative(target,difficulty,reviewed){
 const c=cases.find(c=>c.id===target),h=fixtureEngine(0x7122),dept=c.department;let opening,g,pair;for(let n=0;n<10000;n++){opening=h.act({kind:'start',mode:'endless',department:dept,difficulty,level:1});pair=opening.patients.flatMap((p,i)=>p.critical&&p.status==='active'&&forced(cases[p.case],reviewed)?[i]:[]);
  if(pair.length===2&&pair.some(i=>cases[opening.patients[i].case].id===target)&&opening.patients.every((p,i)=>pair.includes(i)||(!p.critical&&!cases[p.case].canBecomeCritical))){g=JSON.parse(h.saved);break;}}
 assert(g,'native overlap missing '+target+'/'+difficulty);return {g,pair};
}
function testOverlap(){for(const [target,difficulty,reviewed] of [['card_hf_flash_01','hard',true],['card_hf_flash_01','hell',true],['ext_hepatobiliary_variceal_bleeding','hell',false]]){
 const {g,pair}=jointNative(target,difficulty,reviewed);
 for(const ordering of [pair,[...pair].reverse()]){
  const h=fixtureEngine(0x981a);h.restore(g);const s0=h.view();let s=s0;const rows=[];const a=(i,kind,choices=[])=>{s=h.act({kind,i,choices});rows.push({i,kind,now:s.now,save:hash(h.saved),count:s.patients.map(p=>p.countdown),bonus:s.patients.map(p=>p.critical_rescue_extension_minutes)});};
  for(const [n,i] of ordering.entries()){const c=cases[s.patients[i].case];a(i,'diagnosis',[c.correctDiagnosisId]);if(reviewed)a(i,'interview');a(i,'drug',c.correctDrugIds);assert.equal(s.patients[i].critical_rescue_extension_minutes,n?(reviewed?25:20):10,target+' ordinary overlap extension regression');}
  for(const i of ordering){const c=cases[s.patients[i].case];a(i,'device',c.correctDeviceIds);assert(s.patients[i].stabilized);assert.equal(s.patients[i].settled_score,45);}
  assert.equal(s.stats.deaths,0);assert.equal(s.stats.correct_treatments,2);report.overlap.push({target,difficulty,ordering,ids:ordering.map(i=>cases[s0.patients[i].case].id),rows});
 }
 console.log('overlap',target,difficulty,'both orientations 45/45');
}}
try{
 if(mode==='all'||mode==='plans'){testMetadata();console.log('catalogue approved plan metadata: 20/20');}
 if(mode==='all'||mode==='legacy')testLegacy();
 if(mode==='all'||mode==='routes')testRoutes();
 if(mode==='all'||mode==='overlap')testOverlap();
 if(mode==='all'||mode==='handoff')testHandoff();
}catch(e){report.failures.push({message:e.message,stack:e.stack});console.error(e.stack);process.exitCode=1;}
finally{if(output)fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');}
