<script lang="ts">
  import { type ColourRule, colourExpression, colourRules } from '@orden/bases'
  import ConditionRow from './ConditionRow.svelte'
  import { edited, setViewOrden } from './edit'
  import { expressionOf, rowFor, rowOf, takesValue, type ValueRow } from './filter-rows'
  import type { Kit } from './kit'
  import ToneDot from './ToneDot.svelte'
  import Adder from './Adder.svelte'
  import Remove from './Remove.svelte'

  const { kit }: { kit: Kit } = $props()
  const live = $derived(kit.live)
  const view = $derived(live.view)
  const written = $derived(view?.orden.colour)
  const rules = $derived(colourRules(written))
  const shownRules = $derived((rules ?? []).map((rule) => ({ rule, shown: rowOf(rule.when, live.holds) })))
  function write(change: (now: ColourRule[]) => ColourRule[]) {
    void kit.changed((base, at) => {
      const now = colourRules(base.views[at]?.orden.colour)
      return now === null ? base : setViewOrden(base, at, { colour: colourExpression(change(now)) })
    })
  }
  function change(at: number, rule: ColourRule | null) {
    const shown = rules ?? []
    write((now) => edited(now, shown, at, rule))
  }
  function add() {
    write((now) => [...now, { when: expressionOf(rowFor(live.firstProperty('task.priority'))), tone: '1' }])
  }
</script>

{#if rules === null}
  <div class="row">
    <code class="kept orden-one-line">{written}</code>
    <Remove onclick={() => kit.change(setViewOrden, { colour: undefined })} />
  </div>
{:else}
  {#each shownRules as { rule, shown }, at (at)}
    <div class="row">
      <ToneDot tone={rule.tone} ontone={(tone: string | null) => change(at, { ...rule, tone: tone ?? '1' })} />
      {#if 'kept' in shown}
        <code class="kept orden-one-line">{rule.when}</code>
      {:else if 'property' in shown}
        <ConditionRow
          base={live.base}
          properties={live.properties}
          row={shown}
          onchange={(next: ValueRow) => change(at, { ...rule, when: expressionOf(next, live.holds) })}
        />
        {#if !takesValue(shown.op)}<span></span>{/if}
      {/if}
      <Remove onclick={() => change(at, null)} />
    </div>
  {/each}

  <Adder label="Add" onclick={add} />
{/if}

<style>
  .row {
    display: grid;
    grid-template-columns: auto minmax(0, 1.3fr) minmax(0, 0.8fr) minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-2);
  }
  .kept {
    grid-column: 2 / 5;
    color: var(--muted-strong);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
  }
</style>
