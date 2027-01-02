import type { Message } from '@orden/chats'
import type { Into, OpenHow } from '@orden/contracts'
import type { KeyOverrides, LinkPress, LinkWrite, ModeSettings, NoteOpener, PlacedIndex } from '@orden/editor'
import type { LinkedPlace } from '@orden/markdown/links'
import type { Component } from 'svelte'
import { openInOrden, openOutside } from '../../../platform/src/api'
import type { Grip, MenuEntry } from '../../../ui-kit/src/api'
import type { ChatEntry } from '../shapes'
import type { ChatPage } from './chat.svelte'

export interface MembersWidth {
  readonly narrowest: number
  readonly widest: number
  readonly pixels: number | null
  readonly dragging: boolean
  step(key: string, panel: HTMLElement | undefined): boolean
  edge(panel: () => HTMLElement | undefined): Grip | null
  reset(): void
}
export interface ChatsView {
  here(chats: readonly ChatEntry[]): ChatEntry[]
  opens(entry: ChatEntry): boolean
  isOpen(entry: ChatEntry): boolean
  staysOpen(chat: string): Promise<boolean>
  openEntry(entry: ChatEntry, message?: string, how?: OpenHow): void
  showChat(path: string, name: string, how: OpenHow): void
  showsChats(): boolean
  showChats(): void
  activeRoot(): string | null
  spaceId(): string | null
  makesIn(): string | null
  freeName(dir: string, name: string): string
  loadTree(): void
  canWrite(path: string): boolean
  away(path: string): MenuEntry[]
  rename(path: string, name: string): Promise<void>
  carried(transfer: DataTransfer | null): { notes: readonly string[]; address: string | null }
  followHref(href: string, press: LinkPress): void
  openPlace(place: LinkedPlace, from: Into): void
  rootHolding(from: Into): string | null
  linkTarget(from: Into, target: string): string | null
  linksVersion(): number
  locksSeen(): string
  noteIndex(from: Into): PlacedIndex | undefined
  followNote(from: Into, ...asked: Parameters<NoteOpener>): void
  writeLink(): ((target: LinkWrite) => string) | undefined
  editorModes(): ModeSettings | null
  noteLocked(path: string): boolean
  noteText(path: string): Promise<string | null>
  openNote(path: string): void
  membersWidth(): MembersWidth
  pressed(id: string, event: KeyboardEvent): boolean
  editorKeys(): KeyOverrides | undefined
  keyTip(label: string | (() => string), id: string | null): (node: HTMLElement) => (() => void) | undefined
  chosenIcon(path: string): string | null
  chosenTint(path: string): string | null
  noteMark: Component<{ path: string }> | null
  showProfile: ((id: string, from: Element, space: string | null) => void) | null
  keeps(entry: ChatEntry | null): boolean
  saveAsNote: ((page: ChatPage, message: Message) => Promise<void>) | null
  addAsTask: ((page: ChatPage, message: Message) => void) | null
  askOrden: ((chat: string, question: string, parent?: string) => Promise<boolean>) | null
  remote: ChatsRemote | null
}
export interface ChatsRemote {
  makeIn(space: string, name: string, category: string | null): Promise<string | null>
  rename(entry: ChatEntry, name: string): Promise<boolean>
  remove(entry: ChatEntry): Promise<boolean>
}
const FIXED: MembersWidth = {
  narrowest: 0,
  widest: 0,
  pixels: null,
  dragging: false,
  step: () => false,
  edge: () => null,
  reset: () => undefined,
}
const NOWHERE: ChatsView = {
  here: (chats) => [...chats],
  opens: () => false,
  isOpen: () => false,
  staysOpen: () => Promise.resolve(false),
  openEntry: () => undefined,
  showChat: () => undefined,
  showsChats: () => false,
  showChats: () => undefined,
  activeRoot: () => null,
  spaceId: () => null,
  makesIn: () => null,
  freeName: (_dir, name) => name,
  loadTree: () => undefined,
  canWrite: () => false,
  away: () => [],
  rename: () => Promise.resolve(),
  carried: () => ({ notes: [], address: null }),
  followHref: (href) => void openOutside(href),
  openPlace: (place) => void openInOrden(place),
  rootHolding: () => null,
  linkTarget: (_from, target) => target,
  linksVersion: () => 0,
  locksSeen: () => '',
  noteIndex: () => undefined,
  followNote: (_from, jump) => void openInOrden(jump),
  writeLink: () => undefined,
  editorModes: () => null,
  noteLocked: () => false,
  noteText: () => Promise.resolve(null),
  openNote: (path) => void openInOrden({ target: path, heading: null, block: null }),
  membersWidth: () => FIXED,
  pressed: () => false,
  editorKeys: () => undefined,
  keyTip: () => () => undefined,
  chosenIcon: () => null,
  chosenTint: () => null,
  noteMark: null,
  showProfile: null,
  keeps: () => false,
  saveAsNote: null,
  addAsTask: null,
  askOrden: null,
  remote: null,
}
let held: ChatsView = NOWHERE
export const host = (): ChatsView => held
export function hostChats(view: Partial<ChatsView>): () => void {
  const before = held
  held = { ...NOWHERE, ...view }
  return () => {
    held = before
  }
}
