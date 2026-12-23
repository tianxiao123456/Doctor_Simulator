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
        hepatobiliary: '肝胆内科'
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

function getCorrectTreatmentText(caseData) {
    const names = [];
    (caseData.correctDrugIds || []).forEach(id => {
        const drug = DRUGS.find(item => item.id === id);
        if (drug && !names.includes(drug.displayName)) names.push(drug.displayName);
    });
    (caseData.correctDeviceIds || []).forEach(id => {
        const device = DEVICES.find(item => item.id === id);
        if (device && !names.includes(device.displayName)) names.push(device.displayName);
    });
    return names.length ? names.join('；') : '暂不开药';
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

function selectPatient(patientId, slotKey) {
    const p = gameState.patients.find(pp => pp.uid === patientId);
    if (!p || (p.status !== 'active' && p.status !== 'waiting')) return;
    gameState.selectedPatientId = patientId;
    if (typeof openMobileDrawerState === 'function') {
        openMobileDrawerState();
    }
    renderHUD();
    if (typeof notifyTutorialAction === 'function') {
        notifyTutorialAction('select_patient', { patientId, slotKey });
    }
}

function getSelectedPatient() {
    return gameState.patients.find(p => p.uid === gameState.selectedPatientId && p.status === 'active') ||
        null;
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
    const rep = p.lastCompletenessReport;
    const drugs = (Array.isArray(rep?.finalDrugs) && rep.finalDrugs.length)
        ? rep.finalDrugs
        : (p.settledDrugs?.length ? p.settledDrugs : (p.drugsUsed || []));
    const devices = (Array.isArray(rep?.finalDevices) && rep.finalDevices.length)
        ? rep.finalDevices
        : (p.settledDevices?.length ? p.settledDevices : (p.devicesUsed || []));
    return { drugs, devices };
}

// Operational feedback only: do not expose the correct medication or device answer.
function medicationStatusText(p) {
    const policy = p.options.treatment || {};
    const ward = p.options.wardPlan;
    const reason = policy.drugBlockReason;
    if (p.inSurgery || reason === 'surgery') return '手术进行中，暂不能开药。';
    if (ward?.until || reason === 'ward_in_progress') return '留观处置执行中，暂不能更改医嘱。';
    if (p.status !== 'active' || reason === 'inactive') return '患者当前不在接诊中，暂不能开药。';
    if (ward?.complete || p.outcome === 'improved' || reason === 'completed') return '治疗已完成，无需重复开药。';
    if (ward || reason === 'ward_plan') return '本病例的药物请在「留观处置」中开立。';
    if (p.drugsConfirmed && policy.hasDeviceRoute && !p.devicesConfirmed) {
        return '药物医嘱已记录；确认仪器后结算。';
    }
    if (p.devicesConfirmed && policy.hasDrugRoute && !p.drugsConfirmed && policy.canOrderDrug) {
        return '仪器医嘱已记录；开具药物后结算。';
    }
    if (policy.canOrderDrug) return '';
    if (reason === 'no_route' || !policy.hasDrugRoute) {
        if (p.treatmentTier === 'monitoring' && p.options.care?.length && !p.options.careFallback) {
            return '本病例无普通用药方案，请继续「评估转介」。';
        }
        if (policy.canOrderDevice) return '本病例无普通用药方案，可在「仪器」中处置。';
        if (p.options.care?.length && !p.options.careFallback) return '本病例无普通用药方案，可查看「评估转介」。';
        return '本病例未设置普通用药方案。';
    }
    if (policy.missing?.length) return '开药前请完成：' + policy.missing.join('、') + '。';
    return '当前没有可开立的药物选项。';
}

function formatPendingOrderNote(p) {
    if (p.outcome === 'improved') return '';
    const needDrugs = p.options.treatment?.hasDrugRoute;
    const needDevs = (p.caseData?.correctDeviceIds || []).filter(Boolean);
    if (p.drugsConfirmed && needDevs.length > 0 && !p.devicesConfirmed) {
        const drugNames = displayOrders(p.drugsUsed || [], DRUGS);
        const devNames = gameState.settings?.hintsEnabled
            ? needDevs.map(id => (DEVICES || []).find(d => d.id === id)?.displayName || id).join('、') : '';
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
    if (p.referral) return p.treatmentTier === 'referral'
        ? `已完成评估转介：${p.referral}`
        : `已选转介：${p.referral}。尚未完成评估，可重新选择。`;
    if (p.outcome === 'improved') {
        const { drugs, devices } = effectivePatientOrders(p);
        const noDrugCase = drugs.every(id => id === 'no_drug')
            && devices.length === 0
            && (p.caseData?.correctDrugIds || []).includes('no_drug');
        if (noDrugCase) return '已完成（无需药物治疗）';
        const txPts = p.lastCompletenessReport?.breakdown?.[0]?.score ?? p.settledScore;
        const scoreTag = txPts > 0 ? ` ${txPts}/45` : '';
        if (p.treatedWrongDx) {
            return `对症改善（非病因治疗：诊断未确认/有误，折减 -15，不计入病因治疗${scoreTag}）`;
        }
        if (p.treatmentTier === 'secondary') {
            return `病因治疗好转（次选方案${scoreTag}）`;
        }
        return `病因治疗好转（一线/等效方案${scoreTag}）`;
    }
    if (p.options.wardPlan && p.outcome === 'partial' && p.stabilized) return '首诊监护已完成，仍需完成留观治疗';
    if (p.outcome === 'partial' && p.treatmentTier === 'monitoring') return '已完成监护稳定，仍需评估转介（25/45）';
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
    if (shownDrugs.length) addNote('用药', displayOrders(shownDrugs, DRUGS));
    if (shownDevices.length) addNote('仪器', displayOrders(shownDevices, DEVICES));
    if (p.consultCompleted) addNote('会诊', '已完成');
    const pendingNote = formatPendingOrderNote(p);
    if (pendingNote) addNote('待结算医嘱', pendingNote);
    const feedback = formatTreatmentFeedback(p);
    if (feedback) addNote('治疗反馈', feedback);
    if (p.inSurgery && p.surgeryState) {
        addNote('手术中', `${p.surgeryState.displayName}（预计 ${formatTime(p.surgeryState.completeAt)} 回床）`);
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

    const fields = [];
    fields.push(['__visitTime', '就诊时间'], ['__deptLabel', '科别']);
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
        if (key === 'demographics') value = syncDemographicsAge(value, p.age);
        else if (key === 'presentIllness' || key === 'chiefComplaintFormal') value = syncLeadingAge(value, p.age);
        if (!['__visitTime','__deptLabel','demographics','recordSignedBy'].includes(key)) value=chartText(p,value);
        html += `<section class="chart-section"><h3>${label}</h3><p>${escapeHtml(stripCaseNotes(value))}</p></section>`;
    });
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

function openFullChart(patientId) {
    const p = gameState.patients.find(pp => pp.uid === patientId);
    if (!p) return;
    const sidebar = document.getElementById('patientHistory');
    if (sidebar?.dataset.patientId === p.uid && sidebar.getClientRects().length) {
        sidebar.focus({ preventScroll: true });
        sidebar.scrollIntoView({ block: 'nearest' });
        return;
    }
    const title = `完整病历 · ${p.name} · ${getSlotLabel(p.slotKey)}`;
    showModalHTML(`
        <div class="modal-header"><h2>${escapeHtml(title)}</h2>
          <button class="modal-close" id="modalClose" aria-label="关闭病历">×</button></div>
        <div class="modal-body" id="fullChartBody"></div>
        <div class="modal-actions"><button class="btn-secondary" id="fullChartClose">关闭</button></div>
    `);
    renderPatientChart(p, document.getElementById('fullChartBody'), undefined, true);
    document.getElementById('fullChartClose').addEventListener('click', closeModal);
    document.getElementById('modalClose').addEventListener('click', closeModal);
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

const LAB_SIGN = /[↑↓]+|动态上升|升高|增高|偏高|下降|降低|偏低|高于参考上限|低于参考下限|(?:超出|超过|低于|高于)正常范围|中重度|重度|明显受损|意识障碍|阳性|[（(][+＋]+[）)]|ST\s*段?(?:明显|持续性)?(?:抬高|压低)|减弱|增大|积液|梗死|出血|占位|狭窄|危急(?:值)?|异常|增多|减少|增厚|扩张|肿大|堵塞|闭塞|水肿|窦速|过速|过缓|受限|缺氧|不规则|不正常|血栓|结节|肿块|坏死|梗阻|贫血|(\d+(?:\.\d+)?)\s*→\s*(\d+(?:\.\d+)?)/gi;
function renderLabResult(exam) {
    const text = String(exam.result ?? '');
    if (!plainLabGuideEnabled() || text === '检查结果已回报（示例）') return escapeHtml(text);
    if (/未实施或未出值|未实施|不适用|未采标本|未做该检查/.test(text)) {
        return escapeHtml(text) + '<span class="lab-plain-note">通俗解读：本项没有可用的检查结果，不能据此判断是否正常。</span>';
    }
    let cursor = 0, html = '', urgent = false;
    for (const match of text.matchAll(LAB_SIGN)) {
        const prefix = text.slice(0, match.index).split(/[，,。；;：:\n]|但|而/).pop();
        if (/(未见|未发现|未提示|无|没有|否认|排除|不伴|不支持|未达|未出现|未|非)[^，。；]{0,14}$/.test(prefix) &&
            !/不能排除|未排除|无法排除/.test(prefix)) continue;
        if (match[1] && Number(match[2]) <= Number(match[1])) continue;
        if (match[0] === '阳性' && /革兰(?:氏)?$/.test(prefix)) continue;
        const critical = /危急|梗死|闭塞|ST\s*段?抬高|↑↑|↓↓/i.test(match[0]) ||
            /大量|严重|显著|急性/.test(prefix.slice(-4));
        urgent ||= critical;
        html += escapeHtml(text.slice(cursor, match.index)) +
            '<span class="lab-abnormal-text' + (critical ? ' is-critical' : '') + '">' + escapeHtml(match[0]) + '</span>';
        cursor = match.index + match[0].length;
    }
    const normal = !cursor && /未见(?:明显)?异常|正常|阴性|参考范围内/.test(text) &&
        !/不正常|非正常|(?:超出|超过|低于|高于)正常|阴性症状|革兰(?:氏)?阴性|未见正常|未恢复正常|不在正常|非阴性/.test(text);
    const meaning = LAB_MEANINGS.find(([pattern]) => pattern.test(exam.id) || pattern.test(exam.displayName))?.[1];
    const note = normal ? '这项检查未提示明确异常，仍需对照症状和其他检查。' :
        meaning || (cursor ? '标出的变化是进一步判断的线索，请对照主诉、查体和前后结果。' : '请结合主诉和查体判断，单项结果不足以确定病因。');
    const badge = normal ? '<span class="lab-abnormal-badge is-normal">正常</span>' :
        cursor ? '<span class="lab-abnormal-badge' + (urgent ? ' is-critical' : '') + '">' + (urgent ? '重点关注' : '异常') + '</span>' : '';
    return badge + html + escapeHtml(text.slice(cursor)) + '<span class="lab-plain-note">通俗解读：' + note + '</span>';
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
