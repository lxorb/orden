;(function () {
  if (window.top !== window) return
  window.__ORDEN_PRESSES__ = 0
  const tell = (name, said) => {
    const internals = window.__TAURI_INTERNALS__
    if (internals && typeof internals.invoke === 'function') {
      internals.invoke(name, said).catch(() => null)
    }
  }
  const released = () => tell('keyboard_released')
  window.addEventListener(
    'pointerdown',
    () => {
      window.__ORDEN_PRESSES__ += 1
      tell('keyboard_pressed', { press: window.__ORDEN_PRESSES__ })
    },
    true,
  )
  window.addEventListener('pointerup', released, true)
  window.addEventListener('pointercancel', released, true)
})()
