# PWA（加到主畫面）

24點大師可以加到手機主畫面，之後像 App 一樣用獨立視窗開啟。Production 環境有一個最小的 Service Worker（Phase 2A）：斷網時顯示離線頁，並快取帶 hash 的靜態檔；有新版在等待時，首頁會顯示小提示（Phase 2B）。**沒有離線遊戲**，也不會離線送出成績。背景評估見 [`pwa-phase2-service-worker.md`](./pwa-phase2-service-worker.md)。

## 架構

| 檔案 | 用途 |
| --- | --- |
| `lib/pwa/manifest.ts` | manifest 共用欄位：`id`、`scope`、`start_url` 規則、圖示、顏色 |
| `app/[locale]/manifest.json/route.ts` | 依語系產生 manifest，名稱與說明來自 `messages/*.json` 的 `Metadata.pwa` |
| `next.config.mjs` | 把 `/manifest.json` rewrite 到 `/zh-TW/manifest.json`，zh-TW 沿用原本的網址 |
| `app/[locale]/layout.tsx` | `<link rel="manifest">` 指向目前語系的 manifest；Apple Web App metadata |
| `lib/pwa/install-prompt.ts` | 安裝提示的判斷規則（純函式）、平台偵測、冷卻期長度 |
| `stores/install-event-store.ts` | 暫存瀏覽器的 `beforeinstallprompt` 事件（不寫入 localStorage） |
| `lib/pwa/install-capture.ts` | layout 以 `beforeInteractive` 注入的 inline script，在 JS chunk 執行前先接住安裝事件 |
| `components/install-event-listener.tsx` | 掛在 layout，接手 inline script 接到的事件，之後持續接 `beforeinstallprompt` / `appinstalled` |
| `stores/a2hs-preference-store.ts` | 玩家偏好：永不提醒、冷卻到期時間、是否已安裝（localStorage `a2hs-preference`） |
| `hooks/useAddToHomeScreen.ts` | 給 UI 用的狀態：是否為獨立視窗、平台、能否叫出原生安裝 |
| `components/add-to-home-screen-prompt.tsx` | 決定何時跳出提示（只掛在首頁） |
| `components/modals/add-to-home-screen-modal.tsx` | 提示內容：Android 安裝按鈕或 iOS 手動步驟 |
| `public/sw.js` | Service Worker 本體（原生，無依賴） |
| `app/[locale]/offline.html/route.ts`、`lib/pwa/offline-page.ts` | 三語系離線頁，完全獨立的 HTML，文字來自 `messages/*.json` 的 `Offline` |
| `lib/pwa/service-worker.ts` | 註冊、停用、重設 SW 的 client 端函式 |
| `lib/pwa/sw-update.ts` | 偵測「有新版在等待」：updatefound、statechange、waiting、controllerchange、回到頁面時檢查更新；只通知、不切換 |
| `stores/sw-update-store.ts` | 等待中的版本（不保存）與按過「知道了」的版本（localStorage `pwa-update-preference`） |
| `components/service-worker-registrar.tsx` | 掛在 layout：production 註冊並監看更新、開發環境移除、`?pwa-reset=1` 清除；不主動切換新版 |
| `components/pwa-update-notice.tsx` | 首頁的更新提示（只告知，沒有「立即更新」） |
| `lib/pwa/sw-version.test.ts` | 版本守門：`sw.js` 內容一改就必須換 `VERSION` |

## Manifest

| 語系 | manifest 網址 | `start_url` | `lang` | 名稱 |
| --- | --- | --- | --- | --- |
| zh-TW | `/manifest.json` | `/` | zh-TW | 24點大師 |
| en | `/en/manifest.json` | `/en` | en | Math24 Master |
| zh-CN | `/zh-CN/manifest.json` | `/zh-CN` | zh-CN | 24点大师 |

- 三個語系共用 `id: "/"` 與 `scope: "/"`：換語言不會變成另一個 App，切換語系時也不會跳出獨立視窗。舊版 manifest 沒寫 `id`，瀏覽器會用 `start_url`（`/`）當 id，所以已安裝的玩家不會被當成新 App。
- `Content-Type: application/manifest+json`。路徑帶副檔名，`proxy.ts` 的 matcher 不會攔截，不會被加上語系前綴或導向。
- 安裝後從 zh-TW 的 `/` 開啟時，沒有 `NEXT_LOCALE` cookie 的玩家仍照既有規則依瀏覽器語言導向（[ADR 0008](./adr/0008-locale-routing-as-needed-prefix.md)），跟一般造訪一致。
- 沒加 `screenshots`、`shortcuts`：目前沒有正式的商店截圖；捷徑要等確認玩家最常直接進入的模式（例如每日挑戰）再加。

## Service Worker（Phase 2A）

### 快取策略

| 請求 | 處理方式 |
| --- | --- |
| 頁面導覽（HTML） | Network First：一律向伺服器取得，**不存快取**；網路失敗時改顯示預先快取的離線頁（依網址的語系前綴挑 zh-TW / en / zh-CN） |
| `/_next/static/**`、`/icons/**`、`/favicon.ico` | Cache First：快取 `m24-pwa-static-{VERSION}`，最多 150 筆、30 天過期，超過上限先刪最早存入的；離線時過期的快取仍可使用 |
| 離線頁 | 安裝 SW 時以 `cache: 'reload'` 預先快取到 `m24-pwa-offline-{VERSION}`（三頁都成功才算安裝成功）；之後有網路的導覽每天最多在背景重抓一次，失敗就保留舊的 |

啟用 navigation preload，減少 SW 啟動對頁面載入的延遲。

### 不經過 SW 的請求

SW 對以下請求不呼叫 `respondWith`，由瀏覽器照常處理，也不會存進快取：

- 非 GET（成績送出、登入等 POST）、帶 `Range` 的請求
- 跨網域請求：Socket.IO 伺服器（Cloud Run）、Google 登入、Google Analytics、Google 頭像
- `/api/**`：包含 `/api/auth/**`（Auth.js）與 `/api/leaderboard/**`（開局憑證、成績收據、排行榜讀取，見 [ADR 0011](./adr/0011-leaderboard-signed-receipts.md)）
- `/socket.io/**`
- App Router 的 RSC payload 與 prefetch（`RSC`、`Next-Router-Prefetch`、`Next-Router-State-Tree` header 或 `_rsc` 參數）
- `/sw.js` 本身，以及其他同網域檔案（`/manifest.json`、`/b2.webp` 等）

因此登入狀態、個人資料、排行榜成績都不會被 SW 快取；HTML 也不快取，不會出現「舊版 HTML 配新版 JS」。

### 離線頁

- `/zh-TW/offline.html`、`/en/offline.html`、`/zh-CN/offline.html`，build 時靜態產生。
- 樣式、圖示、重新嘗試的 script 全部內嵌，不載入任何 Next.js chunk、字型或圖片，完全斷網也能顯示。
- 內容：目前沒有網路連線、多人對戰與排行榜需要網路、重新連線後可以繼續遊玩、「重新嘗試」按鈕（網路恢復時也會自動重新載入）。
- 網址維持原本的頁面（例如 `/en/multiple-play`），重新嘗試就是重新載入那一頁。

### 註冊與更新

- 只在 production build 註冊（`NODE_ENV === 'production'`），等頁面 `load` 之後才註冊，`updateViaCache: 'none'`。
- 開發環境（`next dev`）會主動解除既有的 SW 並清掉它的快取，不會受舊快取干擾。
- `/sw.js` 回應 `Cache-Control: no-cache, no-store, must-revalidate`（`next.config.mjs`）。
- SW **不會** `skipWaiting()` 或 `clients.claim()`，頁面也**不能**要求它提前切換（SW 的 message handler 只回答 `GET_VERSION`）。新版裝好後進入 waiting，直到所有使用舊版的分頁與已安裝的 App 都關閉，瀏覽器才啟用新版。
  - 為什麼不讓首頁分頁觸發切換：SW 是同一個網站所有分頁共用的。分頁 B 停在首頁，不代表分頁 A 沒有正在進行的多人對局；只看單一分頁的網址無法安全判斷。
  - 舊分頁在關閉前一直由舊版控制，它之後延遲載入的 chunk 仍照舊版規則取得（快取或網路）；新版啟用時已經沒有舊頁面，刪除舊版快取也不會影響任何頁面。
  - 只重新整理一個分頁**不會**啟用新版：重新整理時舊頁面還在，瀏覽器不會換版。要關閉所有分頁（含已安裝的 App）再開。
  - 代價：玩家若長時間不關閉分頁或 App，會繼續用舊版 SW。因為 SW 只快取帶 hash 的靜態檔、HTML 永遠從網路取得，這不影響正確性。
- 第一次安裝時目前的頁面還不受 SW 控制（沒有 `clients.claim`），下一次開啟頁面才有離線頁。第一次安裝不會被當成「更新」。

### 更新偵測與提示（Phase 2B）

偵測（`lib/pwa/sw-update.ts`，由 `ServiceWorkerRegistrar` 在註冊後啟動）：

- 開始監看時已有 `registration.waiting`、`updatefound` 後 `installing` 的 `statechange` 變成 `installed`：通知「有新版在等待」。
- 只有「頁面已由某一版控制、另有一版在等待」才算更新；第一次安裝沒有 controller，不會提示。
- 同一個 waiting worker 只通知一次；被更新的版本取代時再通知一次。
- 用 `GET_VERSION` 問等待中版本的 `VERSION`（3 秒逾時，問不到用 `unknown`），作為「同一版本不重複提示」的依據。
- `controllerchange`：移除提示（不重新載入，所以不會有重新載入迴圈）。
- 頁面重新可見或取得焦點時，最多每分鐘呼叫一次 `registration.update()`；失敗（離線、伺服器錯誤）直接略過。

提示（`components/pwa-update-notice.tsx`）：

- 只掛在首頁；首頁的規則、統計、成就、加到主畫面任一 modal 開著時不顯示。
- 底部小卡（`role="status"`），文字：「24點大師有新版本，關閉所有遊戲分頁（含已安裝的 App）後重新開啟即可更新。只重新整理這一頁不會更新，可以繼續玩，不影響目前的遊戲。」英文版用 Math24 Master。
- 只有「知道了」與關閉，兩者都記錄這個版本，同一版本不再提示；有更新的版本時會再提示。
- **沒有「立即更新」**：不呼叫 `skipWaiting()`、不重新載入。
- 沒有等待中的版本（已完成更新）時自動消失。

### 版本管理

- **`sw.js` 內容與 `VERSION`**：瀏覽器只要發現 `/sw.js` 有任何一個位元組不同，就會安裝成新版並等待啟用。所以 `sw.js` 只要有任何變動都要把 `VERSION` 加一（`v2` → `v3`）。`lib/pwa/sw-version.test.ts` 記錄目前內容的 hash，內容變了但 `VERSION` 沒變時單元測試會失敗，訊息會印出要更新的新 hash。
- **快取名稱**：`m24-pwa-static-{VERSION}`、`m24-pwa-offline-{VERSION}`。新版在 `install` 時建立自己的離線頁快取，舊版快取原封不動；新版在 `activate`（所有舊分頁都關閉後）才刪除 `m24-pwa-` 開頭、不是目前版本的快取。新版啟用時已經沒有舊頁面，不會刪到使用中的資源；網站其他 Cache Storage 不受影響。
- **只改離線頁文案**：`sw.js` 沒變就不會有新版 SW，但已安裝的 SW 每天最多會在背景重抓一次離線頁，所以舊玩家最晚在下一次「有網路、超過一天」的開啟時拿到新文案。急著更新也可以順便把 `VERSION` 加一（新版安裝時會重抓）。
- **一般部署（只改遊戲程式）**：`sw.js` 沒變，不會有新版 SW，也不會出現更新提示。HTML 永遠從網路取得，玩家下次開頁就是新版程式。
- **容量**：靜態檔快取以筆數計（150 筆、30 天）。本機 build 的 `/_next/static` 約 50 個檔案、約 3 MB（本機用假字型，正式環境的 Noto Sans 會拆成多個 unicode-range 子集，但瀏覽器只會抓頁面用到的子集）。150 筆足以放下常用頁面的 chunk 與字型，跨多次部署時舊項目依存入順序淘汰，不會持續累積。
- **Vercel 與舊 chunk**：每次部署的 `/_next/static` 檔名帶 hash。正式網域切到新部署後，舊部署的 chunk 是否還能從正式網域取得，取決於 Vercel 是否開啟 Skew Protection（目前 `next.config.mjs` 沒有設定 `deploymentId`，這個 repo 無法確認專案設定）。沒開時，舊分頁之後才載入、而且不在 SW 快取裡的 chunk 可能 404：站內換頁時 Next.js 通常會改用整頁導覽載入新版（進行中的單頁狀態會遺失），已開著的頁面裡的延遲載入元件則可能載入失敗。SW 的快取只能降低機率，不能保證。建議到 Vercel 專案確認並開啟 Skew Protection。

### 停用與清除

停用、清除、重設的每一步都有錯誤處理：瀏覽器拒絕存取 SW 或 Cache Storage（隱私設定、儲存空間錯誤）時只略過該步驟，不會產生未處理的 Promise rejection，網站照常運作；`?pwa-reset=1` 即使清除失敗也會移除參數並重新載入。


| 情境 | 做法 |
| --- | --- |
| 單一玩家的 App 怪怪的 | 請玩家開啟 `https://math24master.com/?pwa-reset=1`：解除 SW、刪除 `m24-pwa-` 開頭的快取，然後重新載入（參數移除）。舊 SW 會繼續控制原本那一頁，所以一定要重新載入；新頁面會重新註冊一份乾淨的 SW |
| 全站緊急停用 | 設 `NEXT_PUBLIC_PWA_SW=off` 並**重新建置部署**（見下方步驟）：玩家下次開啟頁面時，SW 與快取都會被移除、不再註冊；如果那一頁原本受 SW 控制，會自動重新載入一次 |
| SW 本身有問題、頁面無法載入 | 把 `public/sw.js` 換成只做清除的版本並部署（瀏覽器每次導覽都會檢查 `/sw.js`）。這是唯一允許 `skipWaiting()` 的情況：它只清快取並解除註冊，不重新載入頁面，進行中的遊戲不受影響。部署這個版本時 `sw.test.ts`、`sw-version.test.ts` 會失敗，屬預期，事後還原時一併恢復：`self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('m24-pwa-')).map(k => caches.delete(k)))).then(() => self.registration.unregister())));` |

#### 正式環境緊急停用步驟（Vercel）

`NEXT_PUBLIC_PWA_SW` 是**建置時**寫進前端 JS 的公開環境變數：只在 Vercel 後台修改不會影響已經部署的版本，必須重新建置。

1. Vercel 專案 → Settings → Environment Variables：新增 `NEXT_PUBLIC_PWA_SW` = `off`（Production）。
2. Deployments → 最新的 Production 部署 → Redeploy（要重新建置，不要只 Promote 舊的 build）。
3. 部署完成後驗證：無痕視窗開啟正式網站，DevTools → Application → Service workers 沒有 `/sw.js`；或在已安裝 SW 的瀏覽器重新開啟一次，確認 Service workers 與 Cache Storage 的 `m24-pwa-*` 都消失。
4. 已經開著的分頁要等玩家重新載入或重新開啟才會套用（舊分頁跑的是舊 JS）。已安裝的 App 下次開啟時套用。
5. 恢復：刪除該環境變數（或改成其他值）並再次重新建置部署；玩家下次開啟時重新註冊 SW。

本機驗證兩份 build 的切換：`e2e/pwa-kill-switch.spec.ts`（需要另外建置 `.next-e2e-sw-off`，指令寫在檔案開頭）。

### 瀏覽器與平台限制

- **iOS / iPadOS**：加到主畫面的 App 與 Safari 的 SW、快取、cookie 分開；第一次從主畫面開啟時要先連網一次，才會有離線頁。Safari 可能在儲存空間不足時清除快取；長時間沒開啟的網站資料也可能被清除。
- **Android Chrome**：瀏覽器分頁與已安裝的 App 共用同一個 SW。
- **私密瀏覽 / 停用 SW 的瀏覽器**：註冊失敗時直接略過，網站照常運作，只是沒有離線頁。
- **離線時能做的事**：只有離線頁。已經開著的單人遊戲頁面可以繼續玩（遊戲邏輯在瀏覽器），但不能換頁、不能上排行榜；多人對戰依既有的斷線重連規則（5 分鐘寬限期）處理。
- 自動化測試用 Playwright 的離線模擬，它不保證會中斷已建立的 WebSocket，只能證明短暫斷網後遊戲照常進行、Socket.IO 不經過 SW。多人真的斷線、重連的情境，以既有的「遊戲中重新整理」測試與真機確認為準。

## 安裝提示規則

只在**首頁**顯示，延遲 2.5 秒，同一次瀏覽只自動跳一次。同時符合以下條件才顯示：

1. localStorage 已讀回（避免用預設值判斷而閃一下）。
2. 至少玩過一局（沿用 `stats-store` 的遊玩次數）。
3. 不是以獨立視窗開啟，也沒收到過 `appinstalled`。
4. 沒選「不再提醒」。
5. 不在「之後再說」的 7 天冷卻期內。
6. 平台：
   - Android / 桌機 Chromium：必須已收到 `beforeinstallprompt`，否則不顯示，避免出現按了沒反應的按鈕。
   - iOS Safari、iOS Chrome / Edge / Firefox：顯示手動步驟（分享 → 加入主畫面 → 新增），各自用對應的說明。
   - iOS App 內建瀏覽器（LINE、Facebook、Instagram 等）：無法加到主畫面，不顯示。
7. 首頁的規則、統計、成就 modal 開著時延後，不疊在一起。

關閉方式：

| 操作 | 結果 |
| --- | --- |
| 「之後再說」／「知道了」、右上角關閉、點遮罩、Esc | 冷卻 7 天 |
| 勾選「不再提醒」後用任何方式關閉 | 永不提醒 |
| Android 原生安裝對話框按「安裝」 | 記錄為已安裝 |
| Android 原生安裝對話框取消 | 冷卻 7 天 |

`beforeinstallprompt` 事件只能用一次：`promptInstall()` 會先從 store 取出並清空事件，再呼叫 `prompt()`。

## Standalone 檢查結果（Phase 1）

以程式碼靜態檢查，以下項目沒有發現需要立刻修正的問題，仍需真機確認：

- **Safe Area**：viewport 沒設 `viewport-fit=cover`，`apple-mobile-web-app-status-bar-style` 為 `default`，畫面不會延伸到瀏海與狀態列下方。排行榜底部已用 `env(safe-area-inset-bottom)`，之後若改成 `cover` 需要一起檢查猜數字的底部面板與牌桌模式的底部列。
- **觸控範圍**：主要數字牌 74×100px 以上，運算符號 48×48px。多人房間資訊的按鈕是 32×32px（`room-info-area.tsx`），低於 44px，列入後續改善。
- **返回首頁**：各模式頁面都有返回按鈕或離開對局確認（`BackToHomeButton`、`LeaveGameDialog`），獨立視窗沒有瀏覽器返回鍵時也能回首頁。
- **多人房間連結**：分享出去的房間連結會在對方的瀏覽器開啟。iOS 不會把連結導到已安裝的 App；Android Chrome 視設定可能提示改用 App 開啟。
- **登入**：iOS 加到主畫面後的 App 與 Safari 不共用 cookie，第一次要在 App 內重新登入。

## 真機驗收清單

自動化測試只驗證我們自己的判斷與 UI（用假的 `beforeinstallprompt` 事件），以下安裝流程必須用真機確認。

### Android（Chrome）

- [ ] 玩過一局後回首頁，約 2.5 秒跳出提示，按「加到主畫面」出現 Chrome 原生安裝對話框。
- [ ] 安裝後主畫面圖示是圓角或圓形裁切（maskable），不會被切掉內容。
- [ ] 從主畫面開啟是獨立視窗，沒有網址列，狀態列顏色為主題色。
- [ ] 在 `/en` 安裝，App 名稱是 Math24 Master，開啟後在英文版；`/zh-CN` 同理。
- [ ] 在 App 內切換語系，畫面留在獨立視窗內。
- [ ] 原生對話框按取消，7 天內不再自動提示。
- [ ] 已安裝後在 Chrome 分頁開網站，不再提示。
- [ ] 底部系統導覽列不會蓋住遊戲按鈕、牌桌模式底部列、猜數字底部面板。
- [ ] 關掉 App 再開，登入狀態仍在。
- [ ] 從 LINE 點多人房間連結，可以進到房間；在 App 內建立房間並分享連結，對方可以加入。
- [ ] 多人對戰中切到背景再回來，可以重新連線。

### iOS / iPadOS（Safari）

- [ ] 玩過一局後回首頁跳出三個步驟，沒有「加到主畫面」按鈕。
- [ ] 照步驟操作：分享按鈕的位置與說明一致（包含 Safari 把分享放進「⋯」選單的版面）。
- [ ] 主畫面圖示與名稱正確（zh-TW「24點大師」、en「Math24 Master」）。
- [ ] 在 `/en` 加入主畫面，開啟後在英文版。
- [ ] 獨立視窗開啟：頂部內容不被狀態列或瀏海蓋住，底部按鈕不被 Home 指示條蓋住；橫向時左右不被瀏海蓋住。
- [ ] 在 App 內用 Google 登入，可以回到 App 並維持登入；關掉 App 再開仍為登入狀態。
- [ ] 獨立視窗內不再跳出安裝提示。
- [ ] 勾選「不再提醒」後關閉，之後不再提示。
- [ ] iPad：同樣出現手動步驟。

### 離線（Android Chrome、iOS Safari 都要做）

- [ ] 安裝後連網開啟一次，再關掉 App。
- [ ] 開飛航模式後開啟 App：顯示對應語系的離線頁（從 `/en` 安裝的顯示英文），沒有白畫面或瀏覽器的恐龍頁。
- [ ] 離線頁按「重新嘗試」仍停在離線頁；關掉飛航模式後按「重新嘗試」（或等自動重新載入）回到首頁。
- [ ] 單人遊戲進行中開飛航模式：目前這局可以繼續玩；結算時不會誤送成績到排行榜，恢復網路後照常運作。
- [ ] 多人對戰中開飛航模式約 10 秒再關掉：顯示斷線重連提示，之後回到同一場遊戲。
- [ ] 同時開著首頁與一場多人對局（兩個分頁，或 App 加瀏覽器分頁），部署新版：對局不會重新載入或中斷，首頁分頁也不會讓新版提前接手。
- [ ] 關掉所有分頁與 App 再重新開啟，換成新版（Chrome：`chrome://serviceworker-internals` 可確認版本）。
- [ ] 部署新版 `sw.js` 後回到首頁（或切回分頁）：出現更新提示（語系正確）；只重新整理仍有提示且仍是舊版；按「知道了」後同一版本不再出現。
- [ ] 遊戲頁面不顯示更新提示；首頁開著規則或統計時不顯示。
- [ ] 換成新版後提示消失、沒有反覆重新載入，離線頁正常。
- [ ] 開啟 `/?pwa-reset=1` 後一切正常，再開一次 App 也正常。

### iOS 其他瀏覽器

- [ ] iOS Chrome：提示顯示「網址列或選單裡的分享按鈕」，照步驟可以加到主畫面。
- [ ] LINE、Facebook、Instagram 內建瀏覽器：不顯示安裝提示。
