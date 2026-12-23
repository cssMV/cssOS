function attachPanelDragBridge() {
  document.querySelectorAll(".panel").forEach((panel) => {
    if (panel.dataset.panelDragBound === "true") return;
    panel.dataset.panelDragBound = "true";
    const handle =
      (panel === logoPanel ? panel.querySelector("[data-drag-handle]") : null) ||
      panel.querySelector(".panel-bar") ||
      panel.querySelector("[data-drag-handle]");
    if (!handle) return;
    let offsetX = 0;
    let offsetY = 0;
    let dragging = false;
    let pending = false;
    let pendingPointerId = null;
    let startX = 0;
    let startY = 0;

    handle.addEventListener("pointerdown", (event) => {
      if (event.target.closest(".panel-actions")) return;
      if (event.target.closest("button")) return;
      if (event.target.closest("[data-hold='mic']")) return;
      if (panel.classList.contains("panel-locked")) return;
      if (panel === logoPanel) {
        pending = true;
        pendingPointerId = event.pointerId;
        startX = event.clientX;
        startY = event.clientY;
        panel.dataset.logoGestureDragging = "false";
        forceResetHoldRing();
        setLongpressGuard(false);
        return;
      }
      panel.dataset.userMoved = "true";
      panel.classList.remove("showcase-panel");
      if (panel.dataset.maximized === "true") {
        restorePanel(panel);
      }
      dragging = true;
      panel.classList.add("dragging");
      focusPanel(panel);
      /* CSSOS_WAVE_2493 20261213 — 转过 90° 的面板(目前只有生成面板)要按【布局盒】取起手偏移。
       * getBoundingClientRect() 给的是【视觉盒】(已经把 transform 算进去了), 而下面
       * 写回去的 style.left 是布局左 —— 两者差 (w-h)/2, 不减掉就会在按下去那一瞬间整块跳。
       * 平移本身不受旋转影响, 所以这里**只修常数偏移, 不做向量逆旋转**(逆旋转是缩放才要的)。 */
      const rect = (panel.getAttribute("data-mv-pipe-rot") === "1"
                    && typeof globalThis.cssosPipeLayoutBox === "function")
        ? globalThis.cssosPipeLayoutBox(panel)
        : panel.getBoundingClientRect();
      offsetX = event.clientX - rect.left;
      offsetY = event.clientY - rect.top;
      event.preventDefault();
    });

    const onPointerMove = (event) => {
      if (panel === logoPanel && pending && !dragging) {
        if (pendingPointerId !== event.pointerId) return;
        const distance = Math.hypot(event.clientX - startX, event.clientY - startY);
        if (distance < 10) return;
        pending = false;
        panel.dataset.userMoved = "true";
        panel.classList.remove("showcase-panel");
        if (panel.dataset.maximized === "true") {
          restorePanel(panel);
        }
        dragging = true;
        panel.dataset.logoGestureDragging = "true";
        panel.classList.add("dragging");
        focusPanel(panel);
        const rect = panel.getBoundingClientRect();
        offsetX = startX - rect.left;
        offsetY = startY - rect.top;
        event.preventDefault();
      }
      if (!dragging) return;
      spawnDragTrail(event);
      const proposedLeft = event.clientX - offsetX;
      const proposedTop = event.clientY - offsetY;
      /* W2493 — 转过的面板不走 setPanelPosition: 它按【视觉盒】尺寸夹 left/top(布局值),
       * 转过之后视觉宽 = 元素高, 夹出来的边界是错的; 而且它最后一句会写 transform:"none"。
       * 专用版夹的是视觉盒(面板宪法第 2 条要保的正是这个), 并且不碰 transform。 */
      if (panel.getAttribute("data-mv-pipe-rot") === "1"
          && typeof globalThis.cssosSetRotatedPanelPosition === "function") {
        globalThis.cssosSetRotatedPanelPosition(panel, proposedLeft, proposedTop);
      } else {
        setPanelPosition(panel, proposedLeft, proposedTop);
      }
    };

    handle.addEventListener("pointermove", onPointerMove);

    const stopDrag = (event) => {
      if (panel === logoPanel && !dragging) {
        pending = false;
        pendingPointerId = null;
        panel.dataset.logoGestureDragging = "false";
        return;
      }
      dragging = false;
      pending = false;
      pendingPointerId = null;
      panel.dataset.logoGestureDragging = "false";
      panel.classList.remove("dragging");
      persistPanelLayout(panel);
    };

    // Per-panel pointermove/up/cancel hooks were previously registered on
    // `document` for every panel, racking up 3N document-level listeners and
    // causing drag flakiness once several panels mounted. Route through a
    // single shared dispatcher (installed once below) keyed off the active
    // panel/handle.
    panel.__panelDragMove = onPointerMove;
    panel.__panelDragStop = stopDrag;
  });

  if (!document.__panelDragBridgeShared) {
    document.__panelDragBridgeShared = true;
    const dispatch = (kind) => (event) => {
      document.querySelectorAll(".panel").forEach((panel) => {
        const fn =
          kind === "move" ? panel.__panelDragMove : panel.__panelDragStop;
        if (typeof fn === "function") fn(event);
      });
    };
    document.addEventListener("pointermove", dispatch("move"));
    document.addEventListener("pointerup", dispatch("stop"));
    document.addEventListener("pointercancel", dispatch("stop"));
  }
}

window.attachPanelDragBridge = attachPanelDragBridge;
