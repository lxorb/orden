import { whenLoaded } from '@orden/contracts'
import { lookIn, type Look } from '@orden/sync-core'
import { untrack } from 'svelte'
import { FIRST_LOOK, SHARED, theme } from '../../theme/src/api'
import { carried } from './carried'
import { LookSync } from './look-sync'
import { OwedMark } from './owed-mark'
import { weekOwed } from './week'

const HOLDER = 'orden:look-holder'
const LOOK_AGAIN = 30_000
export interface Following {
  wearable?: (look: Look) => Look
  picksNoTheme?: boolean
  resumes?: boolean
}
let started = false
export async function syncLook(following: Following = {}): Promise<void> {
  if (started) return
  started = true
  const [{ account, api, heardSettings, turnedDown }, { hub }, { forget, keep, keepJson, stored, storedText }] =
    await Promise.all([import('../../accounts/src/api'), import('../../hub/src/api'), import('../../platform/src/api')])
  const wearable = following.wearable ?? ((look: Look) => look)
  const looks = new LookSync({
    owing: new OwedMark('orden:look-owed', account, {
      read: stored,
      write: keepJson,
      drop: forget,
    }),
    token: () => account.accountToken,
    who: () => account.user?.id ?? null,
    holder: {
      read: () => storedText(HOLDER),
      write: (who) => keep(HOLDER, who),
    },
    plain: () => ({
      theme: FIRST_LOOK.theme,
      scheme: 'system',
      values: { [SHARED]: { accent: FIRST_LOOK.accent } },
      css: '',
    }),
    look: () => (following.picksNoTheme ? carried(theme.look(), lookIn(heardSettings()?.look)) : theme.look()),
    wear: (look) => theme.wearLook(wearable(look)),
    read: async (token) => {
      const { settings } = await api.settings(token)
      whenLoaded(weekOwed, (week) => {
        if (account.accountToken === token) week.receiveWeekStart(settings)
      })
      return settings
    },
    save: (token, look) =>
      api.saveSettings(token, { look }).catch((error: unknown) => {
        if (!turnedDown(error)) throw error
      }),
  })
  const adopt = () => {
    const token = account.accountToken
    if (token) void looks.adopt(token)
  }
  theme.picked(() => looks.picked())
  account.forgetWithSession(() => looks.forget())
  hub.on('settings', adopt)
  hub.opened(adopt)
  if (following.resumes) {
    const shown = () => {
      if (document.visibilityState === 'visible') adopt()
    }
    document.addEventListener('visibilitychange', shown)
    setInterval(() => {
      if (hub.state !== 'open') shown()
    }, LOOK_AGAIN)
  }
  $effect.root(() => {
    $effect(() => {
      const token = account.accountToken
      untrack(() => {
        if (token) void looks.adopt(token)
      })
    })
  })
}
export function followAccountLook(): Promise<void> {
  return syncLook({ picksNoTheme: true, resumes: true })
}
