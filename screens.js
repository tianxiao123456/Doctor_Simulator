const mobileUIState = {
    drawerOpen: false,
    lastRenderedDrawerOpen: false,
    lastRenderedPatientId: null,
    lastScrollTop: 0,
    moreMenuOpen: false,
    isClosingDrawer: false
};

const HOME_DUTY_TIPS = [
    '病房患者与急诊危重患者可直接预约手术；普通门诊需先收治入院再安排手术。',
    '门诊点击「结束诊断」不消耗班次时间，但未稳妥处置的患者可能在 5 分钟内病情恶化返院。',
    '手术中患者会保留原床位并暂停危重倒计时，期间仍可随时翻阅完整病历。',
    '离院通知可以查看当班评分和总分变化。结束门诊诊断后还可查看诊断完整性明细。',
    '病历和检查报告中带虚线下划线的医学缩写（如 ECG、CT、BNP）均可点击查看中文释义。',
    '诊断出超出本科诊疗范围的疾病后，「会诊」按钮会自动点亮，请对口科室协助可稳妥得分。',
    '简单无危重；普通最多同时一名，困难最多两名，地狱不限。',
    '开具检查时，可输入拼音首字母快速检索，也可按名称或英文缩写查找。',
    '预约手术前先确认患者是否有手术指征。无指征手术会扣分。',
    '交班时刻仍有手术进行中的患者会在交班时自动提前结算，无需担心卡住班次。',
    '开启设置中的「提示」可标出正确诊断、用药、仪器与术式，适合熟悉临床流程，本班总分 ×0.80。',
    '开具诊断后，图鉴会收录该病例及其标准诊疗方案，随时可以回顾复盘。'
];

let homeTipIndex = Math.floor(Math.random() * HOME_DUTY_TIPS.length);

function getHomeDashboardStats() {
    return {
        deptCount: 1,
        totalCases: snapshot.cases.length,
        levelLabel: 'L' + String(snapshot.unlocked).padStart(2, '0'),
        totalStars: snapshot.progress.reduce((a,b) => a + b, 0),
        collectedCases: snapshot.collection.length,
        collectionPct: Math.round(snapshot.collection.length / snapshot.cases.length * 100)
    };
}
function formatActiveRunSummary(run) {
    if (!run) return '没有进行中的班次';
    const dept = typeof getDeptName === 'function' ? getDeptName(run.department) : (run.department || '值班中');
    const shiftLabel = run.shiftType === 'night' ? '夜班' : '白班';
    const clock = typeof formatTime === 'function' && Number.isFinite(Number(run.gameMinutes))
        ? formatTime(run.gameMinutes)
        : '';
    return clock ? `${dept} · ${shiftLabel} · ${clock}` : `${dept} · ${shiftLabel}`;
}

function tutorialBullets(...lines) {
    return '<ul class="tutorial-bullet-list">' + lines.map(line => `<li>${line}</li>`).join('') + '</ul>';
}

function cheapestSkill() {
    const prices = Object.entries(snapshot.skillCosts)
        .map(([key, costs]) => costs[snapshot.skills[key]]).filter(Number.isFinite);
    return Math.min(...prices);
}

const TUTORIAL_STEPS = [
    {
        id:'header_notif', headline:'值班时钟', subtitle:'看懂白夜班时间与推进规则',
        selector:'.game-header', mobileDrawer:'close',
        bodyHtml:tutorialBullets(
            '白班 <strong>08:00–17:00</strong>，夜班 <strong>17:00–次日 08:00</strong>。危重患者尚未稳定时可能加班。',
            '查体、诊断、治疗和待命都会推进时间。开检查或转介不跳时，到点完成，患者有空床后返回。')
    },
    {
        id:'select_patient', headline:'接诊患者', subtitle:'点亮床位卡片，查看第一位病人',
        selector:'.slot-cell:not(.empty-slot)', fallbackSelector:'.right-slots', mobileDrawer:'close',
        interactive:true, actionKey:'select_patient', pointerLabel:'点这里接诊', taskPrompt:'点击高亮床位，打开病历',
        bodyHtml:tutorialBullets(
            '上方是门诊，夜班改为急诊留观。下方是住院病房。',
            '床位底色从<strong>绿 → 黄 → 橙 → 红</strong>，病情逐渐加重。红框表示危重倒计时。')
    },
    {
        id:'read_chart', headline:'阅读病历', subtitle:'先看主诉自述，看不懂缩写就点它',
        selector:'#narrativeScroll', mobileDrawer:'open',
        bodyHtml:tutorialBullets('先找患者哪里不舒服、持续多久，再对照病历里的既往情况。',
            '点击带虚线的医学缩写，如 <code>ECG</code> 或 <code>CT</code>，可以查看释义。')
    },
    {
        id:'physical_exam', headline:'体格检查', subtitle:'查体 10 分钟，获取体征与即时奖励',
        selector:'#btnPhysicalExam', mobileDrawer:'open', interactive:true, actionKey:'physical_exam',
        pointerLabel:'点这里查体', taskPrompt:'点击「查体」，留意患者的反馈',
        bodyHtml:tutorialBullets('先看体征，判断病情急缓。查体基础奖励 <strong>+10 金币</strong>，压力减 1。',
            '一般科室查体占完整性 10 分。精神科查体提供线索，单独不计分。')
    },
    {
        id:'swipe_notif', headline:'处理通知', subtitle:'左右划走顶栏卡片，点击直达病床',
        selector:'.notification-card.notif-top-card', fallbackSelector:'.notification-band', mobileDrawer:'close',
        interactive:true, actionKey:'swipe_notification', pointerLabel:'左 / 右划走', taskPrompt:'用鼠标或手指横向划走通知',
        bodyHtml:tutorialBullets('顶栏会提醒检查回报、病情变化和连击奖励。点击患者通知可跳到对应床位。')
    },
    {
        id:'order_exam', headline:'开具检查', subtitle:'勾选推荐检查，看懂异常高亮与通俗解读',
        selector:'#btnExam', mobileDrawer:'open', interactive:true, actionKey:'exam_submitted', tempHints:['exam'],
        pointerLabel:'开检查', taskPrompt:'勾选一项推荐检查并确认，教学提示不扣分',
        bodyHtml:tutorialBullets('检查占完整性 20 分。每项推荐检查回报时 <strong>+6 金币</strong>。',
            '简单、普通难度默认高亮异常并附通俗解读。可在设置里独立开关，解读不扣分。')
    },
    {
        id:'make_diagnosis', headline:'临床诊断', subtitle:'综合线索下诊断，3 连触发「诊疗顺手」',
        selector:'#btnDiag', mobileDrawer:'open', interactive:true, actionKey:'diag_submitted', tempHints:['diagnosis'],
        pointerLabel:'下诊断', taskPrompt:'对照检查报告，选择标出的诊断并确认',
        bodyHtml:tutorialBullets('首次诊断准确 <strong>+15 金币</strong>，恢复专注和士气，不扣精力。误诊时留意顶栏的核对建议。',
            '诊断、治疗分别累计，每连对 3 次额外获得 20 金币，压力减 8，士气加 5。')
    },
    {
        id:'core_treatment', headline:'对症治疗', subtitle:'开具药物或仪器，稳住病情并赚够升级启动金',
        mobileDrawer:'open', interactive:true, actionKey:'treatment_submitted', tempHints:['drug','device','care','exam','diagnosis','ward_plan'],
        pointerLabel:'继续处置', taskPrompt:'按高亮提示完成治疗，教学提示不扣分',
        bodyHtml:tutorialBullets('按提示开齐药物和仪器，或完成评估转介。确诊后首次有效处置共奖 <strong>29 金币</strong>。',
            '跨科疾病可请对应科室会诊，需要住院时点「收治入院/转床」。')
    },
    {
        id:'surgery_exit', headline:'手术与离院', subtitle:'认清手术指征，稳妥处置再结束诊断',
        selector:'#patientActionButtons', mobileDrawer:'open',
        bodyHtml:tutorialBullets('有手术指征时可预约手术，从 3 个术式中选 1 个。普通门诊需先收治入院。',
            '病情稳定后，门诊点「结束诊断」，病房点「办理出院」。离院后 5 分钟内仍可能恶化返院。')
    },
    {
        id:'bottom_dock', headline:'当班评分与待命', subtitle:'盯紧评分条，空档点待命回状态',
        selector:'#hudBottomDock', mobileDrawer:'close',
        bodyHtml:tutorialBullets('当班评分条反映接诊表现与在院负荷，指针越靠左越好。',
            '待命 15、30 或 60 分钟，等检查回报并恢复状态。窄屏点右下角 <code>⋯</code> 展开，留意危重倒计时。')
    },
    {
        id:'doctor_skills', headline:'技能升级', mobileDrawer:'close', selector:'#btnDoctor',
        get subtitle() {
            const price = cheapestSkill();
            if (!Number.isFinite(price)) return '三项技能已满级，查看你的技能效果';
            return price === snapshot.skillCosts.insight[0] && !Object.values(snapshot.skills).some(Boolean)
                ? `花 ${price} 金币，亲手解锁你的第一个医生技能` : `查看技能效果，下一次升级最低需 ${price} 金币`;
        },
        interactive:true, actionKey:'skill_upgraded', pointerLabel:'医生状态', taskPrompt:'点击左下角医生状态 → 技能升级，学习或升级任意一项',
        get bodyHtml() {
            return tutorialBullets(
                `前三等级分别需 <strong>${snapshot.skillCosts.insight.slice(0,3).join(' / ')} 金币</strong>，技能跨班保留。`,
                '<strong>洞察</strong>减少遮挡并提供线索，<strong>直觉</strong>高亮候选项，<strong>熟练</strong>缩短新检查耗时。');
        }
    },
    {
        id:'scoring_hints', headline:'评分与提示', subtitle:'了解星级规则，随时开关全流程提示',
        mobileDrawer:'close', centered:true, isScoringSummary:true
    }
];


const tutorialState = {
    active: false,
    stepIndex: 0,
    patientId: null,
    keyHandler: null,
    resizeHandler: null,
    repositionTimer: null,
    autoAdvanceTimer: null,
    completedSteps: new Set(),
    suspendedForModal: false,
    activeTargetEl: null
};

function isTutorialTempHintActive(kind) {
    if (!tutorialState.active) return false;
    const step = TUTORIAL_STEPS[tutorialState.stepIndex];
    return Boolean(step?.tempHints && (!kind || step.tempHints.includes(kind)));
}

function clearTutorialTargetHighlight() {
    if (tutorialState.activeTargetEl && tutorialState.activeTargetEl.classList) {
        tutorialState.activeTargetEl.classList.remove('tutorial-target-bounce');
    }
    tutorialState.activeTargetEl = null;
}

function setTutorialLayerSuspended(suspended) {
    tutorialState.suspendedForModal = Boolean(suspended);
    const layer = typeof document !== 'undefined' ? document.getElementById('tutorialLayer') : null;
    if (layer && layer.classList) {
        layer.classList.toggle('is-modal-suspended', tutorialState.suspendedForModal);
    }
}

function onTutorialModalClosed() {
    if (!tutorialState.active || !tutorialState.suspendedForModal) return;
    setTutorialLayerSuspended(false);
    if (!tutorialState.autoAdvanceTimer) {
        renderTutorialStep();
    }
}

function notifyTutorialAction(actionKey) {
    if (!tutorialState.active) return;
    const step = TUTORIAL_STEPS[tutorialState.stepIndex];
    if (!step) return;

    if (actionKey.endsWith('_modal_open')) {
        const modal = actionKey.slice(0, -'_modal_open'.length);
        const skillPanel = step.id === 'doctor_skills' && ['doctor','skills'].includes(modal);
        if (skillPanel || isTutorialTempHintActive(modal === 'diag' ? 'diagnosis' : modal) ||
            (step.id === 'core_treatment' && modal === 'admit')) {
            setTutorialLayerSuspended(true);
            if (skillPanel) {
                const button = document.querySelector('#btnSkills, [data-upgrade]:not(:disabled)');
                button?.classList.add('tutorial-learning');
                button?.scrollIntoView({block:'nearest'});
            }
        }
        return;
    }

    if (step.interactive && step.actionKey === actionKey) {
        if (step.id === 'select_patient') tutorialState.patientId = gameState.selectedPatientId;
        tutorialState.completedSteps.add(step.id);
        setTutorialLayerSuspended(false);
        if (tutorialState.autoAdvanceTimer) {
            clearTimeout(tutorialState.autoAdvanceTimer);
            tutorialState.autoAdvanceTimer = null;
        }
        const taskPill = typeof document !== 'undefined' ? document.getElementById('tutorialTaskPill') : null;
        if (taskPill && taskPill.classList) {
            taskPill.classList.remove('is-pending');
            taskPill.classList.add('is-done');
            taskPill.textContent = '✓ 已完成，即将进入下一步…';
        }
        document.getElementById('btnTutorialWait')?.remove();
        const delay = (typeof prefersReducedMotion === 'function' && prefersReducedMotion()) ? 40 : 420;
        tutorialState.autoAdvanceTimer = setTimeout(() => {
            tutorialState.autoAdvanceTimer = null;
            if (!tutorialState.active) return;
            if (tutorialState.stepIndex < TUTORIAL_STEPS.length - 1) {
                tutorialState.stepIndex++;
                renderTutorialStep();
            }
        }, delay);
    }
}

function getPatientWorkflowGuidance(p, navigation = p && medicationNavigation(p)) {
    if (!p || p.status !== 'active') {
        return { inSurgery: false, steps: [], primaryActionId: null, pendingActionIds: [], doneActionIds: [], readyToExit: false };
    }
    const isOutpatientOrER = Boolean(p.slotKey && p.slotKey.startsWith('op-'));
    const hintsOn = Boolean(gameState.settings && gameState.settings.hintsEnabled);
    const caseData = p.caseData || {};

    if (p.inSurgery && p.surgeryState) {
        return {
            inSurgery: true,
            surgeryText: `手术中 · 预计 ${formatTime(p.surgeryState.completeAt)} 回床`,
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
    const treatDone = p.options.wardPlan ? p.options.wardPlan.complete : p.outcome === 'improved';
    // The status shortcut explains where ward medication lives, while the
    // workflow should still lead to initial monitoring before ward orders.
    const treatActionId = navigation.actionId === 'btnWardPlan' && p.options.wardPlan?.missing.includes('完成首诊监护') && p.options.treatment.canOrderDevice
        ? 'btnDevice' : navigation.actionId || null;
    const steps = [
        { key: 'physical', label: '查体', actionId: 'btnPhysicalExam', done: Boolean(p.hasSeenPhysicalExam) },
        {
            key: 'exam',
            label: hintsOn && recExamIds.length > 0 ? `检查 ${matchedRecCount}/${recExamIds.length}` : '检查',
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
        const needsAdmitBeforeSurgery = isOutpatientOrER && !p.critical;
        steps.push({
            key: 'surgery',
            label: '手术',
            actionId: needsAdmitBeforeSurgery ? 'btnTransfer' : 'btnSurgery',
            done: Boolean(p.surgeryResolved)
        });
    }

    const pendingSteps = steps.filter(s => !s.done);
    const doneActionIds = [...new Set(steps.filter(s => s.done).map(s => s.actionId))];
    const pendingActionIds = [...new Set(pendingSteps.map(s => s.actionId))];

    const exitBtnId = isOutpatientOrER ? 'btnFinishDiagnosis' : 'btnDischarge';
    let primaryActionId = null;
    let primaryLabel = '待完成';
    if (pendingSteps.length > 0) {
        // Skip disabled consult button until diagnosis is placed
        const firstActionable = pendingSteps.find(s => s.actionId && !(s.actionId === 'btnConsult' && !needsConsultNoSpoiler));
        primaryActionId = firstActionable?.actionId || null;
        primaryLabel = '待完成';
    } else {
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
        readyToExit: pendingSteps.length === 0
    };
}

function buildPatientClinicalHintBanner(p) {
    if (!p || p.inSurgery || !gameState.settings || !gameState.settings.hintsEnabled) return '';
    const caseData = p.caseData || {};
    const isOutpatientOrER = Boolean(p.slotKey && p.slotKey.startsWith('op-'));
    const tags = [];

    const recExamIds = p.options.exam.filter(item => item.hint).map(item => item.id);
    if (recExamIds.length > 0) {
        const matched = recExamIds.filter(id => (p.examsDone || []).some(e => e.id === id)).length;
        tags.push(matched >= recExamIds.length ? '推荐检查已齐' : `推荐检查 ${matched}/${recExamIds.length}`);
    }

    if (p.diagnosisCorrect === true) {
        tags.push('诊断已确认');
    } else {
        tags.push('待确认诊断');
    }

    const deferred = typeof isDeferredCareCase === 'function' && isDeferredCareCase(caseData);
    const needDrug = (caseData.correctDrugIds || []).length > 0;
    const needDev = (caseData.correctDeviceIds || []).length > 0;
    if (p.outcome === 'improved') {
        tags.push('治疗已完成');
    } else if (p.options.care?.length && !p.options.careFallback) {
        tags.push(p.options.treatment?.hasDrugRoute ? '用药或评估转介' : '评估转介');
    } else if (deferred) {
        tags.push('建议暂不开药并评估');
    } else if (needDrug && needDev) {
        tags.push('需用药 + 仪器');
    } else if (needDrug) {
        tags.push('需用药治疗');
    } else if (needDev) {
        tags.push('需仪器治疗');
    }

    if (p.needsAdmission && isOutpatientOrER) {
        tags.push('建议收治入院');
    }

    const surgeryPlan = p.options.surgery
        ? surgeryPresentation(p)
        : { hasSurgicalIndication: false };
    if (surgeryPlan.hasSurgicalIndication) {
        if (p.surgeryResolved) {
            tags.push('对症手术已完成');
        } else {
            tags.push(isOutpatientOrER && !p.critical ? '有手术指征（需先入院）' : '有手术指征');
        }
    } else {
        tags.push('无手术指征');
    }

    const correctDiag = (caseData.diagnosisOptions || []).find(o => o.correct);
    if (correctDiag && correctDiag.primaryDept && correctDiag.primaryDept !== gameState.department && !p.consultCompleted) {
        tags.push(`需请${getDeptName(correctDiag.primaryDept)}会诊`);
    }

    return `<div class="clinical-hint-banner" id="clinicalHintBanner">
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
    const firstPendingKey = guidance.steps.find(s => !s.done)?.key || null;
    const pillsHtml = guidance.steps.map(step => {
        const cls = step.done
            ? 'is-done'
            : (step.key === firstPendingKey ? 'is-current' : 'is-pending');
        const content = `<span class="workflow-pill-icon" aria-hidden="true">${step.done ? '✓' : '•'}</span>
            <span>${escapeHtml(step.label)}</span>`;
        return step.actionId
            ? `<button type="button" class="workflow-pill ${cls}" data-focus-action="${escapeHtml(step.actionId)}" title="${step.done ? '已完成' : '待完成：点击定位按钮'}">${content}</button>`
            : `<span class="workflow-pill ${cls}">${content}</span>`;
    }).join('');
    return `<div class="workflow-progress-strip" id="workflowProgressStrip" aria-label="诊疗待完成进度">
        <span class="workflow-strip-label">流程</span>
        <div class="workflow-pills">${pillsHtml}</div>
    </div>`;
}

const screenTransitionState = {
    exitTimer: null,
    enterDirection: null
};

function cancelPendingScreenTransition() {
    if (screenTransitionState.exitTimer) {
        clearTimeout(screenTransitionState.exitTimer);
        screenTransitionState.exitTimer = null;
    }
}

function transitionToScreen(nextScreen, direction = 'forward', beforeCommit = null) {
    cancelPendingScreenTransition();
    const container = typeof document !== 'undefined' ? document.getElementById('screenContainer') : null;
    const currentRoot = container ? container.firstElementChild : null;
    const skipAnim = (typeof prefersReducedMotion === 'function' && prefersReducedMotion()) ||
        !currentRoot ||
        !currentRoot.classList ||
        typeof setTimeout !== 'function';

    if (skipAnim) {
        screenTransitionState.enterDirection = null;
        if (typeof beforeCommit === 'function') beforeCommit();
        if (nextScreen) {
            gameState.screen = nextScreen;
            renderScreen();
        }
        return;
    }

    const exitClass = direction === 'back'
        ? 'screen-exit-back'
        : (direction === 'enter_game' ? 'screen-exit-enter-game' : 'screen-exit-forward');
    currentRoot.classList.remove(
        'screen-enter-forward', 'screen-enter-back', 'screen-enter-game',
        'screen-exit-forward', 'screen-exit-back', 'screen-exit-enter-game'
    );
    currentRoot.classList.add('screen-exiting', exitClass);

    screenTransitionState.exitTimer = setTimeout(() => {
        screenTransitionState.exitTimer = null;
        screenTransitionState.enterDirection = direction;
        if (typeof beforeCommit === 'function') beforeCommit();
        if (nextScreen) {
            gameState.screen = nextScreen;
            renderScreen();
        }
    }, 200);
}

function applyScreenEnterAnimation(container) {
    const direction = screenTransitionState.enterDirection;
    screenTransitionState.enterDirection = null;
    if (!direction || !container) return;
    if (typeof prefersReducedMotion === 'function' && prefersReducedMotion()) return;
    const target = container.firstElementChild;
    if (!target || !target.classList) return;
    const enterClass = direction === 'back'
        ? 'screen-enter-back'
        : (direction === 'enter_game' ? 'screen-enter-game' : 'screen-enter-forward');
    target.classList.add(enterClass);
    let cleaned = false;
    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        if (target.classList) target.classList.remove(enterClass);
        if (tutorialState.active) {
            const layer = typeof document !== 'undefined' ? document.getElementById('tutorialLayer') : null;
            const step = tutorialStep();
            if (layer && step) positionTutorialElements(step, layer);
        }
    };
    if (typeof target.addEventListener === 'function') {
        target.addEventListener('animationend', cleanup, { once: true });
    }
    setTimeout(cleanup, 400);
}

function buildTutorialScoringHtml() {
    const hintsOn = Boolean(gameState.settings && gameState.settings.hintsEnabled);
    return `
        <div class="tutorial-score-grid">
            <div class="tutorial-score-card">
                <h4>基础诊疗与手术加减分</h4>
                <div class="tutorial-score-row"><span>诊断正确 / 错误</span><span class="tutorial-score-val"><span class="score-pos">+50</span> / <span class="score-neg">-80</span></span></div>
                <div class="tutorial-score-row"><span>治疗正确 / 错误</span><span class="tutorial-score-val"><span class="score-pos">+40</span> / <span class="score-neg">-60</span></span></div>
                <div class="tutorial-score-row"><span>危重稳定 / 跨科会诊</span><span class="tutorial-score-val"><span class="score-pos">+30</span> / <span class="score-pos">+20</span></span></div>
                <div class="tutorial-score-row"><span>无指征手术 / 候诊离开</span><span class="tutorial-score-val score-neg">-60 / -30</span></div>
                <div class="tutorial-score-row"><span>有害 / 多余的额外治疗</span><span class="tutorial-score-val score-neg">-30 / -10</span></div>
                <div class="tutorial-score-note">基础分 1000，加上诊疗奖惩、完整性奖惩和当班评级，再乘以难度和提示倍率，向下取整，最低为 0 分。</div>
            </div>
            <div class="tutorial-score-card">
                <h4>诊断完整性 & 风险扣分</h4>
                <div class="tutorial-score-row"><span>完整性权重（换算百分制）</span><span class="tutorial-score-val">治45 · 诊25 · 检20</span></div>
                <div class="tutorial-score-row"><span>恶化返院 / 不稳定出院</span><span class="tutorial-score-val"><span class="score-neg">-50</span> / <span class="score-neg">-30</span></span></div>
                <div class="tutorial-score-row"><span>危重死亡（基础扣分）</span><span class="tutorial-score-val"><span class="score-neg">-200</span></span></div>
                <div class="tutorial-score-row"><span>失败红线</span><span class="tutorial-score-val">闯关单班死 ≥ 2</span></div>
                <div class="tutorial-score-note">难度倍率：简单×0.8 · 普通×1.0 · 困难×1.1 · 地狱×1.25；星级：简单 400/700/900 · 其余 500/700/900。</div>
            </div>
        </div>
        <div class="tutorial-hints-callout">
            <div class="tutorial-hints-copy">
                <div class="tutorial-hints-title">全流程提示可随时开关，已学技能跨班保留</div>
                <div class="tutorial-hints-desc">在<strong>「设置 → 提示」</strong>中随时可开启或关闭；本班一旦开启便按提示倍率结算。开启后详情页会展示<strong>临床提示摘要</strong>，并标出推荐检查、诊断、药物、仪器、会诊科室与手术指征（本班总分 ×0.80）。</div>
            </div>
            <label class="tutorial-hints-action">
                <span>立即开启新手提示</span>
                <button type="button" class="toggle-switch ${hintsOn ? 'on' : ''}" id="btnTutorialHintsToggle" aria-pressed="${hintsOn ? 'true' : 'false'}" aria-label="立即开启新手提示"></button>
            </label>
        </div>`;
}

function ensureTutorialLayer() {
    if (typeof document === 'undefined' || !document.body) return null;
    let layer = document.getElementById('tutorialLayer');
    if (!layer) {
        layer = document.createElement('div');
        layer.id = 'tutorialLayer';
        layer.className = 'tutorial-layer';
        layer.setAttribute('role', 'dialog');
        layer.setAttribute('aria-modal', 'true');
        layer.setAttribute('aria-label', '新手教程引导');
        document.body.appendChild(layer);
    }
    return layer;
}

function closeTutorialOverlay() {
    if (tutorialState.repositionTimer) {
        clearTimeout(tutorialState.repositionTimer);
        tutorialState.repositionTimer = null;
    }
    if (tutorialState.autoAdvanceTimer) {
        clearTimeout(tutorialState.autoAdvanceTimer);
        tutorialState.autoAdvanceTimer = null;
    }
    clearTutorialTargetHighlight();
    if (tutorialState.keyHandler && typeof document !== 'undefined') {
        document.removeEventListener('keydown', tutorialState.keyHandler);
        tutorialState.keyHandler = null;
    }
    if (tutorialState.resizeHandler && typeof window !== 'undefined') {
        window.removeEventListener('resize', tutorialState.resizeHandler);
        tutorialState.resizeHandler = null;
    }
    if (tutorialState.active && snapshot.phase === 'game') setTutorial(false);
    tutorialState.active = false;
    tutorialState.suspendedForModal = false;
    const layer = typeof document !== 'undefined' ? document.getElementById('tutorialLayer') : null;
    if (layer && layer.parentNode) {
        layer.parentNode.removeChild(layer);
    }
    if (gameState.screen === 'game') {
        renderGameHUD();
    }
    if (typeof audioEngine !== 'undefined' && typeof audioEngine.syncMusicState === 'function') {
        audioEngine.syncMusicState();
    }
}

// A sent-out patient loses the slot until the last result arrives. Keep the visit id.
function tutorialStep() {
    const step = {...TUTORIAL_STEPS[tutorialState.stepIndex]};
    const p = gameState.patients[tutorialState.patientId];
    if (step.id === 'doctor_skills' && snapshot.coins < cheapestSkill()) {
        step.browse = true;
        step.taskPrompt = Number.isFinite(cheapestSkill())
            ? '当前金币不足以升至下一级。可以打开医生状态看看，或直接点「下一步」。'
            : '技能均已满级。可以打开医生状态看看，或直接点「下一步」。';
    }
    if (!['make_diagnosis','core_treatment'].includes(step.id)) return step;
    if (p && (p.status === 'referring' || p.status === 'examining' || p.ward_plan_due_at > 0 || p.status === 'waiting')) {
        const due = Math.max(p.pending_referral?.due_at || 0, p.ward_plan_due_at, ...p.pending_exams.map(item => item.due_at));
        const minutes = [15,30,60].find(n => Math.ceil(n * getDifficultyMultiplier(gameState.difficulty) / 5) * 5 >= due - snapshot.now) || 60;
        const waiting = p.status === 'waiting';
        step.mobileDrawer = 'close';
        step.waitMinutes = !waiting ? minutes : 0;
        step.selector = step.waitMinutes && !isCompactViewport() ? '#btnStandby' + minutes : '#hudBottomDock';
        step.browse = true;
        step.pointerLabel = step.waitMinutes && !isCompactViewport() ? '待命' : '';
        step.interactive = Boolean(step.waitMinutes) && !isCompactViewport();
        step.taskPrompt = waiting ? '报告已回，患者在等空床。可点「下一步」跳过，腾出床位后再接诊。'
            : `${p.name}正在${p.pending_referral ? '转介评估' : p.ward_plan_due_at ? '接受留观处置' : '检查'}。可先待命等回报，或点「下一步」跳过本步实操。`;
    } else if (!p || p.status !== 'active' || p.inSurgery) {
        step.browse = true;
        step.selector = null;
        step.taskPrompt = '当前患者暂时无法接诊，可点「下一步」跳过本步实操。';
    } else if (step.id === 'core_treatment') {
        const ward = p.options.wardPlan;
        let target = getPatientWorkflowGuidance(p).steps.find(s => s.key === 'treat')?.actionId;
        if (!p.diagnosisCorrect) target = 'btnDiag';
        else if (ward && !p.stabilized) target = 'btnDevice';
        else if (ward?.missing.includes('收治入院')) target = 'btnTransfer';
        else if (ward?.missing.length) target = 'btnExam';
        else if (!ward && p.options.treatment.hasDeviceRoute && p.drugsConfirmed) target = 'btnDevice';
        step.selector = target ? '#' + target : null;
        const tasks = {
            btnDiag:'先确认标出的诊断，再继续治疗',
            btnDrug:'打开用药，按教学提示开立药物',
            btnDevice:'请勾选全部标出的支持仪器并确认',
            btnCareJump:'打开评估转介，提交推荐方案',
            btnInterview:'用药前先完成知情人访谈',
            btnTransfer:'先收治入院，再开具留观处置',
            btnExam:'留观前还需检查，请补齐肾功能和血气分析',
            btnWardPlan:'按提示选择一种药物和所有推荐处置'
        };
        step.taskPrompt = tasks[target] || step.taskPrompt;
        if (p.outcome === 'improved' || !target || (target === 'btnDrug' && !p.options.treatment.canOrderDrug)) {
            step.browse = true;
            step.selector = null;
            step.taskPrompt = p.outcome === 'improved' ? '已完成有效治疗，可点「下一步」。'
                : '暂无可用药械。可先待命等检查回报，或点「下一步」跳过本步实操。';
        }
    }
    return step;
}

function tutorialActionComplete(action, before) {
    if (!tutorialState.active) return;
    const step = TUTORIAL_STEPS[tutorialState.stepIndex];
    const p = gameState.patients[tutorialState.patientId];
    if (step.id === 'core_treatment') {
        if (p?.outcome === 'improved' && before.patients[p.uid]?.outcome !== 'improved') {
            notifyTutorialAction('treatment_submitted');
        } else renderTutorialStep();
        return;
    }
    if (step.id === 'make_diagnosis' && (action.kind === 'standby' || action.kind === 'diagnosis' && !p?.correct)) {
        renderTutorialStep();
        return;
    }
    const task = {physical:'physical_exam',exam:'exam_submitted',diagnosis:'diag_submitted',upgrade:'skill_upgraded'}[action.kind];
    if (task) notifyTutorialAction(task);
}


function prepareTutorialTargetForStep(step) {
    if (gameState.screen !== 'game') return;
    setMobileMoreMenuOpen(false);
    if (step.id === 'swipe_notif') {
        if (isCompactViewport()) closeMobileDrawer(true);
        if (!gameState.notifications || gameState.notifications.length === 0) {
            const firstActive = gameState.patients.find(item => item.status === 'active') || null;
            pushNotification('lab', firstActive ? firstActive.uid : null, firstActive ? firstActive.slotKey : null, '教学体验通知 · 请左划或右划将其隐去');
        } else {
            renderNotifications();
        }
        return;
    }
    if (step.mobileDrawer === 'open') {
        let p = gameState.patients[tutorialState.patientId];
        if (!p) {
            p = gameState.patients.find(item => item.status === 'active' && item.slotKey) || null;
        }
        if (p?.status === 'active') {
            tutorialState.patientId = p.uid;
            gameState.selectedPatientId = p.uid;
        }
        if (p?.status === 'active' && isCompactViewport()) {
            openMobileDrawerState();
        }
        renderGameHUD();
    } else if (step.mobileDrawer === 'close' && isCompactViewport()) {
        closeMobileDrawer(true);
    }
}

function resolveTutorialTargetElement(step) {
    if (step.centered || typeof document === 'undefined') return null;
    if (step.selector) {
        const el = document.querySelector(step.selector);
        if (el) return el;
    }
    if (step.fallbackSelector) {
        return document.querySelector(step.fallbackSelector);
    }
    return null;
}

function positionTutorialElements(step, layer) {
    if (!layer) return;
    const spotlight = layer.querySelector('.tutorial-spotlight');
    const popover = layer.querySelector('.tutorial-popover');
    const pointerArrow = layer.querySelector('.tutorial-pointer-arrow');
    const maskTop = layer.querySelector('.tutorial-mask-top');
    const maskBottom = layer.querySelector('.tutorial-mask-bottom');
    const maskLeft = layer.querySelector('.tutorial-mask-left');
    const maskRight = layer.querySelector('.tutorial-mask-right');
    const clickGuard = layer.querySelector('.tutorial-click-guard');
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    // The open patient sheet uses the measured browser toolbar inset. The overview
    // reserves a larger fallback inset, which may end above the bottom row of actions.
    const sheet = document.querySelector('#leftNarrative.drawer-open');
    const vh = sheet?.getBoundingClientRect().bottom || layer.getBoundingClientRect().height || window.innerHeight;
    if (!popover) return;

    clearTutorialTargetHighlight();
    const targetEl = resolveTutorialTargetElement(step);
    if (targetEl && typeof targetEl.scrollIntoView === 'function') {
        const scrollParent = typeof targetEl.closest === 'function' ? targetEl.closest('#narrativeScroll, .bed-list') : null;
        if (scrollParent && scrollParent !== targetEl && typeof scrollParent.getBoundingClientRect === 'function' && typeof targetEl.getBoundingClientRect === 'function') {
            const pRect = scrollParent.getBoundingClientRect();
            const tRect = targetEl.getBoundingClientRect();
            if (scrollParent.id === 'narrativeScroll' && vw < 681) {
                scrollParent.scrollTop += tRect.top - pRect.top - 10;
            } else if (tRect.top < pRect.top + 8 || tRect.bottom > pRect.bottom - 8) {
                targetEl.scrollIntoView({ block: 'center', inline: 'nearest' });
            }
        }
    }
    let rect = null;
    if (targetEl && typeof targetEl.getBoundingClientRect === 'function') {
        const raw = targetEl.getBoundingClientRect();
        if (raw.width > 0 && raw.height > 0) {
            const pad = step.interactive ? 4 : 6;
            const top = Math.max(4, raw.top - pad);
            const left = Math.max(4, raw.left - pad);
            const right = Math.min(vw - 4, raw.right + pad);
            const needsReadingSpace = step.id === 'read_chart' && vw < 681;
            const bottom = Math.min(needsReadingSpace ? Math.max(top + 46, vh - 295) : vh - 4, raw.bottom + pad);
            rect = {
                top,
                left,
                width: Math.max(24, right - left),
                height: Math.max(24, bottom - top),
                bottom,
                right
            };
        }
    }

    if (rect && step.interactive && step.actionKey !== 'swipe_notification' && targetEl && targetEl.classList) {
        targetEl.classList.add('tutorial-target-bounce');
        tutorialState.activeTargetEl = targetEl;
    }

    const useHolePunch = Boolean(rect && (step.interactive || step.id === 'read_chart'));
    if (clickGuard) {
        clickGuard.style.display = useHolePunch ? 'none' : 'block';
    }
    if (maskTop && maskBottom && maskLeft && maskRight) {
        if (useHolePunch) {
            maskTop.style.display = 'block';
            maskBottom.style.display = 'block';
            maskLeft.style.display = 'block';
            maskRight.style.display = 'block';
            maskTop.style.top = '0px';
            maskTop.style.left = '0px';
            maskTop.style.width = vw + 'px';
            maskTop.style.height = Math.max(0, rect.top) + 'px';
            maskBottom.style.top = Math.min(vh, rect.bottom) + 'px';
            maskBottom.style.left = '0px';
            maskBottom.style.width = vw + 'px';
            maskBottom.style.bottom = '0px';
            maskLeft.style.top = rect.top + 'px';
            maskLeft.style.left = '0px';
            maskLeft.style.width = Math.max(0, rect.left) + 'px';
            maskLeft.style.height = rect.height + 'px';
            maskRight.style.top = rect.top + 'px';
            maskRight.style.left = Math.min(vw, rect.right) + 'px';
            maskRight.style.width = Math.max(0, vw - rect.right) + 'px';
            maskRight.style.height = rect.height + 'px';
        } else {
            maskTop.style.display = 'none';
            maskBottom.style.display = 'none';
            maskLeft.style.display = 'none';
            maskRight.style.display = 'none';
        }
    }

    if (spotlight) {
        if (rect) {
            spotlight.classList.remove('is-centered-backdrop');
            spotlight.classList.toggle('is-interactive-ring', useHolePunch);
            spotlight.style.top = rect.top + 'px';
            spotlight.style.left = rect.left + 'px';
            spotlight.style.width = rect.width + 'px';
            spotlight.style.height = rect.height + 'px';
        } else {
            spotlight.classList.add('is-centered-backdrop');
            spotlight.classList.remove('is-interactive-ring');
            spotlight.style.top = '';
            spotlight.style.left = '';
            spotlight.style.width = '';
            spotlight.style.height = '';
        }
    }

    let arrowBelow = false;
    let arrowShown = false;
    if (pointerArrow) {
        if (rect && step.interactive && step.pointerLabel) {
            arrowShown = true;
            pointerArrow.style.display = 'inline-flex';
            const preferBelowKeys = ['select_patient', 'swipe_notification', 'exam_submitted', 'diag_submitted'];
            const canPlaceBelow = rect.bottom + 38 <= vh - 8;
            const canPlaceAbove = rect.top >= 46;
            if (preferBelowKeys.includes(step.actionKey) && canPlaceBelow) {
                arrowBelow = true;
            } else if (!canPlaceAbove && canPlaceBelow) {
                arrowBelow = true;
            } else {
                arrowBelow = false;
            }
            pointerArrow.classList.toggle('is-below', arrowBelow);
            const centerX = Math.max(64, Math.min(vw - 64, rect.left + rect.width / 2));
            const arrowY = arrowBelow
                ? Math.min(vh - 34, rect.bottom + 6)
                : Math.max(8, rect.top - 34);
            pointerArrow.style.left = Math.round(centerX) + 'px';
            pointerArrow.style.top = Math.round(arrowY) + 'px';
        } else {
            pointerArrow.style.display = 'none';
        }
    }

    popover.classList.toggle('is-centered', !rect);
    if (!rect) {
        popover.style.top = '';
        popover.style.left = '';
        return;
    }

    // Keep the entire target clickable on short screens. Scroll the lesson within its available side.
    popover.style.maxHeight = '';
    const gap = 22;
    const room = Math.max(rect.top, vh - rect.bottom) - gap;
    if (room > 0 && Math.max(rect.left, vw - rect.right) < popover.offsetWidth + gap) {
        if (pointerArrow) pointerArrow.style.display = 'none';
        arrowShown = false;
        popover.style.maxHeight = room + 'px';
    }
    const margin = 12;
    const popW = Math.min(popover.offsetWidth || 378, vw - margin * 2);
    const popH = Math.min(popover.offsetHeight || 260, vh - margin * 2);
    const arrowExtraBelow = arrowShown && arrowBelow ? 34 : 0;
    const arrowExtraAbove = arrowShown && !arrowBelow ? 34 : 0;
    const spaceBelow = vh - rect.bottom - margin - arrowExtraBelow;
    const spaceAbove = rect.top - margin - arrowExtraAbove;
    const spaceRight = vw - rect.right - margin;
    const spaceLeft = rect.left - margin;

    let top = margin;
    let left = popW >= vw - margin * 2 - 2
        ? (vw - popW) / 2
        : Math.max(margin, Math.min(vw - popW - margin, rect.left + (rect.width - popW) / 2));

    if (spaceBelow >= popH + 8) {
        top = rect.bottom + margin + arrowExtraBelow;
    } else if (spaceAbove >= popH + 8) {
        top = rect.top - popH - margin - arrowExtraAbove;
    } else if (spaceRight >= popW + 10) {
        left = rect.right + margin;
        top = Math.max(margin, Math.min(vh - popH - margin, rect.top));
    } else if (spaceLeft >= popW + 10) {
        left = rect.left - popW - margin;
        top = Math.max(margin, Math.min(vh - popH - margin, rect.top));
    } else {
        if (spaceAbove > spaceBelow) {
            top = Math.max(margin, rect.top - popH - 10 - arrowExtraAbove);
        } else {
            top = Math.min(vh - popH - margin, Math.max(margin, rect.bottom + 10 + arrowExtraBelow));
        }
    }

    top = Math.max(margin, Math.min(vh - popH - margin, top));
    popover.style.top = Math.round(top) + 'px';
    popover.style.left = Math.round(left) + 'px';
}

function renderTutorialStep() {
    if (!tutorialState.active) return;
    const total = TUTORIAL_STEPS.length;
    const idx = Math.max(0, Math.min(total - 1, tutorialState.stepIndex));
    tutorialState.stepIndex = idx;
    const step = tutorialStep();

    if (tutorialState.autoAdvanceTimer) {
        clearTimeout(tutorialState.autoAdvanceTimer);
        tutorialState.autoAdvanceTimer = null;
    }
    prepareTutorialTargetForStep(step);
    const layer = ensureTutorialLayer();
    if (!layer) return;

    const isFirst = idx === 0;
    const isLast = idx === total - 1;
    const bodyContent = step.isScoringSummary ? buildTutorialScoringHtml() : step.bodyHtml;
    const progressPct = Math.round(((idx + 1) / total) * 100);

    // Detect if interactive step is already fulfilled (e.g., patient already had physical exam).
    const currentP = getSelectedPatient();
    const alreadyDone = tutorialState.completedSteps.has(step.id) ||
        (step.id === 'physical_exam' && currentP && currentP.hasSeenPhysicalExam);
    const taskBannerHtml = step.interactive || step.browse
        ? `<div class="tutorial-task-pill ${alreadyDone ? 'is-done' : 'is-pending'}" id="tutorialTaskPill">${alreadyDone ? '✓ 本步实操已完成，可点「下一步」继续' : (step.browse ? '' : '待完成：') + escapeHtml(step.taskPrompt)}</div>`
        : '';

    layer.innerHTML = `
        <div class="tutorial-click-guard" aria-hidden="true"></div>
        <div class="tutorial-mask-pane tutorial-mask-top" aria-hidden="true"></div>
        <div class="tutorial-mask-pane tutorial-mask-right" aria-hidden="true"></div>
        <div class="tutorial-mask-pane tutorial-mask-bottom" aria-hidden="true"></div>
        <div class="tutorial-mask-pane tutorial-mask-left" aria-hidden="true"></div>
        <div class="tutorial-spotlight ${step.centered ? 'is-centered-backdrop' : ''}" aria-hidden="true"></div>
        <div class="tutorial-pointer-arrow" aria-hidden="true" style="display:none;">
            <span class="tutorial-pointer-text">${escapeHtml(step.pointerLabel || '点这里')}</span>
            <span class="tutorial-pointer-caret">▼</span>
        </div>
        <div class="tutorial-popover ${step.centered ? 'is-centered' : ''} ${step.isScoringSummary ? 'is-scoring-card' : ''}" data-step="${step.id}">
            <div class="tutorial-progress-bar"><span style="width:${progressPct}%"></span></div>
            <div class="tutorial-popover-head">
                <span class="tutorial-step-badge">步骤 ${idx+1} · ${step.interactive && !step.browse ? '实操' : '说明'}</span>
                <div class="tutorial-head-right">
                    ${!isLast ? '<button type="button" class="tutorial-jump-score" id="btnTutorialJumpScore">得分标准</button>' : ''}
                    <span class="tutorial-step-count">${idx + 1} / ${total}</span>
                </div>
            </div>
            <h3 class="tutorial-popover-title"><span class="tutorial-popover-headline">${escapeHtml(step.headline)}</span>
                <span class="tutorial-popover-subtitle">${escapeHtml(step.subtitle)}</span></h3>
            <div class="tutorial-popover-body">${taskBannerHtml}${step.waitMinutes ? `<button type="button" class="btn-secondary" id="btnTutorialWait">待命 ${step.waitMinutes} 分钟</button>` : ''}${bodyContent}</div>
            <div class="tutorial-popover-actions">
                <button type="button" class="btn-ghost tutorial-skip-btn" id="btnTutorialSkip">跳过教程</button>
                <div class="tutorial-nav-group">
                    ${!isFirst ? '<button type="button" class="btn-secondary tutorial-nav-btn" id="btnTutorialPrev">上一步</button>' : ''}
                    <button type="button" class="btn-primary tutorial-nav-btn" id="btnTutorialNext">${isLast ? '完成并开始值班' : (step.interactive && !step.browse && !alreadyDone ? '跳过此步' : '下一步')}</button>
                </div>
            </div>
        </div>`;

    document.getElementById('btnTutorialWait')?.addEventListener('click', () => dispatch({kind:'standby',minutes:step.waitMinutes}));
    document.getElementById('btnTutorialSkip')?.addEventListener('click', () => closeTutorialOverlay());
    document.getElementById('btnTutorialPrev')?.addEventListener('click', () => {
        tutorialState.stepIndex = Math.max(0, tutorialState.stepIndex - 1);
        renderTutorialStep();
    });
    document.getElementById('btnTutorialNext')?.addEventListener('click', () => {
        if (isLast) {
            closeTutorialOverlay();
        } else {
            tutorialState.stepIndex = Math.min(total - 1, tutorialState.stepIndex + 1);
            renderTutorialStep();
        }
    });
    document.getElementById('btnTutorialJumpScore')?.addEventListener('click', () => {
        tutorialState.stepIndex = total - 1;
        renderTutorialStep();
    });
    const hintsToggle = document.getElementById('btnTutorialHintsToggle');
    if (hintsToggle) {
        hintsToggle.addEventListener('click', () => {
            gameState.settings.hintsEnabled = !gameState.settings.hintsEnabled;
            const enabled = Boolean(gameState.settings.hintsEnabled);
            hintsToggle.classList.toggle('on', enabled);
            hintsToggle.setAttribute('aria-pressed', enabled ? 'true' : 'false');
            saveSettings();
            if (gameState.screen === 'game') renderGameHUD();
        });
    }

    const doPosition = () => {
        if (tutorialState.active && idx === tutorialState.stepIndex && !tutorialState.suspendedForModal)
            positionTutorialElements(step, layer);
    };
    doPosition();
    if (tutorialState.repositionTimer) clearTimeout(tutorialState.repositionTimer);
    if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(doPosition);
    }
    tutorialState.repositionTimer = setTimeout(doPosition, isCompactViewport() && step.mobileDrawer === 'open' ? 240 : 100);
}

function openTutorialOverlay(startIndex = 0) {
    if (gameState.screen !== 'game') return;
    closeModal();
    closeTutorialOverlay();
    tutorialState.active = true;
    tutorialState.patientId = gameState.selectedPatientId;
    setTutorial(true);
    tutorialState.completedSteps = new Set();
    tutorialState.suspendedForModal = false;
    tutorialState.stepIndex = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, startIndex));

    tutorialState.keyHandler = (event) => {
        if (!tutorialState.active || tutorialState.suspendedForModal) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            closeTutorialOverlay();
        } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            if (tutorialState.stepIndex < TUTORIAL_STEPS.length - 1) {
                tutorialState.stepIndex++;
                renderTutorialStep();
            }
        } else if (event.key === 'ArrowLeft') {
            event.preventDefault();
            if (tutorialState.stepIndex > 0) {
                tutorialState.stepIndex--;
                renderTutorialStep();
            }
        }
    };
    tutorialState.resizeHandler = () => {
        if (!tutorialState.active) return;
        const layer = document.getElementById('tutorialLayer');
        const step = tutorialStep();
        if (layer && step) positionTutorialElements(step, layer);
    };
    if (typeof document !== 'undefined') {
        document.addEventListener('keydown', tutorialState.keyHandler);
    }
    if (typeof window !== 'undefined') {
        window.addEventListener('resize', tutorialState.resizeHandler);
    }
    renderTutorialStep();
    if (typeof audioEngine !== 'undefined' && typeof audioEngine.syncMusicState === 'function') {
        audioEngine.syncMusicState();
    }
}

function promptFirstTimeTutorial() {
    showModalHTML(`
        <div class="modal-header">
            <h2>首次值班 · 新手教程</h2>
            <button class="modal-close" id="modalClose" aria-label="关闭">×</button>
        </div>
        <div class="modal-body">
            <p style="font-size:13.5px;line-height:1.65;color:var(--ink);margin-bottom:10px;">
                即将前往 <strong>${escapeHtml(getDeptName(gameState.department))}</strong> 值班。是否先体验<strong>12 步实操教程</strong>？
            </p>
            <div class="tutorial-prompt-highlights">
                <span>界面各模块分布与用途</span>
                <span>检查 / 诊断 / 用药 / 手术流程</span>
                <span>医生技能的学习与升级</span>
                <span>得分扣分与设置「提示」说明</span>
            </div>
        </div>
        <div class="modal-actions">
            <button class="btn-secondary" id="btnTutorialDecline">跳过，直接值班</button>
            <button class="btn-primary" id="btnTutorialAccept">开启新手教程</button>
        </div>
    `);
    const finishWithoutTutorial = () => {
        gameState.tutorialPromptSeen = true;
        saveSettings();
        closeModal();
        transitionToScreen('briefing', 'forward');
    };
    document.getElementById('modalClose')?.addEventListener('click', finishWithoutTutorial);
    document.getElementById('btnTutorialDecline')?.addEventListener('click', finishWithoutTutorial);
    document.getElementById('btnTutorialAccept')?.addEventListener('click', () => {
        gameState.tutorialPromptSeen = true;
        saveSettings();
        closeModal();
        transitionToScreen(null, 'enter_game', () => startShift({ openTutorial: true }));
    });
}

function launchTutorialFromSettings() {
    closeModal();
    if (gameState.screen === 'game') openTutorialOverlay();
    else if (canResumeActiveRun()) {
        resumeActiveRun({openTutorial:true});
    } else {
        gameState.shiftNumber = 1;
        gameState.tutorialPromptSeen = true;
        saveSettings();
        startShift({openTutorial:true});
    }
}

function isCompactViewport() {
    return typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(max-width: 1023px)').matches;
}

function openMobileDrawerState() {
    mobileUIState.drawerOpen = true;
    mobileUIState.moreMenuOpen = false;
    mobileUIState.isClosingDrawer = false;
}

function resetMobileUIState() {
    mobileUIState.drawerOpen = false;
    mobileUIState.lastRenderedDrawerOpen = false;
    mobileUIState.lastRenderedPatientId = null;
    mobileUIState.lastScrollTop = 0;
    mobileUIState.moreMenuOpen = false;
    mobileUIState.isClosingDrawer = false;
}

function closeMobileDrawer(immediate = false) {
    if (!mobileUIState.drawerOpen && !mobileUIState.lastRenderedDrawerOpen) return;
    const drawer = document.getElementById('leftNarrative');
    const backdrop = document.getElementById('drawerBackdrop');
    const bottomDock = document.getElementById('hudBottomDock');
    mobileUIState.drawerOpen = false;
    mobileUIState.moreMenuOpen = false;

    const restoreBottomDock = () => {
        if (!bottomDock) return;
        bottomDock.removeAttribute('data-swiping');
        bottomDock.style.transform = '';
        bottomDock.style.opacity = '';
        bottomDock.style.visibility = '';
        if (bottomDock.classList) bottomDock.classList.remove('dock-hidden');
        if (typeof bottomDock.removeAttribute === 'function') {
            bottomDock.removeAttribute('aria-hidden');
        }
    };

    if (immediate || !drawer || !isCompactViewport() || prefersReducedMotion()) {
        mobileUIState.lastRenderedDrawerOpen = false;
        mobileUIState.lastRenderedPatientId = null;
        mobileUIState.isClosingDrawer = false;
        if (drawer && drawer.classList) {
            drawer.classList.remove('drawer-open', 'drawer-entering');
            drawer.style.transform = '';
        }
        if (backdrop && backdrop.classList) {
            backdrop.classList.remove('open');
            backdrop.style.opacity = '';
        }
        restoreBottomDock();
        return;
    }

    if (mobileUIState.isClosingDrawer) return;
    mobileUIState.isClosingDrawer = true;
    drawer.removeAttribute('data-swiping');
    drawer.style.transform = '';
    drawer.classList.remove('drawer-open', 'drawer-entering');
    if (backdrop && backdrop.classList) {
        backdrop.style.opacity = '';
        backdrop.classList.remove('open');
    }
    restoreBottomDock();
    setTimeout(() => {
        mobileUIState.isClosingDrawer = false;
        if (!mobileUIState.drawerOpen) {
            mobileUIState.lastRenderedDrawerOpen = false;
            mobileUIState.lastRenderedPatientId = null;
        }
    }, 340);
}

function setMobileMoreMenuOpen(open) {
    mobileUIState.moreMenuOpen = Boolean(open);
    const menu = document.getElementById('hudMoreMenu');
    const trigger = document.getElementById('btnMobileMore');
    if (menu && menu.classList) {
        menu.classList.toggle('open', mobileUIState.moreMenuOpen);
    }
    if (trigger && trigger.classList) {
        trigger.classList.toggle('open', mobileUIState.moreMenuOpen);
        trigger.setAttribute('aria-expanded', mobileUIState.moreMenuOpen ? 'true' : 'false');
    }
}

function attachDrawerDragGesture(drawer, backdrop, bottomDock) {
    if (!drawer || typeof drawer.addEventListener !== 'function') return;
    let tracking = false;
    let startY = 0;
    let startTime = 0;
    let currentOffset = 0;
    let lastY = 0;
    let lastTime = 0;
    let velocity = 0;

    const onPointerDown = (event) => {
        if (!isCompactViewport() || !mobileUIState.drawerOpen) return;
        if (event.button && event.button !== 0) return;
        // Only the grabber dismisses the sheet. Scrolling the chart must
        // never translate the action bar, even at the top of a long record.
        if (!event.target.closest('.drawer-handle-area')) return;
        drawer.setPointerCapture(event.pointerId);
        tracking = true;
        startY = event.clientY;
        lastY = event.clientY;
        startTime = Date.now();
        lastTime = startTime;
        currentOffset = 0;
        velocity = 0;
    };

    const onPointerMove = (event) => {
        if (!tracking) return;
        const dy = event.clientY - startY;
        if (dy > 6 || drawer.hasAttribute('data-swiping')) {
            if (!drawer.hasAttribute('data-swiping')) {
                drawer.setAttribute('data-swiping', 'true');
                if (backdrop) backdrop.setAttribute('data-swiping', 'true');
                if (bottomDock) bottomDock.setAttribute('data-swiping', 'true');
            }
            const now = Date.now();
            const dt = Math.max(1, now - lastTime);
            velocity = (event.clientY - lastY) / dt;
            lastY = event.clientY;
            lastTime = now;
            // Downward 1:1 tracking; upward gentle rubber-band resistance.
            currentOffset = dy >= 0 ? dy : dy * 0.18;
            drawer.style.transform = `translate3d(0, ${currentOffset}px, 0)`;
            const height = Math.max(240, drawer.offsetHeight || 480);
            const dismissProgress = Math.max(0, Math.min(1, Math.max(0, currentOffset) / height));
            if (backdrop) {
                backdrop.style.opacity = String(1 - dismissProgress);
            }
            if (bottomDock) {
                // Reveal bottom dock smoothly in sync with drawer downward drag progress.
                bottomDock.style.visibility = dismissProgress > 0.01 ? 'visible' : '';
                bottomDock.style.opacity = dismissProgress.toFixed(3);
                bottomDock.style.transform = `translate3d(0, ${((1 - dismissProgress) * 110).toFixed(2)}%, 0)`;
            }
        }
    };

    const finishDrag = (cancelled) => {
        if (!tracking) return;
        tracking = false;
        if (!drawer.hasAttribute('data-swiping')) return;
        drawer.removeAttribute('data-swiping');
        if (backdrop) backdrop.removeAttribute('data-swiping');
        if (bottomDock) bottomDock.removeAttribute('data-swiping');
        const height = Math.max(240, drawer.offsetHeight || 480);
        const distanceThreshold = Math.min(120, height * 0.28);
        const shouldDismiss = !cancelled && (currentOffset > distanceThreshold || (velocity > 0.55 && currentOffset > 28));
        if (shouldDismiss) {
            closeMobileDrawer(false);
        } else {
            drawer.style.transform = '';
            if (backdrop) backdrop.style.opacity = '';
            if (bottomDock) {
                bottomDock.style.transform = '';
                bottomDock.style.opacity = '';
                bottomDock.style.visibility = '';
            }
        }
    };

    drawer.addEventListener('pointerdown', onPointerDown, { passive: true });
    drawer.addEventListener('pointermove', onPointerMove, { passive: true });
    drawer.addEventListener('pointerup', () => finishDrag(false), { passive: true });
    drawer.addEventListener('pointercancel', () => finishDrag(true), { passive: true });
}

function renderScreen() {
    const container = document.getElementById('screenContainer');
    if (!container) return;
    const s = gameState.screen;
    if (s !== 'game') {
        resetMobileUIState();
        closeTutorialOverlay();
    }
    if (document.body && document.body.classList) {
        document.body.classList.toggle('screen-game-active', s === 'game');
        document.body.classList.toggle('screen-menu-active', s === 'menu');
        document.body.classList.toggle(
            'screen-wizard-active',
            s === 'menu' || s === 'select_difficulty' || s === 'select_dept' || s === 'briefing' || s === 'encyclopedia'
        );
    }
    document.body.dataset.scene = s;
    if (s === 'menu') {
        gameState.choosingNext = false;
        const canContinue = canResumeActiveRun();
        const dataError = !gameState.caseDataLoaded;
        const stats = getHomeDashboardStats();
        const currentTip = HOME_DUTY_TIPS[homeTipIndex % HOME_DUTY_TIPS.length];
        const continueNote = dataError
            ? '病例数据不可用'
            : canContinue
                ? formatActiveRunSummary(gameState.activeRunSnapshot)
                : t(gameState.activeRunSnapshot ? 'menu.pausedSave' : 'menu.noSave');
        container.innerHTML = titleScreen(stats, canContinue, dataError, continueNote, currentTip);
        if (!dataError) {
            document.getElementById('btnCampaign').addEventListener('click', () => {
                transitionToScreen('select_difficulty', 'forward', () => {
                    gameState.mode = 'campaign';
                    gameState.shiftNumber = snapshot.unlocked;
                });
            });
            document.getElementById('btnEndless')?.addEventListener('click', () => {
                transitionToScreen('select_difficulty', 'forward', () => {
                    gameState.mode = 'endless';
                    gameState.shiftNumber = 1;
                });
            });
        }
        document.getElementById('btnContinue').addEventListener('click', () => {
            if (canContinue) {
                transitionToScreen(null, 'enter_game', () => resumeActiveRun());
            }
        });
        document.getElementById('btnEncyclopedia').addEventListener('click', () => {
            transitionToScreen('encyclopedia', 'forward');
        });
        document.getElementById('btnSettings').addEventListener('click', () => openSettingsModal());
        const btnRefreshTip = document.getElementById('btnRefreshHomeTip');
        if (btnRefreshTip) {
            btnRefreshTip.addEventListener('click', () => {
                homeTipIndex = (homeTipIndex + 1) % HOME_DUTY_TIPS.length;
                const tipTextEl = document.getElementById('homeTipText');
                if (tipTextEl) {
                    tipTextEl.textContent = HOME_DUTY_TIPS[homeTipIndex];
                    if (tipTextEl.classList) {
                        tipTextEl.classList.remove('tip-swap');
                        void tipTextEl.offsetWidth;
                        tipTextEl.classList.add('tip-swap');
                    }
                }
                if (btnRefreshTip.classList) {
                    btnRefreshTip.classList.remove('spinning');
                    void btnRefreshTip.offsetWidth;
                    btnRefreshTip.classList.add('spinning');
                }
            });
        }
    } else if (s === 'select_difficulty') {
        container.innerHTML = `
  <div class="menu-screen sub-screen">
    <h2 class="screen-sticky-title">选择难度</h2>
    <div class="difficulty-grid">
      <button class="difficulty-btn ${gameState.difficulty==='easy'?'selected':''}" data-diff="easy">${pixel('sun')}简单<span class="diff-desc">无危重 · 时间×0.8</span></button>
      <button class="difficulty-btn ${gameState.difficulty==='normal'?'selected':''}" data-diff="normal">${pixel('moon')}普通<span class="diff-desc">偶有危重 · 时间×1.0</span></button>
      <button class="difficulty-btn ${gameState.difficulty==='hard'?'selected':''}" data-diff="hard">${pixel('sun')}困难<span class="diff-desc">最多双危重 · 时间×1.1</span></button>
      <button class="difficulty-btn ${gameState.difficulty==='hell'?'selected':''}" data-diff="hell">${pixel('moon')}地狱<span class="diff-desc">危重人数不限 · 时间×1.25</span></button>
    </div>
    <div class="screen-footer-actions">
      <button class="btn-primary" id="btnDiffNext">下一步</button>
      <button class="btn-secondary" id="btnDiffBack">返回</button>
    </div>
  </div>`;
        document.querySelectorAll('[data-diff]').forEach(btn => {
            btn.addEventListener('click', () => {
                gameState.difficulty = btn.dataset.diff;
                document.querySelectorAll('[data-diff]').forEach(b => b.classList.remove(
                    'selected'));
                btn.classList.add('selected');
            });
        });
        document.getElementById('btnDiffNext').addEventListener('click', () => {
            transitionToScreen('select_dept', 'forward');
        });
        document.getElementById('btnDiffBack').addEventListener('click', () => {
            transitionToScreen('menu', 'back');
        });
        applyStaggerEntrance(container, '.difficulty-btn', 4);
    } else if (s === 'select_dept') {
        if (DUTY_DEPARTMENT_LOCK) gameState.department = DUTY_DEPARTMENT_LOCK;
        let deptHtml = '';
        DEPARTMENTS.forEach(d => {
            const disabled = isDutyDepartmentOpen(d.id) ? '' : `disabled title="${t('menu.locked')}"`;
            const selected = gameState.department === d.id;
            deptHtml += `<button class="dept-cell ${selected?'selected':''}" data-dept="${d.id}" aria-pressed="${selected}" ${disabled}>${d.name}</button>`;
        });
        container.innerHTML = `
  <div class="menu-screen sub-screen">
    <h2 class="screen-sticky-title">${gameState.choosingNext ? '下一班 · ' : ''}选择科室</h2>
    <div class="dept-grid">${deptHtml}</div>
    <div class="screen-footer-actions">
      <button class="btn-primary" id="btnDeptNext">下一步</button>
      <button class="btn-secondary" id="btnDeptBack">返回</button>
    </div>
  </div>`;
        container.querySelectorAll('[data-dept]:enabled').forEach(btn => {
            btn.addEventListener('click', () => {
                gameState.department = btn.dataset.dept;
                container.querySelectorAll('[data-dept]').forEach(b => {
                    b.classList.toggle('selected', b === btn);
                    b.setAttribute('aria-pressed', String(b === btn));
                });
            });
        });
        document.getElementById('btnDeptNext').addEventListener('click', () => {
            if (!gameState.choosingNext && !gameState.tutorialPromptSeen) {
                promptFirstTimeTutorial();
                return;
            }
            transitionToScreen('briefing', 'forward');
        });
        document.getElementById('btnDeptBack').addEventListener('click', () => {
            if (gameState.choosingNext) {
                gameState.choosingNext = false;
                syncView(snapshot);
                return transitionToScreen('handoff', 'back');
            }
            transitionToScreen('select_difficulty', 'back');
        });
        applyStaggerEntrance(container, '.dept-cell', 16);
    } else if (s === 'briefing') {
        const shift = gameState.shiftNumber % 2 === 1 ? 'day' : 'night';
        gameState.shiftType = shift;

        const shiftLabel = shift === 'day' ? '白班 08:00–17:00' : '夜班 17:00–次日 08:00';
        const isEndless = gameState.mode === 'endless';
        container.innerHTML = `
  <div class="menu-screen sub-screen">
    <h2 class="screen-sticky-title">${isEndless ? '无尽模式 · 班次确认' : '班次确认'}</h2>
    <div class="briefing-card">
      ${isEndless ? '' : shiftRoute()}
      <div class="brief-summary"><strong>${pixel(shift==='day'?'sun':'moon')} 第 ${gameState.shiftNumber} 班</strong>
      <span>${shiftLabel}</span><span>${getDeptName(gameState.department)} · ${getDifficultyName(gameState.difficulty)}${isEndless && snapshot.endless_best > 0 ? ` · 最高第 ${snapshot.endless_best} 班` : ''}</span></div>
    </div>
    <div class="screen-footer-actions">
      <button class="btn-primary" id="btnStartShift">开始值班</button>
      <button class="btn-secondary" id="btnBriefBack">返回</button>
    </div>
  </div>`;
        container.querySelectorAll('[data-stage]:enabled').forEach(btn => btn.addEventListener('click', () => {
            gameState.shiftNumber = Number(btn.dataset.stage);
            renderScreen();
            container.querySelector(`[data-stage="${gameState.shiftNumber}"]`).focus();
        }));
        document.getElementById('btnStartShift').addEventListener('click', () => {
            startShift();
        });
        document.getElementById('btnBriefBack').addEventListener('click', () => {
            transitionToScreen('select_dept', 'back');
        });
        applyStaggerEntrance(container, '.briefing-card, .screen-footer-actions', 2);
    } else if (s === 'encyclopedia') {
        renderEncyclopediaScreen();
    } else if (s === 'game') {
        renderGameHUD();
    } else if (s === 'handoff' || s === 'settle') {
        const score = gameState.score;
        const stars = snapshot.stars;
        const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);
        const endedEarly = !!gameState.endedEarly;
        const earlyCampaignSettlement = endedEarly && gameState.mode === 'campaign';
        const newAdmits = gameState.patients.length;
        const criticalCount = gameState.patients.filter(p => p.critical && p.status === 'active').length;
        const severeCount = gameState.patients.filter(p => p.severityTier >= 4 && !p.critical && p.status ===
            'active').length;
        const deathCount = gameState.deaths;
        const tipsHtml = gameState.handoffTips.map(t => `<li>${escapeHtml(t)}</li>`).join('');
        let unlockText = '';
        const isEndless = gameState.mode === 'endless';
        if (isEndless && !endedEarly) {
            unlockText = `已记录无尽进度（第 ${snapshot.level} 班），可继续挑战下一班`;
        } else if (gameState.mode === 'campaign' && !endedEarly) {
            const nextLevel = 'L' + String(gameState.shiftNumber + 1).padStart(2, '0');
            if (gameState.shiftNumber < 8) {
                unlockText = `已解锁下一关 ${nextLevel}`;
            } else {
                unlockText = '已完成全部关卡！';
            }
        }
        const unlockHtml = unlockText ? `<p>${unlockText}</p>` : '';
        const handoffTitle = earlyCampaignSettlement ? '提前离岗结算' : '交班统计';
        const earlyLeaveHtml = earlyCampaignSettlement ?
            '<p>未到达交班时刻，本班不计入通关。</p>' : '';
        const nextAction = endedEarly
            ? (isEndless ? '重试本班' : '重试本关')
            : (isEndless ? '进入下一班' : snapshot.level < 8 ? '进入下一关' : '返回主菜单');
        container.innerHTML = `
  <div class="menu-screen handoff-screen">
    <h2>${handoffTitle}</h2>
    ${earlyLeaveHtml}
    <div class="handoff-cards">
      <div class="handoff-card"><div class="num" style="color:var(--active-text);">${newAdmits}</div><div class="label">本班接诊</div></div>
      <div class="handoff-card"><div class="num" style="color:var(--danger);">${criticalCount}</div><div class="label">病危</div></div>
      <div class="handoff-card"><div class="num" style="color:var(--warn);">${severeCount}</div><div class="label">病重</div></div>
      <div class="handoff-card"><div class="num" style="color:var(--ink);">${deathCount}</div><div class="label">死亡</div></div>
    </div>
    <div class="handoff-summary">
      <h3>班次结算</h3>
      <p class="coin-summary">${coinIcon()} 本班经济 <strong>${signedPoints(snapshot.doctor.net)}</strong> · 全局余额 <strong>${snapshot.coins}</strong></p>
      <p>总分：<strong>${score}</strong>（${getDifficultyName(gameState.difficulty)} × ${getDifficultyMultiplier(gameState.difficulty)}${gameState.usedHintsThisShift?' ×0.80 提示局':''}）</p>
      <div class="settle-stars">${starStr}</div>
      <p>班次难度评级：${gameState.shiftRating > 0 ? '+' : ''}${gameState.shiftRating}</p>
      ${(gameState.successfulSurgeries > 0 || gameState.wrongSurgeries > 0 || gameState.redundantSurgeries > 0) ? `<p style="font-size:12px;color:var(--muted);">手术记录：成功 ${gameState.successfulSurgeries || 0} 台${gameState.wrongSurgeries > 0 ? ' · 失误 ' + gameState.wrongSurgeries + ' 台' : ''}${gameState.redundantSurgeries > 0 ? ' · 重复 ' + gameState.redundantSurgeries + ' 台' : ''}</p>` : ''}
      ${gameState.returnHospitalCount > 0 ? `<p style="color:var(--danger);font-size:12px;">离院后病情恶化返院：${gameState.returnHospitalCount} 人次</p>` : ''}
      <p>诊断正确 ${snapshot.stats.correct_diagnoses} 次 · 误诊 ${snapshot.stats.wrong_diagnoses} 次 · 候诊离开 ${snapshot.stats.left} 人</p>
      <p>治疗正确 ${snapshot.stats.correct_treatments} 次 · 治疗错误 ${snapshot.stats.wrong_treatments} 次 · 会诊 ${snapshot.stats.consults} 次</p>
      ${unlockHtml}
    </div>
    ${tipsHtml?'<div class="handoff-tips"><h4>最容易被忽略</h4><ul>'+tipsHtml+'</ul></div>':''}
    <div class="menu-buttons handoff-actions">
      <button class="btn-primary" id="btnNextAction">${nextAction}</button>
      ${newAdmits > 0 ? `<button class="btn-secondary" id="btnShiftReview">本班复盘（${newAdmits}人）</button>` : ''}
      <button class="btn-secondary" id="btnSettleMenu">主菜单</button>
    </div>
  </div>`;
        document.getElementById('btnShiftReview')?.addEventListener('click', () => {
            gameState.reviewReturnScreen = s;
            gameState.reviewPatientUid = gameState.patients[0]?.uid ?? null;
            gameState.screen = 'shift_review';
            renderScreen();
        });
        document.getElementById('btnNextAction').addEventListener('click', () => {
            if (isEndless) {
                if (!endedEarly) {
                    gameState.choosingNext = true;
                    gameState.shiftNumber = snapshot.level + 1;
                    return transitionToScreen('select_dept');
                }
                gameState.shiftNumber = snapshot.level;
                return transitionToScreen('briefing');
            }
            if (!endedEarly && snapshot.level === 8) return transitionToScreen('menu', 'back');
            gameState.shiftNumber = snapshot.level + (endedEarly ? 0 : 1);
            transitionToScreen('briefing');
        });
        document.getElementById('btnSettleMenu').addEventListener('click', () => {
            gameState.screen = 'menu';
            renderScreen();
        });
    } else if (s === 'campaign_fail') {
        const isEndless = gameState.mode === 'endless';
        container.innerHTML = `
  <div class="menu-screen">
    <h2>${isEndless ? '无尽挑战结束' : '闯关失败'}</h2>
    <div class="game-over-panel">
      <h2 style="color:var(--danger);">${snapshot.failureReason==='stress'?'压力达到 100，无法继续值班':isEndless?'累计危重死亡 ≥ 3':'本班危重死亡 ≥ 2'}</h2>
      <p>本班评分：${gameState.score}</p>
      <p class="coin-summary">${coinIcon()} 本班经济 <strong>${signedPoints(snapshot.doctor.net)}</strong> · 全局余额 <strong>${snapshot.coins}</strong></p>
      <p>可重新尝试本关</p>
    </div>
    <div class="menu-buttons handoff-actions">
      <button class="btn-primary" id="btnRetry">重试本关</button>
      ${gameState.patients.length > 0 ? `<button class="btn-secondary" id="btnShiftReview">本班复盘（${gameState.patients.length}人）</button>` : ''}
      <button class="btn-secondary" id="btnFailMenu">返回主菜单</button>
    </div>
  </div>`;
        document.getElementById('btnShiftReview')?.addEventListener('click', () => {
            gameState.reviewReturnScreen = 'campaign_fail';
            gameState.reviewPatientUid = gameState.patients[0]?.uid ?? null;
            gameState.screen = 'shift_review';
            renderScreen();
        });
        document.getElementById('btnRetry').addEventListener('click', () => {
            gameState.screen = 'briefing';
            renderScreen();
        });
        document.getElementById('btnFailMenu').addEventListener('click', () => {
            gameState.screen = 'menu';
            renderScreen();
        });
    } else if (s === 'shift_review') {
        renderShiftReviewScreen(container);
    }
    const step = ['select_difficulty','select_dept','briefing'].indexOf(s);
    if (step >= 0) {
        const steps = ['难度','科室','班次'].map((name,i) =>
            `<span class="${i===step?'now':i<step?'done':''}">${i<step?'✓':'0'+(i+1)} ${name}</span>`).join('');
        container.querySelector('.sub-screen').insertAdjacentHTML('afterbegin',`<div class="setup-steps">${steps}</div>`);
    }
    applyScreenEnterAnimation(container);
    if (typeof audioEngine !== 'undefined' && typeof audioEngine.syncMusicState === 'function') {
        audioEngine.syncMusicState();
    }
    window.scrollTo(0, 0);
}

function renderShiftReviewScreen(container) {
    const patients = gameState.patients || [];
    const entries = Array.isArray(snapshot?.doctor?.entries) ? snapshot.doctor.entries : [];
    const statusMap = {
        discharged: ['已出院', 'is-ok'],
        transferred_out: ['已转科', 'is-ok'],
        active: ['在院', ''],
        waiting: ['候诊', ''],
        examining: ['检查中', ''],
        referring: ['转介中', ''],
        left: ['候诊离开', 'is-bad'],
        deceased: ['死亡', 'is-bad'],
        dead: ['死亡', 'is-bad']
    };
    const nameOf = (list, id) => (list || []).find(item => item.id === id)?.displayName || id;
    const entriesFor = (p) => entries.filter(e => e.patient === p.name);
    const netFor = (p) => entriesFor(p).reduce((sum, e) => sum + (Number(e.delta) || 0), 0);

    const selected = patients.find(p => p.uid === gameState.reviewPatientUid) || patients[0] || null;
    if (selected) gameState.reviewPatientUid = selected.uid;

    const listHtml = patients.map(p => {
        const [stLabel, stCls] = statusMap[p.status] || [p.status || '未知', ''];
        const rep = p.lastCompletenessReport;
        const scoreText = rep?.totalScore != null ? `${rep.totalScore}分` : '未结算';
        const net = netFor(p);
        const netCls = net > 0 ? 'review-pos' : net < 0 ? 'review-neg' : '';
        return `<li>
            <button type="button" class="review-list-item${selected && p.uid === selected.uid ? ' is-selected' : ''}" data-review-uid="${escapeHtml(p.uid)}">
                <div class="review-list-top">
                    <span>${escapeHtml(p.name)}</span>
                    <span class="review-status ${stCls}">${escapeHtml(stLabel)}</span>
                </div>
                <div class="review-list-sub">
                    <span>${p.age}岁${p.sex === 'female' ? '女' : '男'} · ${scoreText}</span>
                    <b class="${netCls}">${coinIcon()} ${signedPoints(net)}</b>
                </div>
            </button>
        </li>`;
    }).join('');

    let detailHtml = '<p class="empty-state">本班暂无患者记录。</p>';
    if (selected) {
        const p = selected;
        const c = p.caseData;
        const rep = p.lastCompletenessReport;
        const pEntries = entriesFor(p);
        const pNet = netFor(p);
        const { drugs: finalDrugs, devices: finalDevices } = typeof effectivePatientOrders === 'function'
            ? effectivePatientOrders(p)
            : { drugs: p.drugsUsed || [], devices: p.devicesUsed || [] };
        const outcomeText = (typeof formatTreatmentFeedback === 'function' && formatTreatmentFeedback(p)) || '未结算治疗';
        const drugsList = finalDrugs.filter(id => id !== 'no_drug').map(id => nameOf(DRUGS, id)).join('、') || (finalDrugs.includes('no_drug') ? '暂不开药' : '无');
        const devicesList = finalDevices.map(id => nameOf(DEVICES, id)).join('、') || '无';
        const recExamIds = new Set((c.exams || []).map(e => e.id));
        const examPolicy = new Map((p.options.exam || []).map(e => [e.id, e]));
        const extraExamCount = new Set((p.examsDone || []).filter(e => examPolicy.get(e.id)?.countsAsWorkup).map(e => e.id)).size;
        const examsList = (p.examsDone || []).length
            ? (p.examsDone || []).map(e => {
                const policy = examPolicy.get(e.id);
                const tag = recExamIds.has(e.id) ? '推荐 · 计入检查分'
                    : policy?.standardizedScale ? '量表 · 不占额外排查额度'
                    : policy?.countsAsWorkup ? '额外排查 · 不单独计分' : '非推荐 · 不计分';
                return `${e.displayName}（${e.result}）[${tag}]`;
            }).join('；') + (extraExamCount > 2 ? `（注：额外排查 ${extraExamCount} 项，超出 2 项免扣额度已扣分）` : '')
            : '无';
        const surgeryList = (p.surgeryHistory || []).length
            ? (p.surgeryHistory || []).map(s => `${s.displayName || nameOf(SURGERIES, s.id)}（${s.outcome || s.summary || '已记录'}）`).join('；')
            : '无';

        let scoreHtml = `<p class="doctor-note">该患者未办理出院结算，无完整性单项报告。最终复杂度：${p.complexity}${p.isReturned ? ` · 恶化返院 ${p.returns} 次` : ''}。</p>`;
        if (rep && rep.totalScore != null) {
            const breakdown = (rep.breakdown || []).map(item => `
                <div class="completeness-row">
                    <div class="completeness-row-head">
                        <span class="completeness-row-title">${escapeHtml(item.label)}</span>
                        <span class="completeness-row-score">${item.score} / ${item.max}</span>
                    </div>
                    <div class="completeness-row-detail">${escapeHtml(stripCaseNotes(item.detail))}</div>
                </div>`).join('');
            const penalties = (rep.penalties || []).length
                ? `<div class="completeness-penalties"><h4>额外扣分项</h4>${rep.penalties.map(pen =>
                    `<div class="completeness-penalty-item"><span>${escapeHtml(pen.reason)}</span><span>-${pen.points} 分</span></div>`
                ).join('')}</div>` : '';
            scoreHtml = `
                ${renderDischargeReceipt(rep.receipt, rep)}
                <div class="completeness-list">${breakdown}</div>
                ${penalties}`;
        }

        const ledgerHtml = pEntries.length
            ? `<ul class="review-ledger">${pEntries.map(e => `
                <li>
                    <time>${formatTime(e.at)}</time>
                    <span>${escapeHtml(e.reason)}</span>
                    <b class="${e.delta > 0 ? 'review-pos' : e.delta < 0 ? 'review-neg' : ''}">${signedPoints(e.delta)}</b>
                </li>`).join('')}</ul>`
            : '<p class="doctor-note">本班无该患者的经济收支记录。</p>';

        detailHtml = `
            <div class="review-detail-head">
                ${portrait(p)}
                <div>
                    <h3>${escapeHtml(p.name)} · ${p.age}岁${p.sex === 'female' ? '女' : '男'}</h3>
                    <p>病例：${escapeHtml(c.title || '—')}</p>
                </div>
                <div class="review-score-pill">
                    ${rep?.totalScore != null ? `${rep.totalScore} 分 · ${escapeHtml(rep.grade)}` : '未结算'}
                </div>
            </div>
            <section class="review-section">
                <h4>诊疗操作与用药监测</h4>
                <div class="review-grid">
                    ${renderDiagnosisReview(rep, p)}
                    <div class="review-kv"><strong>治疗转归</strong>${escapeHtml(outcomeText)}</div>
                    <div class="review-kv"><strong>体格检查</strong>${p.hasSeenPhysicalExam ? '已完成' : '未做'}${p.consultCompleted ? ' · 已完成会诊' : ''}</div>
                    <div class="review-kv"><strong>治疗用药</strong>${escapeHtml(drugsList)}</div>
                    <div class="review-kv"><strong>监测 / 仪器</strong>${escapeHtml(devicesList)}</div>
                    <div class="review-kv"><strong>手术记录</strong>${escapeHtml(surgeryList)}</div>
                    <div class="review-kv" style="grid-column:1 / -1;"><strong>检查操作与结果</strong>${escapeHtml(examsList)}</div>
                </div>
            </section>
            ${renderReassessmentResult(p)}
            ${renderWardPlanResult(p)}
            <section class="review-section">
                <h4>加减分明细</h4>
                ${scoreHtml}
                ${renderMedicationReviewNote(p)}
            </section>
            <section class="review-section">
                <h4>经济情况（小计 <span class="${pNet > 0 ? 'review-pos' : pNet < 0 ? 'review-neg' : ''}">${coinIcon()} ${signedPoints(pNet)}</span>）</h4>
                ${rep?.repeatFinish ? '<p class="doctor-note" style="margin:0 0 6px;">返院重结：仅更新评分，经济与压力不重复计入。</p>' : ''}
                ${ledgerHtml}
            </section>
            <details class="review-chart-wrap" open>
                <summary>完整病历</summary>
                <div id="reviewPatientChart" style="margin-top:8px;"></div>
            </details>`;
    }

    container.innerHTML = `
        <div class="menu-screen review-screen">
            <div class="review-header">
                <h2>本班患者复盘</h2>
                <button type="button" class="btn-secondary" id="btnReviewBack">返回结算</button>
            </div>
            <div class="review-layout">
                <ul class="review-list">${listHtml}</ul>
                <div class="review-detail">${detailHtml}</div>
            </div>
        </div>`;
    if (selected) {
        const chartEl = document.getElementById('reviewPatientChart');
        if (chartEl) renderPatientChart(selected, chartEl);
    }
    container.querySelectorAll('[data-review-uid]').forEach(btn => {
        btn.addEventListener('click', () => {
            gameState.reviewPatientUid = btn.dataset.reviewUid;
            renderShiftReviewScreen(container);
        });
    });
    document.getElementById('btnReviewBack')?.addEventListener('click', () => {
        gameState.screen = gameState.reviewReturnScreen || 'handoff';
        renderScreen();
    });
}

// The desktop workbench is not visible on the compact overview.
function placeExamQueue() {
    const queue = document.getElementById('examiningPatients');
    const workbench = document.getElementById('patientWorkbench');
    const beds = document.querySelector('.main-hud .right-slots');
    if (!queue || !workbench || !beds) return;
    if (isCompactViewport()) {
        if (queue.previousElementSibling !== beds) beds.after(queue);
    } else if (queue.parentElement !== workbench) {
        workbench.append(queue);
    }
}

window.matchMedia('(max-width: 1023px)').addEventListener('change', () => {
    if (gameState.screen !== 'game') return;
    resetMobileUIState();
    if (isCompactViewport() && getSelectedPatient()) openMobileDrawerState();
    renderGameHUD();
});

// On narrow screens the open chart hides the notification strip. Keep the latest
// corrective message readable until the relevant order is corrected.
function clinicalCorrection(p) {
    const entry = p.clinical_feedback;
    if (!entry?.text) return '';
    const text = gameState.settings.hintsEnabled && entry.hint_text ? entry.hint_text : entry.text;
    return '<div class="clinical-correction" role="status">' + escapeHtml(text) + '</div>';
}

function renderGameHUD() {
    const container = document.getElementById('screenContainer');
    if (!container) return;
    const prevScrollEl = document.getElementById('narrativeScroll');
    if (prevScrollEl) {
        mobileUIState.lastScrollTop = prevScrollEl.scrollTop || 0;
    }
    const previousHistory = document.getElementById('patientHistory');
    const previousChart = document.getElementById('patientHistoryBody');
    const historyType = previousChart?.dataset.chartType;
    const historyScrollTop = previousChart?.scrollTop || 0;
    const queueScroll = ['examiningPatientList', 'referringPatientList'].map(id => [id, document.getElementById(id)?.scrollTop || 0]);
    const shiftLabel = gameState.shiftType === 'day' ? '白班' : '夜班';
    const deptName = getDeptName(gameState.department);
    const p = getSelectedPatient();
    if (!p) {
        mobileUIState.drawerOpen = false;
    }
    const compact = isCompactViewport();
    const drawerActive = Boolean(p && mobileUIState.drawerOpen);
    // Measure the final drawer position before cutting the tutorial mask.
    const isFreshOpen = !tutorialState.active && compact && drawerActive && !mobileUIState.lastRenderedDrawerOpen;
    const isPatientSwitch = compact && drawerActive && mobileUIState.lastRenderedDrawerOpen &&
        mobileUIState.lastRenderedPatientId && mobileUIState.lastRenderedPatientId !== p?.uid;

    let narrativeHtml = '';
    let workflowGuidance = null;
    const medication = p && medicationNavigation(p);
    if (p) {
        const isOutpatientOrER = !!(p.slotKey && p.slotKey.startsWith('op-'));
        const inSurgery = Boolean(p.inSurgery && p.surgeryState);
        const inWardTreatment = Boolean(p.options.wardPlan?.until);
        const lockAttr = inSurgery || inWardTreatment ? 'disabled' : '';
        workflowGuidance = getPatientWorkflowGuidance(p, medication);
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
        const surgeryEligibility = typeof getSurgeryEligibility === 'function'
            ? getSurgeryEligibility(p)
            : { allowed: false, reason: 'needs_admission' };
        const surgerySoftDisabled = !inSurgery && surgeryEligibility.reason === 'needs_admission';
        const surgeryBtnClass = `btn-secondary${surgerySoftDisabled ? ' btn-soft-disabled' : ''}${pendingClassFor('btnSurgery')}`;
        const surgeryBtnAttr = inSurgery || inWardTreatment
            ? 'disabled'
            : (surgerySoftDisabled ? 'data-soft-disabled="true"' : '');
        const surgeryBtnTitle = inSurgery
            ? '患者正在手术中'
            : (surgerySoftDisabled ? '门诊患者需先收治入院，再安排手术' : '结合病情预约手术');
        const surgeryBannerHtml = inSurgery
            ? `<div class="surgery-status-banner">正在进行「${escapeHtml(p.surgeryState.displayName)}」手术 · 预计 ${formatTime(p.surgeryState.completeAt)} 返回原床位（手术期间暂停危重倒计时并锁定常规操作）</div>`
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
        const criticalCountdownHtml = p.critical && !p.stabilized
            ? (inSurgery
                ? `<div style="font-size:12px;color:var(--active-text);font-weight:700;">危重 · 手术中（倒计时已暂停，剩余约 ${Math.max(0, Math.ceil(p.deathCountdown || 0))} 分钟）</div>`
                : `<div style="font-size:12px;color:var(--danger);font-weight:700;">危重 · 剩余约 ${Math.max(0, Math.ceil(p.deathCountdown || 0))} 分钟</div>`)
            : '';
        const exitActionBtn = isOutpatientOrER
            ? `<button class="btn-exit-full btn-finish-diag${pendingClassFor('btnFinishDiagnosis')}" id="btnFinishDiagnosis" ${lockAttr}>${pointerTagFor('btnFinishDiagnosis')}${t('hud.finishDiag')}</button>`
            : `<button class="btn-exit-full btn-discharge-full${pendingClassFor('btnDischarge')}" id="btnDischarge" ${lockAttr}>${pointerTagFor('btnDischarge')}${t('hud.discharge')}</button>`;
        narrativeHtml = `
  <div class="narrative-scroll ${isPatientSwitch ? 'patient-switching' : ''}" id="narrativeScroll">
    <div class="drawer-chrome" id="drawerChrome">
      <div class="drawer-handle-area" aria-hidden="true"><span class="drawer-grabber"></span></div>
      <div class="drawer-bar">
        <span class="drawer-slot-badge">${escapeHtml(getSlotLabel(p.slotKey))}</span>
        <span class="drawer-bar-name">${escapeHtml(p.name)} · ${p.age}岁${p.sex==='male'?'男':'女'}</span>
        <button class="drawer-close-btn" id="btnCloseDrawer" type="button" aria-label="收起患者详情">×</button>
      </div>
    </div>
    <div class="narrative-meta">
      ${inSurgery ? '<span class="narrative-pill pill-surgery">手术中</span>' : ''}
      ${p.critical?'<span class="narrative-pill pill-critical">危重</span>':''}
      ${p.severityTier>=4&&!p.critical?'<span class="narrative-pill pill-severe">病重</span>':''}
      ${p.isReturned?'<span class="narrative-pill pill-returned">恶化返院</span>':''}
      <span class="narrative-pill pill-info">${escapeHtml(p.label)}</span>
    </div>
    <div class="narrative-title patient-name">${portrait(p)}${escapeHtml(p.name)} · ${p.age}岁${p.sex==='male'?'男':'女'}</div>
    ${surgeryBannerHtml}
    ${clinicalCorrection(p)}
    ${clinicalHintHtml}
    <div class="narrative-quote">${escapeHtml(p.caseData.patientStatement || p.caseData.chiefComplaint)}</div>
    ${renderChartActions(p, lockAttr)}
    ${insightBlock(p)}


    ${p.options.exam.some(e => Number.isFinite(e.dueAt)) ? '<div class="info-block"><h4>待回报检查</h4>' + p.options.exam.filter(e => Number.isFinite(e.dueAt)).sort((a,b) => a.dueAt - b.dueAt).map(e => '<p>· ' + escapeHtml(e.displayName) + ' · 预计 ' + formatTime(e.dueAt) + '</p>').join('') + '</div>' : ''}
    ${p.examsDone.length>0?'<div class="info-block" id="patientExamResults"><h4>检查结果</h4>' + p.examsDone.map(renderLabRow).join('') + '</div>':''}
    ${p.diagnosisId?'<div class="info-block"><h4>诊断</h4><p>' + escapeHtml(diagnosisDisplayText(p.caseData.diagnosisOptions.find(d=>d.id===p.diagnosisId)?.label||p.diagnosisId)) + (p.diagnosisCorrect===true?'（已确认）':'（有误）') + '</p></div>':''}
    ${(() => {
        const pending = typeof formatPendingOrderNote === 'function' ? formatPendingOrderNote(p) : '';
        const fb = typeof formatTreatmentFeedback === 'function' ? formatTreatmentFeedback(p) : '';
        return (pending ? '<div class="info-block" style="border-left:3px solid var(--warn,#d97706);padding-left:8px;"><h4>待结算医嘱</h4><p>' + escapeHtml(pending) + '</p></div>' : '')
            + (fb ? '<div class="info-block"><h4>治疗反馈</h4><p>' + escapeHtml(fb) + '</p></div>' : '');
    })()}
    ${inWardTreatment ? '<div class="info-block"><h4>留观处置中</h4><p>保留床位 · 剩余约 ' + Math.max(0, p.options.wardPlan.until - snapshot.now) + ' 分钟</p></div>' : ''}
    ${!inWardTreatment && p.options.wardPlan && !p.ward_plan_result && p.options.wardPlan.missing.length
        ? '<div class="info-block"><h4>留观处置</h4><p>待完成：' + escapeHtml(p.options.wardPlan.missing.join('、')) + '</p></div>' : ''}
    ${renderWardPlanResult(p)}
    ${surgeryHistoryHtml}
    <div class="complexity-display">复杂度 ${p.complexity}</div>
    ${criticalCountdownHtml}
  </div>
  <div class="patient-workbench" id="patientWorkbench">
  <div class="workbench-controls">
  ${workflowProgressHtml}
  ${medication.text ? `<p id="medicationStatus" class="medication-status" role="status">${escapeHtml(medication.text)}
    ${medication.actionId ? `<button type="button" id="medicationNextAction" aria-controls="${escapeHtml(medication.focusOnly ? medication.actionId : 'modalContainer')}" ${medication.focusOnly ? '' : 'aria-haspopup="dialog"'}>${escapeHtml(medication.label)} ›</button>` : ''}</p>` : ''}
  <div class="action-buttons ${isFreshOpen ? 'actions-entering' : ''}" id="patientActionButtons">
    <button class="btn-secondary${pendingClassFor('btnExam')}" id="btnExam" ${lockAttr}>${pointerTagFor('btnExam')}${t('hud.exam')}</button>
    <button class="btn-secondary${pendingClassFor('btnDiag')}" id="btnDiag" ${p.carried ? 'disabled title="已交接首诊诊断"' : lockAttr}>${pointerTagFor('btnDiag')}${t('hud.diag')}</button>
    <button class="btn-secondary${pendingClassFor('btnDrug')}" id="btnDrug" ${medication.text ? 'aria-describedby="medicationStatus"' : ''} ${p.options.wardPlan || !p.options.treatment?.canOrderDrug ? 'disabled' : lockAttr}>${pointerTagFor('btnDrug')}${t('hud.drug')}</button>
    <button class="btn-secondary${pendingClassFor('btnDevice')}" id="btnDevice" ${!p.options.treatment?.canOrderDevice ? "disabled" : lockAttr}>${pointerTagFor('btnDevice')}${t('hud.device')}</button>
    <button class="btn-secondary${pendingClassFor('btnConsult')}" id="btnConsult" disabled>${pointerTagFor('btnConsult')}${t('hud.consult')}</button>
    <button class="${surgeryBtnClass}" id="btnSurgery" ${surgeryBtnAttr} title="${surgeryBtnTitle}">${pointerTagFor('btnSurgery')}${t('hud.surgery')}</button>
    <button class="btn-ghost" id="btnFullChart">${t('hud.fullChart')}</button>
    <button class="btn-ghost${pendingClassFor('btnTransfer')}" id="btnTransfer" ${lockAttr}>${pointerTagFor('btnTransfer')}收治入院/转床</button>
    ${p.options.care ? `<button class="btn-secondary" id="btnCareJump" aria-haspopup="dialog"
        ${p.outcome === 'improved' && !p.options.careFallback ? 'disabled title="本次处置已完成"' : lockAttr}>评估转介 ›</button>` : ''}
    ${p.options.wardPlan ? `<button class="btn-secondary" id="btnWardPlan" aria-haspopup="dialog" ${lockAttr}>留观处置${p.options.wardPlan.complete ? '（已完成）' : ' ›'}</button>` : ''}
    ${p.options.reassessment ? `<button class="btn-secondary" id="btnReassessment" aria-haspopup="dialog" ${lockAttr}>留观复评${p.reassessment_result ? '（已完成）' : ' ›'}</button>` : ''}
    ${exitActionBtn}
  </div>
  </div>
  </div>`;
    } else {
        narrativeHtml = `<div class="narrative-scroll narrative-idle" id="narrativeScroll">
  <div class="await-patient">${pixel('cross')}<div class="narrative-title">请选择患者</div></div>
  <div class="info-block"><p>点击诊室或病床格子查看患者详情并处理。</p></div>
</div><div class="patient-workbench" id="patientWorkbench"></div>`;
    }
    const opIndices = Array.from({length:snapshot.outpatientCapacity}, (_, i) => i + 1);
    const notifHtml = '<div class="notification-stack" id="notifStack" aria-live="polite"></div>';
    const occupied = prefix => gameState.patients.filter(row => row.status==='active' && row.slotKey.startsWith(prefix)).length;
    const start = gameState.shiftType==='day' ? 480 : 1020;
    const elapsed = Math.min(100,100*(snapshot.now-start)/(snapshot.end-start));
    const drawerStateClass = drawerActive
        ? (isFreshOpen ? 'drawer-entering' : 'drawer-open')
        : '';
    const backdropStateClass = drawerActive && !isFreshOpen ? 'open' : '';
    const examining = gameState.patients.filter(patient => patient.status === 'examining');
    const referring = gameState.patients.filter(patient => patient.status === 'referring' && patient.pending_referral);
    const dockHiddenInitial = compact && drawerActive && !isFreshOpen;
    if (compact && drawerActive) {
        mobileUIState.moreMenuOpen = false;
    }

    container.innerHTML = `
<div class="game-shell ${gameState.shiftType}${gameState.notifications.length > 0 ? ' has-active-notifs' : ''}">
  <div class="game-header"><div class="shift-timeline" aria-hidden="true"><i style="width:${elapsed}%"></i></div>
    <div>
      <div class="dept-title" title="${escapeHtml(deptName)}">${pixel(gameState.shiftType==="night"?"moon":"sun")} ${compact ? getDeptPrimaryName(gameState.department) : deptName}<span class="shift-name"> · ${shiftLabel}</span></div>
      <div class="dept-sub">第${snapshot.level}班 · 候诊${gameState.waitingQueue.length}人 ${examining.length ? `<span>· 检查中${examining.length}人</span>` : ''}${referring.length ? `<span>· 转介中${referring.length}人</span>` : ''}</div>
    </div>
    <div class="game-header-right">
      <div>
        <div class="clock">${formatTime(gameState.gameMinutes)}</div>
        <div class="shift-info">${gameState.shiftType==='day'?'08:00–17:00':'17:00–次日 08:00'}${gameState.examOvertime ? ' · 延时接诊（不再接收新患者）' : gameState.overtimeActive ? ' · 加班中' : ''}</div>
      </div>
      <button class="hud-help-btn hud-msgbox-btn" id="btnHudMsgbox" type="button" title="消息盒（本班通知记录）" aria-label="打开消息盒">
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4.5" width="15" height="11" rx="2"></rect><path d="M3.5 6l6.5 4.8L16.5 6"></path></svg>
        <span class="hud-msgbox-badge" id="hudMsgboxBadge"></span>
      </button>
      <button class="hud-help-btn hud-music-btn ${gameState.settings.music ? '' : 'is-muted'}" id="btnHudMusic" type="button" title="${gameState.settings.music ? '静音背景音乐' : '开启 8-bit 背景音乐'}" aria-label="${gameState.settings.music ? '静音背景音乐' : '开启背景音乐'}" aria-pressed="${gameState.settings.music ? 'true' : 'false'}">
        ${gameState.settings.music
            ? '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 15V5l8-1.5V13"></path><circle cx="6" cy="15" r="2.2"></circle><circle cx="14" cy="13" r="2.2"></circle></svg>'
            : '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 15V5l8-1.5V13"></path><circle cx="6" cy="15" r="2.2"></circle><circle cx="14" cy="13" r="2.2"></circle><line x1="3" y1="3" x2="17" y2="17"></line></svg>'}
      </button>
      <button class="hud-help-btn" id="btnHudSettings" title="设置" aria-label="设置">⚙</button>
      <button class="hud-help-btn" id="btnHudHelp" type="button" title="新手教程与得分标准" aria-label="打开新手教程与得分标准">?</button>
    </div>
  </div>
  <div class="notification-band">${notifHtml}</div>
  <div class="main-hud">
    <div class="drawer-backdrop ${backdropStateClass}" id="drawerBackdrop" aria-hidden="true"></div>
    <div class="left-narrative ${drawerStateClass}" id="leftNarrative" role="${compact ? 'dialog' : 'region'}" aria-label="患者诊疗详情">${narrativeHtml}</div>
    ${compact ? '<div class="bed-list">' : ''}
    <div class="right-slots">
      <div class="slot-section"><h3>${pixel('cross')}${gameState.shiftType === 'night' ? t('hud.er') : t('hud.outpatient')}<small>${occupied('op-')} / ${opIndices.length}</small></h3><div class="slot-grid ${gameState.shiftType === 'night' ? 'night-op-grid' : ''}">${opIndices.map(i=>renderSlotCell('op-'+String(i).padStart(2,'0'), getPatientBySlot('op-'+String(i).padStart(2,'0')), i)).join('')}</div></div>
      <div class="slot-section"><h3>${pixel('bed')}${t('hud.ward')}<small>${occupied('wd-')} / 6</small></h3><div class="slot-grid">${[1,2,3,4,5,6].map(i=>renderSlotCell('wd-'+String(i).padStart(2,'0'), getPatientBySlot('wd-'+String(i).padStart(2,'0')), i)).join('')}</div></div>
    </div>
    <section class="exam-queue" id="examiningPatients" aria-labelledby="examQueueHeading">
      <h3 id="examQueueHeading">检查中 <small>${examining.length} 人</small></h3>
      <ul class="examining-patient-list" id="examiningPatientList" tabindex="0" aria-labelledby="examQueueHeading">${examining.map(patient => {
          const due = Math.max(...patient.pending_exams.map(exam => exam.due_at));
          return `<li data-examining-patient="${escapeHtml(patient.uid)}"><span>${escapeHtml(patient.name)}</span><span>预计 ${formatTime(due)} 完成</span></li>`;
      }).join('') || '<li class="exam-queue-empty">暂无检查中的患者</li>'}</ul>
      ${referring.length ? `<h3 id="referralQueueHeading">转介中 <small>${referring.length} 人</small></h3>
      <ul class="examining-patient-list" id="referringPatientList" tabindex="0" aria-labelledby="referralQueueHeading">
        ${referring.map(patient => `<li data-referring-patient="${escapeHtml(patient.uid)}"><span>${escapeHtml(patient.name)}</span><span>预计 ${formatTime(patient.pending_referral.due_at)} 完成</span></li>`).join('')}
      </ul>` : ''}
    </section>
    ${compact ? '</div>' : ''}
    <aside class="patient-history" id="patientHistory" data-patient-id="${p ? escapeHtml(p.uid) : ''}" aria-labelledby="patientHistoryHeading" tabindex="-1">
      <div class="patient-history-header">
        <h2 id="patientHistoryHeading">历史病历</h2>
        ${p ? `<p>${escapeHtml(p.name)} · ${escapeHtml(getSlotLabel(p.slotKey))}</p>` : ''}
      </div>
      <div class="patient-history-body" id="patientHistoryBody">${p ? '' : '<p class="patient-history-empty">选择患者后，在这里查看门急诊与入院记录。</p>'}</div>
    </aside>
  </div>
  <div class="hud-bottom-dock ${dockHiddenInitial ? 'dock-hidden' : ''}" id="hudBottomDock" ${dockHiddenInitial ? 'aria-hidden="true"' : ''}>
    ${doctorButton()}
    <div class="bottom-rating-bar">
      <div class="rating-track-wrap">
        <div class="rating-track"><div class="rating-pointer" id="ratingPointer"></div></div>
        <div class="rating-scale"><span>100</span><span>50</span><span>0</span><span>−50</span><span>−100</span></div>
      </div>
      <div class="rating-current" id="ratingCurrent">当班 +100</div>
    </div>
    <div class="hud-more-control" id="hudMoreControl">
      <div class="hud-more-menu ${mobileUIState.moreMenuOpen ? 'open' : ''}" id="hudMoreMenu" role="menu">
        <button class="btn-secondary hud-menu-item" id="btnStandby15" role="menuitem">${t('hud.standby15')}</button>
        <button class="btn-secondary hud-menu-item" id="btnStandby30" role="menuitem">${t('hud.standby30')}</button>
        <button class="btn-secondary hud-menu-item" id="btnStandby60" role="menuitem">${t('hud.standby60')}</button>
        <button class="btn-ghost hud-menu-item hud-menu-leave" id="btnMenuLeave" role="menuitem">${t('hud.leave')}</button>
      </div>
      <button class="mobile-more-trigger ${mobileUIState.moreMenuOpen ? 'open' : ''}" id="btnMobileMore" type="button" aria-label="更多操作（待命与离开）" aria-haspopup="menu" aria-expanded="${mobileUIState.moreMenuOpen ? 'true' : 'false'}">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
          <circle cx="5" cy="12" r="2.2"></circle>
          <circle cx="12" cy="12" r="2.2"></circle>
          <circle cx="19" cy="12" r="2.2"></circle>
        </svg>
      </button>
    </div>
  </div>
</div>`;

    placeExamQueue();
    for (const [id, top] of queueScroll) {
        const list = document.getElementById(id);
        if (list) list.scrollTop = top;
    }

    document.querySelectorAll('.slot-cell').forEach(el => {
        el.addEventListener('click', () => {
            const key = el.dataset.slot;
            const pat = getPatientBySlot(key);
            if (pat) selectPatient(pat.uid, key);
        });
    });

    const drawer = document.getElementById('leftNarrative');
    const backdrop = document.getElementById('drawerBackdrop');
    const bottomDock = document.getElementById('hudBottomDock');
    const scrollEl = document.getElementById('narrativeScroll');
    if (scrollEl && p && mobileUIState.lastRenderedPatientId === p.uid) {
        scrollEl.scrollTop = mobileUIState.lastScrollTop || 0;
    }
    if (p) {
        const chartBody = document.getElementById('patientHistoryBody');
        const sameChart = previousHistory?.dataset.patientId === p.uid;
        renderPatientChart(p, chartBody, sameChart ? historyType : undefined);
        if (sameChart) chartBody.scrollTop = historyScrollTop;
    }
    if (backdrop) {
        backdrop.addEventListener('click', () => closeMobileDrawer(false));
    }
    const btnCloseDrawer = document.getElementById('btnCloseDrawer');
    if (btnCloseDrawer) {
        btnCloseDrawer.addEventListener('click', () => closeMobileDrawer(false));
    }
    if (compact && drawerActive) {
        updateGameViewport();
        attachDrawerDragGesture(drawer, backdrop, bottomDock);
    }
    if (isFreshOpen && drawer && typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
            drawer.classList.remove('drawer-entering');
            drawer.classList.add('drawer-open');
            if (backdrop && backdrop.classList) backdrop.classList.add('open');
            if (bottomDock && bottomDock.classList) {
                bottomDock.classList.add('dock-hidden');
                if (typeof bottomDock.setAttribute === 'function') {
                    bottomDock.setAttribute('aria-hidden', 'true');
                }
            }
        });
    }

    if (p) {
        document.getElementById('btnExam').addEventListener('click', () => openExamModal(p.uid));
        document.getElementById('btnDiag').addEventListener('click', () => openDiagnosisModal(p.uid));
        document.getElementById('btnDrug').addEventListener('click', () => openDrugModal(p.uid));
        document.getElementById('btnWardPlan')?.addEventListener('click', () => openWardPlanModal(p));
        document.getElementById('btnDevice').addEventListener('click', () => openDeviceModal(p.uid));
        document.getElementById('btnConsult').addEventListener('click', () => openConsultModal(p.uid));
        const btnSurgery = document.getElementById('btnSurgery');
        if (btnSurgery) {
            btnSurgery.addEventListener('click', () => openSurgeryModal(p.uid));
        }
        document.getElementById('btnInterview')?.addEventListener('click', () => clinical(p, 'interview'));
        document.getElementById('btnCareJump')?.addEventListener('click', () => openCareReferralModal(p.uid));
        document.getElementById('btnReassessment')?.addEventListener('click', () => openReassessmentModal(p.uid));
        document.getElementById('btnInsight')?.addEventListener('click', () => clinical(p,'insight'));
        document.getElementById('btnFullChart').addEventListener('click', () => openFullChart(p.uid));
        const btnFinishDiag = document.getElementById('btnFinishDiagnosis');
        if (btnFinishDiag) {
            btnFinishDiag.addEventListener('click', () => clinical(p, 'discharge'));
        }
        const btnDischarge = document.getElementById('btnDischarge');
        if (btnDischarge) {
            btnDischarge.addEventListener('click', () => clinical(p, 'discharge'));
        }
        document.getElementById('btnTransfer').addEventListener('click', () => handleTransfer(p.uid));
        if (!p.hasSeenPhysicalExam && document.getElementById('btnPhysicalExam')) {
            document.getElementById('btnPhysicalExam').addEventListener('click', () => clinical(p, 'physical'));
        }
        document.getElementById('medicationNextAction')?.addEventListener('click', () => {
            const target = document.getElementById(medication.actionId);
            if (!target || target.disabled) return;
            if (medication.focusOnly) {
                target.scrollIntoView({behavior:'instant', block:'center', inline:'nearest'});
                target.focus({preventScroll:true});
            } else {
                target.click(); // Only modal openers are eligible; submitting remains a separate action.
            }
        });
        document.querySelectorAll('.workflow-pill[data-focus-action]').forEach(pill => {
            pill.addEventListener('click', () => {
                const targetId = pill.dataset.focusAction;
                const targetBtn = targetId ? document.getElementById(targetId) : null;
                if (targetBtn && typeof targetBtn.scrollIntoView === 'function') {
                    targetBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
                if (targetBtn && targetBtn.classList) {
                    targetBtn.classList.remove('workflow-ping');
                    void targetBtn.offsetWidth;
                    targetBtn.classList.add('workflow-ping');
                }
            });
        });
        updateConsultButtonState(p);
    }

    document.getElementById('btnHudMsgbox')?.addEventListener('click', openMessageBoxModal);
    if (typeof updateMsgboxBadge === 'function') updateMsgboxBadge();
    document.getElementById('btnHudSettings').addEventListener('click', () => openSettingsModal());
    document.getElementById('btnDoctor').addEventListener('click', openDoctorModal);
    const btnHudMusic = document.getElementById('btnHudMusic');
    if (btnHudMusic) {
        btnHudMusic.addEventListener('click', () => {
            if (typeof audioEngine !== 'undefined' && typeof audioEngine.toggleMusicMute === 'function') {
                audioEngine.toggleMusicMute();
            } else {
                gameState.settings.music = !gameState.settings.music;
            }
            syncHudMusicButton();
            saveSettings();
        });
    }
    const btnHudHelp = document.getElementById('btnHudHelp');
    if (btnHudHelp) {
        btnHudHelp.addEventListener('click', () => openTutorialOverlay(0));
    }
    const btnMobileMore = document.getElementById('btnMobileMore');
    if (btnMobileMore) {
        btnMobileMore.addEventListener('click', (event) => {
            event.stopPropagation();
            setMobileMoreMenuOpen(!mobileUIState.moreMenuOpen);
        });
    }
    for (const minutes of [15,30,60]) {
        document.getElementById('btnStandby' + minutes).addEventListener('click', () => {
            setMobileMoreMenuOpen(false);
            dispatch({kind:'standby', minutes});
        });
    }
    document.getElementById('btnMenuLeave').addEventListener('click', () => {
        setMobileMoreMenuOpen(false);
        showModal('离开值班', '返回主菜单后可以继续本班。提前离岗将直接结算，本班不计入通关。', [
            {label:'保存并返回主菜单', action: () => {closeModal(); transitionToScreen('menu','back');}},
            {label:'提前离岗', cls:'btn-danger', action: () => dispatch({kind:'finish'})},
            {label:'取消', cls:'btn-secondary', action:closeModal}
        ]);
    });

    mobileUIState.lastRenderedDrawerOpen = drawerActive;
    mobileUIState.lastRenderedPatientId = p ? p.uid : null;

    updateShiftRatingDisplay();
    renderNotifications();
    attachAbbrevTipListeners();
    renderActionFeedback(p);
    if (typeof audioEngine !== 'undefined' && typeof audioEngine.syncMusicState === 'function') {
        audioEngine.syncMusicState();
    }
}

function renderSlotCell(slotKey, patient, index) {
    if (!patient) {
        return `<div class="slot-cell empty-slot" data-slot="${slotKey}"><span class="bed-code">${slotKey.slice(-2)}</span>${pixel(slotKey.startsWith('op-')?'cross':'bed')}空位</div>`;
    }
    const tier = patient.severityTier;
    const isSelected = gameState.selectedPatientId === patient.uid;
    const faceSvg = portrait(patient);
    const slotLabel = slotKey.startsWith('op-') ?
        (gameState.shiftType === 'night' ? '急诊留观' + index : '门诊' + index) :
        '病房' + index + '床';
    let extraClass = `tier-${tier}`;
    const inSurgery = Boolean(patient.inSurgery && patient.surgeryState);
    if (inSurgery) extraClass += ' in-surgery-slot';
    if (patient.critical && !patient.stabilized && !inSurgery) extraClass += ' critical-flash';
    if (patient.isReturned) extraClass += ' returned-slot';
    if (isSelected) extraClass += ' selected';
    const slotSubtitle = inSurgery
        ? `预计 ${formatTime(patient.surgeryState.completeAt)} 回床`
        : patient.label;
    const surgeryBadgeHtml = inSurgery ? '<span class="slot-surgery-badge">手术中</span>' : '';
    return `<button type="button" aria-pressed="${isSelected}" class="slot-cell ${extraClass}" data-slot="${slotKey}" title="${escapeHtml(patient.name)} · ${escapeHtml(slotSubtitle)}">
<span class="bed-code">${slotKey.slice(-2)}</span>
${surgeryBadgeHtml}
${patient.critical && !patient.stabilized && !inSurgery ? `<b class="bed-alert">${patient.deathCountdown}′</b>` : ''}
<span class="slot-face">${faceSvg}</span>
<span class="slot-name">${escapeHtml(patient.name)}</span>
<span class="slot-label">${escapeHtml(slotSubtitle)}</span>
      </button>`;
}

function attachSettingsHorizontalScrollLock(panel) {
    if (!panel || typeof window === 'undefined') return;
    const isCompactViewport = () => (typeof window.matchMedia === 'function'
        ? window.matchMedia('(max-width: 1023px)').matches
        : window.innerWidth <= 1023);
    const body = panel.querySelector('.modal-body--settings');
    const resetHorizontalScroll = () => {
        if (!isCompactViewport()) return;
        if (panel.scrollLeft !== 0) panel.scrollLeft = 0;
        if (body && body.scrollLeft !== 0) body.scrollLeft = 0;
    };
    const isSliderTarget = (el) => Boolean(el && typeof el.closest === 'function' && el.closest('input[type="range"], .volume-slider-control'));
    let startX = 0;
    let startY = 0;
    let tracking = false;
    let lockedAxis = '';

    panel.addEventListener('touchstart', event => {
        if (!isCompactViewport() || !event.touches || event.touches.length !== 1 || isSliderTarget(event.target)) {
            tracking = false;
            lockedAxis = '';
            return;
        }
        startX = event.touches[0].clientX;
        startY = event.touches[0].clientY;
        tracking = true;
        lockedAxis = '';
        resetHorizontalScroll();
    }, { passive: true });

    panel.addEventListener('touchmove', event => {
        if (!tracking || !isCompactViewport() || !event.touches || event.touches.length !== 1 || isSliderTarget(event.target)) return;
        const dx = event.touches[0].clientX - startX;
        const dy = event.touches[0].clientY - startY;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        if (!lockedAxis && (absX > 6 || absY > 6)) {
            lockedAxis = absX > absY ? 'x' : 'y';
        }
        if (lockedAxis === 'x') {
            if (event.cancelable) event.preventDefault();
            resetHorizontalScroll();
        }
    }, { passive: false });

    panel.addEventListener('touchend', () => {
        tracking = false;
        lockedAxis = '';
        resetHorizontalScroll();
    }, { passive: true });

    panel.addEventListener('touchcancel', () => {
        tracking = false;
        lockedAxis = '';
        resetHorizontalScroll();
    }, { passive: true });

    panel.addEventListener('wheel', event => {
        if (!isCompactViewport()) return;
        const absX = Math.abs(event.deltaX || 0);
        const absY = Math.abs(event.deltaY || 0);
        if (absX > 0 && absX >= absY) {
            if (event.cancelable) event.preventDefault();
            resetHorizontalScroll();
        }
    }, { passive: false });

    panel.addEventListener('scroll', resetHorizontalScroll, { passive: true });
    if (body) body.addEventListener('scroll', resetHorizontalScroll, { passive: true });
}

let activeSettingsTab = 'display';

function openSettingsModal(initialTab = activeSettingsTab) {
    activeSettingsTab = ['audio', 'display', 'general'].includes(initialTab) ? initialTab : 'display';
    if (typeof syncNormalizedAudioSettings === 'function') {
        syncNormalizedAudioSettings(gameState.settings);
    }
    const resolutions = ['1024x640', '1280x720', '1280x850', '1440x900', '1600x900', '1920x1080'];
    const tabs = [
        { id: 'display', label: t('settings.tab.display') },
        { id: 'audio', label: t('settings.tab.audio') },
        { id: 'general', label: t('settings.tab.general') }
    ];
    const isWindowed = (gameState.settings.windowMode || 'windowed') === 'windowed';
    const itemsByTab = {
        display: [
            { key: 'windowMode', label: t('settings.windowMode'), type: 'segmented', values: [
                { value: 'windowed', label: t('settings.windowMode.windowed') },
                { value: 'borderless', label: t('settings.windowMode.borderless') },
                { value: 'fullscreen', label: t('settings.windowMode.fullscreen') }
            ] },
            { key: 'resolution', label: t('settings.resolution'), type: 'select', disabled: !isWindowed,
                hint: !isWindowed ? t('settings.resolutionHint') : '',
                values: resolutions.map(r => ({ value: r, label: r.replace('x', ' × ') })) },
            { key: 'fontScale', label: t('settings.fontScale'), type: 'segmented', numeric: true, values: [
                { value: 75, label: '75%' },
                { value: 90, label: '90%' },
                { value: 100, label: '100%' },
                { value: 110, label: '110%' },
                { value: 125, label: '125%' }
            ] },
            { key: 'reduceMotion', label: t('settings.reduceMotion'), type: 'toggle' }
        ],
        audio: [
            { key: 'masterVolume', label: t('settings.masterVolume'), type: 'slider', min: 0, max: 100, step: 1, fallback: 100 },
            { key: 'musicVolume', label: t('settings.musicVolume'), type: 'slider', min: 0, max: 100, step: 1, fallback: 70 },
            { key: 'sfxVolume', label: t('settings.sfxVolume'), type: 'slider', min: 0, max: 100, step: 1, fallback: 80 }
        ],
        general: [
            { key: 'language', label: t('settings.language'), type: 'segmented', note: t('settings.languageNote'), values: [
                { value: 'zh-CN', label: '简体中文' },
                { value: 'en', label: 'English' }
            ] },
            { key: 'hintsEnabled', label: t('settings.hintsEnabled'), type: 'toggle' },
            { key: 'plainLabGuide', label: t('settings.plainLabGuide'), type: 'segmented', note: t('settings.labGuideNote'),
                values: ['auto','on','off'].map(value => ({value, label:t('settings.guide.' + value)})) },
            { key: 'abbrevTipsEnabled', label: t('settings.abbrevTipsEnabled'), type: 'toggle' },
            { key: 'notifAutoDismissSec', label: t('settings.notifAutoDismissSec'), type: 'segmented', numeric: true, values: [
                { value: 5, label: '5s' },
                { value: 8, label: '8s' },
                { value: 12, label: '12s' }
            ] },
            { key: 'keepUnreadInStack', label: t('settings.keepUnreadInStack'), type: 'toggle' }
        ]
    };

    const renderItem = (item) => {
        const val = gameState.settings[item.key];
        if (item.type === 'toggle') {
            return `<div class="settings-row">
    <label>${escapeHtml(item.label)}</label>
    <button class="toggle-switch ${val?'on':''}" data-setting="${item.key}" aria-label="${escapeHtml(item.label)}"></button>
  </div>`;
        }
        if (item.type === 'slider') {
            const pct = typeof normalizeVolumePercent === 'function'
                ? normalizeVolumePercent(val, item.fallback ?? 80)
                : Math.max(0, Math.min(100, Number(val) || 0));
            return `<div class="settings-row settings-row--slider">
    <label for="slider_${item.key}">${escapeHtml(item.label)}</label>
    <div class="volume-slider-control">
      <input class="volume-slider" id="slider_${item.key}" type="range" min="${item.min}" max="${item.max}" step="${item.step}" value="${pct}" data-slider-key="${item.key}" aria-label="${escapeHtml(item.label)}" style="--slider-pct:${pct}%">
      <span class="volume-slider-val ${pct === 0 ? 'is-muted' : ''}" data-slider-val="${item.key}">${pct}%</span>
    </div>
  </div>`;
        }
        if (item.type === 'select') {
            const opts = item.values.map(entry =>
                `<option value="${escapeHtml(entry.value)}" ${val === entry.value ? 'selected' : ''}>${escapeHtml(entry.label)}</option>`
            ).join('');
            return `<div class="settings-row settings-row--select">
    <div><label for="select_${item.key}">${escapeHtml(item.label)}</label>${item.hint ? `<small class="settings-hint">${escapeHtml(item.hint)}</small>` : ''}</div>
    <select class="settings-select" id="select_${item.key}" data-select-key="${item.key}" ${item.disabled ? 'disabled' : ''}>${opts}</select>
  </div>`;
        }
        let segHtml = '';
        item.values.forEach(entry => {
            const v = entry.value;
            segHtml += `<button class="seg-btn ${val===v?'selected':''}" data-seg-key="${item.key}" data-seg-val="${escapeHtml(String(v))}" ${item.numeric ? 'data-seg-num="1"' : ''}>${escapeHtml(entry.label)}</button>`;
        });
        return `<div class="settings-row settings-row--segmented">
    <div><label>${escapeHtml(item.label)}</label>${item.note ? `<small class="settings-hint">${escapeHtml(item.note)}</small>` : ''}</div>
    <div class="segmented">${segHtml}</div>
  </div>`;
    };

    const tabBar = `<div class="settings-tabs" role="tablist">${tabs.map(tab =>
        `<button type="button" class="settings-tab ${tab.id === activeSettingsTab ? 'is-active' : ''}" role="tab" aria-selected="${tab.id === activeSettingsTab}" data-settings-tab="${tab.id}">${escapeHtml(tab.label)}</button>`
    ).join('')}</div>`;

    let html = `<div class="modal-header"><h2>${t('settings.title')}</h2><button class="modal-close" id="modalClose" aria-label="${t('settings.done')}">×</button></div>
${tabBar}
<div class="modal-body modal-body--settings">
${itemsByTab[activeSettingsTab].map(renderItem).join('')}`;
    if (activeSettingsTab === 'general') {
        html += `<div class="settings-row">
        <label>${t('settings.tutorial')}</label>
        <button class="btn-secondary settings-tutorial-btn" id="btnOpenTutorialFromSettings" type="button">${t('settings.startTutorial')}</button>
    </div>
    <div class="settings-danger-zone">
        <h3>${t('settings.resetTitle')}</h3>
        <p>${t('settings.resetDesc')}</p>
        <button class="btn-danger" id="btnResetSave">${t('settings.resetBtn')}</button>
    </div>`;
    }
    html += `</div><div class="modal-actions"><button class="btn-secondary" id="settingsClose">${t('settings.done')}</button></div>`;
    showModalHTML(html, { panelClass: 'modal-panel--settings' });
    attachSettingsHorizontalScrollLock(document.querySelector('.modal-panel--settings'));
    document.querySelectorAll('[data-settings-tab]').forEach(btn => {
        btn.addEventListener('click', () => openSettingsModal(btn.dataset.settingsTab));
    });
    document.getElementById('modalClose').addEventListener('click', closeModal);
    document.getElementById('settingsClose').addEventListener('click', closeModal);
    document.querySelectorAll('[data-setting]').forEach(btn => {
        btn.addEventListener('click', () => {
            const key = btn.dataset.setting;
            gameState.settings[key] = !gameState.settings[key];
            btn.classList.toggle('on');
            if (key === 'reduceMotion') applyMotionPreference();
            if (key === 'hintsEnabled' || key === 'abbrevTipsEnabled') {
                gameState.settingsNeedHudRefresh = true;
            }
            saveSettings();
        });
    });
    document.querySelectorAll('[data-slider-key]').forEach(slider => {
        const key = slider.dataset.sliderKey;
        const readout = document.querySelector(`[data-slider-val="${key}"]`);
        const applySliderValue = (rawVal, isCommit) => {
            const pct = Math.max(0, Math.min(100, Math.round(Number(rawVal) || 0)));
            slider.style.setProperty('--slider-pct', `${pct}%`);
            if (readout) {
                readout.textContent = `${pct}%`;
                readout.classList.toggle('is-muted', pct === 0);
            }
            if (key === 'masterVolume') {
                if (typeof audioEngine !== 'undefined' && typeof audioEngine.setMasterVolume === 'function') {
                    audioEngine.setMasterVolume(pct);
                } else {
                    gameState.settings.masterVolume = pct;
                }
            } else if (key === 'sfxVolume') {
                if (typeof audioEngine !== 'undefined' && typeof audioEngine.setSfxVolume === 'function') {
                    audioEngine.setSfxVolume(pct);
                } else {
                    gameState.settings.sfxVolume = pct;
                    gameState.settings.sfx = pct > 0;
                }
                if (isCommit && pct > 0 && typeof audioEngine !== 'undefined' && typeof audioEngine.playSfxPreview === 'function') {
                    audioEngine.playSfxPreview();
                }
            } else if (key === 'musicVolume') {
                if (typeof audioEngine !== 'undefined' && typeof audioEngine.setMusicVolume === 'function') {
                    audioEngine.setMusicVolume(pct);
                } else {
                    gameState.settings.musicVolume = pct;
                    gameState.settings.music = pct > 0;
                    if (pct > 0) gameState.settings.lastMusicVolume = pct;
                }
                syncHudMusicButton();
            }
            if (isCommit) saveSettings();
        };
        slider.addEventListener('input', () => applySliderValue(slider.value, false));
        slider.addEventListener('change', () => applySliderValue(slider.value, true));
    });
    document.querySelectorAll('[data-select-key]').forEach(sel => {
        sel.addEventListener('change', () => {
            gameState.settings[sel.dataset.selectKey] = sel.value;
            saveSettings();
            if (sel.dataset.selectKey === 'resolution' && typeof applyWindowSettings === 'function') {
                applyWindowSettings();
            }
        });
    });
    document.querySelectorAll('.seg-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const key = btn.dataset.segKey;
            const val = btn.dataset.segNum === '1' ? parseInt(btn.dataset.segVal, 10) : btn.dataset.segVal;
            gameState.settings[key] = val;
            document.querySelectorAll(`.seg-btn[data-seg-key="${key}"]`).forEach(b => b.classList
                .remove('selected'));
            btn.classList.add('selected');
            if (key === 'plainLabGuide') gameState.settingsNeedHudRefresh = true;
            if (key === 'fontScale') {
                if (typeof applyGlobalScale === 'function') applyGlobalScale(val);
                saveSettings();
            } else if (key === 'windowMode') {
                saveSettings();
                if (typeof applyWindowSettings === 'function') applyWindowSettings();
                openSettingsModal('display');
            } else if (key === 'language') {
                if (typeof applyLanguagePreference === 'function') applyLanguagePreference();
                saveSettings();
                renderScreen();
                openSettingsModal('general');
            } else {
                saveSettings();
            }
        });
    });
    document.getElementById('btnOpenTutorialFromSettings')?.addEventListener('click', () => {
        launchTutorialFromSettings();
    });
    document.getElementById('btnResetSave')?.addEventListener('click', () => {
        showModal('重置游戏存档', '进度、经济、技能、图鉴和设置将全部清除，且无法恢复。', [
            {label:'取消', cls:'btn-secondary', action:closeModal},
            {label:'确认重置', cls:'btn-danger', action: () => dispatch({kind:'reset'})}
        ]);
    });
}

function syncHudMusicButton() {
    const btn = document.getElementById('btnHudMusic');
    if (!btn) return;
    const on = Boolean(gameState.settings?.music);
    btn.classList.toggle('is-muted', !on);
    btn.title = on ? '静音背景音乐' : '开启 8-bit 背景音乐';
    btn.setAttribute('aria-label', on ? '静音背景音乐' : '开启背景音乐');
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.innerHTML = on
        ? '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 15V5l8-1.5V13"></path><circle cx="6" cy="15" r="2.2"></circle><circle cx="14" cy="13" r="2.2"></circle></svg>'
        : '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 15V5l8-1.5V13"></path><circle cx="6" cy="15" r="2.2"></circle><circle cx="14" cy="13" r="2.2"></circle><line x1="3" y1="3" x2="17" y2="17"></line></svg>';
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

function renderHUD() {
    if (gameState.screen === 'game') renderGameHUD();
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
        interview && !p.interviewed ? chartAction('btnInterview', '知情人访谈', p.options.interviewMinutes, lockAttr) : '',
        !p.hasSeenPhysicalExam ? chartAction('btnPhysicalExam', '查体', 10, lockAttr) : ''
    ].filter(Boolean);
    const interviewResult = interview && p.interviewed
        ? `<div class="info-block"><h4>知情人访谈</h4><p>${escapeHtml(chartText(p, `${interview.speaker}：${interview.text}`))}</p></div>` : '';
    const physicalResult = p.hasSeenPhysicalExam
        ? `<div class="info-block"><h4>查体</h4><p>${escapeHtml(chartText(p, p.caseData.physicalExam))}</p></div>` : '';
    return `${actions.length ? `<div class="chart-actions" role="group" aria-label="病历操作">${actions.join('')}</div>` : ''}
        ${interviewResult}${physicalResult}`;
}

function renderReassessmentResult(p) {
    const result = p.reassessment_result;
    if (!result) return '';
    return `<div class="info-block" data-reassessment-result><h4>留观复评</h4>
        <p>${escapeHtml(result.label)} · 交班加分 ${result.points} / 10，独立于首诊用药评分。</p></div>`;
}
