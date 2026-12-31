// Exercises the embedded, shipped WASM. All saves exist only in this process.
// Run from the repository root: node tests/wasm/treatment-routes.cjs --expect-fixed
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {loadWasmBundle,createWasmHarness,readDepartmentJson,emergencyCatalog,assertEmergencyCatalog,assertDesktopRetiredMedicationCases} = require('../support/wasm.cjs');
const {parseArgs} = require('node:util');
const {values: flags} = parseArgs({options:{
    'expect-fixed': {type:'boolean'}, baseline: {type:'boolean'},
    repo: {type:'string', default:process.cwd()}, bundle:{type:'string'},
    suite:{type:'string',default:'all'}, json:{type:'string'},
}});
if ((!!flags.baseline === !!flags['expect-fixed']) || !['all','timing','matrix'].includes(flags.suite)) {
    throw Error('Usage: node treatment-routes.cjs (--baseline | --expect-fixed) [--suite timing|matrix|all] [--repo path] [--bundle web/generated/engine.js] [--json output.json]');
}
const root=path.resolve(flags.repo), levels=['easy','normal','hard','hell'];
const artifact=loadWasmBundle(flags.bundle || path.join(root,'web/generated/engine.js'));
const wasmId=artifact.sha256;
const report={wasmSha256:wasmId,mode:flags.baseline?'baseline':'expect-fixed',
    suite:flags.suite, timing:{}, matrix:{}, failures:[], observedTimingDeaths:[]};
console.log('Testing embedded WASM '+wasmId+' ('+report.mode+', '+flags.suite+')');

function makeEngine(seed) {
    const harness=createWasmHarness({artifact,seed});
    return {
        act:harness.submit,
        restore(x){assert.equal(harness.restore(x).skipped,null,"a current save must not require reindexing");},
        get save(){return harness.saved;},
    };
}
const ok=(r,stage)=>{if(r.error)throw Error(stage+': '+r.error);return r;};
const add=(o,k)=>{o[k]=(o[k]||0)+1;};
const engine=makeEngine(0x62617365);
const entire=ok(engine.act({kind:'view'}),'read catalogue').cases;
const cases=entire.filter(c=>c.department!=='dept67');
const emergency=emergencyCatalog();
assertEmergencyCatalog(entire,emergency);assertDesktopRetiredMedicationCases(cases);
assert.equal(new Set(cases.map(c=>c.id)).size,2032,'case IDs must be unique');
const review=c=>c.requiresMedicationReview ?? (typeof c.medicationReview==='string');
const timingCases=cases.filter(c=>c.department==='cardiology' && review(c) && !c.wardPlan && c.correctDrugIds?.length && c.correctDeviceIds?.length);
assert.equal(timingCases.length,17);
const fresh=(e,difficulty,department)=>ok(e.act({kind:'start',mode:'endless',difficulty,level:1,department}),'start');
function isolate(g,p) {
    return {...g,patients:[p],next_arrival:0,notices:[],notice_log:[],next_notice_id:0};
}
function status(s,kind) {
    const p=s.patients[0];
    return {kind,now:s.now,status:p.status,critical:p.critical,countdown:p.countdown,
        outcome:p.outcome,settledScore:p.settled_score,reason:s.options?.[0]?.treatment?.drugBlockReason};
}
function offered(options,ids,kind){
    assert(ids.length && ids.every(id=>options?.some(x=>x.id===id)),kind+': authored choice missing');
}
function checkFresh(g,p){
    assert.equal(g.phase,'game');assert.equal(p.status,'active');assert.equal(g.now,p.spawn);
    assert(Object.values(g.skills).every(x=>x===0),'skills must all be zero');
    assert.equal(p.correct,null);assert.equal(p.diagnosis,'');assert(!p.physical && !p.interviewed);
    assert(!p.drugs_confirmed && !p.devices_confirmed);assert.equal(p.settled_score,0);
}
function captureStarts(e,difficulty,department,targets){
    if(department==='psychiatry' && difficulty==='easy' && targets.some(c=>c.critical)){
        // Easy psychiatry excludes flagged critical templates from its random
        // arrival pool. Check those catalogue/save routes too, without claiming
        // the 11 fixtures are random easy openings. Take the native patient from
        // normal, then reproduce the easy spawn's disabled critical slot.
        const starts=captureStarts(e,'easy',department,targets.filter(c=>!c.critical));
        const excluded=captureStarts(e,'normal',department,targets.filter(c=>c.critical));
        fresh(e,'easy',department);const easy=JSON.parse(e.save);assert(!easy.critical_enabled);
        for(const [id,g] of excluded){
            const p={...g.patients[0],critical:false,countdown:0};
            starts.set(id,isolate(easy,p));
        }
        report.easyPsychiatryCrossDifficultyFixtures=[...excluded.keys()].sort();
        return starts;
    }
    const wanted=new Set(targets.map(c=>c.id)), seeds=new Map();
    for(let n=0;n<20000 && seeds.size<wanted.size;n++){
        fresh(e,difficulty,department);
        const g=JSON.parse(e.save);
        for(const p of g.patients){
            const c=cases[p.case];
            if(!wanted.has(c.id)||seeds.has(c.id)||p.status!=='active')continue;
            // For cases authored as critical, use a start in which the engine
            // enabled that slot. Easy psychiatry explicitly disables all criticals.
            if(c.critical && !(department==='psychiatry' && difficulty==='easy') && !p.critical)continue;
            checkFresh(g,p);
            assert.equal(p.critical,p.countdown>0,'countdown must be initialized by spawn');
            // Keep every target field unchanged. Remove only unrelated opening
            // patients and the next scheduled arrival (standby may still admit others).
            seeds.set(c.id,isolate(g,p));
        }
    }
    assert.equal(seeds.size,wanted.size,'missing natural spawns: '+[...wanted].filter(id=>!seeds.has(id)));
    return seeds;
}
// Exact identities and orders that expired on 7e2f7c5, not ANY failure as a pass.
const bothBaseline=new Set(('card_stemi_shock_01 card_hf_flash_01 card_hf_shock_02 card_pah_rvshock_02 '+
    'card_torsades_acquired_01 card_digoxin_toxicity_01 card_htn_enceph_01 card_dissection_a_01 '+
    'card_dissection_b_01 card_myocarditis_fulminant_01 card_native_valve_endocarditis_01').split(' '));
const deviceOnlyBaseline=new Set(['card_ppcm_02','card_brugada_febrile_syncope_01']);
const orders={
    drugFirst:['diagnosis','physical','interview','drug','device'],
    deviceFirst:['diagnosis','device','physical','interview','drug'],
};
function runTiming(){
    for(const [n,difficulty] of levels.entries()){
        const e=makeEngine(0x63617264+n);
        ok(e.act({kind:'settings',settings:{hintsEnabled:false}}),'disable hints');
        const starts=captureStarts(e,difficulty,'cardiology',timingCases);
        const counts=report.timing[difficulty]={tested:0,improved:0,deaths:0,unexpected:0};
        for(const c of timingCases)for(const [order,sequence] of Object.entries(orders)){
            const g=starts.get(c.id), p=g.patients[0], trace=[status(g,'start')];
            let stage='restore', died=false, s;
            counts.tested++;
            try{
                e.restore(g);
                for(const kind of sequence){
                    stage=kind;
                    const ids=kind==='diagnosis'?[c.correctDiagnosisId]:kind==='drug'?c.correctDrugIds:kind==='device'?c.correctDeviceIds:[];
                    if(kind==='drug'||kind==='device')offered(s.options[0][kind],ids,kind);
                    s=ok(e.act({kind,i:0,choices:ids}),kind);trace.push(status(s,kind));
                    if(s.patients[0].status==='deceased'){
                        assert(s.patients[0].critical && s.patients[0].countdown<=0,'non-timing death');
                        assert.equal(s.stats.deaths,1);
                        assert.notEqual(s.patients[0].outcome,'improved');
                        assert.equal(s.stats.correct_treatments,0);
                        died=true;break;
                    }
                    assert.equal(s.phase,'game');assert.equal(s.patients[0].status,'active');
                    if(kind==='diagnosis'){
                        assert.equal(s.patients[0].correct,true);
                        assert.equal(s.options[0].treatment.drugBlockReason,'prerequisites');
                        const before=e.save;
                        assert(e.act({kind:'drug',i:0,choices:c.correctDrugIds}).error,'pre-review order should be rejected');
                        assert.equal(e.save,before,'premature prescription changed the save');
                    }
                    if(c.id==='card_stemi_shock_01' && (difficulty==='hell'||difficulty==='normal') &&
                        (kind==='diagnosis' || kind===sequence[order==='drugFirst'?3:1])){
                        // Resume without adding time or dropping the partially submitted order.
                        e.restore(JSON.parse(e.save));const loaded=ok(e.act({kind:'view'}),'resume');
                        assert.deepEqual(status(loaded,kind),status(s,kind),'deadline/settlement changed on restore');
                        assert.deepEqual(loaded.stats,s.stats);assert.equal(loaded.score,s.score);assert.equal(loaded.coins,s.coins);
                        for(const key of ['drugs_confirmed','devices_confirmed','drugs','devices']){
                            assert.deepEqual(loaded.patients[0][key],s.patients[0][key],key+' changed on restore');
                        }
                    }
                    if(kind!==sequence.at(-1)){
                        assert.notEqual(s.patients[0].outcome,'improved');
                        assert.equal(s.stats.correct_treatments,0,'single order wrongly settled');
                    }
                }
                if(died){counts.deaths++;report.observedTimingDeaths.push({id:c.id,difficulty,order,stage,trace});}
                else{
                    assert.equal(s.patients[0].outcome,'improved');
                    assert.equal(s.patients[0].settled_score,45);
                    assert.equal(s.stats.correct_treatments,1);
                    assert(!s.stats.deaths);
                    const saved=e.save, kind=sequence.at(-1), ids=kind==='drug'?c.correctDrugIds:c.correctDeviceIds;
                    assert(e.act({kind,i:0,choices:ids}).error,'completed order accepted again');
                    assert.equal(e.save,saved,'repeated order wrote a new save');counts.improved++;
                }
                const expected=!!(flags.baseline && difficulty==='hell' &&
                    (bothBaseline.has(c.id) || (order==='deviceFirst'&&deviceOnlyBaseline.has(c.id))));
                assert.equal(died,expected,died?'deadline expired before the two legal orders settled':'known baseline deadline failure was not reproduced');
                if(expected){
                    const expectedStage=order==='drugFirst'?'drug':deviceOnlyBaseline.has(c.id)?'interview':'physical';
                    assert.equal(stage,expectedStage,'baseline countdown expired during a different action');
                }
                if(!flags.baseline && difficulty==='hell' && p.critical)assert(p.countdown>=55,'fresh critical window is below 55 minutes');
            }catch(err){
                counts.unexpected++;
                report.failures.push({suite:'timing',id:c.id,difficulty,order,stage,message:err.message,trace});
            }
        }
        console.log('timing '+difficulty+' '+JSON.stringify(counts));
    }
}

if(flags.suite!=='matrix')runTiming();
if(flags.suite!=='timing')runMatrix();
if(flags.json)fs.writeFileSync(flags.json,JSON.stringify(report,null,2)+'\n');
if(report.failures.length){
    console.error(report.failures.length+' unexpected results (first 3): '+JSON.stringify(report.failures.slice(0,3)));
    process.exitCode=1;
} else console.log(flags.baseline?'Baseline expectations matched.':'All selected checks passed.');

function loadRules(department){
    const data=readDepartmentJson(department,'drugs.json');
    return (data.rules||[]).filter(r=>r.reviewedForGame);
}
function alternateType(c){
    return [c.carePlan?.some(x=>x.correct)?'C':'', c.correctDeviceIds?.length?'I':'',
        c.surgeryPlan?.correctId?'S':'',c.wardPlan?'W':''].join('') || 'NONE';
}
function gamePlan(c,rules){
    const replacement=rules.find(r=>r.caseId===c.id && r.diagnosisId===c.correctDiagnosisId && r.replaceLegacy);
    if(replacement)return {choices:replacement.drugIds,needPhysical:replacement.requiresPhysical};
    if(c.correctDrugIds?.length)return {choices:c.correctDrugIds};
    if(c.effectiveRegimens?.length)return {choices:c.effectiveRegimens[0]};
    const other=c.effectiveDrugIds?.[0] || c.secondaryDrugIds?.[0];
    return {choices:other?[other]:[]};
}
function runMatrix(){
    const departments=[...new Set(cases.map(c=>c.department))];
    for(const [n,difficulty] of levels.entries()){
        const e=makeEngine(0x6d617478+n);
        ok(e.act({kind:'settings',settings:{hintsEnabled:false}}),'disable hints');
        const counts=report.matrix[difficulty]={tested:0,afterDiagnosis:{},ready:{},ordersAccepted:0,ordinarySettled:0,ordinaryScores:{},noDrugOnly:0,
            blockedUnchanged:0,alternateDischarged:0,alternateTypes:{},deaths:0,unexpected:0};
        let original;
        for(const dept of departments){
            if(dept==='emergency') original=structuredClone(counts);
            const candidates=cases.filter(c=>c.department===dept), rules=loadRules(dept);
            const starts=captureStarts(e,difficulty,dept,candidates);
            for(const c of candidates){
                counts.tested++;
                let stage='restore', s, trace=[], g=starts.get(c.id);
                const first=gamePlan(c,rules), ordinary=first.choices.length>0 && !c.wardPlan;
                const fail=(message)=>{throw Error(message);};
                function step(kind,choices=[],extra={}){
                    stage=kind;s=ok(e.act({kind,i:0,choices,...extra}),kind);
                    trace.push(status(s,kind));
                    if(s.patients[0].status==='deceased')fail('target died');
                    if(s.phase!=='game')fail('shift no longer active: '+s.phase);
                    return s.patients[0];
                }
                function waitWhile(predicate,label){
                    let steps=0;
                    while(predicate(s.patients[0])){
                        const before=s.now;step('standby',[],{minutes:15});
                        if(s.now<=before||++steps>48)fail(label+': no progress before wait limit');
                    }
                    assert.equal(s.patients[0].status,'active',label+': target did not return to active bed');
                }
                function admit(){if(!s.patients[0].slot.startsWith('wd-'))step('admit');}
                function exams(required=[]){
                    const missing=required.filter(id=>!s.patients[0].exams.some(r=>r.id===id));
                    if(!missing.length)return;
                    offered(s.options[0].exam,missing,'exam');step('exam',missing);
                    waitWhile(p=>p.pending_exams.length||p.status==='examining','exam');
                    assert(required.every(id=>s.patients[0].exams.some(r=>r.id===id)),'required exam not returned');
                }
                try{
                    e.restore(g);trace.push(status(g,'start'));
                    step('diagnosis',[c.correctDiagnosisId]);assert.equal(s.patients[0].correct,true);
                    let t=s.options[0].treatment;
                    add(counts.afterDiagnosis,t.drugBlockReason||'available');
                    assert.equal(t.hasDrugRoute && !c.wardPlan,ordinary,'authored route differs from engine');
                    assert.equal(t.requiresReview,review(c),'review gate mismatch');
                    if(flags.baseline && ordinary && (review(c)||first.needPhysical))step('physical');
                    if(ordinary && review(c))step('interview');
                    t=s.options[0].treatment;add(counts.ready,t.drugBlockReason||'available');
                    assert.equal(t.canOrderDrug,ordinary,'route availability differs after satisfying prerequisites');
                    assert.equal(t.canOrderDrug,s.options[0].drug.length>0,'option list and route state disagree');
                    if(ordinary){
                        if(!flags.baseline)assert.equal(s.patients[0].physical,false,'ordinary route should never need a physical exam');
                        assert.equal(t.drugBlockReason,null);
                        const ids=first.choices;offered(s.options[0].drug,ids,'drug');
                        if(t.selectionMode==='single')assert.equal(ids.length,1,'cannot choose full combination in single-selection mode');
                        if(ids.length===1 && ids[0]==='no_drug')counts.noDrugOnly++;
                        // Count successful dispatch even if its time cost kills the target.
                        stage='drug';s=ok(e.act({kind:'drug',i:0,choices:ids}),'drug');counts.ordersAccepted++;
                        trace.push(status(s,'drug'));
                        if(s.patients[0].status==='deceased')fail('target died');
                        if(c.correctDeviceIds?.length){
                            assert.notEqual(s.patients[0].outcome,'improved','single order fully settled');
                            assert.equal(s.stats.correct_treatments,0);
                            offered(s.options[0].device,c.correctDeviceIds,'device');step('device',c.correctDeviceIds);
                        }
                        stage='settlement';assert.equal(s.patients[0].outcome,'improved');
                        assert.equal(s.stats.correct_treatments,1);
                        assert.equal(s.patients[0].settled_score,45,'primary authored route lost treatment credit');
                        add(counts.ordinaryScores,s.patients[0].settled_score);
                        counts.ordinarySettled++;
                    }else{
                        stage='blocked drug';
                        assert.equal(t.drugBlockReason,c.wardPlan?'ward_plan':'no_route');
                        const saved=e.save, denied=e.act({kind:'drug',i:0,choices:['no_drug']});
                        assert(denied.error,'unavailable ordinary drug command was not rejected');
                        assert.equal(e.save,saved,'rejected command changed saved state');counts.blockedUnchanged++;
                        if(c.correctDeviceIds?.length){
                            offered(s.options[0].device,c.correctDeviceIds,'device');step('device',c.correctDeviceIds);
                        }
                        if(c.wardPlan){
                            admit();exams(c.wardPlan.requiredExamIds);
                            assert.deepEqual(s.options[0].wardPlan.missing,[],'ward prerequisites remain');
                            const best=c.wardPlan.options.filter(x=>x.group==='drug'&&x.points>0&&(!c.wardPlan.combination||x.role==='sedation')).sort((a,b)=>b.points-a.points)[0];
                            const care=c.wardPlan.options.filter(x=>x.group==='care'&&x.points>0);
                            step('ward_plan',[best.id,...(c.wardPlan.combination?['nicardipine_iv']:[]),...care.map(o=>o.id)]);
                            assert(s.patients[0].ward_plan_due_at>0,'ward route did not start');
                            waitWhile(p=>p.ward_plan_due_at>0,'ward plan');assert(s.options[0].wardPlan.complete);
                        }else if(c.carePlan?.some(x=>x.correct)){
                            const id=c.carePlan.find(x=>x.correct).id;
                            offered(s.options[0].care,[id],'care');
                            const before=s.now, priorScore=s.patients[0].settled_score, priorRewards=s.stats.correct_treatments;
                            const fromWard=s.patients[0].slot.startsWith('wd-');
                            step('care',[id]);
                            if(!flags.baseline){
                                assert.equal(s.now,before,'referral order advanced time');
                                assert.equal(s.patients[0].status,'referring');
                                assert.equal(s.patients[0].slot,'','referral retained bed');
                                assert(s.patients[0].pending_referral?.due_at>before,'referral deadline absent');
                                assert.equal(s.patients[0].settled_score,priorScore,'referral scored before deadline');
                                assert.equal(s.stats.correct_treatments,priorRewards,'referral rewarded before deadline');
                                waitWhile(p=>p.pending_referral||p.status==='referring'||p.referral_returning,'referral');
                                assert.equal(s.patients[0].slot.startsWith('wd-'),fromWard,'referral returned to wrong bed type');
                            }
                            assert.equal(s.patients[0].treatment_tier,'referral');
                        }
                        stage='first settlement';assert.equal(s.patients[0].outcome,'improved');
                        assert.equal(s.patients[0].settled_score,45);
                        assert.equal(s.stats.correct_treatments,1);
                        if(c.surgeryPlan?.correctId){
                            admit();const id=c.surgeryPlan.correctId;offered(s.options[0].surgery,[id],'surgery');
                            step('surgery',[id]);waitWhile(p=>p.surgery_until>0,'surgery');
                            assert(s.patients[0].surgery_done);assert.equal(s.stats.successful_surgeries,1);
                        }
                        if(c.reassessment?.options){
                            admit();if(!s.patients[0].interviewed)step('interview');
                            exams(c.reassessment.requiredExamIds);
                            assert.deepEqual(s.options[0].reassessment.missing,[]);
                            const id=c.reassessment.options.find(x=>x.points===10)?.id;
                            assert(id,'no authored full-credit reassessment ID');step('reassess',[id]);
                            assert.equal(s.patients[0].reassessment_result?.points,10);
                        }
                        if(c.needsAdmission)admit();step('discharge');
                        assert.equal(s.patients[0].status,'discharged');assert.equal(s.stats.finished,1);
                        const discharge=s.patients[0].report;
                        assert.equal(discharge.diagnosisReview?.isCorrect,true);
                        assert.equal(discharge.breakdown.find(x=>x.key==='treatment')?.score,45);
                        counts.alternateDischarged++;add(counts.alternateTypes,alternateType(c));
                    }
                    if(flags.baseline && difficulty==='hell' && bothBaseline.has(c.id))fail('expected baseline deadline did not expire');
                }catch(err){
                    const died=err.message==='target died' && s?.patients[0]?.status==='deceased' && s.patients[0].critical &&
                        s.patients[0].countdown<=0 && s.stats.deaths===1 && s.stats.correct_treatments===0;
                    if(died)counts.deaths++;
                    if(!flags.baseline || !died || difficulty!=='hell' || !ordinary || !bothBaseline.has(c.id)){
                        counts.unexpected++;report.failures.push({suite:'matrix',id:c.id,difficulty,stage,message:err.message,trace});
                    }
                }
            }
        }
        // Independent data/coverage oracle: never allow a lost case or missing
        // route to disappear from a 'green' suite when its UI/engine state changes.
        try{
            assert.equal(counts.tested,2032);
            assert(original,'old department matrix not recorded before emergency');
            assert.equal(original.tested,1832);
            assert.deepEqual(cases.filter(c=>c.medicationReviewStatus==='unverified')
                .map(c=>c.id).sort(),['add_oncology_breast_her2','add_oncology_mesothelioma']);
            for (const c of cases.filter(c=>c.medicationReviewStatus==='unverified')) {
                assert.deepEqual(c.correctDrugIds,[]);
                assert.equal(c.carePlan.filter(o=>o.correct).length,1);
            }
            const withdrawn=cases.filter(c=>c.surgeryReviewStatus==='unverified');
            assert.equal(withdrawn.length,48);
            assert(withdrawn.every(c=>!c.surgeryPlan && c.department!=='emergency'));
            assert.deepEqual(original.afterDiagnosis,{available:1209,prerequisites:41,no_route:581,ward_plan:1});
            assert.deepEqual(original.ready,{available:1250,no_route:581,ward_plan:1});
            assert.equal(original.ordersAccepted,1250);assert.equal(original.noDrugOnly,1);
            assert.equal(original.blockedUnchanged,582);assert.equal(original.alternateDischarged,582);
            assert.deepEqual(original.alternateTypes,{IW:1,C:400,CI:144,I:6,CIS:24,CS:7});
            assert.equal(original.deaths,flags.baseline&&difficulty==='hell'?bothBaseline.size:0);
            assert.equal(original.ordinarySettled,1250-original.deaths);
            if(difficulty==='easy')assert.equal(report.easyPsychiatryCrossDifficultyFixtures.length,11);
            assert.deepEqual(counts.afterDiagnosis,{available:1209+emergency.ordinary-emergency.review,prerequisites:41+emergency.review,no_route:581+emergency.noRoute,ward_plan:1+emergency.ward});
            assert.deepEqual(counts.ready,{available:1250+emergency.ordinary,no_route:581+emergency.noRoute,ward_plan:1+emergency.ward});
            assert.equal(counts.ordersAccepted,1250+emergency.ordinary);assert.equal(counts.noDrugOnly,1+emergency.noDrugOnly);
            assert.equal(counts.blockedUnchanged,582+emergency.noRoute+emergency.ward);assert.equal(counts.alternateDischarged,582+emergency.noRoute+emergency.ward);
            // R9's 580 alternate routes + the two audited oncology care routes.
            // Add only independently classified emergency rows.
            const expectedAlternate={IW:1,C:400,CI:144,I:6,CIS:24,CS:7};
            for(const [type,n] of Object.entries(emergency.alternateTypes))expectedAlternate[type]=(expectedAlternate[type]||0)+n;
            assert.deepEqual(counts.alternateTypes,expectedAlternate);
            const expectedDeaths=flags.baseline&&difficulty==='hell'?bothBaseline.size:0;
            assert.equal(counts.deaths,expectedDeaths);assert.equal(counts.ordinarySettled,1250+emergency.ordinary-expectedDeaths);
        }catch(err){counts.unexpected++;report.failures.push({suite:'matrix',difficulty,stage:'coverage oracle',message:err.message});}
        console.log('matrix '+difficulty+' '+JSON.stringify(counts));
    }
}
