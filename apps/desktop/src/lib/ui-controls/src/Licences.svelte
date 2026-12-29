<script lang="ts">
  import { Unloaded } from '../../ui-kit/src/api'
  import Sheet from './Sheet.svelte'

  const { open, onclose }: { open: boolean; onclose: () => void } = $props()
  const NEXT = /^(?=={40}\n)/m
  let turn = $state(0)
  async function ask(): Promise<string[]> {
    const answer = await fetch(`${import.meta.env.BASE_URL}licences.bin`)
    if (!answer.ok || !answer.body) throw new Error(`licences.bin answered ${String(answer.status)}`)
    const text = await new Response(answer.body.pipeThrough(new DecompressionStream('gzip'))).text()
    return text.split(NEXT)
  }
</script>

<Sheet source="app" {open} title="Open source licences" width="42rem" {onclose}>
  <div class="all">
    {#key turn}
      {#await ask() then parts}
        <div
          class="text"
          role="textbox"
          aria-readonly="true"
          aria-multiline="true"
          aria-label="Open source licences"
          tabindex="0"
        >
          {#each parts as part, at (at)}
            <pre>{part}</pre>
          {/each}
        </div>
      {:catch}
        <Unloaded onretry={() => (turn += 1)} />
      {/await}
    {/key}
  </div>
</Sheet>

<style>
  .all {
    display: flex;
    flex-direction: column;
    min-height: var(--screen-tall);
  }
  .text {
    padding: var(--space-1) var(--space-2);
  }
  pre {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 1.55;
    color: var(--text);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
    -webkit-user-select: text;
    content-visibility: auto;
    contain-intrinsic-size: auto 24rem;
  }
</style>
