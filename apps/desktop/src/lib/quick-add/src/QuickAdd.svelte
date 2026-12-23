<script lang="ts">
  import { untilLoaded } from '@orden/contracts'
  import { parseTodo, type TypedTodo } from '@orden/bases/language'
  import { todayOf } from '@orden/bases'
  import { enterSends, type IconNode, type MenuEntry } from '../../ui-kit/src/api'
  import Calendar from 'lucide/dist/esm/icons/calendar.mjs'
  import Flag from 'lucide/dist/esm/icons/flag.mjs'
  import Repeat from 'lucide/dist/esm/icons/repeat.mjs'
  import Sparkles from 'lucide/dist/esm/icons/sparkles.mjs'
  import Tag from 'lucide/dist/esm/icons/tag.mjs'
  import Target from 'lucide/dist/esm/icons/target.mjs'
  import { flushSync, onMount, tick, untrack } from 'svelte'
  import type { Dictates } from '../../dictation/src/api'
  import { ChipInput, DateAsk, Glyph, longPaste, type Spot, suggestions, type Token } from '../../ui-controls/src/api'
  import type { QuickAddPrefill } from '@orden/contracts'
  import type { Entry } from './entry'
  import { pastedLines, without } from './field'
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
    think = null,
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
    think?: ((said: string) => Promise<Entry>) | null
    dictates?: boolean
  } = $props()
  type Field = HTMLInputElement | HTMLTextAreaElement
  type Over =
    | { kind: 'rows'; at: DOMRect; rows: MenuEntry[] }
    | { kind: 'date' | 'time'; at: DOMRect; value: string; fromToday: boolean; done: (value: string | null) => void }
  const LONG_TITLE = 10_000
  let text = $state(untrack(() => prefill.text ?? ''))
  let description = $state<string | null>(untrack(() => prefill.description ?? null))
  let keep = $state.raw<Spot[]>([])
  let picked = $state.raw<TodoPatch>({})
  let labels = $state.raw<readonly string[]>([])
  let input = $state<HTMLInputElement>()
  let words = $state<HTMLTextAreaElement>()
  let line = $state<{ cut(length: number): void }>()
  let over = $state.raw<Over | null>(null)
  let pasted = $state.raw<readonly { said: string; base?: Entry }[]>([])
  const today = $derived(todayOf())
  const readOf = (said: string, kept: Spot[] = []): TypedTodo =>
    smart ? parseTodo(said, langs, new Date(), { keep: kept }) : { title: said.trim(), labels: [], chips: [] }
  const read = $derived(readOf(text, keep))
  const entryOf = ({ chips, ...typed }: TypedTodo, on = { picked, labels }): Entry => {
    const said = new Set<string>(chips.flatMap((one) => one.says))
    const picks = Object.entries(on.picked).filter(([key, value]) => value !== null && !said.has(key))
    return { ...typed, ...Object.fromEntries(picks), labels: [...new Set([...on.labels, ...typed.labels])] }
  }
  const fields = $derived(entryOf(read))
  let speech = $state.raw<typeof import('../../dictation/src/api') | null>(null)
  let spoken = $state<Field>()
  const voiceField: Dictates = { field: () => spoken ?? input, words: () => tags.slice(0, 12) }
  function dictated(field: () => Field | undefined) {
    $effect(() => {
      const [by, at] = [speech, field()]
      const held = by && at && untrack(() => by.dictating(at, voiceField))
      return () => held?.destroy()
    })
  }
  dictated(() => input)
  dictated(() => words)
  onMount(() => {
    input?.focus()
    if (dictates) void untilLoaded(() => import('../../dictation/src/api')).then((one) => (speech = one))
  })
  $effect(() => onpicking?.(over !== null))
  const offers = (token: Token) =>
    suggestions(token.query, tags).map((tag) => ({ value: tag, label: `${token.sign}${tag}`, kind: 'tag' }))
  const choose = (kind: 'date' | 'time', value: string | null, fromToday = false): ReturnType<Ask> =>
    new Promise((settle) => {
      const done = (chosen: string | null) => {
        over = null
        settle(chosen)
      }
      over = { kind, value: value ?? '', at: input?.getBoundingClientRect() ?? new DOMRect(), fromToday, done }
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
        if (!next.includes(text.slice(chip.from + 1, chip.to))) cut(chip)
      }
      labels = next
      input?.focus()
    })
  const described = (entry: Entry): Entry => (description?.trim() ? { ...entry, description } : entry)
  const picks = () => ({ picked, labels, description })
  function clearPicks(sent: ReturnType<typeof picks>) {
    const was = new Map(Object.entries(sent.picked))
    picked = Object.fromEntries(Object.entries(picked).filter(([key, value]) => value !== was.get(key)))
    labels = labels.filter((one) => !sent.labels.includes(one))
    if (description === sent.description) closeDescription()
  }
  const hand = handing(
    () => text,
    (length) => line?.cut(length),
  )
  let thinking = $state(false)
  async function thought(said: string) {
    thinking = true
    const made = await think?.(said.trim()).catch(() => null)
    thinking = false
    return made ?? null
  }
  let sending = 0
  let opens = false
  async function sends(work: Promise<boolean>) {
    sending++
    const kept = await work.finally(() => sending--)
    if (!kept || sending || text.trim() || description?.trim() || pasted.length) return
    ondone(opens)
    opens = false
  }
  const submit = (open: boolean, thinks = false) =>
    sends(
      hand(async (said) => {
        if (!readOf(said, keep).title) return false
        const made = thinks ? await thought(said) : null
        const entry = entryOf(readOf(said, keep))
        const sent = picks()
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
      clearPicks(picks())
    }
    for (const [index, { said, base }] of lines.entries()) {
      const typed = readOf(said)
      const entry = { ...base, ...entryOf(typed, { picked: {}, labels: base.labels }), title: typed.title || said }
      if (!(await onsubmit(entry, false))) {
        pasted = [...lines.slice(index), ...pasted]
        return false
      }
    }
    return true
  }
  function asOne() {
    text = [text, ...pasted.map((one) => one.said)].filter(Boolean).join(' ')
    pasted = []
  }
  function onpaste(event: ClipboardEvent) {
    const lines = pastedLines(event.clipboardData?.getData('text/plain') ?? '')
    if (lines.length >= 2) {
      event.preventDefault()
      pasted = [...pasted, ...lines.map((said) => ({ said }))]
      return
    }
    const long = longPaste(event, LONG_TITLE)
    if (long !== null) description = description ? `${description}\n\n${long}` : long
  }
  function openDescription() {
    description ??= ''
    void tick().then(() => words?.focus())
  }
  function closeDescription() {
    description = null
    input?.focus()
  }
  function leave() {
    if (pasted.length) pasted = []
    else onclose()
  }
  function doneBy(event: KeyboardEvent): (() => void) | null {
    const { key, shiftKey } = event
    if (key === 'Escape') return leave
    if (event.currentTarget === words) {
      if (key === 'Backspace' && description === '') return closeDescription
      if (key === 'ArrowUp' && words.selectionStart === 0) return () => input?.focus()
      if (key === 'Enter' && !enterSends(event)) return null
    } else if (key === 'ArrowDown' || (key === 'Enter' && shiftKey)) return openDescription
    return key === 'Enter' && !shiftKey ? () => void submit(event.ctrlKey || event.metaKey) : null
  }
  function onkeydown(event: KeyboardEvent) {
    const done = doneBy(event)
    if (!done) return
    event.preventDefault()
    if (event.key === 'Escape') event.stopPropagation()
    done()
  }
</script>

{#snippet control(name: string, icon: IconNode, rows: () => MenuEntry[], set: boolean, said = '', colour = '')}
  <button
    type="button"
    class="control"
    class:set
    style:color={colour}
    onclick={(event) => (over = { kind: 'rows', rows: rows(), at: event.currentTarget.getBoundingClientRect() })}
    aria-label={said && name !== 'Labels' ? undefined : name}
  >
    <Glyph node={icon} />
    {#if said}<span>{said}</span>{/if}
  </button>
{/snippet}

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
      class="words"
      onfocus={() => (spoken = words)}
      enterkeyhint="enter"
      rows="2"
      placeholder="Description"
      {onkeydown}
      aria-label="Description"></textarea>
  {/if}

  {#if pasted.length}
    <div class="controls" role="group">
      <button type="button" class="control" onclick={() => (pasted = [])}>Cancel</button>
      <span class="gap"></span>
      <button type="button" class="control" onclick={asOne}>One task</button>
      <button type="button" class="add" onclick={() => void sends(each())}>One per line</button>
    </div>
  {:else}
    {@const { start, startTime, deadline, deadlineTime, repeat, priority } = fields}
    <div class="controls">
      <span class="gap"></span>
      {@render control(
        'Start date',
        repeat ? Repeat : Calendar,
        whenRows,
        !!start,
        start ? dayWords(start, today, startTime) : '',
      )}
      {@render control(
        'Deadline',
        Target,
        deadlineRows,
        !!deadline,
        deadline ? dayWords(deadline, today, deadlineTime) : '',
      )}
      {@render control('Priority', Flag, flagRows, !!priority, '', priorityTone(priority ?? 0))}
      {@render control('Labels', Tag, labelRows, fields.labels.length > 0, String(fields.labels.length || ''))}
      {#if think}
        <button
          type="button"
          class="control"
          disabled={!read.title || thinking}
          onclick={() => void submit(false, true)}
          title="Add with AI"
        >
          <Glyph node={Sparkles} />
        </button>
      {/if}
      {#if speech?.canDictate()}
        <speech.DictateButton owner={voiceField} below />
      {/if}
      <button type="button" class="add" disabled={!read.title} onclick={() => void submit(false)}>Add</button>
    </div>
  {/if}
</div>

{#if over?.kind === 'rows'}
  <Picker rows={over.rows} at={over.at} onclose={() => (over = null)} />
{:else if over}
  <DateAsk kind={over.kind} value={over.value} at={over.at} fromToday={over.fromToday} onpick={over.done} />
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
  .controls {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .gap {
    flex: 1;
  }
  .control,
  .add {
    min-height: var(--row-height-sm);
    border-radius: var(--radius-row);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
  }
  .control {
    --mark: var(--icon-sm);

    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    padding: 0 var(--space-2);
    border: 1px solid transparent;
    background: none;
    color: var(--muted);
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
    margin-inline-start: var(--space-2);
    padding: 0 var(--space-3);
    border: none;
    background: var(--accent);
    color: var(--accent-ink);
    font-weight: var(--weight-strong);
    transition: opacity var(--dur-fast) var(--ease-out);
  }
</style>
