import { pressLoaded } from '@orden/contracts'
import type { TreeHost } from '../../tree/src/api'
import { samePath } from '../../platform/src/api'
import { menu } from '../../ui-kit/src/api'
import { rowMenus } from '../../row-menu/src/api'
import { workspace } from '../../workspace/src/api'

export const ownTree: TreeHost = {
  own: true,
  get away() {
    return !samePath(workspace.tree?.path, workspace.activeSpace?.root)
  },
  get root() {
    return workspace.activeSpace?.root
  },
  get active() {
    return workspace.active?.path ?? null
  },
  get selection() {
    return workspace.selection
  },
  isExpanded: (path) => workspace.isExpanded(path),
  toggleFolder: (path) => workspace.toggleFolder(path),
  openRow: (path, how) => workspace.openRow(path, how),
  rootHolding: (path) => workspace.rootHolding(path),
  listAt: (root) => workspace.device.listAt(root),
  setListAt: (root, top) => workspace.device.setListAt(root, top),
  showMenu: (event, entry, title) =>
    void pressLoaded(rowMenus).then(({ rowMenu }) => menu.show('names', event, rowMenu(entry), { title })),
  isSelected: (path) => workspace.isSelected(path),
  select: (path) => workspace.select(path),
  toggleSelect: (path) => workspace.toggleSelect(path),
  selectRange: (path) => workspace.selectRange(path),
  extendSelection: (from, to) => workspace.extendSelection(from, to),
  clearSelection: () => workspace.clearSelection(),
}
