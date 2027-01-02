<script lang="ts">
  import { Avatar } from '../../faces/src/api'
  import { type share as shareStore, whoIs } from '../../sharing/src/late'
  import { account, called } from '../../accounts/src/api'
  import type { Member, MemberRole, Sharing } from '../../accounts/src/api'
  import { Address, agoShort, Facts, Select } from '../../ui-controls/src/api'
  import { addressed, dur, every, fade, localDate } from '../../platform/src/api'
  import { showProfile } from './card.svelte'
  import { ADMIN, ROLES } from './roles'

  const LOOK_AGAIN = 10_000
  const { store, manages, titled = true }: { store: typeof shareStore; manages: boolean; titled?: boolean } = $props()
  const who = $derived(store.who)
  const whole = $derived(store.item === null)
  const mine = $derived(
    !!who &&
      !!account.user &&
      (who.owner.id ? who.owner.id === account.user.id : who.owner.email === account.user.email),
  )
  type Person = Member | Sharing['requests'][number] | Sharing['owner']
  function name(person: Person): string {
    return person.email ? called({ name: person.name, email: person.email }) : (person.name ?? '')
  }
  $effect(() =>
    every(() => {
      if (document.visibilityState !== 'hidden') void store.lookAgain()
    }, LOOK_AGAIN),
  )
  let opened = $state<string | null>(null)
  function seen(person: Member): (string | null)[] {
    return [
      person.lastSeen ? `Opened ${agoShort(person.lastSeen, 'en')}` : null,
      person.since ? `Member since ${localDate(new Date(person.since), { dateStyle: 'medium' })}` : null,
      person.place ?? null,
    ]
  }
  const pressFor = ({ id }: Person) =>
    id ? (event: MouseEvent) => showProfile(id, event.currentTarget as Element, store.spaceId) : undefined
  function menuFor(person: Member) {
    return [
      ...ROLES,
      ...(whole && !person.guest ? [ADMIN] : []),
      ...(person.pending && person.email ? [{ value: 'resend', label: 'Resend' }] : []),
      { value: 'remove', label: 'Remove', danger: true },
    ]
  }
  function chose(person: Member, choice: string) {
    if (choice === 'remove') void store.remove(person)
    else if (choice === 'resend') void store.resend(person)
    else void store.setRole(person, choice as MemberRole)
  }
</script>

{#snippet face(person: Person)}
  <Avatar
    face={{
      name: name(person),
      avatar: person.avatar ?? null,
      key: person.id ?? person.email ?? ('guest' in person ? person.guest : null) ?? '',
    }}
    onpress={pressFor(person)}
  />
{/snippet}
{#snippet named(person: Member)}
  {name(person)}
  {#if person.email}<Address email={person.email} />{/if}
  {#if person.guest}<small>Guest</small>{:else if person.pending}<small>Invited</small>{/if}
{/snippet}

{#if !who}
  <div class="orden-part" aria-hidden="true">
    {#each [0, 1, 2] as row (row)}
      <div class="row person titled orden-setting">
        <span class="bone face"></span>
        <span class="name">
          <span class="bone words"></span>
          <span class="bone under"></span>
        </span>
        <span class="bone control"></span>
      </div>
    {/each}
  </div>
{:else}
  {#if who.requests.length}
    {#if titled}<h3>Waiting</h3>{/if}
    {#each who.requests as person (whoIs(person))}
      <div
        class="row person asking orden-setting"
        class:titled
        class:waiting={store.waiting(whoIs(person))}
        transition:fade={{ duration: dur(130) }}
      >
        {@render face(person)}
        <span class="name">
          {name(person)}
          {#if person.email}<Address email={person.email} />{:else}<small>Guest</small>{/if}
        </span>
        <span class="orden-acts is-beside">
          <button
            class="orden-chip"
            aria-label="Accept {addressed(person)}"
            disabled={store.busy || !manages}
            onclick={() => void store.accept(person)}
          >
            Accept
          </button>
          <button
            class="orden-chip is-danger"
            aria-label="Decline {addressed(person)}"
            disabled={store.busy || !manages}
            onclick={() => void store.decline(person)}
          >
            Decline
          </button>
        </span>
      </div>
    {/each}
  {/if}

  {#if titled}<h3>Who has access</h3>{/if}

  <div class="row person orden-setting" class:titled>
    {@render face(who.owner)}
    <span class="name">
      <span class="named"
        ><bdi class="who">{called(who.owner)}</bdi>
        {#if mine}<small class="you">(you)</small>{/if}</span
      >
      <Address email={who.owner.email} />
    </span>
    <span class="fixed text">Owner</span>
  </div>

  {#each who.members as person (whoIs(person))}
    <div
      class="row person orden-setting"
      class:titled
      class:waiting={store.waiting(whoIs(person))}
      transition:fade={{ duration: dur(130) }}
    >
      <span class="worn" class:pending={person.pending}>
        {@render face(person)}
      </span>
      {#if seen(person).some(Boolean)}
        {@const open = opened === whoIs(person)}
        <button
          type="button"
          class="orden-press name more"
          aria-expanded={open}
          onclick={() => (opened = open ? null : whoIs(person))}
        >
          {@render named(person)}
          {#if open}
            <small class="seen"><Facts parts={seen(person)} /></small>
          {/if}
        </button>
      {:else}
        <span class="name">{@render named(person)}</span>
      {/if}
      <Select
        value={person.admin ? 'admin' : person.role}
        options={menuFor(person)}
        onchange={(choice: string) => chose(person, choice)}
        label="Role of {addressed(person)}"
        disabled={store.busy || !manages}
      />
    </div>
  {/each}
{/if}

<style>
  .more {
    flex: 1 1 0;
    min-width: 0;
    margin-inline-start: calc(-1 * var(--space-1));
    padding: var(--space-half) var(--space-1);
    border: none;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    border-radius: var(--radius-sm);
  }
  .person.titled {
    padding: var(--space-1) 0;
  }
  .worn {
    display: contents;
  }
  .worn.pending > :global(*) {
    opacity: 0.45;
  }
  .asking {
    background: var(--accent-soft);
  }
  .asking.titled {
    width: calc(100% + 2 * var(--space-1));
    margin: 0 calc(-1 * var(--space-1)) 2px;
    padding: var(--space-1);
    border-radius: var(--radius-row);
  }
  .waiting {
    opacity: 0.55;
  }
  .named {
    display: flex;
    align-items: baseline;
    gap: var(--space-1);
    min-width: 0;
  }
  .who {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .you {
    flex: none;
    color: var(--muted);
  }
  .fixed {
    flex: none;
    padding-inline-end: var(--space-1);
    color: var(--muted);
  }
  .bone {
    display: block;
    height: 9px;
    border-radius: var(--radius-sm);
    background: var(--surface-3);
    animation: bone-breathe 1400ms var(--ease-in-out) infinite;
  }
  .bone.face {
    flex: none;
    width: 24px;
    height: 24px;
    border-radius: 50%;
  }
  .bone.words {
    width: 42%;
  }
  .bone.under {
    width: 58%;
    height: 8px;
    margin-top: var(--space-1);
    opacity: 0.7;
  }
  .bone.control {
    flex: none;
    width: 64px;
    height: 12px;
    border-radius: var(--radius-sm);
  }
  @keyframes bone-breathe {
    50% {
      opacity: 0.45;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .bone {
      animation: none;
    }
  }
</style>
