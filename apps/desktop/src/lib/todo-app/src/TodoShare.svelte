<script lang="ts">
  import type { Arrived } from '@orden/contracts'
  import type { Asking, SharePlace } from '../../share-sheet/src/api'
  import { labelsOf, NO_LIST, type Todo, titledOf, todos } from '../../tasks-model/src/api'

  const { arrived, words, Sheet, onanswer }: { arrived: Arrived; words: string } & Asking<Todo> = $props()
  const places = $derived<SharePlace[]>([
    { id: '', label: 'No label' },
    ...labelsOf(todos.todos).map((one) => ({ id: one, label: one })),
  ])
  async function save(title: string, { id }: SharePlace) {
    const made = await todos.add(NO_LIST, { ...titledOf(title), labels: id ? [id] : [] })
    if (!made.ok) throw new Error(made.error.message)
    return made.value
  }
</script>

<Sheet
  app="todo"
  heading="Add to Orden Todo"
  {arrived}
  {words}
  needsTitle
  placesLabel="Label"
  placesOf={() => places}
  markOf={(one: SharePlace) => (one.id ? 'M10 4 8 20M16 4l-2 16M4.5 9h15M4 15h15' : 'M4.5 6.5h15M4.5 12h15M4.5 17.5h9')}
  action="Add"
  {save}
  failed={() => 'The todo could not be added. Try again.'}
  {onanswer}
/>
