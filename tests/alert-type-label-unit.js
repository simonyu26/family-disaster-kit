const fs=require('fs');const s=require(require('path').join(__dirname,'read-src.js'))(process.argv[2]);
const a=s.indexOf('    const ALERT_TYPE_WORDS'),b=s.indexOf('    // 整包 0 筆');
const m=new (require('module'))();m._compile(s.slice(a,b)+';module.exports=getAlertTypeLabel;','x.js');const f=m.exports;
const T=[[{title:'地震海嘯警報',summary:''},'海嘯'],[{title:'臺北市 地震報告',summary:'恐有土石流'},'地震'],[{title:'特報',summary:'山區有大豪雨'},'豪雨'],
[{title:'超大豪雨特報',summary:''},'豪雨'],[{title:'臺北市 道路封閉',summary:'施工'},''],[{title:'颱風警報',summary:'強風'},'颱風'],[{title:'低溫特報',summary:''},'低溫'],
[{title:'水庫放流通知',summary:'淹水'},'水庫放流'],[{},''],[null,''],[{title:'大雷雨即時訊息',summary:'大雨'},'大雷雨'],[{title:'疏散避難 地震',summary:''},'疏散避難'],
// 進度表 ② #30：標題寫「解除」不掛標籤；摘要提到解除照舊
[{title:'解除豪雨特報',summary:''},''],[{title:'解除陸上強風特報',summary:'強風'},''],[{title:'豪雨特報',summary:'前一則大雨特報已解除'},'豪雨'],
[{title:'解除北部豪雨特報，南部持續',summary:''},'豪雨'],[{title:'解除部分地區低溫特報，其餘維持',summary:''},'低溫'],[{title:'解除大雨特報，山區仍有大雨',summary:''},'大雨']];
let fail=0;for(const [x,e] of T){const g=f(x);if(g!==e){fail++;console.log('FAIL',JSON.stringify(x),g,e);}}console.log(`${T.length-fail}/${T.length} passed`);
