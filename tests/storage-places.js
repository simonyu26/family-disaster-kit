// v2.9.30 存放地點：包選地點、天數照地點分開算、地點清單與照片 驗證：node storage-places.js（本機 http://localhost:8765 提供 repo）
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

(async()=>{const b=await chromium.launch();
// 1. 舊資料：每個包都還沒選 → 全家基地「還不知道」，不顯示數字（D-01）
{const {ctx,p,errs}=await open(b,360,{});
 const r=await pillars(p);
 ok(/還沒有設定放在家裡的包/.test(r.text)&&/不是 0 天，是還不知道/.test(r.text)&&/還不知道/.test(r.title)&&r.notes===1,'1 舊資料：全家基地寫「還不知道」，只有一個提醒框');
 ok(!/全家基地：\s*[\d.]+/.test(r.text),'1 沒有算出錯的天數');
 const labels=await p.evaluate(()=>[...document.querySelectorAll('#party .ml-loc')].map(e=>e.innerText));
 ok(labels.length===4&&labels.every(t=>t==='還沒選'),'1 每張包的卡片都標「還沒選」');
 ok(errs.length===0,'1 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 2. 車上的包不算進全家基地（原本的錯誤）；其他地點用檢查清單
{const {ctx,p,errs}=await open(b,360,{places:{[DAD]:'home',[KID]:'home',[BASEPACK]:'home',[CARPACK]:'car'}});
 const r=await pillars(p);
 // 家裡的水：DAD 10L + BASEPACK 20L = 30L；2 個主要成員，每人每天 3L → 5.0 天；糧食 13 天 → 5.0 天
 const m=r.text.match(/全家基地：\s*([\d.]+)\s*天/);
 ok(m&&m[1]==='5.0','2 全家基地只算家裡的包：5.0 天（加上車上的會變成 8.3 天） 實際 '+(m&&m[1]));
 ok(/只算放在家裡的包・以 2 人計算/.test(r.text)&&/至少 3 天，能多備更好/.test(r.text)&&/喝水和煮食用水/.test(r.text)&&!/7\s*天/.test(r.text),'2 寫「以 2 人計算」「至少 3 天」，不再寫 7 天');
 ok(/其他地點（各地點分開算，不加在一起）/.test(r.text)&&/🚗 車上：清單 \d／7/.test(r.text),'2 車上顯示檢查清單，標明分開算');
 await p.evaluate(()=>document.querySelector('[data-act="toggle-place-list"]').click());
 const t2=(await pillars(p)).text;
 ok(/急救包：\s*沒找到/.test(t2)&&/手電筒：有/.test(t2)&&/個人藥品：\s*沒找到（每人 3 天份）/.test(t2),'2 清單：比對不到的寫「沒找到」，不預設成有');
 ok(/水：還差 [\d.]+ 公升|水：已達建議的 1 天/.test(t2)&&/建議 1 天|建議備 1 天份/.test(t2),'2 水寫「已達」或「還差 N 公升」，標「建議」');
 ok(r.notes===0,'2 每個包都選好了：沒有提醒框');
 ok(!/還不到 3 天/.test(r.text),'2 已有 5 天：不顯示「還不到 3 天」');
 const det=await p.evaluate(()=>{const d=document.querySelector('#sustain-pillars details.ml-personal');return d?{open:d.open,text:d.textContent}:null;});
 ok(det&&!det.open&&/基地留守（只算家裡的包/.test(det.text),'2 四格組合收進第二層，基地留守只算家裡');
 ok(errs.length===0,'2 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 3. 還沒選＋地點不見了：合成一句、一個提醒框；「去選」打開選地點視窗
{const {ctx,p,errs}=await open(b,360,{places:{[DAD]:'home',[CARPACK]:'plc_gone-1',[BASEPACK]:'home'}});
 const r=await pillars(p);
 ok(/有 2 個包沒有算進來：1 個還沒選、1 個地點不見了/.test(r.text)&&r.notes===1,'3 還沒選與地點不見了合成一句');
 const lab=await p.evaluate(n=>[...document.querySelectorAll('#party .character-card')].map(c=>c.innerText).find(t=>t.includes(n)),'車用包');
 ok(/地點不見了/.test(lab),'3 地點被刪掉的包標「地點不見了」，不算成家裡');
 await p.evaluate(()=>document.querySelector('#sustain-pillars .ml-note button').click());
 const modal=await p.evaluate(()=>({open:document.getElementById('pack-place-modal').classList.contains('open'),q:document.querySelector('#quick-place-picker .ml-q').innerText,opts:document.querySelectorAll('#quick-place-picker .ml-opt').length}));
 ok(modal.open&&/「車用包」放在哪裡？/.test(modal.q)&&modal.opts===5,'3 去選：打開選地點視窗，問句帶包名，四個類型＋新增');
 ok(errs.length===0,'3 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 4. 本機模式選地點：儲存前寫「按「儲存」後…」，儲存後才寫「已改成」；存進本機
{const {ctx,p,errs}=await open(b,360,{});
 await p.evaluate(n=>openPackPlaceModal(n),CARPACK);
 await p.evaluate(()=>document.querySelector('#quick-place-picker [data-value="car"]').click());
 const before=await p.evaluate(()=>document.querySelector('#quick-place-picker .ml-result').innerText);
 ok(/按「儲存」後，這個包就放在「車上」，不算進家裡的天數，改看「車上」的檢查清單/.test(before),'4 還沒儲存：寫「按「儲存」後…」（使用者顧問）');
 const sel=await p.evaluate(()=>{const o=document.querySelector('#quick-place-picker .ml-opt.on');return {txt:o.innerText,aria:o.getAttribute('aria-checked'),h:o.getBoundingClientRect().height};});
 ok(/✓ 已選/.test(sel.txt)&&sel.aria==='true'&&sel.h>=56,'4 選中的有「✓ 已選」字樣、aria-checked、高 56px 以上（A-14、A-09）');
 await p.evaluate(()=>savePackPlaceModal());await p.waitForTimeout(200);
 const st=await p.evaluate(n=>({mem:JSON.parse(localStorage.getItem('camp_members_cache_v19'))[n].place,toast:document.getElementById('toast-container').innerText}),CARPACK);
 ok(st.mem==='car'&&/已改成放在「車上」/.test(st.toast),'4 儲存後才提示「已改成」，本機模式存在這支手機');
 ok(errs.length===0,'4 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 5. 新增地點（本機模式）＋照片：縮成長邊 800px、拿掉 EXIF 與 GPS（災防顧問要測試證明）
{const {ctx,p,errs}=await open(b,390,{places:{[DAD]:'home'}});
 const big=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=1600;c.height=1200;const g=c.getContext('2d');g.fillStyle='#3a6';g.fillRect(0,0,1600,1200);g.fillStyle='#c33';g.fillRect(200,300,500,400);return c.toDataURL('image/jpeg',0.9).split(',')[1];});
 let buf=Buffer.from(big,'base64');
 const payload=Buffer.from('Exif\0\0MM\0*GPSLatitude=25.0330N;GPSLongitude=121.5654E;TESTGPSMARKER','latin1');
 const app1=Buffer.concat([Buffer.from([0xFF,0xE1,(payload.length+2)>>8,(payload.length+2)&255]),payload]);
 buf=Buffer.concat([buf.slice(0,2),app1,buf.slice(2)]);
 ok(buf.includes('TESTGPSMARKER'),'5 測試照片本身帶有 EXIF 與 GPS 標記');
 await p.evaluate(()=>{setInvSubMode('item');});
 await p.evaluate(()=>document.querySelector('#places-panel [data-act="add-place"]').click());
 await p.fill('#place-name-input','爸爸的車');
 await p.evaluate(()=>document.querySelector('#place-type-picker [data-value="car"]').click());
 await p.evaluate(()=>document.querySelector('[data-act="place-hc"][data-delta="1"]').click());
 await p.setInputFiles('#place-modal input[type=file]',{name:'car.jpg',mimeType:'image/jpeg',buffer:buf});
 await p.waitForTimeout(600);
 const ph=await p.evaluate(()=>placeModalState.pendingPhoto);
 const out=Buffer.from(ph,'base64');
 const dim=await p.evaluate(src=>new Promise(r=>{const i=new Image();i.onload=()=>r([i.naturalWidth,i.naturalHeight]);i.src='data:image/jpeg;base64,'+src;}),ph);
 ok(ph.startsWith('/9j/')&&ph.length<=300000&&dim[0]===800&&dim[1]===600,`5 照片縮成 ${dim.join('×')}、${ph.length} 字以內（上限 30 萬）`);
 ok(!out.includes('TESTGPSMARKER')&&!out.includes('GPSLatitude')&&!out.includes(Buffer.from('Exif\0','latin1')),'5 輸出的照片沒有 EXIF、沒有 GPS');
 const warn=await p.evaluate(()=>document.querySelector('#place-modal .ml-warnline').innerText);
 ok(/門牌、車牌、證件與家人的臉/.test(warn),'5 拍照提醒寫到家人的臉');
 const share=await p.evaluate(()=>({hidden:document.getElementById('place-share-box').hidden,txt:document.getElementById('place-share-text').innerText}));
 ok(!share.hidden&&/不會放進平安 QR、求救簡訊和避難卡/.test(share.txt),'5 分享框寫明照片不會放進平安 QR、求救簡訊和避難卡');
 await p.evaluate(()=>savePlaceModal());await p.waitForTimeout(500);
 const st=await p.evaluate(()=>({pl:JSON.parse(localStorage.getItem('camp_places_cache_v30')),panel:document.getElementById('places-panel').innerText,img:!!document.querySelector('#places-panel img.ml-thumb'),ls:Object.keys(localStorage).some(k=>(localStorage.getItem(k)||'').includes('/9j/'))}));
 ok(st.pl.length===1&&st.pl[0].name==='爸爸的車'&&st.pl[0].type==='car'&&st.pl[0].headcount===3&&/^plc_/.test(st.pl[0].id),'5 新增地點存進本機：名稱、類型、人數 3（2 人＋1）');
 ok(/爸爸的車/.test(st.panel)&&/只存在這支手機/.test(st.panel)&&st.img,'5 清單顯示縮圖與「只存在這支手機」');
 ok(!st.ls,'5 照片沒有放進 localStorage（放 IndexedDB）');
 // 重新整理後照片還在
 await p.reload();await p.waitForTimeout(900);await p.evaluate(()=>{switchTab('inventory');setInvSubMode('item');});
 ok(await p.evaluate(()=>!!document.querySelector('#places-panel img.ml-thumb')),'5 重新開啟 App 後照片還在');
 ok(errs.length===0,'5 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 6. 刪除地點：刪除鍵在最下面另一行，二次確認寫後果，按「不要刪」不刪；刪除後包變成「還沒選」
{const pl=[{id:'plc_test-1',name:'公司',type:'work',headcount:1,photoVer:''}];
 const {ctx,p,errs}=await open(b,360,{places:{[DAD]:'home',[CARPACK]:'plc_test-1'},placeList:pl});
 await p.evaluate(()=>openPlaceModal('plc_test-1'));
 const pos=await p.evaluate(()=>{const del=document.querySelector('#place-delete-zone .ml-textbtn').getBoundingClientRect();const save=[...document.querySelectorAll('#place-modal .modal-actions .btn')].pop().getBoundingClientRect();return del.top>=save.bottom;});
 ok(pos,'6 「刪除這個地點」在取消／儲存下面另一行');
 await p.evaluate(()=>askDeletePlace());
 const c=await p.evaluate(()=>({t:document.getElementById('place-delete-text').innerText,btns:[...document.querySelectorAll('#place-delete-confirm .btn')].map(b=>b.innerText)}));
 ok(/刪除「公司」？照片會一起刪掉，放在這裡的包會變成「還沒選」/.test(c.t)&&c.btns.join()==='刪除,不要刪','6 二次確認：寫後果，兩鍵「刪除」「不要刪」');
 await p.evaluate(()=>cancelDeletePlace());
 ok(await p.evaluate(()=>JSON.parse(localStorage.getItem('camp_places_cache_v30')).length===1),'6 按「不要刪」：沒有刪');
 await p.evaluate(()=>{askDeletePlace();return confirmDeletePlace();});await p.waitForTimeout(200);
 const st=await p.evaluate(n=>({pl:JSON.parse(localStorage.getItem('camp_places_cache_v30')).length,m:JSON.parse(localStorage.getItem('camp_members_cache_v19'))[n].place}),CARPACK);
 ok(st.pl===0&&st.m==='','6 刪除後地點不見，放在那裡的包變成「還沒選」');
 ok(errs.length===0,'6 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 7. 雲端模式：改地點送 setMemberPlace；新增地點送 addPlace；上傳照片送 setPlacePhoto；離線時進補傳佇列（照片不進）
{let placesOnServer=[];
 const {ctx,p,errs,posts}=await open(b,360,{gas:GAS,places:{[DAD]:'home'}},body=>{
  if(body.action==='getAll')return 'HANG'; // 對齊 55 之後 getAll 也走 POST：不回應，保留測試的本機資料
  if(body.action==='setMemberPlace')return {ok:true};
  if(body.action==='addPlace'){placesOnServer.push(Object.assign({photoVer:''},body.place));return {ok:true,id:body.place.id,places:placesOnServer};}
  if(body.action==='setPlacePhoto'){placesOnServer.forEach(x=>{if(x.id===body.placeId)x.photoVer='v1';});return {ok:true,photoVer:'v1',places:placesOnServer};}
  return {ok:true};});
 await p.evaluate(n=>{openPackPlaceModal(n);pickPlaceOption('quick-place-picker','car');return savePackPlaceModal();},CARPACK);await p.waitForTimeout(300);
 const sp=posts.find(x=>x.action==='setMemberPlace');
 ok(sp&&sp.name===CARPACK&&sp.place==='car'&&sp.pin==='TESTPIN99','7 改地點：送 setMemberPlace（POST，通行碼在本文）');
 await p.evaluate(()=>{openPlaceModal('');document.getElementById('place-name-input').value='台北的家';});
 await p.evaluate(()=>savePlaceModal());await p.waitForTimeout(300);
 const ap=posts.find(x=>x.action==='addPlace');
 ok(ap&&/^plc_/.test(ap.place.id)&&ap.place.name==='台北的家'&&ap.place.type==='home','7 新增地點：送 addPlace，前端先產生 plc_ ID');
 const pid=ap.place.id;
 await p.evaluate(id=>{openPlaceModal(id);const c=document.createElement('canvas');c.width=50;c.height=50;placeModalState.pendingPhoto=c.toDataURL('image/jpeg',0.7).split(',')[1];renderPlaceModalParts();return sharePlacePhoto();},pid);await p.waitForTimeout(300);
 const sh=posts.find(x=>x.action==='setPlacePhoto');
 ok(sh&&sh.placeId===pid&&sh.photoBase64.startsWith('/9j/'),'7 上傳給家人：送 setPlacePhoto');
 ok(await p.evaluate(()=>document.getElementById('place-share-status').innerText==='家人看得到'&&document.getElementById('place-share-btn').hidden),'7 上傳後顯示「家人看得到」，上傳鍵收起');
 // 離線：改地點進佇列；照片不進
 await ctx.setOffline(true);
 await p.evaluate(n=>{openPackPlaceModal(n);pickPlaceOption('quick-place-picker','work');return savePackPlaceModal();},KID);await p.waitForTimeout(200);
 const q=await p.evaluate(()=>JSON.parse(localStorage.getItem('camp_offline_queue_v19')||'[]'));
 ok(q.length===1&&q[0].action==='setMemberPlace'&&q[0].place==='work','7 離線改地點：進補傳佇列');
 await p.evaluate(id=>{openPlaceModal(id);const c=document.createElement('canvas');c.width=40;c.height=40;placeModalState.pendingPhoto=c.toDataURL('image/jpeg',0.7).split(',')[1];return sharePlacePhoto();},pid);
 const q2=await p.evaluate(()=>JSON.parse(localStorage.getItem('camp_offline_queue_v19')||'[]'));
 ok(q2.length===1&&!q2.some(x=>x.action==='setPlacePhoto'),'7 離線按上傳照片：不進佇列');
 await ctx.setOffline(false);
 ok(errs.length===0,'7 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 8. 補傳時地點動作被略過：用中文提示，不顯示後端原文（U-03）
{const {ctx,p,errs}=await open(b,360,{gas:GAS},body=>{
  if(body.action==='batchSync')return {ok:true,skipped:[{action:'updatePlace',code:'PLACE_ACTION_FAILED',placeName:'<img src=x onerror=alert(1)>',error:'Exception: Service Spreadsheets failed'}],serverTime:new Date().toISOString()};
  return {ok:true};});
 await p.evaluate(()=>{offlineQueue=[{action:'updatePlace',place:{id:'plc_x',name:'a'}}];return flushOfflineQueue();});await p.waitForTimeout(300);
 const tt=await p.evaluate(()=>({t:document.getElementById('toast-container').innerText,img:!!document.querySelector('#toast-container img')}));const t=tt.t;
 ok(/存放地點有 1 筆沒有存到雲端/.test(t)&&!/Exception|Spreadsheets/.test(t)&&!tt.img,'8 地點補傳失敗：白話提示，不顯示英文原文');
 ok(errs.length===0,'8 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 9. 包的設定視窗：選地點放最上面，360px 不用捲動就看得到（工程顧問）；新包預設家裡
for(const w of [360,390]){const {ctx,p,errs}=await open(b,w,{places:{[DAD]:'car'}});
 await p.evaluate(()=>{window.__online=navigator.onLine;});
 const r=await p.evaluate(n=>{openMemberModal(n);const pk=document.getElementById('pack-place-picker');const card=document.querySelector('#member-modal .modal-card');
  const first=pk.querySelector('.ml-opt').getBoundingClientRect();const kids=[...card.children].filter(e=>e.tagName!=='INPUT');
  return {top:kids[1]===pk,visible:first.bottom<=window.innerHeight,on:pk.querySelector('.ml-opt.on')&&pk.querySelector('.ml-opt.on').innerText};},DAD);
 ok(r.top&&r.visible&&/車上/.test(r.on),`9 ${w} 選地點在包設定視窗最上面、不用捲動就看得到，原本的地點已選`);
 const nw=await p.evaluate(()=>{closeModal('member-modal');openMemberModal('');return placePickerState['pack-place-picker'].value;});
 ok(nw==='home','9 新包預設放在家裡');
 ok(errs.length===0,`9 ${w} 沒有頁面錯誤 `+errs.join('|'));await ctx.close();}

// 10. 拍標籤視窗的位置晶片依包的地點（只寫字）
{const {ctx,p,errs}=await open(b,360,{places:{[CARPACK]:'car'}});
 const r=await p.evaluate(n=>{currentChar=n;openOcrModal(2);return {where:document.getElementById('ocr-spot-where').innerText,chips:[...document.querySelectorAll('#ocr-spot-chips .ml-chip')].map(c=>c.innerText),h:Math.min(...[...document.querySelectorAll('#ocr-spot-chips .ml-chip')].map(c=>c.getBoundingClientRect().height))};},CARPACK);
 ok(/這個包放在：🚗 車上/.test(r.where)&&r.chips.join()==='背包內,後車廂,座椅下,置物箱'&&r.h>=48,'10 車上的包：晶片是後車廂、座椅下、置物箱，高 48px 以上，沒有 🚗 車上備援');
 await p.evaluate(()=>document.querySelector('#ocr-spot-chips [data-text="後車廂"]').click());
 ok(await p.evaluate(()=>document.getElementById('ocr-note-input').value==='後車廂'),'10 點晶片帶入備註');
 const u=await p.evaluate(n=>{closeModal('ocr-modal');currentChar=n;openOcrModal(2);return {where:document.getElementById('ocr-spot-where').innerText,n:document.querySelectorAll('#ocr-spot-chips .ml-chip').length};},DAD);
 ok(/還沒選放在哪裡/.test(u.where)&&u.n===1,'10 還沒選的包：只留「背包內」並說明');
 ok(errs.length===0,'10 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 11. 名稱有 HTML 也只當文字（S-01）；360／390 沒有橫向捲動、字級 12px 以上、按鈕 48px 以上
for(const w of [360,390]){
 const pl=[{id:'plc_x-1',name:'<img src=x onerror="window.__x=1">家',type:'home',headcount:2,photoVer:''},{id:'plc_x-2',name:'外婆家很長很長很長很長很長很長的名字',type:'other',headcount:1,photoVer:'v9'}];
 const {ctx,p,errs}=await open(b,w,{places:{[DAD]:'plc_x-1',[KID]:'plc_x-1',[CARPACK]:'car',[BASEPACK]:'plc_x-2'},placeList:pl});
 await p.evaluate(()=>{document.querySelectorAll('[data-act="toggle-place-list"]').forEach(b=>b.click());});
 const chk=async()=>p.evaluate(()=>{
  const vis=e=>e.offsetParent!==null&&e.getBoundingClientRect().height>0;
  const scope=[...document.querySelectorAll('#sustain-pillars .ml-days *, #places-panel *, #pack-place-row *, .modal-backdrop.open *')].filter(vis);
  const small=scope.filter(e=>e.childNodes.length&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())).filter(e=>parseFloat(getComputedStyle(e).fontSize)<12).map(e=>e.className+':'+getComputedStyle(e).fontSize);
  const btns=scope.filter(e=>e.matches('button,.btn,label.btn')).filter(e=>e.getBoundingClientRect().height<48).map(e=>(e.className||e.tagName)+':'+Math.round(e.getBoundingClientRect().height));
  return {hs:document.documentElement.scrollWidth>window.innerWidth,small,btns,x:window.__x===1,imgs:document.querySelectorAll('img[src="x"]').length};});
 let r=await chk();
 ok(!r.hs&&r.small.length===0&&!r.x&&r.imgs===0,`11 ${w} 夥伴背包頁：沒有橫向捲動、字級 ≥12px、名稱裡的 HTML 沒有執行 `+JSON.stringify(r.small));
 ok(r.btns.length===0,`11 ${w} 夥伴背包頁新按鈕都 ≥48px `+JSON.stringify(r.btns));
 await p.evaluate(()=>setInvSubMode('item'));r=await chk();
 ok(!r.hs&&r.small.length===0&&r.btns.length===0&&!r.x,`11 ${w} 存放地點清單：沒有橫向捲動、字級、按鈕高度都合格 `+JSON.stringify(r.small.concat(r.btns)));
 await p.evaluate(()=>openPlaceModal('plc_x-1'));r=await chk();
 ok(!r.hs&&r.small.length===0&&r.btns.length===0&&!r.x,`11 ${w} 編輯地點視窗：合格 `+JSON.stringify(r.small.concat(r.btns)));
 await p.evaluate(()=>{closeModal('place-modal');openPackPlaceModal('測試爸爸');});r=await chk();
 ok(!r.hs&&r.small.length===0&&r.btns.length===0&&!r.x,`11 ${w} 選地點視窗：合格 `+JSON.stringify(r.small.concat(r.btns)));
 const off=await p.evaluate(async()=>{closeModal('pack-place-modal');return document.getElementById('places-panel').innerText;});
 ok(/外婆家/.test(off),`11 ${w} 長名稱的地點正常顯示`);
 ok(errs.length===0,`11 ${w} 沒有頁面錯誤 `+errs.join('|'));await ctx.close();}

// 12. 離線時家人上傳的照片：縮圖位置寫「有網路時才看得到」，不顯示壞圖
{const pl=[{id:'plc_f-1',name:'外婆家',type:'other',headcount:1,photoVer:'v9'}];
 const {ctx,p,errs}=await open(b,360,{gas:GAS,places:{[DAD]:'plc_f-1'},placeList:pl},()=> 'HANG');
 await ctx.setOffline(true);
 await p.evaluate(()=>setInvSubMode('item'));
 const t=await p.evaluate(()=>document.getElementById('places-panel').innerText);
 ok(/有網路時才看得到/.test(t)&&/家人看得到/.test(t),'12 離線看不到家人上傳的照片：寫「有網路時才看得到」');
 await ctx.setOffline(false);
 ok(errs.length===0,'12 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

// 13. PR 67 顧問意見：不到 3 天加警示、刪除照片文字定稿、選地點小字、標題、刪除鍵顏色、不再跳「還有幾個包沒選」
{const {ctx,p,errs}=await open(b,360,{places:{[DAD]:'home'}});
 const r=await pillars(p);
 ok(/全家基地：\s*1\.5\s*天\s*⚠️ 還不到 3 天/.test(r.text),'13 家裡只有 1.5 天（糧食 3 份÷2 人）：數字旁寫「⚠️ 還不到 3 天」 實際 '+r.text.slice(0,60));
 const x=await p.evaluate(()=>({msg:PLACE_DELETED_PHOTO_MSG,help:document.body.innerHTML.match(/完全清除雲端照片（選用）<\/strong>：([^<]*)/)[1],
   title:document.querySelector('#pack-place-modal .modal-title').textContent,del:document.querySelector('#place-delete-zone .ml-2btn .btn').className}));
 ok(!/8 週後會自動清掉|只有試算表擁有者看得到/.test(x.msg)&&/能編輯這份試算表的人看得到，不會自動清掉/.test(x.msg)&&!/點一下這則可以收起/.test(x.msg),'13 刪除照片提示照災防定稿，不寫會自動清掉');
 ok(/不會自動清掉/.test(x.help)&&!/每日備份裡/.test(x.help)&&/最多約 8 週/.test(x.help),'13 使用說明：版本記錄不會自動清掉；每日備份寫清楚保留期');
 ok(!/📍/.test(x.title),'13 選地點視窗標題沒有 📍');
 ok(/btn-muted/.test(x.del)&&!/btn-danger/.test(x.del),'13 刪除地點的確認鍵用一般顏色');
 await p.evaluate(()=>openPackPlaceModal('小明'));
 const opt=await p.evaluate(()=>document.getElementById('quick-place-picker').innerText);
 ok(/選了就用「車上」當名稱/.test(opt)&&!/還沒有自訂名稱/.test(opt),'13 還沒建立的類型：小字寫「選了就用「車上」當名稱」');
 await p.evaluate(()=>{document.querySelectorAll('#toast-container .toast').forEach(t=>t.remove());savePackPlaceModal();});
 await p.waitForTimeout(300);
 const t1=await p.evaluate(()=>[...document.querySelectorAll('#toast-container .toast')].map(t=>t.className+'|'+t.innerText));
 ok(t1.some(t=>/請先選一個地點/.test(t))&&!t1.some(t=>/warn/.test(t)),'13 沒選就按儲存：一般樣式提示 '+t1.join(';'));
 await p.evaluate(()=>{document.querySelector('#quick-place-picker [data-act="pick-place-opt"]').click();document.querySelectorAll('#toast-container .toast').forEach(t=>t.remove());savePackPlaceModal();});
 await p.waitForTimeout(2300);
 const t2=await p.evaluate(()=>[...document.querySelectorAll('#toast-container .toast')].map(t=>t.innerText).join(';'));
 ok(!/個包沒有選放在哪裡/.test(t2),'13 存檔後不再另跳「還有幾個包沒選」 '+t2);
 ok(errs.length===0,'13 沒有頁面錯誤 '+errs.join('|'));await ctx.close();}

await b.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
