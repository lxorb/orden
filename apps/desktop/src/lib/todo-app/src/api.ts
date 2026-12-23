export { backOf, pageOf, TodoNav } from './nav.svelte'
export { countsOf, groupsOf, pickedTodos } from './views'
export { askedOf, placeOf, planOf, pressesOf, REMIND_BEFORE, remindWords, sharedWords, widgetOf } from './phone'
export { followHanded, watchPhone } from './phone.svelte'
export const loadTodoApp = () => import('./TodoApp.svelte')
