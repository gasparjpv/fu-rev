#!/usr/bin/env bash
# Backup semanal da produção: uma pasta por semana em $DEST, com o banco, os PDFs e as decisões em CSV.
# Roda NO SERVIDOR, como root, pelo cron (/etc/cron.d/triagem-backup). Não grava nada no volume de dados:
# o banco é copiado com VACUUM INTO para o /tmp do container, conferido (SHA-256 e integrity_check) e trazido para cá.
#
# Cada pasta (AAAA-MM-DD_HHMMSS/):
#   triagem.db.zst  banco inteiro (decisões, comentários, anotações, fichas, protocolo, formulário, log…), comprimido
#   decisoes.csv    as escolhas de cada pessoa em cada etapa, legíveis e fáceis de comparar entre semanas
#   pdfs/           PDFs do texto completo; os que não mudaram são hard links da semana anterior (não ocupam espaço)
#   origem.json     versão do sistema, SHA-256 do banco e contagem de cada tabela
# A pasta só ganha o nome final quando tudo confere; "ultimo" aponta para a mais recente. Ficam as $KEEP mais novas.
#
# Variáveis: TRIAGEM_CONTAINER (triagem), TRIAGEM_DATA (/data), TRIAGEM_BACKUP_DIR (/var/backups/triagem), TRIAGEM_BACKUP_KEEP (52)
# Restaurar: scripts/backup-restaurar.sh (ver README, "Backup semanal").
set -euo pipefail
umask 077

C="${TRIAGEM_CONTAINER:-triagem}"
PD="${TRIAGEM_DATA:-/data}"
DEST="${TRIAGEM_BACKUP_DIR:-/var/backups/triagem}"
KEEP="${TRIAGEM_BACKUP_KEEP:-52}"
TS="$(date +%Y-%m-%d_%H%M%S)"
OUT="$DEST/$TS"
WORK="$DEST/.parcial-$TS"
TMP="/tmp/backup-$TS.db"
NODE=(node --disable-warning=ExperimentalWarning)

log() { echo "$(date '+%F %T') $*"; }
cleanup() { docker exec "$C" rm -f "$TMP" "$TMP.csv" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
trap 'log "FALHOU (linha $LINENO); nada foi guardado desta vez."' ERR

mkdir -p "$DEST"; chmod 700 "$DEST"
[ -e "$OUT" ] && { log "Já existe $OUT."; exit 1; }
mkdir -p "$WORK"
log "Início: $OUT"

# 1. Cópia consistente do banco e conferência, dentro do container.
docker exec -i -e SNAP="$TMP" -e PD="$PD" "$C" "${NODE[@]}" - > "$WORK/origem.json" <<'JS'
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs'), crypto = require('crypto');
const src = new DatabaseSync(process.env.PD + '/triagem.db', { readOnly: true });
src.exec(`VACUUM INTO '${process.env.SNAP}'`);
src.close();
const d = new DatabaseSync(process.env.SNAP, { readOnly: true });
const tables = d.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r => r.name);
const counts = Object.fromEntries(tables.map(t => [t, d.prepare(`SELECT count(*) n FROM "${t}"`).get().n]));
const integrity = d.prepare('PRAGMA integrity_check').get().integrity_check;
// Decisões legíveis: uma linha por pessoa, artigo e etapa.
const q = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const rows = d.prepare(`SELECT r.id AS rev, a.art_code, a.title, d.stage, u.username, u.name, d.dec, d.codes, d.updated_at
  FROM decisions d JOIN articles a ON a.id=d.article_id JOIN reviews r ON r.id=a.review_id LEFT JOIN users u ON u.id=d.user_id
  ORDER BY r.id, d.stage, a.art_code, a.id, u.username`).all();
fs.writeFileSync(process.env.SNAP + '.csv', '﻿' + [['Revisão', 'ART', 'Título', 'Etapa', 'Usuário', 'Nome', 'Decisão', 'Códigos', 'Alterada em (UTC)'].join(','),
  ...rows.map(r => [r.rev, r.art_code, r.title, r.stage, r.username, r.name, r.dec, (JSON.parse(r.codes || '[]') || []).join(' '), r.updated_at].map(q).join(','))].join('\n') + '\n');
d.close();
(async () => {
  let health = null;
  try { health = await (await fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health')).json(); } catch { /* servidor fora do ar */ }
  const buf = fs.readFileSync(process.env.SNAP);
  console.log(JSON.stringify({ em: new Date().toISOString(), bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'), integrity, health, counts }, null, 2));
})();
JS
docker exec "$C" cat "$TMP" > "$WORK/triagem.db"
docker exec "$C" cat "$TMP.csv" > "$WORK/decisoes.csv"

# 2. Confere a cópia trazida para o servidor (mesmo SHA-256 da cópia conferida no container) e comprime.
want="$(grep -m1 '"sha256"' "$WORK/origem.json" | sed 's/.*"sha256": *"\([0-9a-f]*\)".*/\1/')"
got="$(sha256sum "$WORK/triagem.db" | cut -d' ' -f1)"
[ "$want" = "$got" ] || { log "SHA-256 diferente: $want × $got"; exit 1; }
grep -q '"integrity": "ok"' "$WORK/origem.json" || { log "integrity_check falhou"; exit 1; }
zstd -q -19 --rm "$WORK/triagem.db" -o "$WORK/triagem.db.zst"
zstd -q -t "$WORK/triagem.db.zst"

# 3. PDFs, direto do volume: o que não mudou vira hard link da semana anterior.
VOL="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "'"$PD"'"}}{{.Source}}{{end}}{{end}}' "$C")"
if [ -n "$VOL" ] && [ -d "$VOL/pdfs" ]; then
  LINK=(); [ -d "$DEST/ultimo/pdfs" ] && LINK=(--link-dest="$(readlink -f "$DEST/ultimo")/pdfs")
  rsync -a "${LINK[@]}" "$VOL/pdfs/" "$WORK/pdfs/"
fi

# 4. Fecha a pasta da semana, atualiza "ultimo" e apaga as mais antigas que as $KEEP mais novas.
mv "$WORK" "$OUT"
ln -sfn "$OUT" "$DEST/ultimo"
mapfile -t ALL < <(find "$DEST" -mindepth 1 -maxdepth 1 -type d -regex '.*/[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]_[0-9][0-9][0-9][0-9][0-9][0-9]$' | sort)
if [ "${#ALL[@]}" -gt "$KEEP" ]; then
  for old in "${ALL[@]:0:${#ALL[@]}-KEEP}"; do rm -rf "$old"; log "Apagada (mais antiga que as $KEEP últimas): $old"; done
fi
ver="$(grep -m1 '"release"' "$OUT/origem.json" | sed 's/.*"release": *"\([^"]*\)".*/\1/' || true)"
log "OK: $OUT · v${ver:-?} · $(du -sh "$OUT" | cut -f1) · $(($(wc -l < "$OUT/decisoes.csv") - 1)) decisões · $(find "$OUT/pdfs" -type f 2>/dev/null | wc -l) PDFs"
