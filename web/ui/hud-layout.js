// HUD layout composition. Queue/bed and patient markup are delegated to the
// independently testable renderers. No action/listener is installed here.
function renderHudShell({view,state,mobile,p,queue,narrativeHtml,compact,elapsed,drawerStateClass,backdropStateClass,dockHiddenInitial,deptName,shiftLabel}) {
    const {waiting,examining,referring} = queue;
    const notifHtml = '<div class="notification-stack" id="notifStack" aria-live="polite"></div>';
    return `
<div class="game-shell ${state.shiftType}${state.notifications.length > 0 ? ' has-active-notifs' : ''}">
  <div class="game-header"><div class="shift-timeline" aria-hidden="true"><i style="width:${elapsed}%"></i></div>
    <div>
      <div class="dept-title" title="${escapeHtml(deptName)}">${pixel(state.shiftType==="night"?"moon":"sun")} ${compact ? getDeptPrimaryName(state.department) : deptName}<span class="shift-name"> · ${shiftLabel}</span></div>
      <div class="dept-sub"><span class="shift-count-long">第${view.level}班 · 候诊${waiting.length}人</span><span class="shift-count-short" aria-label="第${view.level}班，候诊${waiting.length}人">${view.level}班·候${waiting.length}</span> ${examining.length ? `<span>· 检查中${examining.length}人</span>` : ''}${referring.length ? `<span>· 转介中${referring.length}人</span>` : ''}</div>
    </div>
    <div class="game-header-right">
      <div>
        <div class="clock">${formatTime(state.gameMinutes)}</div>
        <div class="shift-info">${state.shiftType==='day'?'08:00–17:00':'17:00–次日 08:00'}${state.examOvertime ? ' · 延时接诊（不再接收新患者）' : state.overtimeActive ? ' · 加班中' : ''}</div>
      </div>
      <button class="hud-help-btn hud-msgbox-btn" id="btnHudMsgbox" type="button" title="消息盒（本班通知记录）" aria-label="打开消息盒">
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4.5" width="15" height="11" rx="2"></rect><path d="M3.5 6l6.5 4.8L16.5 6"></path></svg>
        <span class="hud-msgbox-badge" id="hudMsgboxBadge"></span>
      </button>
      <button class="hud-help-btn hud-music-btn ${state.settings.music ? '' : 'is-muted'}" id="btnHudMusic" type="button" title="${state.settings.music ? '静音背景音乐' : '开启 8-bit 背景音乐'}" aria-label="${state.settings.music ? '静音背景音乐' : '开启背景音乐'}" aria-pressed="${state.settings.music ? 'true' : 'false'}">
        ${state.settings.music
            ? '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 15V5l8-1.5V13"></path><circle cx="6" cy="15" r="2.2"></circle><circle cx="14" cy="13" r="2.2"></circle></svg>'
            : '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 15V5l8-1.5V13"></path><circle cx="6" cy="15" r="2.2"></circle><circle cx="14" cy="13" r="2.2"></circle><line x1="3" y1="3" x2="17" y2="17"></line></svg>'}
      </button>
      <button class="hud-help-btn" id="btnHudSettings" title="设置" aria-label="设置">⚙</button>
      <button class="hud-help-btn" id="btnHudHelp" type="button" title="新手教程与得分标准" aria-label="打开新手教程与得分标准">?</button>
    </div>
  </div>
  <div class="notification-band">${notifHtml}</div>
  <div class="main-hud">
    <div class="drawer-backdrop ${backdropStateClass}" id="drawerBackdrop" aria-hidden="true"></div>
    <div class="left-narrative ${drawerStateClass}" id="leftNarrative" tabindex="-1" ${compact && !mobile.drawerOpen ? 'inert' : ''} role="${compact ? 'dialog' : 'region'}" aria-label="患者诊疗详情">${narrativeHtml}</div>
    ${compact ? `<div class="bed-list" ${mobile.drawerOpen ? 'inert' : ''}>` : ''}
    ${renderHudBeds(queue, state.shiftType, state.selectedPatientId)}
    ${renderHudQueue(queue)}
    ${compact ? '</div>' : ''}
  </div>
  <div class="hud-bottom-dock ${dockHiddenInitial ? 'dock-hidden' : ''}" id="hudBottomDock" ${compact && mobile.drawerOpen ? 'inert' : ''} ${dockHiddenInitial ? 'aria-hidden="true"' : ''}>
    ${doctorButton()}
    <div class="bottom-rating-bar">
      <div class="rating-track-wrap">
        <div class="rating-track"><div class="rating-pointer" id="ratingPointer"></div></div>
        <div class="rating-scale"><span>100</span><span>50</span><span>0</span><span>−50</span><span>−100</span></div>
      </div>
      <div class="rating-current" id="ratingCurrent">当班 +100</div>
    </div>
    <div class="hud-more-control" id="hudMoreControl">
      <div class="hud-more-menu ${mobile.moreMenuOpen ? 'open' : ''}" id="hudMoreMenu" role="menu">
        <button class="btn-secondary hud-menu-item" id="btnWait" role="menuitem" ${view.waitBlockReason ? `disabled title="${escapeHtml(view.waitBlockReason)}"` : ''}>${t('hud.wait')}</button>
        <button class="btn-ghost hud-menu-item hud-menu-leave" id="btnMenuLeave" role="menuitem">${t('hud.leave')}</button>
      </div>
      <button class="mobile-more-trigger ${mobile.moreMenuOpen ? 'open' : ''}" id="btnMobileMore" type="button" aria-label="更多操作（等待与离开）" aria-haspopup="menu" aria-expanded="${mobile.moreMenuOpen ? 'true' : 'false'}">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
          <circle cx="5" cy="12" r="2.2"></circle>
          <circle cx="12" cy="12" r="2.2"></circle>
          <circle cx="19" cy="12" r="2.2"></circle>
        </svg>
      </button>
    </div>
  </div>
</div>`;

}
