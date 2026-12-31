<script lang="ts">
  import { CopyButton, Glyph } from '../../ui-controls/src/api'
  import { menu } from '../../ui-kit/src/api'
  import { MORE } from './paths'
  import type { Act } from './said-menu'
  import Tool from './Tool.svelte'

  const { acts }: { acts: readonly Act[] } = $props()
  const more = $derived(acts.filter((one) => !one.path && !one.copy && !one.rows))
</script>

{#each acts as { label, copy, rows, icon, path, disabled, run }, at (at)}
  {#if copy}
    <CopyButton {label} {copy} short />
  {:else if rows}
    <Tool {label} menu onpress={(event: MouseEvent) => menu.show('chat', event, rows, { title: label })}>
      {#if icon}<Glyph node={icon} />{/if}
    </Tool>
  {:else if path}
    <Tool {label} {path} disabled={!!disabled} onpress={run} />
  {/if}
{/each}
{#if more.length}
  <Tool label="More" path={MORE} menu onpress={(event: MouseEvent) => menu.show('chat', event, more)} />
{/if}
