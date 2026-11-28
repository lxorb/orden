import { OPENCODE_GROUPS, settingFieldsIn } from '@orden/contracts'
import type { Pane } from './fields'

export function opencodePane(): Pane {
  return {
    id: 'opencode',
    label: 'OpenCode',
    groups: OPENCODE_GROUPS.map((title) => ({ title, fields: settingFieldsIn('opencode', title) })).filter(
      (group) => group.fields.length > 0,
    ),
  }
}
