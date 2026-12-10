#!/usr/bin/env bash
# Cópia dos dados de produção (banco consistente + PDFs) para data/prod/<data-hora>/, sem gravar nada no volume.
# O banco é copiado com VACUUM INTO num arquivo temporário dentro do container (/tmp, fora do volume),
# conferido por SHA-256 e integrity_check e apagado do container no fim.
#
# Uso:   PROD_SSH=root@servidor scripts/prod-snapshot.sh [--instalar]
#   --instalar  depois de copiar, guarda o banco/PDFs locais em data/backup/local-antes-prod-<data-hora>/
#               e passa a usar a cópia de produção como data/triagem.db (pare o servidor local antes).
# Variáveis: PROD_SSH (obrigatória), PROD_CONTAINER (padrão: triagem), PROD_DATA (padrão: /data).
set -euo pipefail

: "${PROD_SSH:?defina PROD_SSH, por exemplo PROD_SSH=root@servidor}"
C="${PROD_CONTAINER:-triagem}"
PD="${PROD_DATA:-/data}"
INSTALL=0; [ "${1:-}" = "--instalar" ] && INSTALL=1
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TS="$(date +%Y%m%d-%H%M%S)"
OUT="$ROOT/data/prod/$TS"
TMP="/tmp/prod-snapshot-$TS.db"
NODE=(node --disable-warning=ExperimentalWarning)

cleanup() { ssh "$PROD_SSH" "docker exec $C rm -f $TMP" >/dev/null 2>&1 || true; }
trap cleanup EXIT
mkdir -p "$OUT"

echo "1/4 Cópia consistente do banco dentro do container ($C)..."
ssh "$PROD_SSH" "docker exec -i -e SNAP=$TMP -e PD=$PD $C node --disable-warning=ExperimentalWarning -" > "$OUT/origem.json" <<'JS'
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs'), crypto = require('crypto');
const src = new DatabaseSync(process.env.PD + '/triagem.db', { readOnly: true });
src.exec(`VACUUM INTO '${process.env.SNAP}'`);
src.close();
const d = new DatabaseSync(process.env.SNAP, { readOnly: true });
const tables = d.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r => r.name);
const counts = Object.fromEntries(tables.map(t => [t, d.prepare(`SELECT count(*) n FROM "${t}"`).get().n]));
const integrity = d.prepare('PRAGMA integrity_check').get().integrity_check;
d.close();
(async () => {
  let health = null;
  try { health = await (await fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health')).json(); } catch { /* sem servidor */ }
  const buf = fs.readFileSync(process.env.SNAP);
  console.log(JSON.stringify({ em: new Date().toISOString(), bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'), integrity, health, counts }, null, 2));
})();
JS

echo "2/4 Baixando o banco..."
ssh "$PROD_SSH" "docker exec $C cat $TMP" > "$OUT/triagem.db"

echo "3/4 Baixando os PDFs..."
ssh "$PROD_SSH" "docker exec $C sh -c 'test -d $PD/pdfs && tar -C $PD -cf - pdfs || true'" | tar -x -C "$OUT" 2>/dev/null || true
cleanup

echo "4/4 Conferindo..."
"${NODE[@]}" - "$OUT" <<'JS'
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs'), crypto = require('crypto'), path = require('path');
const dir = process.argv[2];
const orig = JSON.parse(fs.readFileSync(path.join(dir, 'origem.json'), 'utf8'));
const buf = fs.readFileSync(path.join(dir, 'triagem.db'));
const sha = crypto.createHash('sha256').update(buf).digest('hex');
const d = new DatabaseSync(path.join(dir, 'triagem.db'), { readOnly: true });
const integrity = d.prepare('PRAGMA integrity_check').get().integrity_check;
const diff = Object.entries(orig.counts).filter(([t, n]) => d.prepare(`SELECT count(*) n FROM "${t}"`).get().n !== n);
d.close();
const pdfs = (function walk(p) { return fs.existsSync(p) ? fs.readdirSync(p, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? walk(path.join(p, e.name)) : 1), 0) : 0; })(path.join(dir, 'pdfs'));
const ok = sha === orig.sha256 && integrity === 'ok' && orig.integrity === 'ok' && !diff.length;
console.log(`  produção: ${orig.health ? 'v' + orig.health.release + ' (' + orig.health.versao + ')' : 'versão desconhecida'}`);
console.log(`  SHA-256 ${sha === orig.sha256 ? 'confere' : 'DIFERENTE'} · integrity ${integrity} · contagens ${diff.length ? 'DIFERENTES: ' + diff.map(x => x[0]).join(', ') : 'conferem'} · ${pdfs} PDFs`);
console.log('  ' + ['reviews', 'members', 'articles', 'decisions', 'comments', 'annotations'].filter(t => t in orig.counts).map(t => `${t} ${orig.counts[t]}`).join(' · '));
if (!ok) { console.error('A cópia não confere: não use.'); process.exit(1); }
JS
echo "Cópia em $OUT"

if [ "$INSTALL" = 1 ]; then
  DATA="$ROOT/data"
  if command -v fuser >/dev/null && fuser "$DATA/triagem.db" >/dev/null 2>&1; then
    echo "Há um processo usando data/triagem.db: pare o servidor local e rode de novo com --instalar." >&2; exit 1
  fi
  B="$DATA/backup/local-antes-prod-$TS"; mkdir -p "$B"
  for f in triagem.db triagem.db-wal triagem.db-shm; do [ -e "$DATA/$f" ] && mv "$DATA/$f" "$B/"; done
  [ -d "$DATA/pdfs" ] && mv "$DATA/pdfs" "$B/"
  cp "$OUT/triagem.db" "$DATA/triagem.db"
  [ -d "$OUT/pdfs" ] && cp -a "$OUT/pdfs" "$DATA/pdfs"
  echo "Instalado em data/triagem.db; o que havia antes está em $B"
fi
