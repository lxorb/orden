<script lang="ts">
  import { untrack } from 'svelte'
  import {
    cleanLabel,
    PRIORITIES,
    PRIORITY_NAMES,
    type Priority,
    type Todo,
    type TodoChange,
  } from '../../tasks-model/src/api'
  import { DateField, Hint, Select, Switch } from '../../ui-controls/src/api'
  import { Cross } from '../../ui-kit/src/api'

  const {
    todo,
    knownLabels,
    onchange,
    onremove,
    onclose,
    onai,
    ontoggle,
    bare = false,
  }: {
    todo: Todo
    knownLabels: readonly string[]
    onchange: (patch: TodoChange) => Promise<string | null>
    onremove: () => void
    onclose: () => void
    onai?: () => void
    ontoggle?: (done: boolean) => void
    bare?: boolean
  } = $props()
  function held(node: HTMLElement) {
    if (ontoggle) node.focus({ preventScroll: true })
  }
  let title = $state('')
  let description = $state('')
  let repeat = $state('')
  let customizing = $state(false)
  let newLabel = $state('')
  let newSubtask = $state('')
  let refused = $state<string | null>(null)
  let seen = $state<string | null>(null)
  let titleFrom = ''
  let descriptionFrom = ''
  let repeatFrom = ''
  $effect(() => {
    const id = todo.id
    const nextTitle = todo.title
    const nextDescription = todo.description
    const nextRepeat = (todo.repeat ?? '').replace(/ when done$/, '')
    const fresh = seen !== id
    if (fresh) {
      seen = id
      refused = null
      customizing = false
    }
    untrack(() => {
      if (fresh || title === titleFrom) title = nextTitle
      if (fresh || description === descriptionFrom) description = nextDescription
      if (fresh || repeat === repeatFrom) repeat = nextRepeat
    })
    titleFrom = nextTitle
    descriptionFrom = nextDescription
    repeatFrom = nextRepeat
  })
  let labeling = $state(false)
  const suggestions = $derived(
    knownLabels
      .filter((one) => !todo.labels.includes(one) && one.toLowerCase().includes(newLabel.trim().toLowerCase()))
      .slice(0, 8),
  )
  const subtasksDone = $derived(todo.subtasks.filter((one) => one.done).length)
  async function change(patch: TodoChange) {
    refused = await onchange(patch)
  }
  function saveTitle() {
    const next = title.replace(/[\r\n]+/g, ' ').trim()
    title = next === '' ? todo.title : next
    if (next !== '' && next !== todo.title) void change({ title: next })
  }
  function titleKeys(event: KeyboardEvent & { currentTarget: HTMLElement }) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    event.currentTarget.blur()
  }
  function saveDescription() {
    if (description !== todo.description) void change({ description })
  }
  function addLabel(typed = newLabel) {
    const label = cleanLabel(typed)
    newLabel = ''
    if (label === '' || todo.labels.includes(label)) return
    void change((now) => ({ labels: [...now.labels, label] }))
  }
  function dropLabel(label: string) {
    void change((now) => ({ labels: now.labels.filter((one) => one !== label) }))
  }
  function addSubtask() {
    const text = newSubtask.trim()
    newSubtask = ''
    if (text === '') return
    const id = `s${crypto.randomUUID().replace(/-/g, '').slice(0, 11)}`
    void change((now) => ({ subtasks: [...now.subtasks, { id, title: text, done: false }] }))
  }
  function tickSubtask(id: string, done: boolean) {
    void change((now) => ({ subtasks: now.subtasks.map((one) => (one.id === id ? { ...one, done } : one)) }))
  }
  function dropSubtask(id: string) {
    void change((now) => ({ subtasks: now.subtasks.filter((one) => one.id !== id) }))
  }
  const given = (value: string): string | null => (value === '' ? null : value)
  function setWhen(key: 'start' | 'deadline', day: string, time: string) {
    const timeKey = `${key}Time` as const
    void change({
      ...(given(day) === todo[key] ? {} : { [key]: given(day) }),
      ...(given(time) === todo[timeKey] ? {} : { [timeKey]: given(time) }),
    })
  }
  const WHEN_DONE = ' when done'
  const EVERY = ['every day', 'every week', 'every month', 'every year']
  const CUSTOM = 'custom'
  const afterDone = $derived((todo.repeat ?? '').endsWith(WHEN_DONE))
  const rule = $derived((todo.repeat ?? '').slice(0, afterDone ? -WHEN_DONE.length : undefined))
  const choice = $derived(EVERY.includes(rule) ? rule : rule !== '' || customizing ? CUSTOM : '')
  function saveRepeat(next: string) {
    const text = next.trim()
    if (text !== (todo.repeat ?? '')) void change({ repeat: text === '' ? null : text })
  }
  function saveRule() {
    const text = repeat.trim()
    const counted = afterDone && text !== '' && !/ when done$|^every!/i.test(text)
    saveRepeat(counted ? text + WHEN_DONE : text)
  }
  function choose(next: string) {
    customizing = next === CUSTOM
    if (!customizing) saveRepeat(next === '' ? '' : next + (afterDone ? WHEN_DONE : ''))
  }
  function fitting(field: HTMLTextAreaElement, _words: string) {
    const fit = () => {
      field.style.height = 'auto'
      field.style.height = `${String(field.scrollHeight + 2)}px`
    }
    fit()
    field.addEventListener('input', fit)
    return { update: fit, destroy: () => field.removeEventListener('input', fit) }
  }
</script>

<div class="editor" class:listed={ontoggle !== undefined} data-todo-editor={todo.id}>
  <div class="head">
    {#if ontoggle}
      <input
        type="checkbox"
        class="orden-checkbox"
        aria-label="Done"
        checked={todo.done}
        onchange={(event) => ontoggle(event.currentTarget.checked)}
      />
    {/if}
    {#if bare}
      <textarea
        class="title whole orden-title-field"
        aria-label="Title"
        rows="1"
        enterkeyhint="done"
        bind:value={title}
        use:fitting={title}
        onblur={saveTitle}
        onkeydown={titleKeys}></textarea>
    {:else}
      <input
        class="title orden-title-field"
        type="text"
        aria-label="Title"
        bind:value={title}
        use:held
        onblur={saveTitle}
        onkeydown={titleKeys}
      />
      <button type="button" class="close orden-glyph" aria-label="Close" title="Close" onclick={onclose}>
        <Cross />
      </button>
    {/if}
  </div>

  <textarea
    class="description orden-title-field is-body"
    aria-label="Description"
    placeholder="Add a description"
    rows="2"
    bind:value={description}
    use:fitting={description}
    onblur={saveDescription}></textarea>

  <div class="fields" class:bare>
    <div class="field">
      <span class="name">Priority</span>
      <Select
        label="Priority"
        value={String(todo.priority)}
        options={PRIORITIES.map((priority) => ({ value: String(priority), label: PRIORITY_NAMES[priority] }))}
        onchange={(next: string) => void change({ priority: Number(next) as Priority })}
      />
    </div>
    <div class="field">
      <span class="name">Start date<Hint text="This todo is only shown once its start time has passed." snug /></span>
      {#key todo.id}
        <DateField
          label="Start date"
          value={todo.start ?? ''}
          time={todo.startTime ?? ''}
          fromToday
          onchange={(day: string, time: string) => setWhen('start', day, time)}
        />
      {/key}
    </div>
    <div class="field">
      <span class="name">Deadline</span>
      <DateField
        label="Deadline"
        value={todo.deadline ?? ''}
        time={todo.deadlineTime ?? ''}
        onchange={(day: string, time: string) => setWhen('deadline', day, time)}
      />
    </div>
    <div class="field wide">
      <span class="name">Repeat</span>
      <Select
        label="Repeat"
        value={choice}
        options={[
          { value: '', label: 'None' },
          ...EVERY.map((one) => ({ value: one, label: one.replace('every', 'Every') })),
          { value: CUSTOM, label: 'Custom' },
        ]}
        onchange={choose}
      />
      {#if choice === CUSTOM}
        <label class="rule">
          <span class="name">Rule</span>
          <input
            class="orden-field"
            type="text"
            placeholder="every 3 days, every month on the 1st"
            data-todo-rule
            bind:value={repeat}
            onblur={saveRule}
            onkeydown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              saveRule()
            }}
          />
        </label>
      {/if}
      {#if todo.repeat !== null}
        <span class="after">
          <Switch
            on={afterDone}
            label="Count from when it's done"
            onchange={(on: boolean) => saveRepeat(rule + (on ? WHEN_DONE : ''))}
          />
          Count from when it's done
        </span>
      {/if}
    </div>
  </div>

  <div class="group">
    <p class="orden-section">Labels</p>
    <div class="chips">
      {#each todo.labels as label (label)}
        <span class="chip">
          <span class="word">{label}</span>
          <button
            type="button"
            class="off"
            aria-label="Remove label {label}"
            title="Remove"
            onclick={() => dropLabel(label)}
          >
            <Cross small />
          </button>
        </span>
      {/each}
      <input
        class="new orden-title-field"
        type="text"
        placeholder="Add label"
        aria-label="Add label"
        bind:value={newLabel}
        onfocus={() => (labeling = true)}
        onblur={() => {
          labeling = false
          addLabel()
        }}
        onkeydown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            addLabel()
          }
        }}
      />
    </div>
    {#if labeling && suggestions.length}
      <div class="offered" role="group" aria-label="Known labels">
        {#each suggestions as label (label)}
          <button
            type="button"
            class="orden-chip is-quiet"
            onmousedown={(event) => event.preventDefault()}
            onclick={() => {
              newLabel = ''
              addLabel(label)
            }}>{label}</button
          >
        {/each}
      </div>
    {/if}
  </div>

  <div class="group">
    <p class="orden-section">
      Subtasks{#if todo.subtasks.length}<span>{subtasksDone}/{todo.subtasks.length}</span>{/if}
    </p>
    {#if todo.subtasks.length}
      <ul>
        {#each todo.subtasks as subtask (subtask.id)}
          <li class="subtask orden-row is-short" class:done={subtask.done}>
            <input
              type="checkbox"
              class="orden-checkbox"
              aria-label="Done"
              checked={subtask.done}
              onchange={(event) => tickSubtask(subtask.id, event.currentTarget.checked)}
            />
            <span class="words">{subtask.title}</span>
            <button
              type="button"
              class="off"
              aria-label="Remove subtask"
              title="Remove"
              onclick={() => dropSubtask(subtask.id)}
            >
              <Cross small />
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    <label class="adding orden-field">
      <svg class="orden-field-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" /></svg>
      <input
        type="text"
        placeholder="Add subtask"
        aria-label="Add subtask"
        bind:value={newSubtask}
        onkeydown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            addSubtask()
          }
        }}
      />
    </label>
  </div>

  {#if refused}
    <p class="refused" role="alert">{refused}</p>
  {/if}

  {#if !bare}
    <div class="foot">
      {#if __AI__ && onai && !todo.done}
        <button type="button" class="ai orden-chip" data-todo-ai onclick={onai}>Do with AI</button>
      {/if}
      <button type="button" class="danger orden-action is-danger" onclick={onremove}>Delete todo</button>
    </div>
  {/if}
</div>

<style>
  .editor {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--bg);
    box-shadow: var(--shadow-sm);
    font-family: var(--font-ui);
  }
  .listed {
    padding: var(--space-2) var(--row-pad);
    border-color: var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: none;
  }
  .head {
    display: flex;
    gap: var(--space-1);
    align-items: center;
    margin-inline-start: calc(-1px - var(--space-2));
  }
  .listed .head {
    gap: var(--space-2);
    margin-inline-start: 0;
  }
  .title {
    flex: 1;
    font-size: var(--text-base);
  }
  .listed .title {
    margin-inline-start: calc(-1px - var(--space-2));
    font-size: var(--text-row);
    font-weight: var(--weight-row);
  }
  .whole {
    overflow: hidden;
    resize: none;
    font-size: var(--text-head);
  }
  .close {
    width: var(--row-height-sm);
    height: var(--row-height-sm);
  }
  .close :global(.orden-cross) {
    width: var(--icon-md);
    height: var(--icon-md);
    stroke-width: 1.5;
  }
  .description {
    margin-inline-start: calc(-1px - var(--space-2));
    width: calc(100% + 2px + 2 * var(--space-2));
    min-height: 2.6em;
    overflow: hidden;
    font-size: var(--text-sm);
  }
  .fields {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3) var(--space-2);
  }
  .field {
    flex: 1 1 11rem;
  }
  .bare > .field {
    flex-basis: 100%;
  }
  .bare :global([aria-haspopup='listbox']) {
    min-height: var(--touch-row);
  }
  .field,
  .group {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .group {
    min-width: 0;
  }
  .wide {
    flex-basis: 100%;
  }
  .rule {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .after {
    display: inline-flex;
    gap: var(--space-2);
    align-items: center;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .name {
    color: var(--muted-strong);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }
  .group > .orden-section {
    margin: 0;
    padding-inline: 0;
  }
  .chips,
  .offered {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    align-items: center;
  }
  .chip {
    display: inline-flex;
    gap: 2px;
    align-items: center;
    padding: 2px 4px 2px var(--space-2);
    border: 1px solid var(--line-strong);
    border-radius: 99px;
    color: var(--text);
    font-size: var(--text-sm);
    animation: arrive var(--dur-base) var(--ease-spring);
  }
  .off {
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    padding: 0;
    border: none;
    border-radius: 99px;
    background: none;
    color: var(--muted);
    cursor: default;
    transition:
      color var(--dur-fast) var(--ease-out),
      opacity var(--dur-fast) var(--ease-out);
  }
  .off :global(.orden-cross) {
    width: 8px;
    height: 8px;
    stroke-width: 1.4;
  }
  @media (hover: hover) {
    .off:hover {
      color: var(--danger);
    }
  }
  .new {
    flex: 1 1 6rem;
    width: auto;
    font-size: var(--text-sm);
    font-weight: var(--weight-row);
  }
  ul {
    display: flex;
    flex-direction: column;
    margin: 0 calc(-1 * var(--row-pad));
    padding: 0;
    list-style: none;
  }
  .subtask {
    gap: var(--space-2);
  }
  :is(.subtask, .head) .orden-checkbox {
    margin: 0;
  }
  .words {
    flex: 1;
    min-width: 0;
    color: var(--text);
    overflow-wrap: anywhere;
    transition: color var(--dur-fast) var(--ease-out);
  }
  .subtask.done .words {
    color: var(--muted);
    text-decoration: line-through;
    text-decoration-color: var(--line-strong);
  }
  .subtask .off {
    opacity: 0;
  }
  .subtask:hover .off,
  .subtask .off:focus-visible,
  :global([data-touch]) .subtask .off {
    opacity: 1;
  }
  :global([data-touch])
    .editor
    :global(:is(button:not(.name *), select, textarea, input:not([type='checkbox'])):not(.is-value *)) {
    min-height: var(--touch-target);
  }
  :global([data-touch]) .editor :global(button:not(.name *)) {
    min-width: var(--touch-target);
  }
  :global([data-touch]) :is(.name, .after) {
    font-size: var(--text-sm);
  }
  :global([data-touch]) .field > .name {
    margin-block-start: var(--space-4);
  }
  :global([data-touch]) .description {
    font-size: var(--text-row);
  }
  :global([data-touch]) :is(.chip, .new) {
    font-size: var(--text-base);
  }
  :global([data-touch]) .chip {
    padding-block: 0;
  }
  :global([data-touch]) :is(.subtask, .head) .orden-checkbox {
    --box: var(--touch-mark);
    width: var(--touch-target);
    height: var(--touch-target);
    margin-inline-start: calc((var(--box) - var(--touch-target)) / 2);
    border: none;
    background: none;
    transform: none;
  }
  :global([data-touch]) :is(.subtask, .head) .orden-checkbox::before {
    content: '';
    position: absolute;
    inset: calc((var(--touch-target) - var(--box)) / 2);
    border: 1.5px solid var(--muted);
    border-radius: var(--radius-sm);
  }
  :global([data-touch]) :is(.subtask, .head) .orden-checkbox:checked::before {
    border-color: var(--accent);
    background: var(--accent);
  }
  :global([data-touch]) :is(.subtask, .head) .orden-checkbox:checked::after {
    inset-inline-start: calc(50% - var(--box) * 0.15);
    top: calc(50% - var(--box) * 0.36);
    width: calc(var(--box) * 0.3);
    height: calc(var(--box) * 0.55);
  }
  .refused {
    margin: 0;
    color: var(--danger);
    font-size: var(--text-sm);
  }
  .foot {
    display: flex;
    gap: var(--space-2);
    align-items: center;
    justify-content: flex-end;
  }
  .ai {
    margin-inline-end: auto;
  }
  .danger {
    width: auto;
  }
  @keyframes arrive {
    from {
      opacity: 0;
      transform: scale(0.9);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .chip {
      animation: none;
    }
  }
</style>
