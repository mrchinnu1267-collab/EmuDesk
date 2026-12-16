/**
 * Frontend adapter that satisfies KeymapRuntime's `api` contract and routes
 * touch/keyboard actions exclusively to the isolated Virtual Android IPC channels.
 * Never touches physical device mirroring or KeymapRuntime source code.
 */
export function createVirtualKeymapApi(virtualBridge) {
  if (!virtualBridge) {
    throw new Error('createVirtualKeymapApi requires window.androidDesk.virtual bridge.');
  }

  return {
    keymapTouchDown: (instanceId, x, y, _legacyFallback = false, pointerId = 0) =>
      virtualBridge.touchDown(instanceId, pointerId, x, y),
    keymapTouchMove: (instanceId, x, y, _legacyFallback = false, pointerId = 0) =>
      virtualBridge.touchMove(instanceId, pointerId, x, y),
    keymapTouchUp: (instanceId, x, y, _legacyFallback = false, pointerId = 0) =>
      virtualBridge.touchUp(instanceId, pointerId, x, y),
    keymapTap: (instanceId, x, y, pointerId = 9) =>
      virtualBridge.touchTap(instanceId, pointerId, x, y),
    keymapSwipe: (instanceId, x1, y1, x2, y2, durationMs = 220) =>
      virtualBridge.touchSwipe(instanceId, x1, y1, x2, y2, durationMs),
    keyEvent: (instanceId, action, keycode, key = '') =>
      virtualBridge.keyEvent(instanceId, action, keycode, key),
    keyText: (instanceId, text) =>
      virtualBridge.keyText(instanceId, text),
    releaseAll: instanceId =>
      virtualBridge.touchReleaseAll(instanceId)
  };
}
