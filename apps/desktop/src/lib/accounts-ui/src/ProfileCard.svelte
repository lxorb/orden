<script lang="ts">
  import { cubicOut } from 'svelte/easing'
  import { hang, layer } from '../../ui-kit/src/api'
  import { fly, LAYER, localDate, openExternal } from '../../platform/src/api'
  import { settingsWindow } from '@orden/contracts'
  import { Avatar } from '../../faces/src/api'
  import { card } from './card.svelte'
  import { shownAvailability } from '../../accounts/src/api'
  import { people } from '../../profiles/src/api'
  import { farApart } from './zone'

  const shown = $derived(card.shown)
  const person = $derived(shown ? people.of(shown.id) : undefined)
  const mine = $derived(!!shown && people.mine?.id === shown.id)
  const name = $derived(shown ? (people.called(shown.id, shown.space) ?? '') : '')
  const theirTime = $derived.by(() => {
    const now = Date.now()
    const zone = person?.zone
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (!zone || mine || !farApart(zone, here, now)) return null
    return localDate(now, { timeStyle: 'short', timeZone: zone })
  })
  const pieces = $derived(
    (person?.bio ?? '')
      .split(/(https?:\/\/[^\s<>"]+)/g)
      .filter(Boolean)
      .map((text) => ({ text, link: /^https?:\/\//.test(text) })),
  )
  let box = $state<HTMLElement>()
  const close = () => card.close()
  $effect(() => layer('app', !!shown, close, () => [box]))
  $effect(() => {
    if (!shown) return
    return people.watch({ ids: [shown.id], space: shown.space })
  })
</script>

{#if shown}
  {#key shown.id}
    <div
      class="card orden-layer"
      bind:this={box}
      use:hang={{ at: shown.at, gap: 6 }}
      role="dialog"
      aria-label={name}
      tabindex="-1"
      transition:fly={{ y: 6, duration: LAYER.rise, easing: cubicOut }}
    >
      <Avatar
        face={{
          name,
          avatar: person?.avatar ?? null,
          key: shown.id,
        }}
        size={80}
        status={shownAvailability(person)}
      />
      <div class="who">
        <strong class="name">{name}</strong>
      </div>
      {#if theirTime}
        <div class="soft time">{theirTime} local time</div>
      {/if}
      {#if pieces.length}
        <p class="bio">
          {#each pieces as piece, at (at)}
            {#if piece.link}
              <a
                href={piece.text}
                onclick={(event) => {
                  event.preventDefault()
                  void openExternal(piece.text)
                }}>{piece.text}</a
              >
            {:else}{piece.text}{/if}
          {/each}
        </p>
      {/if}
      {#if mine}
        <button
          class="orden-chip edit"
          onclick={() => {
            close()
            settingsWindow().show('account')
          }}>Edit profile</button
        >
      {/if}
    </div>
  {/key}
{/if}

<style>
  .card {
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
    width: min(280px, calc(100vw - 16px));
    padding: var(--space-4);
    font-family: var(--font-ui);
    font-size: var(--text-row);
    color: var(--text);
  }
  .who {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2);
    margin-top: var(--space-1);
  }
  .name {
    color: var(--text-strong);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
    overflow-wrap: anywhere;
  }
  .soft {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .time {
    font-variant-numeric: tabular-nums;
  }
  .bio {
    margin: 0;
    color: var(--text);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .bio a {
    color: var(--accent-word);
  }
  .edit {
    margin-top: var(--space-1);
  }
</style>
