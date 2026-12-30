import { sayNotice } from '@orden/contracts'
import type { LinkedPlace } from '@orden/markdown/links'
import { quietly } from './asked'
import { openExternal, openOwn } from './tauri'

const UNOPENABLE = 'This link can’t be opened'
export async function openOutside(href: string): Promise<void> {
  if (!(await openExternal(href).catch(quietly))) sayNotice(UNOPENABLE)
}
export async function openInOrden({ target, heading, block }: LinkedPlace): Promise<void> {
  if (!target) {
    sayNotice(UNOPENABLE)
    return
  }
  const asked = new URLSearchParams({ path: target, ...(heading && { heading }), ...(block && { block }) })
  await openOwn(`orden://open?${asked.toString()}`).catch((error: unknown) => {
    quietly(error)
    sayNotice('Could not open Orden.')
  })
}
