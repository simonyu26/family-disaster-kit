# 網站改用 GitHub Actions 發布：切換、核對與退回（第 10 批第 3 步 3b）

起因：自備離線地圖約 420 MB，不放進 git（公開 repo 會越積越大）。改用 GitHub Actions 發布網站，發布時才從 Release 把地圖放進網站（工程顧問）。App 網址不變。

分兩段（工程顧問）：
1. **第一段（本 PR）**：只換發布方式，內容是 App 需要的檔，和原本分支發布的 App 檔一模一樣；`OFFLINE_MAP_RELEASE` 留空，不放地圖。
2. **第二段（之後另開 PR）**：工程顧問核對線上一致後，擁有者同意建 Release、上傳地圖，再把 `OFFLINE_MAP_RELEASE` 填上 Release 名稱。

## 擁有者操作步驟（第一段）
1. 合併本 PR。合併後 `pages` 工作流程會自動跑一次；這時 Pages 還是「從分支發布」，最後的發布步驟可能失敗（紅叉），網站不受影響，照常是分支發布的版本。
2. 打開 repo 的 **Settings ＞ Pages**，在「Build and deployment」把 **Source** 從「Deploy from a branch」改成 **GitHub Actions**（不用選範本，已經有工作流程）。
3. 打開 **Actions ＞ pages ＞ Run workflow**，分支選 `main`，按 **Run workflow**。等兩個步驟（build、deploy）都打勾，約 1～3 分鐘。
4. 用手機打開 App：看設定頁的版本號和合併的版本一樣；按「緊急應變」四大按鈕都有反應；開飛航模式重開 App，緊急模式照常能用。
5. 把第 3 步那次執行的網址貼給工程顧問。工程顧問拿 build 記錄印出的每個檔 SHA-256 和 `main` 的檔案逐一比對，確認發布的內容正確；線上是否已換成新版本，由第 4 步的手機檢查確認（版本號、四大按鈕、飛航模式）（E-11）。

之後每次合併到 `main`，網站會自動發布，不用再手動按。

## 跟原本不同的地方
- 原本分支發布會把整個 repo 放上網站（含 `tests/`、`tools/`、說明文件，Markdown 也會轉成網頁）。改用 Actions 後只放 `tools/site/site-files.json` 列的 App 檔；那些開發檔的網址之後會是 404。App 本身不受影響。

## 出問題時退回
任何一步失敗、或手機打不開、版本不對：
1. **Settings ＞ Pages**，**Source** 改回 **Deploy from a branch**，分支選 `main`、資料夾選 `/ (root)`，按 **Save**。
2. 等幾分鐘，Actions 會出現「pages build and deployment」並打勾。
3. 手機重開 App，核對版本號與緊急模式。
4. 告訴執行長串和工程顧問哪一步出錯（附 Actions 執行的網址或截圖），不用改程式。

退回後網站就回到原本的分支發布；`pages` 工作流程留著不影響（之後每次合併它的發布步驟會失敗，直到再次切換）。

## 待核對
- 切換 Source 的當下，舊的網站會不會短暫下線：GitHub 文件沒寫，切換後馬上做第 3 步可縮短空窗。
