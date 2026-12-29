<script lang="ts">
  import { untrack } from 'svelte'
  import { hear, notice, toastDoor } from '../../ui-kit/src/api'
  import { back, returned, syncTrouble, unsynced } from '../../sync-client/src/api'
  import { UNDO_WORDS, undoToast } from '../../undo-toast/src/api'
  import { failed } from './notices.svelte'
  import { workspace } from './workspace.svelte'

  const Toast = $derived(toastDoor.one)
  void toastDoor.ask()
  $effect(() => {
    const stack = workspace.undone.stack
    untrack(() => undoToast.heard(stack))
  })
  $effect(() => {
    if (undoToast.kind) failed.pass()
  })
  $effect(() => {
    if (failed.now) undoToast.pass()
  })
  const turn = $derived(failed.now ? 'failed' : undoToast.kind ? 'undo' : null)
  const up = {
    failed: () => turn === 'failed',
    undo: () => turn === 'undo',
    back: () => !!back.now,
    returned: () => !!returned.now,
    notice: () => !!notice.now,
    unsynced: () => !!unsynced.now,
    trouble: () => !!syncTrouble.now,
  }
  async function deletesReturned() {
    const all = returned.now
    returned.dismiss()
    if (all) await workspace.removeMany(await all.unchanged(all.files), true)
  }
  let holding: { card: HTMLElement; name: keyof typeof up; from: HTMLElement | null } | null = null
  function handBack() {
    const from = holding?.from
    holding = null
    if (from?.isConnected) from.focus({ preventScroll: true })
  }
  $effect.pre(() => {
    for (const going of Object.values(up)) going()
    untrack(() => {
      if (!holding || up[holding.name]()) return
      if (holding.card.contains(document.activeElement)) handBack()
      else holding = null
    })
  })
  function kept(name: keyof typeof up) {
    return (card: HTMLElement) => {
      let from: HTMLElement | null = null
      const unheard = hear(card, {
        focusin: ({ relatedTarget: came }) => {
          if (came instanceof HTMLElement && !card.contains(came)) from = came
          holding = { card, name, from }
        },
        focusout: ({ relatedTarget: to }) => {
          if (to instanceof Node && card.contains(to)) return
          if (!(to instanceof Node)) return
          from = null
          if (holding?.card === card) holding = null
        },
      })
      return () => {
        unheard()
        const at = document.activeElement
        if (holding?.card === card && (at === document.body || at === null || card.contains(at)))
          queueMicrotask(handBack)
      }
    }
  }
</script>

{#if Toast}
  {#if failed.now}
    {@const { words, skip } = failed.now}
    <Toast
      {words}
      said={() => `${words}. Retry`}
      actions={[
        { label: 'Retry', run: () => failed.again() },
        ...(skip ? [{ label: 'Skip', run: () => failed.giveUp() }] : []),
      ]}
      ongone={() => failed.dismiss()}
      {@attach kept('failed')}
      {@attach failed.card}
    />
  {:else if undoToast.kind}
    <Toast
      words={UNDO_WORDS[undoToast.kind]}
      said={() => (undoToast.kind ? `${UNDO_WORDS[undoToast.kind]}. Undo` : '')}
      actions={[{ label: 'Undo', run: () => void undoToast.undo(workspace) }]}
      ongone={() => undoToast.dismiss()}
      {@attach kept('undo')}
      {@attach undoToast.card}
    />
  {/if}{#if back.now}
    <Toast
      words={`${back.now.name} is back: ${back.now.device || 'another device'} was writing in it`}
      ongone={() => back.dismiss()}
      {@attach kept('back')}
      {@attach back.card}
    />
  {/if}{#if returned.now}
    {@const { files } = returned.now}
    <Toast
      words={files.size === 1 ? '1 missing file was brought back' : `${files.size} missing files were brought back`}
      stacked
      actions={[
        { label: 'Dismiss', look: 'quieter', run: () => returned.dismiss() },
        ...([...files.values()].some(Boolean)
          ? [{ label: 'Delete everywhere', look: 'link' as const, run: () => void deletesReturned() }]
          : []),
      ]}
      ongone={() => returned.dismiss()}
      {@attach kept('returned')}
    />
  {/if}{#if notice.now}
    <Toast words={notice.now} ongone={() => notice.dismiss()} {@attach kept('notice')} {@attach notice.card} />
  {/if}{#if unsynced.now}
    {@const about = unsynced.now.length > 1 ? `${unsynced.now.length} files` : unsynced.now[0]}
    <Toast
      words={`Changes to ${about} are not syncing`}
      ongone={() => unsynced.dismiss()}
      {@attach kept('unsynced')}
      {@attach unsynced.card}
    />
  {/if}{#if syncTrouble.now}
    <Toast
      words={syncTrouble.now}
      ongone={() => syncTrouble.dismiss()}
      {@attach kept('trouble')}
      {@attach syncTrouble.card}
    />
  {/if}
{/if}
