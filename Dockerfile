# syntax=docker/dockerfile:1
# ─────────────────────────────────────────────────────────────────────────────
# OpoAlerta Docker v2.4.0 · imagen minimalista
# · Sin build: el código se ejecuta tal cual (Node puro, cero dependencias npm)
# · node:24-alpine (LTS): trae node:sqlite estable integrado
# · Un solo proceso: servidor HTTP + programador + SQLite (node:sqlite)
# · Ajustes de RAM: heap viejo limitado (128 MB), semiespacio de 1 MB, un solo
#   hilo auxiliar de V8 y 2 hilos de libuv (la SQLite es síncrona). Medido con
#   carga sintética: unos 4 MB menos de RSS sin cambio en latencia.
# ─────────────────────────────────────────────────────────────────────────────

FROM node:24-alpine

WORKDIR /app

# tzdata para la zona horaria de las ingestas; wget para el healthcheck
# Parches de seguridad publicados después de la imagen base.
# npm y yarn no se usan en ejecución y arrastran sus propias CVE.
RUN apk upgrade --no-cache && apk add --no-cache tzdata \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /opt/yarn-*

ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATABASE_URL=file:/app/data/opoalerta.db \
    ZONA_HORARIA=Europe/Madrid \
    UV_THREADPOOL_SIZE=2 \
    NODE_OPTIONS="--max-old-space-size=128 --max-semi-space-size=1 --v8-pool-size=1"

# usuario no privilegiado
# Número fijo: es el dueño de /app/data en el volumen. Las actualizaciones de
# busybox crean «klogd» con el 100, que aquí no se usa.
RUN { deluser klogd 2>/dev/null; delgroup klogd 2>/dev/null; true; } \
 && addgroup -g 101 -S opoalerta && adduser -u 100 -S opoalerta -G opoalerta

# Solo lo que se ejecuta (~1 MB de código): sin node_modules (no existen),
# sin CLI de Prisma, sin React, sin build, sin scripts de prueba.
COPY servidor ./servidor
COPY publico ./publico
COPY package.json ./

RUN mkdir -p /app/data && chown -R opoalerta:opoalerta /app

USER opoalerta
VOLUME /app/data
EXPOSE 3000

HEALTHCHECK --interval=60s --timeout=8s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "servidor/indice.mjs"]
