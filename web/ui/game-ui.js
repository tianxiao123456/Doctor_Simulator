// Small grid-based sprites stay sharp at title-screen and HUD sizes.
const spritePaths = {
    cross: 'M5 0h6v5h5v6h-5v5H5v-5H0V5h5z',
    play: 'M3 1h2v1h2v2h3v2h3v1h2v2h-2v1h-3v2H7v2H5v1H3z',
    resume: 'M5 1h6v2h2v2h2v6h-2v2h-2v2H5v-2H3v-2H1V5h2V3h2z M5 3v2H3v6h2v2h6v-2h2V5h-2V3z M7 4h2v4h2v2H7z',
    book: 'M2 1h12v14H2zM4 3v8h8V3zM4 12v1h8v-1zM7 4h2v2h2v2H9v2H7V8H5V6h2z',
    gear: 'M6 0h4v2h2V1h2v2h1v2h-1v1h2v4h-2v1h1v2h-1v2h-2v-1h-2v2H6v-2H4v1H2v-2H1v-2h1v-1H0V6h2V5H1V3h1V1h2v1h2zM6 5v1H5v4h1v1h4v-1h1V6h-1V5z',
    lock:'M5 1h6v2h2v4h2v8H1V7h2V3h2zM5 7h6V3H5zM7 9v3h2V9z',
    star:'M7 0h2v2h1v3h5v2h-1v1h-1v1h-2v2h1v4h-2v-1H9v-1H7v1H6v1H4v-4h1V9H3V8H2V7H1V5h5V2h1z',
    moon:'M7 1H5v1H3v2H2v2H1v5h2v2h2v2h6v-1h2v-2h2V9h-2v1H9V9H7V7H6V3h1z M12 1h1v2h2v1h-2v2h-1V4h-2V3h2z',
    sun:'M7 0h2v3H7zM7 13h2v3H7zM0 7h3v2H0zM13 7h3v2h-3zM2 2h2v2H2zM12 2h2v2h-2zM2 12h2v2H2zM12 12h2v2h-2zM6 4h4v1h1v1h1v4h-1v1h-1v1H6v-1H5v-1H4V6h1V5h1z',
    bed:'M0 3h2v7h12V6h2v9h-2v-3H2v3H0zM3 6h3v3H3zM7 5h5v1h1v3H7z',
    lamp:'M5 1h6v1h2v2h1v4h-2v2h-1v2H5v-2H4V8H2V4h1V2h2zM5 14h6v1H5zM5 3v1H4v3h2v3h1V7h2v3h1V7h2V4h-1V3z'
};
function pixel(icon) {
    return `<svg class="pixel-icon" viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges"><path fill="currentColor" fill-rule="evenodd" d="${spritePaths[icon]}"/></svg>`;
}

function titleScreen(stats, canContinue, dataError, note, tip) {
    const lead = canContinue ? 'btnContinue' : 'btnCampaign';
    const departmentNote = DUTY_DEPARTMENT_LOCK ? t('menu.psychiatryOnly')
        : (currentLanguage()==='en' ? `${DEPARTMENTS.length} departments` : `${DEPARTMENTS.length} 个科室`);
    const entry = (id, icon, label, disabled=false, detail='') =>
        `<button id="${id}" class="title-choice ${id===lead?'lead':''}" ${disabled?'disabled':''}>
            ${pixel(icon)}<span>${label}</span><small>${detail}</small>
        </button>`;
    return `<main class="title-screen">
        <div class="title-top">
            <span>${pixel('cross')} ${t(DUTY_DEPARTMENT_LOCK ? 'app.psychiatryDemo' : 'app.subtitle')}</span>
            <span>${pixel('star')} ${stats.totalStars} / 24</span>
        </div>
        <div class="title-main">
            <h1>${t('app.title')}</h1>
            <div class="title-english">doctor simulator <svg viewBox="0 0 116 25" aria-hidden="true"><path d="M0 14 H32 V10 H37 V14 H43 V21 H48 V3 H53 V24 H58 V14 H69 V10 H74 V14 H116" fill="none" stroke="currentColor" stroke-width="2"/></svg></div>
            ${dataError?`<p role="alert">${t('menu.dataError')}</p>`:''}
            <nav class="title-nav" aria-label="${t('menu.settings')}">
              ${entry('btnCampaign','play',t('menu.campaign'),dataError, currentLanguage()==='en' ? `Shift ${snapshot.unlocked} / 8` : '第 '+snapshot.unlocked+' / 8 班')}
              ${entry('btnContinue','resume',t('menu.continue'),!canContinue,escapeHtml(note))}
              ${entry('btnEndless','star',t('menu.endless'),dataError, snapshot.endless_best > 0 ? (currentLanguage()==='en' ? `Best ${snapshot.endless_best}` : `最高第 ${snapshot.endless_best} 班`) : departmentNote)}
              ${entry('btnEncyclopedia','book',t('menu.encyclopedia'),false,stats.collectedCases+' / '+stats.totalCases)}
              ${entry('btnSettings','gear',t('menu.settings'))}
            </nav>
        </div>
        <footer class="title-footer">
            <span>${t('menu.navHint')}</span>
            <button id="btnRefreshHomeTip" aria-label="换一条值班贴士">${pixel('lamp')}<span id="homeTipText">${escapeHtml(tip)}</span><b>↻</b></button>
        </footer>
    </main>`;
}

function shiftRoute() {
    const stops = snapshot.progress.map((stars, i) => {
        const locked = i >= snapshot.unlocked;
        return `<button type="button" data-stage="${i+1}" aria-label="第${i+1}班 ${i%2?'夜班':'白班'} ${stars}星"
              aria-pressed="${i+1===gameState.shiftNumber}" ${locked?'disabled':''}>
            ${pixel(locked?'lock':i%2?'moon':'sun')}
            <strong>${String(i+1).padStart(2,'0')}</strong>
            <small>${'★'.repeat(stars)}${'☆'.repeat(3-stars)}</small>
        </button>`;
    });
    return `<div class="shift-route" aria-label="选择班次">${stops.join('')}</div>`;
}

const ZHAPI_FACE_IMAGES = Object.freeze({
    F0: 'web/assets/images/faces/zhapi-f0.png',
    F1: 'web/assets/images/faces/zhapi-f1.png',
    F2: 'web/assets/images/faces/zhapi-f2.png',
    F3: 'web/assets/images/faces/zhapi-f3.png',
    F4: 'web/assets/images/faces/zhapi-f4.png',
    F5: 'web/assets/images/faces/zhapi-f5.png',
    F6: 'web/assets/images/faces/zhapi-f6.png',
    F7: 'web/assets/images/faces/zhapi-f7.png',
    F8: 'web/assets/images/faces/zhapi-f8.png',
    F9: 'web/assets/images/faces/zhapi-f9.png'
});

function renderPixelPortrait(p) {
    const seed = [...p.name].reduce((n,s) => n+s.charCodeAt(0), 0);
    const hair = p.age>=60 ? '#98a7b9' : ['#383048','#724242','#25324a','#563956'][seed%4];
    const clothes = ['#49a7c2','#e37b73','#847bd8','#42aa94','#da9755'][seed%5];
    const long = p.sex === 'female' && seed%3 !== 0;
    const sick = p.critical || p.severityTier >= 4;
    return `<svg class="portrait" viewBox="0 0 20 20" shape-rendering="crispEdges" aria-hidden="true">
      <path fill="#151b32" d="M6 0h8v1h2v2h2v3h1v9h-3v1h2v2h1v2H1v-2h1v-2h2v-1H1V6h1V3h2V1h2z"/>
      <path fill="${hair}" d="M6 1h8v1h2v2h1v2h1v${long?9:4}H2V6h1V4h1V2h2z"/>
      <path fill="#f3ad8b" d="M3 9h14v3h-2v2h-2v3H7v-3H5v-2H3z"/>
      <path fill="#ffceab" d="M5 6h10v7h-2v2H7v-2H5z"/>
      <path fill="${hair}" d="${seed%2?'M4 4h12v4h-2V6h-3v1H9v1H4z':'M4 4h12v5h-1V7h-3V6H7v1H6v2H4z'}"/>
      <path fill="#ffffff" opacity=".24" d="M5 3h5v1H5zM11 3h2v1h-2z"/>
      <path fill="#32243a" d="${sick?'M6 10h3v1H6zM11 10h3v1h-3zM9 12h2v1H9z':'M7 9h1v2H7zM12 9h1v2h-1zM9 13h2v1H9z'}"/>
      <path fill="#ed9588" d="M5 11h2v1H5zM13 11h2v1h-2z"/>
      <path fill="${clothes}" d="M2 20v-2h1v-1h2v-1h3v1h4v-1h3v1h2v1h1v2z"/>
      <path fill="#fff9df" d="M7 16h2v1h2v-1h2v1h-1v1H8v-1H7z"/>
    </svg>`;
}

function portrait(p) {
    const skin = (typeof gameState !== 'undefined' && gameState.settings?.patientFaceSkin) || 'zhapi';
    if (skin === 'pixel') return renderPixelPortrait(p);
    const rawFace = p?.faceId ?? p?.face;
    const rawTier = p?.severityTier ?? p?.severity ?? 2;
    const faceId = typeof getDisplayFace === 'function' ? getDisplayFace(rawFace, rawTier) : (rawFace || 'F2');
    const nai = skin === 'naiwa';
    const safeFace = Object.hasOwn(ZHAPI_FACE_IMAGES, faceId) ? faceId : 'F2';
    const src = nai ? `web/assets/images/faces/naiwa-${safeFace.toLowerCase()}.png` : ZHAPI_FACE_IMAGES[safeFace];
    return `<img class="portrait portrait--${nai ? 'naiwa' : 'zhapi'}" data-face="${escapeHtml(faceId)}" src="${src}" alt="" aria-hidden="true" draggable="false">`;
}

// Only route shortcuts to visible, enabled controls. Modal forms keep native text and keyboard handling.
document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
        event.target.closest('input,textarea,select,[contenteditable]') ||
        document.querySelector('.modal-backdrop,.abbrev-popover,.screen-exiting') || tutorialState.active) return;
    const key=event.key;
    const screen=gameState.screen;
    if (key==='Escape') {
        if (event.repeat) return;
        // Let the modal handler see Escape only when a dialog was open before this event.
        event.preventDefault();
        const back={select_difficulty:'btnDiffBack',select_dept:'btnDeptBack',briefing:'btnBriefBack',encyclopedia:'btnEncyclopediaBack',handoff:'btnSettleMenu'};
        if (screen==='game' && isCompactViewport() && mobileUIState.drawerOpen) return closeMobileDrawer();
        document.getElementById(back[screen] || (screen==='game'?'btnMenuLeave':''))?.click();
        return;
    }
    const targets={menu:'.title-choice',select_difficulty:'[data-diff]',select_dept:'[data-dept]',briefing:'[data-stage]',game:'.slot-cell:not(.empty-slot)'};
    if (!targets[screen]) return;
    const items=[...document.querySelectorAll(targets[screen])].filter(b=>!b.disabled);
    if (!items.length) return;
    const current=items.indexOf(document.activeElement);
    if (key==='Enter' && !event.repeat && (event.target===document.body || (current>=0 && ['select_difficulty','select_dept','briefing'].includes(screen)))) {
        // A focus ring is not a selection. On a new choice, let the native
        // button select it first; Enter on the chosen one keeps the advance shortcut.
        if (current>=0 && !items[current].matches('.selected,[aria-pressed="true"]')) return;
        if (screen==='select_dept' && isCompactViewport()) {
            // Native Enter selects an unselected focused card (handled above).
            // On the body or the already chosen card, confirm the enabled selection.
            event.preventDefault();
            (items[current] || items.find(b=>b.matches('[aria-pressed="true"]')))?.click();
            return;
        }
        const next={menu:'.title-choice.lead',select_difficulty:'#btnDiffNext',select_dept:'#btnDeptNext',briefing:'#btnStartShift'};
        if (next[screen]) { event.preventDefault(); document.querySelector(next[screen])?.click(); }
    }
    if (!['ArrowDown','ArrowUp','ArrowRight','ArrowLeft'].includes(key)) return;
    if(screen==='game' && isCompactViewport() && mobileUIState.drawerOpen) return;
    event.preventDefault();
    const step=['ArrowDown','ArrowRight'].includes(key)?1:-1;
    const active=items.findIndex(b=>b.matches('.lead,.selected,[aria-pressed="true"]'));
    const index=current>=0?current:active;
    const item=items[index<0?0:(index+step+items.length)%items.length];
    item.focus();
    // On compact department cards activation advances: arrows only explore the list.
    if (screen === 'select_dept' && isCompactViewport()) return;
    if (['select_difficulty','select_dept','briefing'].includes(screen)) item.click();
});

function coinIcon() {
    return `<svg class="pixel-coin" viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges">
        <path fill="#9e581c" d="M5 0h6v1h2v2h2v2h1v6h-1v2h-2v2h-2v1H5v-1H3v-2H1v-2H0V5h1V3h2V1h2z"/>
        <path fill="#ffbf38" d="M5 1h6v1h2v2h1v2h1v4h-1v2h-2v2H4v-2H2v-2H1V6h1V4h1V2h2z"/>
        <path fill="#fff5ad" d="M5 2h6v1H5v2H3v4H2V5h1V3h2zM7 5h2v6H7z"/>
        <path fill="#d8841b" d="M9 5h1v7H7v-1h2zM5 13h6v1H5z"/>
    </svg>`;
}

function doctorBadge() {
    return `<svg class="doctor-badge" viewBox="0 0 24 24" shape-rendering="crispEdges" aria-hidden="true">
        <path fill="#203352" d="M7 1h10v1h2v2h1v3h1v6h-2v2h-2v2h3v2h2v4H2v-4h2v-2h3v-2H5v-2H3V7h1V4h1V2h2z"/>
        <path fill="#476181" d="M7 3h9v1H8v1H6v3H5V5h1V4h1z"/>
        <path fill="#ffcd9d" d="M7 8h3V6h2v1h4v1h1v2h2v3h-2v2h-2v1H9v-1H7v-2H5v-3h2z"/>
        <path fill="#203352" d="M8 9h2v3H8zM14 9h2v3h-2zM11 13h2v1h-2z"/>
        <path fill="#f08568" d="M7 12h2v1H7zM15 12h2v1h-2z"/>
        <path fill="#fffefa" d="M6 18h12v1h2v3H4v-3h2z"/>
        <path fill="#14a29b" d="M9 17h6v2h-1v3h-4v-3H9z"/>
        <path fill="#365a78" d="M6 17h1v3h2v1H6zM17 17h1v3h-1zM16 20h3v2h-3z"/>
    </svg>`;
}

function doctorButton() {
    const stress=snapshot.doctor.stress;
    return `<button id="btnDoctor" class="doctor-button" type="button" aria-haspopup="dialog" aria-label="医生状态，可用金币 ${snapshot.coins}，待结诊断奖励 ${snapshot.doctor.pending_diagnosis || 0}，压力 ${stress}">
        ${doctorBadge()}<span>医生状态<strong>${coinIcon()}<span id="hudCoins">${snapshot.coins}</span></strong></span>
        <span class="hud-stress ${stress>=80?'danger':''}">压力 ${stress}<span><i style="width:${stress}%"></i></span></span>
    </button>`;
}

// Only compare successful gameplay actions. Keep bubbles across drawer / tutorial redraws.
const reactions = new Map();
let coinFeedback = null;
let glowUntil = 0;
function collectFeedback(before, after, starting) {
    if (starting || after.phase !== 'game') {
        reactions.clear();
        coinFeedback = null;
        glowUntil = 0;
        document.querySelector('.streak-stack')?.remove();
        return;
    }
    const now = Date.now();
    const delta = after.coins - before.coins;
    const bonuses = after.feedback.filter(event => event.kind === 'streak_bonus');
    if (delta > 0) {
        coinFeedback = {delta, until:now + 1500};
        if (!bonuses.length) audioEngine.playPositiveTick();
    }
    for (const p of gameState.patients) {
        const previous = before.patients[p.uid];
        const line = patientReaction(previous, p);
        const accurate = p.diag_rewarded && !previous?.diag_rewarded;
        if (line || accurate) reactions.set(p.uid, {line:(line || '诊断准确') + (accurate && snapshot.doctor.pending_diagnosis > 0 ? ' · 诊断奖励暂存' : ''), until:now + 3500});
    }
    if (bonuses.length) {
        glowUntil = now + 1600;
        audioEngine.playStreakFanfare();
        let stack = document.querySelector('.streak-stack');
        if (!stack) {
            stack = document.createElement('div');
            stack.className = 'streak-stack';
            stack.setAttribute('role', 'status');
            document.body.append(stack);
        }
        stack.style.top = ((document.querySelector('.game-header')?.getBoundingClientRect().bottom || 0) + 6) + 'px';
        for (const event of bonuses) {
            const banner = document.createElement('div');
            banner.className = 'streak-banner';
            const name = event.track === 'diagnosis' ? '诊断' : '治疗';
            banner.textContent = `诊疗顺手！${name} ${event.count} 连击 · ${event.pendingCoins ? '+' + event.pendingCoins + ' 诊断奖励（按暂存规则结算）' : '+' + event.coinsDelta + ' 金币'} · 压力 ${event.stressDelta}`;
            stack.append(banner);
            setTimeout(() => {
                banner.remove();
                if (!stack.childElementCount) stack.remove();
            }, 2400);
        }
    }
}

function renderActionFeedback(p) {
    const now = Date.now();
    const doctor = document.getElementById('btnDoctor');
    if (doctor && glowUntil > now) {
        doctor.classList.add('is-streak-glow');
        setTimeout(() => doctor.classList.remove('is-streak-glow'), glowUntil - now);
    }
    if (doctor && coinFeedback?.until > now) {
        const coin = document.createElement('b');
        coin.className = 'coin-gain';
        coin.textContent = '+' + coinFeedback.delta;
        doctor.append(coin);
        setTimeout(() => coin.remove(), coinFeedback.until - now);
    }
    for (const [uid, reaction] of reactions) {
        const life = reaction.until - now;
        if (life <= 0) { reactions.delete(uid); continue; }
        const slot = gameState.patients[uid]?.slotKey;
        const card = slot && document.querySelector('[data-slot="' + CSS.escape(slot) + '"]');
        if (card) {
            card.classList.add('is-positive');
            setTimeout(() => card.classList.remove('is-positive'), life);
        }
        if (p?.uid !== uid) continue;
        const bubble = document.createElement('div');
        bubble.className = 'patient-reaction';
        bubble.setAttribute('role', 'status');
        bubble.textContent = reaction.line;
        document.querySelector('#narrativeScroll .patient-name')?.after(bubble);
        setTimeout(() => bubble.remove(), life);
    }
}
