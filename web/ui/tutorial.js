// Tutorial session state, course advancement and explicit UI actions.
// Temporary hints and persisted tutorial consent stay separate.
const tutorialState = {
    active: false,
    stepIndex: 0,
    patientId: null,
    keyHandler: null,
    resizeHandler: null,
    repositionTimer: null,
    positionFrame: null,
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

// The actual button can move even after the resize/scroll callbacks have
// finished (drawer reflow, font/animation changes, replaced HUD). During a
// lesson compare live geometry each visible frame, but only reposition when
// the target or layout really changed. A ResizeObserver alone misses moves
// which don't change an element's size.
function watchTutorialPosition() {
    if (typeof requestAnimationFrame !== 'function') return;
    let previous = null;
    const rectKey = node => {
        const rect = node?.getBoundingClientRect();
        return rect ? [rect.x, rect.y, rect.width, rect.height].join(',') : '';
    };
    const sample = () => {
        if (!tutorialState.active) {
            tutorialState.positionFrame = null;
            return;
        }
        const layer = document.getElementById('tutorialLayer');
        const popover = layer?.querySelector('.tutorial-popover');
        if (layer && popover && !tutorialState.suspendedForModal) {
            const step = tutorialStep();
            const target = resolveTutorialTargetElement(step);
            const sheet = document.querySelector('#leftNarrative.drawer-open');
            const geometry = () => [window.innerWidth, window.innerHeight, rectKey(layer), rectKey(target),
                rectKey(sheet), popover.offsetWidth, popover.offsetHeight, step.id, step.selector,
                step.interactive, step.pointerLabel].join('|');
            const key = geometry();
            if (!previous || previous.target !== target || previous.popover !== popover || previous.key !== key) {
                positionTutorialElements(step, layer);
                previous = {target, popover, key:geometry()};
            }
        } else previous = null;
        tutorialState.positionFrame = requestAnimationFrame(sample);
    };
    tutorialState.positionFrame = requestAnimationFrame(sample);
}

function closeTutorialOverlay({endTutorial = true} = {}) {
    if (tutorialState.positionFrame != null) {
        cancelAnimationFrame(tutorialState.positionFrame);
        tutorialState.positionFrame = null;
    }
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
        document.removeEventListener('keydown', tutorialState.keyHandler, true);
        tutorialState.keyHandler = null;
    }
    if (tutorialState.resizeHandler && typeof window !== 'undefined') {
        window.removeEventListener('resize', tutorialState.resizeHandler);
        document.removeEventListener('scroll', tutorialState.resizeHandler, true);
        tutorialState.resizeHandler = null;
    }
    if (endTutorial && tutorialState.active && snapshot.phase === 'game') setTutorial(false);
    tutorialState.active = false;
    if (typeof scheduleStartupDialogs === 'function') scheduleStartupDialogs();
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
        const waiting = p.status === 'waiting';
        step.mobileDrawer = 'close';
        step.canWait = !waiting;
        step.selector = step.canWait && !isCompactViewport() ? '#btnWait' : '#hudBottomDock';
        step.browse = true;
        step.pointerLabel = step.canWait && !isCompactViewport() ? '等待' : '';
        step.interactive = Boolean(step.canWait) && !isCompactViewport();
        step.taskPrompt = waiting ? '报告已回，患者在等空床。可点「下一步」跳过，腾出床位后再接诊。'
            : `${p.name}正在${p.pending_referral ? '转介评估' : p.ward_plan_due_at ? '接受留观处置' : '检查'}。可先等待回报，或点「下一步」跳过本步实操。`;
    } else if (!p || p.status !== 'active' || p.inSurgery) {
        step.browse = true;
        step.selector = null;
        step.taskPrompt = '当前患者暂时无法接诊，可点「下一步」跳过本步实操。';
    } else if (step.id === 'core_treatment') {
        const access = clinicalWorkflowView(p);
        const ward = access.ward;
        let target = getPatientWorkflowGuidance(p, undefined, access).steps.find(s => s.key === 'treat')?.actionId;
        if (!p.diagnosisCorrect) target = 'btnDiag';
        // Preserve the lesson's explicit first-monitoring pacing; actual ward
        // requirements and enabled actions still come from the engine view.
        else if (ward && !p.stabilized) target = 'btnDevice';
        else if (ward && access.wardRequirements.has(REQUIREMENT_CODE.admission)) target = 'btnTransfer';
        else if (ward && access.wardRequirements.pending) target = 'btnExam';
        else if (!ward && access.policy.hasDeviceRoute && p.drugsConfirmed) target = 'btnDevice';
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
        if (p.outcome === 'improved' || !target || (target === 'btnDrug' && !access.canOrderDrug)) {
            step.browse = true;
            step.selector = null;
            step.taskPrompt = p.outcome === 'improved' ? '已完成有效治疗，可点「下一步」。'
                : '暂无可用药械。可先等待检查回报，或点「下一步」跳过本步实操。';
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
    if (step.id === 'make_diagnosis' && (['standby','standby_until_event'].includes(action.kind) || action.kind === 'diagnosis' && !p?.correct)) {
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
            <div class="tutorial-popover-body">${taskBannerHtml}${step.canWait ? `<button type="button" class="btn-secondary" id="btnTutorialWait">${t('hud.wait')}</button>` : ''}${bodyContent}</div>
            <div class="tutorial-popover-actions">
                <button type="button" class="btn-ghost tutorial-skip-btn" id="btnTutorialSkip">跳过教程</button>
                <div class="tutorial-nav-group">
                    ${!isFirst ? '<button type="button" class="btn-secondary tutorial-nav-btn" id="btnTutorialPrev">上一步</button>' : ''}
                    <button type="button" class="btn-primary tutorial-nav-btn" id="btnTutorialNext">${isLast ? '完成并开始值班' : (step.interactive && !step.browse && !alreadyDone ? '跳过此步' : '下一步')}</button>
                </div>
            </div>
        </div>`;

    document.getElementById('btnTutorialWait')?.addEventListener('click', () => dispatch({kind:'standby_until_event'}));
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
            saveSettings({hintsEnabled: !settingsFormValues().hintsEnabled});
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
    // The mobile drawer animates for 380ms; positioning earlier leaves the spotlight hole behind the moving target.
    tutorialState.repositionTimer = setTimeout(doPosition, isCompactViewport() && step.mobileDrawer === 'open' ? 420 : 100);
}

function openTutorialOverlay(startIndex = 0) {
    if (gameState.screen !== 'game') return;
    closeModal();
    closeTutorialOverlay({endTutorial:false});
    tutorialState.active = true;
    if (typeof resetIdleActionHint === 'function') resetIdleActionHint();
    tutorialState.patientId = gameState.selectedPatientId;
    if (!snapshot.tutorial) setTutorial(true);
    tutorialState.completedSteps = new Set();
    tutorialState.suspendedForModal = false;
    tutorialState.stepIndex = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, startIndex));

    tutorialState.keyHandler = (event) => {
        if (!tutorialState.active || tutorialState.suspendedForModal) return;
        if (document.querySelector('.modal-backdrop')) return;
        const folderTabs = tutorialStep().id === 'read_chart' && document.getElementById('patientFolderTabsHost');
        // Roving focus belongs to the folder while tabs have focus, rather
        // than advancing the lesson or reintroducing a chart-only close step.
        if (folderTabs && folderTabs.contains(event.target) && ['ArrowRight','ArrowLeft','Home','End'].includes(event.key)) return;
        if (['Tab','Enter',' '].includes(event.key)) {
            const layer = document.getElementById('tutorialLayer');
            const step = tutorialStep();
            const target = (step?.interactive || step?.id === 'read_chart') && resolveTutorialTargetElement(step);
            // The highlighted control lives outside the overlay. Only it and lesson
            // navigation should be operable while the rest of the HUD is masked.
            const controls = [...(layer?.querySelectorAll('button') || [])];
            if (folderTabs) controls.unshift(...folderTabs.querySelectorAll('[role="tab"][aria-selected="true"]'));
            else if (target && target.tabIndex >= 0) controls.unshift(target);
            const visible = controls.filter(el => !el.disabled && el.getClientRects().length);
            const index = visible.indexOf(document.activeElement);
            if (event.key !== 'Tab' && index >= 0) return;
            event.preventDefault();
            event.stopPropagation();
            const next = index < 0 ? (event.shiftKey ? visible.length - 1 : 0)
                : (index + (event.shiftKey ? -1 : 1) + visible.length) % visible.length;
            visible[next]?.focus({preventScroll:true});
            return;
        }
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
        const reposition = () => {
            if (!tutorialState.active) return;
            const layer = document.getElementById('tutorialLayer');
            const step = tutorialStep();
            if (layer && step) positionTutorialElements(step, layer);
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(reposition);
        else reposition();
    };
    if (typeof document !== 'undefined') {
        document.addEventListener('keydown', tutorialState.keyHandler, true);
    }
    if (typeof window !== 'undefined') {
        window.addEventListener('resize', tutorialState.resizeHandler);
    }
    // Native scrolling (including Playwright/user auto-scroll) moves the target
    // independently of the tutorial layer. Recompute the hole in the capture phase.
    if (typeof document !== 'undefined') {
        document.addEventListener('scroll', tutorialState.resizeHandler, true);
    }
    renderTutorialStep();
    watchTutorialPosition();
    if (typeof audioEngine !== 'undefined' && typeof audioEngine.syncMusicState === 'function') {
        audioEngine.syncMusicState();
    }
}

function promptFirstTimeTutorial({startOnDecline = false} = {}) {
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
        saveSettings({tutorialPromptSeen:true});
        closeModal();
        if (startOnDecline) transitionToScreen(null, 'enter_game', () => startShift());
        else transitionToScreen('briefing', 'forward');
    };
    document.getElementById('modalClose')?.addEventListener('click', finishWithoutTutorial);
    document.getElementById('btnTutorialDecline')?.addEventListener('click', finishWithoutTutorial);
    document.getElementById('btnTutorialAccept')?.addEventListener('click', () => {
        saveSettings({tutorialPromptSeen:true});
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
        saveSettings({tutorialPromptSeen:true});
        startShift({openTutorial:true});
    }
}
