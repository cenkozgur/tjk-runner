// Deneme modu: bulutun bugün ürettiği kupon/sonuç ile GitHub HEAD'deki (Mac'in yazdığı) karşılaştırması.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const [H, d] = process.argv.slice(2); const rel = `memory/predictions/${d}.json`;
const cloud = fs.existsSync(path.join(H, rel)) ? JSON.parse(fs.readFileSync(path.join(H, rel), 'utf8')) : null;
let mac = null; try { mac = JSON.parse(execFileSync('git', ['show', `HEAD:${rel}`], { cwd: H, encoding: 'utf8', maxBuffer: 1 << 28 })); } catch {}
if (!cloud || !mac) { console.log(`- karşılaştırma: bulut ${cloud ? 'var' : 'yok'}, Mac ${mac ? 'var' : 'yok'}`); process.exit(0); }
const key = t => `${t.venue} ${t.raceNos?.[0]}-${t.raceNos?.at(-1)}`;
const sel = t => JSON.stringify((t.variants || []).map(v => [v.key, v.selections]));
const mt = new Map((mac.ganyanTurns || []).map(t => [key(t), t]));
let same = 0, diff = [];
for (const t of cloud.ganyanTurns || []) { const m = mt.get(key(t)); if (m && sel(m) === sel(t)) same++; else diff.push(`${key(t)} (bulut ${t.status} / Mac ${m?.status ?? 'yok'})`); }
const won = e => (e.ganyanTurns || []).map(t => `${key(t)}:${t.won ?? '-'}`).join(' ');
const res = e => (e.racePredictions || []).filter(r => r.result != null).length;
console.log(`- **karşılaştırma (${d})**: altılı ${cloud.ganyanTurns?.length ?? 0} (Mac ${mac.ganyanTurns?.length ?? 0}) · seçimleri aynı ${same}${diff.length ? ' · FARKLI: ' + diff.join(', ') : ''}`);
console.log(`- sonuçlanan koşu: bulut ${res(cloud)} · Mac ${res(mac)} | won: bulut [${won(cloud)}] · Mac [${won(mac)}]`);
