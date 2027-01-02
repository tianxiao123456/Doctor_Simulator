// Spotlight hit-testing and viewport geometry, called by the tutorial lifecycle.
function resolveTutorialTargetElement(step) {
    if (step.centered || typeof document === 'undefined') return null;
    if (step.selector) {
        const el = document.querySelector(step.selector);
        if(el && tutorialState.active && el.closest?.('#patientWorkbench[data-dock-state=collapsed]'))patientDockView?.open();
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
    // DOM rectangles include CSS zoom, while overlay offsets and scrollTop use layout pixels.
    const zoom = Number(document.documentElement?.style?.zoom) || 1;
    const screenWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vw = screenWidth / zoom;
    const bounds = el => {
        if (!el) return null;
        const {left, right, top, bottom, width, height} = el.getBoundingClientRect();
        return {left:left/zoom, right:right/zoom, top:top/zoom, bottom:bottom/zoom,
            width:width/zoom, height:height/zoom};
    };
    // Restrict the spotlight to the open patient sheet only when its target is
    // inside that sheet. Fixed bottom-dock actions can sit below the sheet; clipping
    // their spotlight at the sheet edge lets the bottom mask cover the actual target.
    const sheet = document.querySelector('#leftNarrative.drawer-open');
    const targetEl = resolveTutorialTargetElement(step);
    const sheetRect = bounds(sheet);
    const targetRectForSheet = bounds(targetEl);
    const targetInsideSheet = Boolean(sheet && targetEl && sheet.contains(targetEl)
        && targetRectForSheet && targetRectForSheet.top >= sheetRect.top - 1
        && targetRectForSheet.bottom <= sheetRect.bottom + 1);
    const playHeight = bounds(layer).height || window.innerHeight / zoom;
    const vh = targetInsideSheet ? sheetRect.bottom : playHeight;
    if (!popover) return;
    popover.style.maxWidth = Math.max(1, vw - 24) + 'px';

    clearTutorialTargetHighlight();
    if (targetEl && typeof targetEl.scrollIntoView === 'function') {
        if (screenWidth < 681 && step.interactive) {
            // Only scroll when the target is clipped; repeated scrollIntoView calls
            // during scroll-driven repositioning can otherwise keep moving the drawer.
            const targetRect = bounds(targetEl);
            // The mobile chart scrolls independently above the workbench.
            // An in-viewport button can still be clipped by the workbench.
            // Use the scroll container bounds, not just the screen/drawer.
            const scrollParent = targetEl.closest('.patient-folder-panel, #narrativeScroll, #patientWorkbench, .bed-list');
            const scrollRect = bounds(scrollParent);
            const visibleTop = Math.max(8, scrollRect ? scrollRect.top + 8 : 8);
            const visibleBottom = Math.min(vh - 8, scrollRect ? scrollRect.bottom - 8 : vh - 8);
            if (targetRect.top < visibleTop || targetRect.bottom > visibleBottom) {
                if (scrollParent && scrollRect && scrollParent !== targetEl) {
                    const targetCenter = (targetRect.top + targetRect.bottom) / 2;
                    scrollParent.scrollTop += targetCenter - (visibleTop + visibleBottom) / 2;
                } else {
                    targetEl.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
                }
            }
        } else {
            const scrollParent = typeof targetEl.closest === 'function' ? targetEl.closest('.patient-folder-panel, #narrativeScroll, #patientWorkbench, .bed-list') : null;
            if (scrollParent && scrollParent !== targetEl && typeof scrollParent.getBoundingClientRect === 'function' && typeof targetEl.getBoundingClientRect === 'function') {
                const pRect = bounds(scrollParent);
                const tRect = bounds(targetEl);
                if (scrollParent.id === 'narrativeScroll' && screenWidth < 681) {
                    scrollParent.scrollTop += tRect.top - pRect.top - 10;
                } else if (tRect.top < pRect.top + 8 || tRect.bottom > pRect.bottom - 8) {
                    targetEl.scrollIntoView({ block: 'center', inline: 'nearest' });
                }
            }
        }
    }
    let rect = null;
    if (targetEl && typeof targetEl.getBoundingClientRect === 'function') {
        const raw = bounds(targetEl);
        if (raw.width > 0 && raw.height > 0) {
            const pad = step.interactive ? 4 : 6;
            const top = Math.max(4, raw.top - pad);
            const left = Math.max(4, raw.left - pad);
            const right = Math.min(vw - 4, raw.right + pad);
            const needsReadingSpace = step.id === 'read_chart' && screenWidth < 681;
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
