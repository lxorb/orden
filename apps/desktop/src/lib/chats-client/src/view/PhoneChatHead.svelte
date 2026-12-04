<script lang="ts">
  import { GLYPHS } from '../../../chat-kit/src/api'
  import { PhoneHeader } from '../../../phone-kit/src/api'
  import { closeOnBack, menu } from '../../../ui-kit/src/api'
  import type { ChatPage } from './chat.svelte'
  import ChatMark from './ChatMark.svelte'
  import { headMenu } from './head-menu'
  import { host } from './host'

  const {
    page,
    space,
    membersOn,
    onmembers,
  }: { page: ChatPage; space: string | null; membersOn: boolean; onmembers: () => void } = $props()
  const back = $derived(host().back)
  const name = $derived(page.entry?.name ?? '')
  const backs = $derived(!!back?.shown())
  $effect(() => closeOnBack(backs, () => back?.go()))
  function more(from: HTMLElement) {
    const box = from.getBoundingClientRect()
    const at = new MouseEvent('contextmenu', { clientX: box.left, clientY: box.bottom })
    menu.show(at, headMenu(page, space), { title: name, opener: from })
  }
</script>

<PhoneHeader title={name} detail={page.view.meta.topic} onback={backs ? () => back?.go() : undefined} onmore={more}>
  {#snippet lead()}
    <span class="mark"><ChatMark path={page.entry?.path} /></span>
  {/snippet}
  {#snippet actions()}
    <button
      type="button"
      class="orden-glyph"
      aria-label="Members"
      aria-pressed={membersOn}
      data-chat-members
      onclick={onmembers}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={GLYPHS.people} /></svg>
    </button>
  {/snippet}
</PhoneHeader>

<style>
  .mark {
    --glyph-size: var(--touch-mark);
    flex: none;
    color: var(--muted);
  }
</style>
