import Plus from 'lucide/dist/esm/icons/plus.mjs'
import RotateCcw from 'lucide/dist/esm/icons/rotate-ccw.mjs'
import X from 'lucide/dist/esm/icons/x.mjs'
import { DIVIDER, type MenuEntry } from '../../ui-kit/src/api'
import { shortcuts } from '../../shortcuts/src/api'
import { workspace } from '../../workspace/src/api'

export function stripMenu(paneId: string): MenuEntry[] {
  return [
    {
      label: 'New tab',
      icon: Plus,
      hint: shortcuts.hint('app.new-kind'),
      run: () => workspace.newTab(paneId),
    },
    {
      label: 'Reopen closed tab',
      icon: RotateCcw,
      hint: shortcuts.hint('app.reopen'),
      disabled: !workspace.closed.any,
      run: () => {
        workspace.focusPane(paneId)
        void workspace.reopenClosed()
      },
    },
    DIVIDER,
    {
      label: 'Close all tabs',
      icon: X,
      hint: shortcuts.hint('app.close-all'),
      disabled: workspace.closesAllIn(paneId) === 0,
      run: () => void workspace.closeAllIn(paneId),
    },
  ]
}
