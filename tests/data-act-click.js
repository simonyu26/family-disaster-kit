// data-act／data-chg 改寫後按鈕照常運作（② #3）：node data-act-click.js
const {chromium}=require('playwright');let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:390,height:800}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
const p=await ctx.newPage();await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(800);
const r=await p.evaluate(async()=>{
 const calls=[];const spy=n=>{const o=window[n];window[n]=function(...a){calls.push([n,...a]);};};
 ['stepQty','cycleChipState','interactWithBuddy','updateField','toggleItemReady','openMemberModal','deleteMember','hideFromIdCard','openContactModal','deleteContact','deleteLocation','planRouteTo','prefillLocation','focusLocation','rollStockItem'].forEach(spy);
 const ch="小'明";
 membersMap={[ch]:{memberType:'main',avatar:'🧑',buddy:'🐾',mobility:'self'}};
 globalData={characters:[ch],items:[{row:5,id:'i',name:'水',category:'飲水',status:{[ch]:{state:'ready',qty:'2',exp:'',note:'',updatedAt:''}}}]};currentChar=ch;
 contactsData=[{id:'c1',name:'王',group:'core',relation:'友',phone:'0912345678'}];
 locationsData=[{id:'L1',type:'集合點',name:"公'園",note:'',lat:25.03,lng:121.54}];
 renderInventory();renderParty();renderPlanTab();renderCampTab();switchTab('map');renderMapLocations();
 const q=s=>document.querySelector(s);const click=s=>{const e=q(s);if(e)e.click();return !!e;};
 click('[data-act="step-qty"][data-delta="1"]');click('[data-act="buddy"]');click('#locations-list [data-act="route"]');click('#locations-list [data-act="del-loc"]');click('#locations-list [data-act="focus-loc"]');
 click('[data-act="edit-member"]');click('[data-act="edit-contact"]');click('[data-act="del-contact"]');
 const inp=q('[data-chg="update-field"][data-field="note"]');if(inp){inp.value='新備註';inp.dispatchEvent(new Event('change'));}
 const cb=q('[data-chg="toggle-ready"]');if(cb){cb.checked=false;cb.dispatchEvent(new Event('change'));}
 // 重畫後被移出畫面的輸入框仍送得出 change
 const inp2=q('[data-chg="update-field"][data-field="qty"]');renderInventory();if(inp2){inp2.value='9';inp2.dispatchEvent(new Event('change'));}
 invSubMode='overview';renderInventory();click('[data-act="cycle-chip"]');invSubMode='character';
 return calls;});
const has=(n,...a)=>r.some(c=>c[0]===n&&a.every((v,i)=>c[i+1]===v));
console.log(JSON.stringify(r));
ok(has('stepQty',5,"小'明",1),'stepQty');ok(has('interactWithBuddy',"小'明",'pat'),'夥伴互動（外層 stopPropagation 也接得到）');
ok(has('planRouteTo',25.03,121.54,"公'園"),'路線');ok(has('deleteLocation','L1',"公'園"),'刪除點位');ok(has('focusLocation',25.03,121.54),'聚焦點位');
ok(has('openMemberModal',"小'明"),'編輯成員');ok(has('openContactModal','c1'),'編輯聯絡人');ok(has('deleteContact','c1'),'刪除聯絡人');
ok(has('updateField',5,"小'明",'note','新備註'),'備註輸入');ok(has('toggleItemReady',5,"小'明",false),'勾選');
ok(has('updateField',5,"小'明",'qty','9'),'重畫後舊輸入框仍送出');ok(has('cycleChipState',5,"小'明"),'總覽切換狀態');
await b.close();console.log(fail?fail+' FAIL':'ALL PASS');process.exit(fail?1:0);})();
