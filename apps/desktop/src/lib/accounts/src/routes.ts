import type { Bookmark } from '@orden/contracts'
import { answered, BASE, type By, request, through, unlessMissing } from './client'
import { type Absent, parsed, toBase64 } from '../../platform/src/api'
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
  folder?: string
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
  folder?: boolean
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
  sharedWithFolder?: string[]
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
export interface Connector {
  exists: boolean
  readOnly: boolean
  lastUsedAt: number | null
  clients: { id: string; name: string; readOnly: boolean; createdAt: number; lastUsedAt: number | null }[]
}
export type Seat = readonly [kind: 'members' | 'guests' | 'requests', who: string]
interface Ok {
  ok: true
}
interface Purged extends Ok {
  more?: boolean
}
const via =
  (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE') =>
  <T>(path: string, token: By, body?: unknown, device = false) =>
    request<T>(path, { method, token, body, device })
const [get, post, put, patch, drop] = [via('GET'), via('POST'), via('PUT'), via('PATCH'), via('DELETE')]
const about = (item: string) => (item ? `?item=${encodeURIComponent(item)}` : '')
const seatAt = (id: string, [kind, who]: Seat, item: string) =>
  `/v1/spaces/${id}/share/${kind}/${encodeURIComponent(who)}${about(item)}`
const HEARD_WITHIN = 120_000
export const routes = {
  requestCode: (email: string) => post<{ ok: true; resendIn: number }>('/v1/auth/code', '', { email }),
  verifyCode: (email: string, code: string, guest?: string) =>
    post<{ token?: string; user?: Account; deletionCancelled?: boolean }>(
      '/v1/auth/verify',
      '',
      { email, code, guest },
      true,
    ),
  sessions: (token: By) => get<{ sessions: RemoteSession[] }>('/v1/sessions', token),
  endSession: (token: By, id: string) => drop<{ ok: boolean }>(`/v1/sessions/${id}`, token),
  endOtherSessions: (token: By) => drop<{ ended: number }>('/v1/sessions', token),
  me: (token: By) => get<{ user?: Account; guest?: Guest }>('/v1/me', token),
  rename: (token: By, name: string) => patch<{ user?: Account; guest?: Guest }>('/v1/me', token, { name }),
  listSpaces: (token: By) => get<{ spaces: RemoteSpace[]; deleted: string[]; locked?: string[] }>('/v1/spaces', token),
  createSpace: (token: By, name: string) => post<{ space: RemoteSpace }>('/v1/spaces', token, { name }),
  usage: (token: By) => get<{ used: number; limit: number }>('/v1/usage', token),
  settings: readSettings,
  saveSettings,
  removeAskKey: (token: By) => drop<KeyState>('/v1/ask/key', token),
  askPiece: through(async (token, wav: Uint8Array<ArrayBuffer>, like?: string) => {
    const query = `?piece=1${like ? `&like=${encodeURIComponent(like.slice(0, 300))}` : ''}`
    const heard = await answered(`/v1/ask/heard${query}`, token, {
      method: 'POST',
      headers: { 'content-type': 'audio/wav' },
      body: wav,
      signal: AbortSignal.timeout(HEARD_WITHIN),
    })
    return parsed(await heard.text()) as { said: string | null; language: string }
  }),
  putBlob: through(
    async (
      token,
      hash: string,
      type: string,
      bytes: ArrayBuffer,
      headers: Record<string, string> = {},
      space?: string,
    ) => {
      const kept = await answered(`/v1/blobs/${hash}${space ? `?space=${encodeURIComponent(space)}` : ''}`, token, {
        method: 'PUT',
        headers: { 'content-type': type, ...headers },
        body: bytes,
      })
      return parsed(await kept.text()) as { hash: string; stored: boolean }
    },
  ),
  holdPaper: (token: By, id: string, hash: string) => put<{ paper: string }>(`/v1/notes/${id}/paper`, token, { hash }),
  notePublished: (token: By, spaceId: string, noteId: string) =>
    get<{ published: Published | null }>(`/v1/spaces/${spaceId}/publish/${noteId}`, token),
  publishNote: (
    token: By,
    spaceId: string,
    noteId: string,
    options?: Partial<PublishOptions>,
    camera?: PublishedView,
  ) => put<{ published: Published }>(`/v1/spaces/${spaceId}/publish/${noteId}`, token, { options, camera }),
  unpublishNote: (token: By, spaceId: string, noteId: string) =>
    drop<Ok>(`/v1/spaces/${spaceId}/publish/${noteId}`, token),
  publishPreview: through(
    async (token, spaceId: string, noteId: string, theme: 'light' | 'dark', camera?: PublishedView) => {
      const view = camera ? `&camera=${[camera.x, camera.y, camera.scale, camera.width, camera.height].join(',')}` : ''
      return (await answered(`/v1/spaces/${spaceId}/publish/${noteId}/preview?theme=${theme}${view}`, token)).text()
    },
  ),
  notePaper: through(async (token, id: string): Promise<Uint8Array | null> => {
    const paper = await unlessMissing(answered(`/v1/notes/${id}/paper`, token))
    return paper && new Uint8Array(await paper.arrayBuffer())
  }),
  reorderSpaces: (token: By, order: string[]) => put<Ok>('/v1/spaces/order', token, { order }),
  setSpaceChats: (token: By, id: string, on: boolean) =>
    put<{ chats: boolean }>(`/v2/chats/spaces/${encodeURIComponent(id)}`, token, { on }),
  renameSpace: (token: By, id: string, name: string) =>
    patch<{ space: RemoteSpace }>(`/v1/spaces/${id}`, token, { name }),
  setSpaceIcon: (token: By, id: string, icon: string | null, tint: string | null = null) =>
    patch<{ space: RemoteSpace }>(`/v1/spaces/${id}`, token, { icon, tint }),
  saveSpaceFiles: (token: By, id: string, files: SpaceFile[]) =>
    put<{ files: SpaceFile[]; missing: string[] }>(`/v1/spaces/${id}/files`, token, { files }),
  saveSpacePart: (token: By, id: string, part: string, body: object) =>
    put<Readonly<Record<string, unknown>>>(`/v1/spaces/${id}/${part}`, token, body),
  deleteSpace: (token: By, id: string) => drop<Ok>(`/v1/spaces/${id}`, token),
  sharing: (token: By, id: string, item = '') => get<Sharing>(`/v1/spaces/${id}/share${about(item)}`, token),
  invite: (token: By, id: string, email: string, role: MemberRole, item = '', folder?: string) =>
    post<Sharing>(`/v1/spaces/${id}/share/invite${about(item)}`, token, { email, role, folder }),
  setShareLink: (token: By, id: string, role: GivenRole, mode: ShareLink['mode'], item = '', folder?: string) =>
    put<Sharing>(`/v1/spaces/${id}/share/link${about(item)}`, token, { role, mode, folder }),
  letIn: (token: By, id: string, seat: Seat, item = '') => post<Sharing>(seatAt(id, seat, item), token),
  setRole: (token: By, id: string, seat: Seat, role: MemberRole, item = '') =>
    patch<Sharing>(seatAt(id, seat, item), token, { role }),
  putOut: (token: By, id: string, seat: Seat, item = '') => drop<Sharing>(seatAt(id, seat, item), token),
  leaveSpace: (token: By, id: string) => drop<Ok>(`/v1/spaces/${id}/share/me`, token),
  trustSpace: (token: By, id: string) => post<Ok>(`/v1/spaces/${id}/share/trust`, token),
  shared: (token: By) => get<{ shared: SharedItem[] }>('/v1/shared', token),
  sharedTree: (token: By, noteId: string) => get<SharedTree>(`/v1/shared/${encodeURIComponent(noteId)}/tree`, token),
  sharedFile: through(async (token, noteId: string, src: string, plain: boolean) => {
    const from = `?src=${encodeURIComponent(src)}${plain ? '&plain=1' : ''}`
    const file = await answered(`/v1/shared/${encodeURIComponent(noteId)}/file${from}`, token)
    return new Uint8Array(await file.arrayBuffer())
  }),
  makeShared: (token: By, noteId: string, path: string, content: string) =>
    post<{ note: RemoteNote; path: string }>(
      `/v1/shared/${encodeURIComponent(noteId)}/notes`,
      token,
      { path, content },
      true,
    ),
  leaveShared: (token: By, noteId: string) => drop<Ok>(`/v1/shared/${encodeURIComponent(noteId)}`, token),
  invitation: (key: string) => get<Invitation>(`/v1/join/${key}`, ''),
  join: (
    key: string,
    {
      token = '',
      ...said
    }: { token?: By; device?: string; name?: string; email?: string; again?: boolean; guest?: string } = {},
  ) => post<Joined>(`/v1/join/${key}`, token, said),
  withdraw: (key: string, token: By) => drop<Ok>(`/v1/join/${key}`, token),
  changes: (token: By, spaceId: string, since: number) =>
    get<{ notes: RemoteNote[]; cursor: number; more: boolean }>(`/v1/spaces/${spaceId}/changes?since=${since}`, token),
  createNote: (token: By, spaceId: string, path: string, content: string) =>
    post<{ note: RemoteNote }>(`/v1/spaces/${spaceId}/notes`, token, { path, content }, true),
  readNote: (token: By, id: string) => get<{ note: RemoteNote; content: string }>(`/v1/notes/${id}`, token),
  writeNote: (token: By, id: string, path: string, content: string, baseVersion: number) =>
    put<{ note: RemoteNote }>(`/v1/notes/${id}`, token, { path, content, baseVersion }, true),
  tellNoteActivity: (token: By, id: string, kind: 'locked' | 'unlocked') =>
    post<Ok>(`/v1/notes/${id}/activity`, token, { kind }),
  noteVersions: (token: By, id: string) => get<{ versions: RemoteVersion[] }>(`/v1/notes/${id}/versions`, token),
  noteVersion: (token: By, id: string, at: number) =>
    get<{ at: number; content: string }>(`/v1/notes/${id}/versions/${at}`, token),
  noteActivity: (token: By, id: string, limit: number) =>
    get<{ events: unknown[]; more?: boolean }>(`/v1/notes/${id}/activity?limit=${limit}`, token),
  said: (token: By, notes: readonly { id: string; hash: string }[]) =>
    post<{ said: string[] }>('/v1/notes/said', token, { notes }),
  saidAs: (token: By, id: string, hash: string) => get<{ content: string }>(`/v1/notes/${id}/said/${hash}`, token),
  deleteNote: (token: By, id: string, _by: 'person' | Absent) => drop<Ok>(`/v1/notes/${id}`, token),
  trash: (token: By, after?: string) =>
    get<TrashListing>(`/v1/trash${after ? `?after=${encodeURIComponent(after)}` : ''}`, token),
  restoreNote: (token: By, id: string) => post<{ note: RemoteNote }>(`/v1/trash/notes/${id}/restore`, token),
  restoreFolder: (token: By, id: string) =>
    post<{ folder: { id: string; spaceId: string; path: string } }>(`/v1/trash/folders/${id}/restore`, token),
  purgeFolder: (token: By, id: string) => drop<Purged>(`/v1/trash/folders/${id}`, token),
  restoreSpace: (token: By, id: string) => post<{ space: RemoteSpace }>(`/v1/trash/spaces/${id}/restore`, token),
  purgeNote: (token: By, id: string) => drop<Ok>(`/v1/trash/notes/${id}`, token),
  purgeSpace: (token: By, id: string) => drop<Purged>(`/v1/trash/spaces/${id}`, token),
  emptyTrash: (token: By) => drop<Purged>('/v1/trash', token),
  connector: (token: By) => get<Connector>('/v1/mcp/token', token),
  disconnectClient: (token: By, id: string) => drop<Ok>(`/v1/mcp/clients/${id}`, token),
  issueConnector: (token: By, readOnly: boolean) => post<{ token: string }>('/v1/mcp/token', token, { readOnly }),
  revokeConnector: (token: By) => drop<Ok>('/v1/mcp/token', token),
  siteIcons: (token: By) => get<{ sites: SiteIcon[] }>('/v2/site-icons', token),
  sawSite: (token: By, site: { site: string; label: string; icon: string | null; seen: number }) =>
    post<{ site: SiteIcon | null }>('/v2/site-icons', token, site),
  forgetSites: (token: By, which: { sites: string[] } | { since: number }) => drop<Ok>('/v2/site-icons', token, which),
  siteIconPicture: through(async (token, site: string): Promise<string | null> => {
    const response = await fetch(`${BASE}/v2/site-icons/${encodeURIComponent(site)}/picture`, {
      headers: { authorization: `Bearer ${token}` },
    })
    const type = response.headers.get('content-type') ?? 'image/png'
    if (!response.ok || !type.startsWith('image/')) return null
    return `data:${type};base64,${toBase64(new Uint8Array(await response.arrayBuffer()))}`
  }),
}
export interface SiteIcon {
  site: string
  label: string
  seen: number
  hash: string | null
}
