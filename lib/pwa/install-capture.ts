/**
 * 在 hydration 前就接住安裝事件的 inline script（layout 以 beforeInteractive 注入）。
 *
 * Chrome 的 beforeinstallprompt 只發一次，而且可能早於 Next.js 的 JS chunk 執行；
 * 這段 script 先把事件存在 window 上，components/install-event-listener.tsx 載入後再接手。
 */
export const EARLY_INSTALL_EVENT_KEY = '__m24InstallEvent';
export const EARLY_INSTALLED_KEY = '__m24Installed';

export const INSTALL_CAPTURE_SCRIPT = `(function(){
window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.${EARLY_INSTALL_EVENT_KEY}=e;});
window.addEventListener('appinstalled',function(){window.${EARLY_INSTALL_EVENT_KEY}=null;window.${EARLY_INSTALLED_KEY}=true;});
})();`;
