<script lang="ts">
  import { account, stands } from '../../accounts/src/api'
  import { changeProfile } from '../../profiles/src/api'
  import { type Box, Glyph } from '../../chat-kit/src/api'
  import { EditRow, EditSheet, Portal, Select } from '../../ui-controls/src/api'
  import { retried, Unloaded } from '../../ui-kit/src/api'
  import { CLEARS, type Clears, clearsAt, clearsOn } from './clears'

  const CLEAR_WORDS: Record<Clears, string> = {
    '30m': '30 minutes',
    '1h': '1 hour',
    '4h': '4 hours',
    today: 'Today',
    week: 'This week',
    never: 'Never',
  }
  const status = $derived.by(() => {
    const held = account.user?.status
    return held && (held.emoji || held.text) && stands(held, Date.now()) ? held : null
  })
  let editing = $state(false)
  let emoji = $state('')
  let text = $state('')
  let until = $state<number | null>(null)
  let clears = $state<Clears | 'as set'>('today')
  let picking = $state.raw<Box | null>(null)
  function edit() {
    emoji = status?.emoji ?? ''
    text = status?.text ?? ''
    until = status?.until ?? null
    clears = !status ? 'today' : until === null ? 'never' : 'as set'
    editing = true
  }
  function save() {
    const said = { emoji, text: text.trim() }
    const ends = clears === 'as set' ? until : clearsAt(clears, new Date())
    return changeProfile({ status: said.emoji || said.text ? { ...said, until: ends } : null })
  }
  function pickEmoji(from: HTMLElement) {
    const { left, top, right, bottom } = from.getBoundingClientRect()
    picking = { left, top, right, bottom }
  }
  const emojis = retried(() => Promise.all([import('../../chat-kit/src/api'), import('../../emoji/src/api')]))
</script>

<EditRow
  label="Status message"
  value={status ? [status.emoji, status.text].filter(Boolean).join(' ') : null}
  empty="None"
  hint="What you are up to, shown to the others beside your name until it clears."
  onedit={edit}
/>
<EditSheet open={editing} title="Status message" onsave={save} onclose={() => (editing = false)}>
  {#snippet children(act: (work: () => unknown) => void, busy: boolean)}
    <div class="said">
      <button
        type="button"
        class="orden-glyph"
        aria-label="Emoji"
        title="Emoji"
        onclick={(event) => pickEmoji(event.currentTarget)}
        >{#if emoji}{emoji}{:else}<Glyph name="smile" />{/if}</button
      >
      <input
        class="orden-field"
        bind:value={text}
        maxlength="100"
        aria-label="Status message"
        placeholder="What’s happening?"
        data-lands
      />
    </div>
    <label
      >Clear after<Select
        value={clears}
        options={[
          ...(until === null ? [] : [{ value: 'as set', label: clearsOn(until) }]),
          ...CLEARS.map((one) => ({ value: one, label: CLEAR_WORDS[one] })),
        ]}
        label="Clear after"
        onchange={(value: string) => (clears = value as Clears | 'as set')}
      /></label
    >
    {#if status}
      <button
        type="button"
        class="orden-chip is-quiet clear"
        disabled={busy}
        onclick={() => act(() => changeProfile({ status: null }))}>Clear status message</button
      >
    {/if}
  {/snippet}
</EditSheet>

{#if picking}
  {#await emojis() then [float, picker]}
    <Portal>
      <float.Float source="app" at={picking} label="Emoji" onclose={() => (picking = null)}>
        <picker.EmojiPicker
          onpick={(picked: string) => {
            picking = null
            emoji = picked
          }}
        />
      </float.Float>
    </Portal>
  {:catch}
    <Unloaded />
  {/await}
{/if}

<style>
  .said {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .said input {
    flex: 1;
  }
  .clear {
    align-self: flex-start;
  }
</style>
