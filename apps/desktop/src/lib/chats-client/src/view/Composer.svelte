<script module lang="ts">
  const noteLinking = onceLoaded(() => import('@orden/editor/note-links'))
  const editing = onceLoaded(() => import('@orden/editor'), 'pressed')
</script>

<script lang="ts">
  import { onceLoaded, pressLoaded } from '@orden/contracts'
  import type { Member } from '@orden/chats'
  import { ASK_EVERYONE_PAST } from '@orden/chats/limits'
  import type * as Kit from '@orden/editor'
  import ChartColumn from 'lucide/dist/esm/icons/chart-column.mjs'
  import Clock from 'lucide/dist/esm/icons/clock.mjs'
  import Paperclip from 'lucide/dist/esm/icons/paperclip.mjs'
  import { onMount, untrack } from 'svelte'
  import { chooseFiles, Lit } from '../../../ui-controls/src/api'
  import { localNumber, dur, fade, scale, insideSpace, afterQuiet } from '../../../platform/src/api'
  import { boxOf, enterSends, imeTook, keepFocus, longPress, menu, viewport } from '../../../ui-kit/src/api'
  import { Avatar } from '../../../faces/src/api'
  import { Attachments } from './attachments.svelte'
  import { draftKeyOf, editKeyOf, type Filed, joined, without } from '../shapes'
  import { host as chatsHost } from './host'
  import type { ChatPage } from './chat.svelte'
  import { asFile, enterDoes, mentionAt, mentionChoices, mentionText, ordenAsked, type Special } from './compose'
  import { Glyph } from '../../../chat-kit/src/api'
  import { laterTime, scheduledRows, whenRows } from './later-menu'
  import MentionMenu from './MentionMenu.svelte'
  import NoteReach from './NoteReach.svelte'
  import Recorder from './Recorder.svelte'
  import { tip } from './tips.svelte'
  import { fileUrl } from './urls.svelte'

  const {
    page,
    parent,
    onrows,
    onescape,
  }: { page: ChatPage; parent?: string; onrows?: () => void; onescape?: () => void } = $props()
  const draftKey = $derived(draftKeyOf(page.id, parent))
  const doing = $derived(parent ? null : page.doing)
  const quoted = $derived(doing?.t === 'quote' ? doing.message : null)
  const rewriting = $derived(doing?.t === 'rewrite' ? doing : null)
  const fresh = $derived(!parent && !quoted && !rewriting)
  const place = $derived(rewriting ? editKeyOf(page.id, rewriting.held.post.message) : draftKey)
  let host = $state<HTMLDivElement>()
  let editor = $state<Kit.EditorView | null>(null)
  let kit = $state.raw<typeof Kit | null>(null)
  let focusing = false
  let first = $state<HTMLDivElement>()
  let firstWords = $state('')
  let empty = $state(true)
  let recording = $state(false)
  let alsoToChat = $state(false)
  let mention = $state.raw<{ from: number; query: string } | null>(null)
  const attachments = new Attachments(
    untrack(() => page.account),
    () => draftKey,
  )
  let offered: string | null = null
  let dropped = $state<string | null>(null)
  function linkedNote(words: string): string | null {
    const target = /\[\[([^\]|#^]+)/.exec(words)?.[1]?.trim()
    const root = chatsHost().rootHolding(page.home)
    const found = target ? chatsHost().linkTarget(page.home, target) : null
    return found && root ? insideSpace(root, found) : null
  }
  const lookForNote = afterQuiet(() => {
    const words = text()
    dropped = linkedNote(words) ?? (words.trim() ? offered : null)
  }, 600)
  const unwritten = $derived(rewriting?.held.post.body ?? '')
  const kept = $derived(page.drafts.of(place, unwritten))
  function written(words: string) {
    empty = !words
    if (words) void begin()
    if (words && words !== kept) page.view.typed(parent)
    page.drafts.keep(place, words, unwritten)
    lookForNote()
  }
  $effect(() => {
    const words = kept
    untrack(() => {
      if (text() !== words) setText(words)
    })
  })
  const choices = $derived(mention ? mentionChoices(mention.query, page.members, page.me, mention.from === 0) : [])
  const lit = new Lit(
    () => choices,
    (one) => (typeof one === 'string' ? one : one.who),
  )
  $effect(() => {
    if (choices.length && !lit.chosen) untrack(() => lit.set(0))
  })
  onMount(() => {
    const take = (offer: { note?: string } | null) => {
      offered = offer?.note ?? null
      if (offered) dropped = offered
    }
    take(page.drafts.take(page.id, parent))
    const unoffer = page.drafts.offers((offer) => {
      if (offer.chat !== page.id || offer.parent !== parent) return
      take(page.drafts.take(page.id, parent))
      focus()
    })
    return () => {
      gone = true
      unoffer()
      lookForNote.cancel()
      editor?.destroy()
    }
  })
  let gone = false
  let beginning: Promise<void> | null = null
  function begin(): Promise<void> {
    if (editor) return Promise.resolve()
    return (beginning ??= editing()
      .then(async (loaded) => {
        await composed
        if (gone || !host) return
        kit = loaded
        start(loaded, host)
      })
      .finally(() => (beginning = null)))
  }
  let composed: Promise<void> | null = null
  let endComposing: (() => void) | undefined
  function composing() {
    composed = new Promise((done) => (endComposing = done))
  }
  function start({ createEditor, modeEffects }: typeof Kit, into: HTMLDivElement) {
    const notes = chatsHost().noteIndex(page.home)
    const writeLink = chatsHost().writeLink()
    const keys = chatsHost().editorKeys()
    const held = !!first && document.activeElement === first
    const made = createEditor({
      parent: into,
      doc: kept,
      onChange: (doc) => written(doc.toString()),
      onSelection: (one) => {
        const caret = one.state.selection.main.head
        const found = mentionAt(one.state.sliceDoc(Math.max(0, caret - 64), caret), Math.min(64, caret))
        mention = found ? { from: caret - found.query.length - 1, query: found.query } : null
        lit.set(0)
      },
      ...(notes ? { notes } : {}),
      openNote: (jump, press) => chatsHost().followNote(page.home, jump, press),
      ...(writeLink ? { writeLink } : {}),
      openLink: (href, press) => chatsHost().followHref(href, press),
      ...(keys ? { shortcuts: keys } : {}),
      trustedMarkup: false,
    })
    const typing = chatsHost().editorModes()
    if (typing) made.dispatch({ effects: modeEffects(typing) })
    empty = made.state.doc.length === 0
    made.contentDOM.setAttribute('aria-label', parent ? 'Reply' : 'Message')
    made.contentDOM.enterKeyHint = 'enter'
    editor = made
    if (focusing || held) {
      made.dispatch({ selection: { anchor: made.state.doc.length } })
      made.focus()
    }
    focusing = false
  }
  $effect(() => {
    const index = chatsHost().noteIndex(page.home)
    if (kit && editor && index) kit.setNoteIndex(editor, index)
  })
  $effect(() => {
    if (doing?.t === 'quote') untrack(focus)
  })
  function text(): string {
    return editor ? editor.state.doc.toString() : firstWords.replace(/\n$/, '')
  }
  function setText(words: string) {
    if (kit && editor) {
      const { changes, selection } = kit.typedOver({ from: 0, to: editor.state.doc.length }, words)
      return editor.dispatch({ changes, selection })
    }
    firstWords = words
    written(words)
  }
  export function focus(): void {
    focusing = !editor
    ;(editor ?? first)?.focus()
    void begin()
  }
  export function addFiles(files: readonly File[]): void {
    void attachments.add(files)
    focus()
  }
  export function addNotes(paths: readonly string[]): void {
    const index = chatsHost().noteIndex(page.home)
    const write = chatsHost().writeLink()
    if (!index || !write) return
    void pressLoaded(noteLinking).then(({ noteLinks }) => insert(`${noteLinks(index, paths, write)} `))
  }
  export function insert(words: string) {
    if (!editor) return void begin().then(() => editor && insert(words))
    editor.dispatch(editor.state.replaceSelection(words))
    editor.focus()
  }
  let sending = false
  async function once(run: () => Promise<void>) {
    if (sending) return
    sending = true
    await run().finally(() => (sending = false))
  }
  const send = () => once(sent)
  async function sent() {
    const words = text()
    if (rewriting) return page.rewrite(rewriting.held, words)
    if (!attachments.ready) return
    if (!words.trim() && !attachments.list.length) return
    const [chat, thread, draft, also] = [page, parent, draftKey, alsoToChat]
    const was = chat.drafts.of(draft)
    const added = () => without(was, chat.drafts.of(draft))
    const taken = () => chat.drafts.keep(draft, added())
    const long = asFile(words, 'Text')
    if (long) {
      if (!(await attachments.add([long]))) return
      taken()
    }
    const question = __AI__ && !long ? ordenAsked(words) : null
    if (question !== null && !attachments.list.length) {
      if (await chatsHost().askOrden?.(chat.id, question, thread)) taken()
      return
    }
    if (!long && /(?:^|\s)@(?:here|everyone)\b/.test(words) && chat.members.length > ASK_EVERYONE_PAST) {
      const { prompt } = await import('../../../ui-kit/src/api')
      const said = await prompt.choose('chat', {
        title: 'Send',
        detail: words.slice(0, 200),
        options: [
          { id: 'send', label: 'Send', primary: true },
          { id: 'no', label: 'Cancel' },
        ],
      })
      if (said !== 'send') return
    }
    const more = { ...(thread ? { parent: thread, alsoToChat: also } : {}), files: attachments.filesOf(draft) }
    const later = long ? '' : added()
    if (later) chat.drafts.keep(draft, words)
    const asked = (long ? chat.post('', more) : chat.post(words, { ...more, from: draft })).catch((error: unknown) => {
      alsoToChat ||= also
      throw error
    })
    if (later) chat.drafts.keep(draft, joined(chat.drafts.of(draft), later.trim()))
    offered = null
    dropped = null
    alsoToChat = false
    if (more.files.length) await asked
  }
  const spoken = (chat: ChatPage, thread: string | undefined) => (files: readonly Filed[]) =>
    void chat.post('', { ...(thread ? { parent: thread } : {}), files })
  function seat(into: HTMLElement) {
    const made = untrack(() => editor)
    if (made) into.append(made.dom)
  }
  function pick(choice: Member | Special) {
    if (!kit || !editor || !mention) return
    const caret = editor.state.selection.main.head
    editor.dispatch(kit.typedOver({ from: mention.from, to: caret }, mentionText(choice)))
    mention = null
    editor.focus()
  }
  function onKey(event: KeyboardEvent) {
    if (imeTook(event) || recording) return
    if (!editor) {
      if (!enterSends(event) || event.target !== first) return
      event.preventDefault()
      event.stopPropagation()
      void send()
      return
    }
    const spend = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    const popup = !!editor.dom.querySelector('.cm-tooltip-autocomplete')
    const mod = event.ctrlKey || event.metaKey
    if (mention && choices.length && !popup) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        spend()
        lit.step(event.key)
        return
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        spend()
        if (lit.row) pick(lit.row)
        return
      }
      if (event.key === 'Escape') {
        spend()
        mention = null
        return
      }
    }
    if (popup) return
    const caret = editor.state.selection.main.head
    if (event.key === 'Enter') {
      const does = enterDoes(editor.state.sliceDoc(0, caret), { shift: event.shiftKey, mod, soft: viewport.softKeys })
      if (does === 'editor') return
      spend()
      if (does === 'line') insert('\n')
      else void send()
      return
    }
    if (event.key === 'ArrowUp' && empty && !quoted && !parent) {
      const last = page.lastOwn()
      if (last) {
        spend()
        page.doing = { t: 'edit', id: last.id, replies: false }
      }
      return
    }
    if (event.key === 'Escape') {
      spend()
      if (rewriting) page.stopRewriting(rewriting.held)
      else if (doing ?? page.editing) page.doing = null
      else onescape?.()
      return
    }
    if (mod && !event.shiftKey && event.key.toLowerCase() === 'z' && empty && !rewriting) {
      spend()
      page.unsend(parent)
      return
    }
    if (event.key === 'Tab' && !event.shiftKey && empty && onrows) {
      spend()
      onrows()
      return
    }
    if (chatsHost().pressed('chat.record', event)) {
      spend()
      recording = true
    }
  }
  function onPaste(event: ClipboardEvent) {
    const files = [...(event.clipboardData?.files ?? [])]
    const long = files.length ? null : asFile(event.clipboardData?.getData('text/plain') ?? '', 'Text')
    if (!files.length && !long) return
    event.preventDefault()
    event.stopPropagation()
    void attachments.add(long ? [long] : files)
  }
  const schedulable = () => fresh && attachments.ready && (!!text().trim() || attachments.list.length > 0)
  function attach(event: MouseEvent) {
    const draft = draftKey
    menu.show('chat', event, [
      {
        label: 'Upload a file',
        icon: Paperclip,
        run: () => void chooseFiles({ multiple: true }).then((files) => attachments.add(files, draft)),
      },
      ...(parent
        ? []
        : [
            { label: 'Create poll', icon: ChartColumn, run: () => (page.polling = true) },
            {
              label: 'Schedule message',
              icon: Clock,
              disabled: !schedulable(),
              run: () => undefined,
              more: () => Promise.resolve(whenRows(page, scheduleAt)),
            },
          ]),
    ])
  }
  function scheduleAt(sendAt: number) {
    void once(async () => {
      if (schedulable()) await page.post(text(), { sendAt, files: attachments.files, from: place })
    })
  }
  function later(event: MouseEvent) {
    if (schedulable()) menu.show('chat', event, whenRows(page, scheduleAt), { title: 'Schedule message' })
  }
  const typing = $derived(page.view.presence.typing.filter((one) => one.who !== page.me && one.parent === parent))
  const waiting = $derived(parent ? [] : page.view.scheduled)
</script>

<div class="composer" onkeydowncapture={onKey} onpastecapture={onPaste}>
  {#if mention && choices.length}
    <MentionMenu {page} {choices} lit={lit.at} onpick={pick} />
  {/if}

  {#snippet about(glyph: 'quote' | 'clock', title: string, words: string, cancel: () => void)}
    <div class="aside" transition:fade={{ duration: dur(100) }}>
      <Glyph name={glyph} />
      <span class="aside-words orden-one-line"><strong>{title}</strong> {words}</span>
      <button type="button" class="orden-glyph" aria-label="Cancel" onclick={cancel}><Glyph name="close" /></button>
    </div>
  {/snippet}
  {#if quoted}
    {@render about('quote', page.nameOf(quoted.author), quoted.body.split('\n')[0] ?? '', () => (page.doing = null))}
  {:else if rewriting}
    {@const { held } = rewriting}
    {@render about('clock', 'Editing scheduled message', laterTime(held.sendAt), () => page.stopRewriting(held))}
  {/if}

  {#if dropped && !parent}
    <NoteReach {page} path={dropped} />
  {/if}

  {#if attachments.list.length}
    <div class="chips">
      {#each attachments.list as one (one.id)}
        <span
          class="chip"
          class:failed={one.failed}
          class:busy={!one.ref && !one.failed}
          in:scale={{ start: 0.85, duration: dur(150) }}
        >
          {#if one.ref && one.type.startsWith('image/')}
            <img src={fileUrl(page.id, one.ref.preview ?? one.ref.hash)} alt="" draggable="false" />
          {:else}
            <Glyph name={one.type.startsWith('audio/') ? 'mic' : 'file'} />
          {/if}
          <span class="chip-name orden-one-line">{one.name}</span>
          <button
            type="button"
            class="chip-off orden-glyph"
            aria-label="Remove"
            onclick={() => attachments.remove(one.id)}><Glyph name="close" /></button
          >
        </span>
      {/each}
    </div>
  {/if}

  <div class="box orden-field">
    {#if recording}
      <Recorder
        who={page.account}
        draft={draftKey}
        onsend={spoken(page, parent)}
        ondone={() => ((recording = false), focus())}
      />
    {:else}
      <button
        type="button"
        class="tool orden-glyph"
        aria-label="Add"
        aria-haspopup="menu"
        use:tip={() => 'Add'}
        onclick={attach}><Glyph name="attach" /></button
      >
      <div class="field">
        {#if !editor}
          <div
            class="first"
            contenteditable="plaintext-only"
            enterkeyhint="enter"
            role="textbox"
            aria-label={parent ? 'Reply' : 'Message'}
            tabindex="0"
            bind:this={first}
            bind:textContent={firstWords}
            onfocus={() => void begin()}
            oncompositionstart={composing}
            oncompositionend={() => endComposing?.()}
            oninput={() => written((first?.textContent ?? '').replace(/\n$/, ''))}
          ></div>
        {/if}
        <div class="editor" bind:this={host} {@attach seat}></div>
        {#if empty}
          <span class="placeholder orden-one-line" aria-hidden="true"
            >{parent ? 'Reply' : page.entry?.name ? `Message ${page.entry.name}` : ''}</span
          >
        {/if}
      </div>
      <button
        type="button"
        class="tool orden-glyph"
        aria-label="Emoji"
        use:tip={() => 'Emoji'}
        onclick={(event) => (page.picking = { at: boxOf(event.currentTarget), pick: insert })}
        ><Glyph name="smile" /></button
      >
      {#if empty && !attachments.list.length && !quoted && !rewriting}
        <button
          type="button"
          class="tool orden-glyph"
          aria-label="Voice message"
          {@attach chatsHost().keyTip('Voice message', 'chat.record')}
          onclick={() => (recording = true)}
          in:scale={{ start: 0.7, duration: dur(130) }}><Glyph name="mic" /></button
        >
      {:else}
        <button
          type="button"
          class="send orden-button"
          aria-label={rewriting ? 'Save' : 'Send'}
          disabled={!attachments.ready}
          use:tip={() => (rewriting ? 'Save' : fresh ? 'Send, right-click to schedule' : 'Send')}
          onpointerdown={keepFocus}
          onmousedown={keepFocus}
          onclick={() => void send()}
          oncontextmenu={(event) => {
            if (!fresh) return
            event.preventDefault()
            later(event)
          }}
          use:longPress={later}
          in:scale={{ start: 0.7, duration: dur(130) }}><Glyph name="send" /></button
        >
      {/if}
    {/if}
  </div>

  <div class="foot">
    {#if waiting.length}
      <button
        type="button"
        class="waiting orden-text is-link"
        aria-label="Scheduled"
        onclick={(event) => menu.show('chat', event, scheduledRows(page, focus), { title: 'Scheduled' })}
      >
        <Glyph name="clock" />
        {localNumber(waiting.length)}
      </button>
    {/if}
    {#if parent}
      <button
        type="button"
        class="orden-press also"
        role="switch"
        aria-checked={alsoToChat}
        onclick={() => (alsoToChat = !alsoToChat)}
      >
        <span class="tick" class:on={alsoToChat} aria-hidden="true"></span>
        Also send to {page.entry?.name ?? ''}
      </button>
    {/if}
    {#if typing.length}
      <span class="typing" aria-label={typing.map((one) => page.nameOf(one.who)).join(', ')}>
        {#each typing.slice(0, 3) as one (one.who)}
          <Avatar face={page.faceOf(one.who)} size={16} />
        {/each}
        <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
      </span>
    {/if}
  </div>
</div>

<style>
  .composer {
    position: relative;
    flex: none;
    padding: 0 var(--space-4) 0;
  }
  .box {
    --composer-tool: 32px;
    --composer-line: 20px;
    align-items: flex-end;
    gap: var(--space-1);
    min-height: 42px;
    padding: var(--space-1);
  }
  :global([data-touch]) .box {
    --composer-tool: var(--touch-target);
    --composer-line: 24px;
  }
  .field {
    position: relative;
    flex: 1;
    min-width: 0;
  }
  .first {
    max-height: 33vh;
    overflow-y: auto;
    padding: calc((var(--composer-tool) - var(--composer-line)) / 2) var(--space-1);
    outline: none;
    font-family: var(--font-ui);
    font-size: var(--text-row);
    line-height: var(--composer-line);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .editor :global(.cm-editor) {
    height: auto;
    max-height: 33vh;
    background: none;
    font-size: var(--text-row);
  }
  .editor :global(.cm-editor.cm-focused) {
    outline: none;
  }
  .editor :global(.cm-scroller) {
    overflow-y: auto;
    font-family: var(--font-ui);
    line-height: var(--composer-line);
  }
  .editor :global(.cm-content:is(#write, .orden-write)) {
    --table-edge: 0px;
    padding: calc((var(--composer-tool) - var(--composer-line)) / 2) 0;
    min-height: 0;
    font-family: var(--font-ui);
    font-size: var(--text-row);
    line-height: var(--composer-line);
  }
  .editor :global(.cm-line) {
    padding: 0 var(--space-1);
  }
  .editor :global(.cm-activeLine) {
    background: none;
  }
  .placeholder {
    position: absolute;
    top: calc((var(--composer-tool) - var(--composer-line)) / 2);
    right: var(--space-1);
    left: var(--space-1);
    color: var(--muted);
    pointer-events: none;
    font-size: var(--text-row);
    line-height: var(--composer-line);
  }
  .tool,
  .send {
    width: var(--composer-tool);
    height: var(--composer-tool);
    min-height: 0;
  }
  :global([data-touch]) .also,
  :global([data-touch]) .waiting {
    min-height: var(--touch-target);
  }
  .tool {
    --glyph-size: 18px;
  }
  .send {
    --glyph-size: 16px;
    padding: 0;
  }
  .aside {
    --glyph-size: 14px;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-1);
    padding: 0 0 0 var(--space-3);
    border-inline-start: 2px solid var(--accent);
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .aside-words {
    flex: 1;
    min-width: 0;
  }
  .aside strong {
    color: var(--text-strong);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin-bottom: var(--space-1);
  }
  .chip {
    --glyph-size: 16px;
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    max-width: 220px;
    height: 40px;
    padding: var(--space-1) var(--space-1) var(--space-1) var(--space-1);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface-2);
    font-size: var(--text-sm);
  }
  .chip img {
    width: 32px;
    height: 32px;
    border-radius: var(--radius-sm);
    object-fit: cover;
  }
  .chip.busy img,
  .chip.busy .chip-name {
    opacity: 0.6;
    animation: ghost 1.4s var(--ease-in-out) infinite;
  }
  @keyframes ghost {
    50% {
      opacity: 0.35;
    }
  }
  .chip.failed {
    border-color: var(--danger);
  }
  .chip-name {
    min-width: 0;
  }
  .chip-off {
    --glyph-size: 12px;
    width: 20px;
    height: 20px;
  }
  .foot {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 22px;
    padding: var(--space-half) var(--space-1);
    color: var(--muted);
    font-size: var(--text-xs);
  }
  .waiting,
  .also {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  .also {
    padding: 0;
    border: none;
    background: none;
    color: inherit;
    font: inherit;
  }
  .waiting {
    --glyph-size: 12px;
    gap: var(--space-1);
    color: inherit;
    font-variant-numeric: tabular-nums;
  }
  .tick {
    width: 12px;
    height: 12px;
    border: 1px solid var(--line-strong);
    border-radius: 3px;
    transition: background var(--dur-fast) var(--ease-out);
  }
  .tick.on {
    border-color: var(--accent);
    background: var(--accent);
  }
  .typing {
    display: inline-flex;
    align-items: center;
    gap: var(--space-half);
    margin-inline-start: auto;
  }
  .dots {
    display: inline-flex;
    gap: var(--space-half);
    margin-inline-start: var(--space-1);
  }
  .dots i {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--muted);
    animation: bounce 1.2s var(--ease-in-out) infinite;
  }
  .dots i:nth-child(2) {
    animation-delay: 0.15s;
  }
  .dots i:nth-child(3) {
    animation-delay: 0.3s;
  }
  @keyframes bounce {
    30% {
      transform: translateY(-3px);
      opacity: 1;
    }
    0%,
    60%,
    100% {
      opacity: 0.4;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .dots i,
    .chip.busy img,
    .chip.busy .chip-name {
      animation: none;
    }
  }
</style>
