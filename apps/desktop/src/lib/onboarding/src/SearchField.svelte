<script lang="ts">
  import { onMount } from 'svelte'
  import { SearchField } from '../../ui-controls/src/api'

  const { of, label }: { of: { query: string }; label: string } = $props()
  let field = $state<HTMLInputElement | null>(null)
  onMount(() => {
    const focusing = setTimeout(() => field?.focus({ preventScroll: true }), 250)
    return () => clearTimeout(focusing)
  })
</script>

<SearchField
  {@attach (node: HTMLInputElement) => {
    field = node
    return () => (field = null)
  }}
  value={of.query}
  placeholder="Search"
  aria-label={label}
  onvalue={(typed: string) => (of.query = typed)}
/>
