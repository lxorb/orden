<script lang="ts">
  import { MOST_LINK_VIEWS } from '@orden/pass/wire'
  import Copy from 'lucide/dist/esm/icons/copy.mjs'
  import { account } from '../../accounts/src/api'
  import { said } from '../../ui-kit/src/api'
  import { Select, Sheet } from '../../ui-controls/src/api'
  import {
    createLink,
    lifeName,
    LINK_LIVES,
    type LinkLife,
    mayEditItem,
    pass,
    type PassUi,
  } from '../../pass-sync/src/api'
  import { Doing } from './doing.svelte'
  import Glyph from './Glyph.svelte'

  const { ui }: { ui: PassUi } = $props()
  const A_WEEK: LinkLife = LINK_LIVES[2]
  const asked = $derived(ui.sheet?.kind === 'link' ? ui.sheet : null)
  class Opening {
    readonly item: string | null
    expires = $state<LinkLife>(A_WEEK)
    views = $state('')
    url = $state<string | null>(null)
    readonly doing = new Doing()
    constructor(sheet: typeof asked) {
      this.item = sheet?.item ?? null
    }
  }
  const now = $derived(new Opening(asked))
  const item = $derived(pass.items.find((one) => one.id === now.item) ?? null)
  const signedIn = $derived(account.user !== null)
  const lives = $derived(LINK_LIVES.map((one) => ({ value: String(one), label: lifeName(one) })))
  const limit = $derived(now.views.trim() === '' ? null : Number(now.views.trim()))
  const fits = $derived(limit === null || (Number.isInteger(limit) && limit >= 1 && limit <= MOST_LINK_VIEWS))
  const close = () => (ui.sheet = null)
  function made(event: SubmitEvent) {
    event.preventDefault()
    const shared = item
    const here = now
    if (!shared || !fits) return
    void here.doing.run(async () => {
      here.url = (await createLink(shared, { expires: here.expires, views: limit })).url
    }, 'The link could not be made.')
  }
  async function copied(url: string) {
    await pass.copy(url)
    said.say('Link copied')
  }
</script>

<Sheet open={asked !== null} title="Create secure link" onclose={close}>
  <div class="link">
    {#if !signedIn}
      <p class="pass-quiet" data-signed-out>{account.unreached ? 'Offline' : 'Sign in to share'}</p>
    {:else if !item || !mayEditItem(item, pass.vaults)}
      <p class="pass-quiet">Only editors of the vault can make secure links.</p>
    {:else if now.url !== null}
      {@const url = now.url}
      <p class="pass-quiet">
        Anybody with this link can see {item.content.title || 'Untitled'}. It is shown only now.
      </p>
      <div class="made">
        <input
          class="orden-field is-value is-mono"
          readonly
          value={url}
          aria-label="Secure link"
          data-link-url
          onfocus={(event) => event.currentTarget.select()}
        />
        <button class="orden-button" type="button" onclick={() => void copied(url)}>
          <Glyph icon={Copy} />
          Copy
        </button>
      </div>
      <div class="pass-buttons">
        <button class="orden-button is-quiet" type="button" onclick={close}>Done</button>
      </div>
    {:else}
      <form class="form" onsubmit={made}>
        <p class="pass-quiet">Anybody with the link sees this item without an account. Its attachments stay out.</p>
        <div class="orden-setting row">
          <span class="name">Expires after</span>
          <div class="pick">
            <Select
              label="Expires after"
              value={String(now.expires)}
              options={lives}
              onchange={(next: string) => (now.expires = Number(next))}
            />
          </div>
        </div>
        <label class="orden-setting row">
          <span class="name">Max views</span>
          <input
            class="orden-field is-value views"
            type="text"
            inputmode="numeric"
            autocomplete="off"
            placeholder="Unlimited"
            aria-label="Max views"
            bind:value={now.views}
          />
        </label>
        {#if !fits}
          <p class="pass-wrong" role="alert">
            Choose 1 to {MOST_LINK_VIEWS} views, or leave it empty.
          </p>
        {/if}
        {#if now.doing.wrong}<p class="pass-wrong" role="alert">{now.doing.wrong}</p>{/if}
        <div class="pass-buttons">
          <button class="orden-button is-quiet" type="button" onclick={close}>Cancel</button>
          <button class="orden-button" type="submit" disabled={now.doing.busy || !fits}>Create</button>
        </div>
      </form>
    {/if}
  </div>
</Sheet>

<style>
  .link,
  .form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .link {
    padding: 0 var(--space-2) var(--space-2);
  }
  .row {
    gap: var(--space-2);
    padding: var(--space-1) 0;
  }
  .name {
    flex: 1;
  }
  .pick,
  .views {
    flex: none;
    width: 10rem;
  }
  .made {
    display: flex;
    gap: var(--space-2);
  }
  .made input {
    flex: 1;
    min-width: 0;
    font-family: var(--font-mono);
  }
</style>
