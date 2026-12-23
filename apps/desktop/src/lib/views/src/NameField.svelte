<script lang="ts">
  const {
    label,
    value = '',
    placeholder,
    width,
    ondone,
  }: {
    label: string
    value?: string
    placeholder?: string
    width?: string
    ondone: (words: string | null) => void
  } = $props()
  function focusSoon(node: HTMLInputElement) {
    requestAnimationFrame(() => {
      node.focus()
      node.select()
    })
  }
  let over = false
  function finish(words: string | null) {
    if (over) return
    over = true
    ondone(words)
  }
</script>

<input
  class="orden-field"
  {value}
  {placeholder}
  aria-label={label}
  style:max-width={width}
  use:focusSoon
  onkeydown={(event) => {
    if (event.key === 'Enter') event.currentTarget.blur()
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      finish(null)
    }
  }}
  onblur={(event) => finish(event.currentTarget.value)}
/>
