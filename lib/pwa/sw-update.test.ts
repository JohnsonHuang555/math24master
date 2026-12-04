import { describe, expect, it, vi } from 'vitest';
import {
  UNKNOWN_SW_VERSION,
  UPDATE_CHECK_INTERVAL_MS,
  getWorkerVersion,
  isUpdateWaiting,
  shouldShowUpdateNotice,
  watchServiceWorkerUpdates,
} from './sw-update';

/** 可派發事件的假 ServiceWorker */
class FakeWorker extends EventTarget {
  constructor(
    public state: ServiceWorkerState,
    public scriptURL = 'https://math24master.com/sw.js',
  ) {
    super();
  }
  postMessage = vi.fn();
  setState(state: ServiceWorkerState) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

/** 可派發事件的假 ServiceWorkerRegistration */
class FakeRegistration extends EventTarget {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  active: FakeWorker | null = null;
  update = vi.fn(async () => undefined);

  /** 模擬瀏覽器找到新版：updatefound → installing → installed（有 active 時進入 waiting） */
  async installNew(worker = new FakeWorker('installing')) {
    this.installing = worker;
    this.dispatchEvent(new Event('updatefound'));
    this.installing = null;
    if (this.active) this.waiting = worker;
    worker.setState('installed');
    await flush();
    return worker;
  }
}

class FakeContainer extends EventTarget {
  controller: FakeWorker | null = null;
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function setup({
  controlled = true,
  version = 'v3',
}: { controlled?: boolean; version?: string } = {}) {
  const registration = new FakeRegistration();
  const container = new FakeContainer();
  const target = new EventTarget();
  const doc = new EventTarget();
  if (controlled) {
    registration.active = new FakeWorker('activated');
    container.controller = registration.active;
  }
  let time = 1_000_000;
  let visible = true;
  const onWaiting = vi.fn();
  const onUpdated = vi.fn();
  const getVersion = vi.fn(async () => version);
  const stop = watchServiceWorkerUpdates(
    registration as unknown as ServiceWorkerRegistration,
    {
      onWaiting,
      onUpdated,
      container: container as unknown as ServiceWorkerContainer,
      target: target as unknown as Window,
      doc: doc as unknown as Document,
      isVisible: () => visible,
      now: () => time,
      getVersion,
    },
  );
  return {
    registration,
    container,
    target,
    doc,
    onWaiting,
    onUpdated,
    getVersion,
    stop,
    advance: (ms: number) => (time += ms),
    setVisible: (v: boolean) => (visible = v),
  };
}

describe('isUpdateWaiting：首次安裝與更新的區別', () => {
  const worker = {} as ServiceWorker;
  it('頁面已受舊版控制、另有新版等待：是更新', () => {
    expect(isUpdateWaiting({ waiting: worker, active: worker }, worker)).toBe(
      true,
    );
  });
  it('首次安裝：頁面沒有 controller，不是更新', () => {
    expect(isUpdateWaiting({ waiting: worker, active: worker }, null)).toBe(
      false,
    );
    expect(isUpdateWaiting({ waiting: worker, active: null }, null)).toBe(
      false,
    );
  });
  it('沒有等待中的版本', () => {
    expect(isUpdateWaiting({ waiting: null, active: worker }, worker)).toBe(
      false,
    );
  });
});

describe('watchServiceWorkerUpdates', () => {
  it('首次安裝（頁面沒有 controller）不會被當成更新', async () => {
    const t = setup({ controlled: false });
    const worker = await t.registration.installNew();
    // 沒有 active，所以首次安裝直接啟用，不會進 waiting
    expect(t.registration.waiting).toBeNull();
    worker.setState('activated');
    await flush();
    expect(t.onWaiting).not.toHaveBeenCalled();
  });

  it('updatefound → installed 進入 waiting 時通知一次，並帶版本', async () => {
    const t = setup({ version: 'v3' });
    const worker = await t.registration.installNew();
    expect(t.getVersion).toHaveBeenCalledWith(worker);
    expect(t.onWaiting).toHaveBeenCalledTimes(1);
    expect(t.onWaiting).toHaveBeenCalledWith('v3');
  });

  it('開始監看時已經有新版在等待（例如重新開頁）', async () => {
    const registration = new FakeRegistration();
    registration.active = new FakeWorker('activated');
    registration.waiting = new FakeWorker('installed');
    const container = new FakeContainer();
    container.controller = registration.active;
    const onWaiting = vi.fn();
    watchServiceWorkerUpdates(
      registration as unknown as ServiceWorkerRegistration,
      {
        onWaiting,
        onUpdated: vi.fn(),
        container: container as unknown as ServiceWorkerContainer,
        target: new EventTarget() as unknown as Window,
        doc: new EventTarget() as unknown as Document,
        getVersion: async () => 'v3',
      },
    );
    await flush();
    expect(onWaiting).toHaveBeenCalledWith('v3');
  });

  it('重複事件不會重複通知', async () => {
    const t = setup();
    const worker = await t.registration.installNew();
    // 同一個 worker 的 statechange 再觸發、registration 再發 updatefound
    worker.dispatchEvent(new Event('statechange'));
    t.registration.dispatchEvent(new Event('updatefound'));
    await flush();
    expect(t.onWaiting).toHaveBeenCalledTimes(1);
  });

  it('等待中的版本又被更新的版本取代時，再通知一次', async () => {
    const t = setup();
    await t.registration.installNew();
    await t.registration.installNew(new FakeWorker('installing'));
    expect(t.onWaiting).toHaveBeenCalledTimes(2);
  });

  it('問版本期間 waiting 已經消失（被取代或啟用）就不通知', async () => {
    const t = setup();
    let resolveVersion!: (v: string) => void;
    t.getVersion.mockImplementationOnce(
      () => new Promise<string>(r => (resolveVersion = r)),
    );
    await t.registration.installNew();
    t.registration.waiting = null;
    resolveVersion('v3');
    await flush();
    expect(t.onWaiting).not.toHaveBeenCalled();
  });

  it('問版本失敗時以 unknown 通知，不會 reject', async () => {
    const t = setup();
    t.getVersion.mockRejectedValueOnce(new Error('boom'));
    await t.registration.installNew();
    expect(t.onWaiting).toHaveBeenCalledWith(UNKNOWN_SW_VERSION);
  });

  it('controllerchange：通知提示移除，不會重新載入', async () => {
    const t = setup();
    t.container.dispatchEvent(new Event('controllerchange'));
    expect(t.onUpdated).toHaveBeenCalledTimes(1);
  });

  it('重新取得焦點或可見時檢查更新，最多每分鐘一次', () => {
    const t = setup();
    t.target.dispatchEvent(new Event('focus'));
    expect(t.registration.update).not.toHaveBeenCalled();

    t.advance(UPDATE_CHECK_INTERVAL_MS);
    t.target.dispatchEvent(new Event('focus'));
    t.doc.dispatchEvent(new Event('visibilitychange'));
    expect(t.registration.update).toHaveBeenCalledTimes(1);

    t.advance(UPDATE_CHECK_INTERVAL_MS);
    t.setVisible(false);
    t.doc.dispatchEvent(new Event('visibilitychange'));
    expect(t.registration.update).toHaveBeenCalledTimes(1);
    t.setVisible(true);
    t.doc.dispatchEvent(new Event('visibilitychange'));
    expect(t.registration.update).toHaveBeenCalledTimes(2);
  });

  it('檢查更新失敗（離線、伺服器錯誤）不會產生未處理的 rejection', async () => {
    const t = setup();
    t.registration.update.mockRejectedValue(new TypeError('Failed to fetch'));
    t.advance(UPDATE_CHECK_INTERVAL_MS);
    t.target.dispatchEvent(new Event('focus'));
    await flush();
    expect(t.registration.update).toHaveBeenCalled();
  });

  it('停止監看後不再通知或檢查', async () => {
    const t = setup();
    t.stop();
    await t.registration.installNew();
    t.container.dispatchEvent(new Event('controllerchange'));
    t.advance(UPDATE_CHECK_INTERVAL_MS);
    t.target.dispatchEvent(new Event('focus'));
    expect(t.onWaiting).not.toHaveBeenCalled();
    expect(t.onUpdated).not.toHaveBeenCalled();
    expect(t.registration.update).not.toHaveBeenCalled();
  });
});

describe('getWorkerVersion', () => {
  it('透過 MessageChannel 取得版本', async () => {
    const worker = {
      postMessage: (msg: { type: string }, ports: MessagePort[]) => {
        expect(msg).toEqual({ type: 'GET_VERSION' });
        ports[0].postMessage({ version: 'v3' });
      },
    } as unknown as ServiceWorker;
    await expect(getWorkerVersion(worker)).resolves.toBe('v3');
  });

  it('沒有回覆時逾時回傳 unknown', async () => {
    const worker = { postMessage: vi.fn() } as unknown as ServiceWorker;
    await expect(getWorkerVersion(worker, 10)).resolves.toBe(
      UNKNOWN_SW_VERSION,
    );
  });

  it('postMessage 丟錯時回傳 unknown', async () => {
    const worker = {
      postMessage: () => {
        throw new Error('InvalidStateError');
      },
    } as unknown as ServiceWorker;
    await expect(getWorkerVersion(worker)).resolves.toBe(UNKNOWN_SW_VERSION);
  });
});

describe('shouldShowUpdateNotice', () => {
  const base = {
    hydrated: true,
    waitingVersion: 'v3',
    dismissedVersion: null,
    isBlocked: false,
  };
  it('有新版在等待時顯示', () => {
    expect(shouldShowUpdateNotice(base)).toBe(true);
  });
  it('沒有等待中的版本（已完成更新）時不顯示', () => {
    expect(shouldShowUpdateNotice({ ...base, waitingVersion: null })).toBe(
      false,
    );
  });
  it('同一版本按過知道了就不再顯示；新的版本會再顯示', () => {
    expect(shouldShowUpdateNotice({ ...base, dismissedVersion: 'v3' })).toBe(
      false,
    );
    expect(
      shouldShowUpdateNotice({
        ...base,
        waitingVersion: 'v4',
        dismissedVersion: 'v3',
      }),
    ).toBe(true);
  });
  it('其他 modal 開著或 localStorage 還沒讀回時不顯示', () => {
    expect(shouldShowUpdateNotice({ ...base, isBlocked: true })).toBe(false);
    expect(shouldShowUpdateNotice({ ...base, hydrated: false })).toBe(false);
  });
});
