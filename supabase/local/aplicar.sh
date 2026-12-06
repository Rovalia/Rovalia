#!/usr/bin/env bash
# Crea (o recrea) una base local y le aplica bootstrap.sql y todas las migraciones, en orden.
# Uso: supabase/local/aplicar.sh [nombre_base]   (por defecto: rovalia)
# Variables: PSQL (ruta a psql, por defecto `psql`), PGHOST, PGPORT, PGUSER.
set -euo pipefail
cd "$(dirname "$0")/.."
BASE="${1:-rovalia}"
PSQL="${PSQL:-psql}"
"$PSQL" -v ON_ERROR_STOP=1 -q -d postgres -c "drop database if exists \"$BASE\" with (force)" -c "create database \"$BASE\""
"$PSQL" -v ON_ERROR_STOP=1 -q -d "$BASE" -f local/bootstrap.sql
for m in migrations/*.sql; do
  echo "→ $m"
  "$PSQL" -v ON_ERROR_STOP=1 -q -d "$BASE" -f "$m"
done
echo "Listo: postgresql://${PGUSER:-postgres}@${PGHOST:-localhost}:${PGPORT:-5432}/$BASE"
