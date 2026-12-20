"""Build fictional lab-only returns, separate from recommendations and real-world reference ranges."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / 'database'
ALIASES = {'bun':'renal', 'electrolytes':'cmp', 'trop':'ctn', 'lf_panel':'hepatic'}
LABS = set('ua cbc renal egfr cmp abg ck ctn bnp d_dimer hba1c glu ketone tsh ft4 anca anti_gbm ana coag crp lip amy lipase hepatic plasma_osmo uric_acid hcg hiv_screen pt_inr ferritin serum_iron urine_protein albumin culture_blood culture_sputum gas_stool complement'.split())
LABEL = '【游戏模拟化验】'
SOURCE = {
'ua': '尿蛋白、尿糖和尿酮体阴性；尿沉渣未见明显异常。',
'cbc': '白细胞、血红蛋白及血小板未见明显异常；分类未见明显左移。',
'renal': '尿素氮与肌酐未见明显异常。',
'egfr': '随肌酐回报；本关未见提示明显滤过功能下降的结果。',
'cmp': '钠、钾、氯及碳酸氢盐未见明显偏离。',
'abg': '酸碱状态无明显偏移；未见明显二氧化碳潴留或低氧。',
'ck':'总肌酸激酶未见明显升高。', 'ctn':'肌钙蛋白未见明显升高；仅记录本次采样。',
'bnp':'BNP 未见明显升高。','d_dimer':'D-二聚体未见明显升高；单项回报不作排除判断。',
'hba1c':'糖化血红蛋白未见明显升高。','glu':'血糖未见明显升高或降低。',
'ketone':'血酮体未见明显升高。','tsh':'促甲状腺激素未见明显偏离。','ft4':'游离甲状腺素未见明显偏离。',
'anca':'ANCA 筛查未检出。','anti_gbm':'抗 GBM 抗体未检出。','ana':'抗核抗体筛查未见明确阳性反应。',
'coag':'凝血酶原时间及活化部分凝血活酶时间未见明显延长；INR 无明显偏离。',
'crp':'C 反应蛋白未见明显升高。','lip':'总胆固醇、甘油三酯及低密度脂蛋白胆固醇未见明显升高。',
'amy':'血淀粉酶未见明显升高。','lipase':'血脂肪酶未见明显升高。',
'hepatic':'转氨酶、胆红素及胆汁淤积相关指标未见明显偏离。',
'plasma_osmo':'血浆渗透压未见明显偏离。','uric_acid':'血尿酸未见明显升高。',
'hcg':'本次 hCG 未检出；仅为该关卡的模拟回报。',
'hiv_screen':'联合筛查无反应；仅记录本次模拟筛查。',
'pt_inr':'凝血酶原时间未明显延长，INR 无明显偏离。',
'ferritin':'铁蛋白未见提示明显铁储备耗竭的结果。','serum_iron':'血清铁未见明显降低。',
'urine_protein':'留取的定量标本未见明显蛋白排泄增多。',
'albumin':'血清白蛋白未见明显降低。','culture_blood':'本次模拟回报：未见细菌生长。',
'culture_sputum':'本次未取得合格痰标本，无可判读结果。','gas_stool':'粪便隐血试验阴性。',
'complement':'C3、C4 未见明显降低。',
}
COHORTS = {
'infection': 'neph_pyelo_01 neuro_meningitis_01 endo_adrenal_crisis_01 gi_ibd_01 gi_age_01 onc_fn_01 pulm_cap_01 ent_epiglottitis_01 ent_otitis_01 ent_tonsillitis_01 derm_erysipelas_01 derm_impetigo_01 gim_fever_01 gim_septic_shock_01 gim_uti_01 gs_appendicitis_01 gs_cholecystitis_01 gs_perforation_01 gs_strangulated_obstruction_01 gs_abscess_01 hep_cholangitis_01 hep_cholangitis_septic_01'.split(),
'renal': 'neph_hyperkalemia_01 neph_obstructive_01 neph_oxalate_aki_01 neph_pulmonary_renal_01 neph_rhabdo_01 neph_dkd_01 neph_hyperuricemia_ckd_01 onc_tls_01 imm_anca_01 hem_ttp_01 gim_septic_shock_01'.split(),
'low_hb': 'neph_dkd_01 gi_ugib_01 gi_variceal_bleed_01 onc_rectal_01 hem_aml_01 hem_anemia_01 hem_aplastic_01 hem_ttp_01 hem_megaloblastic_01 hem_warfarin_bleed_01'.split(),
'liver': 'gi_variceal_bleed_01 hep_aclf_enceph_01 hep_cholangitis_01 hep_cholangitis_septic_01 hep_enceph_01 hep_hbv_flare_01 hep_dili_01 hep_pbc_01'.split(),
'clot': 'gi_variceal_bleed_01 hem_warfarin_bleed_01 hep_aclf_enceph_01'.split(),
'hyper': 'endo_dka_01 endo_dka_critical_01 endo_t2dm_01 neph_dkd_01'.split(),
'resp': 'pulm_asthma_01 pulm_massive_pe_01 pulm_resp_failure_01 pulm_status_asthmaticus_01 ent_airway_01 ent_epiglottitis_01 gim_anaphylaxis_01'.split(),
}
def belongs(group,i): return i in COHORTS[group]

def fabricate(i, sex, key, available):
    if key == 'hcg' and sex != 'female':
        return '本关该患者未安排妊娠筛查；本项按不适用回报，不生成浓度。'
    if key == 'pt_inr' and 'coag' in available:
        return 'PT／INR 与同次凝血面板为同一份标本，详见该面板回报；不另造重复数值。'
    if key == 'coag' and 'pt_inr' in available:
        return 'PT／INR 已单列于同次凝血记录；该小项不另生成第二组数值。'
    if key == 'egfr' and 'renal' in available:
        if belongs('renal',i):
            return '同次肾功能有异常。急性变化或透析状态下，本关不另给可用于分期的估算值。'
        return '详见同次尿素氮及肌酐回报；本关未单列估算值。'
    if key == 'culture_sputum':
        if i in ['pulm_cap_01','pulm_copd_stable_01','gim_flu_01','gim_fever_01']:
            return '本关送检痰标本未得到可明确报告的优势病原；不判定为排除感染。'
        return SOURCE[key]
    if key == 'cbc' and belongs('infection',i):
        if i=='onc_fn_01': return '白细胞减少，以中性粒细胞降低为主。'
        return '白细胞计数偏高，以中性粒细胞为主。' if not belongs('low_hb',i) else '白细胞升高，血红蛋白偏低。'
    if key == 'cbc' and belongs('low_hb',i):
        return '血红蛋白偏低；分型以病例内的血常规和相关检查为准。'
    if key == 'crp' and belongs('infection',i):
        return 'C 反应蛋白升高，与本关炎症表现一致。'
    if key in ('renal','egfr') and belongs('renal',i):
        return '估算滤过率提示下降；急性变化时不单用本值分期。' if key=='egfr' else '肌酐、尿素氮升高。'
    if key in ('hepatic','albumin') and belongs('liver',i):
        if key=='albumin':
            if i in ['hep_aclf_enceph_01','hep_enceph_01','hep_pbc_01','gi_variceal_bleed_01']: return '白蛋白较低。'
            return '白蛋白未见明显偏离；与胆红素及转氨酶结果分别记录。'
        return '胆红素升高；分型详见本关已有肝功能项目。'
    if key in ('coag','pt_inr') and belongs('clot',i):
        return '凝血酶原时间延长，INR 升高；具体指标以病例给出的单列回报为准。'
    if key in ('glu','hba1c') and belongs('hyper',i):
        return '本次血糖升高。' if key=='glu' else '糖化血红蛋白升高。'
    if key == 'ketone' and i in ['endo_dka_01','endo_dka_critical_01']:
        return '血酮体升高。'
    if key == 'abg' and belongs('resp',i):
        return '提示低氧；不以本项补写单独判定通气衰竭。'
    if key == 'abg' and (i in ['endo_dka_01','endo_dka_critical_01','gim_septic_shock_01','gs_strangulated_obstruction_01']):
        return '酸碱结果提示代谢性酸负荷增加。'
    if key == 'ctn' and i in ['card_acs_01','card_stemi_shock_01']:
        return '肌钙蛋白升高。'
    if key == 'bnp' and i in ['card_chf_01','card_stemi_shock_01']:
        return 'BNP 升高。'
    if key == 'd_dimer' and i in ['pulm_pe_01','pulm_massive_pe_01']:
        return 'D-二聚体升高，报告仅作为病例线索。'
    if key in ('tsh','ft4') and i in ['endo_hyperthyroid_01','endo_hypothyroid_01']:
        direction = ('降低' if key=='tsh' else '升高') if i=='endo_hyperthyroid_01' else ('升高' if key=='tsh' else '降低')
        return f'{"TSH" if key=="tsh" else "FT4"} {direction}。'
    if key == 'ck' and i=='neph_rhabdo_01': return '总肌酸激酶明显升高。'
    if key == 'urine_protein' and i in ['neph_ns_edema_01','neph_dkd_01','imm_sle_ln_01','neph_pulmonary_renal_01']:
        return '尿蛋白排泄增多。'
    if key == 'ua':
        if i in ['neph_ns_edema_01','neph_dkd_01','imm_sle_ln_01','neph_pulmonary_renal_01']: return '尿蛋白阳性；定量另见同批相关项目。'
        if i in ['gim_uti_01','neph_pyelo_01']: return '尿沉渣白细胞增多。'
        if i=='neph_rhabdo_01': return '尿隐血阳性，红细胞镜检所见不足以单独解释试纸反应。'
        if i in ['endo_dka_01','endo_dka_critical_01']: return '尿糖阳性，尿酮体阳性。'
    if key=='gas_stool' and i in ['gi_ugib_01','gi_variceal_bleed_01','onc_rectal_01','gi_ibd_01']: return '粪便隐血试验阳性。'
    if key=='gas_stool' and i in ['gs_strangulated_obstruction_01','gs_asbo_01','onc_mbo_01']: return '本关急诊时段未取得可供检测的粪便标本；无正式结果。'
    if key in ['amy','lipase'] and i=='gi_pancreatitis_01': return '血'+('淀粉酶' if key=='amy' else '脂肪酶')+'升高。'
    if key=='albumin' and i in ['neph_ns_edema_01','neph_dkd_01']: return '白蛋白降低。'
    if key=='plasma_osmo':
        if i in ['endo_dka_01','endo_dka_critical_01','endo_cdi_01']: return '渗透压偏高。'
        if i=='gim_hyponatremia_01': return '渗透压偏低。'
    if key in ['ferritin','serum_iron'] and i=='hem_anemia_01': return ('铁蛋白' if key=='ferritin' else '血清铁')+'降低。'
    if key=='complement' and i in ['imm_lupus_crisis_01','imm_sle_ln_01']: return 'C3、C4 偏低。'
    if key=='ana' and i in ['imm_lupus_crisis_01','imm_sle_ln_01','imm_pss_01']: return '抗核抗体筛查阳性；不由此单项确定诊断。'
    if key=='crp' and i=='derm_zoster_01': return 'C 反应蛋白 3.2 mg/L；本关标注 0–5 mg/L，未升高。'
    return SOURCE[key]

def main():
    read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8'))
    g=read('general.json')
    psy=read('psychiatry/cases.json')
    extra=read('psychiatry/exams.json')['resultsByCase']
    old={c['id']:c for c in [*g['cases'],*psy]}
    manual=read('simulated-lab-refinements.json')
    output={'fillsByCase':{}, 'refinementsByCase':{}}
    for i, adjustments in sorted(manual.items()):
        local={e['id']:e['result'] for e in old[i]['exams']}
        for id, val in sorted(adjustments.items()):
            assert ALIASES.get(id,id) in LABS or id=='tdm_lithium_valproate'
            assert val and local[id] != val
            output['refinementsByCase'].setdefault(i,{})[id]={'prior':local[id],'result':LABEL+val}
    for c in g['cases']:
        i=c['id']
        known={ALIASES.get(e['id'],e['id']): e['result'] for e in c['exams'] if e['result'].strip()}
        assert not LABS-set(SOURCE)
        out=output['fillsByCase'][i]={}
        for key in sorted(LABS-known.keys()):
            out[key]=LABEL+fabricate(i,c['sex'],key,known)
    # The existing psychiatry exception is deliberately not assigned the shared workup table.
    psyitems={x['id'] for x in read('psychiatry/exams.json')['checks']}
    for c in psy:
        if c.get('fixedName'): continue
        known={x['id'] for x in c['exams'] if x.get('result','').strip()}|extra[c['id']].keys()
        assert (psyitems & (LABS | ALIASES.keys() | {'tdm_lithium_valproate'})) <= known,c['id']
    (ROOT/'simulated-labs.json').write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(f"{sum(len(x) for x in output['fillsByCase'].values())} canonical fills; {sum(len(x) for x in output['refinementsByCase'].values())} contextual refinements")
if __name__=='__main__': main()
