import { protection } from './protect/src/api'
import { needPort, providePort, type SpaceLook, unawaited } from '@orden/contracts'
import { folderOf, listedSpaceAt, within } from './platform/src/api'
import { outsideHearing, workspace, howFor } from './workspace/src/api'
import { forgetRootsMoved, rootsMoved } from './workspace/src/roots-moved'
import { hearWrites } from './file-writes/src/api'
import { isCarried, isShared, othersWords } from './sharing/src/api'

workspace.sharedRoot = isShared
protection.beside = othersWords
workspace.fileOps.doneBy(async (op, run) => {
  const client = await import('./sync-client/src/api').catch(() => null)
  await (client ? client.runner.doer(op, run) : run())
})
const { holdingAll } = workspace.fileOps
workspace.fileOps.holdingAll = async (wheres, run) => {
  const client = await import('./sync-client/src/api').catch(() => null)
  await (client ? client.runner.holder : holdingAll)(wheres, run)
}
protection.seesFiles((path) =>
  workspace.files.filter((one) => within(folderOf(path), one.path) !== null).map((one) => one.path),
)
providePort('hub.device', {
  deviceOf: async (account) => (await import('./sync-client/src/api')).runner.deviceOf(account),
  name: async () => (await import('./collab/src/api')).deviceName('Browser'),
})
providePort('sync.pairing', {
  pairSpaces: async (by, pairing) => (await import('./space-pairing/src/api')).pairSpaces(by, pairing),
  placedApart: async (root, spaceId) => (await import('./space-pairing/src/api')).placedApart(root, spaceId),
})
providePort('sync.workspace', {
  get spaces() {
    return workspace.spaces
  },
  get shownSpaces() {
    return workspace.shownSpaces
  },
  get tree() {
    return workspace.wholeTree
  },
  get activeSpace() {
    return workspace.activeSpace
  },
  get activePath() {
    return workspace.active?.path ?? null
  },
  get openNotes() {
    return workspace.openNotes
  },
  entryAt: (path) => workspace.entryAt(path),
  rootHolding: (path) => workspace.rootHolding(path),
  listedSpaceAt: (root) => Promise.resolve(listedSpaceAt(root)),
  locked: (path) => protection.locked(path),
  copied: (from, to, root, into) => protection.copied(from, to, root, into),
  carried: isCarried,
  carries: othersWords.copied,
  open: (path) => workspace.open(path),
  openBehind: (path) => workspace.openRow(path, howFor('behind')),
  lookSpace: async (path) => needPort('backend.web').invoke<SpaceLook>('look_space', { path }),
  dropSpace: (root, look) => workspace.dropSpace(root, look),
  loadTree: () => workspace.loadTree(),
  writeNow: () => workspace.writeNow(),
  writesSettled: () => workspace.writesSettled(),
  arrived: (path) => workspace.arrived(path),
  fileCame: (path, kind, back) => workspace.fileCame(path, kind, back),
  revived: (path, back) => workspace.revived(path, back),
  fileWritten: (path) => {
    void import('./pdf/src/api').then((pdf) => {
      pdf.sheetArrived(path)
      pdf.paperRewritten(path)
    })
  },
  fileMoved: (from, to, kind) => workspace.fileMoved(from, to, kind, { arrived: true }),
  fileGone: (path, kind, back) => {
    workspace.keepUnsavedUnder(path)
    return workspace.fileGone(path, kind, back)
  },
  showsMove: (from, to) => workspace.showsMove(from, to),
  heardGone: (path) => workspace.heardGone(path),
  undoneMoved: (from, to) => workspace.undone.moved(from, to),
  holdingWrites: (path, run, stalled) => workspace.holdingWrites(path, run, stalled),
  placeBy: (positioned) => workspace.arranged.placeBy(positioned),
  placesFrom: (root) => workspace.arranged.fromPlaces(root),
  repositioned: () => workspace.arranged.repositioned(),
  describeBy: (describing) => workspace.itemMeta.describeBy(describing),
  describes: (root) => workspace.itemMeta.describes(root),
  metaFromEngine: (root) => workspace.itemMeta.fromEngine(root),
  notesDescribed: async (root) => {
    const { moveOwnKeysSoon } = await import('./workspace/src/own-keys-moved')
    unawaited(moveOwnKeysSoon(root, workspace, true))
    const { keepSetextMarked } = await import('./workspace/src/setext')
    keepSetextMarked(workspace, root)
    const { keepTitlesMarked } = await import('./workspace/src/titles-moved')
    keepTitlesMarked(workspace, root)
  },
  spaceUnpaired: async (root) => {
    const { moveOwnKeysSoon } = await import('./workspace/src/own-keys-moved')
    unawaited(moveOwnKeysSoon(root, workspace, false))
  },
  hearWrites: (hearing) => hearWrites(hearing),
  rootMoves: () => rootsMoved(),
  forgetRootMoves: () => forgetRootsMoved(),
  hearSpaces: async (heard) => (await outsideHearing()).theWatch.heardBy(heard),
  heardOutside: (news) => unawaited(outsideHearing().then(({ heardNews }) => heardNews(news))),
})
