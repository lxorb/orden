import type { Bookmark } from '@orden/contracts'
import { ApiError, BASE, type By, request, through } from './client'
import { type Absent, isRecord, isString, parsed } from '../../platform/src/api'
import type { Availability } from './availability'
import type { Avatar, Status } from './face'
import { readSettings, saveSettings } from './settings'

export interface Account {
  id: string
  email: string
  name: string | null
  syncVersion?: number
  avatar?: Avatar | null
  bio?: string | null
  status?: Status | null
  zone?: string | null
  availability?: Availability
  hidden?: boolean
  nicks?: Record<string, string>
}
export type SpaceRole = 'owner' | 'write' | 'read'
export type GivenRole = 'write' | 'read'
export type MemberRole = GivenRole | 'admin'
export interface Guest {
  id: string
  name: string
}
export interface Member {
  id?: string | null
  avatar?: Avatar | null
  email: string | null
  guest: string | null
  name: string | null
  role: GivenRole
  admin?: boolean
  pending: boolean
  since?: number | null
  lastSeen?: number | null
  place?: string | null
}
export interface PublishOptions {
  byline: boolean
  indexed: boolean
}
export interface PublishedView {
  x: number
  y: number
  scale: number
  width: number
  height: number
}
export interface Published {
  slug: string
  url: string
  options: PublishOptions
  camera?: PublishedView | null
  publishedAt: number
  updatedAt: number
}
export interface ShareLink {
  url: string
  role: GivenRole
  mode: 'open' | 'approval'
}
interface JoinRequest {
  id?: string | null
  avatar?: Avatar | null
  email: string | null
  guest: string | null
  name: string | null
  role: GivenRole
  at: number
}
export interface Sharing {
  owner: {
    email: string
    name: string | null
    id?: string | null
    avatar?: Avatar | null
  }
  item: { id: string; path: string } | null
  members: Member[]
  requests: JoinRequest[]
  link: ShareLink | null
  seats?: Seats | null
  subnotes?: number
  inherited?: InheritedShare[]
}
export interface InheritedShare {
  via: { id: string; path: string }
  members: Member[]
  link: Pick<ShareLink, 'role' | 'mode'> | null
}
export interface Seats {
  used: number
  most: number
}
export interface SharedItem {
  id: string
  path: string
  name: string
  role: GivenRole
  updatedAt: number
  owner: { name: string }
  space: { id: string; name: string; vault?: boolean }
}
export interface SharedTreeNote {
  id: string
  path: string
  title: string
  kind: string
  updatedAt: number
  icon?: string
  tint?: string
  bare?: boolean
}
export interface SharedTree {
  root: { id: string; path: string }
  notes: SharedTreeNote[]
  arranged?: Record<string, string[]>
  folders?: Record<string, { icon?: string; tint?: string }>
}
export interface Invitation {
  kind: 'invite' | 'link'
  space: string
  note: string | null
  role: GivenRole | null
  email: string | null
  asks: boolean
  from: string | null
  signIn?: boolean
}
export interface Joined {
  token?: string
  user?: Account
  guest?: Guest
  space?: RemoteSpace
  item?: SharedItem
  waiting?: boolean
  from?: string | null
  declined?: boolean
  code?: boolean
  email?: string
  resendIn?: number
}
export interface RemoteSpace {
  id: string
  name: string
  position: number
  icon: string | null
  tint?: string | null
  role: SpaceRole
  admin?: boolean
  shared: boolean
  chats?: boolean
  people?: string[]
  sharedItems?: string[]
  onceShared?: boolean
  onceSharedItems?: string[]
  linkedItems?: string[]
  notes: number
  bookmarks: Bookmark[]
  icons: Record<string, string>
  tints?: unknown
  graph: unknown
  excluded: unknown
  arranged: unknown
  archived?: unknown
  sort?: unknown
  vault?: string | null
  createdAt: number
  updatedAt: number
  blog: {
    enabled: boolean
    subdomain: string | null
    domain: string | null
    title: string | null
    note: string | null
    dns: DnsRecord[]
    site: SiteSettings
  }
}
export interface SiteSettings {
  rules: {
    include: string[]
    exclude: string[]
    otherwise: 'all' | 'none'
  }
  description?: string
  image?: string
  icon?: string
  theme?: { name: string; hash: string }
  analytics?: { url: string; domain?: string }
  password: boolean
}
export interface RemoteNote {
  id: string
  path: string
  seq: number
  version: number
  updatedAt: number
  deleted: boolean
  size: number
  hash: string
}
export interface RemoteSession {
  id: string
  name: string
  createdAt: number
  lastUsedAt: number | null
  current: boolean
}
export interface RemoteVersion {
  at: number
  size: number
  by: string
  hash?: string
}
export interface SpaceFile {
  path: string
  hash: string
}
interface TrashEntry {
  id: string
  spaceId: string
  spaceName: string
  path: string
  deletedAt: number
  purgeAt: number
  deletedBy?: string | null
  within?: string
}
export interface TrashListing {
  spaces: { id: string; name: string; deletedAt: number; purgeAt: number; notes: number }[]
  notes: TrashEntry[]
  folders?: TrashEntry[]
  next?: string
}
export interface AccountSettings {
  look?: unknown
  remindBefore?: number
  weekStart?: number | null
  archivedSpaces?: string[]
  chatHours?: { days: number[]; from: number; to: number } | null
  chatPreviews?: boolean
  chatSound?: boolean
  shortcuts?: Record<string, string | null>
  preset?: string
  hiddenKinds?: string[] | null
  vim?: boolean
  recoveryEvery?: number
  recoveryDays?: number
  keepVersions?: number
  conflicts?: string
  highlightTone?: number | null
  linkFormat?: string
  properties?: string
  quietMarks?: boolean
  developer?: boolean
  opencode?: Readonly<Record<string, unknown>>
  confirmMove?: boolean
  confirmCopy?: boolean
  confirmDelete?: boolean
  confirmArchive?: boolean
  confirmRestore?: boolean
  tourSeen?: boolean
}
export interface KeyState {
  set: boolean
  tail: string
}
export interface DnsRecord {
  type: string
  name: string
  value: string
  note?: string
}
function about(item: string): string {
  return item ? `?item=${encodeURIComponent(item)}` : ''
}
const HEARD_WITHIN = 120_000
const listen = through(async (token, wav: Uint8Array<ArrayBuffer>, query: string) => {
  const response = await fetch(`${BASE}/v1/ask/heard${query}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'audio/wav' },
    body: wav,
    signal: AbortSignal.timeout(HEARD_WITHIN),
  })
  const body = parsed(await response.text())
  if (!response.ok) {
    const said = isRecord(body) && isString(body.error) ? body.error : null
    throw new ApiError(response.status, said ?? 'could not be heard')
  }
  return body as { said: string | null; language: string }
})
export const routes = {
  requestCode: (email: string) => request<{ ok: true; resendIn: number }>('/v1/auth/code', { body: { email } }),
  verifyCode: (email: string, code: string, guest?: string) =>
    request<{ token?: string; user?: Account; deletionCancelled?: boolean }>('/v1/auth/verify', {
      body: { email, code, ...(guest ? { guest } : {}) },
      device: true,
    }),
  signOut: (token: By) => request<{ ok: true }>('/v1/auth/signout', { method: 'POST', token }),
  sessions: (token: By) => request<{ sessions: RemoteSession[] }>('/v1/sessions', { token }),
  endSession: (token: By, id: string) => request<{ ok: boolean }>(`/v1/sessions/${id}`, { method: 'DELETE', token }),
  endOtherSessions: (token: By) => request<{ ended: number }>('/v1/sessions', { method: 'DELETE', token }),
  me: (token: By) => request<{ user?: Account; guest?: Guest }>('/v1/me', { token }),
  rename: (token: By, name: string) =>
    request<{ user?: Account; guest?: Guest }>('/v1/me', {
      method: 'PATCH',
      token,
      body: { name },
    }),
  listSpaces: (token: By) =>
    request<{ spaces: RemoteSpace[]; deleted: string[]; locked?: string[] }>('/v1/spaces', { token }),
  createSpace: (token: By, name: string) => request<{ space: RemoteSpace }>('/v1/spaces', { token, body: { name } }),
  usage: (token: By) => request<{ used: number; limit: number }>('/v1/usage', { token }),
  settings: readSettings,
  saveSettings,
  removeAskKey: (token: By) => request<KeyState>('/v1/ask/key', { method: 'DELETE', token }),
  warm: async (): Promise<void> => {
    await fetch(`${BASE}/health`, { method: 'GET', keepalive: true }).catch(() => undefined)
  },
  askHeard: (token: By, wav: Uint8Array<ArrayBuffer>, like = '') =>
    listen(token, wav, like ? `?like=${encodeURIComponent(like.slice(0, 300))}` : ''),
  askPiece: (token: By, wav: Uint8Array<ArrayBuffer>, like = '') =>
    listen(token, wav, `?piece=1${like ? `&like=${encodeURIComponent(like.slice(0, 300))}` : ''}`),
  putBlob: through(
    async (
      token,
      hash: string,
      type: string,
      bytes: ArrayBuffer,
      headers: Record<string, string> = {},
      space?: string,
    ) => {
      const response = await fetch(`${BASE}/v1/blobs/${hash}${space ? `?space=${encodeURIComponent(space)}` : ''}`, {
        method: 'PUT',
        headers: { authorization: `Bearer ${token}`, 'content-type': type, ...headers },
        body: bytes,
      })
      const body = parsed(await response.text())
      if (!response.ok) {
        const said = isRecord(body) && isString(body.error) ? body.error : null
        throw new ApiError(response.status, said ?? 'upload failed', body)
      }
      return body as { hash: string; stored: boolean }
    },
  ),
  holdPaper: (token: By, id: string, hash: string) =>
    request<{ paper: string }>(`/v1/notes/${id}/paper`, { method: 'PUT', token, body: { hash } }),
  notePublished: (token: By, spaceId: string, noteId: string) =>
    request<{ published: Published | null }>(`/v1/spaces/${spaceId}/publish/${noteId}`, { token }),
  publishNote: (
    token: By,
    spaceId: string,
    noteId: string,
    options?: Partial<PublishOptions>,
    camera?: PublishedView,
  ) =>
    request<{ published: Published }>(`/v1/spaces/${spaceId}/publish/${noteId}`, {
      method: 'PUT',
      token,
      body: { ...(options ? { options } : {}), ...(camera ? { camera } : {}) },
    }),
  unpublishNote: (token: By, spaceId: string, noteId: string) =>
    request<{ ok: true }>(`/v1/spaces/${spaceId}/publish/${noteId}`, { method: 'DELETE', token }),
  publishPreview: through(
    async (token, spaceId: string, noteId: string, theme: 'light' | 'dark', camera?: PublishedView) => {
      const view = camera ? `&camera=${[camera.x, camera.y, camera.scale, camera.width, camera.height].join(',')}` : ''
      const response = await fetch(`${BASE}/v1/spaces/${spaceId}/publish/${noteId}/preview?theme=${theme}${view}`, {
        headers: { authorization: `Bearer ${token}` },
      })
      if (!response.ok) throw new ApiError(response.status, `preview not fetched (${response.status})`)
      return response.text()
    },
  ),
  notePaper: through(async (token, id: string): Promise<Uint8Array | null> => {
    const response = await fetch(`${BASE}/v1/notes/${id}/paper`, {
      headers: { authorization: `Bearer ${token}` },
    })
    if (response.status === 404) return null
    if (!response.ok) throw new ApiError(response.status, `paper not fetched (${response.status})`)
    return new Uint8Array(await response.arrayBuffer())
  }),
  reorderSpaces: (token: By, order: string[]) =>
    request<{ ok: true }>('/v1/spaces/order', { method: 'PUT', token, body: { order } }),
  setSpaceChats: (token: By, id: string, on: boolean) =>
    request<{ chats: boolean }>(`/v2/chats/spaces/${encodeURIComponent(id)}`, { method: 'PUT', token, body: { on } }),
  renameSpace: (token: By, id: string, name: string) =>
    request<{ space: RemoteSpace }>(`/v1/spaces/${id}`, { method: 'PATCH', token, body: { name } }),
  setSpaceIcon: (token: By, id: string, icon: string | null, tint: string | null = null) =>
    request<{ space: RemoteSpace }>(`/v1/spaces/${id}`, {
      method: 'PATCH',
      token,
      body: { icon, tint },
    }),
  saveSpaceFiles: (token: By, id: string, files: SpaceFile[]) =>
    request<{ files: SpaceFile[]; missing: string[] }>(`/v1/spaces/${id}/files`, {
      method: 'PUT',
      token,
      body: { files },
    }),
  saveBookmarks: (token: By, id: string, bookmarks: Bookmark[]) =>
    request<{ bookmarks: Bookmark[] }>(`/v1/spaces/${id}/bookmarks`, {
      method: 'PUT',
      token,
      body: { bookmarks },
    }),
  saveFolderIcons: (token: By, id: string, icons: Record<string, string>, tints: Record<string, string>) =>
    request<{ icons: Record<string, string>; tints: Record<string, string> }>(`/v1/spaces/${id}/icons`, {
      method: 'PUT',
      token,
      body: { icons, tints },
    }),
  saveGraphSettings: (token: By, id: string, graph: unknown) =>
    request<{ graph: unknown }>(`/v1/spaces/${id}/graph`, {
      method: 'PUT',
      token,
      body: { graph },
    }),
  saveExcluded: (token: By, id: string, excluded: readonly string[]) =>
    request<{ excluded: string[] }>(`/v1/spaces/${id}/excluded`, {
      method: 'PUT',
      token,
      body: { excluded },
    }),
  saveArranged: (token: By, id: string, arranged: Record<string, readonly string[]>) =>
    request<{ arranged: Record<string, string[]> }>(`/v1/spaces/${id}/arranged`, {
      method: 'PUT',
      token,
      body: { arranged },
    }),
  saveSort: (token: By, id: string, sort: string) =>
    request<{ sort: string }>(`/v1/spaces/${id}/sort`, { method: 'PUT', token, body: { sort } }),
  saveArchived: (token: By, id: string, archived: Readonly<Record<string, number>>) =>
    request<{ archived: Record<string, number> }>(`/v1/spaces/${id}/archived`, {
      method: 'PUT',
      token,
      body: { archived },
    }),
  deleteSpace: (token: By, id: string) => request<{ ok: true }>(`/v1/spaces/${id}`, { method: 'DELETE', token }),
  sharing: (token: By, id: string, item = '') => request<Sharing>(`/v1/spaces/${id}/share${about(item)}`, { token }),
  invite: (token: By, id: string, email: string, role: MemberRole, item = '') =>
    request<Sharing>(`/v1/spaces/${id}/share/invite${about(item)}`, {
      token,
      body: { email, role },
    }),
  setMemberRole: (token: By, id: string, email: string, role: MemberRole, item = '') =>
    request<Sharing>(`/v1/spaces/${id}/share/members/${encodeURIComponent(email)}${about(item)}`, {
      method: 'PATCH',
      token,
      body: { role },
    }),
  removeMember: (token: By, id: string, email: string, item = '') =>
    request<Sharing>(`/v1/spaces/${id}/share/members/${encodeURIComponent(email)}${about(item)}`, {
      method: 'DELETE',
      token,
    }),
  setShareLink: (token: By, id: string, role: GivenRole, mode: ShareLink['mode'], item = '') =>
    request<Sharing>(`/v1/spaces/${id}/share/link${about(item)}`, {
      method: 'PUT',
      token,
      body: { role, mode },
    }),
  revokeShareLink: (token: By, id: string, item = '') =>
    request<Sharing>(`/v1/spaces/${id}/share/link${about(item)}`, { method: 'DELETE', token }),
  acceptGuest: (token: By, id: string, guest: string, item = '') =>
    request<Sharing>(`/v1/spaces/${id}/share/guests/${encodeURIComponent(guest)}${about(item)}`, {
      method: 'POST',
      token,
    }),
  setGuestRole: (token: By, id: string, guest: string, role: GivenRole, item = '') =>
    request<Sharing>(`/v1/spaces/${id}/share/guests/${encodeURIComponent(guest)}${about(item)}`, {
      method: 'PATCH',
      token,
      body: { role },
    }),
  removeGuest: (token: By, id: string, guest: string, item = '') =>
    request<Sharing>(`/v1/spaces/${id}/share/guests/${encodeURIComponent(guest)}${about(item)}`, {
      method: 'DELETE',
      token,
    }),
  acceptRequest: (token: By, id: string, email: string, item = '') =>
    request<Sharing>(`/v1/spaces/${id}/share/requests/${encodeURIComponent(email)}${about(item)}`, {
      method: 'POST',
      token,
    }),
  declineRequest: (token: By, id: string, email: string, item = '') =>
    request<Sharing>(`/v1/spaces/${id}/share/requests/${encodeURIComponent(email)}${about(item)}`, {
      method: 'DELETE',
      token,
    }),
  leaveSpace: (token: By, id: string) =>
    request<{ ok: true }>(`/v1/spaces/${id}/share/me`, { method: 'DELETE', token }),
  trustSpace: (token: By, id: string) =>
    request<{ ok: true }>(`/v1/spaces/${id}/share/trust`, { method: 'POST', token }),
  shared: (token: By) => request<{ shared: SharedItem[] }>('/v1/shared', { token }),
  sharedTree: (token: By, noteId: string) =>
    request<SharedTree>(`/v1/shared/${encodeURIComponent(noteId)}/tree`, { token }),
  sharedFile: through(async (token, noteId: string, src: string, plain: boolean) => {
    const response = await fetch(
      `${BASE}/v1/shared/${encodeURIComponent(noteId)}/file?src=${encodeURIComponent(src)}${plain ? '&plain=1' : ''}`,
      { headers: { authorization: `Bearer ${token}` } },
    )
    if (!response.ok) throw new ApiError(response.status, 'no such file')
    return new Uint8Array(await response.arrayBuffer())
  }),
  makeShared: (token: By, noteId: string, path: string, content: string) =>
    request<{ note: RemoteNote; path: string }>(`/v1/shared/${encodeURIComponent(noteId)}/notes`, {
      token,
      body: { path, content },
      device: true,
    }),
  leaveShared: (token: By, noteId: string) =>
    request<{ ok: true }>(`/v1/shared/${encodeURIComponent(noteId)}`, {
      method: 'DELETE',
      token,
    }),
  invitation: (key: string) => request<Invitation>(`/v1/join/${key}`),
  join: (
    key: string,
    options: {
      token?: By
      device?: string
      name?: string
      email?: string
      again?: boolean
    } = {},
  ) =>
    request<Joined>(`/v1/join/${key}`, {
      method: 'POST',
      ...(options.token ? { token: options.token } : {}),
      body: {
        ...(options.device ? { device: options.device } : {}),
        ...(options.name ? { name: options.name } : {}),
        ...(options.email ? { email: options.email } : {}),
        ...(options.again ? { again: true } : {}),
      },
    }),
  withdraw: (key: string, token: By) => request<{ ok: true }>(`/v1/join/${key}`, { method: 'DELETE', token }),
  changes: (token: By, spaceId: string, since: number) =>
    request<{ notes: RemoteNote[]; cursor: number; more: boolean }>(`/v1/spaces/${spaceId}/changes?since=${since}`, {
      token,
    }),
  createNote: (token: By, spaceId: string, path: string, content: string) =>
    request<{ note: RemoteNote }>(`/v1/spaces/${spaceId}/notes`, {
      token,
      body: { path, content },
      device: true,
    }),
  readNote: (token: By, id: string) => request<{ note: RemoteNote; content: string }>(`/v1/notes/${id}`, { token }),
  writeNote: (token: By, id: string, path: string, content: string, baseVersion: number) =>
    request<{ note: RemoteNote }>(`/v1/notes/${id}`, {
      method: 'PUT',
      token,
      body: { path, content, baseVersion },
      device: true,
    }),
  tellNoteActivity: (token: By, id: string, kind: 'locked' | 'unlocked') =>
    request<{ ok: true }>(`/v1/notes/${id}/activity`, { method: 'POST', token, body: { kind } }),
  noteVersions: (token: By, id: string) =>
    request<{ versions: RemoteVersion[] }>(`/v1/notes/${id}/versions`, { token }),
  noteVersion: (token: By, id: string, at: number) =>
    request<{ at: number; content: string }>(`/v1/notes/${id}/versions/${at}`, { token }),
  noteActivity: (token: By, id: string, limit: number) =>
    request<{ events: unknown[]; more?: boolean }>(`/v1/notes/${id}/activity?limit=${limit}`, { token }),
  said: (token: By, notes: readonly { id: string; hash: string }[]) =>
    request<{ said: string[] }>('/v1/notes/said', { token, body: { notes } }),
  saidAs: (token: By, id: string, hash: string) =>
    request<{ content: string }>(`/v1/notes/${id}/said/${hash}`, { token }),
  deleteNote: (token: By, id: string, _by: 'person' | Absent) =>
    request<{ ok: true }>(`/v1/notes/${id}`, { method: 'DELETE', token }),
  trash: (token: By, after?: string) =>
    request<TrashListing>(`/v1/trash${after ? `?after=${encodeURIComponent(after)}` : ''}`, { token }),
  restoreNote: (token: By, id: string) =>
    request<{ note: RemoteNote }>(`/v1/trash/notes/${id}/restore`, { method: 'POST', token }),
  restoreFolder: (token: By, id: string) =>
    request<{ folder: { id: string; spaceId: string; path: string } }>(`/v1/trash/folders/${id}/restore`, {
      method: 'POST',
      token,
    }),
  purgeFolder: (token: By, id: string) =>
    request<{ ok: true; more?: boolean }>(`/v1/trash/folders/${id}`, { method: 'DELETE', token }),
  restoreSpace: (token: By, id: string) =>
    request<{ space: RemoteSpace }>(`/v1/trash/spaces/${id}/restore`, { method: 'POST', token }),
  purgeNote: (token: By, id: string) => request<{ ok: true }>(`/v1/trash/notes/${id}`, { method: 'DELETE', token }),
  purgeSpace: (token: By, id: string) =>
    request<{ ok: true; more?: boolean }>(`/v1/trash/spaces/${id}`, { method: 'DELETE', token }),
  emptyTrash: (token: By) => request<{ ok: true; more?: boolean }>('/v1/trash', { method: 'DELETE', token }),
  connector: (token: By) =>
    request<{
      exists: boolean
      readOnly: boolean
      lastUsedAt: number | null
      clients: {
        id: string
        name: string
        readOnly: boolean
        createdAt: number
        lastUsedAt: number | null
      }[]
    }>('/v1/mcp/token', { token }),
  disconnectClient: (token: By, id: string) =>
    request<{ ok: true }>(`/v1/mcp/clients/${id}`, { method: 'DELETE', token }),
  issueConnector: (token: By, readOnly: boolean) =>
    request<{ token: string }>('/v1/mcp/token', { token, body: { readOnly } }),
  revokeConnector: (token: By) => request<{ ok: true }>('/v1/mcp/token', { method: 'DELETE', token }),
  siteIcons: (token: By) => request<{ sites: SiteIcon[] }>('/v2/site-icons', { token }),
  sawSite: (token: By, site: { site: string; label: string; icon: string | null; seen: number }) =>
    request<{ site: SiteIcon | null }>('/v2/site-icons', { token, body: site }),
  forgetSites: (token: By, which: { sites: string[] } | { since: number }) =>
    request<{ ok: true }>('/v2/site-icons', { method: 'DELETE', token, body: which }),
  siteIconPicture: through(async (token, site: string): Promise<string | null> => {
    const response = await fetch(`${BASE}/v2/site-icons/${encodeURIComponent(site)}/picture`, {
      headers: { authorization: `Bearer ${token}` },
    })
    if (!response.ok) return null
    const type = response.headers.get('content-type') ?? 'image/png'
    if (!type.startsWith('image/')) return null
    const bytes = new Uint8Array(await response.arrayBuffer())
    let text = ''
    for (let at = 0; at < bytes.length; at += 0x8000) {
      text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
    }
    return `data:${type};base64,${btoa(text)}`
  }),
}
export interface SiteIcon {
  site: string
  label: string
  seen: number
  hash: string | null
}
