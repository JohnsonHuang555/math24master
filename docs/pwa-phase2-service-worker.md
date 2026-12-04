# PWA Phase 2：Service Worker 與離線快取技術評估

狀態：**Phase 2A、2B 已實作**（離線頁 + 靜態檔快取、更新提示與版本管理，原生 SW），實際規則以 [`pwa.md`](./pwa.md) 的「Service Worker」一節為準；離線單人練習仍是後續評估。

## 結論

1. **先做原生、最小的 Service Worker**，只處理兩件事：離線時顯示離線頁，以及快取帶 hash 的靜態檔。不快取 HTML、RSC、API。
2. **暫不引入 Serwist**。它在 Turbopack 下要另加 route handler 和 esbuild 編譯，又多一組依賴（見 [ADR 0004](./adr/0004-dependency-supply-chain-policy.md)）。等需要 precache（例如離線單人練習）時再評估。
3. **離線單人練習放到 Phase 3**：遊戲邏輯本來就在 client，技術上可行，但要先解決「舊 HTML + 新 JS」的版本問題。
4. 一開始就做好**停用開關**和**清除流程**，出事時可以一次撤掉 SW。

## 方案比較

| | 原生 `public/sw.js` | Serwist（`@serwist/turbopack`） |
| --- | --- | --- |
| 整合方式 | 一支靜態 JS，layout 裡 `navigator.serviceWorker.register('/sw.js')` | `withSerwist` 包 next.config、`app/serwist/[path]/route.ts` 編譯 `app/sw.ts`、`SerwistProvider` |
| Turbopack | 不受影響 | 官方有 Turbopack 範例；Serwist 10 起只支援 Next.js 15 以上 |
| Precache | 要自己列清單，不建議 | 自動注入 `self.__SW_MANIFEST` |
| 快取策略 | 自己寫（約 60–100 行） | 內建 `defaultCache` 與各種策略 |
| 依賴 | 無 | `serwist`、`@serwist/turbopack`、`esbuild` |
| 適合 | 離線頁 + 靜態檔快取 | 需要 precache 整個 App 時 |

Next.js 官方的 PWA 指南把 Serwist 列為完整離線快取的選項之一，另外也提到實驗性的 `useOffline`。

## 逐項評估

### App Router 快取相容性

- 頁面切換時，App Router 抓的是 RSC payload（請求帶 `RSC: 1` header 或 `_rsc` 參數），不是 HTML。它跟目前部署版本和 router 狀態綁在一起，**SW 不能快取**，一律走網路。
- `/_next/static/**` 檔名帶 hash、內容不會變，可以用 Cache First。`next/font` 自架的字型也在 `/_next/static/media`。
- HTML 用 Network Only，只有網路失敗時才回離線頁。這樣 HTML 永遠是最新版，不會出現舊 HTML 配新 JS。
- Next.js 自己的 client router cache 與 SW 互不影響。

### `next dev` 與 Production

- 開發模式不註冊 SW：`process.env.NODE_ENV !== 'production'` 時不呼叫 `register()`，並在 dev 主動 `unregister()` 掉之前留下的 SW，避免 HMR 拿到舊檔。
- `/sw.js` 要加 `Cache-Control: no-cache, no-store, must-revalidate`（官方指南建議），確保瀏覽器每次都檢查新版。
- E2E 另外 build 到 `.next-e2e`，要測 SW 時才在 Playwright 開啟 `serviceWorkers: 'allow'`；平常的測試維持 `'block'`，避免互相影響。

### Runtime Cache 更新策略

| 請求 | 策略 |
| --- | --- |
| 導覽（HTML） | Network Only，失敗時回 `/~offline`（依語系） |
| RSC payload | 不經過 SW 的快取 |
| `/_next/static/**`、`/icons/**` | Cache First，最多 200 筆、30 天 |
| `/api/**` | 不處理（直接 `return`，交給瀏覽器） |
| 跨網域（Socket.IO、Google 登入、GA） | 不處理 |

### Cache Storage 使用量

- 一次部署的 JS/CSS/字型約數 MB；設 `maxEntries` 和到期時間，並在 `QuotaExceededError` 時清空自己的快取。
- 快取名稱帶版本，例如 `m24-static-v1`；`activate` 時刪掉其他版本。
- iOS 加到主畫面的 App 有自己的儲存空間，跟 Safari 分開，玩家第一次開啟時快取是空的。

### API、Auth、排行榜不得誤快取

- `/api/auth/**`（Auth.js）、`/api/leaderboard/**`（session token、一次性 nonce、receipt，見 [ADR 0011](./adr/0011-leaderboard-signed-receipts.md)）全部不處理。
- `fetch` handler 一開始就判斷：不是 `GET`、不是同網域、路徑是 `/api/` 開頭，都直接 `return`。
- 已登入狀態依賴的 cookie 不受 SW 影響。

### Socket.IO

- WebSocket 連線不會經過 SW。
- 但 Socket.IO 一開始的 HTTP long-polling（`/socket.io/?EIO=4&transport=polling`）**會**經過 SW 的 `fetch` 事件，即使它在另一個網域（Cloud Run）。所以必須明確略過跨網域請求和 `/socket.io/` 路徑，不能有全站通用的 catch-all 策略。
- 多人重連的 E2E（`e2e/multiplayer.spec.ts`）要在開啟 SW 的情況下再跑一次。

### 離線單人練習

- 經典、挑戰、消消樂、牌桌、心算快答的邏輯都在 client（`useSinglePlay` 等），不需要伺服器。
- 排行榜的 session token 要在開局時向 `/api/leaderboard/session` 取得，離線開局無法上榜，只能當練習。現有的 `PendingScoreSubmitter` 是「登入後補送成績」，不是離線佇列，不能直接拿來用。
- 要離線開啟這些頁面，必須快取 HTML，就會遇到下一節的版本問題。建議 Phase 3 再做：只快取「快速試玩」與「經典模式」兩頁，並用部署版本當快取 key。

### 版本升級與 Cache 清理

- 新 SW 安裝後**不 `skipWaiting()`**，也不由頁面觸發切換：等所有舊分頁關閉後由瀏覽器自然啟用（Phase 2A 定案，理由見 [`pwa.md`](./pwa.md)：單一分頁無法確認其他分頁沒有進行中的遊戲）。若之後需要「有新版本」提示，必須先有可靠的跨分頁判斷。
- `activate` 時刪除舊版本的快取。
- 停用開關：發布一版只有 `self.registration.unregister()` 和清空 caches 的 `sw.js`，前端同時不再註冊。

### 避免舊版 HTML 與新版 JS 不一致

- Phase 2 不快取 HTML，HTML 永遠從網路取得最新版，從根本避免不一致。
- 靜態檔用 Cache First 而且保留到期前的舊版本：玩家開著舊頁面時，舊 chunk 仍在快取裡，lazy load 不會 404。
- 部署在 Vercel，可以搭配 Skew Protection（Next.js `deploymentId`），讓舊頁面的請求打到舊部署。
- Phase 3 若要快取 HTML，快取 key 必須帶部署版本，版本不符時丟棄。

## 建議的 Phase 2 PR 切分

1. `public/sw.js`（離線頁 + 靜態檔快取 + 略過規則）、`/~offline` 頁（三語系）、`next.config` 的 `/sw.js` headers，並且只在 production 註冊。
2. 停用開關（Phase 2A 已做）；「有新版本」提示暫不做（見上方版本升級一節）。
3. Playwright：離線時導覽顯示離線頁；`/api/**`、Socket.IO 不經過快取；多人重連不受影響。
4. 真機確認 iOS 加到主畫面後的離線頁與更新流程。

## 參考資料

- [Next.js：Progressive Web Apps 指南](https://nextjs.org/docs/app/guides/progressive-web-apps)
- [Serwist：Next.js + Turbopack](https://serwist.pages.dev/docs/next/turbo)
- [Next.js 16 發布說明](https://nextjs.org/blog/next-16)
