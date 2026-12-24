import type { Importer, NotesBrought, NotesFrom } from '@orden/contracts'
import { message } from '../../ui-kit/src/api'
import { BROWSER_NAMES, foundBrowsers, listedBrowsers } from './browsers'
import { onMac } from './folder-name'
import { migrating } from './migrating.svelte'
import { zenProfiles } from './zen-profiles'

function broughtFrom(how: NotesFrom): Promise<NotesBrought> {
  switch (how) {
    case 'vault':
      return migrating.onlyVault()
    case 'folder':
      return migrating.folder()
    case 'files':
      return migrating.files()
    case 'apple':
      return onMac() ? migrating.appleNotes() : migrating.folder()
  }
}
export async function notes(how: NotesFrom): Promise<NotesBrought> {
  try {
    return await broughtFrom(how)
  } catch (error) {
    return { picked: true, trouble: message(error, 'That import could not be written.') }
  }
}
export async function here(): Promise<ReadonlySet<Importer>> {
  const ids = (await listedBrowsers()).map((one) => one.id)
  return new Set(ids.filter((id): id is Importer => id === 'zen' || id in BROWSER_NAMES))
}
const coming = new Map<Importer, Promise<string[]>>()
export function browser(importer: Importer): Promise<string[]> {
  const mine = coming.get(importer) ?? broughtOf(importer).finally(() => coming.delete(importer))
  coming.set(importer, mine)
  return mine
}
async function broughtOf(importer: Importer): Promise<string[]> {
  const brought: Promise<NotesBrought>[] = []
  if (importer === 'zen') for (const profile of await zenProfiles()) brought.push(migrating.zenProfile(profile))
  else {
    const profiles = (await foundBrowsers()).find((one) => one.browser === importer)?.profiles ?? []
    for (const profile of profiles) brought.push(migrating.browserProfile(profile, profiles.length > 1))
  }
  return (await Promise.all(brought)).flatMap(({ trouble }) => trouble ?? [])
}
