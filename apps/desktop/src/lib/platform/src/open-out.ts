import { sayNotice } from '@orden/contracts'
import { quietly } from './asked'
import { openExternal, openOwn } from './tauri'

const UNOPENABLE = 'This link can’t be opened'
export async function openOutside(href: string): Promise<void> {
  if (!(await openExternal(href).catch(quietly))) sayNotice(UNOPENABLE)
}
export async function openInOrden(note: string): Promise<void> {
  if (!note) {
    sayNotice(UNOPENABLE)
    return
  }
  await openOwn(`orden://open?path=${encodeURIComponent(note)}`).catch((error: unknown) => {
    quietly(error)
    sayNotice('Could not open Orden.')
  })
}
