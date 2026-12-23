<script lang="ts">
  import type { Sort } from '@orden/bases'
  import { Cross } from '../../ui-kit/src/api'
  import { Select } from '../../ui-controls/src/api'
  import { displayName, knownProperties } from './columns'
  import { edited, setGroup, setSort, setViewOrden } from './edit'
  import type { Kit } from './kit'
  import { propertyName } from './words'

  const { kit, part }: { kit: Kit; part: 'sort' | 'group' } = $props()
  const live = $derived(kit.live)
  const view = $derived(live.view)
  const kinds = $derived(view?.orden.rows ?? 'notes')
  const properties = $derived(live.base ? knownProperties(live.base, kinds, live.rows) : [])
  const options = (current?: string) =>
    (current && !properties.includes(current) ? [current, ...properties] : properties).map((one) => ({
      value: one,
      label: propertyName(one, live.base ? displayName(live.base, one) : undefined),
    }))
  const NONE = ''
  const direction = (sort: Sort): Sort => ({
    ...sort,
    direction: sort.direction === 'ASC' ? 'DESC' : 'ASC',
  })
  const sorts = $derived(view?.sort ?? [])
  function change(at: number, next: Sort | null) {
    const shown = sorts
    kit.change((base, index) => setSort(base, index, (now) => edited(now, shown, at, next)))
  }
</script>

{#snippet arrow(sort: Sort, turn: (next: Sort) => void)}
  <button
    type="button"
    class="orden-glyph"
    title={sort.direction === 'ASC' ? 'Ascending' : 'Descending'}
    aria-label={sort.direction === 'ASC' ? 'Ascending' : 'Descending'}
    onclick={() => turn(direction(sort))}
  >
    <svg viewBox="0 0 13 13" class:down={sort.direction === 'DESC'}><path d="M6.5 10.5v-8M3.5 5.5l3-3 3 3" /></svg>
  </button>
{/snippet}

{#if part === 'sort'}
  {#each sorts as sort, at (at)}
    <div class="row">
      <Select
        label="Sort"
        value={sort.property}
        options={options(sort.property)}
        onchange={(property: string) => change(at, { ...sort, property })}
      />
      {@render arrow(sort, (next) => change(at, next))}
      <button type="button" class="orden-glyph" title="Remove" aria-label="Remove" onclick={() => change(at, null)}
        ><Cross small /></button
      >
    </div>
  {/each}
  <button
    type="button"
    class="orden-row is-short adder"
    onclick={() =>
      kit.change((base, index) =>
        setSort(base, index, (now) => [...now, { property: properties[0] ?? 'file.name', direction: 'ASC' }]),
      )}
  >
    <span class="orden-row-label">Add a sort</span>
  </button>
{:else}
  {@const group = view?.groupBy}
  {@const sub = view?.orden.subGroupBy}
  <div class="row">
    <Select
      label="Group"
      value={group?.property ?? NONE}
      options={[{ value: NONE, label: 'None' }, ...options(group?.property)]}
      onchange={(property: string) =>
        kit.change((base, index) =>
          setGroup(base, index, property === NONE ? undefined : { property, direction: group?.direction ?? 'ASC' }),
        )}
    />
    {#if group}
      {@render arrow(group, (next) => kit.change((base, index) => setGroup(base, index, next)))}
    {/if}
  </div>
  {#if group}
    <div class="row">
      <Select
        label="Then by"
        value={sub?.property ?? NONE}
        options={[{ value: NONE, label: 'None' }, ...options(sub?.property)]}
        onchange={(property: string) =>
          kit.change((base, index) =>
            setViewOrden(
              base,
              index,
              'subGroupBy',
              property === NONE ? undefined : { property, direction: sub?.direction ?? 'ASC' },
            ),
          )}
      />
      {#if sub}
        {@render arrow(sub, (next) => kit.change((base, index) => setViewOrden(base, index, 'subGroupBy', next)))}
      {/if}
    </div>
  {/if}
{/if}

<style>
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .row > :global(:first-child) {
    flex: 1;
    min-width: 0;
  }
  svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: transform var(--dur-base) var(--ease-out);
  }
  svg.down {
    transform: rotate(180deg);
  }
  .adder .orden-row-label {
    color: var(--muted);
  }
</style>
