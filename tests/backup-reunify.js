// 備份檔要帶失聯匯合計畫；舊備份（這段是空的）還原時不洗掉本機計畫。在網站根目錄執行：node /mnt/project-files/tests/backup-reunify.js（需 localhost:8765；不在根目錄時設 SRC=index.html 的路徑）
// 範例資料全為虛構（S-08）
const {chromium}=require('playwright');const fs=require('fs');const path=require('path');const os=require('os');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const KEY='camp_reunify_plan_v22';
const PLAN={phone1991:'0200000000',h1:'測試甲：就地待命',h6:'測試乙：徒步返家',h24:'測試丙：去測試公園',care:'測試爸接小孩'};
async function open(b,w,reu){
  const ctx=await b.newContext({viewport:{width:w,height:740},acceptDownloads:true});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
  await ctx.addInitScript(`(()=>{if(sessionStorage.getItem('__seeded'))return;sessionStorage.setItem('__seeded','1');try{localStorage.clear();}catch(e){}
    localStorage.setItem('camp_local_mode_notice_shown','1');
    localStorage.setItem('camp_inventory_cache_v19',JSON.stringify({characters:['測試爸'],categories:[],items:[]}));
    localStorage.setItem('camp_members_cache_v19',JSON.stringify({'測試爸':{name:'測試爸'}}));
    ${reu?`localStorage.setItem('${KEY}',${JSON.stringify(JSON.stringify(reu))});`:''}})();`);
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(800);return {ctx,p,errs};
}
async function importPkg(p,pkg){
  const f=path.join(os.tmpdir(),'reu-'+Math.random().toString(36).slice(2)+'.json');fs.writeFileSync(f,JSON.stringify(pkg));
  await p.setInputFiles('input[type=file][accept*=".json"]',f);await p.waitForTimeout(500);fs.unlinkSync(f);
  return p.evaluate(k=>({reu:JSON.parse(localStorage.getItem(k)||'null'),
    toast:[...document.querySelectorAll('#toast-container .toast')].map(t=>t.className+'|'+t.textContent).join(' / '),
    h1:document.getElementById('reunify-h1').value,noScroll:document.documentElement.scrollWidth<=innerWidth}),KEY);
}
(async()=>{const b=await chromium.launch();
 for(const w of [360,390]){
  // 1. 匯出帶到計畫
  {const {ctx,p,errs}=await open(b,w,PLAN);
   const [dl]=await Promise.all([p.waitForEvent('download'),p.evaluate(()=>exportFamilyBackupJson())]);
   const pkg=JSON.parse(fs.readFileSync(await dl.path(),'utf8'));
   ok(JSON.stringify(pkg.reunify)===JSON.stringify(PLAN),`${w} 匯出的 reunify 等於本機計畫（含保留欄位）`);
   ok(errs.length===0,`${w} 匯出無錯誤 ${errs.join(';')}`);
   // 2. 匯出→清空→匯入，計畫回來
   await p.evaluate(k=>localStorage.removeItem(k),KEY);
   const r=await importPkg(p,pkg);
   ok(r.reu&&r.reu.h1===PLAN.h1&&r.reu.care===PLAN.care&&r.reu.phone1991===PLAN.phone1991,`${w} 新備份匯入後計畫完整還原`);
   ok(r.h1===PLAN.h1,`${w} 匯入後畫面欄位已更新`);
   ok(/success/.test(r.toast)&&!/舊版備份/.test(r.toast),`${w} 新備份顯示一般成功提示：${r.toast}`);
   ok(r.noScroll,`${w} 無橫向捲動`);
   await ctx.close();}
  // 3. 舊備份（reunify 是 {}），本機已有計畫 → 不洗掉、提示
  {const {ctx,p}=await open(b,w,PLAN);
   const r=await importPkg(p,{version:'v2.8',inventory:{characters:['測試爸'],categories:[],items:[]},members:{'測試爸':{name:'測試爸'}},locations:[],contacts:[],reunify:{}});
   ok(JSON.stringify(r.reu)===JSON.stringify(PLAN),`${w} 舊備份匯入不洗掉本機計畫`);
   ok(/warn/.test(r.toast)&&/原本的計畫還在/.test(r.toast)&&/現在匯出/.test(r.toast),`${w} 舊備份提示寫明原計畫沒動：${r.toast}`);
   await ctx.close();}
  // 4. 舊備份，本機沒有計畫 → 請重新填寫
  {const {ctx,p}=await open(b,w,null);
   const r=await importPkg(p,{version:'v2.8',inventory:{characters:[],categories:[],items:[]},reunify:{h1:'  '}});
   ok(!r.reu,`${w} 舊備份＋本機無計畫：不寫入空計畫`);
   ok(/warn/.test(r.toast)&&/重新填寫/.test(r.toast),`${w} 提示請重新填寫：${r.toast}`);
   await ctx.close();}
  // 5. 備份只有部分欄位、含非文字值 → 合併，非文字不收
  {const {ctx,p}=await open(b,w,PLAN);
   const r=await importPkg(p,{inventory:{characters:[],categories:[],items:[]},reunify:{h1:'備份甲',h6:{x:1},extra:5}});
   ok(r.reu.h1==='備份甲'&&r.reu.h6===PLAN.h6&&r.reu.phone1991===PLAN.phone1991&&!('extra' in r.reu),`${w} 部分欄位合併、非文字值不收`);
   await ctx.close();}
 }
 // 6. 原始碼不再讀錯誤鍵
 const src=require(require('path').join(__dirname,'read-src.js'))(process.env.SRC||'index.html');
 ok(!/getItem\(\s*['"]camp_reunify_v22/.test(src),'index.html 不再讀 camp_reunify_v22 這個錯誤鍵');
 await b.close();console.log(fail?`\n${fail} 項失敗`:'\n全部通過');process.exit(fail?1:0);})();
