export interface SharingSpacesPort {
  readonly listed: (still: () => boolean) => Promise<void>
}
interface SpacesArchivedPort {
  readonly listed: () => Promise<void>
}
export interface SharingPorts {
  readonly 'sharing.spaces': SharingSpacesPort
  readonly 'spaces.archived': SpacesArchivedPort
}
