import { isTodos } from '../../tab-kinds/src/api'
import { workspace } from '../../workspace/src/api'
import { openTodos } from './open'

export function showTodos(): void {
  const here = workspace.tabHere(isTodos)
  if (here) workspace.activate(here.id)
  else openTodos()
}
