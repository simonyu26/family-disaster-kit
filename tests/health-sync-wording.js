// S-03 健康資料同步用語：node health-sync-wording.js（原始碼檢查可傳 index.html 路徑：node health-sync-wording.js <index.html 路徑>）
const {chromium}=require('playwright');const fs=require('fs');
const SH='/mnt/project-files/reviews/shots-health-sync-wording/';fs.mkdirSync(SH,{recursive:true});let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
(async()=>{const b=await chromium.launch();
 for(const w of [360,390]){
  const ctx=await b.newContext({viewport:{width:w,height:800}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(700);
  await p.evaluate(()=>{switchTab('camp');setCampSubMode('sys');let sec=document.getElementById('camp-cloud-adv-box');let c=sec;while(c&&c!==document.body){if(c.style&&c.style.display==='none'&&c.id)toggleInfoSection(c.id);c=c.parentElement;}});await p.waitForTimeout(200);
  const r=await p.evaluate(()=>{const cb=document.getElementById('setting-sync-health');const grp=cb.closest('.form-group');grp.scrollIntoView({block:'center'});
    const note=grp.querySelector('.health-sync-note');const cs=note&&getComputedStyle(note);
    return {text:grp.textContent,font:cs&&parseFloat(cs.fontSize),vis:note&&note.offsetHeight>0,noScroll:document.documentElement.scrollWidth<=innerWidth};});
  ok(!/加密|🔒/.test(r.text),`${w} 勾選區沒有「加密」或 🔒`);
  ok(r.text.includes('同步到家人共用的試算表')&&r.text.includes('都可能看到')&&r.text.includes('版本記錄')&&r.text.includes('把每位家人的成員資料各存一次'),`${w} 主句與說明是定稿文字`);
  ok(r.vis&&r.font>=12,`${w} 說明看得到且 ≥12px（${r.font}）`);ok(r.noScroll,`${w} 沒有橫向捲動`);
  await p.waitForTimeout(150);await p.screenshot({path:SH+`health-sync-${w}.png`});
  ok(errs.length===0,`${w} 沒有頁面錯誤 ${errs.join('|')}`);await ctx.close();}
 const src=require(require('path').join(__dirname,'read-src.js'))(process.argv[2]||'/home/user/family-disaster-kit/index.html');
 ok(!/健康欄位已加密同步|加密後同步至試算表|健康欄位僅存本機/.test(src),'原始碼沒有舊的「加密」字句');
 ok(src.includes('健康資料已同步到試算表')&&src.includes('健康資料只存在這支手機'),'存檔提示是定稿文字');
 await b.close();console.log(fail?fail+' FAIL':'ALL PASS');process.exit(fail?1:0);})();
