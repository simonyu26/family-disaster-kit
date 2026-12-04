// 預設字級 115%：node default-font-115.js（需 localhost:8765）
// 平時模式 html 115%、緊急模式 100%、列印 100%；9 個畫面在 360／390 沒有橫向捲動、頂部列與底部導覽不蓋住內容、輸入框 ≥16px
const {chromium}=require('playwright');
let fail=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++;};
const SH='/mnt/project-files/reviews/shots-default-font-115/';require('fs').mkdirSync(SH,{recursive:true});
const MEM={'測試爸':{name:'測試爸',memberType:'main',avatar:'🧔'},'小明':{name:'小明',memberType:'light',avatar:'🧑'}};
const VIEWS=[['物資-夥伴背包',"switchTab('inventory');setInvSubMode('character')"],['物資-物資總覽',"switchTab('inventory');setInvSubMode('item')"],
 ['地圖-逃生導航',"switchTab('map');setMapSubMode('nav')"],['地圖-地圖整備',"switchTab('map');setMapSubMode('prep')"],
 ['情報-即時情報',"switchTab('guide');setGuideSubMode('live')"],['情報-應變計畫',"switchTab('guide');setGuideSubMode('plan')"],
 ['營地-營火',"switchTab('camp');setCampSubMode('fire')"],['營地-說明與系統',"switchTab('camp');setCampSubMode('sys')"]];
const report=[];
(async()=>{
  const b=await chromium.launch();
  for(const [w,h] of [[360,800],[390,844]]){
    for(const em of [false,true]){
      const ctx=await b.newContext({viewport:{width:w,height:h}});await ctx.route(/^https?:\/\/(?!localhost)/,r=>r.abort());
      await ctx.addInitScript(`try{localStorage.clear();localStorage.setItem('camp_local_mode_notice_shown','1');localStorage.setItem('camp_last_backup_at',String(Date.now()));localStorage.setItem('camp_members_cache_v19',${JSON.stringify(JSON.stringify(MEM))});${em?"localStorage.setItem('camp_emergency_mode','1');":''}}catch(e){}`);
      const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
      await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(1000);
      const hf=await p.evaluate(()=>parseFloat(getComputedStyle(document.documentElement).fontSize));
      const views=em?[['緊急模式首頁','']]:VIEWS;
      ok(em?hf===16:Math.abs(hf-18.4)<0.01,`${w} ${em?'緊急模式':'平時模式'} 根字級 ${hf}px（應為 ${em?16:18.4}）`);
      for(const [name,js] of views){
        if(js){await p.evaluate(js);await p.waitForTimeout(350);await p.evaluate(()=>window.scrollTo(0,0));}
        const r=await p.evaluate(()=>{
          const tb=document.querySelector('.top-bar').getBoundingClientRect();
          const nav=document.querySelector('.bottom-nav');const nb=nav?nav.getBoundingClientRect():null;
          const pb=parseFloat(getComputedStyle(document.body).paddingBottom);
          const inputs=[...document.querySelectorAll('input,select,textarea')].filter(e=>e.offsetParent&&!['checkbox','radio','hidden','range','file','color'].includes(e.type)).map(e=>({id:e.id||e.className,fs:parseFloat(getComputedStyle(e).fontSize)})).filter(x=>x.fs<16);
          // 按鈕與膠囊文字超過兩行
          const lines=e=>{const rg=document.createRange();rg.selectNodeContents(e);const tops=new Set([...rg.getClientRects()].filter(r=>r.width>1).map(r=>Math.round(r.top/4)));return tops.size;};
          const multi=[...document.querySelectorAll('button,.btn,.sub-btn,.city-chip')].filter(e=>e.offsetParent&&!e.classList.contains('em-end-btn')&&e.getBoundingClientRect().top<innerHeight).map(e=>[e.textContent.trim().replace(/\s+/g,' ').slice(0,14),lines(e)]).filter(x=>x[1]>2);
          const fab=document.querySelector('.fab-container');const fb=fab&&fab.offsetParent!==null?fab.getBoundingClientRect():null;
          return {sw:document.documentElement.scrollWidth,tbH:Math.round(tb.height),navH:nb?Math.round(nb.height):0,navTop:nb?Math.round(nb.top):0,pb,inputs,multi,fabOverNav:fb&&nb?fb.bottom>nb.top:false};});
        const tag=`${w} ${name}`;
        ok(r.sw<=w,`${tag} 沒有橫向捲動（${r.sw}）`);
        ok(r.inputs.length===0,`${tag} 輸入框都 ≥16px`+(r.inputs.length?JSON.stringify(r.inputs):''));
        if(!em){ok(r.navH>0&&r.pb>=r.navH,`${tag} 底部導覽 ${r.navH}px，頁面底部留白 ${r.pb}px，最後一段不會被蓋住`);
          ok(!r.fabOverNav,`${tag} 浮動按鈕沒有壓到底部導覽`);}
        report.push(`${tag}：頂部列 ${r.tbH}px，導覽 ${r.navH}px`+(r.multi.length?`，超過兩行：${r.multi.map(x=>x[0]+'('+x[1]+'行)').join('、')}`:''));
        await p.screenshot({path:SH+`${name}-${w}.png`});
      }
      if(!em){await p.emulateMedia({media:'print'});const pf=await p.evaluate(()=>parseFloat(getComputedStyle(document.documentElement).fontSize));ok(pf===16,`${w} 列印時根字級維持 16px（${pf}）`);await p.emulateMedia({media:'screen'});
        // 進入緊急模式切回 100%，結束後回到 115%
        const t=await p.evaluate(async()=>{toggleEmergencyMode();await new Promise(r=>setTimeout(r,300));const a=parseFloat(getComputedStyle(document.documentElement).fontSize);toggleEmergencyMode();await new Promise(r=>setTimeout(r,300));return [a,parseFloat(getComputedStyle(document.documentElement).fontSize)];});
        ok(t[0]===16&&Math.abs(t[1]-18.4)<0.01,`${w} 切換緊急模式：進入 ${t[0]}px、結束 ${t[1]}px`);}
      ok(errs.length===0,`${w} ${em?'緊急':'平時'} 沒有頁面錯誤`+(errs.length?'：'+errs.join(';'):''));
      await ctx.close();
    }
  }
  await b.close();
  console.log('--- 版面紀錄（給 PR 說明）');report.forEach(x=>console.log('INFO '+x));
  console.log(fail?`${fail} 項失敗`:'全部通過');process.exit(fail?1:0);
})();
