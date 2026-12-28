import type { Channel } from './native'

export type Account = { email: string | null }
export type After = { lines: unknown[]; to: number; fresh: boolean }
export type AgentTab = { id: string; url: string; title: string; loading: boolean; store: VerbsStore; parked: boolean }
export type AheadAnswer = { plan: AheadPlan; spaces: SpacesSpace[] | null; tree: TreeEntry | null; notes: Record<string, string> }
export type AheadPlan = { root: string | null; options: unknown; notes: string[] }
export type AheadPlanIn = { root?: string | null | undefined; options?: unknown | undefined; notes?: readonly string[] | undefined }
export type AiAccountsKept = { text: string | null; stamp: string }
export type AiAgentModeIn = 'approve' | 'auto' | 'full'
export type AiCliOpeningIn = { tool: ArgsToolIn; agent: BuiltinIn; mode?: AiAgentModeIn | null | undefined; model?: string | null | undefined; effort?: EffortIn | null | undefined; forkOf?: string | null | undefined; home?: string | null | undefined; thread?: string | null | undefined; without?: readonly string[] | undefined; only?: readonly string[] | null | undefined; space?: string | null | undefined }
export type AiCliStatus = { program: string } & (RunSaid)
export type AlwaysIn = 'site' | 'thread'
export type AppKeyIn = { key: string; code: string; meta?: boolean | undefined; yields?: boolean | undefined } & (WebKeysHeldIn)
export type AppleNotesNote = { path: string; title: string; text: string; created: number; modified: number }
export type AppleNotesRead = { notes: AppleNotesNote[]; media: Media[]; locked: number; binned: number; drawn: number; tables: number; missing: number }
export type Approval = { id: string; agent: string; name: string; category: Category; summary: string; site?: string; tab?: string; verb: string; thread?: string; asked: number; answer: ApprovalAnswer }
export type ApprovalAnswer = 'pending' | 'allowed' | 'denied' | 'expired' | 'done'
export type ApprovalsCall = { run: number; of: string }
export type ApprovalsCallIn = { run: number; of: string }
export type ArgsToolIn = 'claude-code' | 'codex' | 'gemini-cli'
export type AskKind = 'notice' | 'choice' | 'text'
export type AssetsKeptIn = { notePath: string; folder: string; name: string; fresh?: boolean | undefined }
export type BinTicket = { path: string; back: string; at: number }
export type BinTicketIn = { path: string; back: string; at: number }
export type Blocked = { tab: string; url: string }
export type BoundsIn = { x: number; y: number; width: number; height: number }
export type Browser = { id: string; profiles: BrowserProfilesProfile[] }
export type BrowserProfilesProfile = { name: string; path: string; files: string[] }
export type BuiltinIn = { id: string; name: string }
export type ByIn = 'reader' | { 'call': ApprovalsCallIn }
export type CaptureAsIn = 'clip' | 'screenshot' | 'pdf'
export type Category = 'paying' | 'sending' | 'publishing' | 'deleting' | 'signing_in' | 'settings' | 'terminal' | 'files' | 'writing' | 'trashing' | 'unread' | 'showing' | 'takeover' | 'pairing' | 'tools'
export type CategoryIn = 'paying' | 'sending' | 'publishing' | 'deleting' | 'signing_in' | 'settings' | 'terminal' | 'files' | 'writing' | 'trashing' | 'unread' | 'showing' | 'takeover' | 'pairing' | 'tools'
export type Certificate = { secure: boolean; separately: boolean; chain: WebCertificateLink[] }
export type Changed = { folders: string[] }
export type ChangesWrittenIn = { folder: string; under: string; more?: boolean | undefined }
export type ChatsAskIn = { t: 'chats' } | { t: 'window'; chat: string; parent?: string | null | undefined; before?: number | null | undefined; after?: number | null | undefined; around?: number | null | undefined; limit: number } | { t: 'messages'; chat: string; ids: readonly string[] } | { t: 'search'; chats?: readonly string[] | undefined; words?: readonly string[] | undefined; phrases?: readonly string[] | undefined; has?: readonly string[] | undefined; authors?: readonly string[] | undefined; reply?: boolean | undefined; since?: number | null | undefined; until?: number | null | undefined; limit: number } | { t: 'unread'; chat: string; after: number; me: string } | { t: 'outbox' } | { t: 'drafts' }
export type ChatsChangeIn = { t: 'chat'; id: string; space: string; seq: number; readSeq: number; oldest?: number | null | undefined; complete: boolean; row?: string | null | undefined } | { t: 'message'; chat: string; id: string; seq: number; at: number; author: string; parent?: string | null | undefined; main: boolean; deleted: boolean; body: string; has: string; upto: number; json: string; marks?: string | null | undefined } | { t: 'unmessage'; chat: string; id: string } | { t: 'queue'; id: string; chat: string; event: string; madeAt: number; tries: number; refused?: string | null | undefined } | { t: 'unqueue'; id: string } | { t: 'mark'; id: string; tries: number; refused?: string | null | undefined } | { t: 'draft'; chat: string; text: string; at: number } | { t: 'undraft'; chat: string } | { t: 'forget'; chat: string }
export type Chosen = { tab: string; press: number }
export type ClashIn = 'replace' | 'skip' | 'keep'
export type ClearingIn = { since: number; site: boolean; cache: boolean }
export type Clipped = { url: string; title: string; html: string }
export type Code = 'unsupported_on_this_engine' | 'bad_arguments' | 'not_granted' | 'site_denied' | 'no_such_tab' | 'no_such_ref' | 'stopped' | 'password_field' | 'limit' | 'timeout' | 'failed' | 'no_dialog' | 'denied'
export type CommandsEngine = { version: string; installed: boolean; usable: boolean; bytes: number | null; source: string; background: boolean; downloading: boolean }
export type CompareIn = 'has' | 'is' | 'null' | 'lt' | 'lte' | 'gt' | 'gte' | 'range'
export type ConfigHost = { id: string; also: string[]; hostname?: string; user?: string; port?: number; group?: string }
export type Copied = { checking: boolean; done: number; all: number }
export type Count = { files: number; folders: number; bytes: number; cancelled: boolean }
export type Crumb = { at: number; what: string }
export type CutIn = { all?: boolean | undefined; hollows?: readonly HollowIn[] | undefined }
export type Destination = { user: string | null; hostname: string; port: number | null }
export type Device = { os: string; arch: string; cores: number; memory: number | null }
export type DeviceFit = 'fits' | 'platform' | 'cores' | 'memory'
export type DeviceLink = { online: boolean | null; network: DeviceNetwork | null }
export type DeviceNetwork = 'wired' | 'wifi' | 'cellular'
export type DeviceState = { screen: boolean | null } & (Supply) & (DeviceLink)
export type DialogKind = 'alert' | 'confirm' | 'prompt' | 'beforeunload' | 'sign_in' | 'certificate'
export type DictationFetched = { done: number; total: number }
export type DictationOffered = { id: string; name: string; bytes: number }
export type DictationOpened = { pace: number }
export type Done = ExtensionsShown | { name: string; asks: Gaps }
export type DownloadsDownload = { id: number; tab: string; url: string; name: string; state: DownloadsState; received: number; total: number | null; path: string }
export type DownloadsState = 'going' | 'done' | 'failed' | 'cancelled'
export type Drawing = { on: boolean; line: string | null }
export type Drew = { tab: string; picture: string }
export type EffortIn = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export type EndpointAsking = { id: number; within_ms: number; verb: unknown; args: unknown; rest: unknown; agent: unknown; thread: unknown; call: ApprovalsCall | null }
export type EngineHeard = { type: 'progress'; received: number; total: number } | { type: 'done'; version: string } | { type: 'failed'; kind: EngineKind; detail: string }
export type EngineKind = 'not_downloaded' | 'offline' | 'disk_full' | 'checksum' | 'http' | 'cancelled' | 'busy' | 'failed'
export type EnrollStanding = { offered: boolean; on: boolean }
export type Every = 'all'
export type EveryIn = 'all'
export type ExtensionsShown = { picture: string | null; problem: string | null; gaps: Gaps | null; cannotRun: string | null } & (LibraryKept) & (ManifestAbout)
export type ExtentIn = { width: number; height: number }
export type FarIn = 'attach' | 'make' | 'plain'
export type Fetching = { path: string; done: boolean }
export type FileMark = string
export type Finding = { job: string; found: JobsFound[] }
export type Fingers = { fingers: number }
export type FontsFamily = { name: string; mono: boolean }
export type FootIn = number | readonly [number, number]
export type FormKind = 'login' | 'username' | 'password' | 'totp' | 'signup' | 'change' | 'card' | 'identity'
export type Former = { homes: OldHomeHome[]; waiting: boolean; dumped: boolean; after: string | null; left: string[] }
export type Forms = { forms: PageForm[] }
export type FoundServer = { name: string; transport: Transport; already: boolean; orden: boolean; needsInput: string[] }
export type FuzzyHit = { path: string; name: string; line: number; text: string; ranges: Range[]; score: number }
export type Gaps = { said: string[]; apis: string[] }
export type Gone = { tab: string; id: number }
export type GrantsChat = { mode: string; without?: string[]; only?: string[]; space?: string }
export type GrantsGrant = { id: string; name: string; client: string; scopes: Scope[]; spaces: GrantsSpaces; sites: Record<string, SiteRule>; scripts: string[]; mode: GrantsMode; asks: Record<string, boolean>; always: Record<string, Category[]>; programs: string[]; limits: Limits; created: number; built_in: boolean; chat?: GrantsChat }
export type GrantsGrantIn = { id: string; name: string; client: string; scopes: readonly ScopeIn[]; spaces: GrantsSpacesIn; sites?: Record<string, SiteRuleIn> | undefined; scripts?: readonly string[] | undefined; mode?: GrantsModeIn | undefined; asks?: Record<string, boolean> | undefined; always?: Record<string, readonly CategoryIn[]> | undefined; programs?: readonly string[] | undefined; limits?: LimitsIn | undefined; created?: number | undefined; built_in?: boolean | undefined }
export type GrantsMode = 'unsupervised' | 'confirm' | 'autonomous'
export type GrantsModeIn = 'unsupervised' | 'confirm' | 'autonomous'
export type GrantsSpaces = Every | string[]
export type GrantsSpacesIn = EveryIn | readonly string[]
export type Head = { status: number; headers: [string, string][] }
export type History = { cols: number; rows: number; at: number; text: string }
export type HistoryIn = { cols: number; rows: number; at: number; text: string }
export type HistorySnapshot = { taken_at: number; size: number; path: string }
export type Hit = { path: string; name: string; line: number; text: string; ranges: Range[]; bare?: boolean }
export type HollowIn = { x: number; y: number; width: number; height: number; radius?: number | undefined }
export type HostState = 'off' | 'starting' | 'ready' | 'restarting'
export type HostStatus = { state: HostState; port: number | null }
export type Hosts = { config: ConfigHost[]; kept: RemoteKept; file: string | null }
export type HotkeysReach = 'system' | 'portal' | 'none'
export type HowIn = 'copy' | 'move'
export type Iconed = { tab: string; icon: string }
export type Imported = { markdown: string; leftOut: string | null; pictures: PandocPicture[] }
export type InFolder = { name: string; size: number; mtime: number; hidden: boolean }
export type Input = { idleMs: number; front: boolean }
export type JobsFailed = { path: string; why: string }
export type JobsFound = { within: string } & (ListingEntry)
export type JobsMoved = { from: string; to: string; stayed?: boolean }
export type JobsPairIn = { from: string; to: string }
export type KeptKept = { values: Record<string, string>; gone: string[]; written: Record<string, number> }
export type KeyboardLeft = { tab: string; next: boolean }
export type Keys = { reach: HotkeysReach; change: boolean; held: Record<string, string>; refused: string[]; run: string }
export type Label = { shell: string; name?: string; folder?: string }
export type LaunchArrived = string | { url: string; store: string | null; private: boolean }
export type LaunchHandedIn = 'pages' | 'pdfs'
export type Layering = boolean | string
export type LibraryKept = { id: string; store: LinkStore; version: string; enabled: boolean; pinned: boolean; addon?: string }
export type Limits = { tabs: number; calls: number; navigations: number; memory: number }
export type LimitsIn = { tabs: number; calls: number; navigations: number; memory?: number | undefined }
export type LinkAct = 'done' | 'open'
export type LinkActIn = 'done' | 'open'
export type LinkKind = 'wikilink' | 'markdown'
export type LinkStore = 'chrome' | 'edge' | 'firefox'
export type LinksLink = { kind: LinkKind; target: string; heading: string | null; block: string | null; alias: string | null; embed: boolean; line: number; text: string }
export type LinksNote = { path: string; name: string; headings: string[]; blocks: string[]; links: LinksLink[]; tags: string[]; icon: string | null; iconColor: string | null; aliases: string[]; url: string | null; cover: string | null; bare: boolean; bases?: boolean; front: string | null; stamp: LinksStamp | null }
export type LinksStamp = { size: number; mtime: number; ctime: number; mark: FileMark }
export type ListingEntry = { name: string; kind: ListingKind; folder: boolean; size: number; modified: number; mark: FileMark; created: number; hidden: boolean }
export type ListingFacts = { path: string; born: number | null; accessed: number | null; readonly: boolean; mode: string | null; link: string | null } & (ListingEntry)
export type ListingKind = 'file' | 'folder' | 'link'
export type ListingListing = { path: string; parent: string | null; entries: ListingEntry[]; own: boolean; cut: boolean; refused: ReachRefusal[] }
export type ListingPlace = { kind: PlaceKind; path: string; name: string | null }
export type Local = { device: Device; fit: DeviceFit; model: DictationOffered; installed: boolean }
export type ManifestAbout = { name: string; icon: string | null; popup: string | null; options: string | null; action: boolean; permissions: string[] }
export type MatcherEnded = 'whole' | 'unread' | 'slow'
export type Media = { path: string; at: string }
export type Menu = { id: number; x: number; y: number; zoom: number; link: string | null; image: string | null; keys: boolean; items: MenuItem[] }
export type MenuItem = { command: number; label: string; kind: string; enabled: boolean; checked: boolean; does: string | null; name: string | null; items: MenuItem[] }
export type Minted = { grant: GrantsGrant; token: string }
export type News = { root: string; changes: SpaceWatchChange[]; scan: boolean; gone: boolean; unwatched?: WatchingUnwatched }
export type NotesLook = { kind: 'text'; text: string; token?: string } | { kind: 'unread'; token?: string } | { kind: 'gone' }
export type NotesNamedIn = { path: string }
export type NotesNothingIn = 'none'
export type NotesStamp = { modified: number; created: number; len: number; mark: FileMark }
export type NotesWrittenIn = { path: string; was: OverIn }
export type NoticeIn = { tag: string; title: string; body: string; from: string; silent: boolean; lead: string; reply?: ReplyIn | null | undefined }
export type NoticesPressed = { id: string; lead: string; text?: string }
export type Now = { cpu: number | null; memory: number | null; boot: number | null }
export type OldHomeHome = { from: string; to: string }
export type One<T> = { id: number; what: T }
export type OutsideMoved = { from: string; to: string }
export type OverIn = { fresh: string; taken?: PathsTakenIn | null | undefined } | WasIn
export type Overview = { agents: GrantsGrant[]; tabs: [string, AgentTab][]; approvals: Approval[]; questions: VerbsQuestion[]; stopped: boolean; halted: string[]; connected: string[] }
export type Own = { id: string; name: string; hostname: string; user?: string; port?: number }
export type OwnIn = { id: string; name: string; hostname: string; user?: string | null | undefined; port?: number | null | undefined }
export type OwnPlaceIn = 'themes' | 'customCss' | 'snippets' | 'scratchpad' | 'log'
export type PageField = { field: string; role: Role; visible: boolean }
export type PageForm = { form: string; kind: FormKind; fields: PageField[] }
export type Painted = { tab: string; url: string }
export type Pan = { dx: number; dy: number }
export type PandocPicture = { link: string; data: string }
export type PaneIn = { x: number; y: number; width: number; height: number }
export type PaperFile = { path: string; size: number }
export type Party = { name: string; organization: string[] }
export type Passed = { tab: string; key: WebOpensKey }
export type PassingPieceIn = { claim: string; write: number; from: number; size: number }
export type PastedIn = { kind: string; host?: string | null | undefined }
export type PathsTakenIn = 'next' | 'refuse'
export type PdfPageIn = { width: number; height: number; margin: number; landscape: boolean }
export type PickIn = { source: string; name: string }
export type PictureFromIn = { 'file': string } | { 'url': string } | { 'held': number }
export type PlaceKind = 'home' | 'desktop' | 'documents' | 'downloads' | 'pictures' | 'music' | 'videos' | 'spaces' | 'root' | 'disk'
export type PlannedIn = { id: string; at: number; title: string; body: string; space: string; path: string; hash: string; line: number; tomorrow?: number | null | undefined }
export type Pointed = { tab: string; x: number; y: number; at: number }
export type PopupSaid = { kind: 'size'; width: number; height: number } | { kind: 'failed'; problem: string } | { kind: 'closed' }
export type PresetIn = 'approve' | 'auto' | 'full'
export type Progress = { job: string; bytes: number; total: number; items: number; count: number; name: string }
export type ProxyAnswer = { status: number; body: unknown }
export type QueryQueryIn = { kind: 'all'; of: readonly QueryQueryIn[] } | { kind: 'any'; of: readonly QueryQueryIn[] } | { kind: 'not'; of: QueryQueryIn } | { kind: 'text'; text: string; fold: boolean } | { kind: 'content'; text: string; fold: boolean } | { kind: 'regex'; source: string; fold: boolean; refused?: boolean | undefined } | { kind: 'path'; text: string; fold: boolean } | { kind: 'file'; text: string; fold: boolean } | { kind: 'tag'; tag: string } | { kind: 'property'; name: string; value?: string | null | undefined; compare?: CompareIn | undefined; upto?: string | null | undefined } | { kind: 'scope'; unit: UnitIn; of: QueryQueryIn }
export type Range = { from: number; to: number }
export type ReachRefusal = { path: string; said: string }
export type RealHeld = { root: string | null; written: string | null; path: string }
export type RectIn = { x: number; y: number; width: number; height: number }
export type RemindersPressed = { act: LinkAct; space: string; path: string; hash: string; line: number }
export type RemindersPressedIn = { act: LinkActIn; space: string; path: string; hash: string; line: number }
export type RemoteAbout = { colour?: string; group?: string; pinned?: boolean; last?: number; command?: string }
export type RemoteAboutIn = { colour?: string | null | undefined; group?: string | null | undefined; pinned?: boolean | undefined; last?: number | null | undefined; command?: string | null | undefined }
export type RemoteKept = { own: Own[]; about: Record<string, RemoteAbout>; order: string[]; groups: string[] }
export type RemoteKeptIn = { own?: readonly OwnIn[] | undefined; about?: Record<string, RemoteAboutIn> | undefined; order?: readonly string[] | undefined; groups?: readonly string[] | undefined }
export type ReplyIn = { placeholder: string; send: string }
export type Report = { v: number; id: string; kind: string; at: number; app: ReportApp; system: ReportSystem; summary: string; where?: string; doing?: string; held?: number; killed?: boolean; process?: string; reason?: string; threads?: Thread[]; stack?: string; breadcrumbs?: Crumb[]; log?: string[]; open?: ReportOpen; resources?: Resources }
export type ReportApp = { version: string; channel: string; build: string }
export type ReportOpen = { windows: number; kinds: Record<string, number> }
export type ReportSystem = { os: string; osVersion: string; arch: string; engine: string }
export type Resources = { memory?: number; cpu?: number; uptime?: number }
export type RevivedIn = { place?: WebTabsPlaceIn | null | undefined; trail: readonly string[]; at: number }
export type Role = 'username' | 'email' | 'password' | 'new-password' | 'totp' | 'cc-name' | 'cc-number' | 'cc-exp' | 'cc-exp-month' | 'cc-exp-year' | 'cc-csc' | 'given-name' | 'additional-name' | 'family-name' | 'name' | 'tel' | 'street-address' | 'address-line2' | 'postal-code' | 'address-level2' | 'address-level1' | 'country' | 'organization' | 'bday' | 'unknown'
export type RunEnded = { code: number | null; timedOut: boolean; stopped: boolean; err: string }
export type RunSaid = { out: string } & (RunEnded)
export type Scope = 'context' | 'notes.read' | 'notes.write' | 'chats.read' | 'chats.write' | 'tree' | 'workspace' | 'workspace.focus' | 'browser' | 'browser.reader' | 'browser.script' | 'browser.network' | 'browser.storage' | 'settings' | 'terminal' | 'files' | 'processes' | 'network' | 'clipboard' | 'ask' | 'editor' | 'time' | 'agents'
export type ScopeIn = 'context' | 'notes.read' | 'notes.write' | 'chats.read' | 'chats.write' | 'tree' | 'workspace' | 'workspace.focus' | 'browser' | 'browser.reader' | 'browser.script' | 'browser.network' | 'browser.storage' | 'settings' | 'terminal' | 'files' | 'processes' | 'network' | 'clipboard' | 'ask' | 'editor' | 'time' | 'agents'
export type SearchAnswer = { ended: MatcherEnded; hits: Hit[]; loose: FuzzyHit[] }
export type SearchBatch = { id: number; hits: Hit[] }
export type Searched = { found: number; cut: boolean; cancelled: boolean }
export type Sensed = { idleMs: number | null; front: boolean; app: string | null } & (Now) & (TimeSenseSlow)
export type Server = { id: string; name: string; on: boolean; transport: Transport; tools: Record<string, TypesPermission>; from: string | null }
export type ServerIn = { id: string; name: string; on: boolean; transport: TransportIn; tools?: Record<string, TypesPermissionIn> | undefined; from?: string | null | undefined }
export type ServerView = { state: TypesState; error: string | null; listed: ToolInfo[]; secretsSet: string[]; signIn: SignIn } & (Server)
export type SessionListed = { key: string; label: Label; shell: number | null; started: number; last: number; clients: number; exit: number | null; cols: number; rows: number }
export type ShellsShell = { id: string; name: string }
export type SignIn = 'none' | 'needed' | 'signedIn'
export type SiteRule = 'allow' | 'agent-store' | 'deny'
export type SiteRuleIn = 'allow' | 'agent-store' | 'deny'
export type SpaceLinks = { notes: LinksNote[]; webs: Web[]; files: string[]; away: string[] }
export type SpaceWatchChange = ({ kind: 'created' } & SpaceWatchListed) | ({ kind: 'modified' } & SpaceWatchListed) | { kind: 'removed'; path: string; dir: boolean; id: string | null } | { kind: 'renamed'; from: string } & (SpaceWatchListed)
export type SpaceWatchListed = { path: string } & (WalkFound)
export type SpaceWatchListing = { listed: SpaceWatchListed[]; done: boolean }
export type SpacesSpace = { name: string; path: string }
export type Spawned = { pid: number | null; fresh: boolean }
export type StacksFrame = { module: string; offset: string; symbol?: string }
export type StandInIn = 'undo' | 'redo' | 'selectAll'
export type StoreOpened = { device: string; wasClean: boolean; schema: number; recovered: boolean }
export type Submitted = { form: string; kind: FormKind; username: string | null; password: string | null; newPassword: string | null }
export type Supply = { battery: number | null; charging: boolean | null; ac: boolean | null }
export type Swiped = { tab: string; kind: WebSwipeKind; dx: number; dy: number; at: number; left: boolean; right: boolean }
export type TakenIn = { folder: string; moved: OutsideMoved[]; left: string[] }
export type TerminalShown = { program: string | null; open: boolean } & (SessionListed)
export type ThemeFile = { id: string; name: string; path: string }
export type ThisApp = { manager: string | null; stuck: boolean; sandboxBlocked: boolean; usageHeld: boolean }
export type Thread = { name: string; crashed?: boolean; main?: boolean; frames: StacksFrame[] }
export type TimeSenseSlow = { lid: boolean | null; locked: boolean | null } & (DeviceState)
export type Tinted = { theme: string; top: string[]; pictured: boolean }
export type TmuxFound = { name: string; attached: boolean; last: number; program: string | null; folder: string | null }
export type Took<T> = { took: boolean | null; now: NotesLook; made?: T; why?: string }
export type ToolInfo = { name: string; title: string | null; description: string; inputSchema: unknown; readOnly: boolean; permission: TypesPermission }
export type TraceSaidIn = { step: string; at: number }
export type Transferred = { done: JobsMoved[]; replaced: BinTicket[]; skipped: string[]; failed: JobsFailed[]; cancelled: boolean }
export type Transport = { kind: 'stdio'; command: string; args: string[]; cwd: string | null; env: string[] } | { kind: 'http'; url: string; headers: string[] }
export type TransportIn = { kind: 'stdio'; command: string; args?: readonly string[] | undefined; cwd?: string | null | undefined; env?: readonly string[] | undefined } | { kind: 'http'; url: string; headers?: readonly string[] | undefined }
export type TrashEntry = { id: string; kind: string; name: string; from: string; trashedAt: number; apart?: boolean; arrived?: boolean }
export type TreeEntry = { name: string; path: string; is_dir: boolean; modified: number; created: number; children: TreeEntry[]; evicted?: boolean; unlisted?: boolean; paper?: boolean; drive?: string; mark?: FileMark }
export type TreeOptionsIn = { showHidden?: boolean | undefined; papers?: boolean | undefined; every?: boolean | undefined; without?: readonly string[] | undefined }
export type TurnAskedIn = { id: number; lane?: string | null | undefined }
export type TypesFound = { source: string; sourceName: string; path: string; servers: FoundServer[] }
export type TypesPermission = 'allow' | 'ask' | 'off'
export type TypesPermissionIn = 'allow' | 'ask' | 'off'
export type TypesSecretsIn = { env?: Record<string, string> | undefined; headers?: Record<string, string> | undefined }
export type TypesState = 'off' | 'starting' | 'ready' | 'failed'
export type UnitIn = 'line' | 'block' | 'section' | 'task' | 'task-todo' | 'task-done'
export type Up = { id: string; lead: string }
export type Usage = { cpu: number; memory: number; gpu?: number }
export type Vault = { name: string; path: string }
export type VaultFile = { path: string; modified: number; created: number }
export type VerbsAnswer = { status: 'ok'; result: unknown; untrusted?: string; dialog?: VerbsDialog } | { status: 'needs_approval'; approval: string; summary: string } | { status: 'error'; code: Code; message: string; dialog?: VerbsDialog }
export type VerbsDialog = { kind: DialogKind; message: string; default_text?: string; url: string; open_ms: number }
export type VerbsEvent = { kind: 'acting'; agent: string; tab: string; verb: string } | { kind: 'paused'; agent: string } | { kind: 'resumed'; agent: string } | { kind: 'asked'; approval: Approval } | { kind: 'answered'; approval: Approval } | { kind: 'questioned'; question: VerbsQuestion } | { kind: 'settled'; id: string } | { kind: 'show'; window: string; tab: string; front: boolean } | { kind: 'tab'; agent: string; id: string; url: string; title: string } | { kind: 'closed'; agent: string; id: string } | { kind: 'stopped'; closed: boolean } | { kind: 'connected'; agents: string[] } | { kind: 'ended'; thread: string }
export type VerbsPicture = { png: string; width: number; height: number }
export type VerbsQuestion = { id: string; agent: string; thread?: string; kind: AskKind; message: string; choices: string[]; placeholder?: string }
export type VerbsStore = 'reader' | 'agent' | 'space'
export type WalkFound = { dir: boolean; size: number; mtime: number; mark?: FileMark; id: string | null; unlisted?: boolean; drive?: string }
export type Warmth = { notes: number; of: number; characters: number; cap: number; dropped: number; read: number; warm: boolean }
export type WasIn = { token?: string | null | undefined } | NotesNothingIn
export type WatchingUnwatched = 'folders' | 'limit'
export type Web = { path: string; words: string; stamp: LinksStamp | null }
export type WebAsksAsked<T> = { tab: string } & (T)
export type WebAsksDialog = { id: number; kind: string; message: string; default: string | null; origin: string | null; reload: boolean }
export type WebAsksPermission = { id: number; origin: string; asks: string[] }
export type WebCertificateLink = { to: Party; by: Party; from: number; until: number; serial: string; sha256: string; root: boolean }
export type WebFindFound = { tab: string; count: number; at: number }
export type WebFindLookIn = 'fresh' | 'next' | 'previous'
export type WebFollowFrameIn = { window: ExtentIn; area: BoundsIn; pane: BoundsIn }
export type WebKeysAskedIn = { code: string } & (WebKeysHeldIn)
export type WebKeysHeld = { ctrl: boolean; shift: boolean; alt: boolean }
export type WebKeysHeldIn = { ctrl?: boolean | undefined; shift?: boolean | undefined; alt?: boolean | undefined }
export type WebKeysPressed = { key: string; code: string; meta: boolean; repeat: boolean; down: boolean } & (WebKeysHeld)
export type WebMediaHeard = { tab: string }
export type WebOpensKey = 'find' | 'next' | 'previous' | 'address' | 'shift-shift' | 'ctrl-ctrl' | 'alt-alt' | 'install' | 'escape'
export type WebPageFailure = 'offline' | 'unknown' | 'unreachable' | 'slow' | 'certificate' | 'blocked' | 'other'
export type WebPageHeard = { tab: string } & (WebPageSaid)
export type WebPageSaid = { said: 'sound'; playing: boolean } | { said: 'fill'; on: boolean } | { said: 'zoom'; factor: number } | { said: 'step'; step: WebPageStep } | { said: 'arrived'; url: string; failure: WebPageFailure } | { said: 'crashed' } | { said: 'closed' }
export type WebPageStep = 'in' | 'out' | 'reset'
export type WebPassMark = { form: string; field: string }
export type WebPassPlaced<T> = { tab: string; frame: string; origin: string; url: string; secure: boolean; top: boolean } & (T)
export type WebSwipeKind = 'wheel' | 'touch' | 'lift'
export type WebTabsLook = { url: string; x: number; y: number; trail: string[]; at: number; edited: boolean | null }
export type WebTabsMoved = { tab: string; url: string; title: string; back: boolean; forward: boolean; loading: boolean }
export type WebTabsOpening = { tab: string; url: string; behind: boolean }
export type WebTabsPlaceIn = { x: number; y: number }
export type WebTabsProfileIn = { store?: string | null | undefined; private?: boolean | undefined; pass?: boolean | undefined }
export type WebTabsStepIn = 'back' | 'forward' | 'reload' | 'fresh' | 'stop'
export type WindowDragPressedIn = { x: number; y: number }
export type WireQueryIn = { t: 'get'; table: string; key: string } | { t: 'scan'; table: string; space?: string | null | undefined }
export type WordsIn = { done: string; snooze: string; minutes: string; hour: string; tomorrow: string }
export type WritingIn = { output: string; page: PdfPageIn }
export interface Commands {
  agent_work_picture: { args: { target: string }; gives: ArrayBuffer }
  agents_adopt: { args: { agentTab: string; tab: string }; gives: undefined }
  agents_answer: { args: { id: string; allow: boolean; always?: AlwaysIn | null | undefined }; gives: Approval }
  agents_ask: { args: { call: ApprovalsCallIn; category: CategoryIn; summary: string; verb: string; key: string; site?: string | null | undefined }; gives: VerbsAnswer }
  agents_capture: { args: { by: ByIn; tab: string; shape: CaptureAsIn; fullPage?: boolean | null | undefined; page?: PdfPageIn | null | undefined }; gives: VerbsAnswer }
  agents_dialog_path: { args: { call: ApprovalsCallIn; path: string; write: boolean }; gives: VerbsAnswer }
  agents_hold: { args: { hide: boolean }; gives: boolean }
  agents_keep_always: { args: { thread: string; kinds: readonly string[] }; gives: boolean }
  agents_log: { args: { day: string }; gives: unknown[] }
  agents_log_after: { args: { day: string; from: number }; gives: After }
  agents_log_clear: { args: { agent?: string | null | undefined }; gives: undefined }
  agents_log_days: { args: {  }; gives: string[] }
  agents_mint: { args: { name: string }; gives: Minted }
  agents_paths: { args: { paths: readonly string[] }; gives: string[] }
  agents_peek: { args: { tab: string }; gives: VerbsPicture }
  agents_picture: { args: { by: ByIn; from: PictureFromIn }; gives: VerbsAnswer }
  agents_read: { args: {  }; gives: GrantsGrant[] }
  agents_reply: { args: { id: string; answer?: string | null | undefined }; gives: boolean }
  agents_resume: { args: { agent?: string | null | undefined }; gives: undefined }
  agents_shell: { args: { key?: string | null | undefined }; gives: undefined }
  agents_state: { args: {  }; gives: Overview }
  agents_stop: { args: { agent?: string | null | undefined; thread?: string | null | undefined; gone?: boolean | null | undefined }; gives: boolean }
  agents_write: { args: { was: GrantsGrantIn; now?: GrantsGrantIn | null | undefined }; gives: GrantsGrant[] }
  ai_accounts_read: { args: {  }; gives: AiAccountsKept }
  ai_accounts_write: { args: { text: string; stamp: string }; gives: string }
  ai_agent_call: { args: { agent: BuiltinIn; mode: AiAgentModeIn; tool: string; args: unknown; thread?: string | null | undefined; without?: readonly string[] | null | undefined; only?: readonly string[] | null | undefined; space?: string | null | undefined }; gives: unknown }
  ai_agent_context: { args: { agent: BuiltinIn; thread?: string | null | undefined }; gives: unknown[] }
  ai_agent_tools: { args: { agent: BuiltinIn; mode: AiAgentModeIn }; gives: unknown }
  ai_cli_ask: { args: { id: string; tool: ArgsToolIn; model?: string | null | undefined; home?: string | null | undefined; prompt: string; output: Channel<unknown> }; gives: undefined }
  ai_cli_enroll_read: { args: {  }; gives: EnrollStanding }
  ai_cli_enroll_write: { args: { on: boolean }; gives: undefined }
  ai_cli_forget: { args: { tool: ArgsToolIn; home: string }; gives: undefined }
  ai_cli_home: { args: { tool: ArgsToolIn; home?: string | null | undefined }; gives: string | null }
  ai_cli_models: { args: { tool: ArgsToolIn; home?: string | null | undefined }; gives: unknown }
  ai_cli_open: { args: { id: string; opening: AiCliOpeningIn; output: Channel<unknown> }; gives: undefined }
  ai_cli_rest: { args: { id: string; on: boolean }; gives: undefined }
  ai_cli_say: { args: { id: string; say: unknown }; gives: undefined }
  ai_cli_status: { args: { tool: ArgsToolIn; home?: string | null | undefined }; gives: AiCliStatus | null }
  ai_cli_stop: { args: { id: string }; gives: undefined }
  ai_cli_usage: { args: { tool: ArgsToolIn; home?: string | null | undefined }; gives: unknown }
  ai_fetch: { args: { id: number; url: string; method: string; headers: readonly (readonly [string, string])[]; body?: string | null | undefined; output: Channel<unknown> }; gives: Head }
  ai_fetch_stop: { args: { id: number }; gives: undefined }
  ai_thread_delete: { args: { space: string; id: string }; gives: undefined }
  ai_thread_read: { args: { space: string; id: string }; gives: string | null }
  ai_thread_write: { args: { space: string; id: string; body: string }; gives: undefined }
  ai_threads_list: { args: { space: string }; gives: unknown[] }
  app_icon: { args: { app: string }; gives: string | null }
  automation_claim: { args: { id: number }; gives: boolean }
  automation_listening: { args: {  }; gives: undefined }
  automation_result: { args: { id: number; result: unknown }; gives: undefined }
  browser_profiles: { args: {  }; gives: Browser[] }
  chat_store_accounts: { args: {  }; gives: string[] }
  chat_store_forget: { args: { account: string; all: boolean }; gives: undefined }
  chat_store_read: { args: { account: string; asks: readonly ChatsAskIn[] }; gives: unknown }
  chat_store_write: { args: { account: string; changes: readonly ChatsChangeIn[] }; gives: undefined }
  chatgpt_account: { args: { name: string }; gives: Account | null }
  chatgpt_keep: { args: { name: string }; gives: undefined }
  chatgpt_sign_in: { args: { name: string }; gives: Account }
  chatgpt_sign_out: { args: { name: string }; gives: undefined }
  chatgpt_token: { args: { name: string }; gives: string }
  copied_so_far: { args: {  }; gives: Copied }
  copy_path: { args: { from: string; to: string }; gives: undefined }
  crash_alive: { args: { visible: boolean }; gives: undefined }
  crash_context: { args: { kinds: Record<string, number> }; gives: undefined }
  crash_drill: { args: { what: string }; gives: undefined }
  crash_hang_ended: { args: {  }; gives: boolean }
  crash_report_done: { args: { id: string; sent: boolean }; gives: undefined }
  crash_report_invariant: { args: { name: string }; gives: undefined }
  crash_report_js: { args: { message: string; stack: string }; gives: undefined }
  crash_reports_waiting: { args: {  }; gives: Report[] }
  create_folder: { args: { path: string; arrived?: boolean | null | undefined }; gives: undefined }
  create_space: { args: { name: string }; gives: SpacesSpace }
  default_browser: { args: {  }; gives: boolean }
  delete_folder: { args: { path: string }; gives: undefined }
  delete_note: { args: { path: string; was: WasIn }; gives: Took<string> }
  delete_own: { args: { path: string }; gives: undefined }
  device_name: { args: {  }; gives: string | null }
  dictation_local: { args: {  }; gives: Local }
  dictation_local_fetch: { args: { progress: Channel<DictationFetched> }; gives: undefined }
  dictation_local_hear: { args: Uint8Array; gives: string }
  dictation_local_open: { args: {  }; gives: DictationOpened }
  dictation_local_remove: { args: {  }; gives: undefined }
  drop_after_move: { args: {  }; gives: undefined }
  explorer_cancel: { args: { job: string }; gives: undefined }
  explorer_clashes: { args: { sources: readonly string[]; folder: string }; gives: string[] }
  explorer_count: { args: { job: string; path: string }; gives: Count }
  explorer_delete: { args: { paths: readonly string[] }; gives: undefined }
  explorer_facts: { args: { path: string }; gives: ListingFacts }
  explorer_icon: { args: { ending: string }; gives: string | null }
  explorer_list: { args: { path: string }; gives: ListingListing }
  explorer_make: { args: { folder: string; name: string; file: boolean }; gives: string }
  explorer_open: { args: { path: string }; gives: undefined }
  explorer_peek: { args: { path: string; most: number }; gives: ArrayBuffer }
  explorer_places: { args: {  }; gives: ListingPlace[] }
  explorer_put: { args: { job: string; pairs: readonly JobsPairIn[]; how: HowIn }; gives: Transferred }
  explorer_rename: { args: { path: string; name: string }; gives: string }
  explorer_search: { args: { job: string; folder: string; query: string; hidden: boolean }; gives: Searched }
  explorer_transfer: { args: { job: string; sources: readonly string[]; folder: string; how: HowIn; clash: ClashIn; staying?: readonly string[] | null | undefined; fenced?: boolean | null | undefined }; gives: Transferred }
  explorer_trash: { args: { paths: readonly string[] }; gives: BinTicket[] }
  explorer_untrash: { args: { tickets: readonly BinTicketIn[] }; gives: string[] }
  explorer_unwatch: { args: { folder: string }; gives: undefined }
  explorer_watch: { args: { folder: string }; gives: undefined }
  explorer_write: { args: ChangesWrittenIn & { bytes: Uint8Array }; gives: string }
  extension_popup_close: { args: { label?: string | null | undefined }; gives: undefined }
  extension_popup_open: { args: { id: string; tab: string; rect: RectIn }; gives: string | null }
  extension_popup_place: { args: { rect: RectIn }; gives: undefined }
  extension_press: { args: { id: string; tab: string }; gives: boolean }
  extensions_install: { args: { link: string; anyway?: boolean | null | undefined }; gives: Done }
  extensions_list: { args: {  }; gives: ExtensionsShown[] }
  extensions_named: { args: { link: string }; gives: [LinkStore, string] | null }
  extensions_page: { args: { id: string; options: boolean }; gives: string }
  extensions_remove: { args: { id: string }; gives: undefined }
  extensions_set: { args: { id: string; enabled?: boolean | null | undefined; pinned?: boolean | null | undefined }; gives: undefined }
  extensions_update: { args: {  }; gives: number }
  file_identity: { args: { path: string }; gives: string | null }
  file_stamp: { args: { path: string }; gives: NotesStamp | null }
  file_there: { args: { path: string }; gives: boolean }
  font_families: { args: {  }; gives: FontsFamily[] }
  former_homes: { args: {  }; gives: Former }
  fresh_folder: { args: { path: string }; gives: string }
  global_keys: { args: {  }; gives: Keys }
  global_keys_change: { args: {  }; gives: undefined }
  gone_from: { args: { path: string; names: readonly string[] }; gives: string[] }
  gpu_choose: { args: { on: boolean }; gives: undefined }
  gpu_drawing: { args: {  }; gives: Drawing }
  gpu_seen: { args: { renderer?: string | null | undefined }; gives: undefined }
  hand_to_keyboard: { args: { action: StandInIn }; gives: undefined }
  has_pandoc: { args: {  }; gives: boolean }
  held_at: { args: { path: string }; gives: RealHeld | null }
  import_document: { args: { path: string }; gives: Imported }
  input_idle: { args: {  }; gives: Input | null }
  interface_zoom_choose: { args: { factor: number }; gives: undefined }
  interface_zoom_chosen: { args: {  }; gives: number }
  keep_after_move: { args: { text: string }; gives: undefined }
  kept_left: { args: {  }; gives: KeptKept | null }
  kept_taken: { args: {  }; gives: undefined }
  keyboard_into: { args: { tab: string; last: boolean }; gives: boolean }
  keyboard_wants: { args: { tab?: string | null | undefined; layers: number; said: number; press?: number | null | undefined }; gives: undefined }
  launch_ahead: { args: {  }; gives: AheadAnswer | null }
  left_heard: { args: { lock: string }; gives: undefined }
  list_paper_texts: { args: {  }; gives: PaperFile[] }
  list_snapshots: { args: { path: string }; gives: HistorySnapshot[] }
  list_spaces: { args: {  }; gives: SpacesSpace[] }
  list_themes: { args: {  }; gives: ThemeFile[] }
  list_trash: { args: {  }; gives: TrashEntry[] }
  local_image: { args: PastedIn & { bytes: Uint8Array }; gives: string }
  look_note: { args: { path: string }; gives: NotesLook }
  make_default_browser: { args: {  }; gives: undefined }
  mcp_import: { args: { picks: readonly PickIn[] }; gives: ServerView[] }
  mcp_import_scan: { args: {  }; gives: TypesFound[] }
  mcp_program: { args: {  }; gives: string }
  mcp_server_remove: { args: { id: string }; gives: undefined }
  mcp_server_restart: { args: { id: string }; gives: ServerView }
  mcp_server_save: { args: { server: ServerIn; secrets?: TypesSecretsIn | null | undefined }; gives: ServerView }
  mcp_server_sign_in: { args: { id: string }; gives: ServerView }
  mcp_server_sign_out: { args: { id: string }; gives: ServerView }
  mcp_server_switch: { args: { id: string; on: boolean }; gives: ServerView }
  mcp_servers: { args: {  }; gives: ServerView[] }
  mcp_tool_permission: { args: { id: string; tool: string; permission: TypesPermissionIn }; gives: ServerView }
  move_to_applications: { args: {  }; gives: undefined }
  new_window: { args: {  }; gives: undefined }
  note_evicted: { args: { path: string }; gives: boolean }
  notice_clear: { args: { name: string }; gives: undefined }
  notice_press_taken: { args: { id: string }; gives: undefined }
  notice_show: { args: { notice: NoticeIn }; gives: undefined }
  notices_pressed: { args: {  }; gives: NoticesPressed[] }
  notices_up: { args: {  }; gives: Up[] }
  obsidian_vault_files: { args: { vault: string }; gives: VaultFile[] }
  obsidian_vaults: { args: {  }; gives: Vault[] }
  old_engine_databases: { args: {  }; gives: string | null }
  old_engine_databases_carried: { args: {  }; gives: undefined }
  open_address: { args: { address: string }; gives: undefined }
  open_full_disk_access: { args: {  }; gives: undefined }
  open_shortcuts: { args: {  }; gives: undefined }
  opencode_background: { args: { on: boolean }; gives: undefined }
  opencode_call: { args: { method: string; path: string; body?: unknown | null | undefined }; gives: ProxyAnswer }
  opencode_download: { args: { events: Channel<EngineHeard> }; gives: undefined }
  opencode_download_cancel: { args: {  }; gives: undefined }
  opencode_engine: { args: {  }; gives: CommandsEngine }
  opencode_events_start: { args: { events: Channel<unknown> }; gives: undefined }
  opencode_events_stop: { args: {  }; gives: undefined }
  opencode_key: { args: { provider: string; key?: string | null | undefined }; gives: undefined }
  opencode_keys: { args: {  }; gives: string[] }
  opencode_restart: { args: { config: unknown; preset: PresetIn }; gives: HostStatus }
  opencode_start: { args: { config: unknown; preset: PresetIn }; gives: HostStatus }
  opencode_status: { args: {  }; gives: HostStatus }
  opencode_stop: { args: {  }; gives: HostStatus }
  outside_spaces: { args: {  }; gives: string | null }
  own_place: { args: { which: OwnPlaceIn }; gives: string }
  owner_can: { args: {  }; gives: boolean }
  owner_check: { args: { reason: string }; gives: boolean }
  page_carry: { args: { files: readonly string[]; addresses: readonly string[] }; gives: boolean }
  page_carry_end: { args: {  }; gives: undefined }
  page_carry_over: { args: { tab: string; phase: string; x: number; y: number }; gives: boolean }
  page_ready: { args: {  }; gives: undefined }
  page_scale_seen: { args: { ratio: number }; gives: undefined }
  pass_stretch: { args: { secret: string; salt: string; m: number; t: number; p: number }; gives: string }
  path_taken: { args: { path: string }; gives: boolean }
  print_page: { args: unknown & { bytes: Uint8Array }; gives: undefined }
  print_pdf: { args: WritingIn & { bytes: Uint8Array }; gives: undefined }
  pty_busy: { args: { id: string }; gives: boolean }
  pty_detach: { args: { id: string }; gives: undefined }
  pty_end: { args: { key: string }; gives: undefined }
  pty_folder: { args: { id: string }; gives: string | null }
  pty_held: { args: { key: string }; gives: boolean }
  pty_kill: { args: { id: string }; gives: undefined }
  pty_name: { args: { key: string; name: string }; gives: undefined }
  pty_program: { args: { id: string }; gives: string | null }
  pty_resize: { args: { id: string; cols: number; rows: number }; gives: undefined }
  pty_seen: { args: { id: string; bytes: number }; gives: undefined }
  pty_spawn: { args: { id: string; shell: string; folder?: string | null | undefined; cols: number; rows: number; key?: string | null | undefined; far?: FarIn | null | undefined; name?: string | null | undefined; kept?: boolean | null | undefined; output: Channel<unknown> }; gives: Spawned }
  pty_ssh: { args: { id: string }; gives: Destination | null }
  pty_take: { args: { id: string }; gives: undefined }
  pty_usage: { args: { id: string }; gives: Usage | null }
  pty_write: { args: { id: string; data: string; binary: boolean }; gives: undefined }
  purge_snapshots: { args: { days: number }; gives: number }
  purge_trash: { args: { ids: readonly string[] }; gives: undefined }
  purge_trash_older_than: { args: { age: number }; gives: undefined }
  put_back_note: { args: { path: string }; gives: undefined }
  quick_add_hide: { args: { raise: boolean }; gives: undefined }
  quick_add_key: { args: { key?: string | null | undefined }; gives: string | null }
  quick_add_tall: { args: { tall: boolean }; gives: undefined }
  read_apple_media: { args: { at: string }; gives: ArrayBuffer }
  read_apple_notes: { args: {  }; gives: AppleNotesRead }
  read_arc_sidebar: { args: { profile: string }; gives: string }
  read_asset: { args: { path: string }; gives: string }
  read_browser_file: { args: { browser: string; profile: string; file: string }; gives: string }
  read_browser_icons: { args: { browser: string; profile: string; pages: readonly string[] }; gives: string }
  read_browser_places: { args: { browser: string; profile: string }; gives: string }
  read_custom_css: { args: {  }; gives: string }
  read_file: { args: { path: string; start?: number | null | undefined; most?: number | null | undefined }; gives: ArrayBuffer }
  read_log: { args: {  }; gives: string }
  read_note: { args: { path: string }; gives: string }
  read_obsidian_file: { args: { vault: string; path: string }; gives: ArrayBuffer }
  read_paper_text: { args: { path: string }; gives: string }
  read_safari: { args: {  }; gives: string }
  read_snapshot: { args: { path: string }; gives: string }
  read_snippets: { args: {  }; gives: string }
  read_theme: { args: { path: string }; gives: string }
  read_tree: { args: { root: string; options?: TreeOptionsIn | null | undefined }; gives: TreeEntry }
  rehome_snapshots: { args: { from: string; to: string }; gives: number }
  remember_ground: { args: { colour: string; paint?: string | null | undefined }; gives: undefined }
  remember_launch: { args: { plan: AheadPlanIn }; gives: undefined }
  reminders_press_taken: { args: { press: RemindersPressedIn }; gives: undefined }
  reminders_pressed: { args: {  }; gives: RemindersPressed[] }
  reminders_quietly: { args: {  }; gives: undefined }
  reminders_set: { args: { reminders: readonly PlannedIn[]; words: WordsIn }; gives: boolean }
  remote_config_open: { args: {  }; gives: undefined }
  remote_end: { args: { host: string; key: string }; gives: undefined }
  remote_hosts: { args: {  }; gives: Hosts }
  remote_image: { args: PastedIn & { bytes: Uint8Array }; gives: string }
  remote_keep: { args: { was: RemoteKeptIn; kept: RemoteKeptIn }; gives: RemoteKept }
  remote_shell: { args: { host: string }; gives: string | null }
  remove_empty_folder: { args: { path: string }; gives: string | null }
  remove_theme: { args: { id: string }; gives: undefined }
  rename_note: { args: { from: string; to: string; hold?: boolean | null | undefined; alone?: boolean | null | undefined; arrived?: boolean | null | undefined }; gives: undefined }
  rename_space: { args: { from: string; name: string }; gives: SpacesSpace }
  restart: { args: {  }; gives: undefined }
  restore_trash: { args: { id: string }; gives: string }
  root_identity: { args: { path: string }; gives: string | null }
  root_there: { args: { path: string }; gives: boolean }
  run_pandoc: { args: { source: string; output: string; format: string; note?: string | null | undefined }; gives: string[] }
  same_pdf: { args: { from: string; space: string }; gives: string | null }
  sandbox_allow: { args: {  }; gives: undefined }
  save_asset: { args: AssetsKeptIn & { bytes: Uint8Array }; gives: string }
  scan_links: { args: { root: string }; gives: SpaceLinks }
  search_space: { args: { root: string; query: QueryQueryIn; terms: readonly string[]; limit: number; asked: TurnAskedIn; excluded: readonly string[] }; gives: SearchAnswer }
  secret_copies_forget: { args: {  }; gives: undefined }
  secret_forget: { args: { name: string }; gives: undefined }
  secret_read: { args: { name: string }; gives: string | null }
  secret_write: { args: { name: string; secret: string }; gives: undefined }
  secrets_carry: { args: { names: readonly string[] }; gives: undefined }
  set_file_times: { args: { path: string; modified: number; created?: number | null | undefined }; gives: undefined }
  set_frame: { args: { system: boolean }; gives: boolean }
  settle_outside: { args: {  }; gives: undefined }
  shortcuts_added: { args: {  }; gives: unknown[] }
  shortcuts_added_taken: { args: { id: string }; gives: undefined }
  shortcuts_left_inbox: { args: {  }; gives: string | null }
  shortcuts_offered: { args: {  }; gives: boolean }
  show_document: { args: { title: string; edited: boolean; path?: string | null | undefined }; gives: undefined }
  show_window: { args: {  }; gives: undefined }
  snapshot_note: { args: { path: string; content: string }; gives: undefined }
  space_scan: { args: { root: string; listing: Channel<SpaceWatchListing> }; gives: undefined }
  space_watch: { args: { roots: readonly string[]; news: Channel<News> }; gives: undefined }
  spaces_root: { args: {  }; gives: string }
  spell_languages: { args: { languages: readonly string[] }; gives: undefined }
  sync_store_clean_exit: { args: { clean: boolean }; gives: undefined }
  sync_store_close: { args: {  }; gives: undefined }
  sync_store_device: { args: { account: string }; gives: string | null }
  sync_store_forget: { args: { account: string }; gives: undefined }
  sync_store_open: { args: { account: string; lead?: boolean | null | undefined; device?: string | null | undefined }; gives: StoreOpened }
  sync_store_read: { args: { queries: readonly WireQueryIn[]; most: number }; gives: ArrayBuffer }
  sync_store_read_on: { args: { more: number }; gives: ArrayBuffer }
  sync_store_write: { args: PassingPieceIn & { bytes: Uint8Array }; gives: number[] | null }
  system_update: { args: { channel: string; version: string }; gives: undefined }
  take_in_outside: { args: {  }; gives: TakenIn | null }
  take_keyboard: { args: {  }; gives: undefined }
  take_startup: { args: { handed: LaunchHandedIn; shown?: number | null | undefined }; gives: One<LaunchArrived> | null }
  take_startup_uris: { args: { shown?: number | null | undefined }; gives: One<string> | null }
  terminal_history_forget: { args: { space?: string | null | undefined; key?: string | null | undefined }; gives: undefined }
  terminal_history_read: { args: { space?: string | null | undefined; key: string }; gives: History | null }
  terminal_history_write: { args: { space?: string | null | undefined; key: string; history: HistoryIn }; gives: undefined }
  terminal_sessions: { args: {  }; gives: TerminalShown[] }
  terminal_shells: { args: {  }; gives: ShellsShell[] }
  terminal_tmux: { args: {  }; gives: TmuxFound[] }
  this_app: { args: {  }; gives: ThisApp }
  time_sense: { args: {  }; gives: Sensed }
  touchpad_pan: { args: { on: boolean }; gives: undefined }
  trace_startup: { args: { origin: number; steps: readonly TraceSaidIn[]; facts?: string | null | undefined }; gives: undefined }
  trash_item: { args: { path: string; kind: string; alone?: boolean | null | undefined; arrived?: boolean | null | undefined; was?: WasIn | null | undefined; held?: Record<string, number> | null | undefined }; gives: Took<TrashEntry> }
  trash_words: { args: { path: string; content: string }; gives: TrashEntry }
  tray_keep: { args: { on: boolean }; gives: undefined }
  unshown_in: { args: { path: string }; gives: InFolder[] }
  update_install: { args: { channel: string; closing: boolean }; gives: boolean }
  update_look: { args: { channel: string }; gives: string | null }
  update_settled: { args: {  }; gives: undefined }
  warm_search: { args: { root: string }; gives: Warmth }
  wear_page_styles: { args: { css: string }; gives: undefined }
  web_certificate: { args: { tab: string; address: string }; gives: Certificate | null }
  web_clear: { args: { stores: readonly (string | null)[]; clearing: ClearingIn; sites?: readonly string[] | null | undefined }; gives: undefined }
  web_clip: { args: { tab: string; selection: boolean }; gives: Clipped }
  web_close: { args: { tab: string; keep: boolean }; gives: undefined }
  web_copy: { args: { from: string; into: string; origins: readonly string[] }; gives: undefined }
  web_devtools: { args: { tab: string }; gives: undefined }
  web_dialog_answer: { args: { id: number; ok: boolean; text?: string | null | undefined; user?: string | null | undefined }; gives: undefined }
  web_download_cancel: { args: { id: number }; gives: undefined }
  web_download_open: { args: { id: number; withSystem: boolean }; gives: undefined }
  web_downloads: { args: {  }; gives: DownloadsDownload[] }
  web_drop: { args: { store: string; sites?: readonly string[] | null | undefined }; gives: boolean }
  web_find: { args: { tab: string; term: string; look: WebFindLookIn }; gives: undefined }
  web_find_stop: { args: { tab: string }; gives: undefined }
  web_ground: { args: { ground: string }; gives: undefined }
  web_keys_app: { args: { keys: readonly AppKeyIn[] }; gives: undefined }
  web_keys_take: { args: { chords: readonly WebKeysAskedIn[] }; gives: boolean }
  web_look: { args: { tab: string }; gives: WebTabsLook }
  web_menu_pick: { args: { id: number; command?: number | null | undefined }; gives: undefined }
  web_merge: { args: { from: string; origins: readonly string[] }; gives: undefined }
  web_mute: { args: { tab: string; muted: boolean }; gives: undefined }
  web_navigate: { args: { tab: string; url: string }; gives: undefined }
  web_open: { args: { tab: string; url: string; pane: PaneIn; revived: RevivedIn; profile: WebTabsProfileIn; ground?: string | null | undefined }; gives: Layering }
  web_page_ui: { args: { kinds: readonly string[] }; gives: undefined }
  web_pass_fill: { args: { tab: string; frame: string; origin: string; form: string; values: Record<string, string>; submit: boolean }; gives: boolean }
  web_pause: { args: { tab: string; paused: boolean }; gives: boolean }
  web_permission_answer: { args: { id: number; allow: boolean }; gives: undefined }
  web_place: { args: { tab: string; pane: PaneIn; visible: boolean; takes: boolean; frame?: WebFollowFrameIn | null | undefined; cut?: CutIn | null | undefined; corner?: FootIn | null | undefined }; gives: Layering }
  web_print: { args: { tab: string }; gives: undefined }
  web_shot: { args: { tab: string; quick?: boolean | null | undefined }; gives: string | null }
  web_step: { args: { tab: string; step: WebTabsStepIn; by?: number | null | undefined }; gives: undefined }
  web_tint: { args: { tab: string }; gives: Tinted }
  web_trail: { args: { tab: string }; gives: [string[], number] }
  web_unfill: { args: { tab: string }; gives: undefined }
  web_watch_drawing: { args: { tab: string; on: boolean; width?: number | null | undefined }; gives: undefined }
  web_zoom: { args: { tab: string; factor: number }; gives: undefined }
  window_frame: { args: {  }; gives: undefined }
  window_fullscreen: { args: { on: boolean }; gives: undefined }
  window_in_front: { args: {  }; gives: boolean }
  window_is_fullscreen: { args: {  }; gives: boolean }
  window_move_resize: { args: { edge?: string | null | undefined; at?: WindowDragPressedIn | null | undefined }; gives: undefined }
  working_scan: { args: { root: string; listing: Channel<SpaceWatchListing> }; gives: undefined }
  working_unwatch: { args: { root: string }; gives: undefined }
  working_watch: { args: { root: string; news: Channel<News> }; gives: undefined }
  write_bytes: { args: NotesWrittenIn & { bytes: Uint8Array }; gives: Took<string> }
  write_log: { args: { level: string; message: string; at: string }; gives: undefined }
  write_note: { args: { path: string; content: string; arrived?: boolean | null | undefined; was: OverIn }; gives: Took<string> }
  write_own: { args: NotesNamedIn & { bytes: Uint8Array }; gives: undefined }
  write_paper_text: { args: { path: string; content: string }; gives: undefined }
  write_picked: { args: NotesNamedIn & { bytes: Uint8Array }; gives: undefined }
  write_theme: { args: { id: string; css: string }; gives: string }
}
export interface Wires {
  'explorer://changed': Changed
  'explorer://found': Finding
  'explorer://progress': Progress
  'opencode-engine': EngineHeard
  'orden://agent': VerbsEvent
  'orden://ai-accounts': null
  'orden://automation': EndpointAsking
  'orden://crash-report': null
  'orden://extension-popup': PopupSaid
  'orden://extensions': null
  'orden://global-keys': null
  'orden://icloud': Fetching
  'orden://keyboard-left-page': KeyboardLeft
  'orden://keyboard-lent': null
  'orden://left': null
  'orden://mcp': null
  'orden://notice': null
  'orden://open-pages': null
  'orden://open-pdfs': null
  'orden://open-url': null
  'orden://pass-forms': WebPassPlaced<Forms>
  'orden://pass-mark': WebPassPlaced<WebPassMark>
  'orden://pass-submitted': WebPassPlaced<Submitted>
  'orden://quit': null
  'orden://quit-hold': null
  'orden://reminder': null
  'orden://search-hits': SearchBatch
  'orden://shortcuts-added': null
  'orden://touchpad': Fingers
  'orden://touchpad-pan': Pan
  'orden://update-settle': null
  'orden://web-blocked': Blocked
  'orden://web-chosen': Chosen
  'orden://web-dialog': WebAsksAsked<WebAsksDialog>
  'orden://web-dialog-gone': Gone
  'orden://web-download': DownloadsDownload
  'orden://web-drew': Drew
  'orden://web-found': WebFindFound
  'orden://web-icon': Iconed
  'orden://web-key': WebKeysPressed
  'orden://web-menu': WebAsksAsked<Menu>
  'orden://web-open': WebTabsOpening
  'orden://web-page': WebPageHeard
  'orden://web-painted': Painted
  'orden://web-passed': Passed
  'orden://web-permission': WebAsksAsked<WebAsksPermission>
  'orden://web-permission-gone': Gone
  'orden://web-pointer': Pointed
  'orden://web-swipe': Swiped
  'orden://web-tab': WebTabsMoved
  'orden://web-unplayable': WebMediaHeard
}
