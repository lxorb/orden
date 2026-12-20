<script lang="ts">
  import { tick } from '../../../ui-controls/src/api'
  import { arrive, longPress } from '../../../ui-kit/src/api'
  import ActivityMark from '../ActivityMark.svelte'
  import { ticking as tickingText } from '../days'
  import { clock, nameOf, tintOf } from '../look'
  import { time } from '../time.svelte'
  import { activityMenu, newActivity } from './activity-menu'

  const { now, onedit }: { now: number; onedit: (activity: string) => void } = $props()
  const STOP_MARK = 'M3.5 3.5h6v6h-6z'
  const running = $derived(time.running[0] ?? null)
  const tiles = $derived(time.activities.filter((one) => !one.archived))
  function tap(activity: string) {
    tick()
    if (running?.activity === activity) return
    time.start(activity)
  }
  function held(node: HTMLElement, id: string) {
    const made = longPress(node, (event) => {
      const one = time.activity(id)
      if (!one) return
      tick()
      activityMenu(event, one, () => onedit(one.id))
    })
    return { destroy: () => made.destroy() }
  }
</script>

<section class="hero" class:idle={!running} style:--tint={tintOf(running?.activity ?? null)} data-track-running>
  {#key running?.id ?? null}
    <div class="face" in:arrive>
      {#if running}
        <span class="badge"><ActivityMark activity={running.activity} size={24} /></span>
        <div class="what">
          <span class="name" dir="auto">{nameOf(running.activity, 'Not set')}</span>
          <span class="since">Since {clock(running.start)}</span>
        </div>
        <button type="button" class="stop" aria-label="Stop" data-track-stop onclick={() => time.stop()}>
          <svg viewBox="0 0 13 13" aria-hidden="true"><path d={STOP_MARK} /></svg>
        </button>
        <span class="tick" role="timer" aria-label="Running for">{tickingText(now - running.start)}</span>
      {:else}
        <span class="tick quiet" role="timer" aria-label="Nothing running">0:00</span>
        <p class="said" data-track-idle>
          {tiles.length
            ? 'Nothing running. Touch an activity to start its timer.'
            : 'No activities yet. An activity is what your time goes to, like Reading or Work.'}
        </p>
      {/if}
    </div>
  {/key}
</section>

<div class="tiles" role="group" aria-label="Activities">
  {#each tiles as one (one.id)}
    <button
      type="button"
      class="tile"
      class:on={running?.activity === one.id}
      style:--tint={tintOf(one.id)}
      aria-pressed={running?.activity === one.id}
      data-track-tile={one.name}
      use:held={one.id}
      oncontextmenu={(event) => event.preventDefault()}
      onclick={() => tap(one.id)}
    >
      <ActivityMark activity={one.id} size={24} />
      <span class="label" dir="auto">{one.name}</span>
    </button>
  {/each}
  <button type="button" class="tile add" aria-label="New activity" data-track-add onclick={() => void newActivity()}>
    <svg viewBox="0 0 13 13" aria-hidden="true"><path d="M6.5 2v9M2 6.5h9" /></svg>
  </button>
</div>

<style>
  .hero {
    flex: none;
    padding: var(--space-4);
    border-radius: var(--card-radius);
    background: color-mix(in srgb, var(--tint) 22%, var(--surface));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tint) 40%, transparent);
    transition:
      background-color var(--dur-base) var(--ease-out),
      box-shadow var(--dur-base) var(--ease-out);
  }
  .hero.idle {
    background: var(--surface);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .face {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas: 'badge what stop' 'tick tick tick';
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }
  .idle .face {
    grid-template-areas: 'tick tick tick' 'said said said';
  }
  .badge {
    grid-area: badge;
    display: grid;
    place-items: center;
    width: var(--touch-target);
    height: var(--touch-target);
    border-radius: calc(var(--touch-target) * var(--radius-third));
    background: color-mix(in srgb, var(--tint) 30%, var(--bg));
  }
  .what {
    grid-area: what;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .what .name {
    color: var(--text-strong);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
    overflow-wrap: anywhere;
  }
  .since {
    color: var(--muted-strong);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .tick {
    grid-area: tick;
    padding: var(--space-2) 0;
    color: var(--text-strong);
    font-size: calc(var(--text-head) * 2.5);
    font-weight: var(--weight-strong);
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
  .tick.quiet {
    color: var(--muted);
  }
  .said {
    grid-area: said;
    margin: 0;
    color: var(--muted-strong);
    font-size: var(--text-base);
    text-align: center;
  }
  .stop {
    grid-area: stop;
    display: grid;
    place-items: center;
    width: var(--touch-row);
    height: var(--touch-row);
    padding: 0;
    border: none;
    border-radius: calc(var(--touch-row) * var(--radius-third));
    background: var(--accent);
    color: var(--accent-ink);
    box-shadow: var(--shadow-sm);
    -webkit-tap-highlight-color: transparent;
    transition: transform var(--dur-fast) var(--ease-spring);
  }
  .stop:active {
    transform: scale(0.92);
  }
  .stop svg {
    width: var(--touch-icon);
    height: var(--touch-icon);
    fill: currentColor;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linejoin: round;
  }
  .tiles {
    flex: none;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(calc(var(--touch-row) + var(--space-5)), 1fr));
    gap: var(--space-2);
  }
  .tile {
    min-width: 0;
    min-height: calc(var(--touch-row) + var(--space-5));
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-1);
    border: none;
    border-radius: var(--card-radius);
    background: color-mix(in srgb, var(--tint) 16%, var(--surface));
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    -webkit-tap-highlight-color: transparent;
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
    transition:
      transform var(--dur-fast) var(--ease-spring),
      background-color var(--dur-base) var(--ease-out),
      box-shadow var(--dur-base) var(--ease-out);
  }
  .label {
    display: -webkit-box;
    max-width: 100%;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow-wrap: break-word;
    hyphens: auto;
    text-align: center;
  }
  .tile:active {
    transform: scale(0.92);
  }
  .tile.on {
    background: color-mix(in srgb, var(--tint) 34%, var(--surface));
    box-shadow: inset 0 0 0 2px var(--tint);
  }
  .tile.add {
    background: none;
    box-shadow: inset 0 0 0 1px var(--line-strong);
    color: var(--muted);
  }
  .tile.add svg {
    width: var(--touch-icon);
    height: var(--touch-icon);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
  }
</style>
