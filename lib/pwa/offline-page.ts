import { HTML_LANG, type Locale } from '@/i18n/locales';
import { PWA_THEME_COLOR } from './manifest';

/**
 * 離線頁的 HTML。由 Service Worker 預先快取，斷網時直接顯示，
 * 所以必須完全獨立：樣式、圖示、script 都內嵌，不載入任何 Next.js chunk、字型或圖片。
 * 文字由呼叫端從 messages 取得（這裡不放顯示文字）。
 */

/** Service Worker 預先快取的網址，要跟 public/sw.js 的 OFFLINE_URLS 一致 */
export function offlinePagePath(locale: Locale): string {
  return `/${locale}/offline.html`;
}

export type OfflinePageText = {
  siteName: string;
  title: string;
  networkRequired: string;
  resume: string;
  retry: string;
  retrying: string;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// lucide-react 的 WifiOff 圖示
const WIFI_OFF_ICON = `<svg aria-hidden="true" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h.01"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M19 12.859a10 10 0 0 0-2.007-1.523"/><path d="M2 8.82a15 15 0 0 1 4.177-2.643"/><path d="M22 8.82a15 15 0 0 0-11.288-3.764"/><path d="m2 2 20 20"/></svg>`;

export function renderOfflinePage(locale: Locale, text: OfflinePageText) {
  const t = Object.fromEntries(
    Object.entries(text).map(([k, v]) => [k, escapeHtml(v)]),
  ) as OfflinePageText;

  return `<!doctype html>
<html lang="${HTML_LANG[locale]}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="${PWA_THEME_COLOR}">
<meta name="robots" content="noindex">
<title>${t.title} | ${t.siteName}</title>
<style>
:root{color-scheme:light dark;--bg:#f3faf8;--surface:#ffffff;--ink:#132321;--ink-2:#5b6664;--line:#dde5e2;--primary:#0f766e;--primary-edge:#0a5c55;--on-primary:#ffffff;--tint:#d5f0ec}
@media (prefers-color-scheme:dark){:root{--bg:#09090b;--surface:#18181b;--ink:#f4f4f5;--ink-2:#a1a1aa;--line:#2e2e33;--primary:#2dd4bf;--primary-edge:#178276;--on-primary:#042f2b;--tint:#0f2e2b}}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%}
body{min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:24px 16px;background:var(--bg);color:var(--ink);font-family:system-ui,-apple-system,"PingFang TC","PingFang SC","Noto Sans TC","Noto Sans SC","Microsoft JhengHei",sans-serif;line-height:1.6}
main{width:100%;max-width:400px;text-align:center;background:var(--surface);border:1px solid var(--line);border-radius:24px;padding:32px 24px}
.icon{width:72px;height:72px;margin:0 auto 16px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--tint);color:var(--primary)}
h1{font-size:22px;margin:0 0 8px;font-weight:800}
p{margin:0;color:var(--ink-2);font-size:15px}
p+p{margin-top:4px}
button{margin-top:24px;width:100%;min-height:52px;border:0;border-radius:14px;background:var(--primary);color:var(--on-primary);box-shadow:0 4px 0 var(--primary-edge);font:inherit;font-size:17px;font-weight:800;cursor:pointer}
button:active{transform:translateY(2px);box-shadow:0 2px 0 var(--primary-edge)}
button:focus-visible{outline:3px solid var(--primary);outline-offset:3px}
button[disabled]{opacity:.7;cursor:progress}
.site{margin-top:20px;font-size:13px;color:var(--ink-2)}
</style>
</head>
<body>
<main>
<div class="icon">${WIFI_OFF_ICON}</div>
<h1>${t.title}</h1>
<p>${t.networkRequired}</p>
<p>${t.resume}</p>
<button type="button" id="retry" data-retrying="${t.retrying}">${t.retry}</button>
<div class="site">${t.siteName}</div>
</main>
<script>
(function () {
  var button = document.getElementById('retry');
  function retry() {
    button.disabled = true;
    button.textContent = button.getAttribute('data-retrying');
    location.reload();
  }
  button.addEventListener('click', retry);
  // 網路恢復時自動重新載入原本的頁面
  window.addEventListener('online', retry);
})();
</script>
</body>
</html>
`;
}
