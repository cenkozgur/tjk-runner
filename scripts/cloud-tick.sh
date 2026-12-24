#!/usr/bin/env bash
# Bulut tiki — Mac'teki cron-snapshot.sh + mirror-to-tjk-data.sh'in karşılığı.
# MODE=dry: her şeyi hesaplar, hiçbir yere push etmez, yalnız farkı raporlar.
# MODE=live: horse-racing-predictor'a ve tjk-data'ya push eder (TEK yazıcı olmalı).
set -uo pipefail
W="${GITHUB_WORKSPACE:?}"; H="$W/hrp"; M="$W/mirror"; R="$W/runner"
MODE="${MODE:-dry}"
S="${GITHUB_STEP_SUMMARY:-/dev/null}"
ts() { date -u +%Y-%m-%dT%H:%M:%SZ; }
say() { echo "[$(ts)] $*"; echo "- $*" >> "$S"; }
echo "### TJK tik · $(TZ=Europe/Istanbul date '+%Y-%m-%d %H:%M') TR · mod: **$MODE**" >> "$S"

cd "$H"
git config user.name "tjk-cloud"; git config user.email "tjk-cloud@users.noreply.github.com"
(cd "$M" && git config user.name "tjk-cloud" && git config user.email "tjk-cloud@users.noreply.github.com")

# 0) Yerel durum: günlük programlar tjk-data'dan, monolit + öğrenilmiş hafıza izlenen dosyalardan
mkdir -p data/daily && cp -n "$M"/data/daily/*.json data/daily/ 2>/dev/null || true
node "$R/scripts/bootstrap-state.mjs" "$H" || { say "HATA: durum kurulamadı"; exit 1; }

# 0b) YEDEK MÜHÜR — MODE'dan bağımsız CANLI (kullanıcı onaylı 2026-12-21).
# Mac ≥8 dk sessizse ve bir altılıya son 5 dk kaldıysa taslak kupon son program kaydıyla
# mühürlenir; YALNIZ o günün kupon dosyası iki depoya gönderilir. Mac uyanınca
# scripts/import-remote-seals.mjs bu mührü yerel kaydına alır.
seal_push() { # $1 depo dizini, $2 dosya
  ( cd "$1" && git add "$2" && git commit -q -m "seal(cloud): $(ts) yedek mühür — Mac sessiz" -- "$2" || exit 1
    for i in 1 2 3; do
      git push -q origin HEAD:main 2>&1 && exit 0
      git fetch -q --depth=50 origin main && git rebase -q origin/main 2>&1 || { git rebase --abort 2>/dev/null; exit 2; }
      sleep $((i * 2)); done; exit 1 )
}
seal_out=$(node "$R/scripts/backup-seal.mjs" "$H" 2>&1 | grep -v -i deprecation)
echo "$seal_out"
echo "$seal_out" | grep '^\[yedek-mühür\]' | sed 's/^\[yedek-mühür\] /yedek mühür: /' | while IFS= read -r l; do say "$l"; done
sealed_file=$(echo "$seal_out" | sed -n 's/^SEALED //p')
if [ -n "$sealed_file" ]; then
  if seal_push "$H" "$sealed_file"; then
    say "yedek mühür → predictor push ✓"
    mkdir -p "$M/memory/predictions" && cp "$H/$sealed_file" "$M/$sealed_file"
    seal_push "$M" "$sealed_file" && say "yedek mühür → tjk-data push ✓" || say "HATA: yedek mühür tjk-data push başarısız"
  else
    say "yedek mühür GÖNDERİLEMEDİ (Mac aynı anda yazmış olabilir) — Mac'inki geçerli"
    git -C "$H" reset -q --hard origin/main 2>/dev/null || true
    node "$R/scripts/bootstrap-state.mjs" "$H" >/dev/null 2>&1 || true
  fi
fi

# Deneme modunda TJK'ya HİÇ istek atılmaz (2026-12-21, kullanıcı onaylı): TJK Mac'e ve
# Cloudflare yoluna sık 429 veriyor; deneme tikinin çektiği veri hiçbir yere yazılmıyordu.
# Yedek mühür (yukarıda) TJK'ya gitmediği için çalışmaya devam eder.
if [ "$MODE" = "dry" ]; then
  say "deneme modu: TJK'ya gidilmedi (yalnız yedek mühür)"
  exit "${FAIL:-0}"
fi

# 1) Sonuçlar + ikramiye + öğrenme (her tik)
# TJK sonuç sayfaları aralıklı 429 veriyor (Mac'te de); 20 sn / 40 sn bekleyip yeniden dene.
results="failed"
for i in 1 2 3; do
  if node scripts/fetch-daily-results.js 2>&1 | tail -3; then results="ok"; break; fi
  [ $i -lt 3 ] && sleep $((i * 20))
done
say "sonuç çekimi: $results (deneme $i)"

# 2) Bugünün kuponu yoksa üret (sabah)
today=$(TZ=Europe/Istanbul date +%Y-%m-%d)
if [ ! -f "memory/predictions/$today.json" ]; then
  say "bugün ($today) için kupon yok → üretiliyor"
  node src/log-today-predictions.js 2>&1 | grep -v DeprecationWarning | tail -12 || say "UYARI: log-today-predictions başarısız"
fi

# 3) Kupon dondurma / overlay
node scripts/sweep-overlay-and-freeze.js 2>&1 | grep -E "\[TJK\]|\[sweep\]" | tail -6 || say "UYARI: sweep başarısız"

# 4) predictor reposu: commit (+ live ise push)
git add data/daily/ data/results/ memory/ 2>/dev/null || true
[ -d data/program-snapshots-v2 ] && git add data/program-snapshots-v2/
n=$(git diff --cached --name-only | wc -l | tr -d ' ')
say "predictor: $n dosya değişti ($(git diff --cached --name-only | sed -n '1,4p' | tr '\n' ' '))"
push_repo() { # $1 dizin, $2 mesaj
  ( cd "$1" && git commit -q -m "$2" && for i in 1 2 3; do
      git push -q origin HEAD:main 2>&1 && exit 0
      git pull -q --rebase origin main 2>&1 || { git rebase --abort 2>/dev/null; exit 1; }
      sleep $((i * 3)); done; exit 1 )
}
if [ "$n" -gt 0 ] && [ "$MODE" = "live" ]; then
  push_repo "$H" "chore(auto): $(ts) cloud results=$results" && say "predictor push ✓" || { say "HATA: predictor push başarısız"; FAIL=1; }
fi

# 5) Ayna → tjk-data (oran arşivine DOKUNULMAZ; o klasör sparse checkout'ta yok)
mkdir -p "$M/data/results" "$M/data/daily" "$M/memory/predictions"
rsync -a --exclude='*.tmp' --delete "$H/data/results/" "$M/data/results/"
rsync -a --exclude='*.tmp' --delete "$H/data/daily/" "$M/data/daily/"
rsync -a --exclude='*.tmp' --delete "$H/memory/predictions/" "$M/memory/predictions/"
rm -f "$M/memory/predictions-log.json"
node scripts/export-canonical-memory.js "$M/memory" >/dev/null 2>&1 || say "UYARI: hafıza dökümü başarısız"
cd "$M"; git add -A data/results data/daily memory
m=$(git diff --cached --name-only | wc -l | tr -d ' ')
say "tjk-data: $m dosya değişti ($(git diff --cached --name-only | sed -n '1,4p' | tr '\n' ' '))"
if [ "$m" -gt 0 ] && [ "$MODE" = "live" ]; then
  push_repo "$M" "sync(cloud): $(ts) — $(git diff --cached --name-only | sed -n '1,3p' | tr '\n' ' ')" && say "tjk-data push ✓" || { say "HATA: tjk-data push başarısız"; FAIL=1; }
fi

# 6) Deneme modunda: bugünün kuponlarını GitHub'daki (Mac'in yazdığı) ile karşılaştır
if [ "$MODE" = "dry" ]; then
  node "$R/scripts/compare-today.mjs" "$H" "$today" 2>&1 | tee -a "$S" || true
fi
exit "${FAIL:-0}"
