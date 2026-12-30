// Exhaustive referral, device-only, ward and surgery feedback regression.
// Optional JSON report: node tests/wasm/alternate-feedback-matrix.cjs /tmp/report.json
'use strict';
const fs=require('fs'),assert=require('node:assert/strict');
const {loadWasmBundle,createWasmHarness,emergencyCatalog,assertEmergencyCatalog,assertDesktopRetiredMedicationCases}=require('../support/wasm.cjs');
const artifact=loadWasmBundle(), harness=createWasmHarness({artifact,seed:0x60533002});
const report={sha256:artifact.sha256,caseCount:0,counts:{},cases:{},failures:[],findings:{},messages:{},summary:{}};
let c,tests=0,passed=0;
const add=(o,k)=>o[k]=(o[k]||0)+1;
const act=(kind,choices=[],more={})=>harness.submit({kind,i:0,choices,...more});
function ok(kind,choices=[],more={}){const s=act(kind,choices,more);assert(!s.error,kind+': '+s.error);assert.equal(s.phase,'game');assert.equal(s.patients[0].status,'active');return s}
function restore(v){assert.equal(harness.restore(v).skipped,null)}
function denied(kind,choices,pattern){const before=harness.writes,s=act(kind,choices);assert(s.error,kind+' should reject');if(pattern)assert.match(s.error,pattern);assert.equal(harness.writes,before,'rejection persisted');return s.error}
function msg(s,kind='change'){const n=s.notice_log.findLast(n=>n.patient===0&&n.kind===kind);assert(n,kind+' notice missing');add(report.messages,n.text);return n.text}
function test(name,fn,details={}){tests++;add(report.counts,name);try{fn();passed++}catch(err){report.failures.push({id:c.id,test:name,...details,error:err.message})}}
function find(type,details={}){(report.findings[type]??=[]).push({id:c.id,...details})}
const view=act('view'),entire=view.cases,cases=entire.filter(c=>c.department!=='dept67'),dev=new Map(view.devices.map(d=>[d.id,d]));
const emergency=emergencyCatalog();assertEmergencyCatalog(entire,emergency);assertDesktopRetiredMedicationCases(cases);
const target=cases.filter(c=>c.wardPlan||!['correctDrugIds','effectiveDrugIds','secondaryDrugIds','effectiveRegimens'].some(f=>c[f]?.length));
assert.equal(target.filter(c=>c.department!=='emergency').length,582);
assert.equal(target.length,582+emergency.noRoute+emergency.ward);
const templates={};
function load({dx='correct',hints=false,ward=false}={}){
 if(!templates[c.department]){const g=act('start',[],{mode:'endless',department:c.department,difficulty:'hard',level:1});assert(!g.error);templates[c.department]=JSON.parse(harness.saved)}
 const g=templates[c.department],src=g.patients.find(p=>p.status==='active'),diagnosis=dx==='correct'?c.correctDiagnosisId:dx==='wrong'?c.diagnosisOptions.find(d=>d.id!==c.correctDiagnosisId).id:'';
 restore({...g,next_arrival:0,notices:[],notice_log:[],next_notice_id:0,tutorial:false,settings:{...g.settings,hintsEnabled:hints},used_hints:hints,
  patients:[{...src,case:cases.indexOf(c),slot:ward?'wd-01':'op-01',status:'active',critical:false,unstable:false,stabilized:false,countdown:0,
   progression:1e6,deterioration:1e6,complexity:-20,severity:1,variant:0,diagnosis,correct:dx==='none'?null:dx==='correct',physical:true,interviewed:false,
   needs_admission:ward||!!c.needsAdmission,admitted:ward,outcome:'',drugs:[],devices:[],drugs_confirmed:false,devices_confirmed:false,
   settled_drugs:[],settled_devices:[],settled_score:0,treatment_tier:'',referral:'',exams:[],pending_exams:[],exam_batch_done:[],exam_returning:false,
   exam_followthrough:false,surgery_until:0,surgery_done:false,surgery_history:[],ward_plan_due_at:0,ward_order_penalty:0,ward_plan_result:null,
   reassessment_result:null,followup:0,followup_done:false,carried:false,spawn:g.now,visit:g.now}]});
}
const correction=/处方包含|药物方向可行|尚未覆盖核心|核心病因不符|转介方向不符/;
const mon='缺少必需的监护类仪器',oth='缺少必需的其他仪器';
function noNames(m,ids){for(const id of ids)assert(!m.includes(dev.get(id).displayName),'leaked '+id)}
function gaps(required,choices,wrong,hints){
 load({hints});const s=ok('device',choices),p=s.patients[0],m=msg(s),missing=required.filter(id=>!choices.includes(id));
 assert(missing.length);assert.notEqual(p.outcome,'improved');assert.equal(s.stats.correct_treatments,0);
 if(c.wardPlan){
  assert.match(m,/监护.*(未选全|未完成)/);assert(!s.options[0].wardPlan.complete);assert(!p.stabilized);assert.equal(p.ward_order_penalty,wrong?3:0);
  assert(p.clinical_feedback?.text && p.clinical_feedback.kind==='ward','ward structured feedback absent'); if(!p.clinical_feedback?.text)find('ward_feedback_not_matched_by_ui',{choices,missing,m,outcome:p.outcome});
 }else{
  assert(!m.includes('核心对因药物')&&!m.includes('缺药'),'device-only invented missing drug');
  assert.equal(m.includes(mon),missing.some(id=>dev.get(id).category==='监护'));assert.equal(m.includes(oth),missing.some(id=>dev.get(id).category!=='监护'));
  assert.equal(p.outcome,wrong?'worsened':'partial');assert.equal(s.stats.wrong_treatments,wrong?1:0);
  assert(!p.drugs_confirmed&&!p.devices_confirmed);assert.deepEqual(p.settled_devices,choices);
  if(hints){for(const id of missing)assert(m.includes(dev.get(id).displayName),'missing name absent '+id);for(const id of choices)assert(!m.includes(dev.get(id).displayName),'feedback repeated submitted choice '+id)}
  assert(p.clinical_feedback?.text && p.clinical_feedback.kind==='treatment','device structured feedback absent'); if(!p.clinical_feedback?.text)find('new_missing_feedback_hidden_by_ui_regex',{choices,missing,hints,m,outcome:p.outcome});
  if(!hints&&missing.some(id=>['bp_monitor','pulse_oximeter'].includes(id)&&dev.get(id).category!=='监护'))find('bp_or_spo2_catalogued_as_other',{choices,missing,m});
 }
 if(!hints)noNames(m,required);
}
function full(ids,extra=[],record=false){
 const s=ok('device',[...ids,...extra]),p=s.patients[0],m=msg(s);
 if(c.wardPlan){assert.equal(p.outcome,'partial');assert.equal(p.treatment_tier,'ward_monitoring');assert.match(m,/首诊监护已完成/);assert.equal(p.settled_score,25);assert.equal(p.ward_order_penalty,extra.length*3)}
 else if(c.carePlan?.length){assert.equal(p.outcome,'partial');assert.equal(p.treatment_tier,'monitoring');assert.equal(p.settled_score,25);assert.match(m,/仍需评估转介/); if(ids.every(id=>dev.get(id).category!=='监护'))assert(!m.includes('监护稳定'),'nonmonitor device labeled monitor');
  if(record&&extra.length&&!/额外|多余|扣分|不适用/.test(m))find('complete_monitoring_with_extra_silent',{extra,m,score:p.settled_score});
  if(record&&!extra.length&&ids.every(id=>dev.get(id).category!=='监护')&&m.includes('监护稳定'))find('complete_other_only_device_called_monitoring',{devices:ids,m})
 }else{assert.equal(p.outcome,'improved');assert.equal(s.stats.correct_treatments,1);assert.match(m,/处置|治疗好转/);assert.equal(p.settled_score,45);if(record&&extra.length&&!/额外|多余|扣分|不适用/.test(m))find('complete_device_only_with_extra_silent',{extra,m,score:p.settled_score})}
 if(extra.length){assert(p.clinical_feedback?.text,'extra device warning absent');assert.match(p.clinical_feedback.text,/额外|多余|不适用|扣分/);}
 else assert(p.clinical_feedback==null,'valid order retained old warning');
 noNames(m,ids);assert(p.stabilized);return s;
}
function prepCare(){load();if(c.correctDeviceIds?.length)full(c.correctDeviceIds)}
function settleCare(s){
 assert(!s.error,s.error);assert.equal(s.patients[0].status,'referring','order should be pending');
 assert.equal(s.patients[0].slot,'');assert(s.patients[0].pending_referral?.due_at>s.now);
 assert.notEqual(s.patients[0].outcome,'improved','referral prematurely scored');
 for(let i=0;i<4&&s.patients[0].status==='referring';i++){
  s=act('standby',[],{minutes:15});assert(!s.error,s.error);
 }
 assert.equal(s.patients[0].status,'active','referral patient did not return');
 assert.equal(s.patients[0].pending_referral,null);assert(!s.patients[0].referral_returning);
 return s;
}
function completeCare(id){return settleCare(act('care',[id]))}
function doneCare(){prepCare();const s=completeCare(c.carePlan.find(x=>x.correct).id);assert.equal(s.patients[0].outcome,'improved');assert.equal(s.patients[0].settled_score,45);return s}
function wait(s,key){for(let i=0;i<10&&s.patients[0][key];i++)s=ok('standby',[],{minutes:60});assert.equal(s.patients[0][key],0);return s}
function setReady(extra){
 const g=JSON.parse(harness.saved);
 // Pressure arrivals during referral can already occupy the first ward bed.
 const occupied=new Set(g.patients.slice(1).filter(p=>p.status==='active').map(p=>p.slot));
 const slot=['wd-01','wd-02','wd-03','wd-04'].find(id=>!occupied.has(id));
 assert(slot,'fixture requires a free ward bed');
 Object.assign(g.patients[0],extra,{slot,admitted:true});restore(g)
}
for(c of target){
 report.caseCount++;const req=c.correctDeviceIds||[],care=c.carePlan||[],validCare=care.filter(x=>x.correct),wrongCare=care.filter(x=>!x.correct),valid=validCare[0],tag=[care.length?'C':'',req.length?'I':'',c.surgeryPlan?.correctId?'S':'',c.wardPlan?'W':''].join('');
 report.cases[c.id]={department:c.department,route:tag,reassessment:!!c.reassessment,requiredDevices:req.length};add(report.summary,tag);
 test('blocked_ordinary_drug',()=>{load();denied('drug',['no_drug'],c.wardPlan?/留观处置/:/没有普通用药/)});
 test('invalid_care',()=>{load();denied('care',['__invalid__'],/无效/)});
 test('invalid_reassessment',()=>{load();denied('reassess',['__invalid__'],/无效/)});
 test('invalid_ward',()=>{load();denied('ward_plan',['__invalid__'])});
 test('invalid_device',()=>{load();denied('device',['__invalid__'])});
 if(!req.length)test('blocked_no_device_route',()=>{load();denied('device',['monitor_multi'])});
 if(req.length){
  test('full_device',()=>{load();full(req,[],true)});
  load();const s=ok('diagnosis',[c.correctDiagnosisId]);const wrong=s.options[0].device.find(x=>!req.includes(x.id));assert(wrong,'no distractor '+c.id);
  for(const hints of [false,true]){
   // Keep the original exact same old negative input and probe. It is
   // a valid clean route only if the case explicitly authorizes this alias.
   const authorized=req.length===1 && c.deviceAlternatives?.[req[0]]?.includes(wrong.id);
   test(hints?'wrong_device_on':'wrong_device_off',()=>{
      if(authorized){load({hints});full([wrong.id]);(report.approvedEquivalentReclassifications??=[]).push({id:c.id,hints,device:wrong.id});}
      else gaps(req,[wrong.id],true,hints);
   },{choices:[wrong.id]});
   if(req.length>1)for(const m of req){const choices=req.filter(id=>id!==m);test(hints?'missing_one_on':'missing_one_off',()=>gaps(req,choices,false,hints),{choices,missing:m})}
  }
  test('full_device_plus_extra',()=>{load();full(req,[wrong.id],true)});
 }
 if(valid){
  for(const dx of ['none','wrong'])test('referral_'+dx+'_diagnosis',()=>{
   load({dx});const before=harness.writes,s=act('care',[valid.id]);
   if(c.department!=='psychiatry'){assert(s.error&&s.error.includes('诊断'));assert.equal(harness.writes,before);return}
   if(!s.error){const done=settleCare(s);assert.equal(done.patients[0].outcome,'improved');find('psychiatry_referral_without_correct_diagnosis',{dx,m:msg(done),score:done.patients[0].settled_score,correct:done.patients[0].correct})}else assert(s.error)
  });
  if(req.length)test('referral_without_device',()=>{
   load();const before=harness.writes,s=act('care',[valid.id]);
   if(c.department==='psychiatry'&&!s.error){const done=settleCare(s);assert.equal(done.patients[0].outcome,'improved');find('psychiatry_referral_bypasses_device',{m:msg(done),score:done.patients[0].settled_score})}
   else{assert(s.error&&s.error.includes('监护'));assert.equal(harness.writes,before)}
  });
  for(const w of wrongCare)test('wrong_referral',()=>{
   prepCare();const s=completeCare(w.id),m=msg(s);assert.match(m,/转介方向不符/);assert.notEqual(s.patients[0].outcome,'improved');assert.equal(s.stats.correct_treatments,0);assert.equal(s.stats.wrong_treatments,1);assert(s.patients[0].clinical_feedback?.text && s.patients[0].clinical_feedback.kind==='referral','wrong referral not persisted');
   for(const v of validCare)assert(!m.includes(v.label));
   if(!s.patients[0].clinical_feedback?.text)find('wrong_referral_hidden_by_outcome_gate',{m,outcome:s.patients[0].outcome,choice:w.id});
   const s2=completeCare(valid.id);assert.equal(s2.patients[0].outcome,'improved');assert.equal(s2.patients[0].settled_score,45);assert(s2.patients[0].clinical_feedback==null,'correct referral retained error')
  },{choice:w.id});
  for(const x of validCare)test('correct_referral',()=>{
   prepCare();const s=completeCare(x.id);assert.equal(msg(s),'评估转介完成');assert.equal(s.patients[0].outcome,'improved');assert.equal(s.patients[0].treatment_tier,'referral');assert.equal(s.patients[0].settled_score,45);assert.equal(s.stats.correct_treatments,1);denied('care',[x.id],/重复转介/)
  },{choice:x.id});
 }else if(c.department==='psychiatry')test('unsupported_referral_fallback',()=>{load();const s=ok('care',['unplanned_referral']);assert.match(msg(s),/本病例无需评估转介/);assert.equal(s.stats.completeness_score,-25);assert(!s.patients[0].referral);assert(s.patients[0].clinical_feedback?.text,'unsupported referral warning absent')});
 if(c.reassessment){
  const best=c.reassessment.options.find(o=>o.points===10);
  test('reassessment_before_dx',()=>{load({dx:'none'});denied('reassess',[best.id],/先开具诊断/)});
  test('reassessment_before_requirements',()=>{load();const s=ok('reassess',[best.id]);assert.match(msg(s),/条件未齐/);assert.equal(s.stats.completeness_score,0);assert(s.patients[0].reassessment_result==null);assert(s.patients[0].clinical_feedback?.text,'reassessment requirement feedback absent')});
  for(const x of c.reassessment.options)test(x.points===10?'correct_reassessment':'wrong_or_partial_reassessment',()=>{
   doneCare();setReady({interviewed:true,exams:(c.reassessment.requiredExamIds||[]).map(id=>c.exams.find(x=>x.id===id)||{id,result:'fixture'})});const s=ok('reassess',[x.id]);assert.equal(s.patients[0].reassessment_result.points,x.points);assert.equal(s.stats.completeness_score,x.points);assert(msg(s).includes('当班基础分 +'+x.points)); if(x.points<10)assert.equal(s.patients[0].clinical_feedback?.kind,'reassessment');else assert(s.patients[0].clinical_feedback==null); denied('reassess',[x.id],/已提交/)
  },{choice:x.id,points:x.points})
 }else if(c.department==='psychiatry'&&!c.wardPlan)test('unsupported_reassessment_fallback',()=>{load();const s=ok('reassess',['unplanned_observation']);assert.match(msg(s),/本病例无需留观/);assert.equal(s.stats.completeness_score,-25);assert(s.patients[0].clinical_feedback?.text,'unsupported observation warning absent')});
 if(c.surgeryPlan?.correctId){
  const id=c.surgeryPlan.correctId;
  test('surgery_not_admitted',()=>{load();denied('surgery',[id],/收治入院/)});
  const ready=()=>{doneCare();setReady({});return ok('diagnosis',[c.correctDiagnosisId])};
  const opts=ready().options[0].surgery;
  for(const x of opts)test(x.id===id?'correct_surgery':'wrong_surgery',()=>{
   ready();const s=wait(ok('surgery',[x.id]),'surgery_until'),p=s.patients[0],m=msg(s,x.id===id?'surgery_ok':'surgery_warn');
   assert.equal(p.surgery_done,x.id===id);assert.match(m,x.id===id?/术式得当/:/术式不当/);if(x.id!==id){assert(!m.includes(opts.find(y=>y.id===id).displayName));assert.equal(p.clinical_feedback?.kind,'surgery');}else assert(p.clinical_feedback==null)
  },{choice:x.id});
 }
 if(c.wardPlan){
  const opts=c.wardPlan.options,best=opts.find(o=>o.group==='drug'&&o.points===10),goodCare=opts.filter(o=>o.group==='care'&&o.points>0);
  test('ward_before_dx',()=>{load({dx:'none'});denied('ward_plan',[best.id],/先开具诊断/)});
  test('ward_before_requirements',()=>{load();const s=ok('ward_plan',[best.id]);assert.match(msg(s),/条件未齐/);assert.equal(s.patients[0].ward_plan_due_at,0);assert(s.patients[0].ward_plan_result==null);assert(s.patients[0].clinical_feedback?.text,'ward requirement feedback absent')});
  const ready=()=>{load();full(req);setReady({exams:c.wardPlan.requiredExamIds.map(id=>c.exams.find(x=>x.id===id))})};
  if(c.wardPlan.combination) {
   const bp=opts.find(o=>o.role==='bp_control'),care=goodCare.map(o=>o.id);
   for(const x of opts.filter(o=>o.group==='drug'))test('ward_combination_role',()=>{
    ready();
    if(x.role==='adjunct'){
     denied('ward_plan',[x.id,...care],/临床复评/);return;
    }
    const chosen=x.role==='sedation'?[x.id,bp.id,...care]:[x.id,...care];
    const s=wait(ok('ward_plan',chosen),'ward_plan_due_at'),p=s.patients[0],m=msg(s);
    const expected=x.role==='sedation'?x.points:x.role==='bp_control'?4:0;
    const completed=x.role==='sedation';
    assert.equal(p.ward_plan_result.medication,expected);assert.equal(p.ward_plan_result.care,10);
    assert.equal(p.outcome,completed?'improved':'partial');assert.equal(s.options[0].wardPlan.complete,completed);
    assert.match(m,completed?/留观治疗完成/:/留观方案未完成/);
    if(completed)denied('ward_plan',[x.id],/已完成/);
   },{choice:x.id,points:x.points});
   test('ward_med_only',()=>{ready();const s=wait(ok('ward_plan',[best.id,bp.id]),'ward_plan_due_at');assert.match(msg(s),/留观方案未完成.*用药 10\/10 · 处置 0\/10/)});
   test('ward_care_only',()=>{ready();const s=wait(ok('ward_plan',care),'ward_plan_due_at');assert.match(msg(s),/留观方案未完成.*用药 0\/10 · 处置 10\/10/)});
   test('ward_duplicate_sedatives',()=>{ready();const second=opts.find(o=>o.role==='sedation'&&o.id!==best.id);const s=wait(ok('ward_plan',[best.id,second.id,bp.id,...care]),'ward_plan_due_at');assert.match(msg(s),/留观方案未完成.*用药 0\/10 · 处置 10\/10/)});
   test('ward_incompatible_pair',()=>{ready();denied('ward_plan',['propranolol','dexmedetomidine',...care],/互斥医嘱/)});
  }else{
  for(const x of opts.filter(o=>o.group==='drug'))test(x.points>0?'ward_valid_medication':'ward_wrong_medication',()=>{
   ready();const s=wait(ok('ward_plan',[x.id,...goodCare.map(y=>y.id)]),'ward_plan_due_at'),p=s.patients[0],m=msg(s);
   assert.equal(p.ward_plan_result.medication,x.points);assert.equal(p.ward_plan_result.care,10);assert.equal(p.outcome,x.points>0?'improved':'partial');assert.equal(s.options[0].wardPlan.complete,x.points>0);assert.match(m,x.points>0?/留观治疗完成/:/留观方案未完成/);if(x.points===0)assert.equal(p.clinical_feedback?.kind,'ward');if(x.points>0)denied('ward_plan',[x.id],/已完成/)
  },{choice:x.id,points:x.points});
  test('ward_med_only',()=>{ready();const s=wait(ok('ward_plan',[best.id]),'ward_plan_due_at');assert.match(msg(s),/留观方案未完成.*用药 10\/10 · 处置 0\/10/);assert.equal(s.patients[0].clinical_feedback?.kind,'ward')});
  test('ward_care_only',()=>{ready();const s=wait(ok('ward_plan',goodCare.map(x=>x.id)),'ward_plan_due_at');assert.match(msg(s),/留观方案未完成.*用药 0\/10 · 处置 10\/10/)});
  test('ward_multiple_medications',()=>{ready();const second=opts.find(o=>o.group==='drug'&&o.points>0&&o.id!==best.id);const s=wait(ok('ward_plan',[best.id,second.id,...goodCare.map(x=>x.id)]),'ward_plan_due_at');assert.match(msg(s),/留观方案未完成.*用药 0\/10 · 处置 10\/10/)});
  }
 }
 if(report.caseCount%100===0)console.log('cases',report.caseCount,'tests',tests,'failures',report.failures.length);
}
// Also exercise all cases that offer both ordinary medication and referral.
// These did not belong to the 582 nonordinary matrix (including two audited oncology cases).
const mixed=cases.filter(row=>row.carePlan?.length&&!target.includes(row));
assert.equal(mixed.filter(c=>c.department!=='emergency').length,629);
assert.equal(mixed.length,629+emergency.mixed);
for(c of mixed){
 const valid=c.carePlan.find(x=>x.correct);
 for(const wrong of c.carePlan.filter(x=>!x.correct))test('mixed_wrong_then_referral',()=>{
  load();const failed=completeCare(wrong.id);
  assert.equal(failed.stats.wrong_treatments,1);assert.equal(failed.stats.correct_treatments,0);
  assert.equal(failed.patients[0].clinical_feedback?.kind,'referral');
  assert.equal(failed.options[0].treatment.hasDrugRoute,true);
  const done=completeCare(valid.id);
  assert.equal(done.patients[0].outcome,'improved');assert.equal(done.patients[0].settled_score,45);
  assert.equal(done.stats.correct_treatments,1);
  assert.equal(done.options[0].treatment.drugBlockReason,'completed');
  assert(done.patients[0].clinical_feedback==null,'correct referral retained error');
  denied('care',[valid.id],/重复转介/);
 });
 test('mixed_correct_referral',()=>{
  load();const done=completeCare(valid.id);
  assert.equal(done.patients[0].outcome,'improved');assert.equal(done.patients[0].settled_score,45);
  assert.equal(done.stats.correct_treatments,1);assert.equal(done.options[0].treatment.drugBlockReason,'completed');
 });
}
report.summary.mixedCareCases=mixed.length;
report.summary.referralCases=cases.filter(row=>row.carePlan?.length).length;
report.summary.tests=tests;report.summary.pass=passed;report.summary.fail=tests-passed;
report.summary.findings=Object.fromEntries(Object.entries(report.findings).map(([k,v])=>[k,{attempts:v.length,cases:new Set(v.map(x=>x.id)).size}]));
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2));
console.log(JSON.stringify({summary:report.summary,counts:report.counts,failures:report.failures.slice(0,10)},null,2));

// Psychiatry's existing referral policies are intentional, not feedback failures.
const allowed=new Set(['psychiatry_referral_without_correct_diagnosis','psychiatry_referral_bypasses_device']);
if(report.failures.length||Object.keys(report.findings).some(key=>!allowed.has(key)))process.exitCode=1;
