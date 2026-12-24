<script lang="ts">
  import { Cross } from '../../ui-kit/src/api'

  const { label = 'Remove', onclick }: { label?: string; onclick: () => void } = $props()
</script>

<button class="orden-glyph" type="button" aria-label={label} title={label} {onclick}><Cross /></button>
