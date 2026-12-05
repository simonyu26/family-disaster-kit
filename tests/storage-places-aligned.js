// v2.9.30 存放地點，對齊 58／61／63 之後的兩個必改（工程顧問 PR 67）：讀照片走 readFromGas；通行碼被拒絕就不再自動抓照片。驗證：node storage-places-aligned.js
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


const JPG='/9j/'+'A'.repeat(200);
const PL=[{id:'plc_a-1',name:'外婆家',type:'other',headcount:1,photoVer:'v1'},{id:'plc_b-2',name:'爸爸的車',type:'car',headcount:2,photoVer:'v2'}];
const photoPosts=posts=>posts.filter(x=>x.action==='getPlacePhoto');
(async()=>{const b=await chromium.launch();
// 1. 讀照片：帶 placeId 和通行碼，不帶 reqId（不走 postToGas）
{const {ctx,p,errs,posts}=await open(b,360,{gas:GAS,places:{[DAD]:'plc_a-1'},placeList:PL},x=>x.action==='getPlacePhoto'?{ok:true,photoBase64:JPG,photoVer:x.placeId==='plc_a-1'?'v1':'v2'}:'HANG');
 await p.waitForTimeout(800);
 const ph=photoPosts(posts);
 ok(ph.length===2&&ph.every(x=>/^plc_/.test(x.placeId)&&x.pin==='TESTPIN99'&&!x.reqId),'1 讀照片帶 placeId、通行碼，不帶 reqId '+JSON.stringify(ph.map(x=>[x.placeId,!!x.reqId])));
 const got=await p.evaluate(()=>Object.keys(placePhotoMem).filter(k=>placePhotoMem[k].shared).length);
 ok(got===2,'1 兩張家人上傳的照片都收到');
 const unsure=await p.evaluate(()=>[...document.querySelectorAll('#toast-container .toast')].some(t=>/不確定有沒有存到/.test(t.textContent)));
 ok(!unsure,'1 讀照片不會跳「不確定有沒有存到」');
 ok(errs.length===0,'1 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 2. 讀照片時通行碼被拒絕：記下來並停下；重開 App 後 getPlacePhoto 送出 0 次
{const {ctx,p,errs,posts}=await open(b,360,{gas:GAS,places:{[DAD]:'plc_a-1'},placeList:PL},x=>x.action==='getPlacePhoto'?{ok:false,authRequired:true,error:'需要家庭通行碼'}:'HANG');
 await p.waitForTimeout(800);
 ok(photoPosts(posts).length===1,'2 被拒絕後不再抓第二張 實際 '+photoPosts(posts).length);
 const rej=await p.evaluate(()=>isPinRejected());
 ok(rej===true,'2 記下這組通行碼被拒絕');
 const before=posts.length;
 await p.reload();await p.waitForTimeout(1200);
 await p.evaluate(()=>refreshSharedPlacePhotos());await p.waitForTimeout(300);
 ok(photoPosts(posts.slice(before)).length===0,'2 被拒絕過之後重開 App，getPlacePhoto 送出 0 次');
 ok(errs.length===0,'2 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 3. 讀照片逾時（雲端不回）：6 秒後放棄，不會一張一張等下去
{const {ctx,p,errs,posts}=await open(b,360,{gas:GAS,places:{[DAD]:'plc_a-1'},placeList:PL},()=> 'HANG');
 await p.waitForTimeout(7500);
 ok(photoPosts(posts).length===1,'3 第一張逾時後就停，下次同步再試 實際 '+photoPosts(posts).length);
 const st=await p.evaluate(()=>placePhotoFetching);
 ok(st===false,'3 逾時後狀態已釋放');
 ok(errs.length===0,'3 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 4. 通行碼被拒絕時改地點、新增地點：要留在佇列；換好通行碼按同步後有送出（工程顧問 PR 67 對齊 63 後的必改）
{let good=false;
 const {ctx,p,errs,posts}=await open(b,360,{gas:GAS,places:{[DAD]:'home'},placeList:[]},x=>{
   if(x.action==='getAll')return 'HANG';
   if(x.action==='batchSync')return good?{ok:true,results:[]}:{ok:false,authRequired:true,error:'需要家庭通行碼'};
   if(x.pin!=='GOODPIN77')return {ok:false,authRequired:true,error:'需要家庭通行碼'};
   return {ok:true};});
 await p.waitForTimeout(300);
 await p.evaluate(()=>{openPackPlaceModal('車用包');pickPlaceOption('quick-place-picker','car');return savePackPlaceModal();});await p.waitForTimeout(300);
 let q=await p.evaluate(()=>JSON.parse(localStorage.getItem(STORAGE_KEYS.QUEUE)||'[]').map(x=>x.action));
 ok(q.includes('setMemberPlace'),'4 通行碼被拒絕時改地點：這筆留在佇列 '+q.join(','));
 ok(await p.evaluate(()=>isPinRejected()),'4 記下這組通行碼被拒絕');
 await p.evaluate(()=>{openPlaceModal('');document.getElementById('place-name-input').value='外婆家';return savePlaceModal();});await p.waitForTimeout(300);
 q=await p.evaluate(()=>JSON.parse(localStorage.getItem(STORAGE_KEYS.QUEUE)||'[]').map(x=>x.action));
 ok(q.includes('addPlace'),'4 通行碼被拒絕過時新增地點：也留在佇列 '+q.join(','));
 const toast=await p.evaluate(()=>[...document.querySelectorAll('#toast-container .toast')].map(t=>t.textContent).join('|'));
 ok(/通行碼不對/.test(toast)&&!/Error|undefined/.test(toast),'4 提示照實說通行碼不對 '+toast.slice(0,80));
 good=true;const before=posts.length;
 await p.evaluate(()=>{localStorage.setItem(STORAGE_KEYS.GAS_PIN,'GOODPIN77');return flushOfflineQueue(true);});await p.waitForTimeout(500);
 const bs=posts.slice(before).find(x=>x.action==='batchSync');
 ok(bs&&bs.pin==='GOODPIN77'&&bs.actions.some(a=>a.action==='setMemberPlace'&&a.name==='車用包'&&a.place==='car')&&bs.actions.some(a=>a.action==='addPlace'),'4 換好通行碼按同步：改地點和新增地點都有送出');
 const q2=await p.evaluate(()=>JSON.parse(localStorage.getItem(STORAGE_KEYS.QUEUE)||'[]').length);
 ok(q2===0,'4 送出後佇列清空 實際 '+q2);
 ok(errs.length===0,'4 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 5. 刪除家人看得到照片的地點：雲端回成功才說「家人的手機也看不到了」；通行碼被拒絕而留在佇列時照實說還看得到
for(const good of [false,true]){
 const pl=[{id:'plc_s-1',name:'外婆家',type:'other',headcount:1,photoVer:'v1'}];
 const {ctx,p,errs}=await open(b,360,{gas:GAS,places:{[DAD]:'plc_s-1'},placeList:pl},x=>{
   if(x.action==='getAll'||x.action==='getPlacePhoto')return 'HANG';
   return good?{ok:true,places:[]}:{ok:false,authRequired:true,error:'需要家庭通行碼'};});
 await p.evaluate(()=>{openPlaceModal('plc_s-1');askDeletePlace();return confirmDeletePlace();});await p.waitForTimeout(2300);
 const t=await p.evaluate(()=>[...document.querySelectorAll('#toast-container .toast')].map(x=>x.textContent).join('|'));
 if(good) ok(/家人的手機也看不到了/.test(t),'5 雲端刪除成功：說明家人看不到了、版本記錄可能還留著');
 else ok(!/家人的手機也看不到了/.test(t)&&/家人的手機還看得到/.test(t),'5 通行碼被拒絕、刪除還在佇列：不說家人看不到，照實說還看得到 '+t.slice(0,90));
 ok(errs.length===0,'5 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

await b.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
