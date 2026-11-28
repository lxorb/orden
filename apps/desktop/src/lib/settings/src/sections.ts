import { type SettingsSectionId, settingsPartsIn } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { hiddenKinds, opencodeOn } from '../../gates/src/api'
import { modes } from '../../modes/src/api'
import { isDesktop } from '../../platform/src/api'
import { viewport } from '../../ui-kit/src/api'

export interface Item {
  id: SettingsSectionId
  label: string
  title?: string
}
export const ICONS: Record<string, string> = {
  general:
    'M8 5.87a2.13 2.13 0 1 0 0 4.27 2.13 2.13 0 1 0 0 -4.27zM12.93 10a1.13 1.13 0 0 0 .23 1.25l.04 .04a1.33 1.33 0 1 1 -1.89 1.89l-.04 -.04a1.13 1.13 0 0 0 -1.25 -.23 1.13 1.13 0 0 0 -.69 1.04V14a1.33 1.33 0 1 1 -2.67 0v-.06A1.13 1.13 0 0 0 5.93 12.87a1.13 1.13 0 0 0 -1.25 .23l-.04 .04a1.33 1.33 0 1 1 -1.89 -1.89l.04 -.04A1.13 1.13 0 0 0 3.07 10a1.13 1.13 0 0 0 -1.04 -.69H2a1.33 1.33 0 1 1 0 -2.67h.06A1.13 1.13 0 0 0 3.13 5.93a1.13 1.13 0 0 0 -.23 -1.25l-.04 -.04a1.33 1.33 0 1 1 1.89 -1.89l.04 .04A1.13 1.13 0 0 0 6 3.07a1.13 1.13 0 0 0 .69 -1.04V2a1.33 1.33 0 1 1 2.67 0v.06A1.13 1.13 0 0 0 10.07 3.13a1.13 1.13 0 0 0 1.25 -.23l.04 -.04a1.33 1.33 0 1 1 1.89 1.89l-.04 .04A1.13 1.13 0 0 0 12.93 6a1.13 1.13 0 0 0 1.04 .69H14a1.33 1.33 0 1 1 0 2.67h-.06a1.13 1.13 0 0 0 -1.01 .67z',
  members:
    'M6 7.6a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6zM1.8 13.5a4.2 4.2 0 0 1 8.4 0M10.6 3.2a2.3 2.3 0 0 1 0 4.3M12 9.6a4.2 4.2 0 0 1 2.2 3.9',
  space: 'M3 2.5h10a.5.5 0 0 1 .5.5v10a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5zM5 6h6M5 9h4',
  editor: 'M2 12.6l1.6-.4 8-8a1.4 1.4 0 0 0-2-2l-8 8zM2 14.2h12',
  kinds: 'M2.5 2.5h4.5v4.5H2.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5H2.5zM11.25 9v4.5M9 11.25h4.5',
  shortcuts: 'M2 4.5h12v7H2zM4.4 7h.01M6.9 7h.01M9.4 7h.01M11.9 7h.01M5.4 9.4h5.2',
  mobile: 'M5 1.8h6a1 1 0 0 1 1 1v10.4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V2.8a1 1 0 0 1 1-1zM4 11h8',
  appearance:
    'M8 1.8a6.2 6.2 0 1 0 0 12.4c.9 0 1.4-.6 1.4-1.3 0-.8-.7-1.2-.7-1.9 0-.5.4-.9 1-.9h1.1a3.4 3.4 0 0 0 3.4-3.4c0-2.8-2.8-4.9-6.2-4.9zM5 7.4a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8zM8 5.6a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8zM11 7.4a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8z',
  account: 'M8 8.4a2.9 2.9 0 1 0 0-5.8 2.9 2.9 0 0 0 0 5.8zM2.6 14a5.4 5.4 0 0 1 10.8 0',
  llm: 'M5 2.5h6a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8.5L5.5 14v-2.5H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z',
  ai: 'M6 2.2l1.1 2.9L10 6.2 7.1 7.3 6 10.2 4.9 7.3 2 6.2l2.9-1.1zM11.5 9.2l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6z',
  agents:
    'M4.5 6h7a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 11.5v-4A1.5 1.5 0 0 1 4.5 6zM8 6V3.6M8 3.4h.01M6.2 9.3v.4M9.8 9.3v.4',
  sync: 'M13.2 7a5.3 5.3 0 0 0-9.1-2.6L2.8 5.7M2.8 9a5.3 5.3 0 0 0 9.1 2.6l1.3-1.3M2.8 3v2.7h2.7M13.2 13v-2.7h-2.7',
  trash: 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8M6.5 7v4M9.5 7v4',
  archived: 'M2 3h12v3H2zM3 6v7a.5.5 0 0 0 .5.5h9a.5.5 0 0 0 .5-.5V6M6.5 8.5h3',
  import: 'M8 2.5v8M5 7.5l3 3 3-3M2.5 10v2.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V10',
  opencode: 'M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5M9 3L7 13',
  experimental: 'M6.5 2h3M7 2v4.2L3.2 12.6a1 1 0 0 0 .9 1.4h7.8a1 1 0 0 0 .9-1.4L9 6.2V2M4.6 10h6.8',
  terminal: 'M2.5 3h11v10h-11zM5 6.5l2 1.5-2 1.5M8.5 10h2.5',
  browser:
    'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM2 8h12M8 2c1.8 1.8 2.6 3.8 2.6 6S9.8 12.2 8 14M8 2C6.2 3.8 5.4 5.8 5.4 8s.8 4.2 2.6 6',
}
function terminals(): boolean {
  const local = isDesktop && (hiddenKinds.offers('terminal') || hiddenKinds.offers('remote'))
  return local || (account.user !== null && hiddenKinds.offers('online'))
}
const members = () => settingsPartsIn('members').some((part) => part.shown())
export const GROUP_NAMES = ['Account', 'Space', 'App', 'Data']
export function sectionGroups(): Item[][] {
  return [
    [
      { id: 'account', label: 'Account' },
      ...(account.user ? [{ id: 'sync' as SettingsSectionId, label: 'Sync' }] : []),
    ],
    [
      { id: 'space', label: 'General', title: 'Space' },
      ...(members() ? [{ id: 'members' as SettingsSectionId, label: 'Members' }] : []),
    ],
    [
      { id: 'general', label: 'General' },
      { id: 'editor', label: 'Editor' },
      { id: 'kinds', label: 'Note types' },
      { id: 'shortcuts', label: 'Shortcuts' },
      ...(viewport.touch || modes.mobileSeen ? [{ id: 'mobile' as SettingsSectionId, label: 'Mobile' }] : []),
      { id: 'appearance', label: 'Appearance' },
      ...(isDesktop ? [{ id: 'browser' as SettingsSectionId, label: 'Browser' }] : []),
      ...(__AI__ ? [{ id: 'ai' as SettingsSectionId, label: 'AI' }] : []),
      ...(__AI__ && opencodeOn() ? [{ id: 'opencode' as SettingsSectionId, label: 'OpenCode' }] : []),
      ...(terminals() ? [{ id: 'terminal' as SettingsSectionId, label: 'Terminal' }] : []),
      { id: 'experimental', label: 'Experimental' },
    ],
    [
      { id: 'trash', label: 'Recently deleted' },
      { id: 'archived', label: 'Archived spaces' },
      { id: 'import', label: 'Import files' },
    ],
  ]
}
