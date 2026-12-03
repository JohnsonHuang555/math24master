# PWA（加到主畫面）

24點大師可以加到手機主畫面，之後像 App 一樣用獨立視窗開啟。目前**沒有 Service Worker**，所以沒有離線功能；離線快取的評估見 [`pwa-phase2-service-worker.md`](./pwa-phase2-service-worker.md)。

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

### iOS 其他瀏覽器

- [ ] iOS Chrome：提示顯示「網址列或選單裡的分享按鈕」，照步驟可以加到主畫面。
- [ ] LINE、Facebook、Instagram 內建瀏覽器：不顯示安裝提示。
