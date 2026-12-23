<script lang="ts">
  import { untilLoaded } from '@orden/contracts'
  import { onMount } from 'svelte'
  import { keptInstructions } from '../../ai-chat/src/api'
  import { TextSetting } from '../../ui-controls/src/api'
  import { afterQuiet } from '../../platform/src/api'

  interface Kept {
    readonly text: string
    set(text: string): void
  }
  const SETTLE = 500
  let kept = $state.raw<Kept | null>(null)
  let draft = $state<string | null>(null)
  const text = $derived(draft ?? kept?.text ?? '')
  const keepDraft = afterQuiet(() => kept?.set(draft ?? kept.text), SETTLE)
  onMount(() => {
    void untilLoaded(keptInstructions).then((door) => (kept = door.instructionsKept))
    return () => keepDraft.flush()
  })
  function typed(words: string) {
    draft = words
    keepDraft()
  }
  function clear() {
    draft = null
    keepDraft.cancel()
    kept?.set('')
  }
</script>

<h3>Custom instructions</h3>
<div class="card">
  <TextSetting
    label="Sent to the AI with every chat"
    rows={4}
    placeholder="For example: keep explanations short and concise."
    value={text}
    disabled={!kept}
    ontext={typed}
    onblur={() => {
      keepDraft.flush()
      draft = null
    }}
  >
    {#snippet end()}
      {#if text}
        <button class="orden-chip" onclick={clear}>Clear</button>
      {/if}
    {/snippet}
  </TextSetting>
</div>
