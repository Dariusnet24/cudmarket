#!/bin/sh
set -eu

# Railway monta los volúmenes como root. El proceso de la aplicación corre como
# usuario `node`; ajustamos el propietario del volumen de uploads antes de bajar
# privilegios. El contenedor nunca ejecuta la API como root.
if [ "$(id -u)" = "0" ]; then
  UPLOAD_PATH="${UPLOAD_DIR:-/app/uploads}"
  mkdir -p "$UPLOAD_PATH"
  chown -R node:node "$UPLOAD_PATH"
  exec gosu node "$@"
fi

exec "$@"
