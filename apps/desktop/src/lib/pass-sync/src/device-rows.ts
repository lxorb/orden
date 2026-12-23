import { changeMeta, readItem, readItems, readKeyring, readMeta, readVersions, readVaults } from './local'
import type { DeviceRows } from './synced'

export const deviceRows: DeviceRows = {
  keyring: readKeyring,
  vaults: readVaults,
  items: readItems,
  item: readItem,
  versions: readVersions,
  read: readMeta,
  change: changeMeta,
}
