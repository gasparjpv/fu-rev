#!/usr/bin/env bash
# Volta a produção para um backup semanal (scripts/backup-semanal.sh). Roda NO SERVIDOR, como root.
#
# Uso:   backup-restaurar.sh                      lista os backups
#        backup-restaurar.sh AAAA-MM-DD_HHMMSS    restaura aquele backup (pede confirmação)
#
# Antes de trocar qualquer coisa, roda o backup-semanal.sh (que fica na mesma pasta deste script): o estado atual vira
# mais um backup, e desfazer a restauração é restaurar esse backup. Depois para o container, troca banco e PDFs no
# volume (os arquivos crus de antes, com o WAL, ficam em $DEST/.antes-de-restaurar-<data-hora>/) e sobe o container.
set -euo pipefail
umask 077

C="${TRIAGEM_CONTAINER:-triagem}"
PD="${TRIAGEM_DATA:-/data}"
DEST="${TRIAGEM_BACKUP_DIR:-/var/backups/triagem}"

if [ $# -eq 0 ]; then
  echo "Backups em $DEST:"
  for d in $(find "$DEST" -mindepth 1 -maxdepth 1 -type d ! -name '.*' | sort); do
    ver="$(grep -m1 '"release"' "$d/origem.json" 2>/dev/null | sed 's/.*"release": *"\([^"]*\)".*/\1/' || true)"
    dec="$(grep -m1 '"decisions"' "$d/origem.json" 2>/dev/null | sed 's/[^0-9]//g' || true)"
    echo "  $(basename "$d")  v${ver:-?}  ${dec:-?} decisões"
  done
  echo "Para restaurar: $0 <pasta>"
  exit 0
fi

SRC="$DEST/$1"
[ -f "$SRC/triagem.db.zst" ] || [ -f "$SRC/triagem.db" ] || { echo "Não achei o banco em $SRC." >&2; exit 1; }
VOL="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "'"$PD"'"}}{{.Source}}{{end}}{{end}}' "$C")"
[ -n "$VOL" ] && [ -f "$VOL/triagem.db" ] || { echo "Não achei o volume de dados do container $C." >&2; exit 1; }

# Descomprime e confere o banco do backup antes de parar qualquer coisa.
TMPD="$(mktemp -d)"; trap 'rm -rf "$TMPD"' EXIT
if [ -f "$SRC/triagem.db.zst" ]; then zstd -q -d "$SRC/triagem.db.zst" -o "$TMPD/triagem.db"; else cp "$SRC/triagem.db" "$TMPD/triagem.db"; fi
want="$(grep -m1 '"sha256"' "$SRC/origem.json" | sed 's/.*"sha256": *"\([0-9a-f]*\)".*/\1/')"
got="$(sha256sum "$TMPD/triagem.db" | cut -d' ' -f1)"
[ "$want" = "$got" ] || { echo "O banco do backup não confere (SHA-256 $got, esperado $want). Nada foi alterado." >&2; exit 1; }

echo "Restaurar a produção para o backup $1?"
echo "  - antes, o estado atual vira mais um backup (para poder desfazer);"
echo "  - o container $C fica parado por alguns segundos;"
echo "  - tudo o que foi feito depois de $1 deixa de aparecer (continua guardado no backup de agora)."
read -r -p 'Digite RESTAURAR para continuar: ' ok
[ "$ok" = "RESTAURAR" ] || { echo "Cancelado. Nada foi alterado."; exit 1; }

echo "1/3 Backup do estado atual..."
"$(dirname "$(readlink -f "$0")")/backup-semanal.sh"
NOW="$(readlink -f "$DEST/ultimo")"

echo "2/3 Trocando os dados..."
own="$(stat -c '%u:%g' "$VOL/triagem.db")"
SAFE="$DEST/.antes-de-restaurar-$(date +%Y-%m-%d_%H%M%S)"
docker stop "$C" >/dev/null
mkdir -p "$SAFE"
for f in triagem.db triagem.db-wal triagem.db-shm; do if [ -e "$VOL/$f" ]; then mv "$VOL/$f" "$SAFE/"; fi; done
cp "$TMPD/triagem.db" "$VOL/triagem.db"
if [ -d "$SRC/pdfs" ]; then rsync -a --delete "$SRC/pdfs/" "$VOL/pdfs/"; fi
chown "$own" "$VOL/triagem.db"; if [ -d "$VOL/pdfs" ]; then chown -R "$own" "$VOL/pdfs"; fi

echo "3/3 Subindo o container..."
docker start "$C" >/dev/null
echo "Restaurado para $1."
echo "Para desfazer: $0 $(basename "$NOW")"
