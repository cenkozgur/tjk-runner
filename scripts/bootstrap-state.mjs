// Bulut tikinin başında, git'e girmeyen yerel durumu izlenen dosyalardan kurar.
//  1) memory/predictions-log.json  ← memory/predictions/<tarih>.json (yeniden eskiye; Mac'tekiyle
//     birebir aynı olduğu 2026-12-19'da doğrulandı)
//  2) memory/learned-results-v2.json ← data/results arşivinden yeniden kurulum
//     (scripts/rebuild-official-memory.js, yalıtılmış çıktı kopyalanır)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const H = process.argv[2];
if (!H) throw new Error('usage: bootstrap-state.mjs <hrp-dir>');
const mem = path.join(H, 'memory');

const dir = path.join(mem, 'predictions');
const files = fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse();
const entries = files.map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
fs.writeFileSync(path.join(mem, 'predictions-log.json'), JSON.stringify(entries));
console.log(`[bootstrap] predictions-log: ${entries.length} gün (en yeni ${entries[0]?.date})`);

const out = execFileSync(process.execPath, ['scripts/rebuild-official-memory.js'], { cwd: H, encoding: 'utf8' });
const m = out.match(/"output":\s*"([^"]+)"/);
if (!m) throw new Error('rebuild-official-memory çıktı yolu bulunamadı');
fs.copyFileSync(m[1], path.join(mem, 'learned-results-v2.json'));
const info = JSON.parse(out.slice(out.indexOf('{')));
console.log(`[bootstrap] learned-results-v2: ${info.horses} at, ${info.starts} koşu kaydı`);
