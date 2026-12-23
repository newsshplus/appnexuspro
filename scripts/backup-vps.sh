#!/usr/bin/env bash
# Instala a cópia diária do banco do NEXUS PRO. Rodar NO SERVIDOR, como root. Pode rodar de novo sem problema.
# Só lê o banco (e grava o resultado em system_settings, chave backup_status). Não toca em nenhum outro sistema da VPS.
set -euo pipefail
cat > /usr/local/bin/nexus-backup <<'FIM'
#!/usr/bin/env bash
set -uo pipefail
umask 077
DIR=${NEXUS_BACKUP_DIR:-/root/backups-nexus}; KEEP=7
mkdir -p "$DIR"; exec 9>"$DIR/.lock"; flock -n 9 || { echo "Já há uma cópia rodando."; exit 1; }
DB=$(docker ps --format '{{.Names}}' | grep -E 'supabase_spnexuspro.*_db' | head -1)
[ -n "$DB" ] || { echo "FALHOU: container do banco não encontrado"; exit 1; }
status() { # ok(true/false) mb motivo
  local v="{\"ok\":$1,\"at\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",\"mb\":$2,\"why\":\"$3\"}"
  docker exec -i "$DB" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -v v="$v" -q <<'SQL' || echo "Aviso: não consegui gravar o resultado no sistema."
BEGIN;
UPDATE public.system_settings SET value = :'v', updated_at = now() WHERE key = 'backup_status';
INSERT INTO public.system_settings (key, value) SELECT 'backup_status', :'v' WHERE NOT EXISTS (SELECT 1 FROM public.system_settings WHERE key = 'backup_status');
COMMIT;
SQL
}
fail() { rm -f "$TMP"; status false 0 "$1"; echo "FALHOU: $1"; exit 1; }
TMP="$DIR/.parcial"; rm -f "$TMP"
SIZE=$(docker exec "$DB" psql -U postgres -d postgres -Atc "select pg_database_size('postgres')/1048576") || fail "não consegui falar com o banco"
FREE=$(df -Pm "$DIR" | awk 'NR==2{print $4}')
[ "$FREE" -gt $((SIZE + 3072)) ] || fail "pouco espaço em disco: ${FREE} MB livres"
nice -n 15 docker exec "$DB" pg_dump -U postgres -d postgres -Fc -n public -n auth -n storage > "$TMP" || fail "o banco não terminou a cópia"
# Lê o arquivo inteiro de volta: cópia cortada ou corrompida é recusada aqui.
docker exec -i "$DB" pg_restore -f /dev/null < "$TMP" || fail "a cópia não pôde ser lida de volta"
N=$(docker exec -i "$DB" pg_restore -l < "$TMP" | grep -c "TABLE DATA public " || true)
[ "${N:-0}" -ge 10 ] || fail "a cópia veio com poucas tabelas (${N:-0})"
OUT="$DIR/nexus_$(date +%Y%m%d_%H%M%S).dump"; mv "$TMP" "$OUT"
ls -1t "$DIR"/nexus_*.dump | tail -n +$((KEEP + 1)) | xargs -r rm -f
MB=$(du -m "$OUT" | cut -f1); status true "$MB" ""
echo "OK: $OUT (${MB} MB, $N tabelas). Cópias guardadas: $(ls -1 "$DIR"/nexus_*.dump | wc -l)"
FIM
chmod 700 /usr/local/bin/nexus-backup
printf 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\n17 4 * * * root /usr/local/bin/nexus-backup >> /var/log/nexus-backup.log 2>&1\n' > /etc/cron.d/nexus-backup
chmod 644 /etc/cron.d/nexus-backup
/usr/local/bin/nexus-backup
