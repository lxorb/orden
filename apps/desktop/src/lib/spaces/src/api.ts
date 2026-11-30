import Archive from 'lucide/dist/esm/icons/archive.mjs'
import ArrowDown from 'lucide/dist/esm/icons/arrow-down.mjs'
import ArrowUp from 'lucide/dist/esm/icons/arrow-up.mjs'
import LogOut from 'lucide/dist/esm/icons/log-out.mjs'
import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
import Settings from 'lucide/dist/esm/icons/settings.mjs'
import ShieldCheck from 'lucide/dist/esm/icons/shield-check.mjs'
import Sticker from 'lucide/dist/esm/icons/sticker.mjs'
import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
import UserPen from 'lucide/dist/esm/icons/user-pen.mjs'
import { account } from '../../accounts/src/api'
import { iconChoice } from '../../icon-picker/src/api'
import { DIVIDER, held, latched, type MenuEntry, partView, trim, prompt } from '../../ui-kit/src/api'
import { canTrustAgain, canWriteAt, isShared, managesSpace, roleOf, trustAgain } from '../../sharing/src/api'
import { hearSidebarParts, registerSettingsPart, type SettingPlace, settingsWindow } from '@orden/contracts'
import { createSubscriber } from 'svelte/reactivity'
import { type Space, spaceChanges, workspace } from '../../workspace/src/api'
import { samePath } from '../../platform/src/api'

export const spaceArchiving = () => import('./space-archive')
export const spaceKept = () => import('./kept')
export function settingsSpace(asked: string | null): Space | null {
  const root = asked ?? workspace.activeSpace?.root ?? null
  return root === null ? null : (workspace.spaces.find((one) => samePath(one.root, root)) ?? null)
}
const generalPlaces = (): readonly SettingPlace[] => [
  { label: 'Name', text: ['Rename', 'Space name'] },
  { label: 'Icon', text: ['Choose an icon', 'Space icon'] },
  { label: 'Chats', text: ['Chats', 'chat', 'messages'] },
]
registerSettingsPart({
  section: 'space',
  card: true,
  order: 0,
  shown: () => settingsSpace(settingsWindow().space) !== null,
  places: generalPlaces,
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
  const name = await prompt.ask({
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
  const { sync } = await import('../../sync-store/src/api')
  sync.nudge()
  return space
}
export function stepSpace(direction: number) {
  const spaces = workspace.shownSpaces
  if (spaces.length < 2) return
  const at = spaces.findIndex((one) => one.id === workspace.activeSpaceId)
  const next = spaces[(at < 0 ? 0 : at + direction + spaces.length) % spaces.length]
  if (next && next.id !== workspace.activeSpaceId) void workspace.showSpace(next.id)
}
async function moveSpace(id: string, beforeId: string | null) {
  if (!workspace.moveSpace(id, beforeId)) return
  const { sync } = await import('../../sync-store/src/api')
  void sync.pushSpaceOrder()
}
function neighbour(space: Space, by: -1 | 1): Space | null {
  const shown = workspace.shownSpaces
  const at = shown.findIndex((one) => one.id === space.id)
  const next = at < 0 ? undefined : shown[at + by]
  return next && workspace.sharedRoot(next.root) === workspace.sharedRoot(space.root) ? next : null
}
const canNudge = (space: Space, by: -1 | 1): boolean => roleOf(space.root) === 'owner' && neighbour(space, by) !== null
async function nudgeSpace(space: Space, by: -1 | 1) {
  const next = neighbour(space, by)
  if (!next) return
  await (by === -1 ? moveSpace(space.id, next.id) : moveSpace(next.id, space.id))
}
export function spaceMenu(space: Space): MenuEntry[] {
  const theirs = roleOf(space.root) !== 'owner'
  return trim([
    ...(managesSpace(space.root) ? [{ label: 'Rename', icon: Pencil, run: () => void renameSpace(space) }] : []),
    ...(canWriteAt(space.root)
      ? [{ label: 'Choose an icon', icon: Sticker, run: () => iconChoice.space(space.id) }]
      : []),
    { label: 'Settings', icon: Settings, run: () => settingsWindow().show('space', space.root) },
    ...(chats?.chatsRows(space.root) ?? []),
    ...(canTrustAgain(space)
      ? [{ label: 'Trust this space again', icon: ShieldCheck, run: () => void trustAgain(space) }]
      : []),
    ...(theirs || isShared(space.root)
      ? [
          {
            label: 'Nickname',
            icon: UserPen,
            run: () => void import('../../accounts-ui/src/api').then((one) => one.nameHere(space)),
          },
        ]
      : []),
    DIVIDER,
    ...(canNudge(space, -1) ? [{ label: 'Move up', icon: ArrowUp, run: () => void nudgeSpace(space, -1) }] : []),
    ...(canNudge(space, 1) ? [{ label: 'Move down', icon: ArrowDown, run: () => void nudgeSpace(space, 1) }] : []),
    DIVIDER,
    ...(workspace.shownSpaces.length > 1 && !workspace.archivedSpaces.has(space.root)
      ? [
          {
            label: 'Archive',
            icon: Archive,
            run: () => void spaceArchiving().then((one) => one.archiveSpace(space)),
          },
        ]
      : []),
    {
      label: theirs ? 'Leave space' : 'Delete space',
      icon: theirs ? LogOut : Trash2,
      danger: true,
      run: () => void deleteSpace(space),
    },
  ])
}
async function renameSpace(space: Space) {
  if (workspace.activeSpaceId !== space.id) await workspace.showSpace(space.id)
  workspace.startRenaming(space.root)
}
export async function commitSpaceName(space: Space, name: string) {
  await workspace.renameSpace(space.id, name)
}
export function shareSpace(space: Space) {
  settingsWindow().show('members', space.root)
}
export async function deleteSpace(space: Space) {
  let role = roleOf(space.root)
  if (role === null) {
    await account.loadSpaces().catch(() => undefined)
    role = roleOf(space.root)
  }
  const theirs = role !== 'owner'
  const sure = await prompt.confirm({
    title: theirs ? `Leave ${space.name}?` : `Delete ${space.name}?`,
    detail: theirs
      ? 'It stays with everybody else. Its notes go from your computer.'
      : 'Every note in this space is deleted from your computer.',
    confirmLabel: theirs ? 'Leave' : 'Delete',
    danger: true,
  })
  if (!sure) return
  const { mayEndSpace } = await spaceChanges()
  if (!(await mayEndSpace(workspace, space.id))) return
  const root = space.root
  await workspace.deleteSpace(space.id)
  const open = workspace.activeSpace
  if (open && workspace.archivedSpaces.has(open.root)) await (await spaceArchiving()).unarchiveSpace(open)
  const { sync } = await import('../../sync-store/src/api')
  await sync.forget(root, role)
}
export { default as SpaceBadge } from './SpaceBadge.svelte'
export const spaceSound = latched(() => import('./SpaceSound.svelte'))
export const soundMark = held(() => import('./SoundMark.svelte'))
export const loadSpaceMenu = () => import('./SpaceMenu.svelte')
export const loadSharedSidebar = () => import('./SharedSidebar.svelte')
export const loadSharedFolder = () => import('./SharedFolder.svelte')
export const loadSpacePicker = () => import('./SpacePicker.svelte')
export function toggleSpacePicker(): void {
  void import('./space-picker.svelte').then(({ spacePicker }) => spacePicker.toggle())
}
const heard = createSubscriber((update) => hearSidebarParts(update))
let chats: typeof import('./space-chats.svelte') | undefined
const kept = createSubscriber((update) => {
  void import('./space-chats.svelte').then((one) => {
    chats = one
    update()
  })
})
export function chatsShownIn(root = workspace.activeSpace?.root): boolean {
  heard()
  kept()
  return !!chats?.chatsHere(root)
}
export function chatsUnreadIn(root = workspace.activeSpace?.root): number {
  heard()
  kept()
  return chats?.unreadHere(root) ?? 0
}
export function chatsUnreadBesides(spaces: readonly { root: string }[], here: string): number {
  return spaces.reduce((sum, one) => (one.root === here ? sum : sum + chatsUnreadIn(one.root)), 0)
}
