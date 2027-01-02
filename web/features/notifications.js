const notifDismissTimers = new Map();
const notifDismissingIds = new Set();

// The persisted engine uses the broad "change" kind for these actual
// transition events. Classify its exact emitted messages for presentation,
// without rewriting the historical notice, inferring a death from a current
// patient state, or treating arbitrary user/case text as a critical warning.
function noticeUrgency(kind, text) {
    if (kind === 'change') {
        if (text === '不幸去世') return 3;
        if (text === '已转为危重，需立即处理' || /^危重 · 剩余约 \d+ 分钟$/.test(text)) return 2;
    }
    return kind === 'return_urgent' ? 1 : 0;
}

// The same saved event may be read much later. Keep the payload intact for
// priority, replay and read tracking. Only the bedside counter is live.
function noticeDisplayText(kind, text, uid) {
    if (kind === 'change' && /^危重 · 剩余约 [0-9]+ 分钟$/.test(text))
        return text.replace('剩余约', '发出时剩余约');
    if ((kind === 'admit' || kind === 'followup') && text.startsWith('最近出现与') &&
        gameState.patients.find(p => p.uid === uid)?.practiceDiagnosis)
        return '处置练习 · 查看题设病历';
    return text;
}

// The input order is newest-first. Stable sorting preserves that order
// within each priority, including multiple events at the same game minute.
function orderNotifications(items) {
    return [...items].sort((a,b) => noticeUrgency(b.type,b.text) - noticeUrgency(a.type,a.text));
}

function getNotifAutoDismissMs(notif) {
    let delay = (gameState.settings.notifAutoDismissSec || 8) * 1000;
    if (noticeUrgency(notif.type, notif.text)) {
        delay = Math.max(delay, 15000);
    } else if (notif.type === 'change' || notif.type === 'finish_diag' || notif.type === 'surgery_ok' || notif.type === 'surgery_warn') {
        delay = Math.max(delay, 12000);
    }
    return delay;
}

function clearNotifDismissTimer(notifId) {
    const entry = notifDismissTimers.get(notifId);
    if (entry) {
        if (entry.timerId) clearTimeout(entry.timerId);
        notifDismissTimers.delete(notifId);
    }
}

function pauseNotifDismiss(notifId) {
    const entry = notifDismissTimers.get(notifId);
    if (!entry || entry.paused) return;
    if (entry.timerId) {
        clearTimeout(entry.timerId);
        entry.timerId = null;
    }
    const elapsed = Math.max(0, Date.now() - entry.startedAt);
    entry.remainingMs = Math.max(2000, entry.remainingMs - elapsed);
    entry.paused = true;
}

function resumeNotifDismiss(notifId) {
    const entry = notifDismissTimers.get(notifId);
    if (!entry || !entry.paused) return;
    entry.paused = false;
    scheduleNotifDismiss(notifId, entry.remainingMs);
}

function pushNotification(type, patientId, slotKey, text, meta = null, opts = {}) {
    const patient = gameState.patients.find(p => p.uid === patientId);
    const name = patient ? patient.name : '值班室';
    const notif = {
        id: 'notif_' + Date.now() + '_' + Math.random(),
        noticeId: opts.noticeId ?? null,
        type,
        patientId,
        slotKey,
        name,
        text,
        meta,
        time: formatTime(Number.isFinite(opts.timeAt) ? opts.timeAt : gameState.gameMinutes),
        createdAt: Date.now(),
        autoDismiss: true,
        extracted: false
    };
    gameState.notifications.unshift(notif);
    if (gameState.notifications.length > 6) {
        const kept = new Set(orderNotifications(gameState.notifications).slice(0, 6).map(item => item.id));
        const dropped = gameState.notifications.filter(item => !kept.has(item.id));
        dropped.forEach(item => {
            clearNotifDismissTimer(item.id);
            notifDismissingIds.delete(item.id);
            if (gameState.extractedNotifId === item.id) {
                gameState.extractedNotifId = null;
            }
        });
        gameState.notifications = gameState.notifications.filter(item => kept.has(item.id));
    }
    if (!opts.deferRender) renderNotifications();
    if (!opts.silent) audioEngine.notification(type);
    scheduleNotifDismiss(notif.id);
}

function scheduleNotifDismiss(notifId, overrideDelayMs = null) {
    const notif = gameState.notifications.find(n => n.id === notifId);
    if (!notif) return;
    clearNotifDismissTimer(notifId);
    const delay = Number.isFinite(overrideDelayMs)
        ? Math.max(1200, Number(overrideDelayMs))
        : getNotifAutoDismissMs(notif);
    const entry = {
        timerId: null,
        remainingMs: delay,
        startedAt: Date.now(),
        paused: false
    };
    entry.timerId = setTimeout(() => {
        notifDismissTimers.delete(notifId);
        if (typeof tutorialState !== 'undefined' && tutorialState.active &&
            typeof TUTORIAL_STEPS !== 'undefined' && TUTORIAL_STEPS[tutorialState.stepIndex]?.id === 'swipe_notif') {
            scheduleNotifDismiss(notifId, 6000);
            return;
        }
        const n = gameState.notifications.find(nn => nn.id === notifId);
        if (!n || notifDismissingIds.has(notifId)) return;
        if (n.extracted || gameState.screen !== 'game') {
            scheduleNotifDismiss(notifId, 4000);
            return;
        }
        dismissNotification(notifId, false);
    }, delay);
    notifDismissTimers.set(notifId, entry);
}

function dismissNotification(notifId, jumpToPatient) {
    clearNotifDismissTimer(notifId);
    notifDismissingIds.delete(notifId);
    const idx = gameState.notifications.findIndex(n => n.id === notifId);
    if (idx === -1) return;
    const notif = gameState.notifications[idx];
    gameState.notifications.splice(idx, 1);
    if (gameState.extractedNotifId === notifId) {
        gameState.extractedNotifId = null;
    }
    if (jumpToPatient && notif.patientId) {
        selectPatient(notif.patientId, notif.slotKey);
        if (document.getElementById('notifStack')) renderNotifications();
    } else {
        renderNotifications();
    }

}

function applyNotifDragVisual(card, nextCard, dx, cardWidth, reduceMotion) {
    const width = Math.max(220, cardWidth || 320);
    const absDx = Math.abs(dx);
    // Rubber-band curve: 1:1 near origin, gentle elastic resistance past ~55% card width.
    const linearLimit = width * 0.55;
    const visualDx = absDx <= linearLimit
        ? dx
        : Math.sign(dx) * (linearLimit + (absDx - linearLimit) * 0.45);
    const tilt = reduceMotion ? 0 : Math.max(-5.5, Math.min(5.5, visualDx / 42));
    const opacity = Math.max(0.22, 1 - Math.abs(visualDx) / (width * 1.15));
    card.style.transform = `translate3d(${visualDx.toFixed(2)}px, 0, 0) rotate(${tilt.toFixed(2)}deg)`;
    card.style.opacity = opacity.toFixed(3);

    if (nextCard) {
        const threshold = Math.max(84, width * 0.32);
        const progress = Math.max(0, Math.min(1, Math.abs(visualDx) / threshold));
        const nextY = 10 - progress * 8;
        const nextScale = 0.965 + progress * 0.028;
        const nextOpacity = 0.95 + progress * 0.05;
        nextCard.style.transform = `translate3d(0, ${nextY.toFixed(2)}px, 0) scale(${nextScale.toFixed(4)})`;
        nextCard.style.opacity = nextOpacity.toFixed(3);
    }
}

function attachNotifSwipeGesture(card, container, notifId) {
    if (!card || typeof card.addEventListener !== 'function') return;
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastTime = 0;
    let currentDx = 0;
    let velocityX = 0;
    let dragging = false;
    let abandoned = false;
    let springRaf = null;
    let suppressNextClick = false;
    let cardWidth = 320;

    const getNextStackCard = () => (
        container && typeof container.querySelector === 'function'
            ? container.querySelector('.notification-card.notif-stack-1')
            : null
    );

    const cancelSpring = () => {
        if (springRaf && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(springRaf);
        }
        springRaf = null;
    };

    const releaseCaptureSafely = (pid) => {
        if (pid !== null && typeof card.releasePointerCapture === 'function') {
            try {
                if (typeof card.hasPointerCapture !== 'function' || card.hasPointerCapture(pid)) {
                    card.releasePointerCapture(pid);
                }
            } catch (_) {
                // Ignore release errors when pointer is already gone.
            }
        }
    };

    const clearInlineStyles = (nextCard) => {
        card.removeAttribute('data-swiping');
        card.style.transition = '';
        card.style.transform = '';
        card.style.opacity = '';
        if (nextCard) {
            nextCard.removeAttribute('data-swiping');
            nextCard.style.transition = '';
            nextCard.style.transform = '';
            nextCard.style.opacity = '';
        }
    };

    const snapBackWithRubberBand = (initialVelocityPxPerMs) => {
        const nextCard = getNextStackCard();
        const reduceMotion = typeof prefersReducedMotion === 'function' && prefersReducedMotion();
        const startOffset = currentDx;
        currentDx = 0;

        if (reduceMotion || typeof requestAnimationFrame !== 'function' || Math.abs(startOffset) < 1) {
            card.removeAttribute('data-swiping');
            if (nextCard) nextCard.removeAttribute('data-swiping');
            if (Math.abs(startOffset) >= 1) {
                card.style.transition = 'transform 120ms ease-out, opacity 120ms ease-out';
                card.style.transform = 'translate3d(0, 0, 0)';
                card.style.opacity = '1';
                if (nextCard) {
                    nextCard.style.transition = 'transform 120ms ease-out, opacity 120ms ease-out';
                    nextCard.style.transform = '';
                    nextCard.style.opacity = '';
                }
                setTimeout(() => clearInlineStyles(nextCard), 130);
            } else {
                clearInlineStyles(nextCard);
            }
            resumeNotifDismiss(notifId);
            return;
        }

        // Critically-underdamped spring for crisp physical rubber-band snap-back (interruptible).
        const stiffness = 460;
        const damping = 26;
        let x = startOffset;
        let v = Math.max(-2400, Math.min(2400, initialVelocityPxPerMs * 1000));
        let prevTs = null;
        card.setAttribute('data-swiping', 'true');
        if (nextCard) nextCard.setAttribute('data-swiping', 'true');

        const step = (ts) => {
            if (!card.isConnected) {
                springRaf = null;
                return;
            }
            if (prevTs === null) prevTs = ts;
            const dt = Math.min(0.032, Math.max(0.004, (ts - prevTs) / 1000));
            prevTs = ts;
            const force = -stiffness * x - damping * v;
            v += force * dt;
            x += v * dt;
            currentDx = x;
            applyNotifDragVisual(card, nextCard, x, cardWidth, false);

            if (Math.abs(x) < 0.45 && Math.abs(v) < 8) {
                springRaf = null;
                currentDx = 0;
                clearInlineStyles(nextCard);
                resumeNotifDismiss(notifId);
                return;
            }
            springRaf = requestAnimationFrame(step);
        };
        springRaf = requestAnimationFrame(step);
    };

    const flingDismiss = (direction, releaseVelocityPxPerMs) => {
        if (notifDismissingIds.has(notifId)) return;
        notifDismissingIds.add(notifId);
        clearNotifDismissTimer(notifId);
        const swiped = gameState.notifications.find(n => n.id === notifId);
        if (swiped) markNoticeRead(swiped.noticeId);
        const nextCard = getNextStackCard();
        const reduceMotion = typeof prefersReducedMotion === 'function' && prefersReducedMotion();
        const width = Math.max(220, cardWidth || 320);
        const exitX = direction * Math.max(width * 1.25, 420);
        const remaining = Math.max(40, Math.abs(exitX - currentDx));
        const speed = Math.max(1.1, Math.abs(releaseVelocityPxPerMs));
        const durationMs = reduceMotion
            ? 90
            : Math.max(145, Math.min(240, Math.round(remaining / speed)));
        const exitTilt = reduceMotion ? 0 : direction * 7;

        card.removeAttribute('data-swiping');
        card.style.pointerEvents = 'none';
        card.style.transition = reduceMotion
            ? `opacity ${durationMs}ms ease-out`
            : `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${durationMs}ms ease-out`;
        card.style.transform = reduceMotion
            ? `translate3d(${(direction * 24).toFixed(0)}px, 0, 0)`
            : `translate3d(${exitX.toFixed(1)}px, 0, 0) rotate(${exitTilt}deg)`;
        card.style.opacity = '0';

        if (nextCard) {
            nextCard.removeAttribute('data-swiping');
            nextCard.style.transition = `transform ${durationMs}ms var(--ease-out-strong), opacity ${durationMs}ms ease-out`;
            nextCard.style.transform = 'translate3d(0, 0, 0) scale(1)';
            nextCard.style.opacity = '1';
        }

        setTimeout(() => {
            dismissNotification(notifId, false);
            if (typeof notifyTutorialAction === 'function') {
                notifyTutorialAction('swipe_notification', { notifId, direction });
            }
        }, durationMs);
    };

    card.addEventListener('pointerdown', (e) => {
        if (notifDismissingIds.has(notifId)) return;
        if (typeof e.button === 'number' && e.button !== 0) return;
        if (pointerId !== null) return;
        // Allow catching a mid-flight rubber-band snap-back seamlessly.
        const wasMidSpring = springRaf !== null;
        cancelSpring();
        pointerId = e.pointerId;
        startX = e.clientX - (wasMidSpring ? currentDx : 0);
        startY = e.clientY;
        lastX = e.clientX;
        lastTime = Date.now();
        velocityX = 0;
        abandoned = false;
        dragging = wasMidSpring;
        cardWidth = card.offsetWidth || 320;
        if (dragging) {
            suppressNextClick = true;
            pauseNotifDismiss(notifId);
            if (typeof card.setPointerCapture === 'function') {
                try { card.setPointerCapture(pointerId); } catch (_) {}
            }
        }
    });

    card.addEventListener('pointermove', (e) => {
        if (pointerId === null || e.pointerId !== pointerId || abandoned) return;
        const rawDx = e.clientX - startX;
        const rawDy = e.clientY - startY;

        if (!dragging) {
            if (Math.abs(rawDx) < 6 && Math.abs(rawDy) < 6) return;
            if (Math.abs(rawDy) > Math.abs(rawDx) * 1.15) {
                abandoned = true;
                pointerId = null;
                return;
            }
            dragging = true;
            suppressNextClick = true;
            pauseNotifDismiss(notifId);
            card.setAttribute('data-swiping', 'true');
            const nextCard = getNextStackCard();
            if (nextCard) nextCard.setAttribute('data-swiping', 'true');
            if (typeof card.setPointerCapture === 'function') {
                try { card.setPointerCapture(pointerId); } catch (_) {}
            }
        }

        const now = Date.now();
        const dt = Math.max(1, now - lastTime);
        const instVel = (e.clientX - lastX) / dt;
        velocityX = instVel * 0.65 + velocityX * 0.35;
        lastX = e.clientX;
        lastTime = now;
        currentDx = rawDx;

        const reduceMotion = typeof prefersReducedMotion === 'function' && prefersReducedMotion();
        applyNotifDragVisual(card, getNextStackCard(), currentDx, cardWidth, reduceMotion);
    });

    const finishGesture = (e, cancelled) => {
        if (pointerId === null || (e && e.pointerId !== undefined && e.pointerId !== pointerId)) return;
        const activePid = pointerId;
        pointerId = null;
        releaseCaptureSafely(activePid);

        if (!dragging) {
            abandoned = false;
            return;
        }
        dragging = false;
        abandoned = false;

        if (cancelled) {
            snapBackWithRubberBand(0);
            return;
        }

        const width = Math.max(220, cardWidth || 320);
        const distanceThreshold = Math.max(84, width * 0.32);
        const isSameDirFlick = Math.abs(velocityX) >= 0.52 && Math.abs(currentDx) >= 22 &&
            Math.sign(velocityX) === Math.sign(currentDx);
        if (Math.abs(currentDx) >= distanceThreshold || isSameDirFlick) {
            const dir = currentDx >= 0 ? 1 : -1;
            flingDismiss(dir, velocityX);
        } else {
            snapBackWithRubberBand(velocityX);
        }
    };

    card.addEventListener('pointerup', (e) => finishGesture(e, false));
    card.addEventListener('pointercancel', (e) => finishGesture(e, true));

    card.addEventListener('click', (e) => {
        if (suppressNextClick) {
            suppressNextClick = false;
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        e.stopPropagation();
        handleNotifClick(notifId);
    });
}

function renderNotifications() {
    const container = document.getElementById('notifStack');
    if (!container) return;
    const band = typeof container.closest === 'function' ? container.closest('.notification-band') : null;
    const ordered = orderNotifications(gameState.notifications);
    const extracted = gameState.extractedNotifId
        ? ordered.find(n => n.id === gameState.extractedNotifId)
        : null;
    const visible = extracted ? [extracted] : ordered.slice(0, 1);
    const totalCount = ordered.length;
    const activeTopId = visible[0]?.id || null;
    if (band && band.classList) {
        band.classList.toggle('has-notifications', visible.length > 0);
        const shell = typeof band.closest === 'function' ? band.closest('.game-shell') : null;
        if (shell && shell.classList) {
            shell.classList.toggle('has-active-notifs', visible.length > 0);
        }
    }
    let html = '';
    visible.forEach((n, idx) => {
        const isExtracted = gameState.extractedNotifId === n.id;
        const isTopSwipeable = n.id === activeTopId;
        let extraClass = '';
        if (isExtracted) extraClass = 'extracted';
        if (isTopSwipeable) extraClass += ' notif-top-card';
        const urgency = noticeUrgency(n.type,n.text);
        if (urgency) extraClass += ' notif-urgent';
        if (n.type === 'finish_diag') extraClass += ' notif-finish';
        if (n.type === 'surgery_warn') extraClass += ' notif-urgent';

        let iconColor = {
            admit: 'var(--notif-admit)',
            change: 'var(--notif-change)',
            followup: 'var(--notif-followup)',
            lab: 'var(--notif-lab)',
            referral: 'var(--notif-lab)',
            finish_diag: 'var(--active)',
            return_urgent: 'var(--danger)',
            surgery_sched: '#2563EB',
            surgery_ok: 'var(--ok)',
            surgery_warn: 'var(--danger)'
        }[n.type] || 'var(--muted)';
        if (urgency) iconColor = 'var(--danger)';
        if (n.type === 'finish_diag' && n.meta?.report?.gradeLevel) {
            const gradeColorMap = {
                excellent: 'var(--ok)',
                good: 'var(--ok)',
                pass: 'var(--active)',
                warn: 'var(--warn)',
                danger: 'var(--danger)'
            };
            iconColor = gradeColorMap[n.meta.report.gradeLevel] || iconColor;
        }

        const admitTag = n.slotKey === 'waiting'
            ? '新患者候诊'
            : (n.slotKey && n.slotKey.startsWith('op-')
                ? (gameState.shiftType === 'night' ? '急诊留观' : '新患者就诊')
                : (n.slotKey && n.slotKey.startsWith('wd-') ? '新患者入院' : '系统提示'));
        const admitIcon = n.slotKey === 'waiting'
            ? '候'
            : (n.slotKey && n.slotKey.startsWith('op-')
                ? '诊'
                : (n.slotKey && n.slotKey.startsWith('wd-') ? '入' : '讯'));
        const tagName = urgency === 3 ? '患者死亡' : urgency === 2 ? '危重提醒' : {
            admit: admitTag,
            change: '患者情况变化',
            followup: '患者复诊',
            lab: '检查动态',
            referral: '转介动态',
            finish_diag: '诊断结束',
            return_urgent: '病情恶化返院',
            surgery_sched: '已预约手术',
            surgery_ok: '手术完成',
            surgery_warn: '手术完成 · 异常',
            system: '系统提示'
        }[n.type] || '系统提示';
        const iconChar = urgency > 1 ? '!' : {
            admit: admitIcon,
            change: '变',
            followup: '诊',
            lab: '检',
            referral: '转',
            finish_diag: '结',
            return_urgent: '返',
            surgery_sched: '术',
            surgery_ok: '术',
            surgery_warn: '术',
            system: '讯'
        }[n.type] || '讯';

        const slotDisplay = n.slotKey ? (n.slotKey === 'waiting' ? '候诊队列' : getSlotLabel(n.slotKey)) : '';
        let nameLine = slotDisplay ? `${escapeHtml(n.name)} · ${escapeHtml(slotDisplay)}` : escapeHtml(n.name);
        let bodyText = escapeHtml(noticeDisplayText(n.type, n.text, n.patientId));
        if (n.type === 'finish_diag' && n.meta?.report) {
            const rep = n.meta.report;
            nameLine = `${escapeHtml(n.name)} · 诊断完整性 ${rep.totalScore}分（${escapeHtml(rep.grade)}）`;
            bodyText = rep.receipt ? receiptSummary(rep.receipt) :
                `完整性奖惩 · 当班 ${signedPoints(rep.ratingDelta)} / 基础分 ${signedPoints(rep.scoreDelta)}`;
        } else if (n.meta?.receipt) {
            nameLine = `${escapeHtml(n.name)} · 已办理出院`;
        } else if (n.type === 'return_urgent') {
            const slotText = n.slotKey === 'waiting' ? '候诊队列' : getSlotLabel(n.slotKey);
            nameLine = `${escapeHtml(n.name)} · ${escapeHtml(slotText)}`;
            bodyText = escapeHtml(n.text);
            if (getSelectablePatient(n.patientId)) bodyText += ' · 点击立即查看';
        }

        if (urgency === 2 && getSelectablePatient(n.patientId)) bodyText += ' · 点击立即查看';
        const tagClass = urgency ? 'notif-tag notif-tag-urgent' : 'notif-tag';
        html += `<div class="notification-card ${extraClass}" data-notif-id="${escapeHtml(n.id)}" data-notif-type="${escapeHtml(n.type)}" ${isTopSwipeable ? 'data-swipeable="true"' : ''} style="cursor:pointer;">
  <div class="notif-icon" style="background:${iconColor};font-size:14px;">${iconChar}</div>
  <div class="notif-body">
    <span class="${tagClass}" style="${urgency ? '' : 'color:' + iconColor + ';'}">${tagName}</span>
    <div class="notif-name">${nameLine}</div>
    <div class="notif-text">${bodyText}</div>
  </div>
  <div class="notif-time">${escapeHtml(n.time)}</div>
</div>`;
    });
    if (totalCount > 1) {
        const label = totalCount > 99 ? '99+' : String(totalCount);
        html += `<div class="notif-more-badge" title="共 ${totalCount} 条通知，点击查看消息盒">${label}</div>`;
    }
    container.innerHTML = html;
    container.querySelector('.notif-more-badge')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof openMessageBoxModal === 'function') openMessageBoxModal();
    });
    // Bind swipe + click on top card; click only on stacked background cards.
    container.querySelectorAll('.notification-card').forEach(el => {
        const nid = el.dataset.notifId;
        if (el.dataset.swipeable === 'true') {
            attachNotifSwipeGesture(el, container, nid);
        } else {
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                handleNotifClick(nid);
            });
        }
    });
}

function handleNotifClick(notifId) {
    const notif = gameState.notifications.find(n => n.id === notifId);
    if (!notif) return;
    // The preference applies only when this click can really jump to a
    // patient. Opening details, explicit dismissal and the message box still
    // mark messages read; automatic card expiry remains unchanged.
    const dismissClicked = jump => {
        const canJump = Boolean(jump && getSelectablePatient(notif.patientId));
        if (!canJump || !gameState.settings.keepUnreadInStack) markNoticeRead(notif.noticeId);
        dismissNotification(notifId, canJump);
        return canJump;
    };
    if (notif.meta?.receipt) {
        dismissClicked(false);
        showModalHTML(`
            <div class="modal-header"><h2>出院结算 · ${escapeHtml(notif.name)}</h2>
                <button class="modal-close" id="modalClose" aria-label="关闭">×</button></div>
            <div class="modal-body">${renderDischargeReceipt(notif.meta.receipt)}</div>`);
        document.getElementById('modalClose')?.addEventListener('click', closeModal);
        return;
    }
    if (notif.type === 'finish_diag') {
        const patient = gameState.patients.find(p => p.uid === notif.patientId);
        const report = notif.meta?.report || patient?.lastCompletenessReport;
        dismissClicked(false);
        if (report) {
            openCompletenessDetailModal(report, patient);
        }
        return;
    }
    if (notif.type === 'lab' || (notif.type === 'admit' && typeof notif.text === 'string' && notif.text.includes('检查结果已回'))) {
        const patientId = notif.patientId;
        const jumped = dismissClicked(true);
        // A returned report opens its patient's folder directly. For a patient
        // who cannot occupy a bed, keep the pre-existing read-only fallback.
        const folder = jumped && document.getElementById('patientFolderTabsHost');
        if (folder && folder.dataset.patientId === String(patientId)) {
            openFullChart(patientId, 'lab');
        } else if (patientId) {
            const p = gameState.patients.find(pp => pp.uid === patientId);
            if (p && Array.isArray(p.examsDone) && p.examsDone.length > 0 && typeof showModalHTML === 'function') {
                const items = p.examsDone.map(renderLabRow).join('');
                showModalHTML(`
                    <div class="modal-header"><h2>检查结果 · ${escapeHtml(p.name)}</h2>
                        <button class="modal-close" id="modalClose" aria-label="关闭">×</button></div>
                    <div class="modal-body">${items}</div>`);
                document.getElementById('modalClose')?.addEventListener('click', closeModal);
            }
        }
        return;
    }
    if (notif.type === 'referral') {
        dismissClicked(true);
        return;
    }
    if (notif.type === 'admit' || notif.type === 'followup' || notif.type === 'return_urgent' || notif.type === 'surgery_ok' || notif.type === 'surgery_warn') {
        dismissClicked(true);
        return;
    }
    if (noticeUrgency(notif.type, notif.text) === 2) {
        dismissClicked(true);
        return;
    }
    dismissClicked(false);
}

function markNoticeRead(noticeId) {
    const id = Number(noticeId);
    if (!Number.isFinite(id) || id <= 0) return;
    if (id <= (Number(gameState.lastSeenNoticeId) || 0)) return;
    if (!(gameState.readNoticeIds instanceof Set)) gameState.readNoticeIds = new Set();
    if (!gameState.readNoticeIds.has(id)) {
        gameState.readNoticeIds.add(id);
        updateMsgboxBadge();
    }
}

function getUnreadNoticeCount() {
    const log = Array.isArray(snapshot?.notice_log) ? snapshot.notice_log : [];
    const seen = Number(gameState.lastSeenNoticeId) || 0;
    const read = gameState.readNoticeIds instanceof Set ? gameState.readNoticeIds : null;
    return log.filter(entry => entry.id > seen && !(read && read.has(entry.id))).length;
}

function updateMsgboxBadge() {
    const badge = document.getElementById('hudMsgboxBadge');
    if (!badge) return;
    const count = getUnreadNoticeCount();
    badge.textContent = count > 99 ? '99+' : (count > 0 ? String(count) : '');
    badge.classList.toggle('is-visible', count > 0);
}

function openMessageBoxModal() {
    const log = Array.isArray(snapshot?.notice_log) ? [...snapshot.notice_log].reverse() : [];
    if (log.length) {
        gameState.lastSeenNoticeId = Math.max(Number(gameState.lastSeenNoticeId) || 0, log[0].id);
        if (gameState.readNoticeIds instanceof Set) gameState.readNoticeIds.clear();
        updateMsgboxBadge();
    }
    const kindLabel = (entry) => {
        const urgency = noticeUrgency(entry.kind,entry.text);
        if (urgency === 3) return '患者死亡';
        if (urgency === 2) return '危重提醒';
        if (entry.kind === 'admit') {
            if (entry.slot === 'waiting') return '候诊';
            if (entry.slot && entry.slot.startsWith('op-')) return gameState.shiftType === 'night' ? '留观' : '就诊';
            if (entry.slot && entry.slot.startsWith('wd-')) return '入院';
            return '系统';
        }
        return {
            change: '变化',
            followup: '复诊',
            lab: '检查',
            referral: '转介',
            return_urgent: '返院',
            surgery_sched: '手术',
            surgery_warn: '术后',
            system: '系统'
        }[entry.kind] || '消息';
    };
    const rows = log.map(entry => {
        const uid = entry.patient != null ? String(entry.patient) : null;
        const p = uid ? gameState.patients.find(row => row.uid === uid) : null;
        const who = p ? p.name : '值班室';
        const slotText = entry.slot ? (entry.slot === 'waiting' ? '候诊队列' : getSlotLabel(entry.slot)) : '';
        const clickable = Boolean(getSelectablePatient(uid));
        const presentationKind = noticeUrgency(entry.kind,entry.text) ? 'return_urgent' : (entry.kind || 'system');
        return `<li class="msgbox-item kind-${escapeHtml(presentationKind)}${clickable ? ' is-clickable' : ''}"${clickable ? ` data-msg-patient="${escapeHtml(uid)}" data-msg-slot="${escapeHtml(p.slotKey || entry.slot)}"` : ''}>
            ${clickable ? `<button type="button" class="msgbox-jump" aria-label="${escapeHtml(formatTime(entry.at)+' · '+who+' · '+getSlotLabel(p.slotKey))}">${escapeHtml(who)}</button>` : ''}
            <div class="msgbox-meta">
                <span class="msgbox-tag">${escapeHtml(kindLabel(entry))}</span>
                <strong>${escapeHtml(who)}${slotText ? ` · ${escapeHtml(slotText)}` : ''}</strong>
                <time>${escapeHtml(formatTime(entry.at))}</time>
            </div>
            <p>${escapeHtml(noticeDisplayText(entry.kind, entry.text || '', uid))}</p>
        </li>`;
    }).join('');
    showModalHTML(`
        <div class="modal-header">
            <h2>消息盒 <small style="font-size:12px;color:var(--muted);font-weight:500;">本班最近 ${log.length} 条</small></h2>
            <button class="modal-close" id="modalClose" aria-label="关闭">×</button>
        </div>
        <div class="modal-body msgbox-body">
            ${rows ? `<ul class="msgbox-list">${rows}</ul>` : '<p class="msgbox-empty">本班暂无消息记录。</p>'}
        </div>
        <div class="modal-actions">
            <button class="btn-secondary" id="msgboxClose">关闭</button>
        </div>
    `, { panelClass: 'msgbox-panel' });
    document.getElementById('modalClose')?.addEventListener('click', closeModal);
    document.getElementById('msgboxClose')?.addEventListener('click', closeModal);
    document.querySelectorAll('.msgbox-item.is-clickable').forEach(el => {
        el.addEventListener('click', () => {
            const uid = el.dataset.msgPatient;
            const slot = el.dataset.msgSlot;
            closeModal();
            if (uid) selectPatient(uid, slot);
        });
    });
}
