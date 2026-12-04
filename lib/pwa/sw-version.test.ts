// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SW_CACHE_PREFIX } from './service-worker';

/**
 * public/sw.js 的版本守門：
 * 瀏覽器只要發現 sw.js 有任何一個位元組不同，就會安裝成新版並等待啟用，
 * 而更新提示與快取清除都靠 VERSION 分辨版本。所以 sw.js 一改就必須換 VERSION。
 *
 * 這個測試失敗時：
 * 1. 把 public/sw.js 的 VERSION 改成新值（v2 → v3）
 * 2. 把下面的 version 與 hash 換成測試訊息裡印出的新值
 */
const RECORDED = {
  version: 'v2',
  hash: '983da95e2b3d71d39eefe66be622b432ca68878a0ea03e5c305cb26370f705db',
};

const SOURCE = readFileSync(
  path.join(process.cwd(), 'public', 'sw.js'),
  'utf8',
);

function readVersion(source: string) {
  const match = /^const VERSION = '([^']+)';$/m.exec(source);
  return match?.[1] ?? null;
}

/** VERSION 那一行以外的內容 */
function contentHash(source: string) {
  const normalized = source
    .replace(/\r\n/g, '\n')
    .replace(/^const VERSION = '[^']*';$/m, "const VERSION = '__VERSION__';");
  return createHash('sha256').update(normalized).digest('hex');
}

describe('public/sw.js 版本管理', () => {
  it('VERSION 存在且格式為 v + 數字', () => {
    expect(readVersion(SOURCE)).toMatch(/^v\d+$/);
  });

  it('sw.js 內容改變時 VERSION 也要改', () => {
    const version = readVersion(SOURCE);
    const hash = contentHash(SOURCE);
    if (hash !== RECORDED.hash) {
      // 內容變了：VERSION 必須換成新值，並更新這裡的紀錄
      expect(
        version,
        `public/sw.js 內容變了，請把 VERSION 改成新值，並把本測試的 RECORDED 更新為 { version: '<新版本>', hash: '${hash}' }`,
      ).not.toBe(RECORDED.version);
      expect.fail(
        `請更新 RECORDED：{ version: '${version}', hash: '${hash}' }`,
      );
    }
    expect(version).toBe(RECORDED.version);
  });

  it('快取名稱都帶前綴與 VERSION，舊版快取才能被安全清除', () => {
    expect(SOURCE).toContain(`const CACHE_PREFIX = '${SW_CACHE_PREFIX}';`);
    expect(SOURCE).toMatch(
      /const OFFLINE_CACHE = `\$\{CACHE_PREFIX\}offline-\$\{VERSION\}`;/,
    );
    expect(SOURCE).toMatch(
      /const STATIC_CACHE = `\$\{CACHE_PREFIX\}static-\$\{VERSION\}`;/,
    );
  });

  it('改動任何一行都會被偵測到', () => {
    const changed = SOURCE.replace(
      'const STATIC_MAX_ENTRIES = 150;',
      'const STATIC_MAX_ENTRIES = 151;',
    );
    expect(contentHash(changed)).not.toBe(contentHash(SOURCE));
    // 只改 VERSION 不會影響內容 hash
    expect(
      contentHash(
        SOURCE.replace("const VERSION = 'v2';", "const VERSION = 'v9';"),
      ),
    ).toBe(contentHash(SOURCE));
  });
});
