// Does from the page what the focus patch does in the engine.
document.addEventListener(
  'blur',
  (event) => {
    if (event.target.tagName === 'EMBED' && document.hasFocus()) tell(JSON.stringify({ do: 'focus' }))
  },
  true,
)
