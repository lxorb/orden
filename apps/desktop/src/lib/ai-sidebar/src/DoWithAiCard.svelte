<script lang="ts">
  import { Hint, Select, Switch, TextSetting } from '../../ui-controls/src/api'
  import { MODES, modeIn, modeWord } from '../../ai-providers/src/api'
  import { DEFAULT_ASK, rememberTask, TASK_TOOLS, type TaskTool, taskPrefs } from './chat-parts'

  let task = $state.raw(taskPrefs())
  function change(part: Partial<typeof task>): void {
    task = { ...task, ...part }
    rememberTask(task)
  }
  const TOOL_WORDS: Record<TaskTool, { label: string; hint: string }> = {
    browser: {
      label: 'Use the browser',
      hint: 'Lets a task done with AI open web pages and act on them.',
    },
    notes: {
      label: 'Look through notes',
      hint: 'Lets a task done with AI search and read your other notes, beside its own.',
    },
    edits: {
      label: 'Change other notes',
      hint: 'Lets a task done with AI write, move and delete notes other than the task.',
    },
  }
  function turn(tool: TaskTool): void {
    const off = task.off.filter((one) => one !== tool)
    change({ off: off.length < task.off.length ? off : [...off, tool] })
  }
</script>

{#snippet hinted(label: string, text: string)}
  <span class="name"><span class="orden-named">{label}<Hint {text} /></span></span>
{/snippet}

<div class="card">
  <div class="orden-setting setting">
    {@render hinted('Do with AI', 'Whether a task done with AI asks before each change or makes them on its own.')}
    <div class="orden-setting-value">
      <Select
        value={task.mode}
        options={MODES.filter((one) => one !== 'plan').map((one) => ({
          value: one,
          label: modeWord(one),
        }))}
        onchange={(value: string) => change({ mode: modeIn(value) ?? task.mode })}
        label="Do with AI"
        plain
      />
    </div>
  </div>
  <TextSetting
    label="Instructions"
    hint="What a task done with AI is asked to do. It still ticks the task when done, or asks in a comment."
    rows={3}
    value={task.ask}
    placeholder={DEFAULT_ASK}
    ontext={(ask: string) => change({ ask })}
  />
</div>

<h3>Permissions</h3>
<div class="card" data-permissions>
  {#each TASK_TOOLS as tool (tool)}
    {@const words = TOOL_WORDS[tool]}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="orden-setting setting pressable" onclick={() => turn(tool)}>
      {@render hinted(words.label, words.hint)}
      <Switch on={!task.off.includes(tool)} label={words.label} onchange={() => turn(tool)} />
    </div>
  {/each}
</div>

<style>
  .pressable {
    cursor: pointer;
  }
</style>
