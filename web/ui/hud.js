// Preserve transient view state across innerHTML replacement. Game/patient
// domain state remains in Rust/bridge; this only tracks overview and queue scroll.
function captureHudUiState(root) {
    const find = id => root.querySelector('#' + id);
    const scroll = root.querySelector('#patientPaperHost .patient-folder-panel') || find('narrativeScroll');
    if (scroll) mobileUIState.lastScrollTop = scroll.scrollTop || 0;
    return {
        folderFocusPatient:root.querySelector('#patientFolderTabsHost')?.contains(document.activeElement)
            ? root.querySelector('#patientFolderTabsHost').dataset.patientId : null,
        queueScroll: ['examiningPatientList','referringPatientList'].map(id => [id,find(id)?.scrollTop || 0])
    };
}

function restoreHudQueueState(root, saved) {
    placeExamQueue();
    for (const [id, top] of saved.queueScroll) {
        const list = root.querySelector('#' + id);
        if (list) list.scrollTop = top;
    }
}

function restoreHudPatientState(root, p) {
    const scrollEl = root.querySelector('#patientPaperHost .patient-folder-panel') || root.querySelector('#narrativeScroll');
    if (scrollEl && p && mobileUIState.lastRenderedPatientId === p.uid) {
        scrollEl.scrollTop = mobileUIState.lastScrollTop || 0;
    }
}

// One patient-scoped presentation controller. Never persist folding in the
// engine/save, and never measure the page deck while the dock is animating.
let patientDockView=null;
function bindPatientWorkbenchDock(root,p) {
    const dock=root.querySelector('#patientWorkbench[data-dock-state]'),handle=dock?.querySelector('#patientWorkbenchHandle');
    const key=p&&paperPatientKey(p),same=!!key && patientDockView?.key===key;
    const wasFolded=same && patientDockView.folded;
    patientDockView?.dispose();
    patientDockView=null;
    if(!handle||!p)return;
    const host=dock.closest('.left-narrative'),controls=dock.querySelector('#patientWorkbenchContents');
    let phaseId=0,anims=[],scroll=0,dead=false,observer=null,scheduled=0,measured=null;
    const state={key,folded:false,dispose,open:()=>set(false,false)};
    patientDockView=state;
    function cancel(){
        ++phaseId;for(const a of anims)a.cancel();anims=[];delete dock.dataset.dockAnimating;delete host.dataset.dockMorph;
    }
    function dispose(){dead=true;cancel();observer?.disconnect();cancelAnimationFrame(scheduled);}
    function dims(){return [host.clientWidth,host.clientHeight];}
    function restoreGeometry() {
        if(!state.folded||dead||!host.isConnected)return;
        // Temporarily restore natural responsive layout, read it and reapply
        // shelf geometry before paint. Do not clone a whole patient workbench.
        const layout=host.dataset.dockLayout;delete host.dataset.dockLayout;
        dock.dataset.dockState='expanded';handle.hidden=true;
        const natural=dock.offsetHeight;
        const peek=Math.max(44,Math.round(natural/6));
        dock.style.setProperty('--dock-peek',peek+'px');host.style.setProperty('--dock-peek',peek+'px');
        dock.dataset.dockState='collapsed';handle.hidden=false;
        if(layout)host.dataset.dockLayout=layout;
        return {natural,peek};
    }
    function set(fold,animate=true,restoreFocus=false){
        if(dead||!dock.isConnected||state.folded===fold)return;
        if(fold && (tutorialState.active||snapshot?.tutorial))return;
        const reader=host.querySelector('#narrativeScroll');
        const split=!!reader&&getComputedStyle(host).display==='grid';
        const size=el=>({width:el.offsetWidth+'px',height:el.offsetHeight+'px'});
        const before=split?{reader:size(reader),dock:size(dock)}:null;
        const start=dock.offsetHeight, hadFocus=!handle.hidden&&document.activeElement===handle;
        const focusInside=controls.contains(document.activeElement);
        if(fold){scroll=dock.scrollTop;dock.scrollTop=0;}
        cancel();const token=phaseId;state.folded=fold;
        delete host.dataset.dockLayout;
        let end;
        if(fold){
            end=Math.max(44,Math.round(start/6));
            dock.style.setProperty('--dock-peek',end+'px');host.style.setProperty('--dock-peek',end+'px');
        }
        dock.dataset.dockState=fold?'collapsed':'expanded';handle.hidden=!fold;
        handle.setAttribute('aria-expanded',String(!fold));
        for(const el of dock.children)if(el!==handle) {
            el.inert=fold;
            if(fold)el.setAttribute('aria-hidden','true');else el.removeAttribute('aria-hidden');
        }
        // In the side-by-side layouts, morph both rectangles to their actual
        // target geometry. Switching grid areas only on finish made a visible
        // last-frame horizontal jump on short landscape and very wide desks.
        if(fold && split)host.dataset.dockLayout='reading';
        if(!fold)end=dock.offsetHeight;
        const after=split?{reader:size(reader),dock:size(dock)}:null;
        measured=dims();
        if(fold && focusInside)handle.focus({preventScroll:true});
        function settle(){
            if(token!==phaseId||dead)return;
            for(const a of anims)a.cancel();anims=[];delete dock.dataset.dockAnimating;delete host.dataset.dockMorph;
            if(fold){
                host.dataset.dockLayout='reading';dock.scrollTop=0;
            }else{
                dock.scrollTop=scroll;
                if(hadFocus&&restoreFocus){
                    // Limit restoration to the real clinical controls; the
                    // workflow pills above are status/index affordances, not
                    // the procedure itself. Never steal focus from another task.
                    const focusAction=(retry=true)=>{
                        const active=document.activeElement;
                        if(token!==phaseId||dead||state.folded||
                           (active!==document.body&&active!==handle&&active!==dock))return;
                        const enabled=[...controls.querySelectorAll('#patientActionButtons button:enabled')]
                            .filter(b=>b.getClientRects().length && getComputedStyle(b).visibility==='visible');
                        const visible=enabled.find(b=>{
                            const r=b.getBoundingClientRect();
                            return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
                        });
                        const first=visible||enabled[0];
                        if(retry&&!visible){requestAnimationFrame(()=>focusAction(false));return;}
                        if(first&&!visible)first.scrollIntoView({block:'nearest',inline:'nearest'});
                        (first||dock).focus({preventScroll:true});
                        if(retry&&document.activeElement!==first)requestAnimationFrame(()=>focusAction(false));
                    };
                    focusAction();
                }
            }
        }
        if(!animate||prefersReducedMotion()||!dock.animate||Math.abs(end-start)<1){settle();return;}
        dock.dataset.dockAnimating='true';
        const timing={duration:280,easing:'cubic-bezier(.22,1,.36,1)',fill:'both'};
        if(split)host.dataset.dockMorph='true';
        const movement=dock.animate(split?[before.dock,after.dock]:[{height:start+'px'},{height:end+'px'}],timing);
        if(split)anims.push(reader.animate([before.reader,after.reader],timing));
        anims.push(movement,controls.animate(fold?[{transform:'translateY(0)',opacity:1},{transform:'translateY(32px)',opacity:0}]:
            [{transform:'translateY(32px)',opacity:0},{transform:'translateY(0)',opacity:1}],timing));
        if(fold)anims.push(handle.animate([{opacity:0},{opacity:0,offset:.38},{opacity:1}],{duration:280,easing:'ease-in-out',fill:'both'}));
        movement.finished.then(settle,()=>{});
    }
    handle.addEventListener('click',event=>set(false,true,event.detail===0));
    host.addEventListener('patient-page-turned',()=>set(true));
    if(typeof ResizeObserver!=='undefined'){
        observer=new ResizeObserver(()=>{
            const d=dims();if(!measured||d[0]!==measured[0]||d[1]!==measured[1]){
                measured=d;cancelAnimationFrame(scheduled);
                scheduled=requestAnimationFrame(()=>{if(state.folded&&!dock.dataset.dockAnimating)restoreGeometry();});
            }
        });
        observer.observe(host);
    }
    if(wasFolded)set(true,false);
}
function buildHudPresentation(view, state, p, compact, mobile, tutorialActive) {
    const drawerActive = Boolean(p && mobile.drawerOpen);
    // Measure the final drawer position before cutting the tutorial mask.
    const isFreshOpen = !tutorialActive && compact && drawerActive && !mobile.lastRenderedDrawerOpen;
    const isPatientSwitch = compact && drawerActive && mobile.lastRenderedDrawerOpen &&
        mobile.lastRenderedPatientId && mobile.lastRenderedPatientId !== p?.uid;
    const access = p && clinicalWorkflowView(p);
    const medication = p && medicationNavigation(p, access);
    const workflowGuidance = p && getPatientWorkflowGuidance(p, medication, access);
    const start = state.shiftType==='day' ? 480 : 1020;
    return {
        view,state,mobile,p,compact,drawerActive,isFreshOpen,isPatientSwitch,medication,
        queue:buildHudQueueModel(view,state.patients),
        narrativeHtml:renderPatientDetails(p,{medication,workflowGuidance,isFreshOpen,isPatientSwitch,now:view.now,access}),
        elapsed:Math.min(100,100*(view.now-start)/(view.end-start)),
        drawerStateClass:drawerActive ? (isFreshOpen ? 'drawer-entering' : 'drawer-open') : '',
        backdropStateClass:drawerActive && !isFreshOpen ? 'open' : '',
        dockHiddenInitial:compact && drawerActive && !isFreshOpen,
        shiftLabel:state.shiftType==='day'?'白班':'夜班', deptName:getDeptName(state.department)
    };
}

function renderGameHUD() {
    const container = document.getElementById('screenContainer');
    if (!container) return;
    const saved = captureHudUiState(container);
    const p = getSelectedPatient();
    if (!p) mobileUIState.drawerOpen = false;
    const model = buildHudPresentation(snapshot, gameState, p, isCompactViewport(), mobileUIState, tutorialState.active);
    if (model.compact && model.drawerActive) mobileUIState.moreMenuOpen = false;

    container.innerHTML = renderHudShell(model);
    restoreHudQueueState(container, saved);
    bindPatientWorkbenchDock(container,p);
    bindHudBedActions(container);
    restorePatientPaperHost(p || null);
    restoreHudPatientState(container, p);
    if (p && saved.folderFocusPatient === String(p.uid)) {
        container.querySelector('#patientFolderTabsHost [role="tab"][aria-selected="true"]')?.focus({preventScroll:true});
    }
    bindHudDrawerEvents(container, model);
    bindHudPatientActions(container, p, model.medication);
    bindHudSessionActions(container);

    mobileUIState.lastRenderedDrawerOpen = model.drawerActive;
    mobileUIState.lastRenderedPatientId = p ? p.uid : null;
    updateShiftRatingDisplay();
    renderNotifications();
    attachAbbrevTipListeners();
    renderActionFeedback(p);
    resetIdleActionHint();
    if (typeof audioEngine !== 'undefined' && typeof audioEngine.syncMusicState === 'function') {
        audioEngine.syncMusicState();
    }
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


// An idle nudge is presentation-only: never click a button, reveal a choice,
// advance game time or submit a command. Keep one cancellable timeout for both
// the six-second interval and the short pulse.
const IDLE_HINT_DELAY = 6000;
const IDLE_HINT_PULSE = 900;
const idleActionHint = {installed:false, timer:null, target:null};

function idleRequirementAction(p, requirements, access) {
    if (requirements.has(REQUIREMENT_CODE.diagnosis) || requirements.has(REQUIREMENT_CODE.correctDiagnosis))
        return p.carried ? null : 'btnDiag';
    if (requirements.has(REQUIREMENT_CODE.interview)) return 'btnInterview';
    if (requirements.has(REQUIREMENT_CODE.admission)) return 'btnTransfer';
    if (requirements.has(REQUIREMENT_CODE.initialMonitoring) && access.canOrderDevice) return 'btnDevice';
    if ([REQUIREMENT_CODE.reassessmentExam, REQUIREMENT_CODE.wardRenalReport,
        REQUIREMENT_CODE.wardAbgReport, REQUIREMENT_CODE.wardOtherReport].some(code => requirements.has(code)))
        return 'btnExam';
    return null;
}

function idlePatientReady(p, access = clinicalWorkflowView(p)) {
    return Boolean(p && !access.actionLocked &&
        (!clinicalActionBlock(p, 'physical') || !clinicalActionBlock(p, 'discharge')) &&
        !p.pending_exams?.length &&
        !p.exam_returning && !p.referral_returning && !p.options.exam.some(e => Number.isFinite(e.dueAt)));
}

function nextIdleClinicalAction(p, access = clinicalWorkflowView(p)) {
    if (!idlePatientReady(p, access)) return null;
    const opts = p.options || {};
    const navigation = medicationNavigation(p, access);
    const guidance = getPatientWorkflowGuidance(p, navigation, access);
    const consult = clinicalConsultView(p, gameState.department, access);
    const inWard = p.slotKey?.startsWith('wd-');
    const completed = access.completed || p.outcome === 'improved';
    const treatmentAction = () => {
        if (access.wardMedication) {
            if (access.wardRequirements.pending)
                return idleRequirementAction(p, access.wardRequirements, access);
            return access.canSubmitWard ? 'btnWardPlan' : null;
        }
        if (navigation.actionId === 'btnCareJump') {
            if (access.careRequirements.pending) return idleRequirementAction(p, access.careRequirements, access);
            if (access.careDeadlineRisk) return null;
            return access.canOpenCare ? navigation.actionId : null;
        }
        return navigation.actionId || null;
    };
    // In a critical episode, the available stabilization stage precedes
    // routine workup. These are module names, not the answers inside them.
    if (p.critical && !p.stabilized && !completed) {
        if (access.canOrderDevice && !p.devicesConfirmed && opts.device?.some(d => d.hint))
            return 'btnDevice';
        if (!p.carried && p.diagnosisCorrect !== true) return 'btnDiag';
        if (consult.allowed) return 'btnConsult';
        const action = treatmentAction();
        if (action) return action;
    }
    if (!p.hasSeenPhysicalExam) return 'btnPhysicalExam';
    if (guidance.steps.find(s => s.key === 'exam' && !s.done)) return 'btnExam';
    if (!p.carried && p.diagnosisCorrect !== true) return 'btnDiag';
    if (consult.allowed) return 'btnConsult';
    if (!completed) return treatmentAction();
    if (!p.surgeryResolved && surgeryPresentation(p).hasSurgicalIndication) {
        const surgery = clinicalSurgeryView(p, access);
        return surgery.allowed ? 'btnSurgery' : surgery.reason === 'needs_admission' ? 'btnTransfer' : null;
    }
    if (opts.reassessment && !opts.reassessment.fallback && !p.reassessment_result) {
        if (access.reassessmentRequirements.pending)
            return idleRequirementAction(p, access.reassessmentRequirements, access);
        return access.canSubmitReassessment ? 'btnReassessment' : null;
    }
    if (p.needsAdmission && !inWard) return 'btnTransfer';
    return inWard ? 'btnDischarge' : 'btnFinishDiagnosis';
}

function idleButtonUsable(button) {
    if (!button || button.disabled || button.dataset.softDisabled === 'true' ||
        button.getAttribute('aria-disabled') === 'true' ||
        (button.checkVisibility && !button.checkVisibility({visibilityProperty:true,opacityProperty:true}))) return false;
    const rect = button.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.top >= window.innerHeight ||
        rect.right <= 0 || rect.left >= window.innerWidth) return false;
    // Hidden behind a scrolled drawer/record or overlay is not a usable hint.
    const x = Math.max(0, Math.min(window.innerWidth - 1, (rect.left + rect.right) / 2));
    const y = Math.max(0, Math.min(window.innerHeight - 1, (rect.top + rect.bottom) / 2));
    const hit = document.elementFromPoint(x, y);
    return Boolean(hit && button.contains(hit));
}

function idleBedTarget() {
    // The actual rendered bed order is authoritative for navigation. Never
    // select empty beds, history cards or a patient waiting for an event.
    const candidates = [...document.querySelectorAll('button.slot-cell:not(.empty-slot)')].map(button => ({
        button, patient:getPatientBySlot(button.dataset.slot)
    })).filter(({button, patient}) => idlePatientReady(patient) && idleButtonUsable(button));
    return (candidates.find(({patient}) => patient.critical && !patient.stabilized) || candidates[0])?.button || null;
}

function idleHintTarget() {
    if (!idleActionHint.installed || gameState.screen !== 'game' || snapshot?.phase !== 'game' ||
        !gameState.settings?.hintsEnabled || busy || document.hidden || tutorialState.active ||
        snapshot?.tutorial || document.querySelector('.modal-backdrop,.abbrev-popover,.screen-exiting,#loadingOverlay.is-active,#loadingOverlay.is-fading') ||
        mobileUIState.moreMenuOpen) return null;
    const p = getSelectedPatient();
    if (!idlePatientReady(p) || (isCompactViewport() && !mobileUIState.drawerOpen)) return idleBedTarget();
    const id = nextIdleClinicalAction(p);
    if (id && clinicalButtonBlock(p, id)) return null;
    const button = id && document.getElementById(id);
    if(button && !button.disabled && patientDockView?.folded && button.closest('#patientWorkbench')){
        const handle=document.getElementById('patientWorkbenchHandle');
        return idleButtonUsable(handle)?handle:null;
    }
    return idleButtonUsable(button) ? button : null;
}

function clearIdleActionHint() {
    if (idleActionHint.timer !== null) clearTimeout(idleActionHint.timer);
    idleActionHint.timer = null;
    idleActionHint.target?.classList.remove('idle-action-nudge');
    idleActionHint.target = null;
}

function pulseIdleActionHint() {
    idleActionHint.timer = null;
    const button = idleHintTarget();
    if (!button) return;
    idleActionHint.target = button;
    // Six seconds of idle time outlasts the half-second entrance. Retire its
    // fill mode so the nudge owns the animation and cannot replay the entrance.
    button.closest('.action-buttons.actions-entering')?.classList.remove('actions-entering');
    button.classList.add('idle-action-nudge');
    idleActionHint.timer = setTimeout(() => {
        idleActionHint.timer = null;
        idleActionHint.target?.classList.remove('idle-action-nudge');
        idleActionHint.target = null;
        if (idleHintTarget()) idleActionHint.timer = setTimeout(pulseIdleActionHint, IDLE_HINT_DELAY - IDLE_HINT_PULSE);
    }, IDLE_HINT_PULSE);
}

function resetIdleActionHint() {
    if (!idleActionHint.installed) return;
    clearIdleActionHint();
    // Arm only for a real, usable clinical context. The target is recomputed
    // at expiry (e.g. affected by drawer animation), never captured in a timer.
    if (gameState.screen === 'game' && snapshot?.phase === 'game' &&
        gameState.settings?.hintsEnabled && !document.hidden && !tutorialState.active &&
        !snapshot?.tutorial && !busy && !document.querySelector('.modal-backdrop,.abbrev-popover') &&
        gameState.patients.some(p => p.status === 'active'))
        idleActionHint.timer = setTimeout(pulseIdleActionHint, IDLE_HINT_DELAY);
}

function installIdleActionHints() {
    if (idleActionHint.installed) return;
    idleActionHint.installed = true;
    // Capture rather than replacing any of the existing input handlers. Both
    // pointer and keyboard interaction cancel the visual immediately.
    for (const event of ['pointerdown','pointermove','keydown','click','wheel','touchstart','input','scroll'])
        document.addEventListener(event, resetIdleActionHint, {capture:true,passive:true});
    document.addEventListener('visibilitychange', resetIdleActionHint);
    window.addEventListener('pagehide', clearIdleActionHint);
    window.addEventListener('pageshow', resetIdleActionHint);
    window.addEventListener('resize', resetIdleActionHint);
}
