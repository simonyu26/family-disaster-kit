/**
 * 離線補傳量測工具（只在「測試副本」用，不放進正式 Code.gs、不部署）
 * 目的：量 batchSync 一批 100 筆、50 筆各要跑多久（規格 proposals/offline-queue-batch.md）。
 *
 * 用法（全程不碰正式的 GAS 專案與家庭試算表）：
 * 1. 試算表「檔案 ＞ 建立副本」，得到測試試算表，記下它的 ID（網址 /d/ 和 /edit 中間那串）。
 * 2. GAS 專案「總覽 ＞ 建立副本」，得到測試 GAS 專案（指令碼屬性不會跟著複製，通行碼也不會）。
 * 3. 在測試 GAS 專案「專案設定 ＞ 指令碼屬性」新增：
 *      SPREADSHEET_ID = 測試試算表的 ID
 *      BENCH_OK       = test-copy
 * 4. 新增一個檔案，貼上本檔全文，選 benchBatchSync，按「執行」。第一次會要求授權。
 * 5. 看「執行記錄」，把最後兩行（100 筆、50 筆的秒數）回報即可。不用貼試算表 ID 或網址。
 *
 * 寫入內容：每筆都寫回該物資目前的狀態、數量、到期日、備註，只會更新「Updated」時間，
 * 所以測試副本的資料不會被改亂。不需要部署，量完可以直接刪掉測試副本。
 */
function benchBatchSync() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('BENCH_OK') !== 'test-copy') {
    throw new Error('這個量測只能在測試副本執行：請先在測試 GAS 專案的指令碼屬性加 BENCH_OK = test-copy');
  }
  const inv = getInventoryData();
  const cells = [];
  inv.items.forEach(it => {
    inv.characters.forEach(name => {
      const s = it.status[name];
      cells.push({ action: 'updateItem', itemId: it.id || '', itemName: it.name, row: it.row, charName: name,
        state: s.state, qty: s.qty, expDate: s.exp, textNote: s.note, spec: s.spec });
    });
  });
  if (cells.length === 0) throw new Error('測試試算表裡沒有物資，請確認 SPREADSHEET_ID 指到家庭試算表的副本');
  const pick = n => { const out = []; for (let i = 0; i < n; i++) out.push(Object.assign({}, cells[i % cells.length])); return out; };
  [100, 50].forEach(n => {
    const t0 = Date.now();
    const res = handleWriteAction('batchSync', { actions: pick(n) }, { pinRequired: false });
    const sec = (Date.now() - t0) / 1000;
    Logger.log('batchSync ' + n + ' 筆：' + sec.toFixed(1) + ' 秒（平均每筆 ' + (sec / n).toFixed(2) + ' 秒，略過 ' +
      ((res && res.skipped) ? res.skipped.length : '?') + ' 筆）');
  });
}
