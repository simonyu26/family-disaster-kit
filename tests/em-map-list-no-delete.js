// 緊急模式藏起點位刪除鍵、路線鍵 68px（P2）：node em-map-list-no-delete.js
const {chromium}=require('playwright');const SH='/mnt/project-files/reviews/shots-em-map-list/';let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const LOCS=[{id:'t1',type:'集合點',name:'測試公園',note:'虛構備註',lat:25.0330,lng:121.5430},{id:'t2',type:'避難所',name:'測試國小活動中心',note:'',lat:25.0350,lng:121.5450}];
(async()=>{const b=await chromium.launch();
for(const w of [360,390]) for(const em of [false,true]){
 const ctx=await b.newContext({viewport:{width:w,height:800}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
 const p=await ctx.newPage();await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(700);
 if(em) await p.evaluate(()=>{if(!document.body.classList.contains('emergency-mode')) toggleEmergencyMode();});
 await p.evaluate(l=>{locationsData=l;userPos={lat:25.0320,lng:121.5420};switchTab('map');renderMapLocations();},LOCS);await p.waitForTimeout(500);
 const r=await p.evaluate(()=>[...document.querySelectorAll('#locations-list .loc-card')].map(c=>{const d=c.querySelector('.btn-edit-item');const rb=c.querySelector('.btn-primary').getBoundingClientRect();
  return {del:getComputedStyle(d).display!=='none'&&d.getBoundingClientRect().width>0,rh:Math.round(rb.height),rw:Math.round(rb.width),rf:parseFloat(getComputedStyle(c.querySelector('.btn-primary')).fontSize)};}));
 const sc=await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
 const tag=(em?'em':'normal')+'-'+w;console.log(tag,JSON.stringify(r));
 if(em){ok(r.every(x=>!x.del),tag+' 刪除鍵已藏起');ok(r.every(x=>x.rh>=68&&x.rw>=68&&x.rf>=16),tag+' 路線鍵 ≥68px、16px');}
 else ok(r.every(x=>x.del),tag+' 平時刪除鍵照常顯示');
 ok(sc,tag+' 沒有橫向捲動');
 await p.evaluate(()=>document.querySelector('.loc-list-head').scrollIntoView({block:'start'}));await p.waitForTimeout(200);
 await p.screenshot({path:SH+`no-delete-${tag}.png`});await ctx.close();}
await b.close();console.log(fail?fail+' FAIL':'ALL PASS');process.exit(fail?1:0);})();
