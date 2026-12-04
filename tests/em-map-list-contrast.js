// 緊急模式地圖頁避難點清單對比（美術顧問 P1）：node em-map-list-contrast.js
const {chromium}=require('playwright');
const SH='/mnt/project-files/reviews/shots-em-map-list/';let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const LOCS=[{id:'t1',type:'集合點',name:'測試公園',note:'虛構備註',lat:25.0330,lng:121.5430},{id:'t2',type:'避難所',name:'測試國小活動中心',note:'',lat:25.0350,lng:121.5450}];
const lum=c=>{const m=c.match(/\d+(\.\d+)?/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);});return 0.2126*m[0]+0.7152*m[1]+0.0722*m[2];};
const cr=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);};
(async()=>{const b=await chromium.launch();
for(const w of [360,390]) for(const em of [false,true]){
 const ctx=await b.newContext({viewport:{width:w,height:800}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
 const p=await ctx.newPage();await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(700);
 if(em) await p.evaluate(()=>{if(!document.body.classList.contains('emergency-mode')) toggleEmergencyMode();});
 await p.evaluate(l=>{locationsData=l;userPos={lat:25.0320,lng:121.5420};switchTab('map');renderMapLocations();},LOCS);await p.waitForTimeout(600);
 const r=await p.evaluate(()=>{const card=document.querySelector('#locations-list .loc-card');const name=card.querySelector(':scope > div > div');const meta=card.querySelector(':scope > div > div:nth-child(2)');
  const head=document.querySelector('.loc-list-head span');const tc=document.getElementById('tile-cache-count');const cs=e=>getComputedStyle(e);
  const bodyBg=cs(document.body).backgroundColor;
  return {cardBg:cs(card).backgroundColor,name:[cs(name).color,parseFloat(cs(name).fontSize)],meta:[cs(meta).color,parseFloat(cs(meta).fontSize)],head:[cs(head).color,parseFloat(cs(head).fontSize)],tc:[cs(tc).color,parseFloat(cs(tc).fontSize)],bodyBg,scroll:document.documentElement.scrollWidth<=innerWidth};});
 const tag=(em?'em':'normal')+'-'+w;console.log(tag,JSON.stringify(r));
 const pageBg=em?'rgb(0, 0, 0)':r.bodyBg;
 ok(cr(r.name[0],r.cardBg)>=7||(!em&&cr(r.name[0],r.cardBg)>=4.5),`${tag} 名稱對比 ${cr(r.name[0],r.cardBg).toFixed(1)}`);
 ok(cr(r.meta[0],r.cardBg)>=4.5,`${tag} 說明對比 ${cr(r.meta[0],r.cardBg).toFixed(1)}`);
 if(em){ok(r.name[1]>=16&&r.meta[1]>=16&&r.head[1]>=16&&r.tc[1]>=16,`${tag} 字級 ≥16`);
  ok(cr(r.head[0],pageBg)>=4.5,`${tag} 標題對比 ${cr(r.head[0],pageBg).toFixed(1)}`);}
 ok(r.scroll,`${tag} 沒有橫向捲動`);
 await p.evaluate(()=>document.querySelector('.loc-list-head').scrollIntoView({block:'start'}));await p.waitForTimeout(200);
 await p.screenshot({path:SH+`map-list-${tag}.png`});await ctx.close();}
await b.close();console.log(fail?fail+' FAIL':'ALL PASS');process.exit(fail?1:0);})();
