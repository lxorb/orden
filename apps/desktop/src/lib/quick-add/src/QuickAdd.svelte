<script lang="ts">
  import { parseTodo, type TypedTodo } from '@orden/bases/language'
  import { todayOf } from '@orden/bases'
  import { enterSends, type MenuEntry } from '../../ui-kit/src/api'
  import Calendar from 'lucide/dist/esm/icons/calendar.mjs'
  import Flag from 'lucide/dist/esm/icons/flag.mjs'
  import Repeat from 'lucide/dist/esm/icons/repeat.mjs'
  import Sparkles from 'lucide/dist/esm/icons/sparkles.mjs'
  import Tag from 'lucide/dist/esm/icons/tag.mjs'
  import Target from 'lucide/dist/esm/icons/target.mjs'
  import { flushSync, onMount, tick, untrack } from 'svelte'
  import type { Dictates } from '../../dictation/src/api'
  import { ChipInput, DateAsk, longPaste, type Spot, suggestions, type Token } from '../../ui-controls/src/api'
  import type { Provider } from '../../ai-providers/src/api'
  import type { QuickAddPrefill } from '@orden/contracts'
  import type { Entry } from './entry'
  import { pastedLines, without } from './field'
  import Glyph from './Glyph.svelte'
  import { handing, priorityTone, type TodoPatch } from '../../tasks-model/src/api'
  import Picker from './Picker.svelte'
  import { type Ask, dayRows, dayWords, priorityRows, tagRows } from './pickers'

  const {
    langs,
    tags = [],
    prefill = {},
    smart = true,
    onsubmit,
    ondone,
    onclose,
    onpicking,
    provider = null,
    dictates = true,
  }: {
    langs: readonly string[]
    tags?: readonly string[]
    prefill?: QuickAddPrefill
    smart?: boolean
    onsubmit: (entry: Entry, open: boolean) => Promise<boolean>
    ondone: (open: boolean) => void
    onclose: () => void
    onpicking?: (open: boolean) => void
    provider?: Provider | null
    dictates?: boolean
  } = $props()
  let text = $state(untrack(() => prefill.text ?? ''))
  let description = $state<string | null>(untrack(() => prefill.description ?? null))
  let keep = $state.raw<Spot[]>([])
  let picked = $state.raw<TodoPatch>({})
  let labels = $state.raw<readonly string[]>([])
  let input = $state<HTMLInputElement>()
  let words = $state<HTMLTextAreaElement>()
  let line = $state<{ cut(length: number): void }>()
  let asking = $state.raw<{ rows: MenuEntry[]; at: DOMRect } | null>(null)
  let pasted = $state.raw<readonly { said: string; base?: Entry }[]>([])
  const today = $derived(todayOf())
  const readOf = (said: string) => (smart ? parseTodo(said, langs, new Date(), { keep }) : plainTodo(said))
  const read = $derived(readOf(text))
  const entryOf = ({ chips, ...typed }: TypedTodo): Entry => {
    const said = new Set<string>(chips.flatMap((one) => one.says))
    const picks = Object.entries(picked).filter(([key, value]) => value !== null && !said.has(key))
    return { ...typed, ...Object.fromEntries(picks), labels: [...new Set([...labels, ...typed.labels])] }
  }
  const fields = $derived(entryOf(read))
  const dictation = () => import('../../dictation/src/api')
  let speech = $state.raw<Awaited<ReturnType<typeof dictation>> | null>(null)
  onMount(() => {
    input?.focus()
    if (dictates) void dictation().then((one) => (speech = one))
  })
  function dictated(field: HTMLInputElement | HTMLTextAreaElement, owner: Dictates) {
    let held: { destroy(): void } | null = null
    let gone = !dictates
    if (!gone)
      void dictation().then((one) => {
        if (!gone) held = one.dictating(field, owner)
      })
    return {
      destroy() {
        gone = true
        held?.destroy()
      },
    }
  }
  let spoken = $state<HTMLInputElement | HTMLTextAreaElement>()
  const voiceField: Dictates = {
    field: () => spoken ?? input,
    words: () => tags.slice(0, 12),
  }
  $effect(() => {
    const field = input
    if (!field) return
    const held = dictated(field, voiceField)
    return () => held.destroy()
  })
  const offers = (token: Token) =>
    suggestions(token.query, tags).map((tag) => ({ value: tag, label: `${token.sign}${tag}`, kind: 'tag' }))
  function ask(event: MouseEvent, rows: MenuEntry[]) {
    const target = event.currentTarget
    if (!(target instanceof HTMLElement)) return
    asking = { rows, at: target.getBoundingClientRect() }
  }
  const anchor = () => asking?.at ?? input?.getBoundingClientRect() ?? new DOMRect()
  let choosing = $state.raw<{
    kind: 'date' | 'time'
    value: string
    at: DOMRect
    fromToday: boolean
    done: (value: string | null) => void
  } | null>(null)
  $effect(() => onpicking?.(asking !== null || choosing !== null))
  const choose = (kind: 'date' | 'time', value: string | null, fromToday = false): ReturnType<Ask> =>
    new Promise((settle) => {
      choosing = {
        kind,
        value: value ?? '',
        at: anchor(),
        fromToday,
        done: (picked) => {
          choosing = null
          settle(picked)
        },
      }
    })
  function cut(chip: Spot) {
    text = without(text, chip)
    flushSync()
  }
  function pick(patch: TodoPatch) {
    const against = () => read.chips.find((one) => one.says.some((key) => key in patch && patch[key] !== read[key]))
    let rest: TodoPatch = {}
    for (let chip = against(); chip; chip = against()) {
      rest = { ...Object.fromEntries(chip.says.map((key) => [key, read[key]])), ...rest }
      cut(chip)
    }
    picked = { ...picked, ...rest, ...patch }
    input?.focus()
  }
  const whenRows = () =>
    dayRows(
      fields.start ?? null,
      fields.startTime ?? null,
      today,
      (start, startTime) => pick({ start, startTime, ...(start === null ? { repeat: null } : {}) }),
      (kind, value) => choose(kind, value, true),
    )
  const deadlineRows = () =>
    dayRows(
      fields.deadline ?? null,
      fields.deadlineTime ?? null,
      today,
      (deadline, deadlineTime) => pick({ deadline, deadlineTime }),
      choose,
    )
  const flagRows = () => priorityRows(fields.priority ?? 0, (priority) => pick({ priority }))
  const labelRows = () =>
    tagRows(fields.labels, tags, (next) => {
      for (const chip of read.chips.filter((one) => one.kind === 'tag').reverse()) {
        const tag = text.slice(chip.from + 1, chip.to)
        if (!next.includes(tag)) cut(chip)
      }
      labels = next
      input?.focus()
    })
  const described = (entry: Entry): Entry => (description?.trim() ? { ...entry, description } : entry)
  function clearPicks(sent: { picked: TodoPatch; labels: readonly string[]; description: string | null }) {
    const was = new Map(Object.entries(sent.picked))
    picked = Object.fromEntries(Object.entries(picked).filter(([key, value]) => value !== was.get(key)))
    labels = labels.filter((one) => !sent.labels.includes(one))
    if (description !== sent.description) return
    description = null
    input?.focus()
  }
  const hand = handing(
    () => text,
    (length) => line?.cut(length),
  )
  let thinking = $state(false)
  async function thought(by: Provider, said: string) {
    thinking = true
    const made = await import('./ai-entry')
      .then(({ askedEntry }) => askedEntry(by, said.trim(), tags))
      .catch(() => null)
    thinking = false
    return made
  }
  let sending = 0
  let opens = false
  async function sends(work: Promise<boolean>) {
    sending++
    let kept: boolean
    try {
      kept = await work
    } finally {
      sending--
    }
    if (!kept || sending || text.trim() || description?.trim() || pasted.length) return
    ondone(opens)
    opens = false
  }
  const submit = (open: boolean, by?: Provider) =>
    sends(
      hand(async (said) => {
        if (!readOf(said).title) return false
        const made = by ? await thought(by, said) : null
        const entry = entryOf(readOf(said))
        const sent = { picked, labels, description }
        const whole = made ? { ...entry, ...made, labels: [...entry.labels, ...made.labels] } : entry
        if (!(await onsubmit(described(whole), open))) return false
        clearPicks(sent)
        opens ||= open
        return true
      }),
    )
  async function each(): Promise<boolean> {
    const takes = !read.title && pasted.some((one) => !one.base)
    const shared = takes ? described(fields) : { title: '', labels: [] }
    const lines = pasted.map(({ said, base }) => ({ said, base: base ?? shared }))
    pasted = []
    if (takes) {
      line?.cut(text.length)
      clearPicks({ picked, labels, description })
    }
    for (const [index, { said, base }] of lines.entries()) {
      const typed = smart ? parseTodo(said, langs, new Date()) : plainTodo(said)
      const labels = [...base.labels, ...typed.labels]
      if (!(await onsubmit({ ...base, ...typed, title: typed.title || said, labels }, false))) {
        pasted = [...lines.slice(index), ...pasted]
        return false
      }
    }
    return true
  }
  function plainTodo(said: string): TypedTodo {
    return { title: said.trim(), labels: [], chips: [] }
  }
  const LONG_TITLE = 10_000
  function onpaste(event: ClipboardEvent) {
    const lines = pastedLines(event.clipboardData?.getData('text/plain') ?? '')
    if (lines.length >= 2) {
      event.preventDefault()
      pasted = [...pasted, ...lines.map((said) => ({ said }))]
      return
    }
    const long = longPaste(event, LONG_TITLE)
    if (long === null) return
    description = description ? `${description}\n\n${long}` : long
  }
  function openDescription() {
    description ??= ''
    void tick().then(() => words?.focus())
  }
  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (pasted.length) pasted = []
      else onclose()
      return
    }
    if (event.key === 'ArrowDown' && event.currentTarget === input) {
      event.preventDefault()
      openDescription()
      return
    }
    if (event.key !== 'Enter') return
    if (event.shiftKey && event.currentTarget === input) {
      event.preventDefault()
      openDescription()
      return
    }
    if (event.shiftKey) return
    event.preventDefault()
    void submit(event.ctrlKey || event.metaKey)
  }
  function wordsKey(event: KeyboardEvent) {
    if (event.key === 'Backspace' && description === '') {
      event.preventDefault()
      description = null
      input?.focus()
      return
    }
    if (event.key === 'ArrowUp' && words?.selectionStart === 0) {
      event.preventDefault()
      input?.focus()
      return
    }
    if (event.key !== 'Enter' || enterSends(event)) onkeydown(event)
  }
</script>

<div class="quick">
  <div class="line" onfocusin={() => (spoken = input)}>
    <ChipInput
      bind:this={line}
      bind:value={text}
      bind:kept={keep}
      bind:input
      chips={read.chips}
      signs={smart ? ['#', '@', '%'] : []}
      {offers}
      {onkeydown}
      {onpaste}
      placeholder="Add task"
      aria-label="Add task"
    />
  </div>

  {#if description !== null}
    <textarea
      bind:this={words}
      bind:value={description}
      use:dictated={voiceField}
      class="words"
      onfocus={() => (spoken = words)}
      enterkeyhint="enter"
      rows="2"
      placeholder="Description"
      onkeydown={wordsKey}
      aria-label="Description"></textarea>
  {/if}

  {#if pasted.length}
    <div class="pasted" role="group">
      <button type="button" class="control" onclick={() => (pasted = [])}>Cancel</button>
      <span class="gap"></span>
      <button
        type="button"
        class="control"
        onclick={() => {
          text = [text, ...pasted.map((one) => one.said)].filter(Boolean).join(' ')
          pasted = []
        }}>One task</button
      >
      <button type="button" class="add" onclick={() => void sends(each())}>One per line</button>
    </div>
  {:else}
    <div class="controls">
      <span class="gap"></span>
      <button
        type="button"
        class="control"
        class:set={fields.start}
        onclick={(event) => ask(event, whenRows())}
        aria-label={fields.start ? undefined : 'Start date'}
      >
        <Glyph icon={fields.repeat ? Repeat : Calendar} />
        {#if fields.start}<span>{dayWords(fields.start, today, fields.startTime)}</span>{/if}
      </button>
      <button
        type="button"
        class="control"
        class:set={fields.deadline}
        onclick={(event) => ask(event, deadlineRows())}
        aria-label={fields.deadline ? undefined : 'Deadline'}
      >
        <Glyph icon={Target} />
        {#if fields.deadline}<span>{dayWords(fields.deadline, today, fields.deadlineTime)}</span>{/if}
      </button>
      <button
        type="button"
        class="control"
        class:set={fields.priority}
        style:color={priorityTone(fields.priority ?? 0)}
        onclick={(event) => ask(event, flagRows())}
        aria-label="Priority"
      >
        <Glyph icon={Flag} />
      </button>
      <button
        type="button"
        class="control"
        class:set={fields.labels.length > 0}
        onclick={(event) => ask(event, labelRows())}
        aria-label="Labels"
      >
        <Glyph icon={Tag} />
        {#if fields.labels.length}<span>{fields.labels.length}</span>{/if}
      </button>
      {#if provider}
        <button
          type="button"
          class="control"
          disabled={!read.title || thinking}
          onclick={() => void submit(false, provider)}
          title="Add with AI"
        >
          <Glyph icon={Sparkles} />
        </button>
      {/if}
      {#if dictates && speech?.canDictate()}
        <speech.DictateButton owner={voiceField} below />
      {/if}
      <button type="button" class="add" disabled={!read.title} onclick={() => void submit(false)}>Add</button>
    </div>
  {/if}
</div>

{#if asking}
  <Picker rows={asking.rows} at={asking.at} onclose={() => (asking = null)} />
{/if}
{#if choosing}
  <DateAsk
    kind={choosing.kind}
    value={choosing.value}
    at={choosing.at}
    fromToday={choosing.fromToday}
    onpick={choosing.done}
  />
{/if}

<style>
  .quick {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
  }
  .line {
    border-bottom: 1px solid var(--line);
    font-family: var(--font-ui);
    font-size: var(--text-base);
    line-height: 1.5;
    transition: border-color var(--dur-fast) var(--ease-out);
  }
  .line:focus-within {
    border-bottom-color: var(--accent);
  }
  textarea.words:focus {
    box-shadow: none;
  }
  .words {
    box-sizing: border-box;
    width: 100%;
    min-height: 2.6em;
    padding: var(--space-1);
    border: none;
    border-top: 1px solid var(--line);
    background: none;
    color: var(--text);
    font-family: var(--font-ui);
    font-size: var(--text-row);
    resize: none;
    outline: none;
  }
  .words::placeholder {
    color: var(--muted);
  }
  .controls,
  .pasted {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .gap {
    flex: 1;
  }
  .control {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    min-height: var(--row-height-sm);
    padding: 0 var(--space-2);
    border: 1px solid transparent;
    border-radius: var(--radius-row);
    background: none;
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    transition:
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .control:hover {
    background: var(--surface-hover);
    color: var(--text);
  }
  .control:active {
    background: var(--surface-press);
  }
  .control.set {
    color: var(--accent);
  }
  .add {
    min-height: var(--row-height-sm);
    margin-inline-start: var(--space-2);
    padding: 0 var(--space-3);
    border: none;
    border-radius: var(--radius-row);
    background: var(--accent);
    color: var(--accent-ink);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    transition: opacity var(--dur-fast) var(--ease-out);
  }
</style>
