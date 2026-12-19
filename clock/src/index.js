// tjk-clock: her 5 dakikada uyanır, gerekiyorsa GitHub Actions "tick" iş akışını tetikler.
// GitHub'ın kendi zamanlayıcısı gecikip atladığı için saat Cloudflare'de.
const trNow = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map(x => [x.type, x.value]));
  return { h: +p.hour, m: +p.minute };
};

export function shouldRun(env, d = new Date()) {
  const { h, m } = trNow(d);
  const day = h >= +env.DAY_START_HOUR && h < +env.DAY_END_HOUR;
  const every = day ? +env.DAY_EVERY_MIN : 30;
  return Math.floor(m / 5) * 5 % every === 0;
}

async function dispatch(env) {
  const r = await fetch(`https://api.github.com/repos/${env.REPO}/actions/workflows/${env.WORKFLOW}/dispatches`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.GH_PAT}`, Accept: 'application/vnd.github+json', 'User-Agent': 'tjk-clock', 'X-GitHub-Api-Version': '2022-11-28' },
    body: JSON.stringify({ ref: 'main' }),
  });
  return r.status; // 204 = tetiklendi
}

export default {
  async scheduled(event, env, ctx) {
    if (!shouldRun(env, new Date(event.scheduledTime))) return;
    const s = await dispatch(env);
    console.log(`tick dispatch → ${s}`);
    if (s !== 204) throw new Error(`dispatch başarısız: HTTP ${s}`);
  },
  // Durum: tarayıcıdan bakılabilir; tetikleme yapmaz.
  async fetch(req, env) {
    const { h, m } = trNow();
    return new Response(JSON.stringify({ tr: `${h}:${String(m).padStart(2, '0')}`, wouldRunNow: shouldRun(env), hasToken: !!env.GH_PAT }), { headers: { 'content-type': 'application/json' } });
  },
};
