<script lang="ts">
  import { CHATS_MARK, SEARCH_MARK, TASKS_MARK } from '../../ui-kit/src/api'
  import { chatsShownHere, hiddenKinds } from '../../gates/src/api'
  import { PhoneBar } from '../../phone-kit/src/api'
  import { workspace, writeNew } from '../../workspace/src/api'
  import { panels, type PhoneTab } from '../../session/src/api'

  const { unread = false }: { unread?: boolean } = $props()
  const NOTES_MARK =
    'M3.5 1.5h4l3 3v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM7.5 1.5v3h3M4.5 7.5h4M4.5 9.5h2.5'
  const LOOKS: Record<PhoneTab, { label: string; mark: string }> = {
    tree: { label: 'Notes', mark: NOTES_MARK },
    tasks: { label: 'Todos', mark: TASKS_MARK },
    chats: { label: 'Chats', mark: CHATS_MARK },
    search: { label: 'Search', mark: SEARCH_MARK },
  }
  const chats = $derived(chatsShownHere())
  const tabs = $derived(
    panels.PHONE_TABS.filter((one) => workspace.offers(one) && workspace.fills(one) && (one !== 'chats' || chats)).map(
      (id) => ({ id, ...LOOKS[id], dot: id === 'chats' && unread }),
    ),
  )
  const open = $derived(workspace.panel ?? workspace.reopens)
  const shown = $derived(open === 'chats' && !chats ? 'tree' : open)
  const on = $derived(tabs.find((one) => one.id === shown)?.id ?? null)
  const add = $derived(on === 'tree' && hiddenKinds.offers('note') ? 'New note' : null)
  function go(tab: PhoneTab) {
    if (on === tab && workspace.panel === tab) {
      document.querySelector<HTMLElement>(`[data-panel="${tab}"]`)?.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    workspace.showPanel(tab)
  }
</script>

<div class="phone" data-phone-tabs>
  <PhoneBar {tabs} {on} onpick={go} {add} onadd={writeNew} />
</div>

<style>
  .phone {
    flex: none;
    padding: 0 var(--inset-right) max(0px, calc(var(--inset-bottom) - var(--keyboard))) var(--inset-left);
    background: var(--bg);
  }
</style>
