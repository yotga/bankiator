#!/usr/bin/env bash
# Prueba de humo del contenedor: construye la imagen, la levanta con Docker Compose
# y comprueba los escenarios del spec `container-deployment`. Al terminar (bien o mal)
# elimina el contenedor.
#
# Uso:  docker/smoke-test.sh            (puerto del host 3100)
#       SMOKE_PORT=3200 docker/smoke-test.sh
#
# Usa un nombre de proyecto Compose propio para no interferir con un despliegue normal.
set -uo pipefail

cd "$(dirname "$0")/.."

PORT="${SMOKE_PORT:-3100}"
PROJECT="movimientos-bancarios-smoke"
BASE="http://localhost:${PORT}"
COMPOSE=(docker compose -p "$PROJECT")
export APP_PORT="$PORT"

passed=0
failed=0
ok() { echo "  ✓ $1"; passed=$((passed + 1)); }
ko() { echo "  ✗ $1${2:+ — $2}"; failed=$((failed + 1)); }
check() { # check "descripción" condición-como-comando...
  local desc="$1"; shift
  if "$@"; then ok "$desc"; else ko "$desc"; fi
}

cleanup() { "${COMPOSE[@]}" down --remove-orphans >/dev/null 2>&1 || true; }
trap cleanup EXIT

if ss -ltn 2>/dev/null | grep -q ":${PORT} "; then
  echo "El puerto ${PORT} está ocupado. Usa otro: SMOKE_PORT=<puerto> $0" >&2
  exit 2
fi

wait_healthy() {
  local cid status
  for _ in $(seq 1 60); do
    cid="$("${COMPOSE[@]}" ps -q app)"
    status="$(docker inspect -f '{{.State.Health.Status}}' "$cid" 2>/dev/null || true)"
    [ "$status" = "healthy" ] && return 0
    sleep 1
  done
  return 1
}

headers() { curl -s -o /dev/null -D - "$@" | tr -d '\r'; }
status_of() { curl -s -o /dev/null -w '%{http_code}' "$1"; }
has_header() { headers "${@:2}" | grep -qiE "$1"; }

echo "▶ Construyendo y levantando (proyecto ${PROJECT}, puerto ${PORT})…"
if ! "${COMPOSE[@]}" up --build -d >/tmp/smoke-build.log 2>&1; then
  tail -20 /tmp/smoke-build.log
  echo "✗ No se pudo construir o arrancar el contenedor" >&2
  exit 1
fi
CID="$("${COMPOSE[@]}" ps -q app)"

echo "▶ Contenedor"
check "queda healthy" wait_healthy
check "política de reinicio unless-stopped" test "$(docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' "$CID")" = "unless-stopped"
check "sistema de archivos de solo lectura" test "$(docker inspect -f '{{.HostConfig.ReadonlyRootfs}}' "$CID")" = "true"
check "nginx no se ejecuta como root" test "$("${COMPOSE[@]}" exec -T app id -u)" != "0"
uids="$(docker top "$CID" -o pid,uid | awk 'NR>1 {print $2}')"
check "hay procesos de nginx en ejecución" test -n "$uids"
check "todos los procesos con usuario no root" bash -c "! grep -qx '0' <<< '$uids'"
check "node no existe en la imagen" bash -c "! ${COMPOSE[*]} exec -T app sh -c 'command -v node' >/dev/null 2>&1"
served="$("${COMPOSE[@]}" exec -T app sh -c 'ls -1 /usr/share/nginx/html')"
unexpected="$(echo "$served" | grep -vE '^(index\.html|sw\.js|workbox-[a-z0-9]+\.js|manifest\.webmanifest|favicon\.svg|icon-maskable\.svg|assets)$' || true)"
check "el directorio servido solo contiene el build" test -z "$unexpected"
check "logs sin errores ni avisos" bash -c "! ${COMPOSE[*]} logs --no-color app 2>&1 | grep -qiE 'emerg|alert|crit|error|warn|can not'"

echo "▶ HTTP"
ASSET="$(curl -s "$BASE/" | grep -oE 'assets/index-[^"]+\.js' | head -1)"
# sw.js referencia el script de Workbox sin extensión: define(["./workbox-<hash>"], …)
WORKBOX="$(curl -s "$BASE/sw.js" | grep -oE '\./workbox-[a-z0-9]+' | head -1 | sed 's#^\./##; s#$#.js#')"
check "se localiza el asset principal ($ASSET)" test -n "$ASSET"
check "se localiza el script de Workbox ($WORKBOX)" test -n "$WORKBOX"
check "200 en /" test "$(status_of "$BASE/")" = "200"
check "200 e index.html en /cualquier/ruta" bash -c "curl -s '$BASE/cualquier/ruta' | grep -q '<div id=\"app\">'"
check "404 en /assets/no-existe.js" test "$(status_of "$BASE/assets/no-existe.js")" = "404"
check "manifest con application/manifest+json" has_header '^content-type: application/manifest\+json' "$BASE/manifest.webmanifest"
check "gzip con Accept-Encoding" has_header '^content-encoding: gzip' -H 'Accept-Encoding: gzip' "$BASE/$ASSET"
check "Server sin versión" bash -c "curl -s -o /dev/null -D - '$BASE/' | tr -d '\r' | grep -qx 'Server: nginx'"

echo "▶ Caché"
for path in / /index.html /sw.js "/$WORKBOX" /manifest.webmanifest /cualquier/ruta; do
  check "no-cache en $path" has_header '^cache-control: no-cache$' "$BASE$path"
done
check "caché inmutable de un año en /$ASSET" has_header '^cache-control: public, max-age=31536000, immutable$' "$BASE/$ASSET"

echo "▶ Cabeceras de seguridad"
for path in / /sw.js "/$ASSET" /manifest.webmanifest /assets/no-existe.js; do
  n="$(headers "$BASE$path" | grep -ciE '^(x-content-type-options: nosniff|x-frame-options: deny|content-security-policy: frame-ancestors|referrer-policy: no-referrer)')"
  check "4 cabeceras en $path" test "$n" = "4"
done

echo "▶ Reinicio automático"
before="$(docker inspect -f '{{.RestartCount}}' "$CID")"
"${COMPOSE[@]}" exec -T app sh -c 'kill -TERM 1' >/dev/null 2>&1 || true
sleep 3
check "se reinicia tras caer el proceso principal" test "$(docker inspect -f '{{.RestartCount}}' "$CID")" -gt "$before"
check "vuelve a estar healthy" wait_healthy

echo
echo "Resultado: ${passed} correctas, ${failed} fallidas"
[ "$failed" -eq 0 ]
