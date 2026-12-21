// TJK ara servisi: POST/GET https://tjk-proxy.../TR/...  + başlık X-Proxy-Key
// → https://www.tjk.org/TR/... (gövde, sorgu ve temel başlıklar aynen geçer).
const PASS = ['accept', 'accept-language', 'content-type', 'user-agent', 'x-requested-with', 'referer', 'cookie'];

export default {
  async fetch(req, env) {
    if (!env.PROXY_KEY || req.headers.get('x-proxy-key') !== env.PROXY_KEY) {
      return new Response('yetkisiz', { status: 401 });
    }
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/TR/') || !['GET', 'POST'].includes(req.method)) {
      return new Response('izin yok', { status: 403 });
    }
    const target = `https://www.tjk.org${url.pathname}${url.search}`;
    const headers = new Headers();
    for (const h of PASS) if (req.headers.get(h)) headers.set(h, req.headers.get(h));
    const res = await fetch(target, {
      method: req.method,
      headers,
      body: req.method === 'POST' ? await req.arrayBuffer() : undefined,
      redirect: 'manual',
    });
    const out = new Headers(res.headers);
    out.set('x-via', 'tjk-proxy');
    return new Response(res.body, { status: res.status, headers: out });
  },
};
