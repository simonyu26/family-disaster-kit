// v2.9.31 離線補傳：避難點、聯絡人、新增物資被後端略過時的提示；暫時性錯誤時佇列保留（工項 57） 驗證：node offline-queue-skip.js
// 成員、地點、GAS 網址與通行碼全部虛構（S-08）；GAS 請求由測試攔截。
const {chromium}=require('playwright');let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const BASE='http://localhost:8765/index.html';const GAS='https://script.google.com/macros/s/TEST-FAKE-ID/exec';
const DAD='測試爸爸',KID='小明',CARPACK='車用包',BASEPACK='家庭儲備';
function seed(opts){return ({DAD,KID,CARPACK,BASEPACK,opts})=>{
  if(sessionStorage.getItem('__seeded'))return;sessionStorage.setItem('__seeded','1');
  const ready=(qty,spec)=>({state:'ready',qty:String(qty),exp:'2030-01-01',note:'',spec:spec||''});
  const items=[
    {row:2,id:'i1',name:'瓶裝水',category:'飲水',status:{[DAD]:ready(5,'drink_2000ml'),[KID]:{state:'missing'},[CARPACK]:ready(10,'drink_2000ml'),[BASEPACK]:ready(10,'drink_2000ml')}},
    {row:3,id:'i2',name:'一日口糧',category:'糧食',status:{[DAD]:ready(3,'food_2100kcal'),[KID]:{state:'missing'},[CARPACK]:ready(2,'food_2100kcal'),[BASEPACK]:ready(10,'food_2100kcal')}},
    {row:4,id:'i3',name:'手電筒',category:'照明',status:{[DAD]:{state:'missing'},[KID]:{state:'missing'},[CARPACK]:ready(1),[BASEPACK]:ready(1)}},
    {row:5,id:'i4',name:'急救包',category:'醫療',status:{[DAD]:{state:'missing'},[KID]:{state:'missing'},[CARPACK]:{state:'missing'},[BASEPACK]:ready(1)}}];
  const members={[DAD]:{memberType:'main',avatar:'🧔'},[KID]:{memberType:'main',avatar:'🧒'},[CARPACK]:{memberType:'base',avatar:'🎒'},[BASEPACK]:{memberType:'base',avatar:'⛺'}};
  Object.keys(opts.places||{}).forEach(k=>{members[k].place=opts.places[k];});
  localStorage.setItem('camp_inventory_cache_v19',JSON.stringify({characters:[DAD,KID,CARPACK,BASEPACK],items}));
  localStorage.setItem('camp_members_cache_v19',JSON.stringify(members));
  localStorage.setItem('camp_places_cache_v30',JSON.stringify(opts.placeList||[]));
  localStorage.setItem('camp_my_char',DAD);
  if(opts.queue)localStorage.setItem('camp_offline_queue_v19',JSON.stringify(opts.queue));
  if(opts.gas){localStorage.setItem('camp_gas_url',opts.gas);localStorage.setItem('camp_gas_pin','TESTPIN99');}
};}
async function open(b,w,opts,onPost){
  const ctx=await b.newContext({viewport:{width:w,height:800}});
  const posts=[];
  await ctx.route(/^https?:\/\/(?!localhost)/,async r=>{
    const u=r.request().url();
    if(u.startsWith(GAS)&&r.request().method()==='POST'){const body=JSON.parse(r.request().postData()||'{}');posts.push(body);const res=onPost?onPost(body):{ok:true};
      if(res==='HANG')return;return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(res)});}
    return r.abort();});
  await ctx.addInitScript(seed(opts),{DAD,KID,CARPACK,BASEPACK,opts});
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto(BASE);await p.waitForTimeout(700);
  await p.evaluate(()=>{switchTab('inventory');setInvSubMode('character');document.getElementById('sustain-body').style.display='block';});
  return {ctx,p,errs,posts};
}
const pillars=p=>p.evaluate(()=>({text:document.getElementById('sustain-pillars').innerText,title:document.getElementById('sustain-title-hours').innerText,notes:document.querySelectorAll('#sustain-pillars .ml-days .ml-note').length}));


const XSS='<img src=x onerror="window.__xss=1">';
const Q=[{action:'addContact',contact:{id:'c1',name:'虛構阿姨'},reqId:'r-1'},{action:'addContact',contact:{id:'c2',name:''},reqId:'r-2'},
 {action:'addLocation',location:{id:'l1',name:XSS,lat:'abc',lng:121},reqId:'r-3'},{action:'addItem',category:'飲水',itemName:'虛構礦泉水',requiredChars:[],reqId:'r-4'}];
const queueLen=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('camp_offline_queue_v19')||'[]').length);
const toasts=p=>p.evaluate(()=>[...document.querySelectorAll('#toast-container .toast')].map(t=>t.innerText).join('|'));
(async()=>{const b=await chromium.launch();
// 1. 後端略過其中幾筆：另外寫白話，列出名稱；名稱當文字；佇列清空
for(const w of [360,390]){
 const {ctx,p,errs,posts}=await open(b,w,{gas:GAS,queue:Q},x=>{
   if(x.action==='getAll')return 'HANG';
   if(x.action==='batchSync')return {ok:true,skipped:[{action:'addContact',code:'ACTION_FAILED',name:''},{action:'addLocation',code:'ACTION_FAILED',name:XSS},{action:'futureAction',code:'UNKNOWN_ACTION',name:''}],added:[],duplicates:[]};
   return {ok:true};});
 await p.waitForTimeout(600); // 開 App 時會自動補傳；還有剩的話再手動按一次同步
 if(await queueLen(p))await p.evaluate(()=>flushOfflineQueue(true));await p.waitForTimeout(300);
 const t=await toasts(p);
 ok(/離線時改的資料，有 3 筆沒有存到雲端/.test(t)&&/沒有名字的聯絡人 1 筆/.test(t)&&t.includes('「'+XSS+'」')&&/沒有名字的資料 1 筆/.test(t)&&/可能是資料不完整，或家人已經改過、刪掉/.test(t)&&/再做一次/.test(t),`1 ${w} 白話列出 3 筆，沒名稱時寫「沒有名字的聯絡人 1 筆」 `+t.slice(0,140));
 ok(!/物資或成員名單已經變動|ACTION_FAILED|UNKNOWN_ACTION|undefined/.test(t),`1 ${w} 不套用物資的提示，也不顯示代碼`);
 ok(await p.evaluate(()=>!window.__xss&&!document.querySelector('#toast-container img')),`1 ${w} 名稱裡的 HTML 不會執行（S-01）`);
 ok(await queueLen(p)===0,`1 ${w} 整批成功：佇列清空`);
 const sticky=await p.evaluate(()=>{const el=document.querySelector('#toast-container .toast-sticky');if(!el)return null;const r=el.getBoundingClientRect();return {w:r.width,cs:parseFloat(getComputedStyle(el).fontSize),sw:document.documentElement.scrollWidth};});
 ok(sticky&&sticky.cs>=12&&sticky.sw<=w,`1 ${w} 提示會一直留著，字級至少 12px，沒有橫向捲動 `+JSON.stringify(sticky));
 ok(errs.length===0,`1 ${w} 沒有頁面錯誤 `+errs.join('|'));await ctx.close();}

// 2. 物資更新被略過（舊的提示）和其他動作同時發生：兩則分開寫
{const {ctx,p,errs}=await open(b,360,{gas:GAS,queue:Q.concat([{action:'updateItem',row:2,itemId:'i1',charName:DAD,state:'ready',reqId:'r-5'}])},x=>{
   if(x.action==='getAll')return 'HANG';
   if(x.action==='batchSync')return {ok:true,skipped:[{action:'updateItem',code:'ITEM_NOT_FOUND',row:2,charName:DAD,itemId:'i1',itemName:'瓶裝水'},{action:'addContact',code:'ACTION_FAILED',name:'虛構舅舅'}],added:[],duplicates:[]};
   return {ok:true};});
 await p.waitForTimeout(600); // 開 App 時會自動補傳；還有剩的話再手動按一次同步
 if(await queueLen(p))await p.evaluate(()=>flushOfflineQueue(true));await p.waitForTimeout(300);
 const t=await toasts(p);
 ok(/瓶裝水/.test(t)&&/有 1 筆沒有存到雲端：「虛構舅舅」/.test(t),'2 物資和聯絡人分開寫 '+t.slice(0,160));
 ok(errs.length===0,'2 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 3. 雲端暫時出錯（整批 ok:false）：佇列保留，不清空；提示不顯示英文原文
{const {ctx,p,errs}=await open(b,360,{gas:GAS,queue:Q},x=>{
   if(x.action==='getAll')return 'HANG';
   if(x.action==='batchSync')return {ok:false,error:'Service Spreadsheets timed out while accessing document'};
   return {ok:true};});
 await p.waitForTimeout(600); // 開 App 時會自動補傳；還有剩的話再手動按一次同步
 if(await queueLen(p))await p.evaluate(()=>flushOfflineQueue(true));await p.waitForTimeout(300);
 ok(await queueLen(p)===4,'3 暫時性錯誤：佇列 4 筆都保留，稍後重送');
 const t=await toasts(p);
 ok(!/Service|timed out/.test(t),'3 提示不顯示英文原文 '+t);
 ok(errs.length===0,'3 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

await b.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
