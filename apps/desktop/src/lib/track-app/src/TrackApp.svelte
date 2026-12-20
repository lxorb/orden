<script lang="ts">
  import { providePort } from '@orden/contracts'
  import { account } from '../../accounts/src/api'
  import { loadSignIn } from '../../sign-in/src/api'
  import { BACK_MARK, NEXT_MARK, PhoneBar, PhoneHeader, PushStack } from '../../phone-kit/src/api'
  import { localDate, midnightOf } from '../../platform/src/api'
  import { closeOnBack, GOAL_MARK, pulls, Unloaded } from '../../ui-kit/src/api'
  import { SheetMenu, SheetPrompt } from '../../ui-controls/src/api'
  import { OwnUndo } from '../../undo-toast/src/api'
  import { followLinks } from './links'
  import { type Drill, type Screen, type Span, TrackNav, type TrackParts, WIDE } from './nav.svelte'
  import Settings from './Settings.svelte'

  const { screens, nav = new TrackNav() }: { screens: TrackParts; nav?: TrackNav } = $props()
  const { Activities, Activity, Asks, Day, DayPick, Goals, Now, Spent, Stats } = $derived(screens)
  const LANES_MARK = 'M2 11h9M3.5 8.5v-3M6.5 8.5V2.5M9.5 8.5V5'
  const SCREENS: readonly { id: Screen; label: string; mark: string }[] = [
    { id: 'now', label: 'Now', mark: 'M6.5 1.5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM5.4 4.4v4.2l3.2-2.1z' },
    { id: 'day', label: 'Day', mark: 'M2.5 3.5h8M2.5 6.5h8M2.5 9.5h5' },
    { id: 'goals', label: 'Goals', mark: GOAL_MARK },
    { id: 'stats', label: 'Stats', mark: 'M6.5 1.5a5 5 0 1 0 5 5h-5zM8.5 1.9a5 5 0 0 1 2.6 2.6H8.5z' },
  ]
  const DAY = 86_400_000
  let wide = $state(0)
  let picking = $state(false)
  const beside = $derived(wide >= WIDE)
  const signed = $derived(account.token !== null && account.guest === null)
  const ticker = $derived(screens.ticking())
  const now = $derived(ticker.now)
  const today = $derived(midnightOf(now))
  const left = $derived<Screen>(beside && nav.screen === 'day' ? 'now' : nav.screen)
  const dated = $derived(
    nav.day === today
      ? 'Today'
      : nav.day === midnightOf(today - DAY / 2)
        ? 'Yesterday'
        : localDate(nav.day, { weekday: 'short', day: 'numeric', month: 'short' }),
  )
  $effect(() => providePort('time.open', { show: (spec) => nav.open(screens.readSpec(spec)) }))
  $effect(() => {
    const layered = nav.deep
    return closeOnBack(!asking && layered, () => void nav.back())
  })
  const tabs = $derived(beside ? SCREENS.filter((one) => one.id !== 'day') : SCREENS)
  const GREETED = 2500
  let asking = $state(account.token === null || account.guest !== null)
  $effect(() => {
    if (!signed) asking = true
  })
  $effect(() => {
    if (!signed || !asking) return
    const timer = setTimeout(() => (asking = false), GREETED)
    return () => clearTimeout(timer)
  })
  $effect(() => {
    if (signed && account.settling) account.settled()
  })
  $effect(() => (signed ? screens.watchTrack() : undefined))
  $effect(() => (signed ? followLinks((screen) => nav.show(screen)) : undefined))
  function turn(by: -1 | 1) {
    const next = midnightOf(nav.day + by * DAY + DAY / 2)
    if (next <= today) nav.day = next
  }
  const manage = () => (nav.activities = true)
</script>

<svelte:window bind:innerWidth={wide} />

{#snippet dayHead()}
  <PhoneHeader title={dated} onswitch={() => (picking = true)} onyou={beside ? undefined : () => (nav.settings = true)}>
    {#snippet actions()}
      <button
        type="button"
        class="orden-glyph step"
        aria-label="Timeline"
        data-track-timeline-open
        onclick={() => (nav.timeline = true)}
      >
        <svg viewBox="0 0 13 13" aria-hidden="true"><path d={LANES_MARK} /></svg>
      </button>
      <button type="button" class="orden-glyph step" aria-label="Day before" data-track-before onclick={() => turn(-1)}>
        <svg viewBox="0 0 13 13" aria-hidden="true"><path d={BACK_MARK} /></svg>
      </button>
      <button
        type="button"
        class="orden-glyph step"
        aria-label="Day after"
        data-track-after
        disabled={nav.day >= today}
        onclick={() => turn(1)}
      >
        <svg viewBox="0 0 13 13" aria-hidden="true"><path d={NEXT_MARK} /></svg>
      </button>
    {/snippet}
  </PhoneHeader>
{/snippet}

{#snippet root()}
  {#if left !== 'day'}
    <PhoneHeader title={SCREENS.find((one) => one.id === left)?.label ?? ''} onyou={() => (nav.settings = true)} />
  {/if}
  <div class="panes">
    {#if left !== 'day'}
      <main class="pane" data-track-pane={left} use:pulls={() => screens.refreshed()}>
        {#if left === 'now'}
          <Now {now} onedit={(activity) => (nav.activity = activity)} />
        {:else if left === 'goals'}
          <Goals {now} onmanage={manage} />
        {:else}
          <Stats
            {now}
            range={nav.range}
            untracked={nav.untracked}
            onrange={(range) => (nav.range = range)}
            onuntracked={(on) => (nav.untracked = on)}
            onpick={(drill) => (nav.drill = drill)}
            onplaces={(span) => (nav.places = span)}
          />
        {/if}
      </main>
    {/if}
    {#if beside || nav.screen === 'day'}
      <div class="column">
        {@render dayHead()}
        <main class="pane day" data-track-pane="day" use:pulls={() => screens.refreshed()}>
          <Day {now} day={nav.day} onday={(day) => (nav.day = day)} onmanage={manage} />
        </main>
      </div>
    {/if}
  </div>
  <PhoneBar {tabs} on={left} onpick={(id: Screen) => nav.show(id)} />
{/snippet}

{#if asking}
  {#await loadSignIn() then { default: SignIn }}
    <SignIn name="Orden Track" alone={false} onsignedin={() => (asking = false)} />
  {:catch}
    <Unloaded />
  {/await}
{:else}
  <div class="track" class:beside data-track={nav.screen}>
    <PushStack shown={nav.activity} onback={() => (nav.activity = null)} name="activity">
      {#snippet under()}
        <PushStack shown={nav.activities ? true : null} onback={() => (nav.activities = false)} name="activities">
          {#snippet under()}
            <PushStack shown={nav.settings ? true : null} onback={() => (nav.settings = false)} name="settings">
              {#snippet under()}
                <PushStack shown={nav.drill} onback={() => (nav.drill = null)} name="spent">
                  {#snippet under()}
                    <PushStack shown={nav.places} onback={() => (nav.places = null)} name="places">
                      {#snippet under()}
                        <PushStack
                          shown={nav.timeline ? nav.day : null}
                          onback={() => (nav.timeline = false)}
                          name="timeline"
                        >
                          {#snippet under()}{@render root()}{/snippet}
                          {#snippet over(day: number)}
                            {#await screens.loadTimeline() then { default: Timeline }}
                              <Timeline {day} title={dated} {now} onback={() => (nav.timeline = false)} />
                            {:catch}
                              <Unloaded />
                            {/await}
                          {/snippet}
                        </PushStack>
                      {/snippet}
                      {#snippet over(span: Span)}
                        {#await screens.loadPlaces() then { default: Places }}
                          <Places {span} {now} onback={() => (nav.places = null)} />
                        {:catch}
                          <Unloaded />
                        {/await}
                      {/snippet}
                    </PushStack>
                  {/snippet}
                  {#snippet over(drill: Drill)}
                    <Spent
                      {drill}
                      {now}
                      onback={() => (nav.drill = null)}
                      onedit={() => (nav.activity = drill.activity)}
                      onmanage={manage}
                    />
                  {/snippet}
                </PushStack>
              {/snippet}
              {#snippet over()}
                <Settings
                  reminders={screens.reminders}
                  keeping={() => screens.loadData()}
                  onrefresh={() => screens.refreshed()}
                  onactivities={manage}
                  onback={() => (nav.settings = false)}
                />
              {/snippet}
            </PushStack>
          {/snippet}
          {#snippet over()}
            <Activities onback={() => (nav.activities = false)} onopen={(activity) => (nav.activity = activity)} />
          {/snippet}
        </PushStack>
      {/snippet}
      {#snippet over(activity: string)}
        <Activity {activity} onback={() => (nav.activity = null)} />
      {/snippet}
    </PushStack>
    <OwnUndo />
  </div>
  <DayPick
    open={picking}
    {now}
    day={nav.day}
    onpick={(day) => {
      picking = false
      nav.day = day
    }}
    onclose={() => (picking = false)}
  />
  <Asks />
  <SheetMenu />
  <SheetPrompt />
{/if}

<style>
  .track {
    position: fixed;
    inset: 0 0 var(--keyboard);
    display: flex;
    flex-direction: column;
    padding: var(--inset-top, 0px) var(--inset-right, 0px) var(--inset-bottom, 0px) var(--inset-left, 0px);
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-ui);
    -webkit-font-smoothing: antialiased;
  }
  .panes {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .column {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .pane {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-2) var(--space-4) var(--space-4);
  }
  .pane::before {
    content: '';
    flex: none;
    align-self: center;
    width: var(--space-6);
    height: var(--space-1);
    margin-top: calc(var(--pulled, 0px) - var(--space-4) - var(--space-1));
    border-radius: var(--space-1);
    background: var(--accent);
    opacity: var(--pull-share, 0);
  }
  .step {
    width: var(--touch-target);
  }
  .step:disabled {
    color: var(--line-strong);
  }
  .pane:global([data-refreshing])::before {
    animation: pulse 0.9s var(--ease-out) infinite alternate;
  }
  @keyframes pulse {
    to {
      opacity: 0.3;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .pane:global([data-refreshing])::before {
      animation: none;
    }
  }
  .beside .pane + .column {
    border-inline-start: 1px solid var(--line);
  }
</style>
