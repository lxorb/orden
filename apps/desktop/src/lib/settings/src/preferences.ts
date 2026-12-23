import { OPENCODE_GROUPS, settingFieldsIn } from '@orden/contracts'
import type { EditorView } from '@orden/editor'
import { generalPane } from './general-pane'
import { editorPane } from './editor-pane'
import { spellingGroups } from './spelling-pane'
import { kindsPane } from './kinds-pane'
import { markdownGroups } from './markdown-pane'
import { appearancePane } from './appearance-pane'
import { experimentalPane } from './experimental-pane'
import { browserPane } from './browser-pane'
import { syncPane } from './sync-pane'
import { type Field, type Pane, put, type Value } from './fields'
import { sections } from './sections'
import { changed } from '../../usage/src/api'
import { isDesktop } from '../../platform/src/api'

export function preferences(view?: EditorView): Pane[] {
  const offered = new Set<string>(sections().map((one) => one.id))
  return declaredPanes(view)
    .filter((pane) => offered.has(pane.id))
    .map((pane) => ({
      ...pane,
      groups: pane.groups
        .map((group) => ({ ...group, fields: group.fields.filter((one) => one.shown?.() !== false).map(tallied) }))
        .filter((group) => group.fields.length),
    }))
}
function tallied(field: Field): Field {
  if (!['switch', 'select', 'segmented', 'swatches'].includes(field.kind)) return field
  const set = (value: Value) => {
    changed(field.key, value)
    put(field, value)
  }
  return { ...field, set } as Field
}
export function declaredPanes(view?: EditorView): Pane[] {
  const editor = editorPane(view)
  return [
    syncPane(),
    generalPane(),
    { ...editor, groups: [...editor.groups, ...markdownGroups(view), ...spellingGroups(view)] },
    kindsPane(),
    appearancePane(),
    browserPane(),
    {
      id: 'terminal',
      label: 'Terminal',
      groups: isDesktop ? [{ title: '', fields: settingFieldsIn('terminal', 'Terminal') }] : [],
    },
    experimentalPane(),
    {
      id: 'opencode',
      label: 'OpenCode',
      groups: OPENCODE_GROUPS.map((title) => ({ title, fields: settingFieldsIn('opencode', title) })),
    },
  ]
}
