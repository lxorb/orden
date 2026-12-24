<script lang="ts">
  import type { LinkRow } from '@orden/pass/wire'
  import Link from 'lucide/dist/esm/icons/link.mjs'
  import Trash from 'lucide/dist/esm/icons/trash-2.mjs'
  import { account } from '../../accounts/src/api'
  import { message, said } from '../../ui-kit/src/api'
  import { expiresIn, isExpired, links, pass, removeExpired, removeLink, viewsWord } from '../../pass-sync/src/api'
  import { Doing } from './doing.svelte'
  import Gate from './Gate.svelte'
  import Glyph from './Glyph.svelte'
  import ItemMark from './ItemMark.svelte'

  const signedIn = $derived(account.user !== null)
  let rows = $state.raw<LinkRow[] | null>(null)
  let now = $state(Date.now())
  const doing = new Doing()
  const expired = $derived((rows ?? []).filter((one) => isExpired(one, now)).length)
  const itemOf = (link: LinkRow) => pass.items.find((one) => one.id === link.item) ?? null
  async function reread() {
    doing.wrong = ''
    try {
      const found = await links()
      now = Date.now()
      rows = [...found].sort((a, b) => b.created - a.created)
    } catch (error) {
      rows = rows ?? []
      doing.wrong = message(error, 'The links could not be read.')
    }
  }
  $effect(() => {
    if (!signedIn) return
    void reread()
  })
  function acted(run: () => Promise<void>) {
    void doing.run(async () => {
      await run()
      await reread()
    }, 'The link could not be removed.')
  }
  function removed(link: LinkRow) {
    acted(() => removeLink(link.id))
  }
  function sweep() {
    acted(async () => {
      const gone = await removeExpired()
      said.say(gone === 1 ? '1 link removed' : `${gone} links removed`)
    })
  }
</script>

{#if !signedIn}
  <Gate icon={Link} title="Secure links" line={account.unreached ? 'Offline' : 'Sign in to share'} />
{:else if rows !== null && rows.length === 0 && !doing.wrong}
  <Gate icon={Link} title="Secure links" line="No secure links yet" />
{:else}
  <section class="links" aria-label="Secure links" data-scrolls>
    <header class="head">
      <h2 class="orden-title">Secure links</h2>
      <button class="orden-chip" type="button" disabled={doing.busy || expired === 0} onclick={sweep}
        >Remove all expired links</button
      >
    </header>
    <p class="orden-quiet">A link’s key is never kept, so a link cannot be copied again. Make a new one instead.</p>
    {#if doing.wrong}<p class="orden-wrong" role="alert">{doing.wrong}</p>{/if}
    {#if rows === null}
      <p class="orden-quiet">Reading…</p>
    {:else}
      <div class="pass-card" role="list">
        {#each rows as link (link.id)}
          {@const item = itemOf(link)}
          {@const over = isExpired(link, now)}
          <div class="orden-setting row" role="listitem" data-link={link.id} class:is-over={over}>
            {#if item}<ItemMark content={item.content} />{/if}
            <span class="what">
              <span class="name">{item ? item.content.title || 'Untitled' : 'Deleted item'}</span>
              <span class="meta">
                <span data-expires>{over ? 'Expired' : expiresIn(link.expires, now)}</span>
                <span data-views>{viewsWord(link)}</span>
              </span>
            </span>
            <button
              class="orden-glyph"
              type="button"
              disabled={doing.busy}
              aria-label="Remove link"
              title="Remove link"
              onclick={() => removed(link)}
            >
              <Glyph icon={Trash} />
            </button>
          </div>
        {/each}
      </div>
    {/if}
  </section>
{/if}

<style>
  .links {
    height: 100%;
    overflow-y: auto;
    padding: var(--space-4) var(--space-5) var(--space-6);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }
  .row {
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
  }
  .row + .row {
    border-top: 1px solid var(--line);
  }
  .what {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .name {
    color: var(--text-strong);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--space-2);
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .is-over .name {
    color: var(--muted);
  }
  @media (max-width: 520px) {
    .links {
      padding: var(--space-3);
    }
    .head {
      flex-wrap: wrap;
    }
  }
</style>
