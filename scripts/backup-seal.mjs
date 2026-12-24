// Bulut yedek mührü (kullanıcı onaylı, 2026-12-21).
// Mac sessizse (son Mac commit'i MAC_STALE_MIN dakikadan eski) ve bir altılının
// başlamasına SEAL_MAX_MIN dakikadan az kalmışsa, taslak kuponu olduğu gibi
// (uygulamada görünen hâliyle) mühürler. TJK'ya gitmez; dayanağı, o ana kadar
// diske yazılmış son program kaydıdır. Koşu başladıysa hiçbir şey yapmaz.
//
// Kullanım: node backup-seal.mjs <hrp-dir> [--now ISO]
// Çıkış: mühürlenen tur varsa stdout'a "SEALED <dosya>" yazar.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const H = process.argv[2];
if (!H) throw new Error('usage: backup-seal.mjs <hrp-dir> [--now ISO]');
const nowArg = process.argv.indexOf('--now');
const NOW = nowArg > 0 ? Date.parse(process.argv[nowArg + 1]) : Date.now();
const MAC_STALE_MIN = Number(process.env.MAC_STALE_MIN || 8);
const SEAL_MAX_MIN = 5; // başlangıca beş dakikadan fazla varken asla mühürleme
const SEAL_MIN_MIN = 0;  // başlamış koşuya mühür yok

const imp = (p) => import(pathToFileURL(path.join(H, p)).href);
const { getPredictionLogEntries, logPredictions } = await imp('src/memory-manager.js');
const { firstRaceStart } = await imp('src/prediction-integrity.js');
const { loadLatestProgram } = await imp('src/program-snapshot.js');
const { currentCoupon } = await imp('src/current-coupon.js');
const { buildShadowCoupon } = await imp('src/shadow-coupon.js');

const log = (m) => console.log(`[yedek-mühür] ${m}`);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date(NOW));

// Mac canlı mı? HEAD Mac'in commit'iyse yaşı; bulutun kendi commit'iyse Mac o zamandan beri yazmamış.
const [ct, author] = execFileSync('git', ['log', '-1', '--format=%ct%n%an'], { cwd: H, encoding: 'utf8' }).trim().split('\n');
const macAgeMin = author === 'tjk-cloud' ? Infinity : (NOW / 1000 - Number(ct)) / 60;

const entry = getPredictionLogEntries().find((e) => e.date === today);
const open = (entry?.ganyanTurns || []).filter((t) => t.status !== 'frozen');
const due = open
  .map((t) => ({ t, mins: (firstRaceStart(today, t) - NOW) / 60000 }))
  .filter(({ mins }) => Number.isFinite(mins) && mins > SEAL_MIN_MIN && mins <= SEAL_MAX_MIN);

if (!due.length) { log(`mühür zamanı gelen kupon yok (${open.length} taslak)`); process.exit(0); }
if (macAgeMin < MAC_STALE_MIN) {
  log(`Mac canlı (son yazım ${macAgeMin.toFixed(1)} dk önce) — mühür Mac'te`);
  process.exit(0);
}

const latest = loadLatestProgram(H, today, { now: new Date(NOW) });
if (!latest?.snapshotRef) { log('bugüne ait program kaydı yok — mühürlenemedi'); process.exit(0); }

const sealed = new Set(due.map(({ t }) => `${t.venue}::${t.windowId}`));
const turns = entry.ganyanTurns.map((t) => {
  if (!sealed.has(`${t.venue}::${t.windowId}`)) return t;
  // Mac'in mührüyle aynı tanım (predictor.js hasRealOdds): ilk ayakta 1–100 arası gerçek oran var mı.
  const first = latest.races.find((r) => r.venue === t.venue && Number(r.raceNo) === Number(t.startRaceNo));
  const hasOdds = !!first?.horses?.some((h) => Number(h.odds) > 1 && Number(h.odds) < 100);
  // Sürpriz kupon mühür anındaki programla yeniden kurulur (Mac'in mührüyle aynı); kurulamazsa eskisi kalır.
  const update = first && currentCoupon(latest.races, first, NOW);
  if (update && (!update.variants.length || !update.shadow)) {
    sealed.delete(t.venue+'::'+t.windowId);
    log('Koşmaz sonrası güvenilir kupon yok, eski taslak mühürlenmedi');
    return t;
  }
  let shadow = null;
  try { shadow = buildShadowCoupon(latest.races.filter((r) => r.venue === t.venue), t.startRaceNo); } catch { /* eskisi kalır */ }
  return {
    ...t,
    ...(update ? {variants:update.variants, agfAt:update.at, couponSource:'agf'} : {}),
    ...(shadow && !shadow.unavailable ? { shadowCoupon: shadow } : {}),
    oddsAvailable: hasOdds,
    degraded: !hasOdds,
    picks: (t.picks || []).map((p) => (p.overlay ? { ...p, overlay: { ...p.overlay, status: 'frozen' } } : p)),
    snapshotRef: latest.snapshotRef,
    status: 'frozen',
    sealedFromSnapshot: { capturedAt: latest.snapshotRef.capturedAt, ageMin: latest.ageMin, by: 'bulut' },
  };
});

// Gerçek saatle yazılır: frozenAt ve uygunluk (koşudan önce mi) protectTurn'de bugünün saatine göre belirlenir.
if (!sealed.size) process.exit(0);
logPredictions({ date: today, venues: entry.venues || [], racePredictions: entry.racePredictions, ganyanTurns: turns });
const after = getPredictionLogEntries().find((e) => e.date === today);
for (const key of sealed) {
  const t = after.ganyanTurns.find((x) => `${x.venue}::${x.windowId}` === key);
  log(`${key} mühürlendi · ${t.frozenAt} · ${t.evaluation?.reason} · program ${latest.ageMin} dk önceki kayıt · Mac ${Number.isFinite(macAgeMin) ? macAgeMin.toFixed(0) + ' dk' : 'bulut sonrası'} sessiz`);
}
console.log(`SEALED memory/predictions/${today}.json`);
