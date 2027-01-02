import { sayNotice } from '@orden/contracts'
import type { LinkedPlace } from '@orden/markdown/links'
import { quietly } from './asked'
import { openExternal, openOwn } from './tauri'

export const cannotOpen = () => sayNotice('This link can’t be opened')
export const cannotFind = () => sayNotice('Could not find this note.')
export async function openOutside(href: string): Promise<void> {
  if (!(await openExternal(href).catch(quietly))) cannotOpen()
}
export async function openInOrden({ target, heading, block }: LinkedPlace): Promise<void> {
  if (!target) {
    cannotOpen()
    return
  }
  const asked = new URLSearchParams({ path: target, ...(heading && { heading }), ...(block && { block }) })
  await openOwn(`orden://open?${asked.toString()}`).catch((error: unknown) => {
    quietly(error)
    sayNotice('Could not open Orden.')
  })
}
