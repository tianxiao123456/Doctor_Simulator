// 同一患者同一段文字始终按相同顺序遮挡。提高专注或使用洞察只会恢复原来的字。
function chartText(p, value) {
    const text = stripCaseNotes(value);
    const percent = snapshot.effects.mask;
    if (!percent || p.insight === 10 || text === '未提供' || gameState.screen === 'shift_review') return text;
    const chars = Array.from(text);
    const positions = [];
    let seed = 31 * ((p.legacy_display_index ?? p.case) + 1) + Number(p.uid);
    chars.forEach((ch, index) => {
        seed = (Math.imul(seed ^ ch.codePointAt(0), 1664525) + 1013904223) >>> 0;
        if (/[\p{L}\p{N}]/u.test(ch)) positions.push([seed, index]);
    });
    positions.sort((a,b) => a[0] - b[0]);
    const masked = Math.round(positions.length * percent / 100);
    const remaining = masked - Math.ceil(masked * p.insight / 10);
    for (let i = 0; i < remaining; i++) chars[positions[i][1]] = '■';
    return chars.join('');
}

function insightBlock(p) {
    const level = snapshot.skills.insight;
    const active = level > p.insight;
    const clues = p.clues.map(id => p.caseData.exams.find(row => row.id === id)).filter(Boolean);
    const action = level ? `<button type="button" id="btnInsight" ${!active || p.inSurgery ? 'disabled' : ''}>
        ${pixel('lamp')} ${active ? '使用洞察' : '已洞察'} · Lv.${level}</button>` : '';
    return `<div class="info-block patient-record">
        <div class="record-heading"><h4>病历</h4>${action}</div>
        <p class="record-text">${escapeHtml(chartText(p, typeof syncLeadingAge === 'function' ? syncLeadingAge(p.caseData.medicalRecord, p.age) : p.caseData.medicalRecord))}</p>
        ${p.insight ? `<div class="insight-notes">
          <strong>洞察 · 原病历摘录</strong>
          ${clues.map(item => `<p>${escapeHtml(item.displayName)} · ${escapeHtml(item.result)}</p>`).join('') ||
            '<p>暂无其他检查记录。</p>'}
          <small>仅供参考，未计入本次检查。</small>
        </div>` : ''}
    </div>`;
}

function skillEffect(key, level) {
    if (key === 'insight') return `清除 ${level*10}% 遮挡，摘录 ${level>=10?3:level>=5?2:1} 条病历线索`;
    if (key === 'intuition') return `${snapshot.intuitionChance[level-1]}% 触发 · 最多 ${7-level} 项候选`;
    return `新开检查耗时减少 ${level*3}%`;
}

function openSkillsModal(focusKey) {
    const {skills, skillCosts, coins} = snapshot;
    const cards = [
        ['insight','洞察','主动','lamp','在患者病历旁使用，升级后可以再次使用。'],
        ['intuition','直觉','被动','star','检查与用药分别触发。高光只提供部分线索，满级仍有干扰项。'],
        ['proficiency','熟练','被动','gear','与精力加成叠加，已开出的检查时间不变。']
    ].map(([key,name,type,icon,note]) => {
        const level=skills[key], max=skillCosts[key].length, price=skillCosts[key][level];
        const full=level===max;
        return `<section class="skill-card ${key}">
            <div class="skill-title">${pixel(icon)}<h3>${name}</h3><small>${type}</small>
                <b>Lv.${level} / ${max}</b></div>
            <div class="skill-track">${skillCosts[key].map((_,i)=>`<i class="${i<level?'earned':''}"></i>`).join('')}</div>
            <p>${note}</p>
            <div class="skill-action">
                <div>${level ? `<span>当前 · ${skillEffect(key,level)}</span>` : ''}
                ${full ? '' : `<strong>${level?'下级':'解锁'} · ${skillEffect(key,level+1)}</strong>`}</div>
                <button data-upgrade="${key}" ${full || coins<price?'disabled':''} aria-label="${name}${full?'已满级':`升至 ${level+1} 级，${price} 经济`}">
                    ${full?'已满级':`${coinIcon()} ${price} · ${level?'升级':'学习'}`}
                </button>
            </div>
        </section>`;
    }).join('');
    showModalHTML(`<div class="modal-header">
        <h2>技能升级</h2><strong class="skill-balance">${coinIcon()} ${coins}</strong>
        <button class="modal-close" id="modalClose" aria-label="关闭">×</button>
        </div><div class="modal-body">${cards}</div>
        <div class="modal-actions"><small>技能跨班保留，升级立即生效。</small>
        <button class="btn-secondary" id="backToDoctor">医生状态</button></div>`, {panelClass:'skills-panel'});
    document.getElementById('modalClose').addEventListener('click', closeModal);
    notifyTutorialAction('skills_modal_open');
    document.getElementById('backToDoctor').addEventListener('click', openDoctorModal);
    document.querySelectorAll('[data-upgrade]').forEach(button => {
        button.addEventListener('click', () => dispatch({kind:'upgrade',skill:button.dataset.upgrade}));
        if (button.dataset.upgrade===focusKey) button.closest('section').scrollIntoView({block:'nearest'});
    });
}

function intuitionNote(choices) {
    const names = choices.filter(c => c.intuition).map(c => c.displayName).sort();
    if (!names.length) return '';
    return `<div class="intuition-note">${pixel('star')} 直觉 Lv.${snapshot.skills.intuition}
        <div>${names.map(escapeHtml).join('、')}</div></div>`;
}
