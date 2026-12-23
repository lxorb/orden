import type { PaletteHosts } from '@orden/contracts'
import { isDesktop } from '../../platform/src/api'
import { connectTo, openAll, openRemote } from './api'
import { destinationOf, type Host, hostFor, said } from './remote/hosts'

let known: readonly Host[] = []
export const hosts: PaletteHosts = {
  list: async () => {
    const { remote } = await import('./remote/hosts.svelte')
    await remote.refresh()
    known = remote.hosts
    return known
  },
  wanted: (term) => {
    const wanted = isDesktop ? destinationOf(term) : null
    return wanted && !hostFor(known, wanted) ? { wanted, said: said(wanted) } : null
  },
  open: (id) => void openRemote(id),
  openAll: (ids) => void openAll(ids),
  connect: (wanted) => void connectTo(wanted),
}
