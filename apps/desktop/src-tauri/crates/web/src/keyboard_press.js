;(function () {
  if (window.top !== window) return
  const released = () => {
    const internals = window.__TAURI_INTERNALS__
    if (internals && typeof internals.invoke === 'function') {
      internals.invoke('keyboard_released').catch(() => null)
    }
  }
  window.addEventListener('pointerup', released, true)
  window.addEventListener('pointercancel', released, true)
})()
