const assert = require('node:assert/strict');
const {launchClinicBrowser,createClinicContext,clinicUrl,settleAction} = require('../support/browser.cjs');
const {SAVE_KEY} = require('../support/wasm.cjs');

// Test actual rendered line boxes, not just the nominal CSS grid tracks.
async function assertAnnouncementLayout(page,label) {
  await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
  const g=await page.locator('.modal-panel--announcement').evaluate(panel=>{
    const rect=el=>{const r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height};};
    const textRect=el=>{const range=document.createRange();range.selectNodeContents(el);return rect(range);};
    const title=panel.querySelector('.announcement-title'), body=panel.querySelector('.announcement-text'),
      art=panel.querySelector('.announcement-art'), image=art.querySelector('img'), done=panel.querySelector('#announcementDone');
    return {panel:rect(panel),title:rect(title),body:rect(body),titleText:textRect(title),bodyText:textRect(body),
      art:rect(art),image:rect(image),done:rect(done),viewport:{width:innerWidth,height:innerHeight},
      artOverflow:getComputedStyle(art).overflow,
      ratio:parseFloat(getComputedStyle(title).fontSize)/parseFloat(getComputedStyle(body.querySelector('p')).fontSize)};
  });
  const inside=(a,b)=>a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1;
  const msg=label+': '+JSON.stringify(g);
  assert(Math.abs(g.panel.width/g.panel.height-16/9)<.025,msg);
  assert(Math.abs(g.ratio-4)<.01,msg);
  for(const key of ['title','body','titleText','bodyText','art','image','done']) assert(inside(g[key],g.panel),key+' clipped: '+msg);
  assert(g.title.bottom<=g.body.top+.5&&g.body.bottom<=g.art.top+.5&&g.art.bottom<=g.done.top+.5,'row overlap: '+msg);
  assert(g.titleText.bottom<=g.bodyText.top+.5&&g.bodyText.bottom<=g.art.top+.5,'painted text overlaps artwork: '+msg);
  assert(g.image.height>0&&g.image.width>0&&inside(g.image,g.art)&&g.artOverflow==='hidden','art must stay in its bounded slot: '+msg);
  assert(g.panel.left>=-1&&g.panel.right<=g.viewport.width+1&&g.panel.top>=-1&&g.panel.bottom<=g.viewport.height+1,'panel outside viewport: '+msg);
}

async function testAnnouncementResizes(browser) {
  const sizes=[[1366,800],[320,568],[390,844],[844,390],[568,320],[1024,600],[1920,1080],
    [1920,420],[320,320],[280,640],[2560,1440],[240,360],[667,240],[1366,800]];
  const context=await createClinicContext(browser,{viewport:{width:1366,height:800}});
  try {
    const page=await context.newPage();
    await page.goto(clinicUrl);await page.waitForSelector('#announcementDone');
    for(const language of ['zh-CN','en']) {
      // Change the same actual localized strings and document language used by the startup modal.
      await page.evaluate(lang=>{
        document.documentElement.lang=lang;
        for(const [selector,key] of [['.announcement-title','announcement.title'],['.announcement-text p','announcement.recent'],['#announcementDone','announcement.ack']])
          document.querySelector(selector).textContent=I18N_MESSAGES[lang][key];
      },language);
      for(const [width,height] of sizes) {
        await page.setViewportSize({width,height});
        await assertAnnouncementLayout(page,language+' '+width+'x'+height);
      }
      // Deliberate narrow copy stress: body reflows and the art slot yields its height.
      await page.locator('.announcement-text').evaluate(el=>el.style.width='52%');
      await assertAnnouncementLayout(page,language+' wrapped body');
      await page.locator('.announcement-text').evaluate(el=>el.style.removeProperty('width'));
    }
    console.log('Naiwa responsive announcement: 28 resize states + 2 wrapped-text cases PASS');
    // A persisted UI zoom also applies to the announcement on the next document load.
    await page.setViewportSize({width:844,height:390});
    await page.click('#announcementDone');
    await page.waitForSelector('#announcementDone',{state:'detached'});
    await page.click('#btnSettings');
    await page.click('[data-seg-key="fontScale"][data-seg-val="125"]');
    await settleAction(page);
    await page.reload();
    await page.waitForSelector('#announcementDone');
    assert.equal(await page.evaluate(()=>snapshot.settings.fontScale),125);
    await assertAnnouncementLayout(page,'844x390 at 125%');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'announcementDone');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#announcementDone',{state:'detached'});
    console.log('Naiwa 125% landscape and keyboard acknowledgement PASS');
  } finally {await context.close();}
}

(async()=>{
  const browser=await launchClinicBrowser();
  try {
    await testAnnouncementResizes(browser);
    for (const width of [1366,320,390]) {
      const context=await createClinicContext(browser,{viewport:{width,height:800},hasTouch:width<400,isMobile:width<400,reducedMotion:width<400?'reduce':'no-preference'});
      try {
        const page=await context.newPage();
        const requests=[],failedAssets=[];
        page.on('request',r=>requests.push(r.url()));
        page.on('requestfailed',r=>{if(/naiwa-(?:brush|mincho|stamp|laugh|hola)/.test(r.url()))failedAssets.push(r.url());});
        await page.goto(clinicUrl);
        await page.waitForSelector('#announcementDone');
        await page.keyboard.press('Escape');
        assert(await page.locator('#announcementDone').isVisible(),'Escape does not bypass acknowledgment');
        const geometry=await page.locator('.modal-panel--announcement').evaluate(panel=>{
          const box=panel.getBoundingClientRect();
          const title=getComputedStyle(panel.querySelector('.announcement-title'));
          const body=getComputedStyle(panel.querySelector('.announcement-text p'));
          return {width:box.width,height:box.height,title:parseFloat(title.fontSize),body:parseFloat(body.fontSize),
            titleText:panel.querySelector('.announcement-title').textContent,bodyText:panel.querySelector('.announcement-text p').textContent,
            close:panel.querySelector('#modalClose')!==null,scroll:panel.scrollHeight>panel.clientHeight+1};
        });
        assert(Math.abs(geometry.width/geometry.height-16/9)<0.025 && !geometry.scroll);
        assert(Math.abs(geometry.title/geometry.body-4)<0.01);
        assert.equal(geometry.titleText,'震撼美味奶蛙公告');
        assert.equal(geometry.bodyText,'游戏现已更新限定奶蛙皮肤，任意科室全通关即可直接领取，不限难度！！！');
        assert(!geometry.close);
        await assertAnnouncementLayout(page,'fresh startup '+width);
        const fonts=await page.evaluate(async()=>{
          const brush=await document.fonts.load('24px "Naiwa Brush"','震撼美味奶蛙公告');
          const mincho=await document.fonts.load('14px "Naiwa Mincho"','游戏现已更新限定奶蛙皮肤，任意科室全通关即可直接领取，不限难度！！！');
          return [brush[0]?.status,mincho[0]?.status];
        });
        assert.deepEqual(fonts,['loaded','loaded'],'offline font subsets load');
        await page.evaluate(async()=>{
          for (const [kind,min,max] of [['stamp',.20,.30],['laugh',2.97,3.08],['hola',1.70,1.80]]) {
            const a=new Audio(NAIWA_SFX_ASSETS[kind]);
            await new Promise((resolve,reject)=>{a.addEventListener('canplaythrough',resolve,{once:true});a.addEventListener('error',()=>reject(a.error),{once:true});a.load();});
            if(a.duration<min||a.duration>max||a.readyState<3) throw Error(kind+' audio must decode locally, duration='+a.duration);
          }
        });
        // Genuine media playback after the trusted Escape or pointer activation.
        await page.mouse.click(2,2);
        await page.waitForFunction(()=>naiWaSfx.announcementPlaying &&
          naiWaSfx.clips.announcement instanceof HTMLAudioElement &&
          naiWaSfx.clips.announcement.currentTime>0.05 && !naiWaSfx.clips.announcement.paused);
        assert(await page.evaluate(()=>naiWaSfx.clips.announcement.loop));
        await page.evaluate(()=>{const clip=naiWaSfx.clips.announcement;clip.currentTime=clip.duration-0.15;});
        await page.waitForFunction(()=>naiWaSfx.clips.announcement.currentTime<0.7 && !naiWaSfx.clips.announcement.paused);
        await page.evaluate(()=>{
          naiWaSfx.stopAnnouncement();
          if(!naiWaSfx.clips.announcement.paused || naiWaSfx.clips.announcement.loop) throw Error('real announcement loop not cleaned up');
          // Independent synthetic rejection fixture below exercises deterministic
          // fallback even when this browser allows playback without interaction.
          naiWaSfx.clips={};
          window.stampEvents=[];

          naiWaSfx.paths={laugh:'test-laugh.wav',hola:null,stamp:'test-stamp.wav'};
          let blocked=false;
          naiWaSfx.createClip=src=>({volume:1,currentTime:0,loop:false,pause(){stampEvents.push(['pause',src]);},play(){
            if(src==='test-laugh.wav'&&!blocked){blocked=true;stampEvents.push(['autoplay-blocked',src]);return Promise.reject(new DOMException('autoplay','NotAllowedError'));}
            stampEvents.push(['play',src,this.loop,performance.now()]);return Promise.resolve();
          }});
          naiWaSfx.startAnnouncement();
          const done=document.getElementById('announcementDone');
          const panel=done.closest('.modal-panel--announcement');
          const stamp=panel.querySelector('.announcement-stamp');
          const observed=window.stampObservation={clicks:0,trustedClick:false,flight:null,impact:null,repeat:null};
          done.addEventListener('click',event=>{
            observed.clicks++;
            if(observed.clicks===1){window.stampStart=performance.now();observed.trustedClick=event.isTrusted;}
          },true);
          // Capture the short-lived flight/impact phases in the page when the
          // classes actually change. Separate Playwright round trips can miss
          // the whole 100ms shake on busy CI runners, even on a correct UI.
          const phases=new MutationObserver(()=>{
            if(panel.classList.contains('announcement-stamping')&&!observed.flight){
              const box=panel.getBoundingClientRect();
              const animation=stamp.getAnimations().find(a=>['announcement-stamp-flight','announcement-stamp-reduced'].includes(a.animationName));
              observed.flight={disabled:done.isConnected&&done.disabled,
                visible:panel.isConnected&&box.width>0&&box.height>0&&getComputedStyle(panel).visibility==='visible',
                duration:animation?.effect.getTiming().duration,
                offsets:animation?.effect.getKeyframes().map(frame=>frame.offset)};
            }
            if(panel.classList.contains('announcement-impact')&&!observed.impact){
              const animation=panel.getAnimations().find(a=>a.animationName==='announcement-impact-shake');
              observed.impact={duration:animation?.effect.getTiming().duration,
                transforms:animation?.effect.getKeyframes().map(f=>f.transform)};
              // Attempt the same second activation on the real button while
              // the modal is still stamping, before it is automatically removed.
              const repeat={connected:done.isConnected,disabled:done.disabled,clicksBefore:observed.clicks};
              done.click();
              observed.repeat={...repeat,clicksAfter:observed.clicks};
            }
          });
          phases.observe(panel,{attributes:true,attributeFilter:['class']});
          const dismissal=new MutationObserver(()=>{
            if(!document.getElementById('announcementDone')){
              window.stampDismiss=performance.now();phases.disconnect();dismissal.disconnect();
            }
          });
          dismissal.observe(document.getElementById('modalContainer'),{childList:true});
        });
        await page.waitForFunction(()=>window.stampEvents.some(e=>e[0]==='autoplay-blocked') && !naiWaSfx.announcementAttempt);
        // Genuine trusted pointer gesture, outside the dialog; may retry audio
        // but cannot bypass acknowledgment.
        await page.mouse.click(2,2);
        await page.waitForFunction(()=>window.stampEvents.some(e=>e[0]==='play'&&e[1]==='test-laugh.wav'));
        assert(await page.locator('#announcementDone').isVisible());
        await page.locator('#announcementDone').click();
        await page.waitForSelector('#announcementDone',{state:'detached'});
        assert.equal(await page.locator('.modal-panel--announcement').count(),0,'the announcement panel is removed');
        const observed=await page.evaluate(()=>window.stampObservation);
        assert(observed.trustedClick,'acknowledgment uses a real trusted click');
        assert(observed.flight?.disabled,'acknowledgment is disabled during stamping');
        assert(observed.flight?.visible,'the stamping panel is visible');
        assert(observed.impact,'impact occurred while the panel was connected');
        assert.deepEqual(observed.repeat,{connected:true,disabled:true,clicksBefore:1,clicksAfter:1},'repeat activation is ignored during stamping');
        if(width>=400) {
          const flight=observed.flight;
          assert.equal(flight.duration,150);
          assert(Math.abs(flight.offsets[1]*150-87.5)<0.01,'80% travel occurs at 87.5ms');
          const shake=observed.impact;
          assert.equal(shake.duration,100);assert(shake.transforms.some(v=>v.includes('3px')),'entire popup incl. border shakes by 3px');
        }
        const stampEvents=await page.evaluate(()=>window.stampEvents);
        if(width>=400) {
          const track=await page.evaluate(()=>({start:window.stampStart,dismiss:window.stampDismiss,
            contact:window.stampEvents.find(e=>e[0]==='play'&&e[1]==='test-stamp.wav')[3]}));
          assert(track.contact-track.start>=140 && track.contact-track.start<=205,'stamp sound is at 150ms impact');
          assert(track.dismiss-track.contact>=90 && track.dismiss-track.contact<=150,'paper shake lasts nominally 100ms');
          assert(track.dismiss-track.start>=240 && track.dismiss-track.start<=355,'nominal total is 250ms incl contact shake');
        }
        assert.equal(stampEvents.filter(e=>e[0]==='play'&&e[1]==='test-stamp.wav').length,1);
        assert(stampEvents.some(e=>e[0]==='play'&&e[1]==='test-laugh.wav'&&e[2]===true));
        assert(stampEvents.some(e=>e[0]==='pause'&&e[1]==='test-laugh.wav'));
        assert.equal(await page.evaluate(()=>naiWaSfx.announcementActive),false);
        // Restore optional audio paths and channels before exercising in-game SFX.
        await page.evaluate(()=>{naiWaSfx.paths=NAIWA_SFX_ASSETS;naiWaSfx.clips={};});
        await page.evaluate(()=>dispatch({kind:'view'})); await settleAction(page);
        assert.equal(await page.locator('#announcementDone').count(),0,'engine view is not a new startup');
        await page.click('#btnSettings'); await page.click('[data-settings-tab=skin]');
        const nai=page.locator('[data-seg-val=naiwa]');
        assert(await nai.isDisabled());
        assert.match(await page.locator('#naiwaSkinCondition').textContent(),/8/);
        const preview=nai.locator('img');
        assert(await preview.evaluate(async el=>{await el.decode();return el.naturalWidth===416;}));
        const rect=await nai.boundingBox();
        assert(rect.x>=0 && rect.x+rect.width<=width+1,'locked card fits viewport');
        await page.click('#settingsClose');
        // Isolated test fixture: simulate the older format with true global
        // completion. The migration, pending flag, ack and persistence are real.
        await page.evaluate(async()=>{await dispatch({kind:'settings',settings:{hintsEnabled:false}});});
        await page.evaluate(key=>{
          const save=JSON.parse(localStorage.getItem(key));
          for (const field of ['naiwa_progress_version','naiwa_completed','naiwa_unlocked','naiwa_unlock_pending']) delete save[field];
          save.unlocked=8;save.progress=[2,2,2,2,2,2,2,2];localStorage.setItem(key,JSON.stringify(save));
        }, SAVE_KEY);
        await page.reload(); await page.waitForSelector('#announcementDone');
        await page.click('#announcementDone');
        await page.waitForSelector('#announcementDone',{state:'detached'});
        await page.waitForSelector('#naiwaUnlockDone');
        assert(await page.evaluate(()=>snapshot.naiwa_unlocked && snapshot.naiwa_unlock_pending));
        await page.click('#naiwaUnlockDone'); await settleAction(page);
        assert(!(await page.evaluate(()=>snapshot.naiwa_unlock_pending)));
        await page.click('#btnSettings'); await page.click('[data-settings-tab=skin]');
        assert(await nai.isEnabled());
        await nai.click(); await settleAction(page);
        assert.equal(await page.evaluate(()=>gameState.settings.patientFaceSkin),'naiwa');
        await page.click('#settingsClose');
        const faces=await page.evaluate(async()=>{
          return Promise.all(Array.from({length:10},async (_,i)=>{
            const box=document.createElement('div');
            box.innerHTML=portrait({name:'测试',faceId:'F'+i,severityTier:i});
            const img=box.firstElementChild;
            box.hidden=true;document.body.append(box);
            await img.decode();
            const result=[img.getAttribute('src'),img.naturalWidth,img.naturalHeight,getComputedStyle(img).imageRendering];
            box.remove();return result;
          }));
        });
        for(let i=0;i<10;i++) assert.deepEqual(faces[i],['web/assets/images/faces/naiwa-f'+i+'.png',416,416,'auto']);
        assert(requests.some(url=>url.includes('naiwa-laugh')) && requests.some(url=>url.includes('naiwa-hola')),'both supplied clips loaded locally');
        // Real media channel behavior in this isolated context; the prior settings
        // click is a trusted activation and actual play()/clock advances are checked.
        await page.evaluate(async()=>{
          naiWaSfx.paths=NAIWA_SFX_ASSETS;
          await naiWaSfx.play('laugh');
          await naiWaSfx.play('hola');
        });
        await page.waitForFunction(()=>['laugh','hola'].every(kind=>{
          const c=naiWaSfx.clips[kind];return c instanceof HTMLAudioElement && !c.paused && c.currentTime>.1;
        }));
        await page.evaluate(async()=>{
          const laugh=naiWaSfx.clips.laugh, hola=naiWaSfx.clips.hola;
          const before=hola.currentTime;
          await naiWaSfx.play('laugh');
          if(naiWaSfx.clips.laugh!==laugh || naiWaSfx.clips.hola!==hola || laugh.currentTime>.15 ||
            laugh.paused || hola.paused || hola.currentTime<before) throw Error('actual channel restart/overlap failure');
          // Missing-path test fixture. No replacement source or request.
          for(const clip of Object.values(naiWaSfx.clips))clip.pause();
          naiWaSfx.clips={};naiWaSfx.paths={laugh:null,hola:null,stamp:null};
          naiWaSfx.startAnnouncement();naiWaSfx.play('laugh');naiWaSfx.play('hola');
          if(naiWaSfx.announcementActive || Object.keys(naiWaSfx.clips).length) throw Error('null paths must do nothing');
        });
        // A deterministic mock complements actual media playback by asserting
        // the exact sequence of committed event handling and gain changes.
        const cues=await page.evaluate(()=>{
          const calls=[];
          naiWaSfx.paths={laugh:'laugh.wav',hola:'hola.wav'};
          naiWaSfx.createClip=(src)=>({volume:1,currentTime:1,pause(){calls.push(['pause',src]);},play(){calls.push(['play',src,this.currentTime,this.volume]); return Promise.resolve();}});
          gameState.settings.sfx=true;gameState.settings.masterVolume=50;gameState.settings.sfxVolume=80;
          naiWaSfx.committed({naiwa_unlocked:true,naiwa_events:[{kind:'laugh'},{kind:'hola'},{kind:'laugh'}]},{kind:'drug'});
          naiWaSfx.committed({naiwa_unlocked:true,naiwa_events:[{kind:'laugh'}]},{kind:'view'});
          gameState.settings.sfx=false;
          naiWaSfx.syncVolume(); naiWaSfx.play('laugh');
          return calls;
        });
        assert.deepEqual(cues,[['pause','laugh.wav'],['play','laugh.wav',0,0.4],['pause','hola.wav'],['play','hola.wav',0,0.4],['pause','laugh.wav'],['play','laugh.wav',0,0.4],['pause','laugh.wav'],['pause','hola.wav']]);
        await page.reload();await page.waitForSelector('#announcementDone');await page.click('#announcementDone');await page.waitForSelector('#announcementDone',{state:'detached'});
        assert.equal(await page.evaluate(()=>gameState.settings.patientFaceSkin),'naiwa');
        assert.equal(await page.locator('#naiwaUnlockDone').count(),0,'acknowledged unlock does not replay');
        assert.deepEqual(failedAssets,[],'no missing local fonts or supplied audio requests');
      } finally {await context.close();}
      console.log('Naiwa desktop/mobile '+width+' PASS');
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
