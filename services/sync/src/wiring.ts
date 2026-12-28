import { wire } from './sync-server/src/api'
import { requireWhoever, sendCode } from './sync-server-accounts/src/api'
import { previewPublished } from './sync-server-blog/src/api'
import { askChat, chatsRevoked, closeChats, eraseChats, linkPointer, pointedAgain } from './sync-server-chats/src/api'
import {
  endingTerm,
  endTerms,
  eraseMachines,
  machinesRevoked,
  machinesSignedOut,
  tellEnded,
} from './sync-server-machines/src/api'
import { withdrawIssues } from './sync-server-feedback/src/api'
import { PASS_ERASED } from './sync-server-pass/src/api'

wire({
  accounts: { whoever: requireWhoever, sendCode },
  blog: { previewPublished },
  chats: { askChat, chatsRevoked, closeChats, eraseChats, linkPointer, pointedAgain },
  feedback: { withdrawIssues },
  machines: { endingTerm, endTerms, eraseMachines, machinesRevoked, machinesSignedOut, tellEnded },
  pass: { erased: PASS_ERASED },
})
