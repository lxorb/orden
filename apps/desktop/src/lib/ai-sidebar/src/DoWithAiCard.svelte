<script lang="ts">
  import { Select, Setting, SwitchSetting, TextSetting } from '../../ui-controls/src/api'
  import { type Mode, MODES, modeWord } from '../../ai-providers/src/api'
  import { DEFAULT_ASK, rememberTaskAsk, rememberTaskMode, rememberTaskUses } from './chat-parts'
  import { TASK_TOOLS, type TaskTool, taskAsk, taskMode, taskUses } from './chat-parts'

  let tasked = $state(taskMode())
  const taskTools = $state(Object.fromEntries(TASK_TOOLS.map((one) => [one, taskUses(one)])))
  let taskWords = $state(taskAsk())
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
  function turnTaskTool(tool: TaskTool): void {
    const on = !taskTools[tool]
    taskTools[tool] = on
    rememberTaskUses(tool, on)
  }
</script>

<div class="card">
  <Setting label="Do with AI" hint="Whether a task done with AI asks before each change or makes them on its own.">
    <div class="orden-setting-value">
      <Select
        value={tasked}
        options={MODES.filter((one) => one !== 'plan').map((one) => ({
          value: one,
          label: modeWord(one),
        }))}
        onchange={(value: string) => rememberTaskMode((tasked = value as Mode))}
        label="Do with AI"
        plain
      />
    </div>
  </Setting>
  <TextSetting
    label="Instructions"
    hint="What a task done with AI is asked to do. It still ticks the task when done, or asks in a comment."
    rows={3}
    value={taskWords}
    placeholder={DEFAULT_ASK}
    ontext={(text: string) => rememberTaskAsk((taskWords = text))}
  />
</div>

<h3>Permissions</h3>
<div class="card" data-permissions>
  {#each TASK_TOOLS as tool (tool)}
    {@const words = TOOL_WORDS[tool]}
    <SwitchSetting label={words.label} hint={words.hint} on={taskTools[tool]} onchange={() => turnTaskTool(tool)} />
  {/each}
</div>

<style>
  [data-permissions] > :global(.pressable) {
    cursor: pointer;
  }
</style>
