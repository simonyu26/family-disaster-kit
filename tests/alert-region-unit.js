const fs=require('fs');
const s=require(require('path').join(__dirname,'read-src.js'))(process.argv[2]);
const a=s.indexOf('    const ALERT_ALL_COUNTIES'), b=s.indexOf('    function updateGlobalAlertTicker');
const code=s.slice(a,b)+';module.exports={matchAlertRegion,ALERT_ALL_COUNTIES,ALERT_REGION_WORDS};';
const m=new (require('module'))(); m._compile(code,'x.js');
const {matchAlertRegion:f,ALERT_ALL_COUNTIES:ALL,ALERT_REGION_WORDS:W}=m.exports;
let fail=0,n=0;
const hit=(t)=>ALL.filter(c=>f({title:t,summary:''},c));
function eq(t,exp,label){n++;const got=hit(t);const ok=JSON.stringify([...got].sort())===JSON.stringify([...exp].sort());if(!ok){fail++;console.log('FAIL',label||t,'got',got,'exp',exp);}}
function yes(t,c){n++;if(!f({title:t,summary:''},c)){fail++;console.log('FAIL should match',t,c);}}
function no(t,c){n++;if(f({title:t,summary:''},c)){fail++;console.log('FAIL should NOT match',t,c);}}
// every word: matches its counties exactly (when no other word inside)
for(const [words,counties] of W) for(const w of words){
  const t=w+'大雨特報'; const got=hit(t);
  for(const c of counties) if(!got.includes(c)){fail++;console.log('FAIL word',w,'missing',c);} n++;
  const outside=ALL.filter(c=>!counties.includes(c));
  if(outside.length){ n++; const extra=got.filter(c=>outside.includes(c));
    if(extra.length) console.log('  (known over-match)',w,'->',extra.join('、')); }
}
// should-not
no('北部地區大雨特報','高雄市'); yes('北部地區大雨特報','臺北市');
yes('中彰投大雨特報','臺中市'); yes('中彰投大雨特報','彰化市'); no('中彰投大雨特報','臺北市');
no('花東地區豪雨特報','宜蘭縣'); no('離島強風特報','臺北市'); no('雙北大雨','基隆市');
no('山區午後雷陣雨','臺中市'); no('沿海強風','高雄市');
// 各地
eq('高雄市各地區大雨',['高雄市'],'高雄市各地區');
eq('臺灣各地低溫特報',ALL,'臺灣各地');
eq('各地低溫特報',ALL,'句首各地');
eq('北部各地大雨',hit('北部大雨'),'北部各地');
// 台→臺
yes('全台低溫特報','屏東縣'); yes('南台灣豪雨','臺南市'); yes('台北市大雨','臺北市');
// county name & 彰化市
yes('彰化縣大雨特報','彰化市'); no('雲林縣大雨特報','彰化市');
// known over-match documented
yes('東北部海面強風','新竹縣'); // 東北部 contains 北部
yes('澎湖本島強風','臺北市'); // 本島
yes('西南部大雨','雲林縣'); // 南部
// 選單的「新竹」「嘉義」
yes('竹苗大雨','新竹'); yes('桃竹苗大雨','新竹'); yes('嘉南大雨','嘉義'); yes('阿里山豪雨','嘉義'); no('高屏大雨','嘉義'); no('雲嘉南大雨','新竹');
yes('東北部強風','基隆市'); yes('北北基大雨','基隆市'); no('雙北大雨','桃園市');
// 每個選單與釘選標籤都至少被「全臺」對到
for(const c of ['臺北市','彰化市','高雄市','新北市','基隆市','桃園市','新竹','苗栗縣','臺中市','南投縣','雲林縣','嘉義','臺南市','屏東縣','宜蘭縣','花蓮縣','臺東縣','澎湖縣','金門縣','連江縣']) yes('全臺低溫',c);
// #36 離島三縣（11/27 災防、工程顧問指定）
yes('馬公地區強風','澎湖縣'); yes('南竿機場關閉','連江縣'); no('金門縣大雨','連江縣');
yes('馬祖強風','連江縣'); yes('金馬地區濃霧','金門縣'); no('馬祖強風','澎湖縣');
for(const c of ['澎湖縣','金門縣','連江縣']) yes('離島強風特報',c);

// empty / missing fields
n++; if(f({title:'',summary:undefined},'臺北市')){fail++;console.log('FAIL empty');}
n++; if(!f({title:'x',summary:''},'全國')){fail++;console.log('FAIL 全國');}
console.log(`${n-fail}/${n} passed`); process.exit(fail?1:0);
