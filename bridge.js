// Rust 持有游戏状态。界面只保留导航、当前选中项和通知动画，便于沿用网页版模板。
let snapshot;
let DRUGS, DEVICES, DEPARTMENTS, SURGERIES, ABBREV_TIPS;
const gameState = {
    screen: 'menu', settings: {}, patients: [], notifications: [],
    selectedPatientId: null, extractedNotifId: null,
    lastNoticeId: 0, lastSeenNoticeId: 0, readNoticeIds: new Set()
};

function getCaseById(id) {
    return snapshot.cases.find(c => c.id === id);
}

function displayOrders(ids, catalog) {
    return ids.map(id => catalog.find(item => item.id === id)?.displayName || id).join('、');
}

function surgeryPresentation(p) {
    return {choices:p.options.surgery, hasSurgicalIndication:p.options.surgery.some(c => c.hint)};
}

function patientView(p, index) {
    const data = snapshot.cases[p.case];
    const surgery = getSurgeryById(p.surgery_id);
    const inSurgery = p.surgery_until > 0;
    const isDiagnosed = p.correct === true || p.outcome === 'improved';
    const chief = (data.chiefComplaint || '').replace(/[「」]/g, '').trim();
    const shortChief = chief.length > 14 ? chief.slice(0, 14) + '…' : chief;
    return {
        ...p, uid: String(index), caseData: data, options: snapshot.options[index],
        visitMinutes: p.visit, sex: data.sex, slotKey: p.slot,
        label: (isDiagnosed ? (data.initialLabel || data.title) : (shortChief || '待接诊')) + (p.variant > 0 ? '（变体）' : ''),
        faceId: p.face, severityTier: p.severity, deathCountdown: p.countdown,
        needsAdmission: p.needs_admission, isReturned: p.returns > 0,
        hasSeenPhysicalExam: p.physical, examsDone: p.exams,
        diagnosisId: p.diagnosis, diagnosisCorrect: p.correct,
        drugsUsed: p.drugs, devicesUsed: p.devices,
        settledDrugs: Array.isArray(p.settled_drugs) ? p.settled_drugs : [],
        settledDevices: Array.isArray(p.settled_devices) ? p.settled_devices : [],
        settledScore: Number(p.settled_score) || 0,
        drugsConfirmed: p.drugs_confirmed, devicesConfirmed: p.devices_confirmed,
        treatmentTier: p.treatment_tier || '',
        treatedWrongDx: !!p.treated_wrong_dx,
        consultCompleted: p.consulted, lastCompletenessReport: p.report,
        inSurgery, surgeryResolved: p.surgery_done,
        surgeryState: inSurgery ? {displayName:surgery?.displayName, completeAt:p.surgery_until} : null,
        surgeryHistory: p.surgery_history
    };
}

function syncView(view) {
    snapshot = view;
    DRUGS = view.drugs;
    DEVICES = view.devices;
    DEPARTMENTS = view.departments;
    SURGERIES = view.surgeries;
    ABBREV_TIPS = view.abbreviations;
    const shiftType = view.level % 2 ? 'day' : 'night';
    const patients = view.patients.map(patientView);
    Object.assign(gameState, {
        caseDataLoaded: view.cases.length > 0,
        mode: view.mode, department: view.department, difficulty: view.difficulty,
        shiftType, shiftNumber: view.level, gameMinutes: view.now,
        overtimeActive: view.overtime || view.exam_overtime,
        rescueOvertime: view.overtime,
        examOvertime: view.exam_overtime,
        patients, waitingQueue: patients.filter(p => p.status === 'waiting'),
        score: view.score, shiftRating: view.rating, endedEarly: view.early,
        usedHintsThisShift: view.used_hints, handoffTips: view.tips,
        deaths: view.stats.deaths, returnHospitalCount: view.stats.returns,
        successfulSurgeries: view.stats.successful_surgeries, wrongSurgeries: view.stats.wrong_surgeries,
        redundantSurgeries: view.stats.redundant_surgeries,
        activeRunSnapshot: view.phase === 'game' ? {department:view.department, shiftType, gameMinutes:view.now} : null,
        encyclopedia: Object.fromEntries(view.collection.map(index => {
            const c = view.cases[index];
            return [c.id, {seenVariantIds:view.variants[index] || [c.id], records:[{
                correctDiagnosis:getCorrectDiagnosisText(c), correctTreatment:getCorrectTreatmentText(c)
            }]}];
        }))
    });
    if (!getSelectedPatient()) gameState.selectedPatientId = null;
}

function loadPreferences() {
    gameState.tutorialPromptSeen = !!snapshot.settings.tutorialPromptSeen;
    gameState.settings = {
        masterVolume: 100,
        windowMode: 'windowed',
        resolution: '1280x850',
        language: 'zh-CN', plainLabGuide: 'auto',
        ...snapshot.settings
    };
    applyMotionPreference();
    if (typeof applyLanguagePreference === 'function') applyLanguagePreference();
    if (typeof audioEngine !== 'undefined' && typeof audioEngine.setMasterVolume === 'function') {
        audioEngine.setMasterVolume(gameState.settings.masterVolume);
    }
    applyGlobalScale(gameState.settings.fontScale);
}

let lastAppliedZoom = 1;
function applyGlobalScale(percent = gameState.settings.fontScale) {
    const raw = Number(percent);
    const pct = Number.isFinite(raw) ? Math.max(75, Math.min(150, raw)) : 100;
    const scale = pct / 100;
    if (window.__TAURI__?.core?.invoke) {
        document.documentElement.style.zoom = '';
        if (Math.abs(scale - lastAppliedZoom) < 0.0001) return;
        lastAppliedZoom = scale;
        window.__TAURI__.core.invoke('apply_zoom', { scale }).catch(() => {
            document.documentElement.style.zoom = scale === 1 ? '' : String(scale);
        });
    } else {
        lastAppliedZoom = scale;
        document.documentElement.style.zoom = scale === 1 ? '' : String(scale);
    }
}

function applyWindowSettings() {
    if (!window.__TAURI__?.core?.invoke) return;
    const mode = gameState.settings.windowMode || 'windowed';
    const resolution = gameState.settings.resolution || '1280x850';
    window.__TAURI__.core.invoke('apply_window', { mode, resolution }).catch(() => {});
}

function resetPanels() {
    for (const id of notifDismissTimers.keys()) clearNotifDismissTimer(id);
    notifDismissingIds.clear();
    gameState.notifications = [];
    gameState.extractedNotifId = null;
    gameState.selectedPatientId = null;
    resetMobileUIState();
}

function startShift({openTutorial = false} = {}) {
    // An older save may still have a department that is closed for new shifts.
    if (!isDutyDepartmentOpen(gameState.department)) gameState.department = DUTY_DEPARTMENT_LOCK;
    if (gameState.choosingNext) {
        return dispatch({kind:'next', department:gameState.department});
    }
    const start = () => dispatch({
        kind:'start', mode: gameState.mode === 'endless' ? 'endless' : 'campaign', department:gameState.department,
        difficulty:gameState.difficulty, level:gameState.shiftNumber
    }, openTutorial);
    if (snapshot.phase === 'game') {
        renderScreen();
        showModal('重新开始值班', '新班次将覆盖进行中的班次。', [
            {label:'开始新班次', action:start},
            {label:'取消', cls:'btn-secondary', action:closeModal}
        ]);
    } else start();
}

function canResumeActiveRun() {
    return snapshot.phase === 'game' && gameState.caseDataLoaded && isDutyDepartmentOpen(snapshot.department);
}

function resumeActiveRun({openTutorial = false} = {}) {
    if (!canResumeActiveRun()) return;
    const label = (typeof currentLanguage === 'function' && currentLanguage() === 'en')
        ? 'Returning to the clinic…'
        : '正在返回诊室…';
    showLoadingOverlay(label, 28);
    const finish = () => {
        syncView(snapshot);
        gameState.screen = 'game';
        resetPanels();
        renderScreen();
        const log = Array.isArray(snapshot.notice_log) ? snapshot.notice_log : [];
        const latest = log.length ? log[log.length - 1].id : 0;
        gameState.lastNoticeId = latest;
        gameState.lastSeenNoticeId = latest;
        gameState.readNoticeIds.clear();
        publishNotices(log.slice(-3));
        if (typeof updateMsgboxBadge === 'function') updateMsgboxBadge();
        hideLoadingOverlay(false, 380);
        if (openTutorial) openTutorialOverlay();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(finish);
    else finish();
}

function publishNotices(entries, action = {}) {
    const list = Array.isArray(entries) ? entries.slice(-6) : [];
    const priority = { return_urgent: 4, surgery_warn: 3, change: 2, finish_diag: 2, lab: 1, surgery_sched: 1, admit: 1, followup: 1, system: 0 };
    let soundType = null;
    let dischargeNoticeId = null;
    for (const entry of list) {
        if (typeof entry === 'string') {
            pushNotification('system', null, '', entry, null, { silent: true, deferRender: true });
            soundType = soundType || 'system';
            continue;
        }
        const uid = entry.patient != null ? String(entry.patient) : null;
        if (action.kind === 'discharge' && uid === String(action.i) && entry.kind === 'followup') {
            dischargeNoticeId = entry.id;
            continue;
        }
        const type = entry.kind || 'system';
        pushNotification(type, uid, entry.slot || '', entry.text || '', null, {
            noticeId: entry.id,
            timeAt: entry.at,
            silent: true,
            deferRender: true
        });
        if (!soundType || (priority[type] ?? 0) >= (priority[soundType] ?? 0)) {
            soundType = type;
        }
    }
    if (action.kind === 'discharge') {
        const p = gameState.patients[action.i];
        const report = p.report;
        if (report?.totalScore != null) {
            pushNotification('finish_diag', p.uid, '', '查看诊疗完整性', {report}, { noticeId: dischargeNoticeId, silent: true, deferRender: true });
            soundType = 'finish_diag';
        } else {
            const receipt = report?.receipt;
            pushNotification('followup', p.uid, '已出院', receipt ? receiptSummary(receipt) : '已办理出院', {receipt}, { noticeId: dischargeNoticeId, silent: true, deferRender: true });
            soundType = 'followup';
        }
    }
    if (list.length || action.kind === 'discharge') {
        renderNotifications();
        if (soundType && soundType !== 'system') audioEngine.notification(soundType);
    }
    if (typeof updateMsgboxBadge === 'function') updateMsgboxBadge();
}

// 通知只保存最近一段，匹配前后快照的重叠部分以免达到上限后漏掉新消息。
function newNotices(before, after) {
    let length = Math.min(before.length, after.length);
    while (length && !before.slice(-length).every((s, i) => s === after[i])) length--;
    return after.slice(length);
}

function clinical(p, kind, choices = []) {
    dispatch({kind, i:Number(p.uid), choices});
}

const loadingState = {
    shownAt: Date.now(),
    hideTimer: null,
    fadeTimer: null
};
function setLoadingProgress(percent, text) {
    const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    const fill = document.getElementById('loadingFill');
    const pctEl = document.getElementById('loadingPct');
    const textEl = document.getElementById('loadingText');
    const brandEl = document.getElementById('loadingBrandTitle');
    if (fill) fill.style.transform = `scaleX(${pct / 100})`;
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (text != null && textEl) textEl.textContent = text;
    if (brandEl && typeof t === 'function') brandEl.textContent = t('app.title');
}
function showLoadingOverlay(text, percent = 18) {
    const el = document.getElementById('loadingOverlay');
    if (!el) return;
    if (loadingState.hideTimer) { clearTimeout(loadingState.hideTimer); loadingState.hideTimer = null; }
    if (loadingState.fadeTimer) { clearTimeout(loadingState.fadeTimer); loadingState.fadeTimer = null; }
    loadingState.shownAt = Date.now();
    setLoadingProgress(percent, text);
    el.classList.remove('is-fading');
    el.classList.add('is-active');
}
function hideLoadingOverlay(immediate = false, minDurationMs = 300) {
    const el = document.getElementById('loadingOverlay');
    if (!el || (!el.classList.contains('is-active') && !el.classList.contains('is-fading'))) return;
    if (loadingState.hideTimer) { clearTimeout(loadingState.hideTimer); loadingState.hideTimer = null; }
    if (loadingState.fadeTimer) { clearTimeout(loadingState.fadeTimer); loadingState.fadeTimer = null; }
    const reduced = immediate || (typeof prefersReducedMotion === 'function' && prefersReducedMotion());
    const readyText = (typeof currentLanguage === 'function' && currentLanguage() === 'en') ? 'Ready' : '准备就绪';
    setLoadingProgress(100, readyText);
    if (reduced) {
        el.classList.remove('is-active', 'is-fading');
        return;
    }
    const elapsed = Date.now() - loadingState.shownAt;
    const wait = Math.max(0, minDurationMs - elapsed);
    loadingState.hideTimer = setTimeout(() => {
        loadingState.hideTimer = null;
        el.classList.remove('is-active');
        el.classList.add('is-fading');
        loadingState.fadeTimer = setTimeout(() => {
            loadingState.fadeTimer = null;
            el.classList.remove('is-fading');
        }, 230);
    }, wait);
}

let sequence = Promise.resolve();
let busy = false;
function dispatch(action, openTutorial = false) {
    const preference = ['settings','tutorial'].includes(action.kind);
    if (!preference && busy) return;
    if (!preference) busy = true;
    const enteringShift = ['start','next','retry'].includes(action.kind);
    if (enteringShift) {
        const isEn = typeof currentLanguage === 'function' && currentLanguage() === 'en';
        showLoadingOverlay(isEn ? 'Heading to the clinic…' : '正在前往诊室…', 20);
    } else if (action.kind === 'view') {
        setLoadingProgress(55, '正在读取存档与病例库…');
    }
    // 设置可能连续提交，串行调用避免较早的返回值覆盖后一次修改。
    sequence = sequence.then(async () => {
        const view = await window.__TAURI__.core.invoke('action', {a:action});
        if (preference) {
            if (action.kind === 'settings') {
                if (snapshot && view && view.settings) snapshot.settings = view.settings;
            } else {
                snapshot = view;
                if (gameState.screen === 'game') {
                    syncView(view);
                    renderHUD();
                }
            }
            return;
        }
        if (enteringShift) {
            gameState.choosingNext = false;
            setLoadingProgress(78);
        }
        else if (action.kind === 'view') setLoadingProgress(85);
        const previous = snapshot;
        const starting = ['start','reset','view','next','retry'].includes(action.kind);
        if (starting) {
            resetPanels();
            gameState.lastNoticeId = 0;
            gameState.lastSeenNoticeId = 0;
            gameState.readNoticeIds.clear();
        }
        const log = Array.isArray(view.notice_log) ? view.notice_log : [];
        const incoming = starting ? log : log.filter(entry => entry.id > gameState.lastNoticeId);
        if (log.length) gameState.lastNoticeId = log[log.length - 1].id;
        syncView(view);
        collectFeedback(previous, view, starting);
        if (action.kind === 'view' || action.kind === 'reset') {
            loadPreferences();
            gameState.screen = 'menu';
            if (snapshot.tutorial) setTutorial(false);
        } else {
            gameState.screen = view.phase === 'fail' ? 'campaign_fail' : view.phase;
        }
        closeModal();
        renderScreen();
        if (gameState.screen === 'game') {
            publishNotices(incoming, action);
            if (action.kind === 'upgrade' && !tutorialState.active) openSkillsModal(action.skill);
            if (action.kind === 'insight') document.querySelector('.patient-record')?.scrollIntoView({block:'nearest'});
            if (view.stats.wrong_diagnoses > previous.stats.wrong_diagnoses ||
                view.stats.wrong_treatments > previous.stats.wrong_treatments) audioEngine.triggerErrorMusic();
            if (openTutorial) openTutorialOverlay();
            tutorialActionComplete(action, previous);
        }
        if (action.kind === 'view') {
            hideLoadingOverlay(false, 280);
            if (view.restoreWarning) {
                showModal('存档提示', escapeHtml(view.restoreWarning), [
                    {label:'知道了', action:closeModal}
                ]);
            }
        } else if (enteringShift) hideLoadingOverlay(false, 420);
    }).catch(error => {
        hideLoadingOverlay(true);
        console.error(error);
        if (snapshot) renderScreen();
        showModal('操作未完成', escapeHtml(error.message || error), [
            {label:'知道了', action:closeModal}
        ]);
    }).finally(() => { if (!preference) busy = false; });
    return sequence;
}

function saveSettings() {
    dispatch({kind:'settings', settings:{...gameState.settings, tutorialPromptSeen:gameState.tutorialPromptSeen}});
}

function setTutorial(enabled) {
    dispatch({kind:'tutorial', enabled});
}

dispatch({kind:'view'});
// 页面点击关闭缩写弹窗
document.addEventListener('click', (e) => {
    if (!e.target.closest('.abbrev-tip') && !e.target.closest('.abbrev-popover')) {
        closeAbbrevPopover();
    }
});
document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') {
        if (document.querySelector('.abbrev-popover')) {
            closeAbbrevPopover();
        } else if (document.querySelector('.modal-backdrop')) {
            closeModal();
        }
        return;
    }
    if (event.key !== 'Tab') return;
    const modal = document.querySelector('.modal-panel');
    if (!modal) return;
    const focusable = Array.from(modal.querySelectorAll(
        'button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])'
    )).filter(element => !element.classList.contains('hidden'));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
    }
});
