<script lang="ts">
  import FileDown from 'lucide/dist/esm/icons/file-down.mjs'
  import GitBranch from 'lucide/dist/esm/icons/git-branch.mjs'
  import RotateCw from 'lucide/dist/esm/icons/rotate-cw.mjs'
  import Sparkles from 'lucide/dist/esm/icons/sparkles.mjs'
  import TextCursorInput from 'lucide/dist/esm/icons/text-cursor-input.mjs'
  import { SvelteSet } from 'svelte/reactivity'
  import { byAi, type EditorView, later, typedOver } from '@orden/editor'
  import { dollarMaths } from '@orden/markdown/streamed'
  import { shownPath } from '@orden/markdown/shown'
  import AnswerText from './AnswerText.svelte'
  import { chat, citedIn, lasted, linkedAnswer, noticeWords, type Placed, type Source } from './chat-parts'
  import { ai, type Part, type Turn } from '../../ai-providers/src/api'
  import Acts from './Acts.svelte'
  import { type Act, copies, hasSaidMenu } from './said-menu'
  import { when } from '../../ui-controls/src/api'
  import { region, fly, slide, insideSpace, withinSpace } from '../../platform/src/api'
  import { DIVIDER, viewport } from '../../ui-kit/src/api'
  import { howFor, tabAsk, workspace } from '../../workspace/src/api'
  import { views } from '../../panes/src/api'
  import { settingsWindow } from '@orden/contracts'
  import Explored from './Explored.svelte'
  import Limits from './Limits.svelte'
  import PartRow from './PartRow.svelte'
  import { eased, rise } from './motion'
  import { INSERT } from './paths'
  import Spawned from './Spawned.svelte'
  import StepLine from './StepLine.svelte'
  import { type Block, blocksOf, foldOf } from './steps'
  import TaskRows from './TaskRows.svelte'
  import { keepsSize } from './kept-size'

  interface Props {
    turn: Turn
    sources: Source[]
    last: boolean
    live: boolean
    asks?: readonly Placed[]
  }
  const { turn, sources, last, live, asks = [] }: Props = $props()
  const words = $derived(turn.parts.flatMap((part) => (part.kind === 'text' ? [part.text] : [])).join(''))
  const isAsked = (part: Part) => asks.some((one) => one.part === part)
  const blocks = $derived(blocksOf(turn.parts, isAsked))
  const fold = $derived(foldOf(blocks, live))
  let working = $state(false)
  const showWork = $derived(working || chat.unfolded || fold.work.some((one) => one.kind === 'row' && isAsked(one.row)))
  const worked = $derived(turn.took ? `Worked for ${lasted(turn.took, region())}` : 'Worked')
  const pictures = new SvelteSet<string>()
  const cited = $derived(
    citedIn(words, sources.length)
      .flatMap((n) => sources[n - 1] ?? [])
      .filter((one, at, all) => all.findIndex((other) => other.path === one.path) === at),
  )
  async function openAt(source: Source, press: MouseEvent) {
    const root = chat.root
    if (!root) return
    const ask = tabAsk(press)
    if (viewport.drawer) workspace.closePanel('right')
    const path = insideSpace(root, source.path)
    await workspace.open(path, howFor(ask))
    if (ask !== 'behind') workspace.goto = { path, line: source.line }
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
    const userEvent = byAi(chat.provider?.name ?? 'AI', 'input.paste')
    later(view, undefined, true)((state) => typedOver(state.selection.main, inserted(), userEvent))
  }
  function askAgain(): Act {
    const again = { label: 'Ask again', icon: RotateCw, run: () => chat.retry() }
    const { provider } = chat
    const models = (provider && chat.models[provider.id])?.map((one) => ({
      label: one.name,
      icon: Sparkles,
      checked: one.id === chat.head?.model,
      run: () => chat.retry({ provider: provider.id, id: one.id }),
    }))
    return { ...again, rows: [again, DIVIDER, ...(models ?? [])] }
  }
  const acts = $derived.by((): Act[] => {
    if (live) return answered ? [copies(() => asNote)] : []
    if (!answered && (!last || failed)) return []
    const asked = mayAskAgain && ai.providers.length ? [askAgain()] : []
    const branch = { label: 'Branch', icon: GitBranch, run: () => void chat.branch(undefined, turn.id) }
    if (!answered) return [...asked, branch]
    return [
      copies(() => asNote),
      {
        label: 'Insert at the caret',
        icon: TextCursorInput,
        path: INSERT,
        disabled: !view || view.state.readOnly,
        run: insert,
      },
      ...asked,
      { label: 'Save as a note', icon: FileDown, run: () => void chat.noteFrom(asNote) },
      branch,
    ]
  })
  const failed = $derived(turn.parts.some((part) => part.kind === 'notice' && part.code === 'error'))
  const answered = $derived(!!words.trim())
  const mayAskAgain = $derived(last && !!chat.head && !chat.answers(chat.head))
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
    {#if block.notice.limits}
      <div in:fly={rise()}><Limits windows={block.notice.limits} /></div>
    {/if}
    <p
      class="notice orden-quiet"
      hidden={!!block.notice.limits && !block.notice.text}
      class:wrong={block.notice.code === 'error'}
      class:model={block.notice.code === 'model'}
      class:said={block.notice.code === 'command'}
      in:fly={rise()}
    >
      {noticeWords(block.notice)}
      {#if block.notice.code === 'error' && mayAskAgain}
        <button class="orden-text is-link" onclick={() => chat.retry()}>Ask again</button>
        {#if reset?.waiting}
          Continues at {when(reset.until, 'medium')}
          <button class="orden-text is-link" onclick={() => chat.waitForReset(false)}>Cancel</button>
        {:else if reset}
          <button class="orden-text is-link" onclick={() => chat.waitForReset(true)}>
            Continue when the limit resets
          </button>
        {/if}
        {#if reset}
          {#each others as one (one.id)}
            <button class="orden-text is-link" onclick={() => chat.retryWith(one.id)}>Ask {one.name}</button>
          {:else}
            <button class="orden-text is-link" onclick={() => settingsWindow().show('ai')}>Add a provider</button>
          {/each}
        {/if}
      {/if}
    </p>
    {#if block.notice.threads?.length}
      <Spawned threads={block.notice.threads} />
    {/if}
  {:else if block.kind === 'explored'}
    <div in:fly={rise()}>
      <Explored rows={block.rows} {live} />
    </div>
  {:else}
    <div in:fly={rise()}>
      <PartRow part={block.row} {live} asks={asks.filter((one) => one.part === block.row)} />
    </div>
  {/if}
{/snippet}

<div class="answer" class:last {@attach keepsSize} {@attach hasSaidMenu(() => ({ acts, root: chat.root }))}>
  {#each fold.before as block (block.at)}
    {@render one(block)}
  {/each}
  {#if fold.work.length}
    <div class="worked">
      <StepLine verb={worked} open={showWork} onpress={() => (working = !working)} />
    </div>
    {#if showWork}
      <div class="work" transition:slide={eased()}>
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
        <button
          class="orden-press source is-link orden-one-line"
          title={shownPath(one.path)}
          onclick={(event) => void openAt(one, event)}>{one.name}</button
        >
      {/each}
    </div>
  {/if}
  {#if !live && acts.length}
    <div class="acts"><Acts {acts} /></div>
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
    color: var(--danger-word);
  }
  .sources,
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }
  .source {
    max-width: 100%;
    padding: 1px var(--space-2);
    border: 1px solid var(--line);
    border-radius: 999px;
    background: var(--ink-wash);
    color: var(--muted-strong);
    font-size: var(--text-xs);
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
  .notice .is-link {
    margin-inline-start: var(--space-1);
  }
</style>
