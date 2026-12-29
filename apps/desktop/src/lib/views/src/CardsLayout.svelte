<script lang="ts">
  import { tried } from '../../platform/src/api'
  import { groupName, type Row, isDate, isLink } from '@orden/bases'
  import { linkModifier } from '@orden/editor'
  import { notePicture } from '../../link-index/src/api'
  import type { LongList } from '../../windows/src/api'
  import { notePath } from './act'
  import CardLines from './CardLines.svelte'
  import { valueText } from './chips'
  import { draggable, droppable } from './drag.svelte'
  import type { Kit } from './kit'
  import { groupLabel, noteNames, propertyName } from './words'

  const { kit }: { kit: Kit } = $props()
  const live = $derived(kit.live)
  const view = $derived(live.view)
  const names = $derived(noteNames((live.answer?.groups ?? []).map((group) => group.key)))
  const property = $derived(view?.groupBy?.property)
  const image = $derived(typeof view?.options.image === 'string' ? view.options.image : null)
  const fit = $derived(view?.options.imageFit === 'contain' ? 'contain' : 'cover')
  const ratio = $derived(typeof view?.options.imageAspectRatio === 'number' ? view.options.imageAspectRatio : 0.5)
  const size = $derived(typeof view?.options.cardSize === 'number' ? view.options.cardSize : 220)
  const shown = $derived(
    live.columns
      .filter((one) => one !== 'file.name' && one !== 'file.basename' && one !== 'task.text' && one !== image)
      .slice(0, 4),
  )
  function propsOf(row: Row): number {
    const said = shown.map((one) => live.value(row, one))
    return said.filter((one) => typeof one === 'number' || isDate(one) || valueText(one, live.today)).length
  }
  function coverOf(row: Row): { src: string } | { host: string } | null {
    if (image === null) return null
    const value = live.value(row, image)
    const target = typeof value === 'string' ? value : isLink(value) ? value.target : null
    if (!target) return null
    if (/^https?:\/\//i.test(target)) {
      return tried(() => ({ host: new URL(target).host }))
    }
    const path = notePath(row)
    return { src: notePicture(target, path, '') }
  }
</script>

<div class="cards" style:--card={`${size}px`}>
  {#each live.answer?.groups ?? [] as group (groupName(group.key))}
    {#if property !== undefined}
      <p class="orden-section" use:droppable={(row, _at, _box, from) => kit.drop(row, group.key, undefined, from)}>
        {groupLabel(property, group.key, live.today, names)}<span>{group.rows.length}</span>
      </p>
    {/if}
    <CardLines rows={group.rows} props={propsOf}>
      {#snippet children(long: LongList<Row>)}
        <div
          class="grid"
          {@attach long.follow}
          style:padding-block="{long.above}px {long.below}px"
          use:droppable={(row, _at, _box, from) => {
            if (property !== undefined) kit.drop(row, group.key, undefined, from)
          }}
        >
          {#each long.drawn as { item: row, key, row: place } (key)}
            {@const cover = coverOf(row)}
            {@const title = row.file.basename}
            {@const tone = live.colourOf(row)}
            <div
              {...place}
              class="card"
              class:toned={tone !== null}
              style:--row-tone={tone}
              role="button"
              tabindex="0"
              use:draggable={{ row, label: title, from: { property, key: group.key } }}
              onclick={(event) => kit.open(row, linkModifier(event))}
              onkeydown={(event) => {
                if (event.key === 'Enter') kit.open(row)
              }}
            >
              {#if image !== null}
                <div class="cover" style:aspect-ratio={1 / ratio}>
                  {#if cover && 'src' in cover}
                    <img src={cover.src} alt="" style:object-fit={fit} loading="lazy" draggable="false" />
                  {:else if cover}
                    <span class="host">{cover.host}</span>
                  {/if}
                </div>
              {/if}
              <div class="title">
                <span class="orden-one-line">{title}</span>
              </div>
              {#each shown as one (one)}
                {@const value = valueText(live.value(row, one), live.today)}
                {#if value}
                  <div class="prop">
                    <span class="key">{propertyName(one, live.base)}</span>
                    <span class="said orden-one-line">{value}</span>
                  </div>
                {/if}
              {/each}
            </div>
          {/each}
        </div>
      {/snippet}
    </CardLines>
  {/each}
</div>

<style>
  .cards {
    padding: var(--space-3);
  }
  .grid {
    position: relative;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(var(--card), 100%), 1fr));
    gap: var(--space-3);
    margin-bottom: var(--space-4);
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
    overflow: hidden;
    padding-bottom: var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-ui);
    font-size: var(--text-row);
    cursor: default;
    transition:
      border-color var(--dur-fast) var(--ease-out),
      box-shadow var(--dur-fast) var(--ease-out),
      transform var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .card:hover {
      border-color: var(--line-strong);
      box-shadow: var(--shadow-sm);
    }
  }
  .card:active {
    transform: scale(0.99);
  }
  .card:global(.is-carried) {
    opacity: 0.35;
  }
  .cover {
    display: grid;
    place-items: center;
    width: 100%;
    overflow: hidden;
    background: var(--surface-2);
  }
  .cover img {
    width: 100%;
    height: 100%;
  }
  .host {
    color: var(--muted);
    font-size: var(--text-xs);
  }
  .title,
  .prop {
    line-height: round(1.3em, 1px);
  }
  .title {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3) 0;
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .title span {
    min-width: 0;
  }
  .prop {
    display: flex;
    gap: var(--space-2);
    padding: 0 var(--space-3);
    font-size: var(--text-xs);
  }
  .key {
    flex: none;
    color: var(--muted);
  }
  .said {
    color: var(--muted-strong);
  }
  .grid:global(.is-taking) {
    border-radius: var(--radius-md);
    box-shadow: 0 0 0 1px var(--accent);
  }
  .toned {
    background: color-mix(in srgb, var(--row-tone) 14%, var(--bg));
  }
</style>
