<script lang="ts">
  import { portOf, type SettingsSectionId } from '@orden/contracts'
  import { dur, slide, quietly } from '../../platform/src/api'
  import { answerOf, apply, brief, made, type Answer, type Change, type Offer } from './ask-settings'

  const {
    said,
    offers,
    ongo,
  }: {
    said: string
    offers: () => Offer[]
    ongo: (section: SettingsSectionId, label: string) => void
  } = $props()
  const SPARK = 'M6.5 1.6c.4 2.6 1.9 4.1 4.5 4.5-2.6.4-4.1 1.9-4.5 4.5-.4-2.6-1.9-4.1-4.5-4.5 2.6-.4 4.1-1.9 4.5-4.5z'
  let asked = $state('')
  let busy = $state(false)
  let answer = $state.raw<Answer | null>(null)
  let trouble = $state<string | null>(null)
  let unready = $state(false)
  let skipped = $state<string[]>([])
  let session = 0
  $effect(() => {
    if (said !== asked) clear()
  })
  export async function ask() {
    const port = portOf('settings.ask')
    if (busy || !port.ok) return
    clear()
    asked = said
    const all = offers()
    const mine = session
    busy = true
    try {
      const reply = await port.value.ask(brief(all), said)
      if (mine !== session) return
      if (reply === null) unready = true
      else answer = readable(reply, all)
    } catch (error) {
      if (mine === session) trouble = error instanceof Error ? error.message : String(error)
    } finally {
      if (mine === session) busy = false
    }
  }
  function readable(reply: string, all: Offer[]): Answer {
    try {
      return answerOf(reply, all)
    } catch (error: unknown) {
      quietly(error)
      return { say: reply.trim(), show: [], changes: [] }
    }
  }
  function change(one: Change) {
    if (!apply(one)) trouble = `${one.offer.label} could not be changed.`
  }
  function clear() {
    session += 1
    asked = ''
    busy = false
    answer = null
    trouble = null
    unready = false
    skipped = []
  }
</script>

<div class="orden-part">
  <button class="orden-setting ask" disabled={busy} onclick={() => void ask()}>
    <svg class="spark" viewBox="0 0 13 13" aria-hidden="true"><path d={SPARK} /></svg>
    <span class="name">Ask AI “{said}”</span>
  </button>

  {#if busy}
    <p class="orden-quiet" transition:slide={{ duration: dur(140) }}>Looking</p>
  {:else if unready}
    <p class="orden-quiet" transition:slide={{ duration: dur(140) }}>
      Add an AI provider first.
      <button class="orden-text is-link" onclick={() => ongo('ai', '')}>Settings › AI</button>
    </p>
  {/if}
  {#if trouble}
    <p class="orden-wrong">{trouble}</p>
  {/if}

  {#if answer}
    <div class="orden-part" transition:slide={{ duration: dur(160) }}>
      {#if answer.say}
        <p class="said" dir="auto">{answer.say}</p>
      {/if}
      {#each answer.show as offer (offer.id)}
        <button class="orden-setting" onclick={() => ongo(offer.section, offer.label)}>
          <span class="name">{offer.label}<small>{offer.where}</small></span>
          <svg class="chevron orden-mirror" viewBox="0 0 16 16"><path d="M6 3l5 5-5 5" /></svg>
        </button>
      {/each}
      {#each answer.changes as one (one.offer.id)}
        <div class="orden-setting">
          <span class="name">{one.offer.label}<small>{one.from} → {one.shown}</small></span>
          {#if made(one)}
            <span class="done">Changed</span>
          {:else if skipped.includes(one.offer.id)}
            <span class="done">Skipped</span>
          {:else}
            <button class="orden-button is-quiet" onclick={() => skipped.push(one.offer.id)}>Skip</button>
            <button class="orden-button" onclick={() => change(one)}>Change</button>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .ask {
    color: var(--accent-word);
  }
  .spark {
    flex: none;
    width: var(--icon-md);
    height: var(--icon-md);
    fill: currentColor;
    stroke: none;
  }
  .said {
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    line-height: 1.5;
    color: var(--text-strong);
  }
  .chevron {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.4;
  }
  .done {
    color: var(--muted);
    font-size: var(--text-sm);
  }
</style>
