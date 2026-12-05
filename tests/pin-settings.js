// ② #14 通行碼小改善（前端，v2.9.28）驗證：node pin-settings.js（本機 http://localhost:8765）
// 網址、網域、通行碼都是虛構（S-08）；請求由測試攔截。
const {chromium}=require('playwright');
const BASE='http://localhost:8765/';
const GAS='https://script.google.com/macros/s/TEST-FAKE-ID/exec';
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
(async()=>{const b=await chromium.launch();
 const ctx=await b.newContext({viewport:{width:360,height:800}});const posts=[];
 await ctx.route(/^https?:\/\/(?!localhost)/,async r=>{const q=r.request();const u=q.url();
   if(!u.startsWith('https://script.google.com/')) return r.abort();
   if(q.method()==='GET') return r.fulfill({status:200,contentType:'application/json',body:'{"ok":false}'});
   const body=JSON.parse(q.postData()||'{}');posts.push({url:u,body});
   const resp=body.action==='setFamilyPin'?{ok:true,pinRequired:true}:{ok:true,inventory:{characters:[],categories:[],items:[]},members:{},locations:[],contacts:[],snapshots:[],serverTime:'2026-11-23T00:00:00Z'};
   return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(resp)});});
 await ctx.addInitScript(([g])=>{try{if(!sessionStorage.getItem('i')){localStorage.setItem('camp_gas_url',g);localStorage.setItem('camp_gas_pin','TESTPIN99');localStorage.setItem('camp_local_mode_notice_shown','1');sessionStorage.setItem('i','1');}}catch(e){}},[GAS]);
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.goto(BASE+'index.html');await p.waitForTimeout(1200);
 const toasts=[];await p.exposeFunction('__toast',t=>toasts.push(t));
 await p.evaluate(()=>{new MutationObserver(ms=>ms.forEach(m=>m.addedNodes.forEach(n=>n.innerText&&window.__toast(n.innerText)))).observe(document.getElementById('toast-container'),{childList:true});});
 // 1. 網址格式
 const good=['https://script.google.com/macros/s/AKfycbTEST_id-1/exec','https://script.google.com/a/macros/example.org/s/AKfycbTEST_id-1/exec','https://script.google.com/macros/s/AKfycbTEST/dev','https://script.google.com/a/macros/sub.example.edu.tw/s/AKfycbTEST/exec'];
 const bad=['https://script.google.com.evil.com/macros/s/AKfycbTEST/exec','http://script.google.com/macros/s/AKfycbTEST/exec','https://script.google.com/macros/s/AKfycbTEST/exec/extra','https://script.google.com/macros/s/AKfycbTEST/exec?x=1','https://script.google.com/macros/s/AKfycbTEST/exec#a','https://script.google.com/a/macros//s/AKfycbTEST/exec','https://script.google.com/a/macros/s/AKfycbTEST/exec','https://script.google.com/a/example.org/macros/s/AKfycbTEST/exec','https://script.google.com/macros/s//exec','https://evil.com/https://script.google.com/macros/s/AKfycbTEST/exec','https://script.google.com/a/macros/ex?x/s/AKfycbTEST/exec'];
 const res=await p.evaluate(([g,b])=>({g:g.map(u=>GAS_URL_PATTERN.test(u)),b:b.map(u=>GAS_URL_PATTERN.test(u))}),[good,bad]);
 good.forEach((u,i)=>ok(res.g[i],'1 接受：'+u));
 bad.forEach((u,i)=>ok(!res.b[i],'1 擋下：'+u));
 // 2. 設定頁存 Workspace 網址：存得進去；錯的格式擋下並提示
 const ws='https://script.google.com/a/macros/example.org/s/AKfycbWS/exec';
 await p.evaluate(u=>{document.getElementById('setting-gas-url').value=u;document.getElementById('setting-gas-pin').value='TESTPIN99';saveSettings();},ws);await p.waitForTimeout(500);
 ok(await p.evaluate(()=>getGasUrl())===ws&&posts.some(x=>x.url===ws),'2 Workspace 網址存得進去，同步送到這個網址');
 toasts.length=0;
 await p.evaluate(()=>{document.getElementById('setting-gas-url').value='https://script.google.com.evil.com/macros/s/X/exec';saveSettings();});await p.waitForTimeout(200);
 ok(await p.evaluate(()=>getGasUrl())===ws&&toasts.some(t=>/雲端網址格式不正確/.test(t)&&/a\/macros\/網域/.test(t)),'2 錯的網址：不存，提示裡有 Workspace 格式');
 // 3. 原本已存好的網址（不重新驗證）照常使用
 await p.evaluate(g=>localStorage.setItem('camp_gas_url',g),GAS);posts.length=0;
 await p.evaluate(()=>syncWithServer(true));await p.waitForTimeout(500);
 ok(posts.some(x=>x.url===GAS),'3 原本存好的一般網址照常同步');
 // 4. 換家庭通行碼：空的、太短都不送；夠長才送，送出後本機改成新碼
 for(const [v,label] of [['','空的'],['12345','5 碼']]){
   posts.length=0;toasts.length=0;
   await p.evaluate(v=>{document.getElementById('setting-gas-pin').value=v;return saveGasServerPin();},v);await p.waitForTimeout(200);
   ok(posts.length===0&&toasts.some(t=>/至少要 6 碼/.test(t)&&/不能留空/.test(t))&&await p.evaluate(()=>getGasPin())==='TESTPIN99',`4 新通行碼${label}：不送出、提示、本機通行碼不變`);
 }
 posts.length=0;toasts.length=0;
 await p.evaluate(()=>{document.getElementById('setting-gas-pin').value='NEWPIN77';return saveGasServerPin();});await p.waitForTimeout(400);
 const sp=posts.find(x=>x.body.action==='setFamilyPin');
 ok(sp&&sp.body.oldPin==='TESTPIN99'&&sp.body.newPin==='NEWPIN77'&&await p.evaluate(()=>getGasPin())==='NEWPIN77','4 6 碼以上：送出換碼，本機改成新通行碼');
 ok(toasts.some(t=>/已換成新的家庭通行碼/.test(t))&&!toasts.some(t=>/解除/.test(t)),'4 成功提示不提「解除」');
 const html=await p.content();ok(!/已解除雲端通行碼|解除通行碼/.test(html),'4 頁面原始碼沒有「解除通行碼」字樣');
 ok(errs.length===0,'沒有頁面錯誤 '+errs.join('|'));
 await b.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})();
