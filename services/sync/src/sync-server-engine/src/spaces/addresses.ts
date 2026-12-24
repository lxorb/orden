import { type Env, type Space } from '../../../sync-server/src/api'

function proofName(domain: string): string {
  return `_orden-verify.${domain}`
}
export function dnsRecords(
  env: Env,
  space: Pick<Space, 'blog_domain' | 'blog_domain_token'>,
): { type: string; name: string; value: string; note?: string }[] {
  if (!space.blog_domain) return []
  const apex = space.blog_domain.split('.').length === 2
  return [
    {
      type: 'CNAME',
      name: space.blog_domain,
      value: env.BLOG_CNAME_TARGET,
      ...(apex
        ? {
            note: 'At the root of a domain, use an ALIAS or ANAME record, or CNAME flattening, if your provider does not allow a CNAME there.',
          }
        : {}),
    },
    ...(space.blog_domain_token
      ? [
          {
            type: 'TXT',
            name: proofName(space.blog_domain),
            value: space.blog_domain_token,
          },
        ]
      : []),
  ]
}
