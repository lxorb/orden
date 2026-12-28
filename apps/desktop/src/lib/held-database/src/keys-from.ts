const nothing = () => IDBKeyRange.bound('', '\0', true, true)
export const keysFrom = <Key extends IDBValidKey>(from: Key, before: Key): IDBKeyRange =>
  indexedDB.cmp(from, before) < 0 ? IDBKeyRange.bound(from, before, false, true) : nothing()
