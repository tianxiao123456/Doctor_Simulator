const {dismissStartupAnnouncement} = require('../support/browser.cjs');
// Actual browser + native engine: a waiting chart cannot be jumped to just
// because a notification refers to it. Fixed RNG replays a full outpatient bed.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const url = pathToFileURL(path.join(__dirname, '../..', 'index.html')).href;
const settle = page => page.evaluate(async () => { await sequence; await sequence; });

async function boot(browser) {
    const context = await browser.newContext({
        offline:true, reducedMotion:'reduce', viewport:{width:1366,height:850}
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
        Crypto.prototype.getRandomValues = function(bytes) { bytes.fill(21); return bytes; };
    });
    await page.goto(url);await dismissStartupAnnouncement(page);
    await page.waitForSelector('#btnCampaign');
    await settle(page);
    return {context,page};
}

async function start(page, difficulty='normal') {
    await page.evaluate(async difficulty => await dispatch({
        kind:'start', mode:'campaign', department:'psychiatry', difficulty, level:1
    }), difficulty);
    await settle(page);
}

async function enableKeepUnread(page, enabled) {
    await page.evaluate(async enabled => await saveSettings({keepUnreadInStack:enabled}), enabled);
    assert.equal(await page.evaluate(() => snapshot.settings.keepUnreadInStack), enabled);
}

async function clickActiveNotification(browser, enabled) {
    const {context,page} = await boot(browser);
    try {
        await enableKeepUnread(page, enabled);
        await start(page);
        const before = await page.evaluate(() => {
            const card = document.querySelector('[data-notif-type=admit]');
            const n = gameState.notifications.find(n => n.id === card?.dataset.notifId);
            const p = n && gameState.patients.find(p => p.uid === n.patientId);
            return {id:n?.id, noticeId:n?.noticeId, patient:p?.uid, status:p?.status, unread:getUnreadNoticeCount()};
        });
        assert.equal(before.status,'active');
        assert(before.noticeId > 0 && before.unread > 0);
        await page.locator(`[data-notif-id="${before.id}"]`).click();
        const after = await page.evaluate(id => ({
            chart:getSelectedPatient()?.uid, read:gameState.readNoticeIds.has(id),
            unread:getUnreadNoticeCount(), badge:Number(document.getElementById('hudMsgboxBadge').textContent||0)
        }), before.noticeId);
        assert.deepEqual(after,{
            chart:before.patient, read:!enabled,
            unread:before.unread-(enabled?0:1), badge:before.unread-(enabled?0:1)
        });
    } finally { await context.close(); }
}

async function clickWaitingNotification(browser) {
    const {context,page} = await boot(browser);
    try {
        await enableKeepUnread(page,true);
        // First encounter warms the deterministic RNG, then wait on a fresh
        // Easy shift until real capacity is exceeded. No forged patients/save.
        await start(page);
        await page.evaluate(async () => {
            await dispatch({kind:'exam',i:0,choices:['tsh']});
            await dispatch({kind:'finish'});
        });
        await start(page,'easy');
        const before = await page.evaluate(async () => {
            let steps=0;
            while (!gameState.patients.some(p=>p.status==='waiting') &&
                snapshot.phase==='game' && steps++<24) await dispatch({kind:'standby_until_event'});
            const n = gameState.notifications.find(n=>n.type==='admit' && n.noticeId>0 &&
                gameState.patients.some(p=>p.uid===n.patientId&&p.status==='waiting'));
            // A simultaneous warning may be stacked above the arrival.
            // Expire only those cards, using the same UI dismissal path as timers.
            let above=0;
            while(n && document.querySelector('[data-notif-id]')?.dataset.notifId!==n.id && above++<6) {
                const top=document.querySelector('[data-notif-id]')?.dataset.notifId;
                if (!top) break;
                dismissNotification(top,false);
            }
            const waiting=n&&gameState.patients.find(p=>p.uid===n.patientId);
            const existing = gameState.patients.find(p=>p.status==='active');
            return {id:n?.id, noticeId:n?.noticeId, patient:waiting?.uid, name:waiting?.name,
                active:existing?.uid, slot:existing?.slotKey, now:snapshot.now, unread:getUnreadNoticeCount(),
                visible:n?.id===document.querySelector('[data-notif-id]')?.dataset.notifId};
        });
        assert.equal(before.now,950);
        assert(before.patient && before.noticeId>0 && before.visible, JSON.stringify(before));
        await page.locator(`[data-slot="${before.slot}"]`).click();
        assert.equal(await page.evaluate(()=>getSelectedPatient()?.uid),before.active);
        await page.locator(`[data-notif-id="${before.id}"]`).click();
        const after = await page.evaluate(id=>({
            selected:gameState.selectedPatientId, chart:getSelectedPatient()?.uid,
            read:gameState.readNoticeIds.has(id), unread:getUnreadNoticeCount(),
            badge:Number(document.getElementById('hudMsgboxBadge').textContent||0)
        }),before.noticeId);
        assert.deepEqual(after,{
            selected:before.active, chart:before.active, read:true,
            unread:before.unread-1, badge:before.unread-1
        },'pending bed cannot jump or preserve unread like an active chart');
        await page.locator('#btnHudMsgbox').click();
        const waitingRow = page.locator('.msgbox-item').filter({hasText:before.name}).filter({hasText:'候诊队列'});
        assert.equal(await waitingRow.count(),1,'real queued notice is retained in message box');
        assert.equal(await waitingRow.evaluate(el=>el.classList.contains('is-clickable')),false);
        assert.equal(await waitingRow.getAttribute('data-msg-patient'),null);
        assert(await page.locator('.msgbox-item.is-clickable').count()>0,'active notices remain clickable');
        assert.equal(await page.evaluate(()=>getUnreadNoticeCount()),0);
        await page.locator('#msgboxClose').click();
        // Rendering controls: generate UI-only urgent cards for the same real
        // waiting and active patients. A waiting card may be read/dismissed,
        // but must not advertise an unavailable chart jump.
        const urgent = await page.evaluate(({active,patient,slot})=>{
            pushNotification('return_urgent',patient,'waiting','等待床位',null,{silent:true});
            const waitingText=document.querySelector('[data-notif-type=return_urgent]')?.textContent;
            pushNotification('return_urgent',active,slot,'返院',null,{silent:true});
            const activeText=document.querySelector('[data-notif-type=return_urgent]')?.textContent;
            return {waitingText,activeText};
        },before);
        assert.match(urgent.waitingText,/等待床位/);
        assert.doesNotMatch(urgent.waitingText,/点击立即查看/);
        assert.match(urgent.activeText,/点击立即查看/);
    } finally { await context.close(); }
}

// A late examination notification for an unavailable patient must never
// scroll the already-open report of a different patient.
async function unavailableLabDoesNotScrollOtherChart(browser) {
    const {context,page} = await boot(browser);
    try {
        await start(page);
        const fixture = await page.evaluate(async ()=>{
            await dispatch({kind:'exam',i:0,choices:['tsh']});
            for(let i=0;i<12 && snapshot.patients[0].status!=='active';i++)
                await dispatch({kind:'standby_until_event'});
            const target=snapshot.patients.findIndex((p,i)=>i!==0 && p.status==='active' && snapshot.options[i].exam.length>0);
            if (target<0) throw Error('expected another active native patient');
            await dispatch({kind:'exam',i:target,choices:[snapshot.options[target].exam[0].id]});
            selectPatient('0',snapshot.patients[0].slot);
            const exam=document.querySelector('[role=tab][data-kind=lab],[role=tab][data-kind=imaging]');
            if (!exam || snapshot.patients[target].status!=='examining') throw Error('expected an open completed chart and another unavailable chart');
            window.reviewScrolled=0;
            exam.scrollIntoView=()=>{window.reviewScrolled++;};
            // UI-only late-delivery control on two native patient records.
            pushNotification('lab',String(target),'','检查动态',null,{silent:true});
            const id=document.querySelector('[data-notif-type=lab]')?.dataset.notifId;
            return {id,target};
        });
        assert(fixture.id);
        await page.locator(`[data-notif-id="${fixture.id}"]`).click();
        assert.deepEqual(await page.evaluate(()=>({
            chart:getSelectedPatient()?.uid, scrolled:window.reviewScrolled, folder:document.querySelector('#patientFolderTabsHost [role=tab][aria-selected=true]')?.dataset.kind
        })),{chart:'0',scrolled:0,folder:'chart'});
    } finally { await context.close(); }
}

(async () => {
    const browser = await chromium.launch(process.env.CHROMIUM ? {executablePath:process.env.CHROMIUM} : {});
    try {
        await clickActiveNotification(browser,false);
        await clickActiveNotification(browser,true);
        console.log('active notifications: keep-unread off and on both PASS');
        await clickWaitingNotification(browser);
        console.log('waiting notification: no chart jump, read, message-box row not clickable PASS');
        await unavailableLabDoesNotScrollOtherChart(browser);
        console.log('unavailable lab: no jump or scroll of other chart PASS');
    } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
