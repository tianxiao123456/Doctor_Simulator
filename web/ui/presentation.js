// Simplify player-facing wording without changing source records or diagnosis IDs.
function stripCaseNotes(value) {
    return String(value ?? '')
        .replace(/（(?:留观专用|情境型|虚构情境|虚构补充|预设剧情|经(?:本人)?同意|本人同意)）|【(?:虚构补充|审)】/g, '')
        .replace(/^以下为预设教学病程，不是玩家操作自动产生的结果。\s*/, '')
        .trim();
}

const DIAGNOSIS_COMMENTARY = new Set([
    '待排', '尚不足以单独确诊', '病因待查', '病因待明', '病因待评估', '待评估',
    '待临床确认', '初诊待核', '需纵向确认', '需核实暴露', '需查因', '疑似', '仅此', '原题青春型'
]);

function diagnosisDisplayText(value) {
    return stripCaseNotes(value).replace(/（([^）]+)）|\(([^)]+)\)/g, (group, fullWidth, ascii) => {
        const parts = (fullWidth ?? ascii).split(/[，,；;]/);
        const retained = parts.map(part => part.trim()).filter(part => !DIAGNOSIS_COMMENTARY.has(part));
        if (retained.length === parts.length) return group;
        return retained.length ? '（' + retained.join('，') + '）' : '';
    }).replace(/待排$/, '').trim();
}

function getDeptName(id) {
    const d = DEPARTMENTS.find(d => d.id === id);
    return d ? d.name : id;
}

function getDeptShortName(id) {
    const d = DEPARTMENTS.find(d => d.id === id);
    return d ? d.shortName : id;
}

function getDifficultyMultiplier(diff) {
    const map = { easy: 0.8, normal: 1.0, hard: 1.1, hell: 1.25 };
    return map[diff] || 1.0;
}

function getDifficultyName(diff) {
    return { easy: '简单', normal: '普通', hard: '困难', hell: '地狱' }[diff] || '普通';
}

function formatTime(minutes) {
    const absMin = ((Math.floor(minutes) % (24 * 60)) + 24 * 60) % (24 * 60);
    const h = Math.floor(absMin / 60);
    const m = Math.floor(absMin % 60);
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

function getDisplayFace(faceId, tier) {
    if (faceId) return faceId;
    if (tier <= 0) return 'F0';
    if (tier === 1) return 'F1';
    if (tier === 2) return 'F2';
    if (tier === 3) return 'F3';
    if (tier === 4) return 'F4';
    return 'F5';
}

function getSlotLabel(slotKey) {
    if (!slotKey) return '值班区';
    if (slotKey.startsWith('op-')) {
        return (gameState.shiftType === 'night' ? '急诊留观' : '门诊') + slotKey.replace('op-', '');
    }
    if (slotKey.startsWith('wd-')) return '病房' + slotKey.replace('wd-', '') + '床';
    return slotKey;
}

function getDeptPrimaryName(deptId) {
    const map = { urology: '泌尿外科', general_surgery: '普外科', general_internal: '普内科',
        pulmonology: '呼吸内科', cardiology: '心内科', nephrology: '肾内科', neurology: '神经内科',
        neurosurgery: '神经外科', endocrinology: '内分泌科', gastroenterology: '消化内科', oncology: '肿瘤科',
        immunology: '免疫科', ent: '耳鼻喉科', dermatology: '皮肤科', hematology: '血液科', psychiatry: '精神科',
        hepatobiliary: '肝胆内科', emergency: '急诊科', dept67: '67科'
    };
    return map[deptId] || deptId;
}

function isDeferredCareCase(caseData) {
    return !(caseData?.correctDrugIds || []).length &&
        !(caseData?.correctDeviceIds || []).length;
}

function getSelectedPrescriptionDiagnosis(patient) {
    return (patient?.caseData?.diagnosisOptions || []).find(o=>o.id===patient.diagnosisId) || null;
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function prefersReducedMotion() {
    return gameState.settings.reduceMotion ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function applyStaggerEntrance(root, selector, maxItems = 8) {
    if (!root || prefersReducedMotion()) return;
    const items = Array.from(root.querySelectorAll(selector)).slice(0, maxItems);
    items.forEach((item, index) => {
        item.style.setProperty('--stagger-index', String(index));
        item.classList.add('stagger-enter');
        item.addEventListener('animationend', () => {
            item.classList.remove('stagger-enter');
            item.style.removeProperty('--stagger-index');
        }, { once: true });
    });
}

function applyMotionPreference() {
    document.documentElement.classList.toggle('reduce-motion', !!gameState.settings.reduceMotion);
}

// Medication names in patient records use the authored prescribing context,
// never the currently selected department or an option list that may be closed.
function drugDisplayName(id, caseData) {
    const drug = DRUGS.find(item => item.id === id);
    const local = drug?.prescribingLabels?.[caseData?.department];
    return typeof local === 'string' && local ? local : drug?.displayName || id;
}

function displayDrugOrders(ids, caseData) {
    return (ids || []).map(id => drugDisplayName(id, caseData)).join('、');
}

function deviceRequirementNames(caseData) {
    const name = id => DEVICES.find(item => item.id === id)?.displayName || id;
    return (caseData?.correctDeviceIds || []).map(id => {
        const alternative = caseData.deviceAlternatives?.[id] || [];
        return alternative.length
            ? [id, ...alternative].map(name).join(' / ') + '（任选其一）'
            : name(id);
    }).join('、');
}

function getCorrectTreatmentText(caseData) {
    const drugs = [...new Set((caseData.correctDrugIds || []).map(id => drugDisplayName(id, caseData)).filter(Boolean))].join('、');
    const devices = deviceRequirementNames(caseData);
    if (caseData.wardPlan) {
        const checks = caseData.wardPlan.requiredExamIds?.length ? '并完成指定检查' : '';
        return `确认诊断 → 首诊监护（${devices}）→ 收治入院${checks} → 留观处置（选一种用药并完成配套处置）→ 等待结算`;
    }
    const referral = (caseData.carePlan || []).filter(row => row.correct).map(row => row.label).join(' 或 ');
    const primary = [drugs, devices].filter(Boolean).join('；');
    if (!referral) return primary || '暂不开药';
    const route = `评估转介（${referral}）→ 等待转介完成`;
    if (caseData.department !== 'psychiatry') {
        const support = devices ? `监护与支持（${devices}）→ ` : '';
        return `确认诊断 → ${support}${route}`;
    }
    // Psychiatry allows a direct referral, even when devices are offered.
    if (caseData.correctDrugIds?.length) return `${primary || '药物路线'} 或 ${route}`;
    return devices ? `${route}；可先监护（${devices}）` : route;
}

function getCorrectDiagnosisText(caseData) {
    const option = (caseData.diagnosisOptions || []).find(item => item.correct);
    return option ? diagnosisDisplayText(option.label) : (caseData.title || '未知诊断');
}

function getSurgeryById(surgeryId) {
    return (typeof SURGERIES !== 'undefined' && SURGERIES.find(s => s.id === surgeryId)) || null;
}

function renderFace(faceId, size) {
    const s = size || 32;
    const faces = {
        F0: { bg: '#ffe566', cx: '#333', cy: '#333', mouth: 'arc_smile', extra: '' },
        F1: { bg: '#7dce82', cx: '#333', cy: '#333', mouth: 'smile', extra: '' },
        F2: { bg: '#7ec8e3', cx: '#333', cy: '#333', mouth: 'flat', extra: '' },
        F3: { bg: '#f5a623', cx: '#333', cy: '#333', mouth: 'flat_down', extra: 'brow' },
        F4: { bg: '#e67e22', cx: '#333', cy: '#333', mouth: 'open', extra: 'brow_angry' },
        F5: { bg: '#e74c3c', cx: '#333', cy: '#333', mouth: 'fangs', extra: 'brow_angry' },
        F6: { bg: '#8b2252', cx: '#fff', cy: '#fff', mouth: 'fangs', extra: 'horns' },
        F7: { bg: '#1a1a1a', cx: '#fff', cy: '#fff', mouth: 'zigzag', extra: 'horns' },
        F8: { bg: '#eceff1', cx: '#333', cy: '#333', mouth: 'none', extra: '' },
        F9: { bg: '#CFD8DC', cx: '#333', cy: '#333', mouth: 'tick', extra: '' }
    };
    const f = faces[faceId] || faces.F2;
    let mouthSvg = '';
    if (f.mouth === 'arc_smile') mouthSvg = '<path d="M8,16 Q16,22 24,16" stroke="' + f.cx +
        '" stroke-width="2" fill="none" stroke-linecap="round"/>';
    else if (f.mouth === 'smile') mouthSvg = '<path d="M9,17 Q16,21 23,17" stroke="' + f.cx +
        '" stroke-width="2" fill="none" stroke-linecap="round"/>';
    else if (f.mouth === 'flat') mouthSvg = '<line x1="9" y1="18" x2="23" y2="18" stroke="' + f.cx +
        '" stroke-width="2" stroke-linecap="round"/>';
    else if (f.mouth === 'flat_down') mouthSvg = '<path d="M9,17 Q16,15 23,17" stroke="' + f.cx +
        '" stroke-width="2" fill="none" stroke-linecap="round"/>';
    else if (f.mouth === 'open') mouthSvg = '<ellipse cx="16" cy="20" rx="5" ry="3" fill="' + f.cx +
        '"/>';
    else if (f.mouth === 'fangs') mouthSvg = '<path d="M11,18 L16,14 L21,18 L18,22 L14,22 Z" fill="' + f
        .cx + '"/>';
    else if (f.mouth === 'zigzag') mouthSvg = '<path d="M9,18 L12,16 L14,18 L16,16 L18,18 L20,16 L23,18" stroke="' +
        f.cx + '" stroke-width="2" fill="none" stroke-linecap="round"/>';
    else if (f.mouth === 'tick') mouthSvg = '<path d="M11,18 L15,22 L21,14" stroke="#047857" stroke-width="2.5" fill="none" stroke-linecap="round"/>';
    else mouthSvg = '';

    let extraSvg = '';
    if (f.extra === 'brow') extraSvg =
        '<line x1="9" y1="9" x2="12" y2="11" stroke="' + f.cx +
        '" stroke-width="1.5" stroke-linecap="round"/><line x1="23" y1="9" x2="20" y2="11" stroke="' +
        f.cx + '" stroke-width="1.5" stroke-linecap="round"/>';
    else if (f.extra === 'brow_angry') extraSvg =
        '<line x1="8" y1="9" x2="13" y2="8" stroke="' + f.cx +
        '" stroke-width="1.5" stroke-linecap="round"/><line x1="24" y1="9" x2="19" y2="8" stroke="' +
        f.cx + '" stroke-width="1.5" stroke-linecap="round"/>';
    else if (f.extra === 'horns') extraSvg =
        '<path d="M8,8 L4,2 M24,8 L28,2" stroke="' + f.cx +
        '" stroke-width="2" stroke-linecap="round" fill="none"/>';

    const eyeSvg = f.cy !== '#333' ?
        '<circle cx="11" cy="13" r="2.5" fill="' + f.cx + '"/><circle cx="21" cy="13" r="2.5" fill="' +
        f.cx + '"/>' :
        f.mouth === 'tick' ?
        '<circle cx="11" cy="13" r="2" fill="' + f.cx + '"/><circle cx="21" cy="13" r="2" fill="' + f
        .cx + '"/>' :
        '<circle cx="11" cy="13" r="2.2" fill="' + f.cx +
        '"/><circle cx="21" cy="13" r="2.2" fill="' + f.cx + '"/>';

    return `<svg width="${s}" height="${s}" viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" style="flex-shrink:0;">
      <circle cx="16" cy="16" r="14" fill="${f.bg}" stroke="${f.cx}" stroke-width="1.5"/>
      ${eyeSvg}
      ${mouthSvg}
      ${extraSvg}
    </svg>`;
}
function updateShiftRatingDisplay() {
    const rating = gameState.shiftRating ?? 100;
    const percent = ((100 - rating) / 200) * 100;
    const pointer = document.getElementById('ratingPointer');
    if (pointer) {
        pointer.style.left = `${percent}%`;
    }
    const label = document.getElementById('ratingCurrent');
    if (label) {
        label.textContent = `当班 ${rating > 0 ? '+' : ''}${rating}`;
    }
}

// Only occupied, active charts have a patient panel to jump to.
function getSelectablePatient(patientId) {
    return gameState.patients.find(p => p.uid === patientId && p.status === 'active') || null;
}

function selectPatient(patientId, slotKey) {
    if (!getSelectablePatient(patientId)) return;
    gameState.selectedPatientId = patientId;
    if (typeof openMobileDrawerState === 'function') {
        openMobileDrawerState();
    }
    renderHUD();
    // A jump removes the old DOM (including the message button or bed).
    document.getElementById('leftNarrative')?.focus({preventScroll:true});
    if (typeof notifyTutorialAction === 'function') {
        notifyTutorialAction('select_patient', { patientId, slotKey });
    }
}

function getSelectedPatient() {
    return getSelectablePatient(gameState.selectedPatientId);
}

function getPatientBySlot(slotKey) {
    return gameState.patients.find(p => p.slotKey === slotKey && p.status === 'active') || null;
}

function signedPoints(value) {
    return value > 0 ? '+' + value : String(value);
}

function receiptSummary(receipt) {
    return `当班净变化 ${signedPoints(receipt.ratingNet)} · 总分 ${signedPoints(receipt.scoreNet)} · 查看明细`;
}

function renderDischargeReceipt(r, report, titled = false) {
    if (!r) return '';
    const row = (label, value) => `<div><span>${label}</span><span>${value}</span></div>`;
    const points = signedPoints;
    return `<section class="score-receipt">
        ${titled ? '<h3>结诊结算</h3>' : ''}
        ${row('离院后负荷与床位压力变化', points(r.loadDelta))}
        ${report && r.previousRating ? row('撤销上次完整性奖惩', points(-r.previousRating)) : ''}
        ${report ? row('本次诊断完整性', points(report.ratingDelta)) : ''}
        ${r.adjustment ? row('评分上下限与刷新修正', points(r.adjustment)) : ''}
        ${row('<strong>当班净变化</strong>', `<strong>${points(r.ratingBefore)} → ${points(r.ratingAfter)}（${points(r.ratingNet)}）</strong>`)}
        ${row(report ? '完整性基础分净变化' : (r.baseDelta < 0 ? '不稳定出院基础分' : '出院基础分'), points(r.baseDelta))}
        ${row('<strong>累计总分变化</strong>', `<strong>${r.scoreBefore} → ${r.scoreAfter}（${points(r.scoreNet)}）</strong>`)}

        <p>${r.monitoring ? `离院后 ${r.windowMinutes} 分钟内若恶化返院，另计返院基础分 -50，本次未扣。返院会重新计算在院负荷。` : '本次无恶化返院扣分。'}</p>
    </section>`;
}

// Only used by the discharge receipt and end-of-shift review, never the diagnosis picker.
function renderDiagnosisReview(report, patient) {
    const stored = report?.diagnosisReview;
    const c = patient?.caseData;
    const options = c?.diagnosisOptions || [];
    const selected = stored ? stored.selected : options.find(item => item.id === patient?.diagnosisId)?.label || patient?.diagnosisId;
    const correct = stored?.correct || options.find(item => item.id === c?.correctDiagnosisId)?.label;
    const verdict = stored ? stored.isCorrect : patient?.diagnosisCorrect;
    const result = verdict === true ? '（正确）' : verdict === false ? '（有误）' : '';
    return `
        <div class="review-kv diagnosis-picked ${verdict === true ? 'diagnosis-ok' : verdict === false ? 'diagnosis-missed' : ''}"><strong>你的诊断</strong>${escapeHtml(selected ? diagnosisDisplayText(selected) + result : '未开具诊断')}</div>
        <div class="review-kv diagnosis-reference"><strong>正确诊断</strong>${escapeHtml(correct ? diagnosisDisplayText(correct) : '暂无记录')}</div>
    `;
}

// Authored educational answers are only rendered after discharge or in shift review.
function renderCaseAnswer(patient) {
    const sections = patient?.caseData?.formalChart?.reviewAnswer;
    if (!Array.isArray(sections) || sections.length === 0) return '';
    const rows = sections.map(section => `
        <section class="chart-section">
            <h3>${escapeHtml(section.title)}</h3>
            <p>${escapeHtml(section.text)}</p>
        </section>`).join('');
    return `<details class="review-chart-wrap case-answer">
        <summary>参考答案与解析</summary>
        ${rows}
    </details>`;
}

function openCompletenessDetailModal(report, patient) {
    if (!report) return;
    const ratingSign = report.ratingDelta > 0 ? '+' : '';
    const scoreSign = report.scoreDelta > 0 ? '+' : '';
    const gradeClass = `completeness-grade-${report.gradeLevel || 'pass'}`;
    const breakdownHtml = (report.breakdown || []).map(item => `
        <div class="completeness-row">
            <div class="completeness-row-head">
                <span class="completeness-row-title">${escapeHtml(item.label)}</span>
                <span class="completeness-row-score">${item.score} / ${item.max}</span>
            </div>
            <div class="completeness-row-detail">${escapeHtml(stripCaseNotes(item.detail))}</div>
        </div>
    `).join('');
    const penaltiesHtml = (report.penalties && report.penalties.length > 0)
        ? `<div class="completeness-penalties">
            <h4>额外扣分项</h4>
            ${report.penalties.map(pen => `<div class="completeness-penalty-item"><span>${escapeHtml(pen.reason)}</span><span>-${pen.points} 分</span></div>`).join('')}
        </div>`
        : '';

    showModalHTML(`
        <div class="modal-header">
            <h2 id="completeness-title">诊断完整性明细 · ${escapeHtml(report.patientName)}</h2>
            <button class="modal-close" id="modalClose" aria-label="关闭">×</button>
        </div>
        <div class="modal-body">
            <div class="completeness-summary ${gradeClass}">
                <div class="completeness-score-num">${report.totalScore}<span>分</span></div>
                <div class="completeness-summary-meta">
                    <div class="completeness-grade-badge">${escapeHtml(report.grade)}</div>
                    ${report.rawMax === 90 ? `<div class="completeness-impact">项目合计 ${report.rawScore}/90 · 折合 ${report.baseScore}/100</div>` : ''}
                    <div class="completeness-impact">完整性奖惩 · 当班 ${ratingSign}${report.ratingDelta} / 基础分 ${scoreSign}${report.scoreDelta}</div>
                </div>
            </div>
            ${report.repeatFinish ? '<p class="doctor-note" style="margin:6px 0 8px;">返院重结：仅更新评分，经济与压力不重复计入。</p>' : ''}
            <div class="review-grid diagnosis-comparison">${renderDiagnosisReview(report, patient)}</div>
            ${renderCaseAnswer(patient)}
            ${renderMedicationReviewNote(patient)}
            ${renderDischargeReceipt(report.receipt, report, true)}
            <div class="completeness-list">${breakdownHtml}</div>
            ${penaltiesHtml}
        </div>
        <div class="modal-actions">
            <button class="btn-primary" id="completenessDetailClose">知道了</button>
        </div>
    `, {panelClass:'completeness-panel'});
    document.querySelector('.completeness-panel').setAttribute('aria-labelledby', 'completeness-title');
    document.getElementById('modalClose')?.addEventListener('click', closeModal);
    document.getElementById('completenessDetailClose')?.addEventListener('click', closeModal);
}

function syncDemographicsAge(text, age) {
    if (!text || !Number.isFinite(Number(age))) return text;
    return String(text)
        .replace(/(年龄\s*)\d+(\s*岁)/g, `$1${age}$2`)
        .replace(/(^|[，,；;：:\s]|患者|男性?|女性?)(\d{1,3})(\s*岁)/g, `$1${age}$3`);
}

function syncLeadingAge(text, age) {
    if (!text || !Number.isFinite(Number(age))) return text;
    return String(text).replace(/^((?:患者)?(?:男性?|女性?)?[，,\s]*)\d{1,3}(\s*岁)/, `$1${age}$2`);
}

function effectivePatientOrders(p) {
    // A returning patient shares their chart with the previous discharge. A
    // prior report is not a live order, and two submissions must never be mixed.
    const pending = p.drugsConfirmed || p.devicesConfirmed;
    const drugs = pending ? (p.drugsUsed || []) : (p.settledDrugs || []);
    const devices = pending ? (p.devicesUsed || []) : (p.settledDevices || []);
    const rep = p.status === 'discharged' ? p.lastCompletenessReport : null;
    return {
        drugs: Array.isArray(rep?.finalDrugs) ? rep.finalDrugs : drugs,
        devices: Array.isArray(rep?.finalDevices) ? rep.finalDevices : devices
    };
}

function currentReferralMonitoring(p) {
    return p.treatmentTier === 'monitoring' && p.stabilized && !p.unstable;
}

// Navigation describes existing controls; it never chooses an order or dispatches a clinical action.
function medicationNavigation(p, access = clinicalWorkflowView(p)) {
    const navigation = describeMedicationNavigation(p, access);
    const block = (p.examOvertime && clinicalActionBlock(p, 'physical'))
        || clinicalButtonBlock(p, navigation.actionId);
    return block ? {text:block} : navigation;
}

function describeMedicationNavigation(p, access) {
    const {reason,care} = access;
    if (access.inactive) return {text:'患者当前不在接诊中，暂不能开药。'};
    if (access.inSurgery) return {text:p.surgeryState?.phase === 'preparing' ? '术前准备中，暂不能开药。' : '手术进行中，暂不能开药。'};
    if (access.wardInProgress) return {text:'留观处置执行中。可接诊其他患者，或等待下一事件推进时间。'};
    if (access.ward?.complete) return {text:'治疗已完成。可查看留观记录，再办理出院。'};
    if (access.completed) return {text:'治疗已完成，无需重复开药。'};

    if (access.wardMedication) {
        return {text:'本病例的药物请在「留观处置」中开立。', actionId:'btnWardPlan', label:'打开留观处置'};
    }
    if (p.drugsConfirmed && access.canOrderDevice && !p.devicesConfirmed) {
        return {text:'药物医嘱已记录；确认仪器后结算。', actionId:'btnDevice', label:'打开仪器'};
    }
    if (access.canOrderDrug) {
        const text = p.devicesConfirmed && !p.drugsConfirmed ? '仪器医嘱已记录；开具药物后结算。' : '';
        return {text, actionId:'btnDrug', label:'打开用药'};
    }
    if (reason === 'no_options') return {text:'当前没有可开立的药物选项。'};
    if (access.noOrdinaryRoute) {
        if (access.canOrderDevice && !(currentReferralMonitoring(p) && care)) {
            return {text:'本病例无普通用药方案，可在「仪器」中处置。', actionId:'btnDevice', label:'打开仪器'};
        }
        if (care) {
            const referralBlock = clinicalActionBlock(p, 'care');
            if (referralBlock) return {text:referralBlock};
            // All current non-psychiatry catalogs are specialty catalogs; their care
            // submissions require a confirmed diagnosis. Psychiatry does not impose it.
            if (p.caseData.department !== 'psychiatry' && p.diagnosisCorrect !== true) {
                const text = '本病例无普通用药方案，请先确认诊断，再评估转介。';
                return p.carried ? {text} : {text, actionId:'btnDiag', label:'打开诊断'};
            }
            return {text:'本病例无普通用药方案，可继续「评估转介」。', actionId:'btnCareJump', label:'打开评估转介'};
        }
        return {text:'本病例未设置普通用药方案。'};
    }
    const missing = access.medicationRequirements;
    if (missing.labels.length) {
        const text = '开药前请完成：' + missing.labels.join('、') + '。';
        if (!p.carried && (missing.has(REQUIREMENT_CODE.diagnosis) || missing.has(REQUIREMENT_CODE.correctDiagnosis))) {
            return {text, actionId:'btnDiag', label:'打开诊断'};
        }
        if (missing.has(REQUIREMENT_CODE.interview) && p.caseData.interview) {
            return {text, actionId:'btnInterview', label:'定位知情人访谈', focusOnly:true};
        }
        return {text};
    }
    return {text:'当前没有可开立的药物选项。'};
}

function medicationStatusText(p) {
    return medicationNavigation(p).text;
}

function formatPendingOrderNote(p) {
    if (p.outcome === 'improved') return '';
    const needDrugs = p.options.treatment?.hasDrugRoute;
    const needDevs = (p.caseData?.correctDeviceIds || []).filter(Boolean);
    if (p.drugsConfirmed && needDevs.length > 0 && !p.devicesConfirmed) {
        const drugNames = displayDrugOrders(p.drugsUsed, p.caseData);
        const devNames = gameState.settings?.hintsEnabled
            ? deviceRequirementNames(p.caseData) : '';
        return `已开方（${drugNames}），尚未结算：等待确认仪器${devNames ? `（${devNames}）` : ''}`;
    }
    if (p.devicesConfirmed && needDrugs && !p.drugsConfirmed) {
        return `已启用仪器（${displayOrders(p.devicesUsed || [], DEVICES)}），尚未结算：等待开具药物`;
    }
    return '';
}

function renderMedicationReviewNote(patient) {
    const c = patient?.caseData;
    const note = c?.medicationNote ?? c?.medicationReview;
    return note ? `<details class="review-chart-wrap"><summary>用药方案说明（游戏）</summary>
        <p>${escapeHtml(note)}</p></details>` : '';
}

function formatTreatmentFeedback(p) {
    const credit = p.first_treatment_credit;
    const history = credit ? `保留首次治疗得分 ${credit.score}/45${credit.wrong_dx ? '（当时诊断未确认/有误）' : ''}` : '';
    if (credit && (p.outcome === 'relapsed' || p.outcome === 'improved')) {
        if (p.outcome === 'relapsed') return `病情再次不稳，需重新处置；${history}。`;
        if (p.treatedWrongDx && ['first_line','effective','secondary'].includes(p.treatmentTier)) {
            const c = p.caseData || {};
            const nonCausal = c.treatmentFeedbackKind === 'support' ||
                (c.correctDrugIds?.length === 1 && c.correctDrugIds[0] === 'no_drug') ||
                (p.options?.treatment?.hasDrugRoute === false && c.correctDeviceIds?.length);
            const current = nonCausal ? '本次补救处置已完成' : '本次仅对症改善';
            return `${current}：补救时诊断未确认/有误，非病因治疗；${history}，不重复奖励。`;
        }
        const route = {surgical_rescue:'手术补救', referral:'评估转介', ward_treatment:'留观处置'}[p.treatmentTier] || '补救处置';
        const diagnosis = ['first_line','effective','secondary'].includes(p.treatmentTier) ? '，补救时诊断已确认' : '';
        return `${route}已完成${diagnosis}；${history}，不重复奖励。`;
    }
    if (p.referral) return p.treatmentTier === 'referral'
        ? `已完成评估转介：${p.referral}`
        : `已选转介：${p.referral}。尚未完成评估，可重新选择。`;
    if (p.outcome === 'improved') {
        const authored = p.caseData?.correctDrugIds || [];
        const noDrugCase = authored.length === 1 && authored[0] === 'no_drug';
        const txPts = p.status === 'discharged'
            ? (p.lastCompletenessReport?.breakdown?.[0]?.score ?? p.settledScore) : p.settledScore;
        const scoreTag = txPts > 0 ? ` ${txPts}/45` : '';
        const dxNote = p.treatedWrongDx ? '；诊断未确认/有误，治疗分折减 15' : '';
        if (noDrugCase) {
            return `暂不开药方案已选（游戏计分${scoreTag}${dxNote}），仍按本关流程完善检查与专科评估`;
        }
        if (p.caseData?.treatmentFeedbackKind === 'support') {
            return `支持处置完成（游戏阶段，非病因治疗${scoreTag}${dxNote}），仍按本关交接要求处理`;
        }
        const c = p.caseData || {};
        const hasDrugRoute = p.options?.treatment?.hasDrugRoute ?? [
            c.correctDrugIds, c.effectiveDrugIds, c.secondaryDrugIds, c.effectiveRegimens
        ].some(ids => ids?.length);
        if (!hasDrugRoute && c.correctDeviceIds?.length && !c.carePlan?.length && !c.wardPlan) {
            return `仪器处置完成（游戏阶段${scoreTag}${dxNote}）`;
        }
        if (p.treatedWrongDx) {
            return `对症改善（非病因治疗：诊断未确认/有误，折减 -15，不计入病因治疗${scoreTag}）`;
        }
        if (p.treatmentTier === 'secondary') {
            return `病因治疗好转（次选方案${scoreTag}）`;
        }
        return `病因治疗好转（一线/等效方案${scoreTag}）`;
    }
    if (p.options.wardPlan && p.outcome === 'partial' && p.stabilized) return '首诊监护已完成，仍需完成留观治疗';
    if (p.outcome === 'partial' && ['monitoring', 'monitoring_interrupted'].includes(p.treatmentTier)) {
        if (!currentReferralMonitoring(p)) return '需重新落实床旁监护后再转介；' + (history || '先前监护已计分（25/45）');
        const required = p.caseData?.correctDeviceIds || [];
        const classifications = required.map(id => DEVICES.find(d => d.id === id)?.category);
        const monitor = classifications.includes('监护');
        const other = classifications.some(category => category !== '监护');
        const stage = monitor
            ? (other ? '已完成监护与其他仪器处置' : '已完成监护稳定')
            : '已完成辅助仪器处置（检查/支持/操作等）';
        return `${stage}，仍需评估转介${history ? '；' + history : '（25/45）'}`;
    }
    if (p.outcome === 'partial') return '治疗不完整：已包含部分有效药物/仪器，但未构成完整方案';
    if (p.outcome === 'worsened') return '治疗后病情加重';
    return '';
}

function renderVisitSupplement(p) {
    const sections = [];
    function addNote(title, text) {
        sections.push(`<section><h4>${title}</h4><p>${escapeHtml(text)}</p></section>`);
    }
    if (p.hasSeenPhysicalExam) {
        addNote('本次查体', chartText(p,p.caseData.physicalExam) || '已完成查体');
    }
    if (p.examsDone.length) {
        const rows = p.examsDone.map(exam => {
            // Keep simulated reports distinct from actual case findings.
            const example = exam.result === '检查结果已回报（示例）';
            return `<div><dt>${escapeHtml(exam.displayName)}</dt>
                <dd>${example ? '<span class="chart-example">已回报（示例）</span>' : renderLabResult(exam)}</dd></div>`;
        }).join('');
        sections.push(`<section><h4>已回报检查 <span>${p.examsDone.length} 项</span></h4>
            <dl class="chart-results">${rows}</dl></section>`);
    }
    if (p.diagnosisId) {
        const diagnosis = p.caseData.diagnosisOptions.find(d => d.id === p.diagnosisId);
        addNote('值班医师诊断', diagnosisDisplayText(diagnosis?.label || p.diagnosisId));
    }
    const { drugs: shownDrugs, devices: shownDevices } = effectivePatientOrders(p);
    if (shownDrugs.length) addNote('用药', displayDrugOrders(shownDrugs, p.caseData));
    if (shownDevices.length) addNote('仪器', displayOrders(shownDevices, DEVICES));
    if (p.consultCompleted) addNote('会诊', '已完成');
    const pendingNote = formatPendingOrderNote(p);
    if (pendingNote) addNote('待结算医嘱', pendingNote);
    const feedback = formatTreatmentFeedback(p);
    if (feedback) addNote('治疗反馈', feedback);
    if (p.inSurgery && p.surgeryState) {
        addNote(surgeryStageName(p.surgeryState.phase), `${p.surgeryState.displayName}（${surgeryStageTiming(p.surgeryState)}）`);
    }
    if (p.surgeryHistory?.length) {
        const rows = p.surgeryHistory.map(s => `<div><dt>${escapeHtml(s.completedAt)}</dt>
            <dd>${escapeHtml(s.summary)}</dd></div>`).join('');
        sections.push(`<section><h4>手术记录</h4><dl class="chart-results chart-operations">${rows}</dl></section>`);
    }
    return `<section class="chart-supplement"><h3>本次就诊补充</h3>
        ${sections.join('') || '<p>暂无补充记录。</p>'}</section>`;
}

const CHART_PHYSICIANS = Object.freeze([
    '沈闻笙', '许以宁', '周叙白', '顾知微', '陆清禾',
    '林予川', '叶听澜', '程映竹', '温叙言', '梁见秋'
]);

function chartPhysician(caseId) {
    // Stable pseudo-random assignment: all views and old saves agree for a case ID.
    let hash = 2166136261;
    for (const ch of String(caseId)) {
        hash = Math.imul(hash ^ ch.codePointAt(0), 16777619);
    }
    hash ^= hash >>> 16;
    return CHART_PHYSICIANS[(hash >>> 0) % CHART_PHYSICIANS.length];
}

function renderPatientChart(p, body, type = p.slotKey?.startsWith('wd-') ? 'admission' : 'outpatient', animate = false) {
    const caseData = p.caseData;
    const chart = {chiefComplaintFormal: caseData.chiefComplaint, presentIllness: caseData.medicalRecord, ...caseData.formalChart};
    const commonFields = [
        ['chiefComplaintFormal', '主诉'],
        ['presentIllness', '现病史'],
        ['pastHistory', '既往史'],
        ['allergyHistory', '过敏史']
    ];
    const admissionExtraAfterAllergy = [
        ['personalHistory', '个人史'],
        ['maritalObstetricHistory', p.sex === 'female' ? '婚育史/月经史' : '婚育史'],
        ['familyHistory', '家族史']
    ];
    const afterAllergy = [
        ['physicalExam', '体格检查']
    ];
    const admissionExam = [['specialtyExam', '专科情况']];
    const ending = [
        ['preArrivalImpression', '初步诊断（接诊前印象）'],
        ['arrivalPlanNote', '处理意见'],
        ['recordSignedBy', '医师签名']
    ];

    // Some authored forms repeat the live bedside examination verbatim.
    // Keep distinct pre-arrival observations, but not copies of an unperformed
    // action (including a specialist excerpt pasted into the physical section).
    const tidyFinding=v=>String(v||'').replace(/[\s，。；、：,.;:]/g,'').toLowerCase();
    const withheld=p.hasSeenPhysicalExam || gameState.screen==='shift_review'?'':tidyFinding(caseData.physicalExam);
    const withheldSection=v=>{
        const text=tidyFinding(v);
        return text && withheld && (text===withheld ||
            (Math.min(text.length,withheld.length)>=10 && (text.includes(withheld)||withheld.includes(text))));
    };
    const inFolder = !!body.closest?.('.patient-folder');
    const fields = [];
    // Folder mast already carries these two facts. Outside the folder keep the traditional form.
    if (!inFolder) fields.push(['__visitTime', '就诊时间'], ['__deptLabel', '科别']);
    if (type === 'admission') fields.push(['demographics', '一般项目']);
    fields.push(...commonFields);
    if (p.interviewed && caseData.interview) {
        chart.__interview = `${caseData.interview.speaker}：${caseData.interview.text}`;
        fields.push(['__interview', '知情人访谈']);
    }
    if (type === 'admission') fields.push(...admissionExtraAfterAllergy);
    fields.push(...afterAllergy);
    fields.push(['mentalStateExam', '精神状态检查'], ['medicationHistory', '用药史'], ['developmentHistory', '发育史']);
    if (type === 'outpatient' && chart.reproductiveContext) fields.push(['reproductiveContext', '月经与生育相关史']);
    if (type === 'admission') fields.push(...admissionExam);
    fields.push(['arrivalTestsRecorded', '到院已完成检查'], ...ending);
    if (gameState.screen === 'shift_review') {
        fields.push(['archivedExamEvidence', '旧病历辅助检查记录']);
        fields.push(['followupNote', '急诊病程续记']);
    }
    let html = `<div class="chart-type-switch" role="group" aria-label="病历类型">
        <button data-chart-type="outpatient" class="${type === 'outpatient' ? 'selected' : ''}" aria-pressed="${type === 'outpatient'}">门急诊</button>
        <button data-chart-type="admission" class="${type === 'admission' ? 'selected' : ''}" aria-pressed="${type === 'admission'}">入院记录</button>
    </div>`;
    fields.forEach(([key, label]) => {
        let value = key === '__visitTime' ? formatTime(p.visitMinutes ?? gameState.gameMinutes) :
            key === '__deptLabel' ? getDeptName(caseData.department || gameState.department) :
            key === 'recordSignedBy' ? chartPhysician(caseData.id ?? p.case) :
            chart[key];
        if (!value && key === 'demographics') {
            value = `${p.sex === 'female' ? '女' : '男'}，年龄 ${p.age} 岁；病史由本人或家属陈述。`;
        }
        if (!value) return;
        if (['physicalExam','specialtyExam','mentalStateExam'].includes(key) && withheldSection(value)) return;
        if (key === 'demographics') value = syncDemographicsAge(value, p.age);
        else if (key === 'presentIllness' || key === 'chiefComplaintFormal') value = syncLeadingAge(value, p.age);
        if (!['__visitTime','__deptLabel','demographics','recordSignedBy'].includes(key)) value=chartText(p,value);
        html += `<section class="chart-section"><h3>${label}</h3><p>${escapeHtml(stripCaseNotes(value))}</p></section>`;
    });
    if (inFolder) {
        const narrative=syncLeadingAge(caseData.medicalRecord || '',p.age);
        if (narrative && narrative!==syncLeadingAge(chart.presentIllness || '',p.age)) {
            html += '<section class="chart-section"><h3>病历原文</h3><p>'+escapeHtml(chartText(p,narrative))+'</p></section>';
        }
        if (typeof renderEarnedInsightNotes==='function') html+=renderEarnedInsightNotes(p);
    }
    if (gameState.screen === 'shift_review') html += renderCaseAnswer(p);
    const source = chart.sourceNote || caseData.sourceNote;
    html += `${renderVisitSupplement(p)}
    <footer class="chart-footnote">
        ${source ? `<p>${escapeHtml(source)}</p>` : ''}
        <p>游戏病例，仅供模拟体验，不作为诊疗建议。</p>
    </footer>`;
    body.innerHTML = html;
    if (gameState.settings.abbrevTipsEnabled) body.querySelectorAll('p:not(.chart-footnote p),dt,dd').forEach(markAbbreviations);
    body.dataset.chartType = type;
    body.querySelectorAll('[data-chart-type]').forEach(button => {
        button.addEventListener('click', () => {
            const nextType = button.dataset.chartType;
            if (nextType === type) return;
            renderPatientChart(p, body, nextType, animate);
            body.scrollTop = 0;
            body.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
        });
    });
    if (animate) applyStaggerEntrance(body, '.chart-section', 8);
}

// The desk reads the current patient projection only. No simulated example values or new orders.
function patientPaperDocuments(p) {
    const esc = escapeHtml;
    const f = p.caseData.formalChart || {};
    const excerpt = value => String(value || '').replace(/\s+/g,' ').trim();
    const field = (label,value) => value ? '<section class="chart-section"><h3>'+esc(label)+'</h3><p>'+esc(value)+'</p></section>' : '';
    const masked = value => value ? chartText(p,value) : '';
    const nameOf = examLabeler(p.options.exam);
    const reports = (p.examsDone || []).map(e => ({...e, displayName:nameOf(e)}));
    const imaging = e => /超声|(?:^|[^a-z])(?:ct|mri|cxr|dr|x[- ]?ray)(?:[^a-z]|$)|磁共振|核磁|造影|摄片|[胸骨]片|影像|X线/i.test(e.displayName+' '+e.id.replace(/_/g,' '));
    function reportSheet(kind, label, rows) {
        // Use only explicit direction marks on returned values. Do not infer disease
        // from a number, truncate a negation or promote uncertain phrases to alerts.
        let flagged='';
        for (const e of rows) {
            if (completedReportState(e)!=='reported') continue;
            const clause=String(e.result || '').split(/[；;，,。\n]/).find(s => /[↑↓]/.test(s) && s.trim().length<=28);
            if (clause) { flagged=clause.trim(); break; }
        }
        const completed = rows.filter(e => completedReportState(e)==='reported');
        const measured = completed.find(e => e.observation?.value != null);
        const singleImaging=kind==='imaging' && rows.length===1;
        const shortFinding = kind==='imaging' && rows.length>1 && completed.map(e=>excerpt(e.result))
            .find(text=>text && text.length<=24);
        const summary=flagged || (measured ? measured.displayName+' '+measured.observation.value+
            (measured.observation.unit?' '+measured.observation.unit:'') : '') || shortFinding ||
            (rows.length>1?rows.length+' 项已回报':'');
        const timestamps=rows.map(e=>e.completedAt).filter(Number.isFinite);
        const time=timestamps.length ? formatTime(Math.max(...timestamps)) : '';
        return {kind,label,summary,time,tone:flagged?'warning':'neutral',
            title:singleImaging?rows[0].displayName:kind==='imaging'?'影像检查报告':'检验与检查报告',
            singleImaging, render:body=>{
                const isTable=kind==='lab', table=document.createElement(isTable?'table':'dl');
                table.className='chart-results paper-results';
                let rowsEl=table;
                if(isTable) {
                    table.setAttribute('aria-label','已回报的检验与检查');
                    table.innerHTML='<thead><tr><th scope="col">项目</th><th scope="col">报告结果</th></tr></thead>';
                    rowsEl=table.createTBody();
                }
                for (const e of rows) {
                    const row=document.createElement(isTable?'tr':'div');
                    const name=document.createElement(isTable?'th':'dt'), result=document.createElement(isTable?'td':'dd');
                    if(isTable)name.scope='row';
                    name.textContent=e.displayName;
                    // A single imaging result already names the modality in the
                    // page heading. Keep the DL label accessible but do not print it again.
                    if (singleImaging) name.classList.add('folder-report-duplicate-label');
                    if (e.result==='检查结果已回报（示例）') result.textContent='已回报（示例）';
                    else result.innerHTML=renderLabResult(e);
                    if (gameState.settings.abbrevTipsEnabled) {
                        if(!singleImaging)markAbbreviations(name); markAbbreviations(result);
                    }
                    result.querySelectorAll('.lab-abnormal-text').forEach(sign=>{
                        if(/^↓+$/.test(sign.textContent))sign.classList.add('paper-low');
                    });
                    if (e.observation && e.observation.value != null) {
                        const value=document.createElement('span');value.className='paper-measured';
                        value.textContent=String(e.observation.value)+(e.observation.unit?' '+e.observation.unit:'');
                        name.append(' ',value);
                    }
                    row.append(name,result); rowsEl.append(row);
                }
                body.append(table);
            }};
    }
    const lab=reports.filter(e=>!imaging(e)), image=reports.filter(imaging);
    const note = (k,label)=>field(label,masked(f[k]));
    const history=note('pastHistory','既往病史')+note('allergyHistory','过敏史')+note('medicationHistory','用药史');
    const physical=p.hasSeenPhysicalExam ? masked(p.caseData.physicalExam) : '';
    const interview=p.interviewed && p.caseData.interview ? masked(p.caseData.interview.speaker+'：'+p.caseData.interview.text) : '';
    const vitalReading=String(physical).match(/(?:体温|血压|心率)\s*[：:]?\s*\d+(?:\.\d+)?(?:\s*\/\s*\d+)?\s*(?:℃|°C|mmHg|次\s*\/\s*分(?:钟)?|bpm)/i);
    const nursing=field('本次查体',physical)+field('已完成知情人访谈',interview);
    const docs=[{kind:'chart',label:'病历',identity:[getSlotLabel(p.slotKey),p.name].filter(Boolean).join(' · '),summary:excerpt(masked(p.caseData.chiefComplaint))||'接诊记录',title:'接诊病历',
        time:Number.isFinite(p.visitMinutes)?formatTime(p.visitMinutes):'',
        render:body=>renderPatientChart(p,body,undefined,false)}];
    if (lab.length) docs.push(reportSheet('lab','检验单',lab));
    if (image.length) docs.push(reportSheet('imaging','影像单',image));
    if (nursing) docs.push({kind:'vitals',label:'床旁记录',title:'查体与床旁记录',summary:vitalReading?.[0] || (physical?'查体已完成':'访谈已完成'),html:nursing});
    if (history) docs.push({kind:'history',label:'病史便签',title:'既往史与过敏史',summary:excerpt(masked(f.allergyHistory)) || '既往病史',html:history});
    return docs;
}

// Two HUD slots, one patient-scoped reader. Tabs are pinned above the narrative;
// each available document has a real, viewport-size sheet. Only the current and
// travelling documents carry content; inactive planes are inert paper stock.
const FOLDER_TITLES = Object.freeze({chart:'病历',lab:'检验',imaging:'影像',vitals:'床旁',history:'病史'});
let inlinePapers = null;
function paperPatientKey(p) { return p && [p.uid,p.caseData.id,p.visitMinutes].join(':'); }

function mountPatientFolder(p, tabsHost, bodyHost, state) {
    const docs = patientPaperDocuments(p);
    const tabs = document.createElement('div');
    tabs.className = 'patient-folder-tabs';
    tabs.setAttribute('role','tablist'); tabs.setAttribute('aria-label','患者档案分类');
    const folder = document.createElement('section');
    folder.id = 'fullChartBody'; folder.className = 'patient-folder';
    const archive = !bodyHost.closest('#narrativeScroll');
    const prefix = archive ? 'archived-file' : 'patient-file';
    // These original DOM nodes own live clinical / disclosure controls. Moving them
    // at the apex preserves their listeners and guarantees one live ID per control.
    const identity = bodyHost.querySelector('.folder-page-identity') || document.createElement('div');
    if (archive) { identity.className='folder-page-identity archived-identity'; identity.textContent=p.name+' · '+getSlotLabel(p.slotKey); }
    const updates = bodyHost.querySelector('.folder-page-updates');
    const liveContext=[identity,updates].filter(Boolean);
    function inertCopy(source) {
        const clone=source.cloneNode(true);
        clone.removeAttribute('id');clone.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));
        clone.setAttribute('aria-hidden','true');clone.inert=true;
        clone.dataset.paperCopy='';return clone;
    }
    const nodes = new Map();
    for (const doc of docs) {
        const tab = document.createElement('button');
        tab.type = 'button'; tab.className = 'patient-folder-tab'; tab.dataset.kind = doc.kind;
        tab.id = prefix+'-tab-'+doc.kind; tab.setAttribute('role','tab');
        tab.setAttribute('aria-controls',prefix+'-page-'+doc.kind);
        tab.setAttribute('aria-label',doc.label);tab.title=doc.label+'（← 上一张，→ 下一张）';
        tab.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight Home End');
        const label = document.createElement('span');
        label.className = 'folder-tab-label'; label.textContent = FOLDER_TITLES[doc.kind];
        tab.append(label); tabs.append(tab);
        // Each tab has a stable, uniquely referenced panel; inactive panels contain no report data.
        const pane = document.createElement('div');
        pane.id = prefix+'-page-'+doc.kind; pane.className='folder-sheet folder-backing-sheet'; pane.dataset.kind = doc.kind;
        pane.inert=true;pane.setAttribute('aria-hidden','true');
        pane.setAttribute('role','tabpanel'); pane.setAttribute('aria-labelledby',tab.id); pane.tabIndex = 0;
        folder.append(pane);
        nodes.set(doc.kind,{tab,pane,doc});
    }
    tabsHost.replaceChildren(tabs); bodyHost.replaceChildren(folder);
    state.tabs=tabs; state.folder=folder;
    const order=[...nodes.values()];
    if (state.order) order.sort((a,b)=>{
        const idx=k=>state.order.includes(k)?state.order.indexOf(k):docs.length;
        return idx(a.doc.kind)-idx(b.doc.kind);
    });
    folder.style.setProperty('--sheet-count',order.length);
    function pose(node,depth) {
        // Geometry is in local CSS pixels (not zoomed screen pixels). Differently
        // coloured top edges remain visible, without displacing mobile text by five rows.
        const sign={chart:-1,lab:1,imaging:-1,vitals:1,history:-1}[node.doc.kind]||1;
        const tilt=depth?sign*(.17+depth*.10):sign*.09;
        return {x:depth*(sign*.55),y:-depth*3.3,angle:tilt,scale:1};
    }
    function matrix(a) {return 'translate3d('+a.x+'px,'+a.y+'px,0) rotate('+a.angle+'deg) scale('+a.scale+')';}
    function stack() {
        order.forEach((node,depth)=>{
            node.pane.dataset.depth=String(depth);
            node.pane.style.zIndex=String(order.length-depth);
            node.pane.style.transform=matrix(pose(node,depth));
        });
        state.order=order.map(n=>n.doc.kind);
    }
    stack();
    const motions=new Set();
    function cancelMotions(){ for(const a of motions)a.cancel();motions.clear(); }
    let current = null, busy=false, disposed=false, flight=null;
    function phase(name) {
        busy=name!=='idle';
        folder.dataset.phase=name; folder.dataset.busy=String(busy); tabs.dataset.busy=String(busy);
        folder.setAttribute('aria-busy',String(busy));
        if (current) current.pane.inert=busy;
    }
    function show(item,preserveOld=false) {
        const old=current;
        if(old && old.doc.kind==='chart')state.chartType=old.pane.querySelector('.paper-entry')?.dataset.chartType;
        if(!item.pane.querySelector('.paper-entry')) populate(item);
        // Keep the old printed sheet visible during landing, without duplicating
        // IDs, listeners or accessible status announcements while both papers cross.
        if(preserveOld && old)for(const el of liveContext)if(old.pane.contains(el))el.replaceWith(inertCopy(el));
        item.pane.querySelectorAll('[data-paper-copy]').forEach(n=>n.remove());
        item.pane.prepend(identity);
        if(updates)item.pane.append(updates);
        if(old && old!==item && !preserveOld)old.pane.replaceChildren();
        current=item; state.kind=item.doc.kind;
        order.splice(order.indexOf(item),1);order.unshift(item);stack();
        tabs.dataset.kind=item.doc.kind; folder.dataset.kind=item.doc.kind;
        for (const node of nodes.values()) {
            const active=node===item;
            node.tab.setAttribute('aria-selected',String(active)); node.tab.tabIndex=active?0:-1;
            node.pane.className='folder-sheet '+(active?'patient-folder-panel':'folder-backing-sheet');
            node.pane.inert=!active||busy;
            node.pane.setAttribute('aria-hidden',String(!active));
            node.pane.tabIndex=active?0:-1;
        }
    }
    function populate({doc,pane}) {
        // Keep the report title clear of time/metadata on thin screens. textContent
        // is also used for every untrusted clinical string outside the established renderers.
        const header=document.createElement('header'); header.className='folder-page-head';
        const title=document.createElement('h3'); title.textContent=doc.title;
        if(doc.singleImaging && gameState.settings.abbrevTipsEnabled)markAbbreviations(title);
        const meta=document.createElement('small');
        meta.className='folder-page-meta';
        const dept=getDeptName(p.caseData.department || gameState.department);
        meta.textContent=[dept,doc.time].filter(Boolean).join(' · ');
        meta.setAttribute('aria-label',[dept?'科别：'+dept:'',doc.time?(doc.kind==='chart'?'就诊时间：':'回报时间：')+doc.time:''].filter(Boolean).join('，'));
        header.append(title,meta); pane.append(header);
        if (doc.kind==='chart') {
            const statement = p.caseData.patientStatement || p.caseData.chiefComplaint;
            if (statement) {
                const quote=document.createElement('blockquote'); quote.className='folder-quote';
                const who=document.createElement('strong'); who.textContent='患者自述';
                const words=document.createElement('p'); words.textContent=statement;
                quote.append(who,words); pane.append(quote);
            }
        } else if (doc.summary) {
            const brief=document.createElement('p'); brief.className='folder-brief';
            if(doc.tone==='warning') brief.classList.add('folder-alert');
            brief.textContent=doc.summary; pane.append(brief);
        }
        const entry=document.createElement('div'); entry.className='paper-entry'; pane.append(entry);
        if(doc.kind==='chart') renderPatientChart(p,entry,state.chartType,false);
        else if(doc.render) doc.render(entry);
        else if(doc.html) entry.innerHTML=doc.html;
    }

    // Publish after both motion stages (or the immediate reduced-motion
    // equivalent). Initial mounting, selecting the same sheet and a cancelled
    // transition never collapse another patient's clinical controls.
    const turned=()=>{if(!archive&&!disposed&&folder.isConnected)
        bodyHost.dispatchEvent(new CustomEvent('patient-page-turned',{bubbles:true}));};
    function animate(pane,frames,timing) {
        const a=pane.animate(frames,{...timing,fill:'both'});
        motions.add(a);return a;
    }
    async function select(requested,{focus=false,switched=false}={}) {
        const target=nodes.get(requested) || (requested==='lab'&&nodes.get('imaging')) || nodes.get('chart');
        if (busy || disposed) return;
        function focusTarget(){if(focus||tabs.contains(document.activeElement))target.tab.focus({preventScroll:true});}
        if(current===target){if(switched)target.pane.scrollTop=0;focusTarget();return;}
        if(current&&switched)closeAbbrevPopover();
        if(!current||!switched||prefersReducedMotion()||!target.pane.animate){
            const changed=!!current&&switched;show(target);target.pane.scrollTop=0;focusTarget();if(changed)turned();return;
        }
        const old=current,base=new Map(order.map((node,i)=>[node,pose(node,i)]));
        const width=Math.max(1,target.pane.offsetWidth), height=Math.max(1,target.pane.offsetHeight);
        const lift=Math.min(30,Math.max(13,height*.09)), distance=width*.75;
        const apex={x:distance,y:-lift,angle:7,scale:1.03};
        const rest='0 3px 5px rgba(32,45,38,.15),0 1px 0 rgba(32,45,38,.22)';
        const air='0 18px 25px rgba(28,40,34,.28),0 5px 8px rgba(28,40,34,.20)';
        const frame=(pos,shadow)=>({transform:matrix(pos),...(shadow?{boxShadow:shadow}:{})});
        const value=getComputedStyle(folder).getPropertyValue('--flip-duration').trim();
        const total=Math.max(550,Math.min(650,(value.endsWith('ms')?parseFloat(value):1000*parseFloat(value))||600));
        // In the clipped reading surface a sheet pulled right from behind a
        // stationary, opaque foreground would be invisible. Fan the remaining
        // real stack left in counter-motion so the extraction is visibly continuous.
        const displaced=node=>{const start=base.get(node);return {...start,x:start.x-width*.27,y:start.y+3,angle:start.angle-.8};};
        phase('lift');state.pendingKind=target.doc.kind;target.tab.classList.add('folder-picked');
        target.pane.className='folder-sheet folder-transit-sheet';target.pane.inert=true;
        try {
            populate(target);target.pane.prepend(inertCopy(identity));
            if(updates)target.pane.append(inertCopy(updates));target.pane.scrollTop=0;
            const timing={duration:total*.45,easing:'cubic-bezier(.40,.02,.65,1)'};
            for(const node of order)if(node!==target)
                animate(node.pane,[frame(base.get(node)),frame(displaced(node))],timing);
            flight=animate(target.pane,[
                frame(base.get(target),rest),
                {offset:.52,...frame({x:distance*.44,y:-lift*1.38,angle:3.8,scale:1.018},air)},
                frame(apex,air)
            ],timing);
            await flight.finished;
            if(disposed||!folder.isConnected)return;
            // All writes occur in one rendering step at the apex. Only now is
            // this same physical leaf promoted. Others keep their pixels and
            // settle to *new* depth offsets rather than disappearing / jumping.
            cancelMotions();show(target,true);phase('land');focusTarget();
            const settle={duration:total*.55,easing:'cubic-bezier(.22,1,.36,1)'};
            for(const [i,node] of order.entries())if(node!==target)
                animate(node.pane,[frame(displaced(node)),frame(pose(node,i))],
                    {...settle,easing:'cubic-bezier(.21,1.08,.36,1)'});
            flight=animate(target.pane,[
                frame(apex,air),
                {offset:.59,...frame({x:distance*.30,y:-lift*.88,angle:2.3,scale:1.012},air)},
                frame(pose(target,0),rest)
            ],settle);
            await flight.finished;
        } catch(error) {
            if(!disposed&&folder.isConnected&&current!==target)show(target);
            if(error.name!=='AbortError')console.warn('Folder transition unavailable:',error.name);
        } finally {
            cancelMotions();flight=null;
            if(!disposed&&folder.isConnected){
                for(const node of order)if(node!==current){node.pane.replaceChildren();node.pane.scrollTop=0;}
                phase('idle');state.pendingKind=null;target.tab.classList.remove('folder-picked');
                if(current===target)turned();
                if(tabs.contains(document.activeElement)&&document.activeElement!==current.tab)current.tab.focus({preventScroll:true});
            }
        }
    }
    for (const [kind,{tab}] of nodes) tab.addEventListener('click',()=>select(kind,{switched:true}));
    // The narrow exposed edges are an optional pointer target in addition to
    // the full-size labelled tabs. Back sheets stay inert; never make hidden
    // report controls clickable or rely on a 3px strip as the only hit target.
    function exposedAt(px,py){
        if(busy||disposed||document.elementFromPoint(px,py)!==folder)return null;
        for(const [i,node] of order.entries()){
            if(!i)continue;
            const r=node.pane.getBoundingClientRect(),w=node.pane.offsetWidth,h=node.pane.offsetHeight;
            if(!w||!h||px<r.left||px>r.right||py<r.top||py>r.bottom)continue;
            // Hit the rotated stock rectangle rather than its AABB. Scale from
            // its projected width so the same physical sheet works at UI zoom.
            const a=pose(node,i).angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
            const zoom=r.width/(Math.abs(w*c)+Math.abs(h*s));
            const x=(px-r.left-r.width/2)/zoom,y=(py-r.top-r.height/2)/zoom;
            if(Math.abs(c*x+s*y)<=w/2 && Math.abs(-s*x+c*y)<=h/2)return node.doc.kind;
        }
        return null;
    }
    folder.addEventListener('click',e=>{
        const kind=exposedAt(e.clientX,e.clientY);
        if(kind)select(kind,{switched:true});
    });
    // Chromium can retarget a finger tap to the neighbouring foreground
    // panel and shift the synthetic click by several pixels. Use the original
    // pointer coordinate, but only commit on an actual tap (never a drag).
    // Listeners live on this mount's folder + tabs parent and are discarded
    // with the HUD/modal DOM; they cannot affect another patient or viewport.
    const surface=bodyHost.closest('#narrativeScroll,.paper-modal')||folder;
    let edgeTap=null,consumed=null;
    surface.addEventListener('pointerdown',e=>{
        consumed=null;edgeTap=null;
        if(e.pointerType!=='touch'||!e.isPrimary)return;
        const kind=exposedAt(e.clientX,e.clientY);
        if(kind)edgeTap={id:e.pointerId,x:e.clientX,y:e.clientY,kind};
    },true);
    surface.addEventListener('pointermove',e=>{
        if(edgeTap?.id===e.pointerId && Math.hypot(e.clientX-edgeTap.x,e.clientY-edgeTap.y)>8)edgeTap=null;
    },true);
    surface.addEventListener('pointercancel',()=>{edgeTap=null;},true);
    surface.addEventListener('pointerup',e=>{
        const tap=edgeTap;edgeTap=null;
        if(!tap||tap.id!==e.pointerId||Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>8||exposedAt(tap.x,tap.y)!==tap.kind)return;
        consumed={x:e.clientX,y:e.clientY,until:performance.now()+450};select(tap.kind,{switched:true});
    },true);
    surface.addEventListener('click',e=>{
        if(consumed && e.detail>0 && performance.now()<consumed.until && Math.hypot(e.clientX-consumed.x,e.clientY-consumed.y)<25){
            consumed=null;e.preventDefault();e.stopPropagation();
        }
    },true);
    tabs.addEventListener('keydown',e=>{
        if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey) return;
        const index=docs.findIndex(d=>d.kind===current.doc.kind), count=docs.length;
        let target;
        switch(e.key) {
        case 'ArrowRight': target=(index+1)%count;break;
        case 'ArrowLeft': target=(index+count-1)%count;break;
        case 'Home': target=0;break;
        case 'End': target=count-1;break;
        default:return;
        }
        e.preventDefault(); select(docs[target].kind,{focus:true,switched:true});
    });
    phase('idle');select(state.kind);
    state.dispose=()=>{disposed=true;cancelMotions();};
    return select;
}

function closePatientPapers() {
    // Called when the HUD loses its patient or is disposed. Never mutate the save.
    if (inlinePapers) {
        inlinePapers.dispose?.();
        inlinePapers.tabs?.remove(); inlinePapers.folder?.remove();
        inlinePapers=null;
    }
}
function restorePatientPaperHost(p) {
    const host=document.getElementById('patientPaperHost'), tabsHost=document.getElementById('patientFolderTabsHost');
    if (!p || !host || !tabsHost || host.dataset.patientId!==String(p.uid)) {closePatientPapers();return;}
    const key=paperPatientKey(p);
    if (inlinePapers?.key!==key) {
        closePatientPapers();
        inlinePapers={key,kind:'chart'};
    }
    const state=inlinePapers;
    if (state.folder?.parentNode===host && state.tabs?.parentNode===tabsHost) return;
    if (state.kind==='chart') state.chartType=state.folder?.querySelector('.patient-folder-panel .paper-entry')?.dataset.chartType;
    // A clinical HUD refresh during a flight restores the intended tab rather
    // than replaying animation against detached patient nodes.
    state.kind=state.pendingKind||state.kind;state.pendingKind=null;state.dispose?.();
    state.select=mountPatientFolder(p,tabsHost,host,state);
}
function openFullChart(patientId,initialKind='chart') {
    const p=gameState.patients.find(pp=>pp.uid===patientId);
    if(!p) return;
    const host=document.getElementById('patientPaperHost');
    if(host?.dataset.patientId===String(p.uid)) {
        restorePatientPaperHost(p);
        inlinePapers?.select(initialKind,{focus:true,switched:true});
        return;
    }
    // A historical, non-HUD reader must not switch the live patient's record.
    if(gameState.screen==='game')return;
    const title='病例 · '+p.name+' · '+getSlotLabel(p.slotKey);
    showModalHTML('<div class="modal-header"><h2>'+escapeHtml(title)+'</h2><button class="modal-close" id="modalClose" aria-label="关闭病历">×</button></div>'+
        '<div class="archived-folder-tabs"></div><div class="modal-body archived-folder-pages"></div>'+
        '<div class="modal-actions"><button class="btn-secondary" id="fullChartClose">关闭</button></div>',{panelClass:'paper-modal'});
    const modal=document.querySelector('#modalBackdrop .paper-modal');
    mountPatientFolder(p,modal.querySelector('.archived-folder-tabs'),modal.querySelector('.archived-folder-pages'),{kind:initialKind});
    document.getElementById('fullChartClose').addEventListener('click',closeModal);
    document.getElementById('modalClose').addEventListener('click',closeModal);
}

// Interpret only the returned report. Never use the case answer or unreleased results.
function plainLabGuideEnabled() {
    const mode = gameState.settings.plainLabGuide || 'auto';
    return mode === 'on' || (mode === 'auto' && ['easy','normal'].includes(gameState.difficulty));
}

const LAB_MEANINGS = [
    [/^(ecg|holter|exercise_ecg)$|心电图/i, '心电图记录心跳节律。ST 段变化可能与心肌供血有关。'],
    [/^(ctn|trop|ck_mb)$|肌钙蛋白/i, '这类指标升高可提示心肌受损，连续测量的变化很重要。'],
    [/^(bnp|nt_probnp)$|利钠肽/i, '数值升高提示心脏泵血时可能承受了更大的负荷。'],
    [/^d_dimer$|二聚体/i, '血块分解会释放这种物质。升高时要留意血栓线索，单项不能确定原因。'],
    [/^(echo|tee|gim_echo|onc_echo)$|超声心动/, '看看心脏的结构、泵血能力和瓣膜开合是否受影响。'],
    [/^(abg|spo2)$|血气|血氧/, '关注血液中的氧是否充足。血气还可反映呼吸排出二氧化碳的能力。'],
    [/^cbc$|血常规/, '白细胞与免疫反应有关，血红蛋白反映携氧能力，血小板参与止血。'],
    [/^(renal|egfr|bun)$|肾功能|肌酐/, '这组指标反映肾脏过滤血液、清除废物的能力。'],
    [/^(liver|hepatic|lf_panel)$|肝功/, '看肝细胞有没有受损，以及胆汁排出是否顺畅。'],
    [/^(tsh|ft4)$|甲状腺功能/, '反映甲状腺激素的调节情况，可能影响心跳、体温和精力。'],
    [/^cxr$|胸片|胸部CT|胸部 CT/, '留意肺部阴影、胸腔积液以及心影大小的变化。'],
    [/^(ct_head|head_ct)$|头颅/, '留意颅内出血、组织受压或供血变化的迹象。'],
    [/^psych_mood$|情绪|情感/, '关注情绪变化持续了多久，以及睡眠和日常活动是否受到影响。'],
    [/^(cmp|electrolytes|magnesium)$|电解质/, '血液里的盐分失衡可能影响心跳、肌肉和神经活动。'],
    [/^(crp|esr)$|反应蛋白/, '升高可能提示身体正在发生炎症，不能单靠它确定部位。'],
    [/^(glu|hba1c|gtt)$|血糖/, '这项检查帮助判断身体调节血糖的情况。'],
    [/^(coag|pt_inr)$|凝血/, '关注血液凝固的速度，结合出血或血栓线索判断。'],
    [/^ua$|尿常规|尿蛋白/, '尿里的血细胞或蛋白可提供肾脏和尿路的线索。'],
    [/肺功能|呼气|通气/, '反映空气进出肺部是否顺畅。'],
    [/培养|病原体|核酸/, '看样本里是否检出特定病原体，还要对照取样部位和症状。'],
    [/活检|病理|细胞学/, '显微镜下的细胞外形和组织排列有助于判断病变性质。'],
    [/抗体|免疫/, '反映免疫系统的反应，需要结合受影响的部位判断。'],
    [/^(phq9|gad7|ymrs|ybocs|panss|mmse_moca|psych_.*)$|量表|评估|访谈|精神检查/, '对照患者平时的状态，关注症状频率和对生活的影响。'],
    [/听力|声导抗|听阈/, '结合两耳的差异，了解声音传入和感知是否受到影响。'],
    [/脑电图|^eeg$/, '记录脑部电活动，帮助判断症状是否与异常放电有关。'],
    [/骨髓|血涂片/, '观察血细胞的数量、形态和成熟程度，寻找造血方面的线索。'],
    [/皮肤镜|皮损/, '从皮损的形状、分布和表面变化中寻找线索。'],
    [/镜检|内镜|肠镜|胃镜|喉镜/, '观察局部表面有无损伤、异常组织或通道变窄。'],
    [/超声|CT|磁共振|造影|影像|X 线/, '对照症状位置，看看局部结构或血流有没有变化。']
];

const LAB_SIGN = /[↑↓]+|动态上升|升高|增高|偏高|下降|降低|偏低|高于参考上限|低于参考下限|(?:超出|超过|低于|高于)正常范围|中重度|重度|现实检验受损|明显受损|意识障碍|阳性|[（(][+＋]+[）)]|ST\s*段?(?:明显|持续性)?(?:抬高|压低)|减弱|增大|积液|梗死|出血|占位|狭窄|危急(?:值)?|异常|增多|减少|增厚|扩张|肿大|堵塞|闭塞|水肿|窦速|过速|过缓|受限|缺氧|不规则|不正常|血栓|结节|肿块|坏死|梗阻|贫血|(\d+(?:\.\d+)?)\s*→\s*(\d+(?:\.\d+)?)/gi;
// 只使用本次已回报的量表。练习不读取未开项目的结果，也不替玩家下诊断。
const SCALE_REVIEW = {
    phq9: ['情绪和兴趣', '回看情绪低落、兴趣减少的频率，再对照患者描述的睡眠和精力。'],
    gad7: ['焦虑和担忧', '回看担忧是否难以控制，以及紧张是否影响日常活动。'],
    panss: ['阳性、阴性和一般精神症状', '这里的阳性和阴性指不同类型的表现。分别核对异常体验、主动性和情感表达。'],
    ymrs: ['躁狂表现', '把活动量、说话速度和睡眠需求与患者平时的状态对照。'],
    ybocs: ['强迫观念与行为', '区分反复出现的想法和重复动作，再核对耗时与困扰程度。'],
    mmse_moca: ['认知表现', '对照定向、记忆和注意表现，先确认使用的是哪种量表，避免直接混比分数。']
};
// The engine marks this exam completed even when the case has no authored value.
function completedReportState(exam) {
    const text = String(exam.result ?? '').trim();
    if (text === '暂无检查结果') return 'missing';
    if (!text || /已回报无值|未实施或未出值|检查结果已回报（示例）/.test(text)) return 'placeholder';
    if (!Object.hasOwn(SCALE_REVIEW, exam.id)) return 'reported';
    // A caveat about another scale or an optional interview does not invalidate a
    // completed primary report. For partial PANSS retain observations, not a full quiz.
    const own = exam.id.split('_');
    const namedScales = s => s.toLowerCase().replace(/[-\s]/g,'').match(/phq9|gad7|panss|ybocs|ymrs|mmse|moca/g) || [];
    const namesOwn = namedScales(text).some(name => own.includes(name));
    const clauses = text.split(/[，,；;。\n]/).filter(clause => {
        const mentioned = namedScales(clause);
        return !/^\s*(?:补充|附加|可选)(?:家属)?(?:访谈|检查|条目)/.test(clause) &&
            (!namesOwn || !mentioned.length || mentioned.some(name => own.includes(name)));
    });
    if (clauses.some(s => /无法(?:可靠)?完成|无法配合评估|无法可靠判定|不具备完成.{0,18}的条件|暂不适合直接按.{0,18}解读|测验结果不可靠|条目无法完整评定|条目多数无法引出|(?:条目|分量表|评分|问卷结果)[^，；。]{0,12}(?:未(?:评估|评定|评分|评|测(?:量)?|能评(?:估|定)?)|无法评(?:估|定)?|缺失|不完整)|(?:仅|只)(?:能)?(?:完成|评估|记录|评定)(?:部分|[阳阴]性)(?:量表|分量表|条目|项目)/.test(s)))
        return 'limited';
    if (clauses.some(s => /未施测|未实施|不适用|未采标本|未完成|未做|示例/.test(s))) return 'placeholder';
    return 'reported';
}
function reviewableScales(patient) {
    return patient.examsDone.filter(e => Object.hasOwn(SCALE_REVIEW, e.id) && typeof e.result === 'string' &&
        completedReportState(e) === 'reported');
}
function openScaleReview(patient) {
    const reports = reviewableScales(patient);
    let index = 0, correct = 0;
    function ask() {
        const report = reports[index];
        const ids = Object.keys(SCALE_REVIEW);
        const pos = ids.indexOf(report.id);
        const answers = [report.id, ids[(pos+1)%ids.length], ids[(pos+3)%ids.length]];
        const shift = Math.floor(Math.random()*3);
        answers.push(...answers.splice(0, shift));
        showModal(`量表复盘 · ${index+1} / ${reports.length}`,
            `${escapeHtml(report.displayName)} 主要评估哪方面？<br>练习不消耗班次时间，不影响得分。`,
            answers.map(id => ({label:SCALE_REVIEW[id][0], action() {
                const hit = id === report.id;
                if (hit) correct++;
                const [topic, note] = SCALE_REVIEW[report.id];
                const last = ++index === reports.length;
                showModal(hit ? '回答正确' : '再看一下这份报告',
                    `<strong>${topic}</strong> · ${note}<br><br>本次回报 · ${escapeHtml(report.result)}<br><br>已答对 ${correct} / ${index} 题`,
                    [{label:last ? '返回病历' : '下一题', action:last ? closeModal : ask}]);
            }})));
    }
    if (reports.length) ask();
}


// A keyword anywhere in a narrative is not an overall verdict. Only a complete,
// explicitly scoped conclusion gets a whole-report badge. Everything else stays neutral
// at report level; explicit observations can still be highlighted within the source.
function reportVerdict(exam, text) {
    const line = text.trim().replace(/^【游戏模拟(?:检查|化验)】\s*/, '').replace(/[。.!！]+$/, '').trim();
    const subject = /^(?:(?:本次|本项|该项|本份)?(?:检查|检验|报告|量表|评估)(?:结果|结论)?|(?:各|全部|所有)(?:项|指标|项目|条目))\s*[：:]?\s*(?:均|整体|总体)?\s*/;
    let value = line.replace(subject,'');
    // The catalog's full item name (or its own parenthesized label) can explicitly
    // identify the entire current exam. Never infer from other analytes or subscales.
    const names = String(exam.displayName || '').split(/[（(）)]/).map(x=>x.trim()).filter(x=>x.length>1).sort((a,b)=>b.length-a.length);
    const scoped = line.replace(/^(?:本次|本项|该项)/,'');
    const named = names.find(name=>scoped.toLowerCase().startsWith(name.toLowerCase()));
    if (named) value = scoped.slice(named.length).replace(/^(?:面板|筛查|检查|检验|检测|评估)?(?:结果|结论)?\s*[：:]?\s*(?:均|整体|总体)?\s*/,'');
    if (/^(?:正常(?:范围(?:内)?)?|在正常范围内?|在参考范围内|参考范围内|未见(?:明显)?异常|阴性)$/.test(value))
        return 'normal';
    if (/^(?:明确异常|异常|阳性|危急值)$/.test(value)) return 'abnormal';
    return null;
}
// completedAt is historical. Today's skills can change the projected time
// for a new order, so never use that projection as time already spent.
function missingReportText(exam) {
    const en = gameState.settings.language === 'en';
    const at = Number.isFinite(exam.completedAt) ? formatTime(exam.completedAt) + ' ' : '';
    return at + (en ? 'Completed. Waiting time applied. No interpretable result is available for this case.'
        : '检查已回报，已计入等待时间。本关无可判读结果。');
}

function renderLabResult(exam) {
    const text = String(exam.result ?? '');
    const state = completedReportState(exam);
    if (state === 'missing') {
        return '<span class="lab-plain-note">' + escapeHtml(missingReportText(exam)) + '</span>';
    }
    if (!plainLabGuideEnabled() || text === '检查结果已回报（示例）') return escapeHtml(text);
    if (state === 'limited') {
        const status = gameState.settings.language === 'en' ? 'This report does not support a complete scale interpretation.' : '通俗解读：本次量表不足以作完整判读，请以报告原文为准。';
        return escapeHtml(text) + '<span class="lab-plain-note">' + status + '</span>';
    }
    if (state === 'placeholder' || /已回报无值|未实施或未出值|未实施|不适用|未采标本|未做该检查/.test(text)) {
        return escapeHtml(text) + '<span class="lab-plain-note">通俗解读：本项没有可用的检查结果，不能据此判断是否正常。</span>';
    }
    let cursor = 0, html = '', urgent = false;
    for (const match of text.matchAll(LAB_SIGN)) {
        const prefix = text.slice(0, match.index).split(/[，,。；;：:\n]|但|而/).pop();
        const suffix = text.slice(match.index+match[0].length).split(/[，,。；;：:\n]|但|而/)[0];
        if (/不能排除|尚不能排除|无法排除|未排除|是否|不确定|待(?:复核|核实|确认)|可能|疑似|未证实/.test(prefix+match[0]+suffix)) continue;
        if (/(未见|未发现|未提示|无|没有|否认|排除|不伴|不支持|未达|未出现|未|非)[^，。；]{0,14}$/.test(prefix) &&
            !/不能排除|未排除|无法排除/.test(prefix)) continue;
        if (prefix.endsWith('不') && /^(?:增多|升高|增高|降低|减少|扩张)$/.test(match[0])) continue;
        if (match[1] && Number(match[2]) <= Number(match[1])) continue;
        if (match[0] === '阳性' && (/革兰(?:氏)?$/.test(prefix) ||
            /^(?:条目|(?:分)?量表|(?:精神病性)?症状|[、，,和与及]阴性(?:[、，,和与及]一般)?(?:精神)?(?:症状|条目|量表))/.test(text.slice(match.index + match[0].length)))) continue;
        const critical = /危急|梗死|闭塞|ST\s*段?抬高|↑↑|↓↓/i.test(match[0]) ||
            /大量|严重|显著|急性/.test(prefix.slice(-4));
        urgent ||= critical;
        html += escapeHtml(text.slice(cursor, match.index)) +
            '<span class="lab-abnormal-text' + (critical ? ' is-critical' : '') + '">' + escapeHtml(match[0]) + '</span>';
        cursor = match.index + match[0].length;
    }
    const normalItemsOnly = exam.id === 'panss' && /[阳阴]性(?:条目|(?:分)?量表)(?:均)?(?:在)?正常/.test(text);
    const verdict = reportVerdict(exam, text);
    const normal = verdict === 'normal' && !cursor;
    const abnormal = verdict === 'abnormal';
    const meaning = LAB_MEANINGS.find(([pattern]) => pattern.test(exam.id) || pattern.test(exam.displayName))?.[1];
    const note = normalItemsOnly ? '这里的正常仅指报告所述条目，不能外推为整份量表的结论。' :
        normal ? '这项检查未提示明确异常，仍需对照症状和其他检查。' :
        meaning || (cursor ? '标出的变化是进一步判断的线索，请对照主诉、查体和前后结果。' : '请结合主诉和查体判断，单项结果不足以确定病因。');
    const badge = normal ? '<span class="lab-abnormal-badge is-normal">正常</span>' :
        abnormal ? '<span class="lab-abnormal-badge' + (urgent ? ' is-critical' : '') + '">' + (urgent ? '重点关注' : '异常') + '</span>' : '';
    return badge + html + escapeHtml(text.slice(cursor)) + '<span class="lab-plain-note">通俗解读：' + note + '</span>';
}

// Different catalogue entries can share both title and duration. Keep the
// game's ID visible through selection and results without revealing the key.
function examLabeler(choices) {
    const seen = new Set(), duplicates = new Set();
    for (const {displayName} of choices) {
        if (seen.has(displayName)) duplicates.add(displayName);
        seen.add(displayName);
    }
    return item => duplicates.has(item.displayName)
        ? item.displayName + '（' + item.id + '）' : item.displayName;
}

function renderLabRow(exam) {
    const value = exam.observation;
    const observation = value ? '（' + escapeHtml(String(value.value) + ' ' + (value.unit || '')) + '）' : '';
    return '<p>· <strong>' + escapeHtml(exam.displayName) + '</strong>' + observation + '：' + renderLabResult(exam) + '</p>';
}

const PATIENT_LINES = {
    physical: ['医生，检查完我心里踏实多了。', '大夫，我这情况严重吗？'],
    improved: ['舒服多了，没刚才那么难受了！', '感觉稳下来了，谢谢大夫！'],
    stabilized: ['感觉缓过来了……刚才吓死我了。', '喘过气来了……刚才吓死我了。'],
    lab: ['检查单出来了，大夫快帮我看看。', '大夫，检查结果怎么样？']
};

function patientReaction(before, p) {
    if (!before || before.case !== p.case || p.status !== 'active') return '';
    if (before.critical && !before.stabilized && p.stabilized)
        return PATIENT_LINES.stabilized[Number(/喘|呼吸|气短/.test(p.caseData.chiefComplaint))];
    const variant = Number(p.uid) % 2;
    if (before.outcome !== 'improved' && p.outcome === 'improved') return PATIENT_LINES.improved[variant];
    if (!before.physical && p.physical) return PATIENT_LINES.physical[Number(p.critical || p.severity >= 3)];
    if (p.exams.length > before.exams.length || before.status !== 'active' && p.exams.length) return PATIENT_LINES.lab[variant];
    return '';
}
