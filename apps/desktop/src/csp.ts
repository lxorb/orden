const THEME_SCRIPT = "'sha256-Au923IYcH7+6qRdLlrmSj5UNUZVgm5uFPwfJTwhC2b4='"
const START_SCRIPT = "'sha256-I6MmTtH2GpCtsxsE+5/YEEFOVkfwnt2O1dXNOk8r4GM='"
const policy = (embedded: "'none'" | "'self'"): string =>
  [
    "default-src 'self'",
    `script-src 'self' 'unsafe-eval' ${THEME_SCRIPT} ${START_SCRIPT}`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: asset: http://asset.localhost",
    "media-src 'self' data: blob: https: asset: http://asset.localhost",
    "font-src 'self' data:",
    "connect-src 'self' https: wss: ws://localhost:* ws://127.0.0.1:*" +
      ' http://localhost:* http://127.0.0.1:*' +
      ' ipc: http://ipc.localhost asset: http://asset.localhost blob: data:',
    "frame-src 'self' https:",
    "worker-src 'self' blob:",
    `object-src ${embedded}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
export const META_CSP: string = policy("'none'")
export const EMBEDS_PAGES: string = policy("'self'")
export const CSP = `${EMBEDS_PAGES}; frame-ancestors 'none'`
