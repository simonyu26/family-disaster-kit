const {chromium}=require('playwright');
const PS=['<img src=x onerror="window.__xss=1">',`'");window.__xss=2;//`,'<svg onload=window.__xss=3>'];
(async()=>{const b=await chromium.launch();let fail=0;
for(const X of PS){
 const ctx=await b.newContext({viewport:{width:390,height:800}});
 await ctx.route(/nominatim/,r=>r.fulfill({contentType:'application/json',body:JSON.stringify([{lat:'25.03',lon:'121.54',display_name:'搜尋'+X+',臺北'}])}));
 await ctx.route(/overpass/,r=>r.fulfill({contentType:'application/json',body:JSON.stringify({elements:[{lat:25.03,lon:121.54,tags:{name:'避難'+X}}]})}));
 await ctx.route(/^https?:\/\/(?!localhost)(?!.*(nominatim|overpass))/,r=>r.abort());
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.goto('http://localhost:8765/index.html');await p.waitForTimeout(800);
 const r=await p.evaluate(async(X)=>{
  const out={};
  alertsCache=[{title:'臺北市'+X,summary:'臺北市'+X,author:X,updated:new Date().toISOString()}];
  selectedAlertCity='臺北市';
  try{renderAlertViews();}catch(e){out.alertErr=e.message}
  out.alertShown=document.getElementById('ncdr-alerts-box').innerText.includes(X);
  switchTab('map');await new Promise(r=>setTimeout(r,500));
  const inp=document.querySelector('#map-search-input')||document.querySelector('input[placeholder*="搜尋"]');
  out.inp=!!inp;
  try{ if(inp){inp.value='abc';} if(typeof searchMap==='function') await searchMap(); }catch(e){out.searchErr=e.message}
  try{ await loadNearbyShelters(); }catch(e){out.shErr=e.message}
  await new Promise(r=>setTimeout(r,600));
  // open shelter popup
  const lay=[];markersLayer&&markersLayer.eachLayer(l=>lay.push(l));
  lay.forEach(l=>{try{l.openPopup()}catch(e){}});
  await new Promise(r=>setTimeout(r,300));
  out.popup=(document.querySelector('.leaflet-popup-content')||{}).innerText||'';
  const sr=document.querySelector('.map-search-item [data-act="prefill-loc"]');out.searchName=sr?sr.dataset.name:null;out.xss=window.__xss;return out;},X);
 console.log(JSON.stringify(r),errs.join('|'));
 if(r.xss!==undefined||!r.alertShown) fail++;
 await ctx.close();}
await b.close();console.log(fail?'FAIL':'ALL PASS');})();
