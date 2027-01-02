import { held, latched, partView, prompt, retried } from '../../ui-kit/src/api'
import { roleAsked } from '../../sharing/src/api'
import {
  hearSidebarParts,
  onceLoaded,
  registerSettingsPart,
  settingsWindow,
  pressLoaded,
  settingsRoot,
} from '@orden/contracts'
import { createSubscriber } from 'svelte/reactivity'
import { type Space, spaceChanges, workspace } from '../../workspace/src/api'
import { samePath } from '../../platform/src/api'

const picking = onceLoaded(() => import('./space-picker.svelte'), 'typed')
export const spaceArchiving = onceLoaded(() => import('./space-archive'))
export const spaceKept = () => import('./kept')
export function settingsSpace(): Space | null {
  const root = settingsRoot()
  return root === null ? null : (workspace.spaces.find((one) => samePath(one.root, root)) ?? null)
}
registerSettingsPart({
  section: 'space',
  card: true,
  order: 0,
  shown: () => settingsSpace() !== null,
  places: () => [
    { label: 'Name', text: ['Rename', 'Space name'] },
    { label: 'Icon', text: ['Choose an icon', 'Space icon'] },
    { label: 'Chats', text: ['Chats', 'chat', 'messages'] },
  ],
  load: async () => partView((await import('./SpaceGeneral.svelte')).default, () => ({})),
})
registerSettingsPart({
  section: 'archived',
  card: false,
  shown: () => true,
  places: () => [{ label: 'Unarchive', text: ['Archive', 'Delete space'] }],
  load: async () => partView((await import('./ArchivedSpaces.svelte')).default, () => ({})),
})
export async function newSpace(): Promise<Space | undefined> {
  const name = await prompt.ask('names', {
    title: 'Name the space',
    placeholder: 'Journal',
    confirmLabel: 'Create',
  })
  return name ? madeSpace(name) : undefined
}
export async function madeSpace(name: string, made?: (space: Space) => void): Promise<Space | undefined> {
  const space = await workspace.addSpace(name)
  if (!space) return
  made?.(space)
  await workspace.loadTree()
  return space
}
export function goTo(space: Space) {
  if (space.id !== workspace.activeSpaceId) void workspace.showSpace(space.id)
}
export function stepSpace(direction: number) {
  const spaces = workspace.shownSpaces
  if (spaces.length < 2) return
  const at = spaces.findIndex((one) => one.id === workspace.activeSpaceId)
  const next = spaces[(at < 0 ? 0 : at + direction + spaces.length) % spaces.length]
  if (next) goTo(next)
}
export function shareSpace(space: Space) {
  settingsWindow().show('members', space.root)
}
export async function deleteSpace(space: Space) {
  const theirs = (await roleAsked(space.root)) !== 'owner'
  const sure = await prompt.confirm('names', {
    title: theirs ? `Leave ${space.name}?` : `Delete ${space.name}?`,
    detail: theirs
      ? 'It stays with everybody else. Its notes go from your computer.'
      : 'Every note in this space is deleted from your computer.',
    confirmLabel: theirs ? 'Leave' : 'Delete',
    danger: true,
  })
  if (!sure) return
  const { mayEndSpace } = await spaceChanges()
  const ended = await mayEndSpace(workspace, space.id)
  if (!ended) return
  if (!(await workspace.deleteSpace(space.id, false, ended))) return
  const open = workspace.activeSpace
  if (open && workspace.archivedSpaces.has(open.root)) (await spaceArchiving()).unarchiveSpace(open)
}
export { default as SpaceBadge } from './SpaceBadge.svelte'
export const spaceSound = latched(() => import('./SpaceSound.svelte'), true)
export const soundMark = held(() => import('./SoundMark.svelte'))
export const loadSpaceMenu = () => import('./SpaceMenu.svelte')
export const loadSharedSidebar = () => import('./SharedSidebar.svelte')
export const loadSharedFolder = () => import('./SharedFolder.svelte')
export const folderGone = () => import('./FolderGone.svelte').then((one) => one.default)
export const loadSharedSection = /* @__PURE__ */ retried(() => import('./SharedSection.svelte'))
export { treeView } from './tree-view.svelte'
export const loadSpacePicker = () => import('./SpacePicker.svelte')
export function toggleSpacePicker(): void {
  void pressLoaded(picking).then(({ spacePicker }) => spacePicker.toggle())
}
const heard = createSubscriber((update) => hearSidebarParts(update))
let chats: typeof import('./space-chats.svelte') | undefined
const kept = createSubscriber((update) => {
  void import('./space-chats.svelte').then((one) => {
    chats = one
    update()
  })
})
export function chatsShownIn(root: string | undefined): boolean {
  heard()
  kept()
  return !!chats?.chatsHere(root)
}
export function chatsUnreadIn(root: string | undefined): number {
  heard()
  kept()
  return chats?.unreadHere(root) ?? 0
}
export function chatsUnreadBesides(spaces: readonly { root: string }[], here: string): number {
  return spaces.reduce((sum, one) => (one.root === here ? sum : sum + chatsUnreadIn(one.root)), 0)
}
export const parts = () =>
  Promise.all([
    import('./kept'),
    import('./space-archive'),
    import('./space-chats.svelte'),
    import('../../sync-store/src/api'),
  ])
