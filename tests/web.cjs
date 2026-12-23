// With Playwright installed: CHROMIUM=/path/to/chrome node tests/web.cjs
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const url = pathToFileURL(path.resolve(__dirname, '../index.html')).href;
const key = 'com.antares.clinic-in-session.web.demo-v1';

async function checkPatientSheet(page) {
    await page.evaluate(async () => {
        const sheet = document.querySelector('#leftNarrative');
        const scroll = document.querySelector('#narrativeScroll');
        const actions = document.querySelector('#patientWorkbench');
        const bar = document.querySelector('#test-browser-toolbar');
        const viewport = window.visualViewport;
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        const check = (condition, message) => { if (!condition) throw Error(message); };
        await Promise.all(sheet.getAnimations({subtree:true}).filter(a =>
            a.effect.getComputedTiming().endTime !== Infinity).map(a => a.finished));
        const exam = rect('#btnExam');
        const care = rect('#btnCareJump');
        const review = rect('#btnReassessment, #btnWardPlan');
        const finish = rect('.btn-exit-full');
        check(Math.abs(exam.width-care.width)<1 && Math.abs(exam.width-review.width)<1 &&
            care.height===exam.height && review.height===exam.height, 'Care actions must be single cells');
        check(care.top===review.top && review.top===finish.top && finish.width>=2*exam.width,
            'Exit must occupy the right half of the third row');
        const extra = document.createElement('div');
        extra.style.height = '1200px';
        scroll.append(extra);
        const nameTop = rect('.drawer-bar-name').top;
        scroll.scrollTop = 140;
        actions.scrollTop = 140;
        await frame();
        check(rect('.drawer-bar-name').top < nameTop && actions.scrollTop===0 &&
            rect('.btn-exit-full').top===finish.top, 'Only the patient record should scroll');
        scroll.scrollTop = 0;
        extra.remove();

        // Alternate between a native toolbar shrinking the visual viewport
        // and an overlay occupying the same pixels, including both at once.
        const saved = bar.style.height;
        try {
            for (const [top,bottom,overlay] of [[0,0,0],[6,18,0],[12,36,0],[18,56,56],[12,36,56],[6,18,18],[0,0,0]]) {
                bar.style.height = `${overlay}px`;
                Object.defineProperties(viewport, {
                    offsetTop: {configurable:true, value:top},
                    height: {configurable:true, value:innerHeight-top-bottom}
                });
                viewport.dispatchEvent(new Event('resize'));
                await frame();
                const header = rect('.game-header');
                const drawer = sheet.getBoundingClientRect();
                const exit = rect('.btn-exit-full');
                const edge = innerHeight - Math.max(bottom, overlay);
                check(Math.abs(header.top-top)<1 && Math.abs(drawer.top-header.bottom)<1,
                    'The department and clock must stay above the sheet');
                check(Math.abs(drawer.bottom-edge)<1 && exit.bottom<=edge && edge-exit.bottom<18,
                    `Expected bottom ${edge}, got drawer ${drawer.bottom}, exit ${exit.bottom} (toolbar ${overlay}, viewport inset ${bottom})`);
            }
        } finally {
            delete viewport.offsetTop;
            delete viewport.height;
            bar.style.height = saved;
            viewport.dispatchEvent(new Event('resize'));
            await frame();
        }
    });
}

async function run(browser, width, height, errors) {
    const touch = width < 1024;
    const context = await browser.newContext({
        viewport: {width, height}, isMobile: touch, hasTouch: touch, offline: true,
        reducedMotion: width === 390 ? 'no-preference' : 'reduce'
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5500);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    // A toolbar may intercept taps without changing the viewport or safe area.
    if (touch) await page.addInitScript(() => addEventListener('DOMContentLoaded', () => {
        const bar = document.createElement('div');
        bar.id = 'test-browser-toolbar';
        bar.style.cssText = 'position:fixed;inset:auto 0 0;height:56px;background:#333;z-index:2147483647;transition-property:none';
        document.body.append(bar);
    }));
    const checkClearance = async selector => {
        if (!touch) return;
        const el = page.locator(selector);
        await el.waitFor();
        await page.waitForFunction(sel => {
            const rect = document.querySelector(sel)?.getBoundingClientRect();
            return rect && rect.height >= 44 && rect.top >= 0 &&
                rect.bottom <= document.querySelector('#test-browser-toolbar').getBoundingClientRect().top;
        }, selector);
    };
    const press = async locator => locator.first()[touch ? 'tap' : 'click']();
    const click = selector => press(page.locator(selector));
    const wait = fn => page.waitForFunction(fn);
    const settle = () => page.evaluate(async () => { await sequence; });
    const more = async () => { if (touch) await click('#btnMobileMore'); };
    const closeDrawer = async () => { if (touch) await click('#btnCloseDrawer'); };
    const pick = async i => {
        const slot = await page.evaluate(i => snapshot.patients[i].slot, i);
        await click(`[data-slot="${slot}"]`);
        if (touch) await page.waitForSelector('#leftNarrative.drawer-open');
    };
    const standby = async () => {
        await more();
        await click('#btnStandby30');
        await settle();
    };
    try {
        await page.goto(url);
        await page.waitForSelector('#btnCampaign');
        assert.equal(await page.textContent('.title-main h1'), '值班医生模拟器');
        assert.equal((await page.textContent('.title-english')).trim(), 'doctor simulator');
        assert.equal(await page.evaluate(() => snapshot.cases.length), 1082);
        await click('#btnCampaign');
        await click('[data-diff=easy]');
        await click('#btnDiffNext');
        await page.waitForSelector('[data-dept]');
        const limited = await page.evaluate(() => DUTY_DEPARTMENT_LOCK === 'psychiatry');
        const department = limited ? 'psychiatry' : 'general_surgery';
        assert.equal(await page.locator('[data-dept]:disabled').count(), limited ? 15 : 0);
        if (limited) {
            assert.equal(await page.locator('[data-dept]:enabled').getAttribute('data-dept'), 'psychiatry');
            await page.keyboard.press('ArrowRight');
            assert.equal(await page.evaluate(()=>document.activeElement.dataset.dept),'psychiatry');
        }
        await click(`[data-dept=${department}]`);
        await click('#btnDeptNext');
        await click('#btnTutorialDecline');
        await click('#btnStartShift');
        await page.waitForSelector('#btnDoctor');
        await settle();
        assert.equal(await page.evaluate(() => snapshot.department), department);
        await checkClearance('#btnDoctor');
        await checkClearance('#btnMobileMore');
        await click('#btnDoctor');
        await click('#btnSkills');
        await click('#modalClose');
        await click('#btnHudHelp');
        await click('#btnTutorialJumpScore');
        await click('#btnTutorialPrev');
        const skillsStep = page.locator('[data-step="doctor_skills"]');
        assert.equal(await skillsStep.locator('.tutorial-step-count').innerText(), '11 / 12');
        const lesson = await skillsStep.innerText();
        for (const text of ['医生状态','技能升级','洞察','直觉','熟练','60 / 140 / 240 金币']) assert(lesson.includes(text));
        await checkClearance('#btnTutorialNext');
        await click('#btnTutorialNext');
        await page.waitForSelector('[data-step="scoring_hints"]');
        await click('#btnTutorialNext');
        await settle();
        // Isolate the authored clinical fixture, not just its case index: random
        // other arrivals can die while the test waits for a surgery, ending the
        // campaign before the tested patient is discharged. Keep real care timing.
        await page.evaluate(({key, department}) => {
            const save = JSON.parse(localStorage.getItem(key));
            const expected = department === 'psychiatry' ? 'psy_anxiety_01' : 'gs_appendicitis_01';
            const caseIndex = snapshot.cases.findIndex(c => c.id === expected);
            if (caseIndex < 0 || !save.patients[0]) throw Error('Missing clinical test fixture');
            const c = snapshot.cases[caseIndex];
            const complexity = c.initialComplexity;
            save.patients = [{...save.patients[0], case:caseIndex, variant:0,
                slot:'op-01', status:'active', critical:false, countdown:0,
                unstable:false, stabilized:false, admitted:false, needs_admission:c.needsAdmission === true,
                complexity, severity:[-15,-30,-50,-70,-90].filter(n => complexity < n).length,
                face:c.initialFace, progression:0, deterioration:c.deteriorationInterval, wait:0}];
            save.next_arrival = 0;
            localStorage.setItem(key, JSON.stringify(save));
        }, {key,department});
        await page.reload();
        await click('#btnContinue');
        await page.waitForSelector('#btnDoctor');
        await pick(0);
        await checkClearance('#btnFinishDiagnosis, #btnDischarge');
        if (touch && limited) await checkPatientSheet(page);
        await click('#btnPhysicalExam');
        await settle();
        await click('#btnExam');
        const exam = await page.evaluate(() => getSelectedPatient().caseData.exams[0]);
        await page.fill('#examSearch', exam.displayName.slice(0,2));
        await click(`[data-exam-id="${exam.id}"]`);
        await checkClearance('#examConfirm');
        await click('#examConfirm');
        await settle();
        assert.equal(await page.evaluate(() => snapshot.patients[0].status), 'examining');
        await page.reload();
        await click('#btnContinue');
        await page.waitForSelector('#btnDoctor');
        for (let i=0; i<5 && await page.evaluate(()=>snapshot.patients[0].status==='examining'); i++) await standby();
        await pick(0);
        assert.equal(await page.evaluate(()=>getSelectedPatient().examsDone[0].result),exam.result);
        const c = await page.evaluate(()=>getSelectedPatient().caseData);
        await click('#btnDiag');
        await click(`[data-diag-id="${c.correctDiagnosisId}"]`);
        await checkClearance('#diagConfirm');
        await click('#diagConfirm');
        await settle();
        if (c.correctDrugIds.length) {
            await click('#btnDrug');
            for (const id of c.correctDrugIds) {
                await page.fill('#drugSearch', id);
                await click(`[data-drug-choice="${id}"]`);
            }
            await click('#drugSelected');
            await checkClearance('#drugConfirm');
            await click('#drugConfirm');
            await settle();
        }
        if (c.correctDeviceIds.length) {
            await click('#btnDevice');
            for (const id of c.correctDeviceIds) await click(`[data-device-choice="${id}"]`);
            await click('#devConfirm');
            await settle();
        }
        assert.equal(await page.evaluate(()=>getSelectedPatient().outcome), 'improved');
        if (await page.evaluate(()=>getSelectedPatient().slot.startsWith('op-'))) {
            await click('#btnTransfer');
            await press(page.getByRole('button',{name:'收治入院',exact:true}));
            await settle();
        }
        await click('#btnSurgery');
        if (limited) {
            await click('#surgeryCancel');
        } else {
            const operation = c.surgeryPlan.correctId;
            await click(`[data-surgery-id="${operation}"]`);
            await click('#surgeryConfirm');
            await settle();
            await closeDrawer();
            for (let i=0; i<6 && await page.evaluate(()=>snapshot.patients[0].surgery_until>0); i++) await standby();
            assert.equal(await page.evaluate(()=>snapshot.stats.successful_surgeries),1);
            await pick(0);
        }
        await click('#btnDischarge');
        await settle();
        assert.equal(await page.evaluate(()=>snapshot.patients[0].report.rawMax),limited ? 90 : 100);
        await more();
        await click('#btnMenuLeave');
        await press(page.getByRole('button',{name:'提前离岗',exact:true}));
        await click('#btnShiftReview');
        await page.waitForSelector('#reviewPatientChart');
        assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
        console.log(`${width}x${height} clinical flow OK`);
        if (width !== 390) return;

        // Isolate the remaining tests from the random draws in the flow above.
        await page.evaluate(async key => {
            const action = a => window.__TAURI__.core.invoke('action',{a});
            for (const {id} of DEPARTMENTS) {
                if (!isDutyDepartmentOpen(id)) {
                    const denied = await action({kind:'start',mode:'endless',department:id,level:1,difficulty:'normal'})
                        .then(()=>false, e=>e.message.includes('暂未开放'));
                    if (!denied) throw Error(`Closed department started: ${id}`);
                    continue;
                }
                const state = await action({kind:'start',mode:'endless',department:id,level:2,difficulty:'normal'});
                if (!state.patients.length || state.patients.some(p=>state.cases[p.case].department!==id)) throw Error(id);
            }
            const save = JSON.parse(localStorage.getItem(key));
            save.phase = 'handoff';
            save.early = false;
            save.level = 1;
            localStorage.setItem(key, JSON.stringify(save));
        },key);
        await page.reload();
        await page.waitForSelector('#btnCampaign');
        await page.evaluate(()=>{gameState.screen='handoff';renderScreen()});
        await click('#btnNextAction');
        await page.waitForSelector('[data-dept]');
        assert.equal(await page.locator('[data-dept]:disabled').count(), limited ? 15 : 0);
        await click(limited ? '[data-dept=psychiatry]' : '[data-dept=cardiology]');
        await click('#btnDeptNext');
        await click('#btnStartShift');
        await wait(()=>snapshot.level===2 && snapshot.phase==='game');
        assert.equal(await page.evaluate(()=>snapshot.department),limited ? 'psychiatry' : 'cardiology');
        assert.equal(await page.locator('.night-op-grid .slot-cell').count(),limited ? 4 : 2);
        console.log('Endless department selection OK');
    } catch (error) {
        console.error(width, await page.evaluate(()=>({scene:gameState.screen,phase:snapshot?.phase,now:snapshot?.now,modal:document.querySelector('.modal-header')?.innerText})));
        throw error;
    } finally {
        await context.close();
    }
}

// Exercise the shipped browser/WASM entry point, not just the source JSON.
async function checkCardiology(browser, errors) {
    const context = await browser.newContext({viewport:{width:1366,height:768},offline:true,reducedMotion:'reduce'});
    const page = await context.newPage();
    page.setDefaultTimeout(6500);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const caseId = 'card_hfpef_02';
    const cardiologyCases = require('../database/cardiology/cases.json');
    const optionalResult = require('../database/cardiology/exams.json').resultsByCase[caseId].nt_probnp;
    const coreResult = cardiologyCases.find(c => c.id === caseId).exams.find(e => e.id === 'echo').result;
    const click = selector => page.locator(selector).first().click();
    const settle = () => page.evaluate(async () => { await sequence; });
    try {
        await page.goto(url);
        await click('#btnCampaign');
        await click('[data-diff=easy]');
        await click('#btnDiffNext');
        await click('[data-dept=cardiology]');
        await click('#btnDeptNext');
        await click('#btnTutorialDecline');
        await click('#btnStartShift');
        await page.waitForSelector('#btnDoctor');
        await settle();
        assert.equal(await page.evaluate(() => snapshot.department), 'cardiology');
        assert.equal(await page.evaluate(() => snapshot.cases.filter(c => c.department === 'cardiology').length), 58);

        // Fix the fixture index without bypassing the real UI actions. This exercises loading
        // a real persisted patient index on a new session, not a display-only injected view.
        const slot = await page.evaluate(({key, caseId}) => {
            const save = JSON.parse(localStorage.getItem(key));
            const index = snapshot.cases.findIndex(c => c.id === caseId);
            const p = save.patients.find(p => p.status === 'active');
            if (index < 0 || !p) throw Error('No stable cardiology fixture available');
            save.patients = [{...p, case: index, slot: 'op-01', critical: false, unstable: false,
                needs_admission: false, admitted: false, countdown: 0, progression: 0, deterioration: 90,
                age: 73, face: 'F2', complexity: -26, severity: 1, variant: 0}];
            save.settings.hintsEnabled = true;
            localStorage.setItem(key, JSON.stringify(save));
            return 'op-01';
        }, {key, caseId});
        const pick = () => click(`[data-slot="${slot}"]`);
        await page.reload();
        await click('#btnContinue');
        await page.waitForSelector('#btnDoctor');
        await pick();
        const state = await page.evaluate(() => {
            const p = getSelectedPatient();
            return {
                id: p.caseData.id, title: p.caseData.title,
                exams: p.examsDone.length,
                surgeryHint: p.options.surgery.some(s => s.hint),
                hintIds: p.options.exam.filter(e => e.hint).map(e => e.id),
                allExamIds: p.options.exam.map(e => e.id)
            };
        });
        assert.equal(state.id, caseId);
        assert.equal(state.exams, 0);
        assert.equal(state.surgeryHint, false, 'A new nonsurgical patient must not inherit an operation');
        assert(state.hintIds.includes('echo'));
        assert(state.allExamIds.includes('nt_probnp'));
        assert(!state.hintIds.includes('nt_probnp'));
        assert(!state.allExamIds.includes('phq9'));
        assert((await page.locator('#leftNarrative').innerText()).includes('步行上坡气促'));
        assert(!(await page.locator('#leftNarrative').innerText()).includes(optionalResult));
        assert(!(await page.locator('#leftNarrative').innerText()).includes(coreResult));

        await click('#btnExam');
        await page.fill('#examSearch','超声心动图');
        await click('[data-exam-id="echo"]');
        await page.fill('#examSearch','nt_probnp');
        await click('[data-exam-id="nt_probnp"]');
        await click('#examConfirm');
        await settle();
        // The engine releases the bed while exams are pending, and may assign a new bed on return.
        const pending = await page.evaluate(() => snapshot.patients[0]);
        assert.equal(pending.status,'examining');
        assert.equal(pending.exams.length,0);
        for (let i=0; i<5 && await page.evaluate(() =>
            ['examining','waiting'].includes(snapshot.patients[0]?.status)); i++) {
            await click('#btnStandby30');
            await settle();
        }
        const returned = await page.evaluate(() => snapshot.patients[0]);
        assert.equal(returned.status, 'active');
        await click(`[data-slot="${returned.slot}"]`);
        const done = await page.evaluate(() => Object.fromEntries(getSelectedPatient().examsDone.map(e=>[e.id,e.result])));
        assert.equal(done.echo,coreResult);
        assert.equal(done.nt_probnp,optionalResult);
        const resultText = await page.locator('#patientExamResults, #leftNarrative .chart-results:not(.chart-operations)').first().innerText();
        assert(resultText.includes(coreResult));
        assert(resultText.includes(optionalResult));
        console.log('Cardiology: shift, saved case index, and scheduled core/optional reports OK');
    } finally {
        await context.close();
    }
}

(async()=>{
    const browser = await chromium.launch({executablePath:process.env.CHROMIUM});
    const errors = [];
    try {
        const results = await Promise.allSettled([[390,844],[320,568],[844,390],[1366,768]].map(([w,h])=>run(browser,w,h,errors)));
        assert.deepEqual(errors,[]);
        for (const r of results) if (r.status==='rejected') console.error(r.reason);
        assert(results.every(r=>r.status==='fulfilled'));
        await checkCardiology(browser, errors);
        assert.deepEqual(errors,[]);
    } finally {
        await browser.close();
    }
})().catch(e=>{console.error(e);process.exitCode=1});
