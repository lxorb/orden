<script lang="ts">
  import FileDown from 'lucide/dist/esm/icons/file-down.mjs'
  import GitBranch from 'lucide/dist/esm/icons/git-branch.mjs'
  import RotateCw from 'lucide/dist/esm/icons/rotate-cw.mjs'
  import Sparkles from 'lucide/dist/esm/icons/sparkles.mjs'
  import { SvelteSet } from 'svelte/reactivity'
  import { type EditorView, later, typedOver } from '@orden/editor'
  import { dollarMaths } from '@orden/markdown/streamed'
  import { shownPath } from '@orden/markdown/shown'
  import { cubicOut } from 'svelte/easing'
  import AnswerText from './AnswerText.svelte'
  import { chat, citedIn, lasted, linkedAnswer, type Source } from './chat-parts'
  import { ai, type Part, type Turn } from '../../ai-providers/src/api'
  import { Copied, when } from '../../ui-controls/src/api'
  import { region, dur, fly, slide, insideSpace, withinSpace } from '../../platform/src/api'
  import { DIVIDER, menu, type MenuEntry, viewport } from '../../ui-kit/src/api'
  import { howFor, tabAsk, workspace } from '../../workspace/src/api'
  import { views } from '../../panes/src/api'
  import { settingsWindow } from '@orden/contracts'
  import Explored from './Explored.svelte'
  import PartRow from './PartRow.svelte'
  import { COPY, DONE, INSERT } from './paths'
  import Spawned from './Spawned.svelte'
  import StepLine from './StepLine.svelte'
  import { type Block, blocksOf, foldOf } from './steps'
  import TaskRows from './TaskRows.svelte'
  import Tool from './Tool.svelte'
  import { keepsSize } from './kept-size'

  interface Props {
    turn: Turn
    sources: Source[]
    last: boolean
    live: boolean
    ongoto?: ((line: number) => void) | undefined
  }
  const { turn, sources, last, live, ongoto }: Props = $props()
  const words = $derived(turn.parts.flatMap((part) => (part.kind === 'text' ? [part.text] : [])).join(''))
  type Notice = Extract<Part, { kind: 'notice' }>
  const blocks = $derived(blocksOf(turn.parts))
  const fold = $derived(foldOf(blocks, live))
  let working = $state(false)
  const showWork = $derived(working || chat.unfolded)
  const worked = $derived(turn.took ? `Worked for ${lasted(turn.took, region())}` : 'Worked')
  const pictures = new SvelteSet<string>()
  const cited = $derived.by(() => {
    const out: Source[] = []
    for (const n of citedIn(words, sources.length)) {
      const one = sources[n - 1]
      if (one && !out.some((other) => other.path === one.path)) out.push(one)
    }
    return out
  })
  async function openAt(source: Source, press: MouseEvent) {
    const root = chat.root
    if (!root) return
    const ask = tabAsk(press)
    if (viewport.drawer) workspace.closePanel('right')
    await workspace.open(insideSpace(root, source.path), howFor(ask))
    if (ask !== 'behind') ongoto?.(source.line)
  }
  function cite(number: number, event: MouseEvent) {
    const source = sources[number - 1]
    if (source) void openAt(source, event)
  }
  const spelled = $derived(dollarMaths(words))
  const asNote = $derived(linkedAnswer(spelled, sources))
  const view = $derived<EditorView | undefined>(views.of(workspace.panes.focusedId))
  function inserted(): string {
    const root = chat.root
    const into = workspace.active?.path ?? null
    const here = root !== null && into !== null && withinSpace(root, into) !== null
    return here ? asNote : linkedAnswer(spelled, sources, (one) => one.name)
  }
  function insert() {
    if (!view || view.state.readOnly) return
    later(view, undefined, true)((state) => typedOver(state, inserted(), 'input.paste'))
  }
  const saveAsNote = () => chat.noteFrom(asNote)
  const copied = new Copied()
  function againMenu(event: MouseEvent) {
    const provider = chat.provider
    if (!provider) return
    const listed = chat.models[provider.id] ?? []
    const rows: MenuEntry[] = listed.map((one) => ({
      label: one.name,
      icon: Sparkles,
      checked: one.id === chat.head?.model,
      run: () => chat.retry({ provider: provider.id, id: one.id }),
    }))
    menu.show(event, [{ label: 'Ask again', icon: RotateCw, run: () => chat.retry() }, DIVIDER, ...rows], {
      title: 'Ask again',
    })
  }
  function moreMenu(event: MouseEvent) {
    menu.show(event, [
      ...(answered ? [{ label: 'Save as a note', icon: FileDown, run: () => void saveAsNote() }] : []),
      { label: 'Branch', icon: GitBranch, run: () => chat.branch(undefined, turn.id) },
    ])
  }
  const NOTICE_WORDS: Partial<Record<Notice['code'], string>> = {
    compacted: 'Compacted',
    steps: 'Step limit',
    max_tokens: 'Length limit',
    stopped: 'Stopped',
    no_tools: 'Without tools',
    tasks: '',
  }
  function noticeOf({ code, text }: Notice): string {
    if (code === 'refusal') return text ? `Declined: ${text}` : 'Declined'
    return NOTICE_WORDS[code] ?? text
  }
  const failed = $derived(turn.parts.some((part) => part.kind === 'notice' && part.code === 'error'))
  const answered = $derived(!!words.trim())
  const reset = $derived(chat.head ? chat.resets[chat.head.id] : undefined)
  const others = $derived(ai.providers.filter((one) => one.id !== chat.provider?.id))
</script>

{#snippet one(block: Block)}
  {#if block.kind === 'words'}
    <AnswerText
      text={block.text}
      live={live && block.at === blocks.at(-1)?.at}
      root={chat.root}
      {pictures}
      citable={sources.length}
      oncite={cite}
    />
  {:else if block.kind === 'notice' && block.notice.code === 'tasks'}
    <TaskRows said={block.notice.text} />
  {:else if block.kind === 'notice'}
    <p
      class="notice"
      class:wrong={block.notice.code === 'error'}
      class:model={block.notice.code === 'model'}
      class:said={block.notice.code === 'command'}
      in:fly={{ y: 8, duration: dur(150), easing: cubicOut }}
    >
      {noticeOf(block.notice)}
      {#if block.notice.code === 'error' && last && !live}
        <button class="link" onclick={() => chat.retry()}>Ask again</button>
        {#if reset?.waiting}
          Continues at {when(reset.until, 'medium')}
          <button class="link" onclick={() => chat.waitForReset(false)}>Cancel</button>
        {:else if reset}
          <button class="link" onclick={() => chat.waitForReset(true)}> Continue when the limit resets </button>
        {/if}
        {#if reset}
          {#each others as one (one.id)}
            <button class="link" onclick={() => chat.retryWith(one.id)}>Ask {one.name}</button>
          {:else}
            <button class="link" onclick={() => settingsWindow().show('ai')}>Add a provider</button>
          {/each}
        {/if}
      {/if}
    </p>
    {#if block.notice.threads?.length}
      <Spawned threads={block.notice.threads} />
    {/if}
  {:else if block.kind === 'explored'}
    <div in:fly={{ y: 8, duration: dur(150), easing: cubicOut }}>
      <Explored rows={block.rows} {live} />
    </div>
  {:else}
    <div in:fly={{ y: 8, duration: dur(150), easing: cubicOut }}>
      <PartRow part={block.row} {live} />
    </div>
  {/if}
{/snippet}

<div class="answer" class:last {@attach keepsSize}>
  {#each fold.before as block (block.at)}
    {@render one(block)}
  {/each}
  {#if fold.work.length}
    <div class="worked">
      <StepLine verb={worked} open={showWork} onpress={() => (working = !working)} />
    </div>
    {#if showWork}
      <div class="work" transition:slide={{ duration: dur(150), easing: cubicOut }}>
        {#each fold.work as block (block.at)}
          {@render one(block)}
        {/each}
      </div>
    {/if}
  {/if}
  {#each fold.after as block (block.at)}
    {@render one(block)}
  {/each}
  {#if cited.length}
    <div class="sources">
      {#each cited as one (one.path)}
        <button class="source" title={shownPath(one.path)} onclick={(event) => void openAt(one, event)}
          >{one.name}</button
        >
      {/each}
    </div>
  {/if}
  {#if !live && (answered || (last && !failed))}
    <div class="acts">
      {#if answered}
        <Tool label="Copy" path={copied.what ? DONE : COPY} onpress={() => void copied.copy(asNote, true)} />
        <Tool label="Insert at the caret" path={INSERT} disabled={!view || view.state.readOnly} onpress={insert} />
      {/if}
      {#if last && ai.providers.length && !chat.answeredElsewhere}
        <Tool label="Ask again" path="M10.6 6.5a4.1 4.1 0 1 1-1.2-2.9M10.6 2v2.6H8" menu onpress={againMenu} />
      {/if}
      <Tool label="More" path="M3 6.5h.01M6.5 6.5h.01M10 6.5h.01" menu dots onpress={moreMenu} />
    </div>
  {/if}
</div>

<style>
  .answer {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
    contain-intrinsic-block-size: auto 200px;
  }
  :global([data-skips-unseen]) .answer:global(.kept-size) {
    content-visibility: auto;
    flex-shrink: 0;
    padding-inline: var(--space-2);
    margin-inline: calc(var(--space-2) * -1);
  }
  .worked {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .worked::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--line);
  }
  .work {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .notice {
    margin: 0;
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }
  .notice.model {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .notice.model::before,
  .notice.model::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--line);
  }
  .notice.said {
    color: var(--muted-strong);
    white-space: pre-wrap;
  }
  .notice.wrong {
    color: var(--danger);
  }
  .sources,
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .source {
    max-width: 100%;
    padding: 1px var(--space-2);
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--ink-wash);
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: default;
    transition:
      border-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .source:hover {
      border-color: var(--accent);
      color: var(--accent);
    }
  }
  .acts {
    gap: 0;
    margin-inline-start: -6px;
    opacity: 0;
    transition: opacity var(--dur-fast) var(--ease-out);
  }
  .answer:hover .acts,
  .acts:focus-within,
  :global([data-touch]) .acts {
    opacity: 1;
  }
  .link {
    padding: 0;
    margin-inline-start: var(--space-1);
    border: 0;
    background: none;
    color: var(--accent);
    font: inherit;
    cursor: default;
  }
  @media (hover: hover) {
    .link:hover {
      text-decoration: underline;
    }
  }
</style>
