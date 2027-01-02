// Tutorial step descriptions and read-only scoring lesson content.
function tutorialBullets(...lines) {
    return '<ul class="tutorial-bullet-list">' + lines.map(line => `<li>${line}</li>`).join('') + '</ul>';
}

function cheapestSkill() {
    const prices = Object.entries(snapshot.skillCosts)
        .map(([key, costs]) => costs[snapshot.skills[key]]).filter(Number.isFinite);
    return Math.min(...prices);
}

const TUTORIAL_STEPS = [
    {
        id:'header_notif', headline:'值班时钟', subtitle:'看懂白夜班时间与推进规则',
        selector:'.game-header', mobileDrawer:'close',
        bodyHtml:tutorialBullets(
            '白班 <strong>08:00–17:00</strong>，夜班 <strong>17:00–次日 08:00</strong>。危重患者尚未稳定时可能加班。',
            '查体、诊断、治疗和等待都会推进时间。开检查或转介不跳时，到点完成，患者有空床后返回。')
    },
    {
        id:'select_patient', headline:'接诊患者', subtitle:'点亮床位卡片，查看第一位病人',
        selector:'.slot-cell:not(.empty-slot)', fallbackSelector:'.right-slots', mobileDrawer:'close',
        interactive:true, actionKey:'select_patient', pointerLabel:'点这里接诊', taskPrompt:'点击高亮床位，打开病历',
        bodyHtml:tutorialBullets(
            '上方是门诊，夜班改为急诊留观。下方是住院病房。',
            '床位底色从<strong>绿 → 黄 → 橙 → 红</strong>，病情逐渐加重。红框表示危重倒计时。')
    },
    {
        id:'read_chart', headline:'阅读病历', subtitle:'先看主诉自述，看不懂缩写就点它',
        selector:'#patientFolderTabsHost', mobileDrawer:'open',
        bodyHtml:tutorialBullets('患者的主诉在<strong>病例</strong>页签里。点顶部的<strong>病史</strong>翻阅已知资料；检查回报后，这里会出现相应报告。',
            '点击带虚线的医学缩写，如 <code>ECG</code> 或 <code>CT</code>，可以查看释义。看完点「下一步」。')
    },
    {
        id:'physical_exam', headline:'体格检查', subtitle:'查体耗时见按钮，获取体征与即时奖励',
        selector:'#btnPhysicalExam', mobileDrawer:'open', interactive:true, actionKey:'physical_exam',
        pointerLabel:'点这里查体', taskPrompt:'点击「查体」，留意患者的反馈',
        bodyHtml:tutorialBullets('先看体征，判断病情急缓。查体基础奖励 <strong>+10 金币</strong>，压力减 1。',
            '一般科室查体占完整性 10 分。精神科查体提供线索，单独不计分。')
    },
    {
        id:'swipe_notif', headline:'处理通知', subtitle:'左右划走顶栏卡片，点击直达病床',
        selector:'.notification-card.notif-top-card', fallbackSelector:'.notification-band', mobileDrawer:'close',
        interactive:true, actionKey:'swipe_notification', pointerLabel:'左 / 右划走', taskPrompt:'用鼠标或手指横向划走通知',
        bodyHtml:tutorialBullets('顶栏会提醒检查回报、病情变化和连击奖励。点击患者通知可跳到对应床位。')
    },
    {
        id:'order_exam', headline:'开具检查', subtitle:'勾选推荐检查，看懂异常高亮与通俗解读',
        selector:'#btnExam', mobileDrawer:'open', interactive:true, actionKey:'exam_submitted', tempHints:['exam'],
        pointerLabel:'开检查', taskPrompt:'勾选一项推荐检查并确认，教学提示不扣分',
        bodyHtml:tutorialBullets('检查占完整性 20 分。每项推荐检查回报时 <strong>+6 金币</strong>。',
            '简单、普通难度默认高亮异常并附通俗解读。可在设置里独立开关，解读不扣分。')
    },
    {
        id:'make_diagnosis', headline:'临床诊断', subtitle:'综合线索下诊断，3 连触发「诊疗顺手」',
        selector:'#btnDiag', mobileDrawer:'open', interactive:true, actionKey:'diag_submitted', tempHints:['diagnosis'],
        pointerLabel:'下诊断', taskPrompt:'对照检查报告，选择标出的诊断并确认',
        bodyHtml:tutorialBullets('首次诊断准确 <strong>+15 金币</strong>，恢复专注和士气，不扣精力。误诊时留意顶栏的核对建议。',
            '诊断、治疗分别累计，每连对 3 次额外获得 20 金币，压力减 8，士气加 5。')
    },
    {
        id:'core_treatment', headline:'对症治疗', subtitle:'开具药物或仪器，稳住病情并赚够升级启动金',
        mobileDrawer:'open', interactive:true, actionKey:'treatment_submitted', tempHints:['drug','device','care','exam','diagnosis','ward_plan'],
        pointerLabel:'继续处置', taskPrompt:'按高亮提示完成治疗，教学提示不扣分',
        bodyHtml:tutorialBullets('按提示开齐药物和仪器，或完成评估转介。确诊后首次有效处置共奖 <strong>29 金币</strong>。',
            '跨科疾病可请对应科室会诊，需要住院时点「收治入院/转床」。')
    },
    {
        id:'surgery_exit', headline:'手术与离院', subtitle:'认清手术指征，稳妥处置再结束诊断',
        selector:'#patientActionButtons', mobileDrawer:'open',
        bodyHtml:tutorialBullets('有手术指征时可预约手术，从 3 个术式中选 1 个。普通门诊需先收治入院。',
            '病情稳定后，门诊点「结束诊断」，病房点「办理出院」。离院后 5 分钟内仍可能恶化返院。')
    },
    {
        id:'bottom_dock', headline:'当班评分与等待', subtitle:'盯紧评分条，空档等待下一事件',
        selector:'#hudBottomDock', mobileDrawer:'close',
        bodyHtml:tutorialBullets('当班评分条反映接诊表现与在院负荷，指针越靠左越好。',
            '点击「等待」推进至下一接诊事件（检查、转介、手术或新患者到来等），并按实际经过时间恢复状态。窄屏点右下角 <code>⋯</code> 展开。')
    },
    {
        id:'doctor_skills', headline:'技能升级', mobileDrawer:'close', selector:'#btnDoctor',
        get subtitle() {
            const price = cheapestSkill();
            if (!Number.isFinite(price)) return '三项技能已满级，查看你的技能效果';
            return price === snapshot.skillCosts.insight[0] && !Object.values(snapshot.skills).some(Boolean)
                ? `花 ${price} 金币，亲手解锁你的第一个医生技能` : `查看技能效果，下一次升级最低需 ${price} 金币`;
        },
        interactive:true, actionKey:'skill_upgraded', pointerLabel:'医生状态', taskPrompt:'点击左下角医生状态 → 技能升级，学习或升级任意一项',
        get bodyHtml() {
            return tutorialBullets(
                `前三等级分别需 <strong>${snapshot.skillCosts.insight.slice(0,3).join(' / ')} 金币</strong>，技能跨班保留。`,
                '<strong>洞察</strong>减少遮挡并提供线索，<strong>直觉</strong>高亮候选项，<strong>熟练</strong>缩短新检查耗时。');
        }
    },
    {
        id:'scoring_hints', headline:'评分与提示', subtitle:'了解星级规则，随时开关全流程提示',
        mobileDrawer:'close', centered:true, isScoringSummary:true
    }
];


function buildTutorialScoringHtml() {
    const hintsOn = Boolean(gameState.settings && gameState.settings.hintsEnabled);
    return `
        <div class="tutorial-score-grid">
            <div class="tutorial-score-card">
                <h4>基础诊疗与手术加减分</h4>
                <div class="tutorial-score-row"><span>诊断正确 / 错误</span><span class="tutorial-score-val"><span class="score-pos">+50</span> / <span class="score-neg">-80</span></span></div>
                <div class="tutorial-score-row"><span>治疗正确 / 错误</span><span class="tutorial-score-val"><span class="score-pos">+40</span> / <span class="score-neg">-60</span></span></div>
                <div class="tutorial-score-row"><span>危重稳定 / 跨科会诊</span><span class="tutorial-score-val"><span class="score-pos">+30</span> / <span class="score-pos">+20</span></span></div>
                <div class="tutorial-score-row"><span>无指征手术 / 候诊离开</span><span class="tutorial-score-val score-neg">-60 / -30</span></div>
                <div class="tutorial-score-row"><span>有害 / 多余的额外治疗</span><span class="tutorial-score-val score-neg">-30 / -10</span></div>
                <div class="tutorial-score-note">基础分 1000，加上诊疗奖惩、完整性奖惩和当班评级，再乘以难度和提示倍率，向下取整，最低为 0 分。</div>
            </div>
            <div class="tutorial-score-card">
                <h4>诊断完整性 & 风险扣分</h4>
                <div class="tutorial-score-row"><span>完整性权重（换算百分制）</span><span class="tutorial-score-val">治45 · 诊25 · 检20${gameState.department === 'psychiatry' ? '' : ' · 查体10'}</span></div>
                <div class="tutorial-score-row"><span>恶化返院 / 不稳定出院</span><span class="tutorial-score-val"><span class="score-neg">-50</span> / <span class="score-neg">-30</span></span></div>
                <div class="tutorial-score-row"><span>危重死亡（基础扣分）</span><span class="tutorial-score-val"><span class="score-neg">-200</span></span></div>
                <div class="tutorial-score-row"><span>失败红线</span><span class="tutorial-score-val">${gameState.mode === 'endless' ? '无尽累计死亡 ≥ 3' : '闯关单班死亡 ≥ 2'}</span></div>
                <div class="tutorial-score-note">难度倍率：简单×0.8 · 普通×1.0 · 困难×1.1 · 地狱×1.25；星级：简单 400/700/900 · 其余 500/700/900。${starRule}</div>
            </div>
        </div>
        <div class="tutorial-hints-callout">
            <div class="tutorial-hints-copy">
                <div class="tutorial-hints-title">全流程提示可随时开关，已学技能跨班保留</div>
                <div class="tutorial-hints-desc">在<strong>「设置 → 提示」</strong>中随时可开启或关闭；本班一旦开启便按提示倍率结算。开启后详情页会展示<strong>临床提示摘要</strong>，并标出推荐检查、诊断、药物、仪器、会诊科室与手术指征（本班总分 ×0.80）。</div>
            </div>
            <label class="tutorial-hints-action">
                <span>立即开启新手提示</span>
                <button type="button" class="toggle-switch ${hintsOn ? 'on' : ''}" id="btnTutorialHintsToggle" aria-pressed="${hintsOn ? 'true' : 'false'}" aria-label="立即开启新手提示"></button>
            </label>
        </div>`;
}
