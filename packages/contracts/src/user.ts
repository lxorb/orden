export type SpaceRole = 'owner' | 'write' | 'read'
interface SigningOutPort {
  signOut(): Promise<void>
}
export interface AccountPorts {
  readonly 'account.signingOut': SigningOutPort
}
