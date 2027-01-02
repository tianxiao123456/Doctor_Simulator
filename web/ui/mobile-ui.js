// Own the compact drawer, action menu and gesture state; no patient or save mutation.
const mobileUIState = {
    drawerOpen: false,
    lastRenderedDrawerOpen: false,
    lastRenderedPatientId: null,
    lastScrollTop: 0,
    moreMenuOpen: false,
    isClosingDrawer: false
};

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
    if (typeof closePatientPapers === 'function') closePatientPapers(false);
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
    if (typeof resetIdleActionHint === 'function') resetIdleActionHint();

    if (drawer && isCompactViewport()) {
        const beds = document.querySelector('.bed-list');
        if (beds) beds.inert = false;
        if (bottomDock) bottomDock.inert = false;
        drawer.inert = true;
        const slot = getSelectedPatient()?.slotKey;
        const bed = [...(beds?.querySelectorAll('[data-slot]') || [])].find(node => node.dataset.slot === slot);
        (bed || document.getElementById('btnHudMsgbox'))?.focus({preventScroll:true});
    }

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

// Installed once by the screens entry after all HUD modules are loaded.
function installMobileViewportListener() {
    window.matchMedia('(max-width: 1023px)').addEventListener('change', () => {
        if (gameState.screen !== 'game') return;
        resetMobileUIState();
        if (isCompactViewport() && getSelectedPatient()) openMobileDrawerState();
        renderGameHUD();
    });
}
