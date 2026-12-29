# 自備離線地圖：切檔工具（第 10 批第 3 步 3a）

## 做什麼
依 `regions.json` 的十個分區，從 Protomaps 某一天的建置檔切出各區 `.pmtiles`（最大 15 級），並產生 `manifest.json`：來源建置日期、每區名稱、範圍、檔名、大小（bytes）、SHA-256。手機下載後用大小與檔頭核對，才標「已下載」（之後 3c 做）。

- 地圖資料：OpenStreetMap（ODbL），畫面要標示「© OpenStreetMap」；底圖由 Protomaps 建置。
- 切好的檔**不進 git**（公開 repo 會越積越大）。放到 Release、發布到網站，都要擁有者另外同意（3b）。

## 怎麼跑
只在 GitHub Actions 手動觸發：Actions ＞ offline-map-build ＞ Run workflow。跑完在該次執行的 Artifacts 下載 `offline-maps-<日期>`（留 30 天）。

換來源日期：改 `.github/workflows/offline-map-build.yml` 的 `PROTOMAPS_BUILD`，走 PR。Protomaps 的每日建置檔會保留多久：待核對；舊日期抓不到時，工作流程會失敗，改成較新的日期即可。

## 分區（2026-12-28 以 20261228 建置檔試切估算）
| 代號 | 分區 | 約略大小 |
|---|---|---|
| north | 雙北基隆 | 55 MB |
| tcm | 桃竹苗 | 71 MB |
| central | 中彰投 | 79 MB |
| ycn | 雲嘉南 | 63 MB |
| kp | 高屏（含小琉球） | 74 MB |
| yilan | 宜蘭（含龜山島） | 31 MB |
| huadong | 花東（含綠島、蘭嶼） | 39 MB |
| penghu | 澎湖 | 2.7 MB |
| kinmen | 金門 | 6.5 MB |
| matsu | 馬祖 | 2.0 MB |

範圍是長方形，相鄰區重疊（澎湖西界離花嶼只差約 0.03 度、花東東界放寬到 121.70 含花蓮港，重切時不要再縮），所以十區合計約 422 MB，比全台單檔（254 MB）多；GitHub Pages 網站上限 1 GB 內。單區超過 150 MB 時工具會停下。

## 測試
`node tests/offline-map-build.js`：用假的 pmtiles 執行檔，不連網，檢查 manifest 欄位、大小與 SHA-256、檔頭不對會停下。
