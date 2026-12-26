function showModal(title, bodyText, buttons) {
    const container = document.getElementById('modalContainer');
    if (!container) return;
    let btnsHtml = '';
    if (buttons) {
        buttons.forEach(b => {
            btnsHtml +=
                `<button class="${b.cls || 'btn-primary'}" data-modal-action="${b.label}">${b.label}</button>`;
        });
    }
    container.innerHTML = `<div class="modal-backdrop" id="modalBackdrop">
<div class="modal-panel" role="dialog" aria-modal="true">
  <div class="modal-header"><h2>${title}</h2><button class="modal-close" id="modalClose">×</button></div>
  <div class="modal-body"><p>${bodyText}</p></div>
  <div class="modal-actions">${btnsHtml}</div>
</div>
      </div>`;
    document.getElementById('modalClose').addEventListener('click', closeModal);
    document.querySelectorAll('[data-modal-action]').forEach(btn => {
        btn.addEventListener('click', () => {
            const label = btn.dataset.modalAction;
            const b = buttons?.find(bb => bb.label === label);
            if (b) b.action();
        });
    });
    document.getElementById('modalBackdrop').addEventListener('click', event => {
        if (event.target.id === 'modalBackdrop') closeModal();
    });
    document.getElementById('modalClose')?.focus();
    if (typeof audioEngine !== 'undefined' && typeof audioEngine.syncMusicState === 'function') {
        audioEngine.syncMusicState();
    }
}

function showModalHTML(html, options = {}) {
    const container = document.getElementById('modalContainer');
    if (!container) return;
    const panelClass = options && options.panelClass ? ` ${options.panelClass}` : '';
    container.innerHTML = `<div class="modal-backdrop" id="modalBackdrop"><div class="modal-panel${panelClass}" role="dialog" aria-modal="true">${html}</div></div>`;
    document.getElementById('modalBackdrop').addEventListener('click', event => {
        if (event.target.id === 'modalBackdrop') closeModal();
    });
    document.getElementById('modalClose')?.focus();
    if (typeof audioEngine !== 'undefined' && typeof audioEngine.syncMusicState === 'function') {
        audioEngine.syncMusicState();
    }
}

function closeModal() {
    const container = document.getElementById('modalContainer');
    if (container) container.innerHTML = '';
    if (gameState.settingsNeedHudRefresh) {
        gameState.settingsNeedHudRefresh = false;
        if (gameState.screen === 'game' && typeof renderHUD === 'function') renderHUD();
    }
    if (typeof onTutorialModalClosed === 'function') {
        onTutorialModalClosed();
    }
    if (typeof audioEngine !== 'undefined' && typeof audioEngine.syncMusicState === 'function') {
        audioEngine.syncMusicState();
    }
}

function isClinicalHintActive(kind = '') {
    if (gameState.settings && gameState.settings.hintsEnabled) return true;
    if (typeof isTutorialTempHintActive === 'function' && isTutorialTempHintActive(kind)) {
        return true;
    }
    return false;
}

function closeAbbrevPopover() {
    const container = document.getElementById('abbrevPopoverContainer');
    if (container) container.innerHTML = '';
}

function normalizeExamText(text) {
    return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function matchesExam(fields, query) {
    // Match ordered fragments such as “肾超” without requiring adjacent characters.
    return fields.some(field => {
        let offset = 0;
        for (const char of query) {
            const index = field.indexOf(char, offset);
            if (index < 0) return false;
            offset = index + 1;
        }
        return true;
    });
}

function getExamGroups(patient, showHint) {
    const assessmentTitle = '精神状态评估';
    const scaleTitle = '精神科常用量表与专项检查';
    const checks = patient.options.exam.map(chk => {
        const fields = [chk.displayName, chk.pinyinInitials || '', chk.id];
        if (chk.category === 'mental_state') fields.push(assessmentTitle);
        if (chk.category === 'psychiatry_scale') fields.push(scaleTitle);
        return {
            chk, isRec: chk.hint, frequency: chk.frequency ?? 0, minutes: chk.minutes,
            fields: fields.map(normalizeExamText),
            isDone: patient.examsDone.some(item => item.id === chk.id),
            dueAt: chk.dueAt
        };
    });
    checks.sort((a, b) => (showHint && Number(b.isRec) - Number(a.isRec)) || b.frequency - a.frequency);
    const assessment = checks.filter(e => e.chk.category === 'mental_state');
    const scale = checks.filter(e => e.chk.category === 'psychiatry_scale');
    const general = checks.filter(e => e.chk.category !== 'mental_state' && e.chk.category !== 'psychiatry_scale');
    return [
        ...(assessment.length ? [{ title: assessmentTitle, items: assessment }] : []),
        ...(scale.length ? [{ title: scaleTitle, items: scale }] : []),
        { title: getDeptName(gameState.department) + '常见检查', items: general.filter(e => e.frequency >= 2) },
        { title: '其他一般检查', items: general.filter(e => e.frequency < 2) }
    ];
}

function openExamModal(patientId) {
    const p = gameState.patients.find(pp => pp.uid === patientId);
    if (!p || p.inSurgery || p.status !== 'active') return;
    const showHint = isClinicalHintActive('exam');
    const groups = getExamGroups(p, showHint);
    const checks = groups.flatMap(g => g.items);
    const remaining = checks.filter(e => e.isRec && !e.isDone && e.dueAt == null).length;
    const selected = new Set();
    const hint = showHint ? `<div class="modal-hint-banner">${gameState.settings.hintsEnabled ? '临床提示' : '教学指引'} · ${remaining ? '还有 ' + remaining + ' 项推荐检查，已在各组内标出。' : '没有尚未开具的推荐检查。'}</div>` : '';
    if (typeof notifyTutorialAction === 'function') notifyTutorialAction('exam_modal_open');
    showModalHTML(`
        <div class="modal-header"><h2>开具检查 · ${escapeHtml(p.name)}</h2>
            <button class="modal-close" id="modalClose" aria-label="关闭">×</button></div>
        <input type="search" class="pharmacy-search" id="examSearch" aria-label="搜索检查"
            placeholder="搜索检查名称、英文缩写或拼音首字母" autocomplete="off">
        <div class="modal-body" id="examList">${hint}${intuitionNote(p.options.exam)}
            <p class="exam-policy-note">精力耗时 ×${(snapshot.effects.timeTenths/10).toFixed(1)} · 熟练减时 ${snapshot.skills.proficiency*3}% · 已计入下方时长。检查并行进行，全部回报后患者返诊。</p>
            <p class="exam-policy-note">${gameState.department === 'psychiatry'
                ? '完成任一项推荐检查即可拿到检查分。量表不占额外排查额度；其余额外排查前两项免扣，第三项起每项扣 2 分，最多扣 10 分。'
                : '按推荐检查完成比例计分。补充化验仅在完成医嘱后显示为游戏模拟结果；不等同于到院已完成检查。'}</p>
            ${groups.map(group => `<section class="exam-group">
                <h3>${escapeHtml(group.title)}</h3>
                <div class="exam-grid">${group.items.map(entry => {
                    const { chk, isDone, minutes, dueAt } = entry;
                    const isPending = Number.isFinite(dueAt);
                    const marked = showHint && entry.isRec && !isDone && !isPending;
                    return `<button class="short-list-option ${marked ? 'hint-highlight' : ''}${chk.intuition?' intuition-glow':''}"
                        data-exam-id="${escapeHtml(chk.id)}" aria-pressed="false" ${isDone || isPending ? 'disabled' : ''}>
                        <span>${escapeHtml(chk.displayName)}</span>
                        <span class="option-right-tags">${marked ? '<span class="hint-badge">提示</span>' : ''}
                            ${isDone ? '结果已回' : isPending ? '待回报 · ' + formatTime(dueAt) : minutes + ' 分钟'}</span>
                    </button>`;
                }).join('')}</div>
            </section>`).join('')}
            <p id="examEmpty" hidden>没有匹配的检查，试试更短的关键词。</p>
        </div>
        <div class="modal-actions">
            <button class="btn-ghost" id="examClose">取消</button>
            <button class="btn-primary" id="examConfirm" disabled aria-live="polite">确认开具 · 0 项</button>
        </div>`, { panelClass: 'exam-panel' });
    const list = document.getElementById('examList');
    const search = document.getElementById('examSearch');
    const confirm = document.getElementById('examConfirm');
    const buttons = list.querySelectorAll('[data-exam-id]');
    document.getElementById('modalClose').addEventListener('click', closeModal);
    document.getElementById('examClose').addEventListener('click', closeModal);
    buttons.forEach((button, index) => {
        const entry = checks[index];
        button.addEventListener('click', () => {
            if (selected.has(entry)) selected.delete(entry);
            else selected.add(entry);
            button.classList.toggle('selected', selected.has(entry));
            button.setAttribute('aria-pressed', String(selected.has(entry)));
            const minutes = Math.max(0, ...[...selected].map(item => item.minutes));
            confirm.disabled = !selected.size;
            confirm.textContent = selected.size
                ? `确认开具 · ${selected.size} 项 · 最晚预计 ${formatTime(gameState.gameMinutes + minutes)}`
                : '确认开具 · 0 项';
        });
    });
    search.addEventListener('input', () => {
        const query = normalizeExamText(search.value);
        buttons.forEach((button, index) => {
            button.hidden = !matchesExam(checks[index].fields, query);
        });
        list.querySelectorAll('.exam-group').forEach(group => {
            group.hidden = !group.querySelector('button:not([hidden])');
        });
        document.getElementById('examEmpty').hidden = !!list.querySelector('button:not([hidden])');
        list.scrollTop = 0;
    });
    confirm.addEventListener('click', () => {
        if (!selected.size || p.status !== 'active' || p.inSurgery) return;
        clinical(p, 'exam', [...selected].map(entry => entry.chk.id));
    });
}

function openDiagnosisModal(patientId) {
    const p = gameState.patients.find(pp => pp.uid === patientId);
    if (!p || p.inSurgery) return;
    const showHint = isClinicalHintActive('diagnosis');
    const isTempTutorialHint = !gameState.settings.hintsEnabled && showHint;
    const opts = p.options.diagnosis.map(opt => ({
        ...opt, label: diagnosisDisplayText(opt.displayName), correct: opt.hint,
        primaryDept: p.caseData.diagnosisOptions.find(d => d.id === opt.id)?.primaryDept
    }));
    const correctOpt = opts.find(o => o.correct);
    const crossDeptHint = correctOpt && correctOpt.primaryDept && correctOpt.primaryDept !== gameState.department
        ? `（主责科室为${getDeptPrimaryName(correctOpt.primaryDept)}，确诊后建议申请会诊）`
        : '';
    const hintBannerHtml = showHint
        ? `<div class="modal-hint-banner">${isTempTutorialHint ? '教学指引：' : '临床提示：'}已标出符合当前病历与检查线索的诊断方向${crossDeptHint}。</div>`
        : '';
    let html = `<div class="modal-header"><h2>诊断 · ${escapeHtml(p.name)}</h2>
<button class="modal-close" id="modalClose">×</button></div>
<div class="modal-body">${hintBannerHtml}`;
    opts.forEach(o => {
        const isRightHint = showHint && o.correct;
        html += `<div class="diag-option ${isRightHint ? 'hint-highlight' : ''}" data-diag-id="${escapeHtml(o.id)}" style="cursor:pointer;">
  <input type="radio" name="diag" value="${escapeHtml(o.id)}" ${p.diagnosisId===o.id?'checked':''}>
  <span>${escapeHtml(o.label)}</span>
  <span style="font-size:11px;color:var(--muted);">${getDeptPrimaryName(o.primaryDept)}</span>
  ${isRightHint ? '<span class="hint-badge">提示</span>' : ''}
</div>`;
    });
    html +=
        `</div><div class="modal-actions"><button class="btn-secondary" id="diagClose">取消</button><button class="btn-primary" id="diagConfirm">确认诊断</button></div>`;
    if (typeof notifyTutorialAction === 'function') notifyTutorialAction('diag_modal_open');
    showModalHTML(html);
    document.getElementById('modalClose').addEventListener('click', closeModal);
    document.getElementById('diagClose').addEventListener('click', closeModal);
    document.querySelectorAll('.diag-option').forEach(el => {
        el.addEventListener('click', () => {
            document.querySelectorAll('.diag-option').forEach(d => d.classList.remove(
                'selected'));
            el.classList.add('selected');
            el.querySelector('input').checked = true;
        });
    });
    document.getElementById('diagConfirm').addEventListener('click', () => {
        const selected = document.querySelector('input[name="diag"]:checked');
        if (!selected) return;
        const diagId = selected.value;
        clinical(p, 'diagnosis', [diagId]);
    });
}

function updateConsultButtonState(p) {
    const btnConsult = document.getElementById('btnConsult');
    if (!btnConsult) return;
    if (!p || p.inSurgery) {
        btnConsult.disabled = true;
        btnConsult.title = p?.inSurgery ? '患者正在手术中' : '请先给出诊断';
        return;
    }
    if (!p.diagnosisId) {
        btnConsult.disabled = true;
        btnConsult.title = '请先给出诊断';
        return;
    }
    if (p.options.wardPlan) {
        btnConsult.disabled = !p.options.treatment.canOrderConsult;
        btnConsult.title = btnConsult.disabled ? '当前不可申请会诊' : '申请会诊';
        return;
    }
    const diag = p.caseData.diagnosisOptions.find(o => o.id === p.diagnosisId);
    if (!diag || diag.primaryDept === gameState.department) {
        btnConsult.disabled = true;
        btnConsult.title = '该诊断属本科诊疗范围，无需会诊';
    } else {
        btnConsult.disabled = false;
        btnConsult.title = '超出本科范围，可申请会诊';
    }
}

function getSurgeryEligibility(p) {
    if (!p || p.status !== 'active') return { allowed: false, reason: 'inactive' };
    if (p.inSurgery) return { allowed: false, reason: 'in_surgery' };
    const inWard = Boolean(p.slotKey && p.slotKey.startsWith('wd-'));
    if (inWard || p.critical) {
        return { allowed: true, reason: 'ok' };
    }
    return { allowed: false, reason: 'needs_admission' };
}

function openSurgeryModal(patientId) {
    const p = gameState.patients.find(pp => pp.uid === patientId);
    if (!p || p.status !== 'active') return;
    const eligibility = getSurgeryEligibility(p);
    if (!eligibility.allowed) {
        if (eligibility.reason === 'needs_admission') {
            showModal(
                '需先收治入院',
                '门诊患者需先收治入院，再安排手术。',
                [
                    {
                        label: '去收治入院',
                        action: () => {
                            closeModal();
                            handleTransfer(p.uid);
                        }
                    },
                    {
                        label: '知道了',
                        action: () => closeModal(),
                        cls: 'btn-secondary'
                    }
                ]
            );
        }
        return;
    }

    const plan = surgeryPresentation(p);
    const choices = plan.choices || [];
    if (!choices.length) return;

    const repeatWarning = p.surgeryResolved
        ? '<div class="surgery-repeat-warn">提示：该患者已完成对症手术，再次预约手术将按重复手术扣分（-30 分）。</div>'
        : '';
    const noIndicationHint = gameState.settings.hintsEnabled && !plan.hasSurgicalIndication
        ? '<div class="modal-hint-banner">临床提示：当前病例无手术指征，建议点击「取消」，优先采用药物/内科对症治疗。</div>'
        : '';

    let html = `<div class="modal-header"><h2>预约手术 · ${escapeHtml(p.name)}</h2>
<button class="modal-close" id="modalClose" aria-label="关闭">×</button></div>
<div class="modal-body">
  ${repeatWarning}
  ${noIndicationHint}
  <p class="surgery-modal-hint">请结合当前病情在以下 3 个术式中选择一项（术前准备约 10 分钟，术后返回原床位）：</p>
  <div class="surgery-option-list">`;

    choices.forEach((choice) => {
        const showHint = Boolean(gameState.settings.hintsEnabled && choice.hint);
        html += `<div class="diag-option surgery-option ${showHint ? 'hint-highlight' : ''}" data-surgery-id="${escapeHtml(choice.id)}" style="cursor:pointer;">
    <input type="radio" name="surgeryChoice" value="${escapeHtml(choice.id)}">
    <div class="surgery-option-content">
      <div class="surgery-option-head">
        <span class="surgery-option-name">${escapeHtml(choice.displayName)}</span>
        <span class="surgery-option-time">约 ${choice.durationMin ?? getSurgeryById(choice.id)?.durationMin} 分钟</span>
        ${showHint ? '<span class="hint-badge">提示</span>' : ''}
      </div>
      <div class="surgery-option-desc">${escapeHtml(choice.description)}</div>
    </div>
  </div>`;
    });

    html += `</div></div>
<div class="modal-actions">
  <button class="btn-secondary" id="surgeryCancel">取消</button>
  <button class="btn-primary" id="surgeryConfirm" disabled>确认预约</button>
</div>`;

    showModalHTML(html);
    document.getElementById('modalClose')?.addEventListener('click', closeModal);
    document.getElementById('surgeryCancel')?.addEventListener('click', closeModal);

    const confirmBtn = document.getElementById('surgeryConfirm');
    let selectedId = null;
    document.querySelectorAll('.surgery-option').forEach(el => {
        el.addEventListener('click', () => {
            document.querySelectorAll('.surgery-option').forEach(item => item.classList.remove('selected'));
            el.classList.add('selected');
            const radio = el.querySelector('input[type="radio"]');
            if (radio) radio.checked = true;
            selectedId = el.dataset.surgeryId;
            if (confirmBtn) confirmBtn.disabled = false;
        });
    });

    confirmBtn?.addEventListener('click', () => {
        if (!selectedId) return;
        const chosen = choices.find(c => c.id === selectedId);
        if (!chosen) return;
        clinical(p, 'surgery', [selectedId]);
    });
}

function openConsultModal(patientId) {
    const p = gameState.patients.find(pp => pp.uid === patientId);
    if (!p || p.inSurgery) return;
    if (!p.diagnosisId) return;
    const diag = p.caseData.diagnosisOptions.find(o => o.id === p.diagnosisId);
    if (!diag || (p.options.wardPlan ? !p.options.treatment.canOrderConsult : diag.primaryDept === gameState.department)) return;
    const showHint = !p.options.wardPlan && isClinicalHintActive('consult');
    const correctDept = diag.primaryDept;
    let targetDepts = DEPARTMENTS.filter(d => d.id !== gameState.department);
    if (showHint) {
        targetDepts = [...targetDepts].sort((a, b) => Number(b.id === correctDept) - Number(a.id === correctDept));
    }
    const consultHintHtml = showHint
        ? `<div class="modal-hint-banner">临床提示：当前诊断主责科室为<strong>${escapeHtml(getDeptName(correctDept))}</strong>，已为您置顶标出。</div>`
        : '';
    let html = `<div class="modal-header"><h2>会诊申请 · ${escapeHtml(p.name)}</h2>
<button class="modal-close" id="modalClose">×</button></div>
<div class="modal-body">${consultHintHtml}<p>选择会诊科室：</p>`;
    targetDepts.forEach(d => {
        const isTarget = showHint && d.id === correctDept;
        html += `<div class="short-list-option ${isTarget ? 'hint-highlight' : ''}" data-dept-id="${d.id}" style="cursor:pointer;">
  <span>${d.name}</span>
  ${isTarget ? '<span class="hint-badge">提示</span>' : ''}
</div>`;
    });
    html +=
        `</div><div class="modal-actions"><button class="btn-secondary" id="consultClose">取消</button></div>`;
    showModalHTML(html);
    document.getElementById('modalClose').addEventListener('click', closeModal);
    document.getElementById('consultClose').addEventListener('click', closeModal);
    document.querySelectorAll('[data-dept-id]').forEach(el => {
        el.addEventListener('click', () => {
            const deptId = el.dataset.deptId;
            clinical(p, 'consult', [deptId]);
        });
    });
}

function renderSelectionCheckMarkup() {
    return `<span class="check-indicator select-check-badge" aria-hidden="true">
      <svg viewBox="0 0 16 16" width="12" height="12" fill="none">
        <path class="select-check-path" d="M3.2 8.4L6.5 11.6L12.8 4.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></path>
      </svg>
    </span>`;
}

function triggerOptionSelectMotion(el, isSelected) {
    if (!el || !el.classList) return;
    el.classList.remove('is-just-selected', 'is-just-deselected');
    void el.offsetWidth;
    const cls = isSelected ? 'is-just-selected' : 'is-just-deselected';
    el.classList.add(cls);
    clearTimeout(el._selectMotionTimer);
    el._selectMotionTimer = setTimeout(() => {
        el.classList.remove('is-just-selected', 'is-just-deselected');
    }, isSelected ? 340 : 200);
}

function updateConfirmCountButton(btnId, baseLabel, count, animateBadge = false) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    const safeCount = Math.max(0, Number(count) || 0);
    btn.innerHTML = safeCount > 0
        ? `<span class="confirm-btn-text">${baseLabel}</span><span class="confirm-count-badge" aria-label="已选 ${safeCount} 项">${safeCount}</span>`
        : `<span class="confirm-btn-text">${baseLabel}</span>`;
    if (animateBadge && safeCount > 0) {
        const badge = btn.querySelector('.confirm-count-badge');
        if (badge) {
            badge.classList.remove('is-bumping');
            void badge.offsetWidth;
            badge.classList.add('is-bumping');
        }
    }
}

function openDrugModal(patientId) {
    const p = gameState.patients.find(pp => pp.uid === patientId);
    if (!p || p.status !== 'active' || p.inSurgery) return;
    const diagnosis = getSelectedPrescriptionDiagnosis(p);
    const choices = p.options.drug;
    const policy = p.options.treatment;
    if (p.options.wardPlan && !p.options.wardPlan.until && !p.options.wardPlan.complete) {
        openWardPlanModal(p);
        return;
    }
    if (!diagnosis || !policy?.canOrderDrug || !choices?.length || p.options.wardPlan) {
        showModal('用药 · ' + escapeHtml(p.name), escapeHtml(medicationStatusText(p) || '请先开具诊断。'), [
            {label:'关闭', cls:'btn-secondary', action:closeModal}
        ]);
        return;
    }
    notifyTutorialAction('drug_modal_open');
    const single = policy.selectionMode === 'single';
    const catalog = new Map(DRUGS.map(d => [d.id, d]));
    const selected = new Set(choices.filter(c => p.drugsUsed.includes(c.id)).map(c => c.id));
    const showHint = p.diagnosisCorrect === true && isClinicalHintActive('drug');
    const groups = gameState.department === 'psychiatry' ? [
        ['drugCommon', '当前诊断常用药', choices.filter(c => c.common)],
        ['drugOther', '其他药品', choices.filter(c => !c.common)]
    ] : [['drugOther', choices.length > 10 ? '全部药品' : '可选药品', choices]];
    function renderChoice(c) {
        const checked = selected.has(c.id);
        const highlighted = showHint && c.hint;
        return `<button type="button" class="short-list-option treatment-choice-card${checked?' selected':''}${highlighted?' hint-highlight':''}${c.intuition?' intuition-glow':''}"
            data-drug-choice="${escapeHtml(c.id)}" role="checkbox" aria-checked="${checked}">
            ${renderSelectionCheckMarkup()}<span class="choice-label-text">${escapeHtml(c.displayName)}</span>
            ${highlighted ? '<span class="hint-badge">提示</span>' : ''}
        </button>`;
    }
    showModalHTML(`
        <div class="modal-header"><h2>用药 · ${escapeHtml(p.name)}</h2>
            <button class="modal-close" id="modalClose" aria-label="关闭">×</button></div>
        <div class="drug-context">
            <p class="drug-diagnosis">当前诊断：<strong>${escapeHtml(diagnosisDisplayText(diagnosis.label))}</strong></p>
            <p class="drug-muted"> ${single ? '单选方案' : '可选择多项，需符合当前方案'}。能开立不等于适用。${policy.note ? escapeHtml(policy.note) : ''}</p>
        </div>
        <input type="search" class="pharmacy-search" id="drugSearch" aria-label="搜索药品"
            placeholder="搜索药名、商品名、拼音或首字母" autocomplete="off">
        <div class="modal-body" id="drugList">${isTutorialTempHintActive('drug') ? '<div class="modal-hint-banner">教学指引 · 选中标出的药物，确认后按提示补齐仪器。</div>' : ''}${intuitionNote(choices)}
        ${groups.map(([id,title,items]) => `<section class="drug-group" id="${id}">
            <h3>${title} <span>${items.length}</span></h3>
            ${items.length ? `<div class="drug-grid">${items.map(renderChoice).join('')}</div>`
                : '<p class="drug-muted">同诊断病例暂无常用药记录，可从下方选择。</p>'}
        </section>`).join('')}
        <p class="empty-state" id="drugEmpty" role="status" hidden>未找到匹配的药品，请换个关键词。</p>
        </div>
        <div class="modal-actions">
            <button type="button" id="drugSelected" aria-pressed="false" disabled>只看已选</button>
            <button class="btn-secondary" id="drugClose">取消</button>
            <button class="btn-primary confirm-count-btn" id="drugConfirm" disabled>开立</button>
        </div>`, {panelClass:'drug-panel'});
    document.getElementById('modalClose').addEventListener('click', closeModal);
    document.getElementById('drugClose').addEventListener('click', closeModal);
    const confirm = document.getElementById('drugConfirm');
    const search = document.getElementById('drugSearch');
    const list = document.getElementById('drugList');
    const toggle = document.getElementById('drugSelected');
    const rows = [...list.querySelectorAll('[data-drug-choice]')].map(button => {
        const id = button.dataset.drugChoice;
        const d = catalog.get(id);
        const fields = [d?.displayName, d?.pinyin, d?.pinyinInitials, choices.find(c => c.id === id)?.displayName, id].filter(Boolean).map(normalizeExamText);
        return {button, id, fields};
    });
    let onlySelected = false;
    function filter() {
        const query = normalizeExamText(search.value);
        for (const {button, id, fields} of rows) {
            button.hidden = (onlySelected && !selected.has(id)) || !matchesExam(fields, query);
        }
        for (const group of list.querySelectorAll('.drug-group')) {
            const visible = group.querySelectorAll('[data-drug-choice]:not([hidden])').length;
            group.querySelector('h3 span').textContent = visible;
            group.hidden = !visible && (onlySelected || !!query);
        }
        document.getElementById('drugEmpty').hidden = !!list.querySelector('[data-drug-choice]:not([hidden])');
    }
    function update(animate = false) {
        if (!selected.size) onlySelected = false;
        toggle.disabled = confirm.disabled = !selected.size;
        toggle.setAttribute('aria-pressed', String(onlySelected));
        toggle.textContent = onlySelected ? '查看全部' : '只看已选';
        updateConfirmCountButton('drugConfirm', '开立', selected.size, animate);
        filter();
    }
    search.addEventListener('input', () => { filter(); list.scrollTop = 0; });
    toggle.addEventListener('click', () => {
        onlySelected = !onlySelected;
        search.value = '';
        update();
        list.scrollTop = 0;
    });
    for (const {button, id} of rows) {
        button.addEventListener('click', () => {
            const select = !selected.has(id);
            if (select && single) {
                selected.clear();
                for (const row of rows) {
                    row.button.classList.remove('selected');
                    row.button.setAttribute('aria-checked', 'false');
                }
            }
            if (select) selected.add(id);
            else selected.delete(id);
            button.classList.toggle('selected', select);
            button.setAttribute('aria-checked', String(select));
            triggerOptionSelectMotion(button, select);
            audioEngine.selectOption(select);
            update(true);
        });
    }
    update();
    confirm.addEventListener('click', () => clinical(p, 'drug', [...selected]));
}

function openDeviceModal(patientId) {
    const p = gameState.patients.find(pp => pp.uid === patientId);
    if (!p || p.inSurgery) return;
        notifyTutorialAction('device_modal_open');
        const showHint = isClinicalHintActive('device');
        let choices = p.options.device;
        if (showHint) {
            choices = [...choices].sort((a, b) => Number(b.hint) - Number(a.hint));
        }
        const devHintBanner = showHint && (p.caseData.correctDeviceIds || []).length === 0
            ? '<div class="modal-hint-banner">临床提示：本病例无必须使用的仪器治疗，如无需要可点击取消。</div>'
            : '';
        let html = `<div class="modal-header"><h2>仪器 · ${escapeHtml(p.name)}</h2>
  <button class="modal-close" id="modalClose">×</button></div>
  ${choices.length > 6 ? '<input type="search" class="pharmacy-search" id="deviceSearch" aria-label="搜索仪器" placeholder="搜索仪器名称、缩写或拼音首字母">' : ''}
  <div class="modal-body">${devHintBanner}${isTutorialTempHintActive('device') ? '<div class="modal-hint-banner">教学指引 · 选齐标出的仪器。</div>' : ''}<p style="font-size:12px;color:var(--muted);margin-bottom:6px;">可多选</p>`;
        choices.forEach(c => {
            const selected = p.devicesUsed.includes(c.id);
            const isRight = showHint && c.hint;
            html += `<div class="short-list-option treatment-choice-card ${selected?'selected':''} ${isRight?'hint-highlight':''}" data-device-choice="${c.id}" role="checkbox" aria-checked="${selected ? 'true' : 'false'}" tabindex="0">
    ${renderSelectionCheckMarkup()}
    <span class="choice-label-text">${escapeHtml(c.displayName)}</span>
    ${isRight?'<span class="hint-badge">提示</span>':''}
  </div>`;
        });
        html +=
            `</div><div class="modal-actions"><button class="btn-secondary" id="devClose">取消</button><button class="btn-primary confirm-count-btn" id="devConfirm">使用</button></div>`;
        showModalHTML(html);
        document.getElementById('modalClose').addEventListener('click', closeModal);
        document.getElementById('devClose').addEventListener('click', closeModal);
        document.getElementById('deviceSearch')?.addEventListener('input', event => {
            const query = normalizeExamText(event.target.value);
            for (const el of document.querySelectorAll('[data-device-choice]')) {
                const d = DEVICES.find(d => d.id === el.dataset.deviceChoice);
                const fields = [d.id, d.displayName, d.pinyin, d.pinyinInitials].filter(Boolean).map(normalizeExamText);
                el.hidden = !matchesExam(fields, query);
            }
        });
        let selectedDevs = [...p.devicesUsed];
        updateConfirmCountButton('devConfirm', '使用', selectedDevs.length, false);
        document.querySelectorAll('[data-device-choice]').forEach(el => {
            const toggleDeviceChoice = () => {
                const id = el.dataset.deviceChoice;
                const willSelect = !selectedDevs.includes(id);
                if (willSelect) {
                    selectedDevs.push(id);
                } else {
                    selectedDevs = selectedDevs.filter(d => d !== id);
                }
                el.classList.toggle('selected', willSelect);
                el.setAttribute('aria-checked', willSelect ? 'true' : 'false');
                triggerOptionSelectMotion(el, willSelect);
                if (typeof audioEngine !== 'undefined' && typeof audioEngine.selectOption === 'function') {
                    audioEngine.selectOption(willSelect);
                }
                updateConfirmCountButton('devConfirm', '使用', selectedDevs.length, true);
            };
            el.addEventListener('click', toggleDeviceChoice);
            el.addEventListener('keydown', e => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleDeviceChoice();
                }
            });
        });
        document.getElementById('devConfirm').addEventListener('click', () => {
            clinical(p, 'device', selectedDevs);
        });
}

function showUrgentWardVacate(p) {
    const wardPatients = gameState.patients
        .filter(item => item.status === 'active' && item.slotKey?.startsWith('wd-') && !item.inSurgery)
        .sort((a, b) => a.slotKey.localeCompare(b.slotKey));
    let html = `<div class="modal-header"><h2>加急腾床 · ${escapeHtml(p.name)}</h2>
        <button class="modal-close" id="modalClose" aria-label="关闭">×</button></div>
        <div class="modal-body">${wardPatients.length
            ? '<p>请选择一名当前病房患者办理出院：</p>'
            : '<p>当前病房患者均在手术中，暂无法加急腾床。</p>'}`;
    wardPatients.forEach(patient => {
        html += `<div class="short-list-option" data-urgent-discharge-uid="${escapeHtml(patient.uid)}" role="button" tabindex="0" style="cursor:pointer;">
            <span>${escapeHtml(patient.name)}</span>
            <span style="color:var(--muted);font-size:12px;">${escapeHtml(getSlotLabel(patient.slotKey))}</span>
        </div>`;
    });
    html += `</div><div class="modal-actions"><button class="btn-secondary" id="urgentVacateCancel">取消</button></div>`;
    showModalHTML(html);
    document.getElementById('modalClose').addEventListener('click', closeModal);
    document.getElementById('urgentVacateCancel').addEventListener('click', closeModal);
    document.querySelectorAll('[data-urgent-discharge-uid]').forEach(row => {
        const choosePatient = () => {
            const chosen = gameState.patients.find(item =>
                item.uid === row.dataset.urgentDischargeUid
            );
            if (!chosen || chosen.status !== 'active' ||
                !chosen.slotKey?.startsWith('wd-')) return;
            clinical(p, 'expedite', [chosen.uid]);
        };
        row.addEventListener('click', choosePatient);
        row.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                choosePatient();
            }
        });
    });
}

function handleTransfer(patientId) {
    const p = gameState.patients.find(pp => pp.uid === patientId);
    if (!p || p.status !== 'active' || p.inSurgery) return;
    notifyTutorialAction('admit_modal_open');
    const freeWard = gameState.patients.filter(p => p.status === 'active' && p.slotKey.startsWith('wd-')).length < 6;
    const alreadyInWard = p.slotKey?.startsWith('wd-');
    if (!alreadyInWard) {
        if (freeWard) {
            showModal('收治入院', '患者将转入当前空病房床。', [{
                label: '收治入院',
                action: () => clinical(p, 'admit')
            }, {
                label: '申请转科',
                action: () => clinical(p, 'transfer'),
                cls: 'btn-secondary'
            }, {
                label: '取消',
                action: () => closeModal(),
                cls: 'btn-secondary'
            }]);
        } else {
            showModal('病房满员', '病房已满，可以申请转科或加急腾床。', [{
                label: '加急腾床',
                action: () => showUrgentWardVacate(p)
            }, {
                label: '申请转科',
                action: () => clinical(p, 'transfer'),
                cls: 'btn-secondary'
            }, {
                label: '取消',
                action: () => closeModal(),
                cls: 'btn-secondary'
            }]);
        }
        return;
    }
    if (!freeWard) {
        // 已在病房的患者保持原有转科流程。
        showModal('病房满员', '病房已满，可以申请转科或加急腾床。', [{
            label: '申请转科',
            action: () => clinical(p, 'transfer'),
            cls: 'btn-secondary'
        }, { label: '取消', action: () => closeModal(), cls: 'btn-secondary' }]);
        return;
    }
    clinical(p, 'admit');
}

function openDoctorModal() {
    const {doctor, coins} = snapshot;
    const stats = [['stress','压力'],['energy','精力'],['focus','专注'],['morale','士气']];
    const rows = doctor.entries.slice().reverse().map(entry => `
        <li class="doctor-entry">
            <time>${formatTime(entry.at)}</time>
            <span>${escapeHtml(entry.patient)}</span>
            <span>${escapeHtml(entry.reason)}${entry.requested !== entry.delta ? `（应扣 ${-entry.requested}，余额不足）` : ''}</span>
            <b class="${entry.requested < 0 ? 'expense' : ''}">${signedPoints(entry.delta)}</b>
        </li>`).join('');
    showModalHTML(`
        <div class="modal-header"><h2>医生状态</h2><button class="modal-close" id="modalClose" aria-label="关闭">×</button></div>
        <div class="modal-body">
            <div class="doctor-wallet">
                ${doctorBadge()}
                <div>全局经济<strong>${coinIcon()} ${coins}</strong></div>
                <button id="btnSkills">${pixel('star')} 技能升级 ›</button>
            </div>
            <p class="doctor-note">本班连击　诊断 ${snapshot.streaks.diagnosis} 次 · 治疗 ${snapshot.streaks.treatment} 次</p>
            <div class="doctor-stats">${stats.map(([key,label]) => `
                <div class="doctor-stat ${key}"><span>${label}</span><b>${doctor[key]} <small>/ 100</small></b>
                    <div><i style="width:${doctor[key]}%"></i></div>
                </div>`).join('')}
            </div>
            <div class="doctor-effects"><span>精力耗时 ×${(snapshot.effects.timeTenths/10).toFixed(1)}</span><span>经济 ×${(snapshot.effects.incomeTenths/10).toFixed(1)}</span><span>病历遮挡 ${snapshot.effects.mask}%</span></div>
            <p class="doctor-note">压力达到 100 时本班失败。等待可缓解压力，恢复精力、专注和士气。</p>
            <details class="doctor-rules"><summary>状态变化</summary>
                <p>正确诊断减压 2，专注与士气各恢复 2。误诊增加 3–5 点压力，精力、专注与士气各减少 1–3 点。每实际等待满 5 分钟，压力减少 1，精力、专注和士气各恢复 1；夜班工作每 10 分钟额外增加 1 点压力并消耗 1 点精力。</p>
                <p>专注低于 60 时病历开始模糊。精力和熟练只影响新开的检查。每 7 班（第 1、8 班开始）重置四项状态，同周内跨班保留。</p>
            </details>
            <section class="doctor-ledger">
                <h3>本班收支 <strong>${coinIcon()} ${signedPoints(doctor.net)}</strong></h3>
                ${rows ? `<ol>${rows}</ol>` : '<p class="doctor-note">本班暂无收支</p>'}
            </section>
            <details class="doctor-rules"><summary>经济结算规则</summary>
                <p>结诊按 80 分为及格线（固定奖励不叠加士气倍率）：90–100 分（优秀）奖 15 经济并减压 4；80–89 分（良好）奖 8 经济；70–79 分（存在不足）扣分且压力 +6；50–69 分（存在遗漏）压力 +14 并按缺漏/错误条目每项扣 8 经济；50 分以下（严重遗漏）压力 +20 并每项扣 12 经济。</p>
                <p>误诊结算：误诊且治疗无效压力 +18、扣 25 经济；误诊但治疗有效压力 +6、扣 8 经济（不与缺漏条目重复扣款）。</p>
                <p>诊疗中奖励：查体 +10、每项推荐检查 +6、首次正确诊断 +15。正确诊断后首次好转 +20，有效用药或处置另奖 9。诊断和治疗各自每满 3 连击固定奖 20，压力 -8、士气 +5。错药恶化扣 8 经济，多余药物/仪器/无指征手术每项扣 3 经济。余额最低为 0，跨班保留，士气只影响正收益。</p>
            </details>
        </div>`, {panelClass:'doctor-panel'});
    document.getElementById('modalClose').addEventListener('click', closeModal);
    notifyTutorialAction('doctor_modal_open');
    document.getElementById('btnSkills').addEventListener('click', () => openSkillsModal());
}

function openWardPlanModal(patient) {
    const plan = patient.options.wardPlan;
    if (!plan || plan.until || patient.inSurgery) return;
    notifyTutorialAction('ward_plan_modal_open');
    const completed = plan.complete;
    const ready = !completed && Boolean(plan.choices?.length);
    const selected = new Set(plan.choices?.filter(choice => (patient.ward_plan_result?.choices || []).includes(choice.id)
        || (patient.ward_plan_result?.labels || []).includes(choice.label)).map(choice => choice.id));
    const group = (key, title, hint) => {
        const choices = plan.choices.filter(choice => choice.group === key);
        return `<section class="drug-group ward-plan-group" aria-labelledby="wardGroup-${key}">
            <h3 id="wardGroup-${key}">${title} <span>${choices.length} 项</span></h3>
            <p class="drug-muted">${hint}</p>
            <div class="drug-grid">
                ${choices.map(choice => `<button type="button" class="short-list-option treatment-choice-card${choice.hint && isTutorialTempHintActive('ward_plan') ? ' hint-highlight' : ''}${selected.has(choice.id) ? ' selected' : ''}"
                    data-ward-choice="${escapeHtml(choice.id)}" role="checkbox" aria-checked="${selected.has(choice.id)}">
                    ${renderSelectionCheckMarkup()}<span class="choice-label-text">${escapeHtml(stripCaseNotes(choice.label))}</span><small class="ward-choice-time">${choice.durationMin} 分钟</small>
                </button>`).join('')}
            </div>
        </section>`;
    };
    showModalHTML(`
        <div class="modal-header"><h2 id="wardPlanTitle">留观处置 · ${escapeHtml(patient.name)}</h2>
            <button class="modal-close" id="modalClose" aria-label="关闭">×</button></div>
        <div class="modal-body" id="wardPlanForm">
            ${completed ? renderWardPlanResult(patient) : `
                <div class="ward-plan-brief">
                    <h3>${plan.situation ? '当前留观情况' : '处置条件'}</h3>
                    ${plan.situation ? `<p>${escapeHtml(plan.situation)}</p>` : observationPendingText(plan, ready)}
                </div>
                ${patient.ward_plan_result ? '<p class="drug-muted">上一轮处置未完成。可修改已选项后重新提交，分数以最后一次为准。</p>' : ''}
                ${ready ? group('drug', '用药', '可多选，避免重复镇静。') + group('care', '处置与去向', '可多选，按病情选择需要的处置。') : ''}
                ${ready && !plan.missing.length ? '<p class="doctor-note">医嘱并行执行，以最长耗时为准。执行期间占床，其他患者可照常接诊。</p>' : ''}
            `}
        </div>
        <div class="modal-actions"><button class="btn-secondary" id="wardPlanCancel">${ready ? '取消' : '关闭'}</button>
            ${ready ? '<button class="btn-primary confirm-count-btn" id="wardPlanConfirm">提交留观处置</button>' : ''}</div>`,
        {panelClass:'ward-plan-panel'});
    document.querySelector('.ward-plan-panel').setAttribute('aria-labelledby', 'wardPlanTitle');
    document.getElementById('modalClose').addEventListener('click', closeModal);
    document.getElementById('wardPlanCancel').addEventListener('click', closeModal);
    for (const button of document.querySelectorAll('#wardPlanForm [data-ward-choice]')) {
        const id = button.dataset.wardChoice;
        button.addEventListener('click', () => {
            const checked = !selected.has(id);
            if (checked) selected.add(id);
            else selected.delete(id);
            button.classList.toggle('selected', checked);
            button.setAttribute('aria-checked', String(checked));
            triggerOptionSelectMotion(button, checked);
            document.getElementById('wardPlanConfirm').disabled = selected.size === 0;
            updateConfirmCountButton('wardPlanConfirm', '提交留观处置', selected.size, true);
        });
    }
    const confirm = document.getElementById('wardPlanConfirm');
    if (confirm) confirm.disabled = selected.size === 0;
    updateConfirmCountButton('wardPlanConfirm', '提交留观处置', selected.size);
    document.getElementById('wardPlanConfirm')?.addEventListener('click', () => {
        closeModal();
        clinical(patient, 'ward_plan', [...selected]);
    });
}

function renderWardPlanResult(patient) {
    const result = patient.ward_plan_result;
    if (!result) return '';
    return `<div class="info-block" data-ward-plan-result>
        <h4>留观处置记录</h4>
        <p>${escapeHtml((result.labels || []).map(stripCaseNotes).join('、') || '未选择医嘱')}</p>
        <p>${patient.options.wardPlan?.complete ? '病情已稳定。' : '处置尚未完成，可调整方案。'}</p>
        <p>用药 ${result.medication} / 10 · 处置 ${result.care} / 10</p>
    </div>`;
}

function observationPendingText(plan, hasChoices) {
    return `<p>待完成：${escapeHtml(plan.missing.join('、'))}</p>${hasChoices
        ? '<p>可以选择并提交。条件未齐不计分，完成后可重试。</p>' : ''}`;
}

function openCareReferralModal(patientId) {
    const patient = gameState.patients.find(p => p.uid === patientId);
    const choices = patient?.options.care;
    if (!choices?.length || patient.status !== 'active' || patient.inSurgery || (patient.outcome === 'improved' && !patient.options.careFallback)) return;
    showModalHTML(`
        <div class="modal-header"><h2 id="careTitle">评估转介 · ${escapeHtml(patient.name)}</h2>
            <button class="modal-close" id="modalClose" aria-label="关闭">×</button></div>
        <div class="modal-body">
            ${isTutorialTempHintActive('care') ? '<div class="modal-hint-banner">教学指引 · 选择推荐的转介方案。</div>' : ''}
            ${patient.options.careFallback ? '' : `<p class="modal-hint-banner">开具后患者将离床转介，预计 ${patient.options.careMinutes} 分钟完成；可先接诊其他患者。</p>`}
            <form id="careForm" aria-label="选择一项转介方案">
                ${choices.map(option => `<label class="care-choice${option.hint && isClinicalHintActive('care') ? ' hint-highlight' : ''}">
                    <input type="radio" required name="choice" value="${escapeHtml(option.id)}">
                    <span>${escapeHtml(stripCaseNotes(option.label))}${option.hint && isClinicalHintActive('care') ? '（推荐）' : ''}</span>
                </label>`).join('')}
            </form>
        </div>
        <div class="modal-actions">
            <button class="btn-secondary" id="careCancel">取消</button>
            <button class="btn-primary" id="careConfirm" type="submit" form="careForm" disabled>开具转介${patient.options.careFallback ? '' : `（${patient.options.careMinutes}分钟）`}</button>
        </div>`, {panelClass:'care-referral-panel'});
    notifyTutorialAction('care_modal_open');
    document.querySelector('.care-referral-panel').setAttribute('aria-labelledby', 'careTitle');
    document.getElementById('modalClose').addEventListener('click', closeModal);
    document.getElementById('careCancel').addEventListener('click', closeModal);
    const form = document.getElementById('careForm');
    const confirm = document.getElementById('careConfirm');
    form.addEventListener('change', () => { confirm.disabled = !new FormData(form).get('choice'); });
    form.addEventListener('submit', event => {
        event.preventDefault();
        const id = new FormData(form).get('choice');
        if (!id) return;
        closeModal();
        clinical(patient, 'care', [id]);
    });
}

function openReassessmentModal(patientId) {
    const patient = gameState.patients.find(p => p.uid === patientId);
    const review = patient?.options.reassessment;
    if (!review || patient.inSurgery) return;
    const completed = Boolean(patient.reassessment_result);
    const ready = !completed && Boolean(review.choices?.length);
    const handoff = patient.carried
        ? '上班留观交接，本班内完成复评。'
        : '病情稳定并收治后，可在正常交班时留至下一班复评。';
    showModalHTML(`
        <div class="modal-header"><h2 id="reassessTitle">留观复评 · ${escapeHtml(patient.name)}</h2>
            <button class="modal-close" id="modalClose" aria-label="关闭">×</button></div>
        <div class="modal-body">
            ${completed ? renderReassessmentResult(patient) : `
                ${review.fallback ? '' : `<p>可选，交班另计 10 分。</p>
                ${review.situation ? `<p>${escapeHtml(chartText(patient, review.situation))}</p>`
                    : observationPendingText(review, ready)}
                <p>${handoff}</p>`}
                ${ready ? `<form id="reassessForm" aria-label="选择一项复评方案">
                    ${review.choices.map(option => `<label class="care-choice">
                        <input type="radio" name="choice" required value="${escapeHtml(option.id)}">
                        <span>${escapeHtml(option.label)}</span>
                    </label>`).join('')}
                </form>` : ''}
            `}
        </div>
        <div class="modal-actions">
            <button class="btn-secondary" id="reassessCancel">${ready ? '取消' : '关闭'}</button>
            ${ready ? '<button class="btn-primary" id="reassessConfirm" type="submit" form="reassessForm" disabled>提交复评</button>' : ''}
        </div>`, {panelClass:'reassessment-panel'});
    document.querySelector('.reassessment-panel').setAttribute('aria-labelledby', 'reassessTitle');
    document.getElementById('modalClose').addEventListener('click', closeModal);
    document.getElementById('reassessCancel').addEventListener('click', closeModal);
    if (!ready) return;
    const form = document.getElementById('reassessForm');
    const confirm = document.getElementById('reassessConfirm');
    form.addEventListener('change', () => {
        confirm.disabled = !new FormData(form).get('choice');
    });
    form.addEventListener('submit', event => {
        event.preventDefault();
        const id = new FormData(form).get('choice');
        if (!id) return;
        closeModal();
        clinical(patient, 'reassess', [id]);
    });
}
