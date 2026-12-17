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
            '若首次误选了错误术式，再次预约并做对手术将自动抵消此前失误扣分。',
            '病历和检查报告中带虚线下划线的医学缩写（如 ECG、CT、BNP）均可点击查看中文释义。',
            '诊断出超出本科诊疗范围的疾病后，「会诊」按钮会自动点亮，请对口科室协助可稳妥得分。',
            '危重患者若未及时稳定，死亡倒计时归零将直接导致死亡；白班与夜班危重节奏有所不同。',
            '在困难/地狱难度下，药房和仪器列表支持直接输入拼音首字母快速检索。',
            '已做对手术的患者按钮不会置灰，但若无指征再次重复预约手术将按过度医疗扣分。',
            '交班时刻仍有手术进行中的患者会在交班时自动提前结算，无需担心卡住班次。',
            '开启设置中的「提示」可标出正确诊断、用药、仪器与术式，适合熟悉临床流程，本班总分 ×0.55。',
            '图鉴会自动收录你在值班中遇到过的病例及其标准诊疗方案，随时可以回顾复盘。'
        ];

        let homeTipIndex = Math.floor(Math.random() * HOME_DUTY_TIPS.length);

        function getHomeDashboardStats() {
            const deptList = typeof DEPARTMENTS !== 'undefined' && Array.isArray(DEPARTMENTS) ? DEPARTMENTS : [];
            const deptCount = deptList.length || 16;
            let totalCases = 0;
            if (typeof window !== 'undefined' && window.CASES_DATA) {
                Object.values(window.CASES_DATA).forEach(list => {
                    if (Array.isArray(list)) totalCases += list.length;
                });
            }
            const unlocked = Array.isArray(gameState.unlockedLevels) && gameState.unlockedLevels.length
                ? gameState.unlockedLevels
                : ['L01'];
            let maxLevelNum = 1;
            unlocked.forEach(code => {
                const match = String(code).match(/(\d+)/);
                if (match) maxLevelNum = Math.max(maxLevelNum, parseInt(match[1], 10));
            });
            const levelLabel = 'L' + String(Math.min(8, Math.max(1, maxLevelNum))).padStart(2, '0');
            const totalStars = Object.values(gameState.levelStars || {}).reduce(
                (sum, val) => sum + (Number.isFinite(Number(val)) ? Math.max(0, Number(val)) : 0),
                0
            );
            const endlessBest = Math.max(0, Math.floor(Number(gameState.endlessBestShifts || 0)));
            const collectedCases = Object.keys(gameState.encyclopedia || {}).length;
            const collectionPct = totalCases > 0 ? Math.min(100, Math.round((collectedCases / totalCases) * 100)) : 0;
            return {
                deptCount,
                totalCases,
                levelLabel,
                totalStars,
                endlessBest,
                collectedCases,
                collectionPct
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

        const TUTORIAL_STEPS = [
            {
                id: 'header_notif',
                badge: '步骤 1 · 顶栏与班次',
                title: '值班时钟、班次与帮助入口',
                selector: '.game-header',
                mobileDrawer: 'close',
                centered: false,
                interactive: false,
                bodyHtml: `
                    <ul class="tutorial-bullet-list">
                        <li><strong>时钟与班次</strong>：白班 <code>08:00–17:00</code>、夜班 <code>17:00–次日 08:00</code>。到点仍有未稳定危重患者会自动进入加班。</li>
                        <li><strong>时间推进</strong>：查体、检查、诊断、治疗、手术准备和待命都会消耗对应时间，合理安排先后顺序很关键。</li>
                        <li><strong>随时重看</strong>：点击顶栏右侧 <code>?</code> 图标，或在「设置」中随时可再次打开本教程。</li>
                    </ul>`
            },
            {
                id: 'select_patient',
                badge: '步骤 2 · 实操选患者',
                title: '认识床位信号，亲手接诊第一位患者',
                selector: '.slot-cell:not(.empty-slot)',
                fallbackSelector: '.right-slots',
                mobileDrawer: 'close',
                centered: false,
                interactive: true,
                actionKey: 'select_patient',
                pointerLabel: '点这里接诊',
                taskPrompt: '点击高亮的患者床位卡片，打开其病历详情',
                bodyHtml: `
                    <ul class="tutorial-bullet-list">
                        <li><strong>分区职责</strong>：上方为门诊（夜班为急诊留观），下方为住院病房。</li>
                        <li><strong>严重度与徽章</strong>：底色 <strong>浅绿 → 黄 → 橙 → 红</strong> 表示病情递增；红框闪烁是危重倒计时，蓝标为<code>手术中</code>，红边为<code>恶化返院</code>。</li>
                    </ul>`
            },
            {
                id: 'physical_exam',
                badge: '步骤 3 · 实操查体',
                title: '阅读病历、点击缩写，并完成一次查体',
                selector: '#btnPhysicalExam',
                fallbackSelector: '#narrativeScroll',
                mobileDrawer: 'open',
                centered: false,
                interactive: true,
                actionKey: 'physical_exam',
                pointerLabel: '点这里查体',
                taskPrompt: '点击高亮的「查体（10分钟）」按钮获取体格检查线索',
                bodyHtml: `
                    <ul class="tutorial-bullet-list">
                        <li><strong>病历与进度条</strong>：先看病历与自述；按钮上方的<strong>诊疗进度条</strong>会实时标出当前待完成环节。</li>
                        <li><strong>医学缩写释义</strong>：病历与检查报告中带虚线的缩写（如 <code>ECG</code>、<code>CT</code>、<code>BNP</code>）均可点击查看中文解释。</li>
                    </ul>`
            },
            {
                id: 'swipe_notif',
                badge: '步骤 4 · 实操划走通知',
                title: '顶栏通知跳转与左/右划手势',
                selector: '.notification-card.notif-top-card',
                fallbackSelector: '.notification-band',
                mobileDrawer: 'close',
                centered: false,
                interactive: true,
                actionKey: 'swipe_notification',
                pointerLabel: '左 / 右划走',
                taskPrompt: '按住顶栏通知卡片，向左或向右划动将其隐去',
                bodyHtml: `
                    <ul class="tutorial-bullet-list">
                        <li><strong>通知类型</strong>：查体/检查回报、病情变化、手术结果、诊断结束与返院警示都会在顶栏弹出，点击可直达患者或查看明细。</li>
                        <li><strong>跟手划走</strong>：手机触控与桌面鼠标均可直接左划或右划隐去顶栏通知，未达阈值松手会像橡皮筋一样弹回。</li>
                    </ul>`
            },
            {
                id: 'order_exam',
                badge: '步骤 5 · 实操开检查',
                title: '开具辅助检查收集客观依据',
                selector: '#btnExam',
                fallbackSelector: '#patientActionButtons',
                mobileDrawer: 'open',
                centered: false,
                interactive: true,
                actionKey: 'exam_submitted',
                tempHintKind: 'exam',
                pointerLabel: '点这里开检查',
                taskPrompt: '点击高亮的「开具检查」，勾选一项或多项检查后点击「确认开具」（教学提示不扣分）',
                bodyHtml: `
                    <ul class="tutorial-bullet-list">
                        <li><strong>检查权重</strong>：辅助检查占单次诊断完整性 <strong>20 分</strong>，结果会补充在患者详情与完整病历中。</li>
                        <li><strong>教学辅助</strong>：本次实操打开检查窗后会临时标出推荐检查，且<strong>不会</strong>触发本班 ×0.55 提示局折算。</li>
                    </ul>`
            },
            {
                id: 'make_diagnosis',
                badge: '步骤 6 · 实操下诊断',
                title: '综合线索给出临床诊断',
                selector: '#btnDiag',
                fallbackSelector: '#patientActionButtons',
                mobileDrawer: 'open',
                centered: false,
                interactive: true,
                actionKey: 'diag_submitted',
                tempHintKind: 'diagnosis',
                pointerLabel: '点这里下诊断',
                taskPrompt: '点击高亮的「开具诊断」，选中诊断并点确认（教学提示不扣分）',
                bodyHtml: `
                    <ul class="tutorial-bullet-list">
                        <li><strong>诊断影响</strong>：确诊正确 <strong>+35</strong>，误诊 <strong>-25</strong>；若确诊为跨科疾病，旁边的<code>会诊</code>键会自动点亮。</li>
                        <li><strong>图鉴收录</strong>：给出诊断后该病例会自动收入「图鉴」，方便随时复盘标准诊疗方案。</li>
                    </ul>`
            },
            {
                id: 'core_treatment',
                badge: '步骤 7 · 治疗与进阶键',
                title: '用药、仪器、会诊与完整病历',
                selector: '#patientActionButtons',
                mobileDrawer: 'open',
                centered: false,
                interactive: false,
                bodyHtml: `
                    <ul class="tutorial-bullet-list">
                        <li><strong>用药 & 仪器</strong>：核心治疗占完整性最高权重（<strong>45 分</strong>）；困难/地狱难度下药房与设备科支持<strong>拼音首字母检索</strong>。</li>
                        <li><strong>会诊 & 完整病历</strong>：跨科病例确诊后点<code>会诊</code>选对口科室可稳妥加分；<code>查看完整病历</code>可随时查阅标准文书（手术中也可用）。</li>
                        <li><strong>收治入院/转床</strong>：危重或需住院患者请及时收入病房，避免门诊直接离院扣分或恶化返院。</li>
                    </ul>`
            },
            {
                id: 'surgery_exit',
                badge: '步骤 8 · 手术与离院',
                title: '预约手术、通栏离院键与 5 分钟返院',
                selector: '#patientActionButtons',
                mobileDrawer: 'open',
                centered: false,
                interactive: false,
                bodyHtml: `
                    <ul class="tutorial-bullet-list">
                        <li><strong>预约手术（3 选 1）</strong>：病房与急诊危重可直接预约，普通门诊需先收治入院。术中保床停表；选错可重约补救抵消 <strong>-60</strong>，做对后再重复预约扣 <strong>-30</strong>。</li>
                        <li><strong>通栏离院键</strong>：门诊点<code>结束诊断</code>（不耗时，实时打完整性分）；病房点<code>办理出院</code>。</li>
                        <li><strong>5 分钟返院监测</strong>：未稳妥处置离院的患者可能在 5 分钟内病情恶化返院并额外扣分。</li>
                    </ul>`
            },
            {
                id: 'bottom_dock',
                badge: '步骤 9 · 评分条与待命',
                title: '当班评分条与时间推进控制',
                selector: '#hudBottomDock',
                mobileDrawer: 'close',
                centered: false,
                interactive: false,
                bodyHtml: `
                    <ul class="tutorial-bullet-list">
                        <li><strong>当班评分条（+100 ~ -100）</strong>：实时反映在院患者负荷、误诊误治、危重稳定与完整接诊表现，指针越靠左越稳健。</li>
                        <li><strong>待命与离岗</strong>：等待检查回报或术后回床时可用「待命 15 / 30 分钟」推进时间，也可提前「离开」交班。</li>
                        <li><strong>移动端收纳</strong>：手机与 iPad 竖屏下收在右下角 <code>⋯</code> 按钮中，展开患者详情时底栏自动隐去不遮挡离院键。</li>
                    </ul>`
            },
            {
                id: 'scoring_hints',
                badge: '步骤 10 · 得分标准与全流程提示',
                title: '得分规则、星级门槛与提示开关',
                selector: null,
                mobileDrawer: 'close',
                centered: true,
                interactive: false,
                isScoringSummary: true,
                bodyHtml: ''
            }
        ];

        const tutorialState = {
            active: false,
            stepIndex: 0,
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
            if (!step || !step.tempHintKind) return false;
            return !kind || step.tempHintKind === kind;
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

            if ((actionKey === 'exam_modal_open' && step.actionKey === 'exam_submitted') ||
                (actionKey === 'diag_modal_open' && step.actionKey === 'diag_submitted')) {
                setTutorialLayerSuspended(true);
                return;
            }

            if (step.interactive && step.actionKey === actionKey) {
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

        function getPatientWorkflowGuidance(p) {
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

            const recExamIds = typeof getRecommendedExamIdsForHint === 'function'
                ? getRecommendedExamIdsForHint(caseData)
                : [];
            const matchedRecCount = recExamIds.filter(id => (p.examsDone || []).some(e => e.id === id)).length;
            const examDone = hintsOn
                ? (recExamIds.length === 0 || matchedRecCount >= recExamIds.length)
                : ((p.examsDone || []).length > 0);

            const diagDone = hintsOn
                ? (p.diagnosisCorrect === true)
                : Boolean(p.diagnosisId);

            const correctDrugIds = caseData.correctDrugIds || [];
            const correctDeviceIds = caseData.correctDeviceIds || [];
            const deferred = typeof isDeferredCareCase === 'function' && isDeferredCareCase(caseData);
            const surgeryPlan = typeof getSurgeryChoicesForCase === 'function'
                ? getSurgeryChoicesForCase(caseData)
                : { hasSurgicalIndication: false };
            const treatmentResolved = GameScoring.isTreatmentResolved(p);
            const treatDone = hintsOn
                ? (treatmentResolved || (correctDrugIds.length === 0 && correctDeviceIds.length === 0 && !deferred))
                : (treatmentResolved || Boolean(p.drugsConfirmed && p.devicesConfirmed));

            let treatBtnId = 'btnDrug';
            if (hintsOn) {
                if (correctDrugIds.length > 0 && !p.drugsConfirmed) treatBtnId = 'btnDrug';
                else if (correctDeviceIds.length > 0 && !p.devicesConfirmed) treatBtnId = 'btnDevice';
                else if (correctDrugIds.length === 0 && correctDeviceIds.length > 0) treatBtnId = 'btnDevice';
            } else if (p.drugsConfirmed && !p.devicesConfirmed) {
                treatBtnId = 'btnDevice';
            }

            const steps = [
                { key: 'physical', label: '查体', actionId: 'btnPhysicalExam', done: Boolean(p.hasSeenPhysicalExam) },
                {
                    key: 'exam',
                    label: hintsOn && recExamIds.length > 0 ? `检查 ${matchedRecCount}/${recExamIds.length}` : '检查',
                    actionId: 'btnExam',
                    done: examDone
                },
                { key: 'diag', label: '诊断', actionId: 'btnDiag', done: diagDone },
                { key: 'treat', label: '治疗', actionId: treatBtnId, done: treatDone }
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
                const firstActionable = pendingSteps.find(s => !(s.actionId === 'btnConsult' && !needsConsultNoSpoiler)) || pendingSteps[0];
                primaryActionId = firstActionable.actionId;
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

            const recExamIds = typeof getRecommendedExamIdsForHint === 'function'
                ? getRecommendedExamIdsForHint(caseData)
                : [];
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
            if (GameScoring.isTreatmentResolved(p)) {
                tags.push('治疗已完成');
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

            const surgeryPlan = typeof getSurgeryChoicesForCase === 'function'
                ? getSurgeryChoicesForCase(caseData)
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
                return `<button type="button" class="workflow-pill ${cls}" data-focus-action="${escapeHtml(step.actionId)}" title="${step.done ? '已完成' : '待完成：点击定位按钮'}">
                    <span class="workflow-pill-icon" aria-hidden="true">${step.done ? '✓' : '•'}</span>
                    <span>${escapeHtml(step.label)}</span>
                </button>`;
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
                    const step = TUTORIAL_STEPS[tutorialState.stepIndex];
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
                        <div class="tutorial-score-row"><span>诊断正确 / 错误</span><span class="tutorial-score-val"><span class="score-pos">+35</span> / <span class="score-neg">-25</span></span></div>
                        <div class="tutorial-score-row"><span>治疗正确 / 错误</span><span class="tutorial-score-val"><span class="score-pos">+40</span> / <span class="score-neg">-35</span></span></div>
                        <div class="tutorial-score-row"><span>危重稳定 / 跨科会诊</span><span class="tutorial-score-val"><span class="score-pos">+60</span> / <span class="score-pos">+25</span></span></div>
                        <div class="tutorial-score-row"><span>手术正确 / 选错 / 重复</span><span class="tutorial-score-val"><span class="score-pos">+50</span> / <span class="score-neg">-60</span> / <span class="score-neg">-30</span></span></div>
                        <div class="tutorial-score-note">首次手术选错后，再次做对可自动抵消此前 -60 扣分。</div>
                    </div>
                    <div class="tutorial-score-card">
                        <h4>诊断完整性 & 风险扣分</h4>
                        <div class="tutorial-score-row"><span>完整性权重（100分）</span><span class="tutorial-score-val">治45 · 诊25 · 检20 · 查10</span></div>
                        <div class="tutorial-score-row"><span>恶化返院 / 不稳定出院</span><span class="tutorial-score-val"><span class="score-neg">-50</span> / <span class="score-neg">-30</span></span></div>
                        <div class="tutorial-score-row"><span>危重死亡（基础扣分）</span><span class="tutorial-score-val"><span class="score-neg">-120</span></span></div>
                        <div class="tutorial-score-row"><span>失败红线</span><span class="tutorial-score-val">闯关单班死 ≥ 2 · 无尽 ≥ 3</span></div>
                        <div class="tutorial-score-note">难度倍率：简单×0.8 · 普通×1.0 · 困难×1.1 · 地狱×1.25；星级：简单 400/700/900 · 其余 500/700/900。</div>
                    </div>
                </div>
                <div class="tutorial-hints-callout">
                    <div class="tutorial-hints-copy">
                        <div class="tutorial-hints-title">新手强烈推荐：开启全流程「提示」辅助</div>
                        <div class="tutorial-hints-desc">在<strong>「设置 → 提示」</strong>中随时可开启或关闭；开启后详情页会展示<strong>临床提示摘要</strong>，并自动标出且置顶推荐检查、诊断、药物、仪器、会诊科室与手术指征（本班总分 ×0.55）。</div>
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
                let p = getSelectedPatient();
                if (!p) {
                    p = gameState.patients.find(item => item.status === 'active' && item.slotKey) || null;
                    if (p) {
                        gameState.selectedPatientId = p.uid;
                    }
                }
                if (p && isCompactViewport()) {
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
            const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
            if (!popover) return;

            clearTutorialTargetHighlight();
            const targetEl = resolveTutorialTargetElement(step);
            if (targetEl && typeof targetEl.scrollIntoView === 'function') {
                const scrollParent = typeof targetEl.closest === 'function' ? targetEl.closest('#narrativeScroll') : null;
                if (scrollParent && typeof scrollParent.getBoundingClientRect === 'function' && typeof targetEl.getBoundingClientRect === 'function') {
                    const pRect = scrollParent.getBoundingClientRect();
                    const tRect = targetEl.getBoundingClientRect();
                    if (tRect.top < pRect.top + 8 || tRect.bottom > pRect.bottom - 8) {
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
                    const bottom = Math.min(vh - 4, raw.bottom + pad);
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

            const useHolePunch = Boolean(rect && step.interactive);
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
                    maskBottom.style.height = Math.max(0, vh - rect.bottom) + 'px';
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

            const popRect = popover.getBoundingClientRect();
            const margin = 12;
            const popW = Math.min(popRect.width || 378, vw - margin * 2);
            const popH = Math.min(popRect.height || 260, vh - margin * 2);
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
            } else if (spaceRight >= popW + 10 && vw >= 900) {
                left = rect.right + margin;
                top = Math.max(margin, Math.min(vh - popH - margin, rect.top));
            } else if (spaceLeft >= popW + 10 && vw >= 900) {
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
            const step = TUTORIAL_STEPS[idx];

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
            const taskBannerHtml = step.interactive
                ? `<div class="tutorial-task-pill ${alreadyDone ? 'is-done' : 'is-pending'}" id="tutorialTaskPill">${alreadyDone ? '✓ 本步实操已完成，可点「下一步」继续' : '待完成：' + escapeHtml(step.taskPrompt)}</div>`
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
                <div class="tutorial-popover ${step.centered ? 'is-centered' : ''} ${step.isScoringSummary ? 'is-scoring-card' : ''}">
                    <div class="tutorial-progress-bar"><span style="width:${progressPct}%"></span></div>
                    <div class="tutorial-popover-head">
                        <span class="tutorial-step-badge">${escapeHtml(step.badge)}</span>
                        <div class="tutorial-head-right">
                            ${!isLast ? '<button type="button" class="tutorial-jump-score" id="btnTutorialJumpScore">得分标准</button>' : ''}
                            <span class="tutorial-step-count">${idx + 1} / ${total}</span>
                        </div>
                    </div>
                    <h3 class="tutorial-popover-title">${escapeHtml(step.title)}</h3>
                    ${taskBannerHtml}
                    <div class="tutorial-popover-body">${bodyContent}</div>
                    <div class="tutorial-popover-actions">
                        <button type="button" class="btn-ghost tutorial-skip-btn" id="btnTutorialSkip">跳过教程</button>
                        <div class="tutorial-nav-group">
                            ${!isFirst ? '<button type="button" class="btn-secondary tutorial-nav-btn" id="btnTutorialPrev">上一步</button>' : ''}
                            <button type="button" class="btn-primary tutorial-nav-btn" id="btnTutorialNext">${isLast ? '完成并开始值班' : (step.interactive && !alreadyDone ? '跳过此步' : '下一步')}</button>
                        </div>
                    </div>
                </div>`;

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
                    if (enabled && gameState.screen === 'game') {
                        gameState.usedHintsThisShift = true;
                        gameState.runFlags.usedHints = true;
                    }
                    saveGame();
                    if (gameState.screen === 'game') renderGameHUD();
                });
            }

            const doPosition = () => positionTutorialElements(step, layer);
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
                const step = TUTORIAL_STEPS[tutorialState.stepIndex];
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
                        即将前往 <strong>${escapeHtml(getDeptName(gameState.department))}</strong> 值班。是否先开启 1 分钟<strong>实战聚光灯新手教程</strong>？
                    </p>
                    <div class="tutorial-prompt-highlights">
                        <span>界面各模块分布与用途</span>
                        <span>检查 / 诊断 / 用药 / 手术流程</span>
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
                saveGame();
                closeModal();
                transitionToScreen('briefing', 'forward');
            };
            document.getElementById('modalClose')?.addEventListener('click', finishWithoutTutorial);
            document.getElementById('btnTutorialDecline')?.addEventListener('click', finishWithoutTutorial);
            document.getElementById('btnTutorialAccept')?.addEventListener('click', () => {
                gameState.tutorialPromptSeen = true;
                saveGame();
                closeModal();
                transitionToScreen(null, 'enter_game', () => startShift({ openTutorial: true }));
            });
        }

        function launchTutorialFromSettings() {
            closeModal();
            if (gameState.screen === 'game') {
                openTutorialOverlay(0);
                return;
            }
            if (!gameState.caseDataLoaded) {
                showModal('无法启动教程', '病例数据尚未加载成功，请检查数据文件后重试。', [{ label: '知道了', action: closeModal }]);
                return;
            }
            transitionToScreen(null, 'enter_game', () => {
                gameState.mode = gameState.mode || 'campaign';
                gameState.difficulty = gameState.difficulty || 'normal';
                gameState.department = gameState.department || 'nephrology';
                gameState.shiftNumber = gameState.shiftNumber || 1;
                gameState.tutorialPromptSeen = true;
                startShift({ openTutorial: true });
            });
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

        function attachDrawerDragGesture(drawer, backdrop, scrollEl, bottomDock) {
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
                if (event.target && typeof event.target.closest === 'function') {
                    if (event.target.closest('.action-buttons') || event.target.closest('button')) return;
                    const inHeader = !!event.target.closest('.drawer-chrome');
                    if (!inHeader && scrollEl && scrollEl.scrollTop > 2) return;
                }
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
                if (dy < 0 && (!event.target || !event.target.closest || !event.target.closest('.drawer-chrome'))) {
                    if (scrollEl && scrollEl.scrollTop >= 0 && !drawer.hasAttribute('data-swiping')) {
                        tracking = false;
                        return;
                    }
                }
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
            if (s === 'menu') {
                const hasActiveRun = !!gameState.activeRunSnapshot;
                const canContinue = hasActiveRun && gameState.caseDataLoaded;
                const dataError = !gameState.caseDataLoaded;
                const stats = getHomeDashboardStats();
                const currentTip = HOME_DUTY_TIPS[homeTipIndex % HOME_DUTY_TIPS.length];
                const continueNote = dataError
                    ? '病例数据不可用'
                    : hasActiveRun
                        ? formatActiveRunSummary(gameState.activeRunSnapshot)
                        : '没有进行中的班次';
                const statusBadgeText = dataError ? '数据异常' : (hasActiveRun ? '值班进行中' : '值班就绪');
                const statusBadgeClass = dataError ? 'status-error' : (hasActiveRun ? 'status-active' : 'status-ready');
                const caseScaleText = stats.totalCases > 0
                    ? `${stats.deptCount} 科 · ${stats.totalCases} 例`
                    : `${stats.deptCount} 个科室`;

                container.innerHTML = `
          <div class="menu-screen home-menu-screen">
            <div class="home-menu-main">
              <header class="home-hero-card">
                <div class="home-hero-brand">
                  <div class="home-emblem" aria-hidden="true">
                    <svg viewBox="0 0 40 40" width="32" height="32" fill="none">
                      <rect x="16" y="7" width="8" height="26" rx="2.5" fill="currentColor"></rect>
                      <rect x="7" y="16" width="26" height="8" rx="2.5" fill="currentColor"></rect>
                      <circle cx="20" cy="20" r="18" stroke="currentColor" stroke-width="1.6" stroke-opacity="0.28"></circle>
                    </svg>
                  </div>
                  <div class="home-hero-copy">
                    <div class="home-kicker">ON-CALL CLINICAL SIMULATOR</div>
                    <h1>值班医生模拟器</h1>
                    <div class="subtitle">问诊 · 查体 · 辅检 · 手术 · 守好你的每一班值守</div>
                  </div>
                </div>
                <div class="home-ecg-monitor ${dataError ? 'is-error' : ''}" aria-hidden="true">
                  <div class="home-ecg-head">
                    <span class="home-ecg-status"><span class="home-ecg-dot"></span>${statusBadgeText}</span>
                    <span class="home-ecg-hr">${dataError ? 'ERR' : 'HR 72'}<small>${dataError ? '' : ' bpm'}</small></span>
                  </div>
                  <div class="home-ecg-wave-wrap">
                    <svg class="home-ecg-svg" viewBox="0 0 260 46" preserveAspectRatio="none">
                      <path class="home-ecg-grid-line" d="M0 23 H260"></path>
                      <path class="home-ecg-track" d="M0 26 L36 26 L44 26 L49 18 L54 26 L62 26 L66 30 L72 6 L78 39 L84 23 L90 26 L104 26 L112 20 L120 26 L160 26 L168 26 L173 19 L178 26 L186 26 L190 30 L196 7 L202 38 L208 23 L214 26 L228 26 L236 20 L244 26 L260 26"></path>
                      <path class="home-ecg-pulse" d="M0 26 L36 26 L44 26 L49 18 L54 26 L62 26 L66 30 L72 6 L78 39 L84 23 L90 26 L104 26 L112 20 L120 26 L160 26 L168 26 L173 19 L178 26 L186 26 L190 30 L196 7 L202 38 L208 23 L214 26 L228 26 L236 20 L244 26 L260 26"></path>
                    </svg>
                  </div>
                </div>
              </header>

              ${dataError ? '<div class="menu-error home-data-error" role="alert">病例数据加载失败，请确认 data/cases.js 与 index.html 在同一目录。</div>' : ''}

              <div class="home-bento-grid">
                <section class="home-card home-panel-actions" aria-label="值班入口">
                  <div class="home-card-header">
                    <span class="home-card-title">值班入口</span>
                    <span class="home-status-pill ${statusBadgeClass}">${statusBadgeText}</span>
                  </div>
                  <div class="menu-buttons">
                    <div class="menu-entry">
                      <button class="btn-primary home-action-btn" id="btnCampaign" ${dataError ? 'disabled' : ''}>
                        <span class="home-btn-icon" aria-hidden="true">
                          <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M4 17V4"></path>
                            <path d="M4 4h10l-2 4 2 4H4"></path>
                          </svg>
                        </span>
                        <span class="home-btn-label">闯关模式</span>
                        <span class="home-btn-chevron" aria-hidden="true">›</span>
                      </button>
                    </div>
                    <div class="menu-entry">
                      <button class="btn-primary home-action-btn" id="btnEndless" ${dataError ? 'disabled' : ''}>
                        <span class="home-btn-icon" aria-hidden="true">
                          <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M7.2 13.5c-2 0-3.7-1.6-3.7-3.5s1.7-3.5 3.7-3.5c2.2 0 3.3 2 5.6 5 1 1.3 2 2 3.5 2 1.8 0 3.2-1.5 3.2-3.5s-1.4-3.5-3.2-3.5c-1.5 0-2.5.7-3.5 2"></path>
                          </svg>
                        </span>
                        <span class="home-btn-label">无尽模式</span>
                        <span class="home-btn-chevron" aria-hidden="true">›</span>
                      </button>
                    </div>
                    <div class="menu-entry">
                      <button class="btn-secondary home-action-btn ${canContinue ? 'home-btn-continue-ready' : ''}" id="btnContinue" ${canContinue ? '' : 'disabled'}>
                        <span class="home-btn-icon" aria-hidden="true">
                          <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <polygon points="7 5 15 10 7 15 7 5"></polygon>
                          </svg>
                        </span>
                        <span class="home-btn-copy">
                          <span class="home-btn-label">继续游戏</span>
                          <span class="home-btn-sub ${canContinue ? 'has-run' : ''}">${escapeHtml(continueNote)}</span>
                        </span>
                        <span class="home-btn-chevron" aria-hidden="true">›</span>
                      </button>
                    </div>
                    <div class="menu-entry">
                      <button class="btn-secondary home-action-btn" id="btnEncyclopedia">
                        <span class="home-btn-icon" aria-hidden="true">
                          <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H16v15H6.5A2.5 2.5 0 0 0 4 19.5v-15Z"></path>
                            <path d="M8 6.5h4.5M8 10h4.5"></path>
                          </svg>
                        </span>
                        <span class="home-btn-label">图鉴</span>
                        <span class="home-btn-chevron" aria-hidden="true">›</span>
                      </button>
                    </div>
                    <div class="menu-entry">
                      <button class="btn-secondary home-action-btn" id="btnSettings">
                        <span class="home-btn-icon" aria-hidden="true">
                          <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="10" cy="10" r="2.8"></circle>
                            <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4"></path>
                          </svg>
                        </span>
                        <span class="home-btn-label">设置</span>
                        <span class="home-btn-chevron" aria-hidden="true">›</span>
                      </button>
                    </div>
                  </div>
                </section>

                <div class="home-side-column">
                  <section class="home-card home-panel-career" aria-label="医生值班履历">
                    <div class="home-card-header">
                      <span class="home-card-title">值班履历</span>
                      <span class="home-card-meta">本地档案实时同步</span>
                    </div>
                    <div class="home-stats-grid">
                      <div class="home-stat-tile">
                        <div class="home-stat-label">闯关进度</div>
                        <div class="home-stat-value">${stats.levelLabel} <small>/ 8</small></div>
                        <div class="home-stat-sub home-stat-stars">★ ${stats.totalStars} / 24</div>
                      </div>
                      <div class="home-stat-tile">
                        <div class="home-stat-label">无尽最高</div>
                        <div class="home-stat-value">${stats.endlessBest} <small>班</small></div>
                        <div class="home-stat-sub">跨科室连续值守</div>
                      </div>
                      <div class="home-stat-tile">
                        <div class="home-stat-label">图鉴收录</div>
                        <div class="home-stat-value">${stats.collectedCases} <small>/ ${stats.totalCases || '—'}</small></div>
                        <div class="home-stat-progress" aria-hidden="true"><span style="width:${stats.collectionPct}%"></span></div>
                      </div>
                      <div class="home-stat-tile">
                        <div class="home-stat-label">病例库规模</div>
                        <div class="home-stat-value home-stat-value-compact">${caseScaleText}</div>
                        <div class="home-stat-sub">覆盖白班 / 夜班场景</div>
                      </div>
                    </div>
                  </section>

                  <section class="home-card home-panel-brief" aria-label="临床速览与值班贴士">
                    <div class="home-card-header">
                      <span class="home-card-title">临床速览 · 值班贴士</span>
                      <button class="home-tip-refresh" id="btnRefreshHomeTip" type="button" aria-label="切换下一条值班贴士">
                        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.7"></path>
                          <path d="M13.5 2.5v3h-3"></path>
                        </svg>
                        <span>换一条</span>
                      </button>
                    </div>
                    <div class="home-capability-pills">
                      <span class="home-cap-pill">门诊 / 急诊</span>
                      <span class="home-cap-pill">住院病房</span>
                      <span class="home-cap-pill">预约手术</span>
                      <span class="home-cap-pill">多科会诊</span>
                    </div>
                    <div class="home-tip-box">
                      <span class="home-tip-badge">TIP</span>
                      <p class="home-tip-text" id="homeTipText">${escapeHtml(currentTip)}</p>
                    </div>
                  </section>
                </div>
              </div>
            </div>
            <footer class="menu-github-footer">
              <a class="github-repo-link" id="githubRepoLink" href="https://github.com/tianxiao123456/Doctor_Simulator" target="_blank" rel="noopener noreferrer" aria-label="前往 GitHub 查看本项目仓库">
                <svg class="github-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor">
                  <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/>
                </svg>
                <span>项目仓库 · GitHub</span>
              </a>
            </footer>
          </div>`;
                if (!dataError) {
                    document.getElementById('btnCampaign').addEventListener('click', () => {
                        transitionToScreen('select_difficulty', 'forward', () => {
                            gameState.mode = 'campaign';
                            gameState.shiftNumber = 1;
                        });
                    });
                    document.getElementById('btnEndless').addEventListener('click', () => {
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
                const homeMain = container.querySelector('.home-menu-main');
                if (homeMain) {
                    applyStaggerEntrance(homeMain, '.home-hero-card, .home-card', 4);
                }
            } else if (s === 'select_difficulty') {
                container.innerHTML = `
          <div class="menu-screen sub-screen">
            <h2 class="screen-sticky-title">选择难度</h2>
            <div class="difficulty-grid">
              <button class="difficulty-btn ${gameState.difficulty==='easy'?'selected':''}" data-diff="easy">简单<span class="diff-desc">教程友好 · 时间×0.8</span></button>
              <button class="difficulty-btn ${gameState.difficulty==='normal'?'selected':''}" data-diff="normal">普通<span class="diff-desc">标准体验 · 时间×1.0</span></button>
              <button class="difficulty-btn ${gameState.difficulty==='hard'?'selected':''}" data-diff="hard">困难<span class="diff-desc">检索压力 · 时间×1.1</span></button>
              <button class="difficulty-btn ${gameState.difficulty==='hell'?'selected':''}" data-diff="hell">地狱<span class="diff-desc">双危重 · 时间×1.25</span></button>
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
                let deptHtml = '';
                DEPARTMENTS.forEach(d => {
                    deptHtml += `<button class="dept-cell ${gameState.department===d.id?'selected':''}" data-dept="${d.id}">${d.name}</button>`;
                });
                container.innerHTML = `
          <div class="menu-screen sub-screen">
            <h2 class="screen-sticky-title">选择科室</h2>
            <div class="dept-grid">${deptHtml}</div>
            <div class="screen-footer-actions">
              <button class="btn-primary" id="btnDeptNext">下一步</button>
              <button class="btn-secondary" id="btnDeptBack">返回</button>
            </div>
          </div>`;
                document.querySelectorAll('[data-dept]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        gameState.department = btn.dataset.dept;
                        document.querySelectorAll('[data-dept]').forEach(b => b.classList.remove(
                            'selected'));
                        btn.classList.add('selected');
                    });
                });
                document.getElementById('btnDeptNext').addEventListener('click', () => {
                    if (!gameState.tutorialPromptSeen) {
                        promptFirstTimeTutorial();
                        return;
                    }
                    transitionToScreen('briefing', 'forward');
                });
                document.getElementById('btnDeptBack').addEventListener('click', () => {
                    transitionToScreen('select_difficulty', 'back');
                });
                applyStaggerEntrance(container, '.dept-cell', 16);
            } else if (s === 'briefing') {
                const shift = gameState.shiftNumber % 2 === 1 ? 'day' : 'night';
                gameState.shiftType = shift;
                const range = getShiftRange(shift);
                const shiftLabel = shift === 'day' ? '白班 08:00–17:00' : '夜班 17:00–次日 08:00';
                container.innerHTML = `
          <div class="menu-screen sub-screen">
            <h2 class="screen-sticky-title">班次确认</h2>
            <div class="briefing-card">
              <p>科室：<strong>${getDeptName(gameState.department)}</strong></p>
              <p>难度：<strong>${getDifficultyName(gameState.difficulty)}</strong></p>
              <p>班种：<strong>${shiftLabel}</strong></p>
              <p>模式：<strong>${gameState.mode === 'campaign' ? '闯关' : '无尽'} · 第${gameState.shiftNumber}班</strong></p>
            </div>
            <div class="screen-footer-actions">
              <button class="btn-primary" id="btnStartShift">开始值班</button>
              <button class="btn-secondary" id="btnBriefBack">返回</button>
            </div>
          </div>`;
                document.getElementById('btnStartShift').addEventListener('click', () => {
                    transitionToScreen(null, 'enter_game', () => startShift());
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
                const stars = getStarRating(score);
                const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);
                const endedEarly = !!gameState.endedEarly;
                const earlyCampaignSettlement = endedEarly && gameState.mode === 'campaign';
                const newAdmits = gameState.patients.length;
                const criticalCount = gameState.patients.filter(p => p.critical && p.status === 'active').length;
                const severeCount = gameState.patients.filter(p => p.severityTier >= 4 && !p.critical && p.status ===
                    'active').length;
                const deathCount = gameState.deaths;
                const tipsHtml = gameState.handoffTips.map(t => `<li>${t}</li>`).join('');
                let unlockText = '';
                if (gameState.mode === 'campaign' && !endedEarly) {
                    const nextLevel = 'L' + String(gameState.shiftNumber + 1).padStart(2, '0');
                    if (gameState.shiftNumber < 8) {
                        unlockText = `通关可解锁下一关 ${nextLevel}`;
                    } else {
                        unlockText = '已完成全部关卡！';
                    }
                }
                const unlockHtml = unlockText ? `<p>${unlockText}</p>` : '';
                const handoffTitle = earlyCampaignSettlement ? '提前离岗结算' : '交班统计';
                const earlyLeaveHtml = earlyCampaignSettlement ?
                    '<p>未到达交班时刻，本班不计入通关。</p>' : '';
                const nextAction = earlyCampaignSettlement ? '重试本关' : gameState.mode === 'campaign' ?
                    (gameState.shiftNumber < 8 ? '进入下一关' : '返回主菜单') :
                    (gameState.criticalDeaths < 3 ? '继续下一班' : '结束');
                container.innerHTML = `
          <div class="menu-screen handoff-screen">
            <h2>${handoffTitle}</h2>
            ${earlyLeaveHtml}
            <div class="handoff-cards">
              <div class="handoff-card"><div class="num" style="color:var(--active-text);">${newAdmits}</div><div class="label">新入院</div></div>
              <div class="handoff-card"><div class="num" style="color:var(--danger);">${criticalCount}</div><div class="label">病危</div></div>
              <div class="handoff-card"><div class="num" style="color:var(--warn);">${severeCount}</div><div class="label">病重</div></div>
              <div class="handoff-card"><div class="num" style="color:var(--ink);">${deathCount}</div><div class="label">死亡</div></div>
            </div>
            <div class="handoff-summary">
              <h3>班次结算</h3>
              <p>总分：<strong>${score}</strong>（${getDifficultyName(gameState.difficulty)} × ${getDifficultyMultiplier(gameState.difficulty)}${gameState.usedHintsThisShift?' × 0.55 提示局':''}）</p>
              <div class="settle-stars">${starStr}</div>
              <p>班次难度评级：${gameState.shiftRating > 0 ? '+' : ''}${gameState.shiftRating}</p>
              ${(gameState.successfulSurgeries > 0 || gameState.wrongSurgeries > 0 || gameState.redundantSurgeries > 0) ? `<p style="font-size:12px;color:var(--muted);">手术记录：成功 ${gameState.successfulSurgeries || 0} 台${gameState.wrongSurgeries > 0 ? ' · 失误 ' + gameState.wrongSurgeries + ' 台' : ''}${gameState.redundantSurgeries > 0 ? ' · 重复 ' + gameState.redundantSurgeries + ' 台' : ''}</p>` : ''}
              ${gameState.returnHospitalCount > 0 ? `<p style="color:var(--danger);font-size:12px;">离院后病情恶化返院：${gameState.returnHospitalCount} 人次（基础分 -${Math.abs(GameScoring.getReturnHospitalPenalty(gameState.returnHospitalCount))}，受难度倍率影响）</p>` : ''}
              ${unlockHtml}
            </div>
            ${tipsHtml?'<div class="handoff-tips"><h4>最容易被忽略</h4><ul>'+tipsHtml+'</ul></div>':''}
            <div class="menu-buttons handoff-actions">
              <button class="btn-primary" id="btnNextAction">${nextAction}</button>
              <button class="btn-secondary" id="btnSettleMenu">主菜单</button>
            </div>
          </div>`;
                document.getElementById('btnNextAction').addEventListener('click', () => {
                    if (gameState.endedEarly && gameState.mode === 'campaign') {
                        resetShift();
                        gameState.screen = 'briefing';
                        renderScreen();
                        return;
                    }
                    if (gameState.mode === 'campaign') {
                        if (gameState.shiftNumber < 8) {
                            gameState.shiftNumber++;
                            gameState.screen = 'briefing';
                            renderScreen();
                        } else {
                            gameState.screen = 'menu';
                            gameState.shiftNumber = 1;
                            renderScreen();
                        }
                    } else {
                        // endless: select next dept
                        if (gameState.criticalDeaths >= 3) {
                            gameState.screen = 'endless_fail';
                            renderScreen();
                        } else {
                            gameState.screen = 'select_dept';
                            gameState.shiftNumber++;
                            renderScreen();
                        }
                    }
                });
                document.getElementById('btnSettleMenu').addEventListener('click', () => {
                    gameState.screen = 'menu';
                    renderScreen();
                });
            } else if (s === 'endless_fail') {
                container.innerHTML = `
          <div class="menu-screen">
            <h2>无尽模式结束</h2>
            <div class="game-over-panel">
              <h2 style="color:var(--danger);">三名危重患者不幸去世</h2>
              <p>最长存活班次数：${gameState.endlessBestShifts}</p>
              <p>本班评分：${gameState.score}</p>
            </div>
            <button class="btn-primary" id="btnFailMenu">返回主菜单</button>
          </div>`;
                document.getElementById('btnFailMenu').addEventListener('click', () => {
                    gameState.screen = 'menu';
                    gameState.patients = [];
                    gameState.criticalDeaths = 0;
                    renderScreen();
                });
            } else if (s === 'campaign_fail') {
                container.innerHTML = `
          <div class="menu-screen">
            <h2>闯关失败</h2>
            <div class="game-over-panel">
              <h2 style="color:var(--danger);">本班危重死亡 ≥ 2</h2>
              <p>本班评分：${gameState.score}</p>
              <p>可重新尝试本关</p>
            </div>
            <button class="btn-primary" id="btnRetry">重试本关</button>
            <button class="btn-secondary" id="btnFailMenu">返回主菜单</button>
          </div>`;
                document.getElementById('btnRetry').addEventListener('click', () => {
                    resetShift();
                    gameState.screen = 'briefing';
                    renderScreen();
                });
                document.getElementById('btnFailMenu').addEventListener('click', () => {
                    gameState.screen = 'menu';
                    gameState.patients = [];
                    gameState.deaths = 0;
                    gameState.shiftNumber = 1;
                    renderScreen();
                });
            }
            const handoffCards = container.querySelector('.handoff-cards');
            if (handoffCards) {
                applyStaggerEntrance(handoffCards, '.handoff-card', 4);
            }
            applyScreenEnterAnimation(container);
            if (typeof audioEngine !== 'undefined' && typeof audioEngine.syncMusicState === 'function') {
                audioEngine.syncMusicState();
            }
            window.scrollTo(0, 0);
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
            const shiftLabel = gameState.shiftType === 'day' ? '白班' : '夜班';
            const deptName = getDeptName(gameState.department);
            const p = getSelectedPatient();
            if (!p) {
                mobileUIState.drawerOpen = false;
            }
            const compact = isCompactViewport();
            const drawerActive = Boolean(p && mobileUIState.drawerOpen);
            const isFreshOpen = compact && drawerActive && !mobileUIState.lastRenderedDrawerOpen;
            const isPatientSwitch = compact && drawerActive && mobileUIState.lastRenderedDrawerOpen &&
                mobileUIState.lastRenderedPatientId && mobileUIState.lastRenderedPatientId !== p?.uid;

            let narrativeHtml = '';
            let workflowGuidance = null;
            if (p) {
                const isOutpatientOrER = !!(p.slotKey && p.slotKey.startsWith('op-'));
                const inSurgery = Boolean(p.inSurgery && p.surgeryState);
                const lockAttr = inSurgery ? 'disabled' : '';
                workflowGuidance = getPatientWorkflowGuidance(p);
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
                const surgeryBtnAttr = inSurgery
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
                    ? `<button class="btn-exit-full btn-finish-diag${pendingClassFor('btnFinishDiagnosis')}" id="btnFinishDiagnosis" ${lockAttr}>${pointerTagFor('btnFinishDiagnosis')}结束诊断</button>`
                    : `<button class="btn-exit-full btn-discharge-full${pendingClassFor('btnDischarge')}" id="btnDischarge" ${lockAttr}>${pointerTagFor('btnDischarge')}办理出院</button>`;
                narrativeHtml = `
          <div class="drawer-chrome" id="drawerChrome">
            <div class="drawer-handle-area" aria-hidden="true"><span class="drawer-grabber"></span></div>
            <div class="drawer-bar">
              <span class="drawer-slot-badge">${escapeHtml(getSlotLabel(p.slotKey))}</span>
              <span class="drawer-bar-name">${escapeHtml(p.name)} · ${p.age}岁${p.sex==='male'?'男':'女'}</span>
              <button class="drawer-close-btn" id="btnCloseDrawer" type="button" aria-label="收起患者详情">×</button>
            </div>
          </div>
          <div class="narrative-scroll ${isPatientSwitch ? 'patient-switching' : ''}" id="narrativeScroll">
            <div class="narrative-meta">
              ${inSurgery ? '<span class="narrative-pill pill-surgery">手术中</span>' : ''}
              ${p.critical?'<span class="narrative-pill pill-critical">危重</span>':''}
              ${p.severityTier>=4&&!p.critical?'<span class="narrative-pill pill-severe">病重</span>':''}
              ${p.isReturned?'<span class="narrative-pill pill-returned">恶化返院</span>':''}
              <span class="narrative-pill pill-info">${p.label}</span>
            </div>
            <div class="narrative-title">${p.name} · ${p.age}岁${p.sex==='male'?'男':'女'}</div>
            ${surgeryBannerHtml}
            ${clinicalHintHtml}
            <div class="narrative-quote">${p.caseData.patientStatement || p.caseData.chiefComplaint}</div>
            <div class="info-block"><h4>病历</h4><p>${p.caseData.medicalRecord}</p></div>
            ${p.hasSeenPhysicalExam?'<div class="info-block"><h4>查体</h4><p>'+p.caseData.physicalExam+'</p></div>':`<button class="btn-ghost btn-physical-exam${pendingClassFor('btnPhysicalExam')}" id="btnPhysicalExam" style="font-size:12px;" ${lockAttr}>${pointerTagFor('btnPhysicalExam')}查体（10分钟）</button>`}
            ${p.examsDone.length>0?'<div class="info-block"><h4>检查结果</h4>' + p.examsDone.map(e=>'<p>· '+e.displayName+'：'+e.result+'</p>').join('') + '</div>':''}
            ${p.diagnosisId?'<div class="info-block"><h4>诊断</h4><p>' + (p.caseData.diagnosisOptions.find(d=>d.id===p.diagnosisId)?.label||p.diagnosisId) + (p.diagnosisCorrect===true?'（已确认）':'（有误）') + '</p></div>':''}
            ${surgeryHistoryHtml}
            <div class="complexity-display">复杂度 ${p.complexity}</div>
            ${criticalCountdownHtml}
          </div>
          <div class="patient-workbench">
          ${workflowProgressHtml}
          <div class="action-buttons ${isFreshOpen ? 'actions-entering' : ''}" id="patientActionButtons">
            <button class="btn-secondary${pendingClassFor('btnExam')}" id="btnExam" ${lockAttr}>${pointerTagFor('btnExam')}开具检查</button>
            <button class="btn-secondary${pendingClassFor('btnDiag')}" id="btnDiag" ${lockAttr}>${pointerTagFor('btnDiag')}开具诊断</button>
            <button class="btn-secondary${pendingClassFor('btnDrug')}" id="btnDrug" ${lockAttr}>${pointerTagFor('btnDrug')}用药</button>
            <button class="btn-secondary${pendingClassFor('btnDevice')}" id="btnDevice" ${lockAttr}>${pointerTagFor('btnDevice')}仪器</button>
            <button class="btn-secondary${pendingClassFor('btnConsult')}" id="btnConsult" disabled>${pointerTagFor('btnConsult')}会诊</button>
            <button class="${surgeryBtnClass}" id="btnSurgery" ${surgeryBtnAttr} title="${surgeryBtnTitle}">${pointerTagFor('btnSurgery')}预约手术</button>
            <button class="btn-ghost" id="btnFullChart">查看完整病历</button>
            <button class="btn-ghost${pendingClassFor('btnTransfer')}" id="btnTransfer" ${lockAttr}>${pointerTagFor('btnTransfer')}收治入院/转床</button>
            ${exitActionBtn}
          </div>
          </div>`;
            } else {
                narrativeHtml = `<div class="narrative-scroll" id="narrativeScroll">
          <div class="narrative-title">请选择患者</div>
          <div class="info-block"><p>点击诊室或病床格子查看患者详情并处理。</p></div>
        </div>`;
            }
            const opIndices = gameState.shiftType === 'night' ? [1, 2] : [1, 2, 3, 4, 5, 6];
            const notifHtml = '<div class="notification-stack" id="notifStack" aria-live="polite"></div>';
            const drawerStateClass = drawerActive
                ? (isFreshOpen ? 'drawer-entering' : 'drawer-open')
                : '';
            const backdropStateClass = drawerActive && !isFreshOpen ? 'open' : '';
            const dockHiddenInitial = compact && drawerActive && !isFreshOpen;
            if (compact && drawerActive) {
                mobileUIState.moreMenuOpen = false;
            }

            container.innerHTML = `
        <div class="game-shell${gameState.notifications.length > 0 ? ' has-active-notifs' : ''}">
          <div class="game-header">
            <div>
              <div class="dept-title">${deptName} · ${shiftLabel}</div>
              <div class="dept-sub">假如你是今天的值班医生</div>
            </div>
            <div class="game-header-right">
              <div>
                <div class="clock">${formatTime(gameState.gameMinutes)}</div>
                <div class="shift-info">${gameState.shiftType==='day'?'08:00–17:00':'17:00–次日 08:00'}${gameState.overtimeActive?' · 加班中':''}</div>
              </div>
              <button class="hud-help-btn hud-music-btn ${gameState.settings.music ? '' : 'is-muted'}" id="btnHudMusic" type="button" title="${gameState.settings.music ? '静音背景音乐' : '开启 8-bit 背景音乐'}" aria-label="${gameState.settings.music ? '静音背景音乐' : '开启背景音乐'}" aria-pressed="${gameState.settings.music ? 'true' : 'false'}">
                ${gameState.settings.music
                    ? '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 15V5l8-1.5V13"></path><circle cx="6" cy="15" r="2.2"></circle><circle cx="14" cy="13" r="2.2"></circle></svg>'
                    : '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 15V5l8-1.5V13"></path><circle cx="6" cy="15" r="2.2"></circle><circle cx="14" cy="13" r="2.2"></circle><line x1="3" y1="3" x2="17" y2="17"></line></svg>'}
              </button>
              <button class="hud-help-btn" id="btnHudHelp" type="button" title="新手教程与得分标准" aria-label="打开新手教程与得分标准">?</button>
            </div>
          </div>
          <div class="notification-band">${notifHtml}</div>
          <div class="main-hud">
            <div class="drawer-backdrop ${backdropStateClass}" id="drawerBackdrop" aria-hidden="true"></div>
            <div class="left-narrative ${drawerStateClass}" id="leftNarrative" role="${compact ? 'dialog' : 'region'}" aria-label="患者诊疗详情">${narrativeHtml}</div>
            <div class="right-slots">
              <div class="slot-section"><h3>${gameState.shiftType === 'night' ? '急诊留观' : '门诊'}</h3><div class="slot-grid ${gameState.shiftType === 'night' ? 'night-op-grid' : ''}">${opIndices.map(i=>renderSlotCell('op-'+String(i).padStart(2,'0'), getPatientBySlot('op-'+String(i).padStart(2,'0')), i)).join('')}</div></div>
              <div class="slot-section"><h3>病房</h3><div class="slot-grid">${[1,2,3,4,5,6].map(i=>renderSlotCell('wd-'+String(i).padStart(2,'0'), getPatientBySlot('wd-'+String(i).padStart(2,'0')), i)).join('')}</div></div>
            </div>
            <aside class="patient-history" id="patientHistory" data-patient-id="${p ? escapeHtml(p.uid) : ''}" aria-labelledby="patientHistoryHeading" tabindex="-1">
              <div class="patient-history-header">
                <h2 id="patientHistoryHeading">历史病历</h2>
                ${p ? `<p>${escapeHtml(p.name)} · ${escapeHtml(getSlotLabel(p.slotKey))}</p>` : ''}
              </div>
              <div class="patient-history-body" id="patientHistoryBody">${p ? '' : '<p class="patient-history-empty">选择患者后，在这里查看门急诊与入院记录。</p>'}</div>
            </aside>
          </div>
          <div class="hud-bottom-dock ${dockHiddenInitial ? 'dock-hidden' : ''}" id="hudBottomDock" ${dockHiddenInitial ? 'aria-hidden="true"' : ''}>
            <div class="bottom-rating-bar">
              <div class="rating-track-wrap">
                <div class="rating-track"><div class="rating-pointer" id="ratingPointer"></div></div>
                <div class="rating-scale"><span>100</span><span>50</span><span>0</span><span>−50</span><span>−100</span></div>
              </div>
              <div class="rating-current" id="ratingCurrent">当班 +100</div>
            </div>
            <div class="hud-more-control" id="hudMoreControl">
              <div class="hud-more-menu ${mobileUIState.moreMenuOpen ? 'open' : ''}" id="hudMoreMenu" role="menu">
                <button class="btn-secondary hud-menu-item" id="btnStandby15" role="menuitem" ${gameState.overtimeActive ? 'disabled' : ''}>待命15分钟</button>
                <button class="btn-secondary hud-menu-item" id="btnStandby30" role="menuitem" ${gameState.overtimeActive ? 'disabled' : ''}>待命30分钟</button>
                <button class="btn-ghost hud-menu-item hud-menu-leave" id="btnMenuLeave" role="menuitem">离开</button>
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
                attachDrawerDragGesture(drawer, backdrop, scrollEl, bottomDock);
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
                document.getElementById('btnDevice').addEventListener('click', () => openDeviceModal(p.uid));
                document.getElementById('btnConsult').addEventListener('click', () => openConsultModal(p.uid));
                const btnSurgery = document.getElementById('btnSurgery');
                if (btnSurgery) {
                    btnSurgery.addEventListener('click', () => openSurgeryModal(p.uid));
                }
                document.getElementById('btnFullChart').addEventListener('click', () => openFullChart(p.uid));
                const btnFinishDiag = document.getElementById('btnFinishDiagnosis');
                if (btnFinishDiag) {
                    btnFinishDiag.addEventListener('click', () => handleFinishDiagnosis(p.uid));
                }
                const btnDischarge = document.getElementById('btnDischarge');
                if (btnDischarge) {
                    btnDischarge.addEventListener('click', () => handleDischarge(p.uid));
                }
                document.getElementById('btnTransfer').addEventListener('click', () => handleTransfer(p.uid));
                if (!p.hasSeenPhysicalExam && document.getElementById('btnPhysicalExam')) {
                    document.getElementById('btnPhysicalExam').addEventListener('click', () => performPhysicalExam(p
                        .uid));
                }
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

            const btnHudMusic = document.getElementById('btnHudMusic');
            if (btnHudMusic) {
                btnHudMusic.addEventListener('click', () => {
                    if (typeof audioEngine !== 'undefined' && typeof audioEngine.toggleMusicMute === 'function') {
                        audioEngine.toggleMusicMute();
                    } else {
                        gameState.settings.music = !gameState.settings.music;
                    }
                    saveGame();
                    renderGameHUD();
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
            document.getElementById('btnStandby15').addEventListener('click', () => {
                setMobileMoreMenuOpen(false);
                standbyTime(15);
            });
            document.getElementById('btnStandby30').addEventListener('click', () => {
                setMobileMoreMenuOpen(false);
                standbyTime(30);
            });
            document.getElementById('btnMenuLeave').addEventListener('click', () => {
                setMobileMoreMenuOpen(false);
                if (confirm('确定提前离岗？未处理的危重患者可能导致严重后果。')) {
                    endShift(true);
                }
            });

            mobileUIState.lastRenderedDrawerOpen = drawerActive;
            mobileUIState.lastRenderedPatientId = p ? p.uid : null;

            updateShiftRatingDisplay();
            renderNotifications();
            attachAbbrevTipListeners();
            if (typeof audioEngine !== 'undefined' && typeof audioEngine.syncMusicState === 'function') {
                audioEngine.syncMusicState();
            }
        }

        function renderSlotCell(slotKey, patient, index) {
            if (!patient) {
                const label = slotKey.startsWith('op-') ? '门诊' : '病房';
                return `<div class="slot-cell empty-slot" data-slot="${slotKey}">${label}${index}</div>`;
            }
            const tier = getSeverityTier(patient.complexity || 0);
            const isSelected = gameState.selectedPatientId === patient.uid;
            const faceId = getDisplayFace(patient.faceId, tier);
            const faceSvg = renderFace(faceId, 28);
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
            return `<div class="slot-cell ${extraClass}" data-slot="${slotKey}" title="${patient.name} · ${slotSubtitle}">
        ${surgeryBadgeHtml}
        <span class="slot-face">${faceSvg}</span>
        <span class="slot-name">${patient.name}</span>
        <span class="slot-label">${slotSubtitle}</span>
      </div>`;
        }

        function startShift(options = {}) {
            // reset shift state
            resetShift();
            if (!gameState.mode) gameState.mode = 'campaign';
            if (!gameState.shiftNumber) gameState.shiftNumber = 1;
            gameState.shiftType = gameState.shiftNumber % 2 === 1 ? 'day' : 'night';
            gameState.screen = 'game';
            gameState.startMinutes = getShiftRange(gameState.shiftType).start;
            gameState.endMinutes = gameState.shiftType === 'day' ? 17 * 60 : 8 * 60 + 24 * 60;
            gameState.gameMinutes = gameState.shiftType === 'day' ? 8 * 60 : 17 * 60;
            gameState.slotCap = gameState.shiftType === 'day' ? 12 : 8;
            spawnInitialPatients();
            renderScreen();
            saveGame();
            if (options && options.openTutorial) {
                openTutorialOverlay(0);
            }
        }

        function resetShift() {
            gameState.patients = [];
            gameState.notifications = [];
            gameState.extractedNotifId = null;
            gameState.shiftRating = 100;
            gameState.score = 0;
            gameState.wrongDiagnoses = 0;
            gameState.wrongTreatments = 0;
            gameState.deaths = 0;
            gameState.leftAgainstAdvice = 0;
            gameState.unstableDischarges = 0;
            gameState.harmfulExtras = 0;
            gameState.suboptimalExtras = 0;
            gameState.correctDiagnoses = 0;
            gameState.correctTreatments = 0;
            gameState.stabilizedCriticals = 0;
            gameState.successfulConsults = 0;
            gameState.successfulSurgeries = 0;
            gameState.wrongSurgeries = 0;
            gameState.redundantSurgeries = 0;
            gameState.unstablePrognosisCount = 0;
            gameState.completenessScoreDelta = 0;
            gameState.completenessRatingDelta = 0;
            gameState.returnHospitalCount = 0;
            gameState.finishedDiagnosesCount = 0;
            gameState.handoffTips = [];
            gameState.usedCaseIds = new Set();
            gameState.scheduledEvents = [];
            gameState.waitingQueue = [];
            gameState.followups = [];
            gameState.overtimeActive = false;
            gameState.overtimeMinutes = 0;
            gameState.criticalSpawned = 0;
            gameState.usedHintsThisShift = gameState.settings.hintsEnabled;
            gameState.runFlags.usedHints = gameState.settings.hintsEnabled;
            gameState.selectedPatientId = null;
            gameState.pendingConsult = null;
            gameState.pendingDischargeId = null;
            gameState.pendingFullChartId = null;
            gameState.activeRunSnapshot = null;
            gameState.endedEarly = false;
            resetMobileUIState();
            if (typeof audioEngine !== 'undefined' && typeof audioEngine.clearErrorMusic === 'function') {
                audioEngine.clearErrorMusic();
            }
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

        function openSettingsModal() {
            if (typeof syncNormalizedAudioSettings === 'function') {
                syncNormalizedAudioSettings(gameState.settings);
            }
            let html = `<div class="modal-header"><h2>设置</h2><button class="modal-close" id="modalClose">×</button></div>
        <div class="modal-body modal-body--settings">`;
            const items = [
                { key: 'hintsEnabled', label: '提示', type: 'toggle' },
                { key: 'abbrevTipsEnabled', label: '显示缩写提示', type: 'toggle' },
                { key: 'sfxVolume', label: '音效音量', type: 'slider', min: 0, max: 100, step: 1 },
                { key: 'musicVolume', label: '音乐音量', type: 'slider', min: 0, max: 100, step: 1 },
                { key: 'reduceMotion', label: '减少动效', type: 'toggle' },
                { key: 'notifAutoDismissSec', label: '通知自动消失', type: 'segmented', values: [
                    { value: 5, label: '5秒' },
                    { value: 8, label: '8秒' },
                    { value: 12, label: '12秒' }
                ] },
                { key: 'fontScale', label: '界面文字', type: 'segmented', values: [
                    { value: 90, label: '90%' },
                    { value: 100, label: '100%' },
                    { value: 110, label: '110%' }
                ] },
                { key: 'keepUnreadInStack', label: '通知跳转后保留未读', type: 'toggle' }
            ];
            items.forEach(item => {
                const val = gameState.settings[item.key];
                if (item.type === 'toggle') {
                    html += `<div class="settings-row">
            <label>${item.label}</label>
            <button class="toggle-switch ${val?'on':''}" data-setting="${item.key}" aria-label="${item.label}"></button>
          </div>`;
                } else if (item.type === 'slider') {
                    const pct = typeof normalizeVolumePercent === 'function'
                        ? normalizeVolumePercent(val, item.key === 'sfxVolume' ? 80 : 70)
                        : Math.max(0, Math.min(100, Number(val) || 0));
                    html += `<div class="settings-row settings-row--slider">
            <label for="slider_${item.key}">${item.label}</label>
            <div class="volume-slider-control">
              <input class="volume-slider" id="slider_${item.key}" type="range" min="${item.min}" max="${item.max}" step="${item.step}" value="${pct}" data-slider-key="${item.key}" aria-label="${item.label}" style="--slider-pct:${pct}%">
              <span class="volume-slider-val ${pct === 0 ? 'is-muted' : ''}" data-slider-val="${item.key}">${pct}%</span>
            </div>
          </div>`;
                } else if (item.type === 'segmented') {
                    let segHtml = '';
                    item.values.forEach(entry => {
                        const v = typeof entry === 'object' ? entry.value : entry;
                        const label = typeof entry === 'object' ? entry.label : entry;
                        segHtml +=
                            `<button class="seg-btn ${val===v?'selected':''}" data-seg-key="${item.key}" data-seg-val="${v}">${label}</button>`;
                    });
                    html += `<div class="settings-row settings-row--segmented">
            <label>${item.label}</label>
            <div class="segmented">${segHtml}</div>
          </div>`;
                }
            });
            html += `<div class="settings-row">
                <label>新手教程</label>
                <button class="btn-secondary settings-tutorial-btn" id="btnOpenTutorialFromSettings" type="button">开始教程</button>
            </div>`;
            html += `<div class="settings-danger-zone">
                <h3>重置存档</h3>
                <p>清除全部进度、图鉴与设置，此操作不可恢复。</p>
                <button class="btn-danger" id="btnResetSave">重置存档</button>
            </div>`;
            html +=
                `</div><div class="modal-actions"><button class="btn-secondary" id="settingsClose">完成</button></div>`;
            showModalHTML(html, { panelClass: 'modal-panel--settings' });
            attachSettingsHorizontalScrollLock(document.querySelector('.modal-panel--settings'));
            document.getElementById('modalClose').addEventListener('click', closeModal);
            document.getElementById('settingsClose').addEventListener('click', () => {
                closeModal();
                saveGame();
                if (gameState.screen === 'game') renderHUD();
            });
            document.querySelectorAll('[data-setting]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const key = btn.dataset.setting;
                    gameState.settings[key] = !gameState.settings[key];
                    btn.classList.toggle('on');
                    if (key === 'hintsEnabled' && gameState.settings.hintsEnabled && gameState.screen === 'game') {
                        gameState.runFlags.usedHints = true;
                        gameState.usedHintsThisShift = true;
                    }
                    if (key === 'reduceMotion') applyMotionPreference();
                    saveGame();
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
                    if (key === 'sfxVolume') {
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
                        const hudMusicBtn = document.getElementById('btnHudMusic');
                        if (hudMusicBtn) {
                            hudMusicBtn.classList.toggle('is-muted', pct === 0);
                            hudMusicBtn.setAttribute('aria-pressed', pct > 0 ? 'true' : 'false');
                        }
                    }
                    if (isCommit) saveGame();
                };
                slider.addEventListener('input', () => applySliderValue(slider.value, false));
                slider.addEventListener('change', () => applySliderValue(slider.value, true));
            });
            document.querySelectorAll('.seg-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const key = btn.dataset.segKey;
                    const val = parseInt(btn.dataset.segVal, 10);
                    gameState.settings[key] = val;
                    document.querySelectorAll(`.seg-btn[data-seg-key="${key}"]`).forEach(b => b.classList
                        .remove('selected'));
                    btn.classList.add('selected');
                    if (key === 'fontScale') {
                        document.documentElement.style.setProperty('--font-scale', String(val / 100));
                    }
                    saveGame();
                });
            });
            document.getElementById('btnOpenTutorialFromSettings')?.addEventListener('click', () => {
                launchTutorialFromSettings();
            });
            document.getElementById('btnResetSave').addEventListener('click', () => {
                if (confirm('确定要重置所有存档吗？此操作不可恢复。')) {
                    localStorage.removeItem('dutyDoctorSim.save.v1');
                    location.reload();
                }
            });
            applyStaggerEntrance(document.querySelector('.modal-body'), '.settings-row, .settings-danger-zone', 8);
        }

        function attachAbbrevTipListeners() {
            const container = document.getElementById('screenContainer');
            if (!container) return;
            if (!gameState.settings.abbrevTipsEnabled) {
                container.querySelectorAll('.abbrev-tip').forEach(el => el.classList.add('hidden'));
                return;
            }
            container.querySelectorAll('.abbrev-tip').forEach(el => {
                if (el.dataset.tipBound) return;
                el.dataset.tipBound = 'true';
                el.addEventListener('click', (e) => {
                    e.stopPropagation();
                    showAbbrevTip(el);
                });
            });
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
            if (top + popRect.height > window.innerHeight - 8) {
                top = rect.top - popRect.height - 4;
            }
            if (left + popRect.width > window.innerWidth - 8) {
                left = window.innerWidth - popRect.width - 8;
            }
            if (left < 8) left = 8;
            popover.style.top = top + 'px';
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

        function saveGame() {
            if (gameState.screen === 'game') {
                gameState.activeRunSnapshot = buildActiveRunSnapshot();
            }
            const save = {
                version: 1,
                mode: gameState.mode,
                difficulty: gameState.difficulty,
                department: gameState.department,
                shiftNumber: gameState.shiftNumber,
                unlockedLevels: gameState.unlockedLevels,
                levelStars: gameState.levelStars,
                endlessBestShifts: gameState.endlessBestShifts,
                settings: gameState.settings,
                encyclopedia: gameState.encyclopedia || {},
                activeRun: gameState.activeRunSnapshot || null,
                tutorialPromptSeen: Boolean(gameState.tutorialPromptSeen)
            };
            try {
                localStorage.setItem('dutyDoctorSim.save.v1', JSON.stringify(save));
            } catch (error) {
                console.warn('存档写入失败', error);
            }
        }

        function loadGame() {
            try {
                const raw = localStorage.getItem('dutyDoctorSim.save.v1');
                if (raw) {
                    const save = JSON.parse(raw);
                    if (save.settings) gameState.settings = { ...gameState.settings, ...save.settings };
                    if (typeof syncNormalizedAudioSettings === 'function') {
                        syncNormalizedAudioSettings(gameState.settings);
                    }
                    gameState.endlessBestShifts = save.endlessBestShifts || 0;
                    gameState.mode = save.mode || gameState.mode;
                    gameState.difficulty = save.difficulty || 'normal';
                    gameState.department = save.department || 'nephrology';
                    gameState.shiftNumber = save.shiftNumber || 1;
                    gameState.unlockedLevels = save.unlockedLevels || ['L01'];
                    gameState.levelStars = save.levelStars || {};
                    gameState.encyclopedia = save.encyclopedia || {};
                    gameState.activeRunSnapshot = save.activeRun || null;
                    gameState.tutorialPromptSeen = Boolean(save.tutorialPromptSeen);
                }
                applyMotionPreference();
                document.documentElement.style.setProperty('--font-scale', String((gameState.settings.fontScale || 100) / 100));
            } catch (e) {
                console.warn('Load game failed', e);
            }
        }

        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
            document.addEventListener('click', (event) => {
                if (!mobileUIState.moreMenuOpen) return;
                const inside = event.target && typeof event.target.closest === 'function'
                    ? event.target.closest('#hudMoreControl')
                    : null;
                if (!inside) {
                    setMobileMoreMenuOpen(false);
                }
            });
            document.addEventListener('keydown', (event) => {
                if (event.key !== 'Escape') return;
                if (mobileUIState.moreMenuOpen) {
                    setMobileMoreMenuOpen(false);
                    return;
                }
                const modal = document.getElementById('modalContainer');
                if (modal && modal.innerHTML) return;
                if (mobileUIState.drawerOpen && isCompactViewport()) {
                    closeMobileDrawer(false);
                }
            });
        }

// ========== 从外部数据文件加载病例 ==========
