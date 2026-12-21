// NODE_OPTIONS=--require ile yüklenir. TJK_PROXY_URL + TJK_PROXY_KEY varsa
// https://www.tjk.org/TR/... isteklerini Cloudflare ara servisine (tjk-proxy) yönlendirir.
// horse-racing-predictor koduna dokunmaz; yalnız bulut tikinde etkin.
const https = require('https');
const PROXY = process.env.TJK_PROXY_URL;
const KEY = process.env.TJK_PROXY_KEY;
if (PROXY && KEY) {
  const proxyHost = new URL(PROXY).hostname;
  const rewrite = (args) => {
    let [a, b, c] = args;
    let opts;
    let rest;
    if (typeof a === 'string' || a instanceof URL) {
      const u = new URL(a);
      opts = { protocol: u.protocol, hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search };
      if (b && typeof b === 'object') { Object.assign(opts, b); rest = [c]; } else rest = [b];
    } else { opts = { ...a }; rest = [b]; }
    const host = opts.hostname || (opts.host || '').split(':')[0];
    if (host !== 'www.tjk.org' && host !== 'tjk.org') return null;
    if (!String(opts.path || '/').startsWith('/TR/')) return null;
    opts.hostname = proxyHost; delete opts.host; delete opts.servername; delete opts.agent;
    opts.headers = { ...(opts.headers || {}), host: proxyHost, 'x-proxy-key': KEY };
    for (const k of Object.keys(opts.headers)) if (k.toLowerCase() === 'host' && k !== 'host') delete opts.headers[k];
    return [opts, ...rest.filter((x) => x !== undefined)];
  };
  const origRequest = https.request;
  https.request = function (...args) { const r = rewrite(args); return origRequest.apply(this, r || args); };
  https.get = function (...args) { const req = https.request(...args); req.end(); return req; };
  if (typeof globalThis.fetch === 'function') {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (input, init = {}) => {
      const u = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
      if ((u.hostname === 'www.tjk.org' || u.hostname === 'tjk.org') && u.pathname.startsWith('/TR/')) {
        const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
        headers.set('x-proxy-key', KEY);
        return origFetch(`${PROXY.replace(/\/$/, '')}${u.pathname}${u.search}`, { ...init, headers });
      }
      return origFetch(input, init);
    };
  }
  process.stderr.write(`[tjk-proxy] TJK istekleri ${proxyHost} üzerinden\n`);
}
