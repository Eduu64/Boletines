# Despliegue en Homelab

Arranca primero Homelab para crear la red interna y la imagen Tinyproxy. Configura `DISCORD_BOT_TOKEN`, `DISCORD_CANAL_ID` y una clave `ADMIN_TOKEN` en el .env privado de Boletines. Desde este repositorio ejecuta `docker compose -f docker-compose.reforzado.yml config --quiet` y `docker compose -f docker-compose.reforzado.yml up -d --build`.

Abre Boletines desde el portal. Comprueba las fuentes en Estado y la entrega al canal de Discord. Conserva la política de salida por lista y el volumen de datos al actualizar. Evita borrar volúmenes.

## Clave de escritura

Configura ADMIN_TOKEN con una clave aleatoria en el .env privado antes de actualizar y reconstruir. Con una clave vacía la API queda en modo lectura. Usa HTTPS en la LAN o el túnel de Tailscale. La ingesta programada y el envío interno a Discord no pasan por este control HTTP.
