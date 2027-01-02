// Workflow progress is presentation, not an additional clinical gate. Read
// blockers from the engine-coded view while retaining existing hint/lesson text.
function getPatientWorkflowGuidance(p, navigation, access = clinicalWorkflowView(p)) {
    if (access.inactive) {
        return { inSurgery: false, steps: [], primaryActionId: null, pendingActionIds: [], doneActionIds: [], readyToExit: false };
    }
    navigation ??= medicationNavigation(p, access);
    const isOutpatientOrER = Boolean(p.slotKey && p.slotKey.startsWith('op-'));
    const hintsOn = Boolean(gameState.settings && gameState.settings.hintsEnabled);
    const caseData = p.caseData || {};

    if (access.inSurgery && p.surgeryState) {
        return {
            inSurgery: true,
            surgeryText: `${surgeryStageName(p.surgeryState.phase)} · ${surgeryStageTiming(p.surgeryState)}`,
            steps: [],
            primaryActionId: null,
            pendingActionIds: [],
            doneActionIds: [],
            readyToExit: false
        };
    }

    const recExamIds = p.options.exam.filter(item => item.hint).map(item => item.id);
    const matchedRecCount = recExamIds.filter(id => (p.examsDone || []).some(e => e.id === id)).length;
    const examDone = hintsOn
        ? (recExamIds.length === 0 || matchedRecCount >= recExamIds.length)
        : ((p.examsDone || []).length > 0);

    const diagDone = hintsOn
        ? (p.diagnosisCorrect === true)
        : Boolean(p.diagnosisId);

    const surgeryPlan = p.options.surgery ? surgeryPresentation(p) : { hasSurgicalIndication: false };
    const treatDone = access.completed;
    // The status shortcut explains where ward medication lives, while the
    // workflow should still lead to initial monitoring before ward orders.
    const treatActionId = navigation.actionId === 'btnWardPlan' && access.wardRequirements.has(REQUIREMENT_CODE.initialMonitoring) && access.canOrderDevice
        ? 'btnDevice' : navigation.actionId || null;
    const steps = [
        { key: 'physical', label: '查体', actionId: 'btnPhysicalExam', done: Boolean(p.hasSeenPhysicalExam) },
        {
            key: 'exam',
            label: '检查',
            actionId: 'btnExam',
            done: examDone
        },
        { key: 'diag', label: '诊断', actionId: 'btnDiag', done: diagDone },
        { key: 'treat', label: '治疗', actionId: treatActionId, done: treatDone }
    ];

    // Cross-department consult: show after cross-dept diagnosis (no spoilers), or upfront when hints are ON.
    const selectedDiag = p.diagnosisId
        ? (caseData.diagnosisOptions || []).find(o => o.id === p.diagnosisId)
        : null;
    const correctDiag = (caseData.diagnosisOptions || []).find(o => o.correct);
    const needsConsultNoSpoiler = Boolean(selectedDiag && selectedDiag.primaryDept && selectedDiag.primaryDept !== gameState.department);
    const needsConsultWithHint = Boolean(hintsOn && correctDiag && correctDiag.primaryDept && correctDiag.primaryDept !== gameState.department);
    if (needsConsultNoSpoiler || needsConsultWithHint) {
        steps.push({
            key: 'consult',
            label: '会诊',
            actionId: 'btnConsult',
            done: Boolean(p.consultCompleted)
        });
    }

    // Hints-only clinical indications (admission & surgery) so zero spoilers when hints are OFF.
    if (hintsOn && p.needsAdmission) {
        steps.push({
            key: 'admit',
            label: '入院',
            actionId: 'btnTransfer',
            done: !isOutpatientOrER
        });
    }
    if (hintsOn && surgeryPlan.hasSurgicalIndication) {
        const needsAdmitBeforeSurgery = clinicalSurgeryView(p, access).reason === 'needs_admission';
        steps.push({
            key: 'surgery',
            label: '手术',
            actionId: needsAdmitBeforeSurgery ? 'btnTransfer' : 'btnSurgery',
            done: Boolean(p.surgeryResolved)
        });
    }

    // Completed steps are history. Pending steps can only recommend an
    // operation if its current Rust state-admission gate also allows it.
    const workBlock = clinicalActionBlock(p, 'physical');
    for (const step of steps) {
        step.blocked = step.actionId ? clinicalButtonBlock(p, step.actionId) : workBlock;
        if (!step.blocked && step.actionId === 'btnDiag' && p.carried)
            step.blocked = '已交接首诊诊断';
        if (!step.blocked && step.actionId === 'btnConsult' && !clinicalConsultView(p, gameState.department, access).allowed)
            step.blocked = '当前不可申请会诊';
    }
    const pendingSteps = steps.filter(s => !s.done);
    const doneActionIds = [...new Set(steps.filter(s => s.done).map(s => s.actionId))];
    const pendingActionIds = [...new Set(pendingSteps.filter(s => !s.blocked).map(s => s.actionId).filter(Boolean))];

    const exitBtnId = isOutpatientOrER ? 'btnFinishDiagnosis' : 'btnDischarge';
    let primaryActionId = null;
    let primaryLabel = '待完成';
    if (pendingSteps.length > 0) {
        // Skip disabled consult button until diagnosis is placed
        const firstActionable = pendingSteps.find(s => !s.blocked && s.actionId && !(s.actionId === 'btnConsult' && !needsConsultNoSpoiler));
        primaryActionId = firstActionable?.actionId || null;
        primaryLabel = '待完成';
    } else if (!clinicalButtonBlock(p, exitBtnId)) {
        primaryActionId = exitBtnId;
        primaryLabel = isOutpatientOrER ? '可结束诊断' : '可办理出院';
    }

    // If interactive tutorial is running on a specific target, let tutorial spotlight own the bounce.
    const tutorialOwnsBounce = Boolean(tutorialState.active && TUTORIAL_STEPS[tutorialState.stepIndex]?.interactive);

    return {
        inSurgery: false,
        steps,
        primaryActionId: tutorialOwnsBounce ? null : primaryActionId,
        primaryLabel,
        pendingActionIds,
        doneActionIds,
        readyToExit: pendingSteps.length === 0 && !clinicalButtonBlock(p, exitBtnId)
    };
}

function buildPatientClinicalHintBanner(p) {
    if (!p || p.inSurgery || !gameState.settings || !gameState.settings.hintsEnabled) return '';
    // During follow-through-only time the engine may reject every clinical
    // order except a bed-clearing discharge. Do not recommend barred orders.
    if (p.examOvertime && clinicalActionBlock(p, 'physical')) return '';
    const caseData = p.caseData || {};
    const isOutpatientOrER = Boolean(p.slotKey && p.slotKey.startsWith('op-'));
    const tags = [];

    const recExamIds = p.options.exam.filter(item => item.hint).map(item => item.id);
    if (recExamIds.length > 0) {
        const matched = recExamIds.filter(id => (p.examsDone || []).some(e => e.id === id)).length;
        tags.push(matched >= recExamIds.length ? '检查已齐' : (
            clinicalActionBlock(p, 'exam') ? '待查·暂不可开'
                : '待查'));
    }

    if (p.diagnosisCorrect === true) {
        tags.push('诊断已定');
    } else {
        tags.push('待确诊');
    }

    const deferred = typeof isDeferredCareCase === 'function' && isDeferredCareCase(caseData);
    const needDrug = (caseData.correctDrugIds || []).length > 0;
    const needDev = (caseData.correctDeviceIds || []).length > 0;
    if (p.outcome === 'improved') {
        tags.push('治疗完成');
    } else if (p.options.care?.length && !p.options.careFallback) {
        tags.push(clinicalActionBlock(p, 'care') ? '暂缓转介'
            : (p.options.treatment?.hasDrugRoute ? '用药或转介' : '评估转介'));
    } else if (deferred) {
        tags.push('暂缓用药');
    } else if (needDrug && needDev) {
        tags.push('用药＋仪器');
    } else if (needDrug) {
        tags.push('需用药');
    } else if (needDev) {
        tags.push('需仪器');
    }

    if (p.needsAdmission && isOutpatientOrER) {
        tags.push('建议入院');
    }

    const surgeryPlan = p.options.surgery
        ? surgeryPresentation(p)
        : { hasSurgicalIndication: false };
    if (surgeryPlan.hasSurgicalIndication) {
        if (p.surgeryResolved) {
            tags.push('手术完成');
        } else {
            tags.push(isOutpatientOrER && !p.critical ? '术前需入院' : '有手术指征');
        }
    } else if (caseData.surgeryReviewStatus === 'unverified') {
        tags.push('手术待审');
    } else {
        tags.push('无手术指征');
    }

    const correctDiag = (caseData.diagnosisOptions || []).find(o => o.correct);
    if (correctDiag && correctDiag.primaryDept && correctDiag.primaryDept !== gameState.department && !p.consultCompleted) {
        tags.push(`${getDeptName(correctDiag.primaryDept)}会诊`);
    }

    return `<div class="clinical-hint-banner" id="clinicalHintBanner" role="group" aria-label="临床提示">
        <span class="clinical-hint-title">临床提示</span>
        <div class="clinical-hint-tags">${tags.map(t => `<span class="clinical-hint-chip">${escapeHtml(t)}</span>`).join('')}</div>
    </div>`;
}

function buildWorkflowProgressHtml(guidance) {
    if (!guidance) return '';
    if (guidance.inSurgery) {
        return `<div class="workflow-progress-strip is-surgery" id="workflowProgressStrip">
            <span class="workflow-strip-label">诊疗进度</span>
            <span class="workflow-pill is-surgery-pill">${escapeHtml(guidance.surgeryText)}</span>
        </div>`;
    }
    if (!guidance.steps || !guidance.steps.length) return '';
    const firstPendingKey = guidance.steps.find(s => !s.done && !s.blocked && s.actionId)?.key || null;
    const pillsHtml = guidance.steps.map(step => {
        const cls = step.done
            ? 'is-done'
            : (step.key === firstPendingKey ? 'is-current' : 'is-pending');
        const content = `<span class="workflow-pill-icon" aria-hidden="true">${step.done ? '✓' : '•'}</span>
            <span>${escapeHtml(step.label)}</span>`;
        if (step.done)
            return `<span class="workflow-pill is-done" title="已完成">${content}</span>`;
        if (step.blocked)
            return `<span class="workflow-pill is-pending" title="${escapeHtml(step.blocked)}">
                <span>${escapeHtml(step.label)} · 暂不可操作</span></span>`;
        return step.actionId
            ? `<button type="button" class="workflow-pill ${cls}" data-focus-action="${escapeHtml(step.actionId)}" title="待完成：点击定位按钮">${content}</button>`
            : `<span class="workflow-pill ${cls}">${content}</span>`;
    }).join('');
    return `<div class="workflow-progress-strip" id="workflowProgressStrip" role="group" aria-label="诊疗待完成进度">
        <div class="workflow-pills">${pillsHtml}</div>
    </div>`;
}

const starRule = '正常交班即可晋级。正确治疗至少 1 人才有星，达到本班新患者的 25% 才可获二星，达到 50% 且零死亡才可获三星。仍需满足分数线。';

// On narrow screens the open chart hides the notification strip. Keep the latest
// corrective message readable until the relevant order is corrected.
function clinicalCorrection(p) {
    const entry = p.clinical_feedback;
    if (!entry?.text) return '';
    const text = gameState.settings.hintsEnabled && entry.hint_text ? entry.hint_text : entry.text;
    return '<div class="clinical-correction" role="status">' + escapeHtml(text) + '</div>';
}
