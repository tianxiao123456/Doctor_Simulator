// Bind only nodes belonging to this freshly rendered HUD. Plain action
// handlers remain the existing public clinical()/dispatch() APIs.
function bindHudBedActions(root) {
    root.querySelectorAll('.slot-cell').forEach(el => {
        el.addEventListener('click', () => {
            const key = el.dataset.slot;
            const pat = getPatientBySlot(key);
            if (pat) selectPatient(pat.uid, key);
        });
    });
}

function bindHudDrawerEvents(root, {compact,drawerActive,isFreshOpen}) {
    const find = id => root.querySelector('#' + id);
    const drawer = find('leftNarrative');
    const backdrop = find('drawerBackdrop');
    const bottomDock = find('hudBottomDock');
    if (backdrop) {
        backdrop.addEventListener('click', () => closeMobileDrawer(false));
    }
    const btnCloseDrawer = find('btnCloseDrawer');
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
}

function bindHudPatientActions(root, p, medication) {
    const find = id => root.querySelector('#' + id);
    if (p) {
        find('btnScaleReview')?.addEventListener('click', () => openScaleReview(p));
        find('btnExam').addEventListener('click', () => openExamModal(p.uid));
        find('btnDiag').addEventListener('click', () => openDiagnosisModal(p.uid));
        find('btnDrug').addEventListener('click', () => openDrugModal(p.uid));
        // Only the existing smart-wait action may advance time; another patient's event can come first.
        find('btnWardWait')?.addEventListener('click', event => {
            // A late click from the previous render must not become a global wait.
            if (!event.currentTarget.isConnected || !getSelectedPatient()?.options.wardPlan?.until) return;
            dispatch({kind:'standby_until_event'});
        });
        find('btnWardPlan')?.addEventListener('click', () => openWardPlanModal(p));
        find('btnDevice').addEventListener('click', () => openDeviceModal(p.uid));
        find('btnConsult').addEventListener('click', () => openConsultModal(p.uid));
        const btnSurgery = find('btnSurgery');
        if (btnSurgery) {
            btnSurgery.addEventListener('click', () => openSurgeryModal(p.uid));
        }
        find('btnInterview')?.addEventListener('click', () => clinical(p, 'interview'));
        find('btnCareJump')?.addEventListener('click', () => openCareReferralModal(p.uid));
        find('btnReassessment')?.addEventListener('click', () => openReassessmentModal(p.uid));
        find('btnInsight')?.addEventListener('click', () => clinical(p,'insight'));
        const btnFinishDiag = find('btnFinishDiagnosis');
        if (btnFinishDiag) {
            btnFinishDiag.addEventListener('click', () => clinical(p, 'discharge'));
        }
        const btnDischarge = find('btnDischarge');
        if (btnDischarge) {
            btnDischarge.addEventListener('click', () => clinical(p, 'discharge'));
        }
        find('btnTransfer').addEventListener('click', () => handleTransfer(p.uid));
        if (!p.hasSeenPhysicalExam && find('btnPhysicalExam')) {
            find('btnPhysicalExam').addEventListener('click', () => clinical(p, 'physical'));
        }
        find('medicationNextAction')?.addEventListener('click', () => {
            const target = find(medication.actionId);
            if (!target || target.disabled) return;
            if (medication.focusOnly) {
                target.scrollIntoView({behavior:'instant', block:'center', inline:'nearest'});
                target.focus({preventScroll:true});
            } else {
                target.click(); // Only modal openers are eligible; submitting remains a separate action.
            }
        });
        root.querySelectorAll('.workflow-pill[data-focus-action]').forEach(pill => {
            pill.addEventListener('click', () => {
                const targetId = pill.dataset.focusAction;
                const targetBtn = targetId ? find(targetId) : null;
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
}

function bindHudSessionActions(root) {
    const find = id => root.querySelector('#' + id);
    find('btnHudMsgbox')?.addEventListener('click', openMessageBoxModal);
    if (typeof updateMsgboxBadge === 'function') updateMsgboxBadge();
    find('btnHudSettings').addEventListener('click', () => openSettingsModal());
    find('btnDoctor').addEventListener('click', openDoctorModal);
    const btnHudMusic = find('btnHudMusic');
    if (btnHudMusic) {
        btnHudMusic.addEventListener('click', () => {
            const prefs = settingsFormValues();
            const current = normalizeVolumePercent(prefs.musicVolume, 70);
            const restored = normalizeVolumePercent(prefs.lastMusicVolume, 70) || 70;
            saveSettings(current > 0
                ? {musicVolume:0, music:false, lastMusicVolume:current}
                : {musicVolume:restored, music:true, lastMusicVolume:restored});
        });
    }
    const btnHudHelp = find('btnHudHelp');
    if (btnHudHelp) {
        btnHudHelp.addEventListener('click', () => openTutorialOverlay(0));
    }
    const btnMobileMore = find('btnMobileMore');
    if (btnMobileMore) {
        btnMobileMore.addEventListener('click', (event) => {
            event.stopPropagation();
            setMobileMoreMenuOpen(!mobileUIState.moreMenuOpen);
        });
    }
    find('btnWait').addEventListener('click', () => {
        setMobileMoreMenuOpen(false);
        dispatch({kind:'standby_until_event'});
    });
    find('btnMenuLeave').addEventListener('click', () => {
        setMobileMoreMenuOpen(false);
        showModal('离开值班', '返回主菜单后可以继续本班。提前离岗不计入进度，未结算的诊断奖励会取消；已入账余额不受影响。', [
            {label:'保存并返回主菜单', action: () => {
                closeModal();
                if (tutorialState.active) closeTutorialOverlay();
                transitionToScreen('menu','back');
            }},
            {label:'提前离岗', cls:'btn-danger', action: () => dispatch({kind:'finish'})},
            {label:'取消', cls:'btn-secondary', action:closeModal}
        ]);
    });
}
