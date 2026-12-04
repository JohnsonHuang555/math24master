/**
 * 偵測「有新版 Service Worker 在等待」（client 端，只負責通知，不會切換版本）。
 *
 * 新版裝好後維持 waiting，直到所有使用舊版的分頁與 App 都關閉才由瀏覽器啟用
 * （見 public/sw.js 與 docs/pwa.md）。這裡只把狀態交給 UI 顯示提示，
 * 不會呼叫 skipWaiting、不會重新載入頁面。
 */

/** 頁面重新取得焦點時檢查更新的最短間隔，避免頻繁切換分頁時一直向伺服器要 sw.js */
export const UPDATE_CHECK_INTERVAL_MS = 60 * 1000;

/** 向等待中的 SW 詢問版本的逾時 */
const VERSION_TIMEOUT_MS = 3000;

/** 問不到版本時（例如瀏覽器不支援 MessageChannel）用這個值，仍會提示一次 */
export const UNKNOWN_SW_VERSION = 'unknown';

/**
 * 等待中的 SW 是「更新」還是「第一次安裝」：
 * 目前頁面已經由某一版 SW 控制，而且另有一版在等待，才是更新。
 * 第一次安裝時頁面沒有 controller（SW 不 clients.claim），不會被當成更新。
 */
export function isUpdateWaiting(
  registration: Pick<ServiceWorkerRegistration, 'waiting' | 'active'>,
  controller: ServiceWorker | null,
): boolean {
  return !!registration.waiting && !!registration.active && !!controller;
}

/** 問 SW 的版本（public/sw.js 的 VERSION）。逾時或失敗時回傳 UNKNOWN_SW_VERSION，不會 reject */
export function getWorkerVersion(
  worker: ServiceWorker,
  timeoutMs = VERSION_TIMEOUT_MS,
): Promise<string> {
  return new Promise(resolve => {
    let settled = false;
    const finish = (version: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(version);
    };
    const timer = setTimeout(() => finish(UNKNOWN_SW_VERSION), timeoutMs);
    try {
      const channel = new MessageChannel();
      channel.port1.onmessage = event => {
        const version = event.data?.version;
        finish(typeof version === 'string' ? version : UNKNOWN_SW_VERSION);
      };
      worker.postMessage({ type: 'GET_VERSION' }, [channel.port2]);
    } catch {
      finish(UNKNOWN_SW_VERSION);
    }
  });
}

type ServiceWorkerContainerLike = Pick<
  ServiceWorkerContainer,
  'controller' | 'addEventListener' | 'removeEventListener'
>;

type WatchOptions = {
  /** 有新版在等待；同一個 waiting worker 只會通知一次 */
  onWaiting: (version: string) => void;
  /** 頁面改由新版控制（例如緊急停用版 SW 接手）：提示應該移除 */
  onUpdated: () => void;
  container?: ServiceWorkerContainerLike;
  /** focus 事件來源（測試用） */
  target?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  /** visibilitychange 事件來源（測試用） */
  doc?: Pick<Document, 'addEventListener' | 'removeEventListener'>;
  isVisible?: () => boolean;
  now?: () => number;
  getVersion?: (worker: ServiceWorker) => Promise<string>;
};

/**
 * 監看註冊的更新生命週期：
 * - 目前已有 waiting
 * - updatefound → installing 的 statechange 變成 installed
 * - controllerchange（頁面換了控制者）
 * - 頁面重新可見或取得焦點時，最多每分鐘呼叫一次 registration.update()
 *
 * 回傳停止監看的函式。所有錯誤都會被吞掉，不影響頁面。
 */
export function watchServiceWorkerUpdates(
  registration: ServiceWorkerRegistration,
  {
    onWaiting,
    onUpdated,
    container = navigator.serviceWorker,
    target = window,
    doc = document,
    isVisible = () => document.visibilityState === 'visible',
    now = Date.now,
    getVersion = getWorkerVersion,
  }: WatchOptions,
): () => void {
  let stopped = false;
  const notified = new WeakSet<ServiceWorker>();
  const watchedInstalling = new WeakSet<ServiceWorker>();
  let lastCheck = now();

  const checkWaiting = () => {
    if (stopped) return;
    const waiting = registration.waiting;
    if (!waiting || notified.has(waiting)) return;
    if (!isUpdateWaiting(registration, container.controller)) return;
    notified.add(waiting);
    void getVersion(waiting)
      .catch(() => UNKNOWN_SW_VERSION)
      .then(version => {
        // 問版本的期間如果它已經被取代或啟用，就不提示
        if (!stopped && registration.waiting === waiting) onWaiting(version);
      });
  };

  const watchInstalling = () => {
    const worker = registration.installing;
    if (!worker || watchedInstalling.has(worker)) return;
    watchedInstalling.add(worker);
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') checkWaiting();
    });
  };

  const handleControllerChange = () => {
    if (!stopped) onUpdated();
  };

  const checkForUpdate = () => {
    if (stopped || !isVisible()) return;
    const t = now();
    if (t - lastCheck < UPDATE_CHECK_INTERVAL_MS) return;
    lastCheck = t;
    // 檢查失敗（離線、伺服器錯誤）就等下次，不影響頁面
    registration.update().catch(() => {});
  };

  registration.addEventListener('updatefound', watchInstalling);
  container.addEventListener('controllerchange', handleControllerChange);
  target.addEventListener('focus', checkForUpdate);
  doc.addEventListener('visibilitychange', checkForUpdate);

  // register() 完成時可能已經在安裝或等待
  watchInstalling();
  checkWaiting();

  return () => {
    stopped = true;
    registration.removeEventListener('updatefound', watchInstalling);
    container.removeEventListener('controllerchange', handleControllerChange);
    target.removeEventListener('focus', checkForUpdate);
    doc.removeEventListener('visibilitychange', checkForUpdate);
  };
}

/** 更新提示是否顯示 */
export function shouldShowUpdateNotice(s: {
  hydrated: boolean;
  waitingVersion: string | null;
  dismissedVersion: string | null;
  isBlocked: boolean;
}): boolean {
  if (!s.hydrated || s.isBlocked || !s.waitingVersion) return false;
  return s.waitingVersion !== s.dismissedVersion;
}
