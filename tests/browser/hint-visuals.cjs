'use strict';
const assert = require('node:assert/strict');
const {test, before, after} = require('node:test');
const {launchClinicBrowser, openClinicPage} = require('../support/browser.cjs');

let browser;
before(async () => { browser = await launchClinicBrowser(); });
after(async () => { await browser?.close(); });

test('exam hints show state and actionable options without disclosing counts', async () => {
    const app = await openClinicPage({browser});
    try {
        const {page} = app;
        await app.actionAndWait({kind:'start', mode:'campaign', difficulty:'normal', department:'psychiatry', level:1});
        const observations = await page.evaluate(() => {
            const p = gameState.patients.find(p => p.status === 'active' && p.options.exam.some(e => e.hint));
            if (!p) throw Error('No active case with recommended exam');
            openExamModal(p.uid);
            const modal = document.querySelector('.modal-hint-banner').textContent;
            const marks = document.querySelectorAll('#examList .hint-highlight').length;
            const selected = document.querySelector('#examConfirm').textContent;
            closeModal();
            // The fixture varies only the input to the presenter, never the live save.
            const exams = Array.from({length:4}, (_,i) => ({id:'example'+i,hint:true}));
            const rows = [0,1,4].map(n => {
                const projection = {...p, options:{...p.options,exam:exams}, examsDone:exams.slice(0,n)};
                const strip = document.createElement('div');
                strip.innerHTML = buildWorkflowProgressHtml(getPatientWorkflowGuidance(projection));
                const badge = [...strip.querySelectorAll('.workflow-pill')].find(e=>e.textContent.includes('检查'));
                const tags = document.createElement('div');
                tags.innerHTML = buildPatientClinicalHintBanner(projection);
                return {label:badge.textContent.replace(/\s+/g,' ').trim(),done:badge.classList.contains('is-done'),
                    banner:tags.querySelector('.clinical-hint-chip').textContent};
            });
            return {rows,modal,marks,selected};
        });
        for (const [i,r] of observations.rows.entries()) {
            assert.equal(r.label, i === 2 ? '✓ 检查' : '• 检查');
            assert.equal(r.done, i === 2);
            assert.match(r.banner,i === 2 ? /^检查已齐$/ : /^待查$/);
        }
        assert.doesNotMatch(observations.modal,/\d/);
        assert.ok(observations.marks > 0);
        assert.match(observations.selected,/0 项/); // Own order count is not a hint.
    } finally { await app.close(); }
});

for (const width of [390,1833]) test('workflow pills use all available row width without a visible flow heading at '+width, async () => {
    const app=await openClinicPage({browser,contextOptions:{viewport:{width,height:849}}});
    try{
        const {page}=app;
        await app.actionAndWait({kind:'start',mode:'campaign',difficulty:'normal',department:'psychiatry',level:1});
        const slot=await page.evaluate(()=>gameState.patients.find(p=>p.status==='active').slotKey);
        await app.clickAndSettle('[data-slot="'+slot+'"]');
        if(width<1024)await page.waitForSelector('#leftNarrative.drawer-open');
        const result=await page.locator('#workflowProgressStrip').evaluate(strip=>{
            const pills=strip.querySelector('.workflow-pills'),s=getComputedStyle(strip);
            return {text:strip.innerText,pills:[...pills.querySelectorAll('.workflow-pill')].map(el=>el.textContent.replace(/\s+/g,' ').trim()),
                name:strip.getAttribute('aria-label'),role:strip.getAttribute('role'),
                available:strip.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight),
                width:pills.getBoundingClientRect().width};
        });
        assert.doesNotMatch(result.text,/流程/);
        assert.equal(result.name,'诊疗待完成进度');
        assert.equal(result.role,'group');
        for(const label of ['查体','检查','诊断','治疗'])
            assert.ok(result.pills.some(text=>text=== '• '+label || text==='✓ '+label),label+' remains visible');
        assert.ok(Math.abs(result.width-result.available)<=1,'workflow pills should fill available width');
        const before=await app.readSave();
        const shortcut=page.locator('.workflow-pill[data-focus-action="btnPhysicalExam"]');
        assert.ok(await shortcut.count());
        await shortcut.click();
        assert.ok(await page.locator('#btnPhysicalExam.workflow-ping').count());
        assert.equal(await app.readSave(),before,'workflow shortcut only locates an action');
    }finally{await app.close();}
});

for (const width of [390,1280]) test('term underline stays with its word and does not stretch lines at width '+width, async () => {
    const app = await openClinicPage({browser,contextOptions:{viewport:{width,height:800}}});
    try {
        const {page} = app;
        const result = await page.evaluate(() => {
            const block = document.createElement('section');
            block.className = 'info-block';
            // Pre-line flow and the live application font. Compare the same report before/after marking.
            const p = document.createElement('p');
            p.textContent = '术语：PANSS阳性量表。\n下一行';
            block.append(p); document.body.append(block);
            const baseline = p.getBoundingClientRect().height;
            markAbbreviations(p);
            const term = p.querySelector('button.abbrev-tip');
            const s = getComputedStyle(term);
            const delta = p.getBoundingClientRect().height - baseline;
            term.focus();
            return {text:term.textContent, style:s.textDecorationStyle, line:s.textDecorationLine,
                offset:s.textUnderlineOffset, border:s.borderBottomWidth, delta,
                focused:document.activeElement === term};
        });
        assert.equal(result.text,'PANSS');
        assert.deepEqual([result.line,result.style,result.offset,result.border],['underline','dotted','2px','0px']);
        assert.ok(Math.abs(result.delta) <= 0.02,'marking changed paragraph height by '+result.delta+'px');
        assert.ok(result.focused);
        await page.keyboard.press('Enter');
        await page.waitForSelector('.abbrev-popover');
    } finally { await app.close(); }
});
