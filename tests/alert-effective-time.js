// #18 示警有效時間：node alert-effective-time.js（需 localhost:8765）
const {chromium}=require('playwright');const fs=require('fs');
const SH='/mnt/project-files/reviews/shots-alert-effective-time/';fs.mkdirSync(SH,{recursive:true});let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const H=3600e3;
(async()=>{const b=await chromium.launch();
 const ctx=await b.newContext({viewport:{width:390,height:844}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(700);
 // ---- 單元：classifyAlert(a, now) ----
 const U=await p.evaluate((H)=>{const now=Date.parse('2026-11-21T14:00:00+08:00');const iso=t=>new Date(t).toISOString();
  const base={title:'臺北市 豪雨特報',summary:'',author:'氣象署'};
  const C=(o)=>classifyAlert(Object.assign({},base,o),now);
  return {
   s1:C({updated:iso(now-20*H),expires:iso(now+3*H),msgType:'Alert',status:'Actual'}),
   s2:C({updated:iso(now-1*H),expires:iso(now-1*H),msgType:'Alert',status:'Actual'}),
   s3:C({updated:iso(now-20*H),expires:null}),
   s4:C({updated:iso(now-2*H),expires:null}),
   s5:C({updated:iso(now-1*H),effective:iso(now+2*H),expires:iso(now+20*H)}),
   s6c:C({updated:iso(now-1*H),msgType:'Cancel',status:'Actual'}),
   s6e:C({updated:iso(now-1*H),msgType:'Alert',status:'Exercise'}),
   s6t:C({updated:iso(now-1*H),msgType:'Alert',status:'Test'}),
   s6r:C({updated:iso(now-1*H),msgType:'Error',status:'Actual'}),
   s7:C({updated:iso(now-1*H),msgType:'',status:''}),
   s8s:C({updated:iso(now-1*H),status:'System'}),
   s8a:C({updated:iso(now-1*H),msgType:'Ack'}),
   contra:C({updated:iso(now-2*H),effective:iso(now+5*H),expires:iso(now-1*H)}),
   contraOld:C({updated:iso(now-20*H),effective:iso(now+5*H),expires:iso(now-1*H)}),
   nan:C({updated:iso(now-20*H),expires:'not-a-date'}),
   legacy:C({updated:iso(now-2*H)}),
   legacyOld:C({updated:iso(now-13*H)}),
   clockFast5:C({updated:iso(now-20*H),expires:iso(now-5*60e3)}),
   clockFast15:C({updated:iso(now-20*H),expires:iso(now-15*60e3)}),
   cancelOld:C({updated:iso(now-20*H),msgType:'Cancel'}),
   lower:C({updated:iso(now-1*H),status:' exercise '}),
  };},H);
 const L=(x,list,active)=>x.list===list&&x.active===active;
 ok(L(U.s1,true,true)&&/^有效到 /.test(U.s1.timeNote),'情境1 expires 未到、更新 20 小時前 → 列、算有示警 '+U.s1.timeNote);
 ok(L(U.s2,false,false),'情境2 expires 已過 → 不列');
 ok(L(U.s3,false,false),'情境3 expires null、20 小時前 → 不列');
 ok(L(U.s4,true,true)&&U.s4.timeNote==='','情境4 expires null、2 小時前 → 列');
 ok(L(U.s5,true,true)&&/起生效$/.test(U.s5.timeNote),'情境5 effective 未到 → 列、標起生效 '+U.s5.timeNote);
 ok(L(U.s6c,true,false)&&U.s6c.tag==='已取消','情境6 Cancel → 列、不算、已取消');
 ok(L(U.s6e,true,false)&&U.s6e.tag==='演習','情境6 Exercise → 演習');
 ok(L(U.s6t,true,false)&&U.s6t.tag==='測試','情境6 Test → 測試');
 ok(L(U.s6r,true,false)&&U.s6r.tag==='前一則已更正','Error → 前一則已更正、不算');
 ok(L(U.s7,true,true),'情境7 status、msgType 空 → 當成真的示警');
 ok(L(U.s8s,false,false)&&L(U.s8a,false,false),'情境8 System、Ack → 不列');
 ok(L(U.contra,true,true),'矛盾（effective 晚於 expires）、2 小時前 → expires 當讀不懂，照 12 小時規則列');
 ok(L(U.contraOld,false,false),'矛盾、20 小時前 → 照 12 小時規則不列');
 ok(L(U.nan,false,false)&&L(U.legacy,true,true)&&L(U.legacyOld,false,false),'NaN 與舊快取 → 12 小時規則');
 ok(L(U.clockFast5,true,true),'手機時間快 5 分鐘（expires 看起來過了 5 分鐘）→ 仍列');
 ok(L(U.clockFast15,false,false),'expires 過了 15 分鐘 → 不列');
 ok(L(U.cancelOld,false,false),'中性項目也套時間：20 小時前的已取消 → 不列');
 ok(L(U.lower,true,false)&&U.lower.tag==='演習','大小寫與空白不影響');
 // ---- 畫面 ----
 async function scene(w,alerts,tag){
  await p.setViewportSize({width:w,height:844});
  const r=await p.evaluate(({alerts})=>{window.fetchNcdrAlerts=()=>{};localStorage.setItem('camp_gas_url','https://script.google.com/macros/s/TEST/exec');
    alertsCache=alerts;alertsMeta={fetchedAt:new Date().toISOString(),lastAttemptOk:true,anomaly:false,truncated:false,limit:100};alertsLoading=false;
    selectedAlertCity='臺北市';switchTab('guide');setGuideSubMode('live');renderAlertViews();
    const box=document.getElementById('ncdr-alerts-box');box.scrollIntoView({block:'start'});
    return {text:box.innerText,heading:document.getElementById('ncdr-alerts-heading').textContent,ticker:document.getElementById('global-alert-ticker').style.display,tickerText:document.getElementById('global-alert-title').innerText,
      noScroll:document.documentElement.scrollWidth<=innerWidth,sirens:(box.querySelectorAll('.alert-item-inactive .alert-item-title').length?[...box.querySelectorAll('.alert-item-inactive .alert-item-title')].some(e=>e.textContent.includes('🚨')):false)};},{alerts});
  await p.waitForTimeout(150);await p.evaluate(()=>window.scrollBy(0,-170));await p.screenshot({path:SH+`${tag}-${w}.png`});return r;}
 const now=Date.now(),iso=t=>new Date(t).toISOString();
 for(const w of [360,390]){
  const r1=await scene(w,[{title:'臺北市 地震報告',summary:'演習用',author:'氣象署',updated:iso(now-3600e3),effective:null,expires:null,msgType:'Alert',status:'Exercise'},
                         {title:'臺北市 豪雨特報',summary:'取消',author:'氣象署',updated:iso(now-3600e3),effective:null,expires:null,msgType:'Cancel',status:'Actual'}],'only-inactive');
  ok(r1.text.includes('✅ 目前沒有【臺北市】的有效災害示警')&&r1.text.includes('以下不是有效的示警：')&&r1.text.includes('演習')&&r1.text.includes('已取消'),`${w} 只有演習、已取消 → ✅ 並列在下方`);
  ok(r1.ticker==='none',`${w} 中性項目不上跑馬燈`);ok(!r1.sirens,`${w} 中性項目沒有 🚨`);ok(r1.heading.includes('目前有效'),`${w} 標題寫目前有效`);ok(r1.noScroll,`${w} 沒有橫向捲動`);
  const r2=await scene(w,[{title:'臺北市 颱風警報',summary:'長期有效',author:'氣象署',updated:iso(now-20*3600e3),effective:iso(now-21*3600e3),expires:iso(now+6*3600e3),msgType:'Update',status:'Actual'},
                         {title:'臺北市 地震報告',summary:'演習用',author:'氣象署',updated:iso(now-3600e3),effective:null,expires:null,msgType:'Alert',status:'Exercise'}],'active-plus-exercise');
  ok(r2.text.includes('有示警 1 則')&&r2.text.includes('有效到')&&r2.text.includes('以下不是有效的示警：'),`${w} 20 小時前發布、仍有效的颱風警報有列出（#18 漏報）`);
  ok(r2.ticker!=='none'&&r2.tickerText.includes('目前共 1 則'),`${w} 跑馬燈「目前共 1 則」`);
  const r3=await scene(w,[{title:'臺北市 豪雨特報',summary:'舊快取',author:'氣象署',updated:iso(now-3600e3)}],'legacy-cache');
  ok(r3.heading.includes('近 12 小時')&&r3.tickerText.includes('近 12 小時共 1 則'),`${w} 舊快取沒新欄位 → 維持「近 12 小時」用字`);
 }
 // 釘選縣市
 const wc=await p.evaluate(()=>{alertsMeta={fetchedAt:new Date().toISOString(),lastAttemptOk:true,anomaly:false,truncated:false,limit:100};alertsLoading=false;alertsCache=[{title:'高雄市 演習',summary:'',author:'x',updated:new Date().toISOString(),expires:null,status:'Exercise'}];watchCities=['高雄市'];renderWatchCities();return document.getElementById('watch-city-summary').textContent;});
 console.log('watch:',wc);ok(wc.includes('高雄市')&&wc.includes('目前沒有有效災害示警'),'釘選縣市只有演習 → 目前沒有有效災害示警');
 ok(errs.length===0,'沒有頁面錯誤 '+errs.join('|'));
 await b.close();console.log(fail?fail+' FAIL':'ALL PASS');process.exit(fail?1:0);})();
