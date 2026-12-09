# Despliegue en Homelab

Arranca primero Homelab para crear la red interna y la imagen Tinyproxy. Configura `DISCORD_BOT_TOKEN`, `DISCORD_CANAL_ID` y una clave `ADMIN_TOKEN` en el .env privado de Boletines. Desde este repositorio ejecuta `docker compose -f docker-compose.reforzado.yml config --quiet` y `docker compose -f docker-compose.reforzado.yml up -d --build`.

Abre Boletines desde el portal. Comprueba las fuentes en Estado y la entrega al canal de Discord. Conserva la política de salida por lista y el volumen de datos al actualizar. Evita borrar volúmenes.

## Clave de escritura

ADMIN_TOKEN es opcional. Vacío, el panel se puede editar desde la LAN sin clave extra: ya está detrás del login de Homelab, del cortafuegos de entrada (solo IPs privadas), de la comprobación de mismo origen y de la lista de nombres de host (anti DNS rebinding). Si quieres una segunda clave para guardar cambios, pon un valor aleatorio en el .env privado; el panel la pedirá en un diálogo. Si abres el panel con un nombre de dominio propio, añádelo a HOSTS_PERMITIDOS. La ingesta programada y el envío interno a Discord no pasan por este control HTTP.
