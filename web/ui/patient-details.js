// Patient narrative/workbench markup consumes the prepared workflow and
// medication guidance; it never submits a clinical operation or mutates a patient.
function renderPatientDetails(p, {medication,workflowGuidance,isFreshOpen,isPatientSwitch,now,access = clinicalWorkflowView(p)}) {
    if (p) {
        const isOutpatientOrER = !!(p.slotKey && p.slotKey.startsWith('op-'));
        const inSurgery = Boolean(p.inSurgery && p.surgeryState);
        const preparing = inSurgery && p.surgeryState.phase === 'preparing';
        const pendingExams = p.options.exam.filter(e => Number.isFinite(e.dueAt));
        const inWardTreatment = Boolean(p.options.wardPlan?.until);
        const lockAttr = access.actionLocked ? 'disabled' : '';
        const actionAttr = kind => clinicalActionAttr(p, kind, lockAttr);
        const serviceBlock = clinicalActionBlock(p, 'physical') || clinicalActionBlock(p, 'exam');
        const overtimeNote = p.examOvertime
            ? (p.exam_followthrough
                ? '<p class="medication-status" role="status">检查续诊 · ' + escapeHtml(clinicalActionBlock(p, 'physical') || '可继续接诊') + '</p>'
                : serviceBlock ? '<p class="medication-status" role="status">' + escapeHtml(serviceBlock) +
                    (clinicalActionBlock(p, 'physical') && !clinicalActionBlock(p, 'discharge') ? '。当前床位可用于续诊腾床' : '') + '</p>' : '')
            : '';
        const pendingClassFor = (btnId) => {
            if (!workflowGuidance || workflowGuidance.inSurgery) return '';
            if (workflowGuidance.primaryActionId === btnId) return ' action-pending-primary';
            if (workflowGuidance.pendingActionIds.includes(btnId)) return ' action-pending-subtle';
            if (workflowGuidance.doneActionIds.includes(btnId)) return ' action-step-done';
            return '';
        };
        const pointerTagFor = (btnId) => (
            workflowGuidance && workflowGuidance.primaryActionId === btnId
                ? `<span class="pending-pointer-tag" aria-hidden="true">${escapeHtml(workflowGuidance.primaryLabel || '待完成')} <i>▼</i></span>`
                : ''
        );
        const surgeryEligibility = clinicalSurgeryView(p, access);
        const surgerySoftDisabled = !inSurgery && surgeryEligibility.reason === 'needs_admission';
        const surgeryUnavailable = surgeryEligibility.reason === 'no_options';
        const surgeryBtnClass = `btn-secondary${surgerySoftDisabled ? ' btn-soft-disabled' : ''}${pendingClassFor('btnSurgery')}`;
        const surgeryBtnAttr = access.actionLocked || surgeryUnavailable || clinicalActionBlock(p, "surgery")
            ? 'disabled'
            : (surgerySoftDisabled ? 'data-soft-disabled="true"' : '');
        const surgeryBtnTitle = escapeHtml(clinicalActionBlock(p, 'surgery')) || (inSurgery
            ? surgeryStageName(p.surgeryState.phase)
            : (surgeryUnavailable ? '本病例未开放手术' :
                surgerySoftDisabled ? '门诊患者需先收治入院，再安排手术' : '结合病情预约手术'));
        const surgeryBannerHtml = inSurgery
            ? `<div class="surgery-status-banner">${surgeryStageName(p.surgeryState.phase)} · ${escapeHtml(p.surgeryState.displayName)} · ${surgeryStageTiming(p.surgeryState)}（${t(preparing ? 'surgery.preparingNote' : 'surgery.operatingNote')}）</div>`
            : '';
        const clinicalHintHtml = buildPatientClinicalHintBanner(p);
        const workflowProgressHtml = buildWorkflowProgressHtml(workflowGuidance);
        const surgeryHistoryHtml = Array.isArray(p.surgeryHistory) && p.surgeryHistory.length > 0
            ? `<div class="info-block"><h4>手术记录</h4>${p.surgeryHistory.map((item) => {
                const outcomeTag = item.outcome === 'success'
                    ? '（术后好转）'
                    : (item.outcome === 'redundant' ? '（重复手术）' : '（术后恶化/无指征）');
                return `<p>· ${escapeHtml(item.displayName)}${outcomeTag}</p>`;
            }).join('')}</div>`
            : '';
        // Do not repeat the same first 14 characters of the chief complaint as a
        // separate yellow header. Preserve distinct stage / variant / practice labels.
        const chief = String(p.caseData.chiefComplaint || '').replace(/[「」]/g, '').trim();
        const caseStage = p.label && !(chief && chief.startsWith(p.label.replace(/…$/, ''))) ? p.label : '';
        const criticalCountdownHtml = p.critical && !p.stabilized
            ? (inSurgery && !preparing
                ? `<div style="font-size:12px;color:var(--active-text);font-weight:700;">手术中（倒计时已暂停，剩余约 ${Math.max(0, Math.ceil(p.deathCountdown || 0))} 分钟）</div>`
                : `<div style="font-size:12px;color:var(--danger);font-weight:700;">剩余约 ${Math.max(0, Math.ceil(p.deathCountdown || 0))} 分钟</div>`)
            : '';
        const rescueExtensionHtml = criticalCountdownHtml && p.status === 'active' && p.deathCountdown > 0 && p.critical_rescue_extension_used
            ? `<small style="display:block;color:var(--muted);">本次已争取 ${Number(p.critical_rescue_extension_minutes) || 10} 分钟 · 仍需完成处置</small>`
            : '';
        const exitActionBtn = isOutpatientOrER
            ? `<button class="btn-exit-action btn-finish-diag${pendingClassFor('btnFinishDiagnosis')}" id="btnFinishDiagnosis" ${actionAttr("discharge")}>${pointerTagFor('btnFinishDiagnosis')}${t('hud.finishDiag')}</button>`
            : `<button class="btn-exit-action btn-discharge${pendingClassFor('btnDischarge')}" id="btnDischarge" ${actionAttr("discharge")}>${pointerTagFor('btnDischarge')}${t('hud.discharge')}</button>`;
        return `
  <div class="narrative-scroll ${isPatientSwitch ? 'patient-switching' : ''}" id="narrativeScroll">
    <div class="folder-masthead">
      <div class="drawer-handle-area folder-grip" aria-hidden="true"><span class="drawer-grabber"></span></div>
      <div class="folder-navigation">
        <div id="patientFolderTabsHost" data-patient-id="${escapeHtml(String(p.uid))}"></div>
        <button class="drawer-close-btn folder-close" id="btnCloseDrawer" type="button" aria-label="收起患者详情">×</button>
      </div>
    </div>
    <div id="patientPaperHost" data-patient-id="${escapeHtml(String(p.uid))}">
    <div class="folder-page-identity">
    <div class="drawer-chrome" id="drawerChrome">
      <div class="drawer-bar">
        <span class="drawer-slot-badge">${escapeHtml(getSlotLabel(p.slotKey))}</span>
        <span class="drawer-bar-name">${escapeHtml(p.name)} · ${p.age}岁${p.sex==='male'?'男':'女'}</span>
      </div>
    </div>
    <div class="narrative-title patient-name">${portrait(p)}<span>${escapeHtml(p.name)} · ${p.age}岁${p.sex==='male'?'男':'女'}</span><small>${escapeHtml(getSlotLabel(p.slotKey))}</small></div>
    <div class="narrative-meta">
      ${inSurgery ? `<span class="narrative-pill pill-surgery">${surgeryStageName(p.surgeryState.phase)}</span>` : ''}
      ${p.critical ? (p.stabilized ? '<span class="narrative-pill pill-stable">危重 · 已稳定</span>' : '<span class="narrative-pill pill-critical">危重</span>') : ''}
      ${p.severityTier>=4&&!p.critical?'<span class="narrative-pill pill-severe">病重</span>':''}
      ${p.isReturned?'<span class="narrative-pill pill-returned">恶化返院</span>':''}
      ${criticalCountdownHtml}
      ${caseStage ? `<span class="narrative-pill pill-info">${escapeHtml(caseStage)}</span>` : ''}
    </div>
    ${rescueExtensionHtml}
    ${surgeryBannerHtml}
    ${clinicalCorrection(p)}
    ${p.practiceDiagnosis ? `<details class="practice-diagnosis">
      <summary>处置练习 · 展开查看题设病名</summary>
      <p>本题已给出病名，重点练习后续处置。题设病名为 <strong>${escapeHtml(p.practiceDiagnosis)}</strong>。</p>
    </details>` : ''}
    </div>
    <div class="folder-page-updates">
    ${insightAction(p)}
    ${pendingExams.length ? `<div class="case-index-meta">待回报 ${pendingExams.length} 项 · 最早 ${formatTime(Math.min(...pendingExams.map(e=>e.dueAt)))}</div>` : ''}
    ${p.diagnosisId?'<div class="info-block"><h4>诊断</h4><p>' + escapeHtml(diagnosisDisplayText(p.caseData.diagnosisOptions.find(d=>d.id===p.diagnosisId)?.label||p.diagnosisId)) + (p.diagnosisCorrect===true?'（已确认）':'（有误）') + '</p></div>':''}
    ${(() => {
        const pending = typeof formatPendingOrderNote === 'function' ? formatPendingOrderNote(p) : '';
        const fb = typeof formatTreatmentFeedback === 'function' ? formatTreatmentFeedback(p) : '';
        return (pending ? '<div class="info-block" style="border-left:3px solid var(--warn,#d97706);padding-left:8px;"><h4>待结算医嘱</h4><p>' + escapeHtml(pending) + '</p></div>' : '')
            + (fb ? '<div class="info-block"><h4>治疗反馈</h4><p>' + escapeHtml(fb) + '</p></div>' : '');
    })()}
    ${inWardTreatment ? '<div class="info-block"><h4>留观处置中</h4><p>保留床位 · 剩余约 ' + Math.max(0, p.options.wardPlan.until - now) + ' 分钟</p></div>' : ''}
    ${!inWardTreatment && p.options.wardPlan && !p.ward_plan_result && access.wardRequirements.labels.length
        ? '<div class="info-block"><h4>留观处置</h4><p>待完成：' + escapeHtml(access.wardRequirements.labels.join('、')) + '</p></div>' : ''}
    ${inWardTreatment ? '' : renderWardPlanResult(p)}
    ${surgeryHistoryHtml}
    <div class="complexity-display">复杂度 ${p.complexity}</div>
    </div></div>
  </div>
  <div class="patient-workbench" id="patientWorkbench" data-dock-state="expanded" tabindex="-1">
  <button id="patientWorkbenchHandle" class="workbench-handle" type="button" aria-expanded="true" aria-controls="patientWorkbenchContents" aria-label="展开诊疗操作" hidden><span aria-hidden="true"></span>诊疗操作 <b aria-hidden="true">⌃</b></button>
  <div class="workbench-controls" id="patientWorkbenchContents">
  ${overtimeNote}
  ${workflowProgressHtml}
  ${medication.text ? `<p id="medicationStatus" class="medication-status" role="status">${escapeHtml(medication.text)}
    ${medication.actionId ? `<button type="button" id="medicationNextAction" aria-controls="${escapeHtml(medication.focusOnly ? medication.actionId : 'modalContainer')}" ${medication.focusOnly ? '' : 'aria-haspopup="dialog"'}>${escapeHtml(medication.label)} ›</button>` : ''}</p>` : ''}
  ${clinicalHintHtml}
  <div class="action-buttons ${isFreshOpen ? 'actions-entering' : ''}" id="patientActionButtons">
    <button class="btn-secondary${pendingClassFor('btnExam')}" id="btnExam" ${actionAttr("exam")}>${pointerTagFor('btnExam')}${t('hud.exam')}</button>
    <button class="btn-secondary${pendingClassFor('btnDiag')}" id="btnDiag" ${p.carried ? 'disabled title="已交接首诊诊断"' : actionAttr("diagnosis")}>${pointerTagFor('btnDiag')}${t('hud.diag')}</button>
    <button class="btn-secondary${pendingClassFor('btnDrug')}" id="btnDrug" ${medication.text ? 'aria-describedby="medicationStatus"' : ''} ${clinicalActionAttr(p, 'drug', !access.canOrderDrug ? 'disabled' : lockAttr)}>${pointerTagFor('btnDrug')}${t('hud.drug')}</button>
    <button class="btn-secondary${pendingClassFor('btnDevice')}" id="btnDevice" ${clinicalActionAttr(p, 'device', !access.canOrderDevice ? "disabled" : lockAttr)}>${pointerTagFor('btnDevice')}${t('hud.device')}</button>
    <button class="btn-secondary${pendingClassFor('btnConsult')}" id="btnConsult" disabled>${pointerTagFor('btnConsult')}${t('hud.consult')}</button>
    <button class="${surgeryBtnClass}" id="btnSurgery" ${surgeryBtnAttr} title="${surgeryBtnTitle}">${pointerTagFor('btnSurgery')}${t(surgeryUnavailable ? 'hud.surgeryUnavailable' : 'hud.surgery')}</button>
    ${renderChartActions(p, lockAttr)}
    <button class="btn-ghost${pendingClassFor('btnTransfer')}" id="btnTransfer" ${actionAttr("admit")}>${pointerTagFor('btnTransfer')}收治入院/转床</button>
    ${p.options.care ? `<button class="btn-secondary" id="btnCareJump" aria-haspopup="dialog"
        ${p.outcome === 'improved' && !p.options.careFallback ? 'disabled title="本次处置已完成"' : actionAttr("care")}>评估转介 ›</button>` : ''}
    ${inWardTreatment ? `<button type="button" class="btn-secondary" id="btnWardWait" aria-describedby="medicationStatus">等待下一事件</button>`
        : p.options.wardPlan ? `<button class="btn-secondary" id="btnWardPlan" aria-haspopup="dialog" ${actionAttr("ward_plan")}>留观处置${p.options.wardPlan.complete ? '（已完成）' : ' ›'}</button>` : ''}
    ${p.options.reassessment ? `<button class="btn-secondary" id="btnReassessment" aria-haspopup="dialog" ${actionAttr("reassess")}>留观复评${p.reassessment_result ? '（已完成）' : ' ›'}</button>` : ''}
    ${exitActionBtn}
  </div>
  </div>
  </div>`;
    } else {
        return `<div class="narrative-scroll narrative-idle" id="narrativeScroll">
  <div class="await-patient">${pixel('cross')}<div class="narrative-title">请选择患者</div></div>
  <div class="info-block"><p>点击诊室或病床格子查看患者详情并处理。</p></div>
</div><div class="patient-workbench" id="patientWorkbench"></div>`;
    }
}

function chartAction(id, label, minutes, lockAttr) {
    return `<button type="button" class="btn-ghost chart-action" id="${id}" ${lockAttr}>
        <span class="chart-action-label">${escapeHtml(label)}</span>
        <span class="chart-action-time">${escapeHtml(minutes)} 分钟</span>
    </button>`;
}

function renderChartActions(p, lockAttr) {
    const interview = p.caseData.interview;
    const actions = [
        gameState.department === 'psychiatry' && reviewableScales(p).length
            ? '<button class="btn-secondary" id="btnScaleReview">量表复盘</button>' : '',
        interview && !p.interviewed ? chartAction('btnInterview', '知情人访谈', p.options.interviewMinutes, clinicalActionAttr(p, 'interview', lockAttr)) : '',
        !p.hasSeenPhysicalExam ? chartAction('btnPhysicalExam', '查体', p.options.physicalExamMinutes, clinicalActionAttr(p, 'physical', lockAttr)) : ''
    ].filter(Boolean);
    return actions.join('');
}

function renderReassessmentResult(p) {
    const result = p.reassessment_result;
    if (!result) return '';
    return `<div class="info-block" data-reassessment-result><h4>留观复评</h4>
        <p>${escapeHtml(result.label)} · 交班加分 ${result.points} / 10，独立于首诊用药评分。</p></div>`;
}

function markAbbreviations(el) {
    if (!ABBREV_TIPS?.length) return;
    if (el.childElementCount) {
        if (el.querySelector('.lab-plain-note')) {
            for (const node of [...el.childNodes]) {
                if (node.nodeType !== Node.TEXT_NODE) continue;
                const span = document.createElement('span');
                span.textContent = node.textContent;
                node.replaceWith(span);
                markAbbreviations(span);
            }
        }
        return;
    }
    const names = new Set(ABBREV_TIPS.map(t => t.abbreviation.toLowerCase()));
    const pieces = el.textContent.split(/(抗 GBM|[a-z]+(?:-[a-z]+)?)/gi);
    if (pieces.length < 2) return;
    el.replaceChildren(...pieces.map(text => {
        if (!names.has(text.toLowerCase())) return text;
        const link = document.createElement('button');
        link.className = 'abbrev-tip';
        link.textContent = text;
        link.addEventListener('click', event => {
            event.stopPropagation();
            showAbbrevTip(link);
        });
        return link;
    }));
}

function attachAbbrevTipListeners() {
    const container = document.getElementById('screenContainer');
    if (!container || !gameState.settings.abbrevTipsEnabled) return;
    container.querySelectorAll('#narrativeScroll .info-block p').forEach(markAbbreviations);
}

function showAbbrevTip(triggerEl) {
    closeAbbrevPopover();
    const abbrevText = triggerEl.textContent.trim();
    const tip = ABBREV_TIPS.find(t => t.abbreviation.toLowerCase() === abbrevText.toLowerCase());
    if (!tip) return;
    const container = document.getElementById('abbrevPopoverContainer');
    if (!container) return;
    const rect = triggerEl.getBoundingClientRect();
    const popover = document.createElement('div');
    popover.className = 'abbrev-popover';
    popover.innerHTML = `<h5>${tip.abbreviation} · ${tip.zhFull}</h5>
<p><strong>${tip.enFull}</strong></p>
<p>${tip.meaning}</p>
<p style="font-size:11px;">${tip.usage}</p>`;
    container.appendChild(popover);
    if (typeof resetIdleActionHint === 'function') resetIdleActionHint();
    const popRect = popover.getBoundingClientRect();
    let top = rect.bottom + 4;
    let left = rect.left;
    const safeBottom = document.querySelector('.game-shell')?.getBoundingClientRect().bottom ?? window.innerHeight;
    if (top + popRect.height > safeBottom - 8) {
        top = rect.top - popRect.height - 4;
    }
    if (left + popRect.width > window.innerWidth - 8) {
        left = window.innerWidth - popRect.width - 8;
    }
    if (left < 8) left = 8;
    popover.style.top = Math.max(8, top) + 'px';
    popover.style.left = left + 'px';
    popover.addEventListener('click', (e) => {
        e.stopPropagation();
        closeAbbrevPopover();
    });
    document.addEventListener('click', closeAbbrevPopover, { once: true });
}

