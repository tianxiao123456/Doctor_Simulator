// Screen-specific renderers and shared transition lifecycle. Each route owns
// its own DOM interactions; navigation intent remains in the session controller.
const HOME_DUTY_TIPS = [
    '病房患者与急诊危重患者可直接预约手术；普通门诊需先收治入院再安排手术。',
    '门诊点击「结束诊断」不消耗班次时间，但未稳妥处置的患者可能在 5 分钟内病情恶化返院。',
    '术前准备期间危重倒计时继续；实际手术开始后才会暂停。两阶段都保留原床位，可翻阅完整病历。',
    '离院通知可以查看当班评分和总分变化。结束门诊诊断后还可查看诊断完整性明细。',
    '病历和检查报告中带虚线下划线的医学缩写（如 ECG、CT、BNP）均可点击查看中文释义。',
    '诊断出超出本科诊疗范围的疾病后，「会诊」按钮会自动点亮，请对口科室协助可稳妥得分。',
    '精神科：简单无危重，普通同时最多一名，困难同时最多两名，地狱不限；其余科室各难度均不限危重人数。',
    '开具检查时，可输入拼音首字母快速检索，也可按名称或英文缩写查找。',
    '预约手术前先确认患者是否有手术指征。无指征手术会扣分。',
    '同科续班时，符合交接条件的患者会继续未完成的术前准备或手术，不会在交班时提前结算。',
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

const screenTransitionState = {
    exitTimer: null,
    enterDirection: null,
    departmentGesture: null,
    tutorialOnStart: false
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

function renderHomeScreen(container, s) {
        gameState.choosingNext = false;
        const resumeHandoff = canResumeHandoff();
        const canContinue = resumeHandoff || canResumeActiveRun();
        const dataError = !gameState.caseDataLoaded;
        const stats = getHomeDashboardStats();
        const currentTip = HOME_DUTY_TIPS[homeTipIndex % HOME_DUTY_TIPS.length];
        const continueNote = dataError
            ? '病例数据不可用'
            : resumeHandoff
                ? `继续交班 · ${getDeptName(snapshot.department)} · 第 ${snapshot.level} 班`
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
            if (resumeHandoff) {
                transitionToScreen('handoff', 'forward', () => syncView(snapshot));
            } else if (canContinue) {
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
}

function renderDifficultyScreen(container, s) {
        container.innerHTML = `
  <div class="menu-screen sub-screen">
    <h2 class="screen-sticky-title">选择难度</h2>
    <div class="difficulty-grid">
      <button class="difficulty-btn ${gameState.difficulty==='easy'?'selected':''}" data-diff="easy">${pixel('sun')}简单<span class="diff-desc">精神科无危重 · 时间×0.8</span></button>
      <button class="difficulty-btn ${gameState.difficulty==='normal'?'selected':''}" data-diff="normal">${pixel('moon')}普通<span class="diff-desc">精神科同时最多一名危重 · 时间×1.0</span></button>
      <button class="difficulty-btn ${gameState.difficulty==='hard'?'selected':''}" data-diff="hard">${pixel('sun')}困难<span class="diff-desc">精神科同时最多两名危重 · 时间×1.1</span></button>
      <button class="difficulty-btn ${gameState.difficulty==='hell'?'selected':''}" data-diff="hell">${pixel('moon')}地狱<span class="diff-desc">危重人数不限 · 时间×1.25</span></button>
    </div>
    <div class="screen-footer-actions">
      <button class="btn-primary" id="btnDiffNext">${t('wizard.next')}</button>
      <button class="btn-secondary" id="btnDiffBack">${t('wizard.back')}</button>
    </div>
  </div>`;
        const options = container.querySelectorAll('[data-diff]');
        const selectDifficulty = value => {
            gameState.difficulty = value;
            options.forEach(btn => {
                const selected = btn.dataset.diff === value;
                btn.classList.toggle('selected', selected);
                btn.setAttribute('aria-pressed', String(selected));
            });
        };
        selectDifficulty(gameState.difficulty);
        options.forEach(btn => btn.addEventListener('click', () => selectDifficulty(btn.dataset.diff)));
        document.getElementById('btnDiffNext').addEventListener('click', () => {
            transitionToScreen('select_dept', 'forward');
        });
        document.getElementById('btnDiffBack').addEventListener('click', () => {
            transitionToScreen('menu', 'back');
        });
        applyStaggerEntrance(container, '.difficulty-btn', 4);
}

function renderDepartmentScreen(container, s) {
        if (DUTY_DEPARTMENT_LOCK) gameState.department = DUTY_DEPARTMENT_LOCK;
        let deptHtml = '';
        [...DEPARTMENTS].sort((a,b) => Number(b.id === "dept67") - Number(a.id === "dept67")).forEach(d => {
            const disabled = isDutyDepartmentOpen(d.id) ? '' : `disabled title="${t('menu.locked')}"`;
            const selected = gameState.department === d.id;
            deptHtml += `<button class="dept-cell ${d.id==='dept67'?'dept-glitch':''} ${selected?'selected':''}" data-dept="${d.id}" aria-pressed="${selected}" ${disabled}>${d.name}</button>`;
        });
        container.innerHTML = `
  <div class="menu-screen sub-screen">
    <h2 class="screen-sticky-title">${gameState.choosingNext ? '下一班 · ' : ''}选择科室</h2>
    <div class="dept-grid">${deptHtml}</div>
    <div class="screen-footer-actions">
      <button class="btn-primary" id="btnDeptNext">${t('wizard.next')}</button>
      <button class="btn-secondary" id="btnDeptBack">${t('wizard.back')}</button>
    </div>
  </div>`;
        const choices = container.querySelectorAll('[data-dept]:enabled');
        const active = () => gameState.screen === 'select_dept' && !screenTransitionState.exitTimer &&
            !document.getElementById('modalBackdrop');
        const advance = (event) => {
            if (!active() || !isDutyDepartmentOpen(gameState.department)) return;
            const compact = isCompactViewport();
            screenTransitionState.tutorialOnStart = compact && !gameState.choosingNext && !gameState.tutorialPromptSeen;
            // Only discard a rapid repeat tap at the same point on the incoming page,
            // not keyboard activation or the player's next deliberate, distinct tap.
            screenTransitionState.departmentGesture = compact && event.detail > 0
                ? {at:performance.now(), x:event.clientX, y:event.clientY} : null;
            if (!compact && !gameState.choosingNext && !gameState.tutorialPromptSeen) {
                promptFirstTimeTutorial();
                return;
            }
            transitionToScreen('briefing', 'forward');
        };
        choices.forEach(btn => btn.addEventListener('click', event => {
            if (!btn.isConnected || btn.disabled || !active() || !isDutyDepartmentOpen(btn.dataset.dept)) return;
            gameState.department = btn.dataset.dept;
            choices.forEach(b => {
                b.classList.toggle('selected', b === btn);
                b.setAttribute('aria-pressed', String(b === btn));
            });
            if (isCompactViewport()) advance(event);
        }));
        document.getElementById('btnDeptNext').addEventListener('click', advance);
        document.getElementById('btnDeptBack').addEventListener('click', () => {
            if (gameState.choosingNext) {
                gameState.choosingNext = false;
                syncView(snapshot);
                return transitionToScreen('handoff', 'back');
            }
            transitionToScreen('select_difficulty', 'back');
        });
        applyStaggerEntrance(container, '.dept-cell', DEPARTMENTS.length);
}

function renderBriefingScreen(container, s) {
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
      <button class="btn-primary" id="btnStartShift">${t('wizard.start')}</button>
      <button class="btn-secondary" id="btnBriefBack">${t('wizard.back')}</button>
    </div>
  </div>`;
        const gesture = screenTransitionState.departmentGesture;
        screenTransitionState.departmentGesture = null;
        if (gesture) {
            container.firstElementChild.addEventListener('click', event => {
                if (event.detail > 0 && performance.now() - gesture.at < 400 &&
                    Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) <= 12) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                }
            }, true);
        }
        container.querySelectorAll('[data-stage]:enabled').forEach(btn => btn.addEventListener('click', () => {
            // Keep the origin of this wizard. startShift checks adjacency at commit time.
            gameState.shiftNumber = Number(btn.dataset.stage);
            renderScreen();
            container.querySelector(`[data-stage="${gameState.shiftNumber}"]`).focus();
        }));
        document.getElementById('btnStartShift').addEventListener('click', () => {
            if (screenTransitionState.tutorialOnStart && !gameState.tutorialPromptSeen && !gameState.choosingNext) {
                promptFirstTimeTutorial({startOnDecline:true});
                return;
            }
            startShift();
        });
        document.getElementById('btnBriefBack').addEventListener('click', () => {
            transitionToScreen('select_dept', 'back');
        });
        applyStaggerEntrance(container, '.briefing-card, .screen-footer-actions', 2);
}

function renderHandoffScreen(container, s) {
        const score = gameState.score;
        const stars = snapshot.stars;
        const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);
        const endedEarly = !!gameState.endedEarly;
        const carried = gameState.patients.filter(p => p.carried).length;
        const totalPatients = gameState.patients.length;
        const newAdmits = totalPatients - carried;
        const critical = gameState.patients.filter(p => p.critical && p.status === 'active');
        const stabilized = critical.filter(p => p.stabilized).length;
        const criticalCount = critical.length - stabilized;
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
        const handoffTitle = endedEarly ? '提前离岗结算' : '交班统计';
        const earlyLeaveHtml = endedEarly
            ? '<p>本班未完成正常交班，不计入' + (isEndless ? '无尽进度。重试本班将开始新一轮连续值班，累计死亡清零；全局余额与最高已完成班次保留。' : '通关。不会解锁下一关，已获得的全局余额保留。') + '</p>'
            : '';
        const nextAction = endedEarly
            ? (isEndless ? '重试本班' : '重试本关')
            : (isEndless ? '进入下一班' : snapshot.level < 8 ? '进入下一关' : '返回主菜单');
        container.innerHTML = `
  <div class="menu-screen handoff-screen">
    <h2>${handoffTitle}</h2>
    ${earlyLeaveHtml}
    <div class="handoff-cards">
      <div class="handoff-card"><div class="num" style="color:var(--active-text);">${newAdmits}</div><div class="label">本班新接诊${carried ? ` · 另接班 ${carried} 人` : ''}</div></div>
      <div class="handoff-card"><div class="num" style="color:var(--danger);">${criticalCount}</div><div class="label">在床病危${stabilized ? ` · 另已稳定 ${stabilized} 人` : ''}</div></div>
      <div class="handoff-card"><div class="num" style="color:var(--warn);">${severeCount}</div><div class="label">在床病重</div></div>
      <div class="handoff-card"><div class="num" style="color:var(--ink);">${deathCount}</div><div class="label">死亡</div></div>
    </div>
    <div class="handoff-summary">
      <h3>班次结算</h3>
      <p class="coin-summary">${coinIcon()} 本班经济 <strong>${signedPoints(snapshot.doctor.net)}</strong> · 全局余额 <strong>${snapshot.coins}</strong></p>
      <p>总分：<strong>${score}</strong>（${getDifficultyName(gameState.difficulty)} × ${getDifficultyMultiplier(gameState.difficulty)}${gameState.usedHintsThisShift?' ×0.80 提示局':''}）</p>
      <div class="settle-stars">${starStr}</div>
      <p>${endedEarly ? '星级仅供参考，不计入晋级。未结算的诊断奖励不发放，已入账余额保留。' : starRule}</p>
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
      ${totalPatients > 0 ? `<button class="btn-secondary" id="btnShiftReview">本班复盘（${totalPatients}人）</button>` : ''}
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
            gameState.choosingNext = !endedEarly;
            gameState.shiftNumber = snapshot.level + (endedEarly ? 0 : 1);
            transitionToScreen('briefing');
        });
        document.getElementById('btnSettleMenu').addEventListener('click', () => {
            gameState.screen = 'menu';
            renderScreen();
        });
}

function renderFailureScreen(container, s) {
        const isEndless = gameState.mode === 'endless';
        container.innerHTML = `
  <div class="menu-screen">
    <h2>${isEndless ? '无尽挑战结束' : '闯关失败'}</h2>
    <div class="game-over-panel">
      <h2 style="color:var(--danger);">${snapshot.failureReason==='stress'?'压力达到 100，无法继续值班':isEndless?'累计危重死亡 ≥ 3':'本班危重死亡 ≥ 2'}</h2>
      <p>本班评分：${gameState.score}</p>
      <p class="coin-summary">${coinIcon()} 本班经济 <strong>${signedPoints(snapshot.doctor.net)}</strong> · 全局余额 <strong>${snapshot.coins}</strong></p>
      <p>${isEndless ? '重试本班将开始新一轮连续值班，累计死亡清零；全局余额与最高已完成班次保留。' : '可重新尝试本关'}</p>
    </div>
    <div class="menu-buttons handoff-actions">
      <button class="btn-primary" id="btnRetry">${isEndless ? '重试本班' : '重试本关'}</button>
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
}

const screenRenderers = Object.freeze({
    menu:renderHomeScreen, select_difficulty:renderDifficultyScreen,
    select_dept:renderDepartmentScreen, briefing:renderBriefingScreen,
    encyclopedia:renderEncyclopediaScreen, game:renderGameHUD,
    handoff:renderHandoffScreen, settle:renderHandoffScreen,
    campaign_fail:renderFailureScreen, shift_review:renderShiftReviewScreen
});

function renderScreen() {
    const container = document.getElementById('screenContainer');
    if (!container) return;
    const s = gameState.screen;
    if (s !== 'game') {
        resetMobileUIState();
        closeTutorialOverlay({endTutorial:false});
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
    if (Object.prototype.hasOwnProperty.call(screenRenderers,s)) {
        screenRenderers[s](container,s);
    }
    const step = ['select_difficulty','select_dept','briefing'].indexOf(s);
    if (step >= 0) {
        const steps = ['难度','科室','班次'].map((name,i) =>
            `<span class="${i===step?'now':i<step?'done':''}">${i<step?'✓':'0'+(i+1)} ${name}</span>`).join('');
        container.querySelector('.sub-screen').insertAdjacentHTML('afterbegin',`<div class="setup-steps">${steps}</div>`);
    }
    if (typeof resetIdleActionHint === 'function') resetIdleActionHint();
    applyScreenEnterAnimation(container);
    if (typeof audioEngine !== 'undefined' && typeof audioEngine.syncMusicState === 'function') {
        audioEngine.syncMusicState();
    }
    window.scrollTo(0, 0);
}
