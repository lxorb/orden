import { parts as documents } from './documents/src/api'
import { parts as fileUndo } from './file-undo/src/api'
import { parts as linkFormat } from './link-format/src/api'
import { parts as linkIndex } from './link-index/src/api'
import { parts as platform } from './platform/src/api'
import { parts as protect } from './protect/src/api'
import { parts as protectUi } from './protect-ui/src/api'
import { parts as scratchpad } from './scratchpad/src/api'
import { parts as session } from './session/src/api'
import { parts as sharing } from './sharing/src/api'
import { parts as spaces } from './spaces/src/api'
import { parts as syncLeft } from './sync-left/src/api'
import { parts as tree } from './tree/src/api'
import { parts as workspace } from './workspace/src/api'

export const noteParts = () =>
  Promise.all([
    documents(),
    fileUndo(),
    linkFormat(),
    linkIndex(),
    platform(),
    protect(),
    protectUi(),
    scratchpad(),
    session(),
    sharing(),
    spaces(),
    syncLeft(),
    tree(),
    workspace(),
    import('./archive/src/api').then((one) => one.parts()),
    __ORDEN_APP__ === 'orden' ? import('./tasks-model/src/api').then((one) => one.parts()) : undefined,
    import('./trash/src/api').then((one) => one.parts()),
  ])
