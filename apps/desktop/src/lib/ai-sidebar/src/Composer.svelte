<script lang="ts">
  import AtSign from 'lucide/dist/esm/icons/at-sign.mjs'
  import Globe from 'lucide/dist/esm/icons/globe.mjs'
  import Mic from 'lucide/dist/esm/icons/mic.mjs'
  import Paperclip from 'lucide/dist/esm/icons/paperclip.mjs'
  import Slash from 'lucide/dist/esm/icons/slash.mjs'
  import { untrack } from 'svelte'
  import { type Entry, showLarge } from '@orden/contracts'
  import { shownPath } from '@orden/markdown/shown'
  import { Cross, DIVIDER, enterSends, type IconNode, menu, layer } from '../../ui-kit/src/api'
  import { region, fly, samePath, textIn, withinSpace } from '../../platform/src/api'
  import { chooseFiles, Facts, Glyph, grow, Lit, longPaste, writeField } from '../../ui-controls/src/api'
  import { links } from '../../link-index/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { views, whileShown } from '../../panes/src/api'
  import { workspace } from '../../workspace/src/api'
  import { DictateButton, canDictate, dictating, showsDictateButton } from '../../dictation/src/api'
  import type { Dictates } from '../../dictation/src/api'
  import { chat, dictation, estimateText, mentionAt, mentionOf, minutes } from './chat-parts'
  import { noteInFront, ranked, sameMention, SELECTION_CHIP, selectionHere, tabInFront } from './chat-parts'
  import { tokens, type Mention, type PanelCommand, type Row } from './chat-parts'
  import { agentName, FIRST_AGENT, openCodeAgents, openCodeSessions } from './chat-parts'
  import { hostHere } from './host'
  import MentionMark from './MentionMark.svelte'
  import { agentIcon, MODE_ICONS } from './mode-icons'
  import { opencodeOn } from '../../gates/src/api'
  import ModelPicker from './ModelPicker.svelte'
  import { chatPicture, MOST_CHAT_PICTURES, MOST_CHAT_TEXT, textHeld } from './picture'
  import { pictureSrc } from './enlarge'
  import Ring from './Ring.svelte'
  import Rewinding from './review/Rewinding.svelte'
  import { commandIn, commandsFor, matching, ownCommandsFor, rowNamed } from './seams'
  import Suggest from './Suggest.svelte'
  import Tool from './Tool.svelte'
  import Go from './Go.svelte'
  import Mark from './Mark.svelte'
  import { rise } from './motion'
  import { CARET } from './paths'
  import { MODES, FIRST_MODE, type Mode, modeWord } from '../../ai-providers/src/api'

  type Tip = Parameters<typeof shortcuts.tip>
  const NEXT_MODE: Tip = ['Next mode', 'ai.mode']
  const FULL: Tip = [
    'Full permissions: nothing is asked or handed back to you, not even signing in, paying, sending or deleting',
  ]
  let field = $state<HTMLTextAreaElement>()
  let caret = $state(0)
  let hushed = $state('')
  let builtIn = $state.raw<readonly PanelCommand[]>([])
  let own = $state.raw<{ root: string | null; rows: readonly PanelCommand[] }>({ root: null, rows: [] })
  const here = hostHere()
  const { focused = true }: { focused?: boolean } = $props()
  const voiceField: Dictates = {
    field: () => field,
    words: () => [
      ...(head?.title ? [head.title] : []),
      ...(front ? [front.name] : []),
      ...chat.chips.map((one) => one.label),
    ],
    trouble: (said) => (chat.trouble = said),
  }
  const head = $derived(chat.head)
  const root = $derived(chat.root)
  const commands = $derived(own.root === root ? [...builtIn, ...own.rows] : builtIn)
  const home = $derived(root !== null && samePath(root, workspace.activeSpace?.root))
  const front = $derived.by(() => {
    const held = tabInFront(root)
    return held && { ...held, name: held.tab.shown, key: `note:${held.path}` }
  })
  const selection = $derived(views.chosen > 0 ? views.selectedText() : '')
  const selectionKey = $derived(`selection:${selection.slice(0, 60)}`)
  const frontOn = $derived(!!front && !chat.dropped.includes(front.key))
  const selectionOn = $derived(!!selection.trim() && !chat.dropped.includes(selectionKey))
  function around() {
    const picked = selectionHere()
    const pickedOn = !!picked.text && !chat.dropped.includes(`selection:${picked.text.slice(0, 60)}`)
    return {
      front: frontOn ? noteInFront(root) : null,
      selection: pickedOn ? picked.text : '',
      picked: pickedOn ? picked.picked : null,
    }
  }
  chat.around = around
  const FRONT_MOST = 12_000
  const takes = (chip: Mention) => chip.kind !== 'picture' || chat.model?.images !== false
  function sentChips(): Mention[] {
    const chips = chat.chips.filter(takes)
    return selectionOn && !chips.some((one) => one.kind === 'selection') ? [...chips, SELECTION_CHIP] : chips
  }
  const attached = $derived.by(() => {
    let sum = 0
    if (frontOn && front && head?.mode !== 'approve')
      sum += Math.min(FRONT_MOST, estimateText(front.tab.drawn.slice(0, FRONT_MOST * 4)))
    if (selectionOn) sum += estimateText(selection)
    for (const chip of chat.chips) {
      if (chip.text) sum += estimateText(chip.text)
      if (chip.image) sum += 1_600
    }
    return sum
  })
  const next = $derived(estimateText(chat.text) + attached)
  const mention = $derived(mentionAt(chat.text, caret))
  const slash = $derived(/^\/[\w-]*$/.test(chat.text) ? chat.text.slice(1) : null)
  const foldersIn = (entry: Entry): Entry[] =>
    entry.children.filter((one) => one.is_dir).flatMap((one) => [one, ...foldersIn(one)])
  function candidates(): Mention[] {
    const out: Mention[] = []
    if (views.chosen > 0) out.push({ kind: 'selection', id: 'selection', label: 'Selection', word: 'selection' })
    for (const tab of workspace.tabs) {
      if (tab.kind === 'web') out.push({ kind: 'tab', id: tab.id, label: tab.shown, word: 'tab' })
    }
    out.push({ kind: 'web', id: 'web', label: 'Web search', word: 'web' })
    out.push({ kind: 'scratchpad', id: 'scratchpad', label: 'Scratchpad', word: 'scratchpad' })
    if (home) {
      for (const note of workspace.notes) out.push(mentionOf(note))
      if (workspace.tree) out.push(...foldersIn(workspace.tree).map(mentionOf))
      for (const { tag } of links.spaceTags) out.push({ kind: 'tag', id: tag, label: `#${tag}` })
    }
    for (const one of chat.heads) {
      if (one.id !== head?.id && one.title) out.push({ kind: 'thread', id: one.id, label: one.title, space: one.space })
    }
    return out
  }
  const found = $derived(mention && hushed !== chat.text ? ranked(candidates(), mention.query) : [])
  const slashing = $derived(slash !== null)
  $effect(() => {
    if (!slashing) return
    const here = root
    void commandsFor(chat).then((rows) => (builtIn = rows))
    void ownCommandsFor(chat, here).then((rows) => {
      if (here === root) own = { root: here, rows }
    })
  })
  const commandRows = $derived(slash !== null && hushed !== chat.text ? matching(commands, slash) : [])
  const rows = $derived.by((): Row[] => {
    if (commandRows.length) {
      const kind = chat.provider?.kind
      return commandRows.map((one) => {
        const why = kind ? one.available(kind) : true
        return {
          key: one.name,
          label: `/${one.name}`,
          hint: one.description ?? [one.args, ...one.synonyms.map((word) => `/${word}`)].filter(Boolean).join('  '),
          ...(why === true ? {} : { dim: why }),
        }
      })
    }
    return found.map((one) => ({
      key: `${one.kind}:${one.id}`,
      label: one.label,
      mark: one.kind,
      ...(one.kind === 'note' ? { hint: folderIn(one.id) } : {}),
    }))
  })
  const lit = new Lit(
    () => rows,
    (one) => one.key,
  )
  const listing = $derived(rows.length > 0)
  const follows = (..._values: unknown[]) => undefined
  $effect(() => {
    follows(slash, mention?.from, mention?.query, listing)
    untrack(() => lit.set(0))
  })
  function folderIn(path: string): string {
    const inside = root ? withinSpace(root, path) : null
    const at = inside?.lastIndexOf('/') ?? -1
    return inside && at > 0 ? inside.slice(0, at) : ''
  }
  let foot = $state<HTMLElement>()
  $effect(() =>
    layer(
      'chat',
      chat.popover !== null,
      () => (chat.popover = null),
      () => [...(foot?.querySelectorAll('.pop, .tray, .picker .chip, .knob') ?? [])],
    ),
  )
  function footKey(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !chat.popover) return
    event.preventDefault()
    event.stopPropagation()
    chat.popover = null
    chat.focus()
  }
  function addChip(chip: Mention) {
    if (!chat.chips.some((one) => sameMention(one, chip))) chat.chips = [...chat.chips, chip]
  }
  function pick(index: number, complete = false) {
    const command = commandRows[index]
    if (command) {
      const offered = command.available(chat.provider?.kind ?? 'compatible') === true
      if (complete || !offered || command.args?.startsWith('<')) {
        chat.text = `/${command.name} `
        place(chat.text.length)
        return
      }
      chat.taken()
      void run(command)
      return
    }
    const chosen = found[index]
    const at = mention
    if (!chosen || !at) return
    addChip(chosen)
    const before = chat.text.slice(0, at.from)
    const after = chat.text.slice(caret)
    const joined = before.endsWith(' ') && after.startsWith(' ') ? before.slice(0, -1) : before
    chat.text = joined + after
    place(joined.length)
  }
  function place(at: number) {
    requestAnimationFrame(() => {
      field?.focus()
      field?.setSelectionRange(at, at)
      caret = at
    })
  }
  const run = (row: PanelCommand, args = '', typed?: string) =>
    row.run({ args, thread: chat.thread, panel: chat, ...(typed ? { typed } : {}) })
  async function runTyped(typed: { name: string; args: string }): Promise<boolean> {
    const { text, thread, root } = chat
    const named =
      rowNamed(await commandsFor(chat), typed.name) ?? rowNamed(await ownCommandsFor(chat, root), typed.name)
    if (chat.text !== text || chat.thread !== thread || chat.root !== root) return true
    if (named?.row.available(chat.provider?.kind ?? 'compatible') !== true) return false
    chat.taken()
    await run(named.row, typed.args, named.typed)
    return true
  }
  const ready = () => !chat.trouble && (!!chat.text.trim() || chat.chips.length > 0)
  async function submit() {
    const typed = commandIn(chat.text)
    if (typed && (await runTyped(typed))) return
    const { thread } = chat
    chat.trouble = null
    await filesRead
    if (chat.thread !== thread || !ready()) return
    chat.chips = sentChips()
    chat.submit(around())
  }
  const KEYS: readonly (readonly [string, () => void])[] = [
    ['ai.mode', () => chat.nextMode()],
    ['ai.model', () => (chat.popover = chat.popover === 'model' ? null : 'model')],
    ['ai.effort', () => chat.setEffort('next')],
    ['ai.steer', () => (chat.canSteer ? chat.steer() : void submit())],
    ['ai.unfold', () => chat.toggleFolded()],
    ['ai.new', () => chat.newThread()],
  ]
  function meantBy(event: KeyboardEvent): (() => void) | undefined {
    const { key } = event
    if (rows.length) {
      if (key === 'ArrowDown' || key === 'ArrowUp') return () => lit.step(key)
      if (key === 'Tab' || (key === 'Enter' && !event.shiftKey)) return () => pick(lit.at, key === 'Tab')
      if (key === 'Escape') return () => (hushed = chat.text)
    }
    const bound = KEYS.find(([id]) => shortcuts.pressed(id, event))
    if (bound) return bound[1]
    if (shortcuts.pressed('ai.stop', event)) {
      if (chat.popover) return () => (chat.popover = null)
      if (chat.stoppable) return () => chat.stop()
    }
    if (enterSends(event)) return () => void submit()
    if (chat.text.trim()) return
    if (key === 'ArrowUp' && !event.altKey && !event.ctrlKey && !event.metaKey) return () => chat.startEdit()
    if (key === 'Escape' && head?.kept)
      return () => {
        const twice = event.timeStamp - escaped < 500
        escaped = twice ? -Infinity : event.timeStamp
        if (twice) chat.rewind()
      }
  }
  function onKey(event: KeyboardEvent) {
    const act = meantBy(event)
    if (!act) return
    event.preventDefault()
    event.stopPropagation()
    act()
  }
  function onInput() {
    caret = field?.selectionStart ?? 0
  }
  $effect.pre(() => writeField(field, chat.text))
  let composed = (): void => undefined
  const composing = () => {
    composed()
    chat.composed = new Promise((done) => (composed = done))
  }
  $effect(() => () => composed())
  let drawing = 0
  let reading = 0
  let filesRead: Promise<unknown> = Promise.resolve()
  function untilRead(one: Promise<unknown>) {
    filesRead = Promise.all([filesRead, one])
  }
  const notTaken = (name: string, why = 'a chat takes pictures, and text files up to 2 MB') =>
    (chat.trouble = `${name} was not added: ${why}.`)
  function tooMuch(name: string, size: number): boolean {
    if (size > 2_000_000) notTaken(name)
    else if (size > MOST_CHAT_TEXT - textHeld(chat.chips) - reading)
      notTaken(name, 'a message takes up to 4 MB of text in all')
    else return false
    return true
  }
  function take(file: File) {
    const name = file.name || 'Picture'
    const unread = () => (chat.trouble = `${name} could not be read.`)
    if (file.type.startsWith('image/')) {
      const held = chat.chips.filter((one) => one.kind === 'picture').length
      if (held + drawing >= MOST_CHAT_PICTURES) return notTaken(name, 'a message takes up to 20 pictures')
      drawing++
      untilRead(
        chatPicture(file).then((image) => {
          drawing--
          if (image) addChip({ kind: 'picture', id: crypto.randomUUID(), label: name, image })
          else unread()
        }),
      )
      return
    }
    if (tooMuch(name, file.size)) return
    reading += file.size
    untilRead(
      file
        .arrayBuffer()
        .then((bytes) => {
          const text = textIn(new Uint8Array(bytes))
          if (text === null) notTaken(name)
          else addChip({ kind: 'words', id: crypto.randomUUID(), label: file.name, text })
        }, unread)
        .finally(() => (reading -= file.size)),
    )
  }
  function onPaste(event: ClipboardEvent) {
    const files = [...(event.clipboardData?.files ?? [])]
    if (files.length) {
      event.preventDefault()
      files.forEach(take)
      return
    }
    const text = longPaste(event)
    if (text !== null && !tooMuch('Text', text.length))
      addChip({ kind: 'words', id: crypto.randomUUID(), label: 'Text', text })
  }
  export function addFiles(files: readonly File[]) {
    files.forEach(take)
  }
  const openCode = $derived(opencodeOn())
  function modeMenu(event: MouseEvent) {
    const row = (one: Mode) => ({
      label: modeWord(one),
      icon: MODE_ICONS[one],
      checked: mode === one,
      run: () => chat.setMode(one),
    })
    menu.show('chat', event, MODES.map(row), { title: 'Permissions' })
  }
  const listedHead = $derived(head ? chat.heads.find((one) => one.id === head.id) : undefined)
  const earlier = $derived(openCode && !!listedHead && openCodeSessions.earlier(listedHead))
  const mode = $derived(head?.mode ?? FIRST_MODE)
  const agent = $derived(head ? openCodeAgents.of(head.id) : FIRST_AGENT)
  const agentAbout = $derived(openCodeAgents.rows.find((one) => one.name === agent)?.description ?? '')
  async function agentMenu(event: MouseEvent) {
    const id = head?.id
    if (!id) return
    await openCodeAgents.load()
    const row = (one: { name: string }) => ({
      label: agentName(one.name),
      icon: agentIcon(one.name),
      checked: agent === one.name,
      run: () => openCodeAgents.choose(id, one.name),
    })
    const isBuiltIn = (one: { name: string }) => one.name === FIRST_AGENT
    const builtIn = openCodeAgents.rows.filter(isBuiltIn).map(row)
    const own = openCodeAgents.rows.filter((one) => !isBuiltIn(one)).map(row)
    menu.show('chat', event, own.length ? [...builtIn, DIVIDER, ...own] : builtIn, { title: 'Agent' })
  }
  const searching = $derived(chat.chips.some((one) => one.kind === 'web'))
  function toggleWeb() {
    if (searching) chat.chips = chat.chips.filter((one) => one.kind !== 'web')
    else addChip({ kind: 'web', id: 'web', label: 'Web search', word: 'web' })
  }
  function plusMenu(event: MouseEvent) {
    menu.show('chat', event, [
      { label: 'Add photos and files', icon: Paperclip, asks: true, run: chooseAndTake },
      DIVIDER,
      { label: 'Web search', icon: Globe, checked: searching, run: toggleWeb },
      ...(canDictate() ? [{ label: 'Dictate', icon: Mic, run: () => dictation.toggle(true) }] : []),
      { label: 'Mention', icon: AtSign, run: () => typeAt('@') },
      { label: 'Commands', icon: Slash, disabled: !!chat.text.trim(), run: () => typeAt('/') },
    ])
  }
  function typeAt(mark: string) {
    const at = field?.selectionStart ?? chat.text.length
    const before = chat.text.slice(0, at)
    const typed = mark === '@' && before && !/\s$/.test(before) ? ` ${mark}` : mark
    chat.text = before + typed + chat.text.slice(at)
    place(at + typed.length)
  }
  function chooseAndTake() {
    void chooseFiles({ multiple: true }).then((files) => {
      for (const file of files) take(file)
      chat.focus()
    })
  }
  $effect(() => {
    if (chat.host !== here) return
    dictation.field = voiceField
    return () => {
      if (dictation.field === voiceField) dictation.field = null
    }
  })
  $effect(() => {
    if (chat.focusAsked && chat.host === here) requestAnimationFrame(() => field?.focus())
  })
  const thread = $derived(chat.head ? chat.thread : null)
  let escaped = -Infinity
  const goal = $derived(
    head?.goal && (head.goal.state === 'pursuing' || head.goal.state === 'paused') ? head.goal : null,
  )
  let reasoning = $state(false)
  let now = $state(Date.now())
  whileShown(30_000, () => {
    if (goal) now = Date.now()
  })
  async function clearGoal() {
    const named = rowNamed(await commandsFor(chat), 'goal')
    if (named) await run(named.row, 'clear')
  }
</script>

{#snippet remove(run: () => void)}
  <button class="drop" aria-label="Remove" title="Remove" onclick={run}><Cross small /></button>
{/snippet}

{#snippet picks(kind: string, word: string, icon: IconNode, tip: Tip, open: (event: MouseEvent) => unknown)}
  <button
    class={kind}
    {@attach shortcuts.tip(...tip)}
    aria-label={word}
    aria-haspopup="menu"
    onclick={(event) => void open(event)}
    disabled={!head}
  >
    <Glyph node={icon} />
    <span>{word}</span>
    <Mark path={CARET} />
  </button>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="foot" bind:this={foot} onkeydown={footKey}>
  {#if thread}
    <Rewinding {thread} {focused} panel={chat} />
  {/if}
  {#if goal}
    <div class="goal" class:paused={goal.state === 'paused'} transition:fly={rise(6)}>
      <button class="what" title={goal.condition} aria-expanded={reasoning} onclick={() => (reasoning = !reasoning)}>
        <span class="mark">◎</span>
        <span class="condition orden-one-line">{goal.condition}</span>
        <span class="meta"
          ><Facts
            line
            parts={[
              minutes(now - goal.started, region()),
              `${goal.turns}/${goal.budget.turns}`,
              tokens(goal.tokens, region()),
            ]}
          /></span
        >
      </button>
      {@render remove(() => void clearGoal())}
    </div>
    {#if reasoning && goal.reason}
      <p class="reason">{goal.reason}</p>
    {/if}
  {/if}
  {#if earlier}
    <div class="earlier">
      <span>This chat is from before OpenCode. It can be read, not continued.</span>
      <button class="orden-button is-quiet" onclick={() => chat.newThread()}>New chat</button>
    </div>
  {:else}
    <div class="box-wrap">
      {#if rows.length}
        <Suggest
          {rows}
          active={lit.at}
          onpick={(index: number) => pick(index)}
          onlight={(index: number) => lit.set(index)}
        />
      {/if}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div
        class="composer orden-field"
        onclick={(event) => {
          if (event.target === event.currentTarget) field?.focus()
        }}
      >
        {#if frontOn || selectionOn || chat.chips.length > 0}
          <div class="chips">
            {#if front && frontOn}
              <span class="chip implicit" title={shownPath(front.path)}>
                <MentionMark kind="note" />
                <span class="name orden-one-line" dir="auto">{front.name}</span>
                {@render remove(() => chat.drop(front.key))}
              </span>
            {/if}
            {#if selectionOn}
              <span class="chip implicit" title={selection.slice(0, 400)}>
                <MentionMark kind="selection" />
                <span class="name quoted orden-one-line">{selection.trim().slice(0, 40)}</span>
                {@render remove(() => chat.drop(selectionKey))}
              </span>
            {/if}
            {#each chat.chips as chip (chip)}
              {@const refused = !takes(chip)}
              <span
                class="chip"
                class:refused
                title={refused ? 'This model takes no pictures' : shownPath(chip.label)}
                transition:fly={rise(6, 130)}
              >
                {#if chip.image}
                  {@const src = pictureSrc(chip.image)}
                  <button
                    type="button"
                    class="thumb"
                    aria-label={shownPath(chip.label)}
                    onclick={() => void showLarge('chat', src, shownPath(chip.label))}
                  >
                    <img alt="" draggable="false" {src} />
                  </button>
                {:else}
                  <MentionMark kind={chip.kind} />
                {/if}
                <span class="name orden-one-line" dir="auto">{shownPath(chip.label)}</span>
                {@render remove(() => (chat.chips = chat.chips.filter((one) => !sameMention(one, chip))))}
              </span>
            {/each}
          </div>
        {/if}
        <textarea
          bind:this={field}
          bind:value={chat.text}
          use:grow={chat.text}
          use:dictating={voiceField}
          data-entry
          enterkeyhint="enter"
          rows="1"
          placeholder="Ask anything, @ to add, / for more"
          aria-label="Ask about this space"
          onkeydown={onKey}
          oninput={onInput}
          oncompositionstart={composing}
          oncompositionend={() => composed()}
          onclick={onInput}
          onkeyup={onInput}
          onpaste={onPaste}></textarea>
        <div class="controls">
          <Tool label="Add" path="M6.5 2.5v8M2.5 6.5h8" round menu disabled={!head} onpress={plusMenu} />
          {@render picks('mode', modeWord(mode), MODE_ICONS[mode], mode === 'full' ? FULL : NEXT_MODE, modeMenu)}
          {#if openCode}
            {@render picks('mode agent', agentName(agent), agentIcon(agent), [agentAbout || 'Agent'], agentMenu)}
          {/if}
          <span class="gap"></span>
          <Ring {next} />
          <ModelPicker />
          {#if showsDictateButton()}
            <DictateButton owner={voiceField} />
          {/if}
          <Go
            label="Send"
            stops={chat.stoppable && !chat.text.trim()}
            disabled={!chat.text.trim() && !chat.chips.length}
            onstop={() => chat.stop()}
            onsend={() => void submit()}
          />
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .earlier {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--muted-strong);
    font-size: var(--text-sm);
  }
  .foot {
    position: relative;
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 100%;
    max-width: calc(var(--column, 100%) + 2 * var(--space-4));
    margin-inline: auto;
    padding: var(--space-1) var(--space-1) var(--space-2);
  }
  :global(.ask.wide) .foot {
    padding-inline: var(--space-4);
  }
  .goal {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
    padding-inline-end: 2px;
    border: 1px solid var(--accent-line);
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
  }
  .goal.paused {
    border-color: var(--line);
    background: var(--ink-wash);
  }
  .goal .what {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 3px 6px;
    border: 0;
    background: none;
    color: var(--text);
    font-size: var(--text-sm);
    text-align: start;
  }
  .goal .mark {
    flex: none;
    color: var(--accent);
  }
  .goal.paused .mark {
    color: var(--muted);
  }
  .goal .meta {
    flex: none;
    margin-inline-start: auto;
    color: var(--muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  .reason {
    margin: 0;
    padding: 0 6px;
    color: var(--muted-strong);
    font-size: var(--text-xs);
  }
  .box-wrap {
    position: relative;
  }
  .composer {
    flex-direction: column;
    align-items: stretch;
    gap: 2px;
    min-height: 0;
    padding: var(--space-2) var(--space-1) var(--space-1);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    min-width: 0;
    padding: 0 var(--space-1) 2px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    max-width: 100%;
    height: 20px;
    padding: 0 2px 0 5px;
    border: 1px solid var(--line);
    border-radius: var(--radius-row);
    color: var(--muted-strong);
    font-size: var(--text-xs);
    transition:
      opacity var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out);
  }
  .chip.implicit {
    border-style: dashed;
    opacity: 0.7;
  }
  .chip.implicit:hover {
    opacity: 1;
  }
  .chip.refused {
    border-color: var(--danger);
    opacity: 0.6;
  }
  .name,
  .condition {
    min-width: 0;
  }
  .quoted::before {
    content: '\201C';
  }
  .quoted::after {
    content: '\201D';
  }
  .thumb {
    display: inline-flex;
    padding: 0;
    border: none;
    background: none;
    cursor: pointer;
  }
  .thumb img {
    width: 14px;
    height: 14px;
    border-radius: 2px;
    object-fit: cover;
  }
  .drop :global(svg) {
    width: 8px;
    height: 8px;
  }
  .drop {
    display: grid;
    place-items: center;
    width: 14px;
    height: 14px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    color: var(--muted);
  }
  @media (hover: hover) {
    .drop:hover {
      background: var(--surface-hover);
      color: var(--text-strong);
    }
  }
  .composer textarea {
    flex: none;
    width: 100%;
    min-height: 1.45em;
    max-height: 12rem;
    padding: 2px var(--space-2) 4px;
    font-size: var(--text-row);
    line-height: 1.45;
    resize: none;
    field-sizing: content;
  }
  .controls {
    container-type: inline-size;
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
  }
  .gap {
    flex: 1;
  }
  .mode {
    --mark: 12px;
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: var(--row-height-sm);
    padding: 0 4px 0 var(--space-1);
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--muted-strong);
    font-size: var(--text-xs);
    transition:
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .mode:hover:not(:disabled) {
      background: var(--surface-hover);
      color: var(--text-strong);
    }
  }
  @container (max-width: 17rem) {
    .mode span {
      display: none;
    }
  }
  :global([data-touch]) .composer textarea {
    font-size: var(--text-base);
  }
</style>
