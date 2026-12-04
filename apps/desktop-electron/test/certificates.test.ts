import { describe, expect, it } from 'vitest'
import { chainOf, partyOf, serialOf } from '../src/certificates'

const SELF = `-----BEGIN CERTIFICATE-----
MIIBvDCCAWKgAwIBAgIUHdasBiHQZDTL6KI0PjkK3NpW3e8wCgYIKoZIzj0EAwIw
KjESMBAGA1UEAwwJMTI3LjAuMC4xMRQwEgYDVQQKDAtPcmRlbiBkcml2ZTAgFw0y
NjEyMDQxNjQ4MjJaGA8yMTI2MTExMDE2NDgyMlowKjESMBAGA1UEAwwJMTI3LjAu
MC4xMRQwEgYDVQQKDAtPcmRlbiBkcml2ZTBZMBMGByqGSM49AgEGCCqGSM49AwEH
A0IABIxdIjZ3wmGf4DNxxvgqGl5f3fgFWif0PkbPvovUOMipbgvGKGPN5C34y4Fk
fUT2p/gmVOfJJQO9JK5ocM0uTwCjZDBiMB0GA1UdDgQWBBTegMjccZ9nV7vNMZ1y
dkm1IdcPNDAfBgNVHSMEGDAWgBTegMjccZ9nV7vNMZ1ydkm1IdcPNDAPBgNVHRMB
Af8EBTADAQH/MA8GA1UdEQQIMAaHBH8AAAEwCgYIKoZIzj0EAwIDSAAwRQIhALGa
XvuaqO/cso1pEUl+7caqfsOhi1/1uCll1bnt0MONAiBdl4p5/DrHgSeB1Cyo2M3n
Qfka3zrgQczbbE79f50/uA==
-----END CERTIFICATE-----
`
describe('a certificate of a site', () => {
  it('names its parties as the CEF build does', () => {
    expect(partyOf("C=US\nO=Let's Encrypt\nCN=R3")).toEqual({ name: 'R3', organization: ["Let's Encrypt"] })
    expect(partyOf('O=One\nO=Two')).toEqual({ name: '', organization: ['One', 'Two'] })
  })
  it('writes the serial as the bytes of its number', () => {
    expect(serialOf('1dd6')).toBe('1D:D6')
    expect(serialOf('abc')).toBe('0A:BC')
    expect(serialOf('9F01')).toBe('00:9F:01')
  })
  it('reads a chain, and a certificate signed by itself is its own root', () => {
    const said = chainOf(false, true, [SELF])
    expect(said).toMatchObject({ secure: false, separately: true })
    expect(said?.chain).toEqual([
      {
        to: { name: '127.0.0.1', organization: ['Orden drive'] },
        by: { name: '127.0.0.1', organization: ['Orden drive'] },
        from: Date.parse('Dec  4 16:48:22 2026 GMT'),
        until: Date.parse('Nov 10 16:48:22 2126 GMT'),
        serial: '1D:D6:AC:06:21:D0:64:34:CB:E8:A2:34:3E:39:0A:DC:DA:56:DD:EF',
        sha256: 'FB:F6:76:5F:CE:28:A1:01:13:48:1D:60:03:AD:81:29:6F:4B:4C:E8:0E:82:7C:79:94:98:5A:0F:CA:0F:B0:2E',
        root: true,
      },
    ])
    expect(chainOf(true, false, ['not a certificate'])).toBe(null)
  })
})
