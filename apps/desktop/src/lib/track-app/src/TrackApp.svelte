<script lang="ts">
  import { providePort } from '@orden/contracts'
  import { account } from '../../accounts/src/api'
  import { loadSignIn } from '../../sign-in/src/api'
  import { PhoneBar, PhoneHeader, PushStack } from '../../phone-kit/src/api'
  import { closeOnBack, pulls } from '../../ui-kit/src/api'
  import { SheetMenu, SheetPrompt } from '../../ui-controls/src/api'
  import { OwnUndo } from '../../undo-toast/src/api'
  import { followLinks } from './links'
  import { type Screen, TrackNav, type TrackParts, WIDE } from './nav.svelte'
  import Settings from './Settings.svelte'

  const { screens, nav = new TrackNav() }: { screens: TrackParts; nav?: TrackNav } = $props()
  const { Activities, Day, Now, Stats } = $derived(screens)
  const SCREENS: readonly { id: Screen; label: string; mark: string }[] = [
    { id: 'now', label: 'Now', mark: 'M6.5 1.5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM5.4 4.4v4.2l3.2-2.1z' },
    { id: 'day', label: 'Day', mark: 'M2.5 3.5h8M2.5 6.5h8M2.5 9.5h5' },
    { id: 'stats', label: 'Stats', mark: 'M6.5 1.5a5 5 0 1 0 5 5h-5zM8.5 1.9a5 5 0 0 1 2.6 2.6H8.5z' },
  ]
  let wide = $state(0)
  const beside = $derived(wide >= WIDE)
  const signed = $derived(account.token !== null && account.guest === null)
  const ticker = $derived(screens.ticking())
  const now = $derived(ticker.now)
  const left = $derived<Screen>(beside && nav.screen === 'day' ? 'now' : nav.screen)
  $effect(() => providePort('time.open', { show: (spec) => nav.open(screens.readSpec(spec)) }))
  $effect(() => {
    const deep = !nav.settings && !nav.activities && (nav.only !== null || nav.screen !== 'now')
    return closeOnBack(!asking && deep, () => void nav.back())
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
</script>

<svelte:window bind:innerWidth={wide} />

{#if asking}
  {#await loadSignIn() then { default: SignIn }}
    <SignIn name="Orden Track" alone={false} onsignedin={() => (asking = false)} />
  {/await}
{:else}
  <div class="track" class:beside data-track={nav.screen}>
    <PushStack shown={nav.settings ? true : null} onback={() => (nav.settings = false)} name="settings">
      {#snippet under()}
        <PhoneHeader
          title={SCREENS.find((one) => one.id === left)?.label ?? 'Track'}
          onyou={() => (nav.settings = true)}
        />
        <div class="panes">
          {#if left !== 'day'}
            <main class="pane" data-track-pane={left} use:pulls={() => screens.refreshed()}>
              {#if left === 'now'}
                <Now {now} onday={(at) => nav.showDay(at ?? now)} />
              {:else}
                <Stats
                  {now}
                  range={nav.range}
                  onrange={(range) => (nav.range = range)}
                  onpick={(activity, day) => nav.showDay(day, activity)}
                />
              {/if}
            </main>
          {/if}
          {#if beside || nav.screen === 'day'}
            <main class="pane" data-track-pane="day" use:pulls={() => screens.refreshed()}>
              <Day
                {now}
                day={nav.day}
                only={nav.only}
                onday={(day) => (nav.day = day)}
                onall={() => (nav.only = null)}
                onmanage={() => (nav.activities = true)}
              />
            </main>
          {/if}
        </div>
        <PhoneBar {tabs} on={left} onpick={(id: Screen) => nav.show(id)} />
      {/snippet}
      {#snippet over()}
        <Settings
          reminders={screens.reminders}
          onrefresh={() => screens.refreshed()}
          onactivities={() => (nav.activities = true)}
          onclose={() => (nav.settings = false)}
        />
      {/snippet}
    </PushStack>
    <OwnUndo />
  </div>
  <Activities open={nav.activities} onclose={() => (nav.activities = false)} />
  <SheetMenu />
  <SheetPrompt />
{/if}

<style>
  .track {
    position: fixed;
    inset: 0;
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
    width: 36px;
    height: 4px;
    margin-top: calc(var(--pulled, 0px) - var(--space-4) - 4px);
    border-radius: 2px;
    background: var(--accent);
    opacity: min(1, calc(var(--pulled, 0) / 56));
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
  .beside .pane + .pane {
    box-shadow: inset 1px 0 var(--line);
  }
</style>
