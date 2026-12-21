// Temporary web release restriction. Set to null to reopen all duty departments.
// Consultations, the case archive and saved games still use the full catalog.
const DUTY_DEPARTMENT_LOCK = null;
function isDutyDepartmentOpen(id) {
    return !DUTY_DEPARTMENT_LOCK || id === DUTY_DEPARTMENT_LOCK;
}

async function createClinicEngine() {
    const key = 'com.antares.clinic-in-session.web.demo-v1';
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    let engine, response;
    let originalSave = null;
    let backupKey = `${key}.before-case-index-v1.bak`;
    let restoreWarning;
    let saveError;

    function read(ptr, length) {
        return decoder.decode(new Uint8Array(engine.memory.buffer, ptr, length));
    }

    function write(text) {
        const bytes = encoder.encode(text);
        const ptr = engine.input(bytes.length);
        // Rust may grow memory during allocation; get the buffer afterwards.
        new Uint8Array(engine.memory.buffer, ptr, bytes.length).set(bytes);
    }

    const { instance } = await WebAssembly.instantiate(await clinicWasmBytes(), {
        browser: {
            random_bytes(ptr, length) {
                const bytes = new Uint8Array(engine.memory.buffer, ptr, length);
                for (let i = 0; i < length; i += 65536) {
                    crypto.getRandomValues(bytes.subarray(i, i + 65536));
                }
            },
            persist(ptr, length) {
                try {
                    if (originalSave !== null) {
                        if (localStorage.getItem(key) !== originalSave) {
                            saveError = '存档已在其他页面更新，请刷新后继续。';
                            return false;
                        }
                        if (localStorage.getItem(backupKey) !== originalSave) {
                            localStorage.setItem(backupKey, originalSave);
                        }
                    }
                    localStorage.setItem(key, read(ptr, length));
                    originalSave = null;
                    return true;
                } catch {
                    return false;
                }
            },
            reply(ptr, length) {
                response = JSON.parse(read(ptr, length));
            }
        }
    });
    engine = instance.exports;
    const saved = localStorage.getItem(key);
    if (saved !== null) {
        write(saved);
        const restored = engine.restore();
        if (!restored) {
            // Leave the original untouched on reload, including when storage is full.
            originalSave = saved;
            backupKey = `${key}.${Date.now()}.bak`;
            restoreWarning = '无法恢复进度，原存档已保留。' + response.error +
                '。如开始新游戏，会先备份原存档。';
        } else if (response.skipped !== null) {
            originalSave = saved;
            if (response.skipped > 0) {
                restoreWarning = `已跳过 ${response.skipped} 条无效的图鉴、变体或近期病例记录。下次保存时会备份原存档。`;
            }
        }
        response = null;
    }
    // Transfer the read-only case and medication libraries once per session,
    // not on each tap. Checks and patient options still change by department.
    let catalogs, currentDepartment;
    return function dispatchAction(action) {
        if (!catalogs && action.kind !== 'view') dispatchAction({kind:'view'});
        if ((action.kind === 'start' && !isDutyDepartmentOpen(action.department)) ||
            (action.kind === 'next' && !isDutyDepartmentOpen(action.department ?? currentDepartment)) ||
            (['next', 'retry'].includes(action.kind) && !isDutyDepartmentOpen(currentDepartment))) {
            throw new Error('该科室暂未开放值班。');
        }
        write(JSON.stringify(action));
        saveError = null;
        engine.action();
        const result = response;
        response = null;
        if (result.error) throw new Error(saveError || result.error);
        if (result.department) currentDepartment = result.department;
        if (action.kind === 'view') {
            if (restoreWarning) {
                result.restoreWarning = restoreWarning;
                restoreWarning = null;
            }
            const {cases, departments, drugs, devices, surgeries, abbreviations} = result;
            catalogs = {cases, departments, drugs, devices, surgeries, abbreviations};
        } else if (action.kind !== 'settings') {
            Object.assign(result, catalogs);
        }
        return result;
    };
}

async function applyBrowserWindow({ mode, resolution }) {
    if (mode !== 'windowed') {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
        return;
    }
    if (document.fullscreenElement) await document.exitFullscreen();
    // Browsers only allow resizing script-opened windows, not regular tabs.
    if (window.opener) {
        const [width, height] = resolution.split('x').map(Number);
        window.resizeTo(width + outerWidth - innerWidth, height + outerHeight - innerHeight);
    }
}

// iOS can pan the visual viewport while the layout viewport stays behind
// the keyboard. Keep sheets in the visible rectangle, without chasing pinch zoom.
const updateGameViewport = (() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;
    let frame;
    // An embedded browser can also inject a fixed toolbar into the page.
    // Native browser chrome isn't in the DOM; its bounds come from the
    // visual viewport and safe-area insets instead.
    function toolbarOverlap(edge, atBottom) {
        let node = document.elementFromPoint(window.innerWidth / 2, edge + (atBottom ? -1 : 1));
        if (node?.closest('#appRoot, #modalContainer, #tutorialLayer, #loadingOverlay')) return 0;
        while (node && node !== document.body && node !== root) {
            if (getComputedStyle(node).position === 'fixed') {
                const rect = node.getBoundingClientRect();
                if (rect.width >= window.innerWidth * 0.9 && rect.height < window.innerHeight / 3) {
                    return Math.max(0, atBottom ? edge - rect.top : rect.bottom - edge);
                }
            }
            node = node.parentElement;
        }
        return 0;
    }
    function measure() {
        frame = 0;
        if (viewport && Math.abs(viewport.scale - 1) > 0.01) return;
        const scale = Number(root.style.zoom) || 1;
        const height = viewport?.height || window.innerHeight;
        const top = Math.max(0, viewport?.offsetTop || 0);
        // The visible rectangle may already exclude one or both system
        // insets. Only the part of an inset inside it needs extra padding.
        const bottom = Math.max(0, window.innerHeight - top - height);
        if (document.querySelector('#leftNarrative:is(.drawer-open,.drawer-entering)')) {
            const upper = toolbarOverlap(top, false);
            const lower = toolbarOverlap(top + height, true);
            root.style.setProperty('--toolbar-top', `${upper / scale}px`);
            root.style.setProperty('--toolbar-bottom', `${lower / scale}px`);
        }
        root.style.setProperty('--visible-height', `${height / scale}px`);
        root.style.setProperty('--visible-top', `${top / scale}px`);
        root.style.setProperty('--covered-bottom', `${bottom / scale}px`);
        root.style.setProperty('--ui-zoom', String(scale));
        root.classList.toggle('keyboard-open', window.innerHeight - height > 120 &&
            !!document.activeElement?.matches('input, textarea, [contenteditable="true"]'));
    }
    function schedule() {
        if (!frame) frame = requestAnimationFrame(measure);
    }
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    for (const event of ['resize', 'pageshow', 'focusin', 'focusout', 'fullscreenchange', 'orientationchange']) {
        window.addEventListener(event, schedule);
    }
    measure();
    return schedule;
})();

(() => {
    const ready = createClinicEngine();
    window.__TAURI__ = { core: {
        async invoke(command, args) {
            switch (command) {
                case 'action': return (await ready)(args.a);
                case 'apply_window': return applyBrowserWindow(args);
                case 'apply_zoom':
                    document.documentElement.style.zoom = args.scale === 1 ? '' : String(args.scale);
                    updateGameViewport();
                    return;
                default: throw new Error(`未知操作：${command}`);
            }
        }
    }};
})();
