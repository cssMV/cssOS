/* CSSOS_WAVE_320 20260521 — Jing: 全局缩略图助手. 把大封面 URL 换成后端缩放代理
 * /api/img-thumb?u=…&w=… (sharp 缩放 + 缓存). 列表/卡片/背景/poster 统一用它, 把
 * 1.3MB 全图降到几十 KB. data:/svg/已是缩略图/相对路径 一律原样返回.
 * CSSOS_WAVE_449 20260527 — Jing: replicate.delivery / fal.media / fal.run 是
 * 第三方临时签名 URL，通常数小时/数天后失效 → 404。用它们走 img-thumb 代理只会刷屏
 * "Failed to load resource: 404"。这类 URL 直接跳过代理返回空字符串；调用方应降级
 * 到 cdn.cssstudio.app 封面或占位图，避免无意义的网络请求。 */
globalThis.cssosThumb = function (url, w) {
  try {
    var s = String(url == null ? "" : url).trim();
    if (!s) return s;
    if (/^data:/i.test(s)) return s;
    if (/\.svg(\?|$)/i.test(s)) return s;
    if (s.indexOf("/api/img-thumb") !== -1) return s;
    /* CSSOS_WAVE_2485 20261213 — 同域【相对路径的位图】也要走代理。
     *
     * W320 原话是「data:/svg/已是缩略图/相对路径 一律原样返回」—— 前三类都对,
     * 第四类是顺手捎带的: 当时相对路径都是 assets/ 下的小图标, 原样返回没问题。
     * 可封面 URL 也可能是相对的 —— 实测作品中心里
     *     /personalization-templates/welcome/en.v1/cover.png
     * 是一张 1920×1080 的 PNG, 画在 94px 宽的卡片格子里。
     * 解码后 1920×1080×4 = 7.9MB, 占整个面板 24.7MB 图片内存的 32% —— 一张图。
     *
     * 关键是【解码内存不看显示尺寸, 只看原图像素】。CSS 把它缩到 94px 不省一个字节:
     * 浏览器必须先把整张 1920×1080 解成位图才谈得上缩放。所以 "反正显示得小" 是错觉,
     * 这是我这次差点放过它的原因。
     *
     * 为什么只放位图进来(png/jpg/jpeg/webp/avif):
     *   · svg 上面已经挡掉 —— 矢量没有解码尺寸这回事, 代理它只会糊;
     *   · 图标多是 svg 或 emoji, 不在此列;
     *   · 实测全页 180 张 <img> 里, 相对路径的位图只有 2 张, 其中
     *     assets/mirror-1.webp 是 index.html 里的字面 src, 【根本不经本函数】。
     *     也就是说这个改动当前只作用于那一张 7.9MB 的封面。先量再改, 不是顺手扩大。
     *
     * 绝对化而不是直接拼: 代理端 `new URL(src)` 对相对路径会抛 "bad u",
     * 必须给它一个真 URL; host 用 location.origin, 落在 THUMB_ALLOW_HOSTS 的
     * cssstudio.app 里。 */
    if (!/^https?:\/\//i.test(s)) {
      if (/^\/?[^?#]*\.(?:png|jpe?g|webp|avif)(?:[?#]|$)/i.test(s)) {
        try {
          var abs = new URL(s, globalThis.location && globalThis.location.origin).href;
          if (/^https?:/i.test(abs)) { s = abs; }
          else { return s; }
        } catch (_r) { return s; }
      } else {
        return s;
      }
    }
    // CSSOS_WAVE_449: skip expired third-party temp CDN URLs — they 404 silently
    // and generate console storms. Return "" so callers fall back to cdn.cssstudio.app
    // or a placeholder. The DB backfill (backfillTempWorkCovers) migrates these to R2.
    try {
      var _h = new URL(s).hostname.toLowerCase();
      if (/(?:^|\.)(?:replicate\.delivery|fal\.media|fal\.run)$/.test(_h)) return "";
    } catch (_u) {}
    var ww = Math.max(48, Math.min(parseInt(w, 10) || 400, 1024));
    return "/api/img-thumb?u=" + encodeURIComponent(s) + "&w=" + ww;
  } catch (_e) { return url; }
};

(() => {
  const dock = document.getElementById("dock");
  const toast = document.getElementById("toast");
  const logoPanel = document.getElementById("logo-panel");
  const foryouPanel = document.getElementById("foryou-panel");
  const watchPanel = document.getElementById("watch-panel");
  const notificationsPanel = document.getElementById("notifications-panel");
  const cssmvPanel = document.getElementById("cssmv-panel");
  const lyricsPanel = document.getElementById("lyrics-panel");
  const musicPanel = document.getElementById("music-panel");
  const videoPanel = document.getElementById("video-panel");
  const settingsPanel = document.getElementById("settings-panel");
  const languagePanel = document.getElementById("language-panel");
  const loginPanel = document.getElementById("login-panel");
  const profilePanel = document.getElementById("profile-panel");
  const subscriptionPanel = document.getElementById("subscription-panel");
  const userAdminPanel = document.getElementById("user-admin-panel");
  const creditPanel = document.getElementById("credit-panel");
  const workspacesPanel = document.getElementById("workspaces-panel");
  const worksPanel = document.getElementById("works-panel");
  const sellerPanel = document.getElementById("seller-panel");
  const aboutPanel = document.getElementById("about-panel");
  const apiPanel = document.getElementById("api-panel");
  const deliveryReportsPanel = document.getElementById("delivery-reports-panel");
  const deliveryOpsPanel = document.getElementById("delivery-ops-panel");
  const watchScreen = document.getElementById("watch-screen");
  const watchOverlayPlay = document.getElementById("watch-overlay-play");

  globalThis.cssosDom = {
    dock,
    toast,
    logoPanel,
    foryouPanel,
    watchPanel,
    notificationsPanel,
    cssmvPanel,
    lyricsPanel,
    musicPanel,
    videoPanel,
    settingsPanel,
    languagePanel,
    loginPanel,
    profilePanel,
    subscriptionPanel,
    userAdminPanel,
    creditPanel,
    workspacesPanel,
    worksPanel,
    sellerPanel,
    aboutPanel,
    apiPanel,
    deliveryReportsPanel,
    deliveryOpsPanel,
    watchScreen,
    watchOverlayPlay,
  };

  globalThis.watchScreen ??= watchScreen;
  globalThis.watchOverlayPlay ??= watchOverlayPlay;
  globalThis.notificationsPanel ??= notificationsPanel;
  globalThis.subscriptionPanel ??= subscriptionPanel;
  globalThis.userAdminPanel ??= userAdminPanel;
  globalThis.creditPanel ??= creditPanel;
  globalThis.workspacesPanel ??= workspacesPanel;
  globalThis.renderDeliveryDigestSummary ??= () => null;
  // CSSOS_PHASE2_CONTEXT_MENU_FIX 20260427 #152 — Jing
  // "右键菜单 open language, open one-tab MV, open for you, open settings 不工作。"
  // The context menu (app.context-menu.js) calls
  //   global.openPanel?.(global.languagePanel)
  //   global.openPanel?.(global.foryouPanel)
  //   global.openPanel?.(global.settingsPanel)
  //   global.openPanel?.(global.loginPanel)
  // But these four panel globals were NEVER published to `globalThis`
  // (only to cssosDom.{...}). openPanel(undefined) silently noops, so
  // the menu items rendered correctly but did nothing when clicked.
  // Publish them now alongside the panels that already worked.
  globalThis.languagePanel ??= languagePanel;
  globalThis.foryouPanel   ??= foryouPanel;
  globalThis.settingsPanel ??= settingsPanel;
  globalThis.loginPanel    ??= loginPanel;
  globalThis.profilePanel  ??= profilePanel;
  globalThis.worksPanel    ??= worksPanel;
  globalThis.sellerPanel   ??= sellerPanel;
  globalThis.aboutPanel    ??= aboutPanel;
  globalThis.apiPanel      ??= apiPanel;
})();
