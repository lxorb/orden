interface SharingSpacesPort {
  readonly listed: (still: () => boolean) => Promise<void>
}
export interface SpaceMade {
  readonly id: string
  readonly root: string
}
interface SpacesArchivedPort {
  readonly listed: () => Promise<void>
  readonly made: (spaces: readonly SpaceMade[]) => Promise<void>
}
export interface SharingPorts {
  readonly 'sharing.spaces': SharingSpacesPort
  readonly 'spaces.archived': SpacesArchivedPort
}
