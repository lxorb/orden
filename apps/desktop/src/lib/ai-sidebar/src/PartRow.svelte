<script lang="ts">
  import { showLarge } from '@orden/contracts'
  import { region, slide, insideSpace } from '../../platform/src/api'
  import { workspace } from '../../workspace/src/api'
  import type { Part } from '../../ai-providers/src/api'
  import Waiting from './review/Waiting.svelte'
  import { latestAsked } from './review/asked-keys'
  import { chat, outsideTool, seconds, verbOf as bareName } from './chat-parts'
  import { eased } from './motion'
  import Spawned from './Spawned.svelte'
  import StepLine from './StepLine.svelte'
  import { answerIn, helperOf, objectOf, verbOf } from './verbs'
  import { Attached } from '../../chat-kit/src/api'
  import { pictureSrc } from './enlarge'

  type Row = Extract<Part, { kind: 'thinking' | 'tool' }>
  const { part, live = false }: { part: Row; live?: boolean } = $props()
  let opened = $state(false)
  const open = $derived(opened || chat.unfolded)
  const tool = $derived(part.kind === 'tool' ? part : null)
  const outside = $derived(tool && outsideTool(tool.verb))
  const verb = $derived(tool ? (outside?.tool ?? verbOf(tool.verb) ?? bareName(tool.verb)) : 'Thought')
  const object = $derived(part.kind === 'tool' ? objectOf(part.args) : part.ms ? seconds(part.ms, region()) : '')
  const going = $derived(live && (part.kind === 'tool' ? part.state === 'running' : !part.ms))
  const helper = $derived(tool && helperOf(tool))
  const command = $derived(!!tool && verbOf(tool.verb) === 'Ran')
  const detail = $derived.by(() => {
    if (part.kind === 'thinking') return part.text.trim()
    const said = part.result?.text.trim() ?? ''
    if (command) return said ? `$ ${object}\n${said}` : `$ ${object}`
    if (verb === 'Asked' && said) return answerIn(part.args, said)
    const args = JSON.stringify(part.args ?? {}, null, 2)
    return said ? `${args}\n\n${said}` : args
  })
  const shots = $derived((tool?.result?.images ?? []).map((one) => ({ label: 'Picture', src: pictureSrc(one) })))
  async function press() {
    const change = tool?.change
    const root = chat.root
    if (change && root) await workspace.open(insideSpace(root, change.path))
    else opened = !opened
  }
</script>

<div class="row">
  <StepLine
    {verb}
    {object}
    server={outside?.server}
    {open}
    {going}
    failed={tool?.state === 'error'}
    code={command}
    change={tool?.change}
    onpress={() => void press()}
  />
  {#if tool?.state === 'asking' && tool.result?.approval}
    <div class="approval">
      <Waiting part={tool} thread={chat.thread} keyed={tool.result.approval === latestAsked(chat.turns)} />
    </div>
  {/if}
  {#if helper && (open || going)}
    <Spawned threads={[helper]} />
  {/if}
  {#if open && shots.length}
    <div class="shots" transition:slide={eased()}>
      <Attached items={shots} onopen={showLarge} />
    </div>
  {/if}
  {#if open && detail}
    <pre class="detail" class:said={command} transition:slide={eased()}>{detail}</pre>
  {/if}
</div>

<style>
  .row {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .approval,
  .shots {
    margin: 4px 0 2px 13px;
  }
  .detail {
    margin: 4px 0 2px 13px;
    padding: var(--space-2);
    max-height: 16rem;
    overflow: auto;
    border-radius: var(--radius-sm);
    background: var(--ink-wash);
    color: var(--muted-strong);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .detail.said {
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--text);
  }
</style>
