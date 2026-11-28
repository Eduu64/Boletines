# OpoAlerta Docker v2.3.22

Alertas personales de **ofertas de empleo público** (oposiciones, personal laboral, bolsas): ingesta diaria del **BOE y de 15 boletines oficiales más**, panel web local y avisos automáticos a **Discord**.

**Todo local y privado**: un solo proceso Node con SQLite integrada, sin React, sin Next.js, sin Prisma y **sin una sola dependencia npm** (`node_modules` no existe). Solo hablas con los boletines oficiales y con Discord.

```bash
cp .env.example .env        # opcional: ajusta valores
docker compose up -d --build
# panel: http://IP-DEL-SERVIDOR:3000 — SOLO responde a tu red local
# (internet recibe un 403); ¿blindaje extra? modo reforzado con proxy interno:
#   docker compose -f docker-compose.reforzado.yml up -d --build
```

También en local si tienes **Node 22.5+** (`node -v`):

```bash
node servidor/indice.mjs    # panel en http://localhost:3000
```

---

## Novedades v2.3.22

- **Arreglado: el filtro «Estatal» dejaba pasar boletines autonómicos** («antes puse estatal y me ponía cosas del BOE catalán o valenciano»): el enriquecimiento del ámbito solo clasifica documentos del BOE — los otros 15 boletines se guardaban **sin ámbito** y el filtro, para no perder avisos, no excluye lo desconocido → DOGC, DOGV, BOCM… entraban en alertas estatales. Ahora cada boletín no estatal lleva su ámbito **por definición**: los 13 autonómicos cuentan como Autonómico y CIDO (Dip. Barcelona) como Provincial; el BOE sigue clasificándose documento a documento y lo que no se pueda clasificar no se excluye (igual que antes). Migración automática al arrancar: los anuncios ya guardados de esas fuentes reciben su ámbito (no toca al BOE). Además `mapearAmbito` ahora reconoce los nombres de las comunidades («Cataluña», «Comunitat Valenciana»… antes caían en el final «estatal»), diputaciones y cabildos. Nueva prueba `scripts/prueba-ambito.mjs` (26 aserciones, integrada en la batería). El formulario de alertas lo explica bajo el selector de Ámbito.
- **Rejilla de boletines como «chips»**: las casillas del selector «Boletines a vigilar» (Alerta nueva y Editar) tienen borde propio y se resaltan al marcarlas — antes eran etiquetas peladas y se veía desordenado, sobre todo en móvil (reportado por el usuario).

## Novedades v2.3.21

- **Diagnóstico de red cuando todo dice «fetch failed»**: la ingesta del modo reforzado fallaba con un «fetch failed» genérico que no decía si el problema era el proxy, el DNS o el portal (y el DOCM además traga su error de red a propósito para los días sin boletín, así que un «– docm: sin datos» no prueba que la red funcione — ojo con eso al leer el panel). Ahora **cada error de red lleva la causa real entre paréntesis**: «fetch failed (ECONNREFUSED 172.18.0.3:3128)» = el Squid no vive ahí; «fetch failed (Proxy response (403) !== 200 when HTTP Tunneling)» = el proxy deniega el dominio; «ENOTFOUND/EAI_AGAIN» = DNS roto; «HTTP 500» y demás errores no-red quedan intactos. Aplica a las fuentes (con el BOE conservando la causa en su «sin conexión (…)») y a Discord («Sin conexión con Discord: … (causa)»).
- **Nuevo `scripts/diagnostico-red.sh`**: prueba EN ORDEN cada eslabón en tu servidor — contenedores, host→internet, variables de proxy dentro de la app, app→proxy, DNS del proxy, proxy→internet (TCP 443) y el camino completo app→proxy→boe.es igual que la ingesta — y para cada fallo imprime la causa probable y el comando de arreglo. Ejecútalo cuando la ingesta no baje anuncios: `bash scripts/diagnostico-red.sh` (con sudo si Docker lo pide) y pega la salida completa si pides ayuda.
- Verificado con pruebas reales de red: proxy que deniega el CONNECT → «Proxy response (403)…»; puerto del proxy muerto → «ECONNREFUSED ip:puerto»; error HTTP (500) → intacto. Además comprobado que el `fetch` de Node 24 honra `NODE_USE_ENV_PROXY` (el CONNECT llega al proxy), que es la base de todo el modo reforzado.

## Novedades v2.3.20

- **Arreglado: el panel se quedaba en «Cargando…» para siempre** (defecto de la v2.3.19 empaquetada): el código nuevo del selector de boletines llamaba al helper del panel con `$("#a-boletines")` (estilo CSS), pero `getElementById` no admite el prefijo `#` — devolvía `null`, la carga de `app.js` moría en ese punto y **nada de lo posterior se ejecutaba**: KPIs a cero con puntos suspensivos, «Estado de los boletines» en «Cargando…», pestañas muertas (Alertas/Convocatorias/Sistema sin pintar datos). Ahora el helper acepta ambas formas (`"a-boletines"` y `"#a-boletines"`), el panel carga entero y todo el flujo de alertas multi-boletín está verificado de punta a punta con navegador real (crear → editar → probar → pausar → reactivar → borrar, escritorio y móvil). Detectado en la revisión completa de GUI/responsive pedida para esta versión.

## Novedades v2.3.19

- **Boletines seleccionables por alerta**: el formulario «Alerta nueva» (y el diálogo «Editar») añade una cuadrícula de casillas con los 16 boletines — si solo te interesa el personal laboral de Madrid, marcas **BOCM · Madrid**, escribes «personal laboral» como palabra clave y esa alerta ignora todo lo demás. Sin marcar ninguna casilla la alerta vigila **todos** los boletines activos, exactamente como hasta ahora (tus alertas existentes no cambian: la columna nueva nace vacía y la migración es automática al arrancar). La tarjeta de cada alerta muestra la selección («📰 BOCM · Madrid» o «📰 todos los boletines»), la API valida los ids contra el registro de fuentes (`boletines: ["bocm","boe"]`, un id desconocido → 400) y la vista previa «Probar» también respeta el filtro. Nueva prueba `scripts/prueba-boletines-alerta.mjs` (motor real de matching, 21 aserciones) + 12 aserciones E2E nuevas en la batería.

## Novedades v2.3.18

- **Intentos HTTPS del móvil cortados al instante en el frontal**: si el navegador (típico en móvil) pedía `https://…` — por la dirección tecleada a mano o porque Chrome «sube» http a https por su cuenta — los bytes TLS llegaban hasta la app, que respondía un 400 en texto dentro de un socket que el navegador espera cifrado; Chrome lo reintentaba unas cuantas veces y se rendía con **«ERR_TOO_MANY_RETRIES / es posible que esté inactiva o trasladada»**, aunque desde el PC se viera perfecto. Ahora el frontal espía el primer byte y, si es un handshake TLS (0x16), cierra la conexión al instante y sin responder: el intento https falla limpio, Chrome rebota a `http://` por su cuenta y el panel carga. El panel es y sigue siendo **solo HTTP dentro de tu LAN** (el cifrado lo aportaría un proxy inverso con certificado, fuera del alcance de este proyecto). Nueva prueba `scripts/prueba-frontal.mjs`: HTTP pasa, TLS se corta sin respuesta, el frontal sigue sirviendo y dos clientes concurrentes entran a la vez.
- **Multi-dispositivo confirmado**: el panel es un servidor web de tu LAN — PC, portátil, tablet y móvil a la vez, sin límite ni sesión. Cualquier navegador de tu red entra en `http://IP-DEL-SERVIDOR:3000`; desde fuera (datos móviles/internet) recibe un 403 por diseño.

## Novedades v2.3.17

- **Proxy en bucle de reinicio arreglado** («Squid is already running: Found fresh instance pid file (/tmp/squid.pid) with pid 1»): la capa escribible del contenedor sobrevive al reinicio (solo se borra al recrerarlo), así que el pid file que el Squid anterior dejó en `/tmp` seguía ahí tras un reinicio del daemon o de la máquina; el Squid nuevo nace otra vez como pid 1, lee ese fichero, ve «un proceso vivo con ese pid» (él mismo) y muere — y Docker lo relanza en bucle infinito. Síntoma doble: `docker ps` con el proxy en `Restarting` todo el rato y **toda la salida de la app fallando** («Sin conexión con Discord: fetch failed» — las peticiones a Discord atraviesan ese proxy). Ahora un script de entrada (`proxy/entrada.sh`) borra los pid files residuales antes de arrancar; en este contenedor no puede haber otro Squid (el CMD es el único proceso), así que el borrado es siempre seguro y el healthcheck sigue funcionando. Arreglo inmediato sin actualizar: `docker compose -f docker-compose.reforzado.yml up -d --force-recreate proxy`.
- **Relleno de días perdidos ampliado y diario**: la ventana de recuperación (`BACKFILL_DIAS`) estaba limitada a 14 días — ahora admite hasta **30** (con `BACKFILL_DIAS=20` en el `.env` ya tienes tus 20). Y ya no hace falta reiniciar el contenedor para recuperar un día fallido: tras el **último horario diario** de ingesta (por defecto las 11:35), el planificador comprueba los últimos N días y reingesta los que no tengan registro correcto (hoy no: acaba de intentarse). Igual que siempre: solo días sin ingesta «ok», de más antiguo a más reciente, idempotente y sin notificaciones duplicadas (los anuncios ya guardados se saltan).
- Imágenes etiquetadas `2.3.17` en el compose (iban rezagadas en `2.3.12` desde la v2.3.13: al actualizar, las tres se recrean limpias).

## Novedades v2.3.16

- **Buscador maquetado con rejilla fija**: con la llegada del filtro de Temática la fila de filtros del buscador (flexbox con wrap) partía la línea donde pillara — en muchas ventanas quedaba una fila de 6 campos apretados y «Hasta» huérfana abajo, estirada a todo lo ancho. Ahora es una **rejilla determinista**: fila 1 = Buscar + Temática (los dos filtros de contenido, anchos); fila 2 = Tipo, Ámbito, Boletín, Desde, Hasta y el botón Buscar, todos iguales. En tablet (700-999 px) se ordena en 2 columnas holgadas y en móvil (<700 px) todo apila a una columna. Verificado a 1440/1280/1024/900/768/390 px.
- **CSS/JS sin caché agresiva del navegador**: los estáticos iban con `Cache-Control: max-age=3600` y, al actualizar el contenedor, el navegador seguía pintando la interfaz vieja hasta una hora (típico «he actualizado y no cambia nada»). Ahora `no-cache`: el navegador revalida siempre y los cambios de interfaz se ven al refrescar. Ficheros diminutos en LAN — el coste es despreciable.

## Novedades v2.3.15

- **Filtro de temática en la búsqueda**: desplegable nuevo junto a Boletín con 10 temáticas — Informática·TIC, Personal laboral, Sanidad, Educación·Docencia, Defensa·Militares, Ingeniería·Obra, Administración·Gestión, Justicia, Policía·Seguridad y Bomberos·Emergencias (`GET /api/tematicas` + filtro en `GET /api/convocatorias?tematica=…`). Cada temática es una lista de palabras/frases que se buscan como substring **sin acentos** en título + organismo (mismo motor que las alertas); las keywords cortas (≤4 letras, p. ej. «tic») solo cuentan como **palabra completa** para que «matemáticas» o «auténtico» no cuelen. Se combina con todos los demás filtros (texto, tipo, ámbito, boletín, fechas).
- **Diagnóstico del 401 del bot**: si lo pegado como token no tiene la forma de token de bot (dos puntos, p. ej. `MTIz…​.XXX.YYY`), la app ni llama a Discord: responde directamente «Eso no parece un token de bot: probablemente copiaste el Client Secret» (el token se copia en discord.com/developers → tu aplicación → **Bot → Reset Token → Copy**). Y si Discord devuelve 401, el detalle ahora explica la vía completa (regenerar token → pegar el nuevo). El texto de ayuda bajo el campo del token también lo aclara.

## Novedades v2.3.14

- **Reintentos retirados**: la v2.3.13 añadió reintentos automáticos ante 5xx en `postFormulario` (para el DOGC); no aportan valor en el despliegue real y se quitan — el comportamiento de ingesta vuelve a ser el de la v2.3.12. Nada más cambia: el botón «Probar bot», el aviso token-sin-canal y el pie eliminado se mantienen tal cual.

## Novedades v2.3.13

- **Bot de Discord verificable desde la web**: botón **«🔊 Probar bot»** en Ajustes generales — envía un mensaje de verdad al canal por defecto (`POST /api/discord/probar`). Si algo falta, el fallo se ve al instante y no cuando ya corre la ingesta: sin token y sin canal → «Sin bot configurado…»; con canal pero sin token → «Falta el token del bot»; con token pero sin canal → «…con solo el token el bot no sabe a dónde escribir». Ese era el fallo clásico: **el bot necesita token Y canal** (el campo «Canal por defecto» está justo debajo del token; si no, un canal en cada alerta). Además el panel avisa en rojo si hay token pero no canal.
- **DOGC con reintentos**: el servicio del DOGC (Generalitat) devuelve HTTP 500 de forma intermitente desde algunas IPs — no es el cortafuegos (`portaldogc.gencat.cat` y `dogc.gencat.cat` ya estaban en las dos listas blancas). Ahora `postFormulario` reintenta 2 veces (esperas de 700 ms y 1,4 s) ante 5xx y fallos de red, y si sigue fallando el detalle del panel lo dice claramente: «el servicio del DOGC falla de forma intermitente; prueba a ingestar de nuevo en unos minutos».
- **Pie eliminado** en panel y página de estado: la GUI se queda sin la línea «Sin telemetría · todo en local».

## Novedades v2.3.12

- **Portal europeo (EPSO) arreglado**: la plataforma de selección de EU Careers se mudó al subdominio **`selection.eu-careers.europa.eu`** — el dominio clásico `eu-careers.europa.eu` (el que pegaste) solo hace un redirect HTTP hacia él, y ese segundo salto moría en las dos listas blancas (el cortafuegos de salida de la app y el proxy del modo reforzado, que filtran por host exacto), así que la fuente EPSO daba error en el panel. Ahora la lista se pide directamente al dominio nuevo, sin redirect, y ambos hosts están en `servidor/cortafuegos.mjs` y `proxy/dominios.list`. El parser no cambiaba: sobre el HTML real de hoy extrae las 16 ofertas en marcha (Ciberseguridad, IA, Ciencia de datos, Nubes y redes…) y el fixture se ha regenerado con esa página real.
- **Alerta precargada «Informática · TIC · Grupos A1/A2»**: convocatorias para informáticos — keywords como «informática», «TIC», «tecnologías de la información», «ciberseguridad», «ciencia de datos», «grupo A1», «grupo A2»… Se crea sola al arrancar, también sobre tu base actual (las semillas solo se crean si no existen). Matiz honesto: el matching es por substring, así que las frases «grupo A1/A2» disparan la alerta aunque la convocatoria no sea TIC (si el título dice «Grupo A1»); los títulos que solo ponen «(A1)» entre paréntesis NO la disparan. ¿Quieres todos los A1/A2 sin excepción? Edita la alerta en el panel y añade las keywords «A1, A2».
- **Plantillas de alerta en el panel**: tres accesos rápidos sobre el formulario «Alerta nueva» — *Informática · TIC (A1/A2)*, *Personal laboral* e *Ingeniería de obra* — que rellenan nombre, keywords y modo con un clic; editables antes de crear.
- **GUI minimalista, sin marca**: cabecera y pie sin logo, sin nombre y sin versión en las dos páginas (panel y estado del servicio): solo un título sobrio («Empleo público»), la navegación de siempre y un pie de una línea («Sin telemetría · todo en local»). Ventanas, tarjetas, campos y formularios: exactamente como estaban.

## Novedades v2.3.11

- **Rendimiento del panel y de «Estado del servicio»** (cero cambios funcionales: lo mismo, pero antes):
  - El esquema de la base de datos se comprueba **una vez por proceso** y no en cada petición a la API (antes: ~27 sentencias DDL sincrónicas por sondeo — trabajo invisible que pesaba en equipos modestos).
  - `/api/estado` lleva **caché de 3 segundos** invalidada por cualquier escritura: el panel sondea cada 45 s (y cada 4 s durante una ingesta) y la página de estado cada 45 s — los sondeos seguidos comparten la misma respuesta en lugar de repetir las consultas de SQLite; tras «Ingestar ahora» o guardar ajustes se recalcula siempre.
  - **Índice nuevo** `IngestaLog(fuente, fechaBOE, createdAt)`: el «estado por fuente» (ventana `PARTITION BY fuente`) y el resumen `GROUP BY fuente` pasan de recorrer y ordenar la tabla entera a leer el índice (DDL idempotente: se crea solo al arrancar, también sobre tu base existente).
  - **Frontend espabilado**: si el estado no ha cambiado no se repinta nada (la RAM, que fluctúa en cada sondeo, no cuenta para la comparación) y el sondeo se pausa mientras la pestaña del navegador no está visible.
  - **Registro de peticiones lentas**: cualquier respuesta de más de 800 ms se anota en el log del contenedor (`[opoalerta] lento: GET /api/estado — 912 ms`) — si algo vuelve a notarse lento, habrá un dato concreto y no una impresión.

## Novedades v2.3.10

- **Corregido el empaquetado del frontal (bug de la v2.3.9: imposible de construir)**. Su servicio usaba `build: ./frontal`, así que el contexto de construcción era SOLO la carpeta `frontal/` y los `COPY servidor/cortafuegos.mjs` / `COPY frontal/frontal.mjs` del `frontal/Dockerfile` — rutas relativas a la raíz del proyecto — fallaban siempre con `«/frontal/frontal.mjs» not found`. No era un problema de cómo copiaras los archivos: ningún despliegue de la v2.3.9 pudo construir el frontal. Ahora el servicio declara `context: .` + `dockerfile: frontal/Dockerfile` (contexto = raíz, rutas de COPY correctas). **Para actualizar**: sustituye tu carpeta del proyecto por este zip (o al menos `docker-compose.reforzado.yml`) y recrea: `docker compose -f docker-compose.reforzado.yml up -d --build`.
- **`.dockerignore` en la raíz**: los dos contextos de construcción (app y frontal, ambos desde la raíz) dejan de enviar al demonio de Docker los scripts y fixtures de prueba, los zips de versiones anteriores, los README, los datos locales y el `.env` con tus tokens en cada `--build`: solo sube `servidor/`, `publico/`, `frontal/` y `package.json` (~1 MB de código).
- Precisión de referencia: el comportamiento de Docker (puertos no publicados en redes `internal: true`) está confirmado por los mantenedores en la discusión [moby/moby#53256](https://github.com/moby/moby/discussions/53256).

## Novedades v2.3.9

- **El frontal del modo reforzado ahora aplica el cortafuegos de entrada**. En la v2.3.8 el frontal era una tubería socat «ciega»: recibía el puerto publicado y reenviaba a la app sin mirar quién llamaba, así que — como advertía el diagnóstico externo — el cortafuegos de entrada de la app dejaba de discriminar (todas las visitas llegaban desde la IP privada del frontal). La v2.3.9 lo convierte en una **puerta con cortafuegos**: `frontal/frontal.mjs` (~60 líneas de Node) aplica **el mismo `permitirEntrada`** de `servidor/cortafuegos.mjs` (módulo compartido, cero divergencia de política) a la **IP real del visitante** — el reenvío de Docker conserva la IP de origen — y una IP pública recibe un **403 en la puerta**, antes de tocar la app. Se recupera así la garantía de la v2.3.3 en el modo reforzado: aunque el puerto acabara expuesto a internet (p. ej. un port-forward del router), internet no obtiene respuesta. La app conserva su filtro como segunda capa. Coste: el frontal pasa de ~3 MB (socat) a ~45 MB (Node), con techo de 64 MB (`LIMITE_FRONTAL`) y compartiendo la base `node:24-alpine` con la app (en disco apenas añade nada). Verificado E2E: loopback atraviesa la tubería (HTTP 200) y una IP no privada real recibe el 403 sin llegar a la app (`scripts/prueba-cortafuegos.mjs`).

## Novedades v2.3.8

- **El panel vuelve a ser accesible en el modo reforzado: contenedor «frontal»**. Causa raíz confirmada con los mantenedores de Docker ([moby/moby#53256](https://github.com/moby/moby/discussions/53256)): los puertos publicados se instalan a través de la red de puerta de enlace del contenedor, y un contenedor que SOLO está en redes `internal: true` no tiene ninguna — la configuración se acepta pero **no se publica nada** (`NetworkSettings.Ports` vacía). Por eso la app estaba viva por dentro y el host no la alcanzaba jamás (y por eso `docker compose port` respondía «:0»). Arreglo estándar recomendado por Docker: un contenedor mínimo **frontal** en las redes interna + salida que recibe el puerto publicado y lo reenvía a `opoalerta:3000`. La app sigue **sin internet y sin acceso a tu LAN**; el frontal no ejecuta código de la app ni guarda nada. En la v2.3.8 el frontal era una tubería socat (la IP que la app veía era siempre la del frontal, así que su cortafuegos de entrada dejaba de discriminar: corregido en la v2.3.9). El modo reforzado queda en **tres contenedores** (frontal + app + proxy) y `prueba-proxy.sh` se adapta a la nueva topología: la publicación se comprueba en el frontal y su diagnóstico extra distingue frontal caído / publicación / colisión de subred / cortafuegos del host.

## Novedades v2.3.7

- **Diagnóstico extra del paso C** (app viva + puerto publicado + el host no llega): el script prueba ahora DIRECTO al contenedor por su IP (saltando docker-proxy y el DNAT), muestra la publicación real según `docker inspect` (el `docker compose port` tiene un bug que responde `:0`), lo que escucha en el puerto del host y **la ruta que sigue el host hacia el contenedor**. Con eso distingue en un vistazo los 3 casos: capa de publicación de Docker (arreglo: `systemctl restart docker`), **colisión de subred con una VPN u otra red en 172.x** (la ruta no va por el bridge; arreglo: mover una de las dos redes) y cortafuegos del host (ufw/firewalld/OUTPUT).

## Novedades v2.3.6

- **La prueba del panel es una escalera de diagnóstico A→D** que señala el punto exacto donde se rompe la cadena (app viva dentro del contenedor → puerto publicado por Docker → loopback del host → IP de la LAN, que es lo que abre tu navegador) y, para cada paso que falla, imprime la causa probable y el comando de arreglo concreto (recrear el stack, corregir `PUERTO_PUBLICADO` del `.env`, cortafuegos del host…).
- **Sin falsos negativos por el proxy del servidor**: `curl`/`wget` de la prueba ignoran ahora el `http_proxy` del entorno (`--noproxy '*'`) — antes, un servidor con proxy de salida configurado en el shell daba «panel no accesible» aunque el panel estuviera perfecto.
- **Detección de bucle de reinicios**: la app puede estar viva a medias (las pruebas de red usan `exec` y pasarían) mientras el panel está muerto; las comprobaciones previas muestran ahora estado, reinicios, última salida y OOM del contenedor, y avisan con el log antes de empezar.

## Novedades v2.3.5

- **`prueba-proxy.sh` ahora dice la causa, no solo «falla»**: antes escondía toda la salida de error y un contenedor parado contaba como «5 fallan». Ahora tiene comprobaciones previas (¿Docker accesible? ¿ejecutando desde la carpeta del proyecto? ¿contenedores en marcha? — con el `ps` y el log de la app impresos si no), imprime el **detalle real** de cada prueba que falla, comprueba la salud del Squid, usa `wget` si el servidor no tiene `curl` y lee el puerto del `.env`.

## Novedades v2.3.4

- **Adiós al problema de permisos de `./data`**: la base de datos pasa a un **volumen con nombre** (`opoalerta-data`) en ambos compose. Con la carpeta `./data` montada desde el host pasaba esto: si la carpeta no existía, Docker la creaba como **root**, y la app (usuario sin privilegios `opoalerta`) no podía escribir su SQLite — y crearla a mano no arreglaba nada salvo que acertaras con el uid exacto del contenedor. El volumen con nombre se inicializa **con el dueño de `/app/data` en la imagen** (comportamiento estándar de Docker), así que funciona a la primera y sin tocar el host. Nombre fijo: estable aunque renombres la carpeta del proyecto. OJO: `docker compose down` conserva el volumen; **`down -v` lo borra** (con la base de datos dentro). Copia de seguridad y migración: ver «Tus datos» más abajo.

## Novedades v2.3.3

- **Cortafuegos de entrada: el panel solo se sirve a tu red local**. La app comprueba la IP de origen de cada petición y solo responde a IPs privadas (192.168/10/172.16, redes Docker y loopback) — una IP pública de internet recibe un **403 inmediato** sin procesar nada, y el intento queda anotado en la consola del servidor (`CORTAFUEGOS_ENTRADA=lan` por defecto; `off` lo desactiva). Es el espejo del cortafuegos de salida: ahora la app filtra en ambos sentidos. Se publica en todas las interfaces (`PUERTO_PUBLICADO=0.0.0.0` por defecto) para que tu LAN entre sin configurar nada e inmune a cambios de IP por DHCP; si quieres que Docker ni siquiera abra el puerto en la interfaz pública, pon `PUERTO_PUBLICADO=<IP-LAN>`. Visible en `/api/estado` (`cortafuegos.entrada`). Verificado con 19 comprobaciones nuevas en `scripts/prueba-cortafuegos.mjs`.

## Novedades v2.3.2

- **El panel ya no se publica a ciegas en todas las interfaces**: Docker ata el puerto a `127.0.0.1` por defecto (solo el propio servidor; túnel SSH `ssh -L 3000:localhost:3000 usuario@servidor`) y `PUERTO_PUBLICADO` decide la interfaz. Sustituido en v2.3.3 por el cortafuegos de entrada, que filtra a nivel de aplicación y permite abrir el panel a la LAN sin exponerlo a internet.

## Novedades v2.3.1

- **Modo reforzado con proxy interno (opcional)**: `docker compose -f docker-compose.reforzado.yml up -d --build` monta además un **proxy Squid** y deja la app en una red Docker **sin internet**: su única salida es ese proxy, que solo permite túneles TLS hacia los 16 boletines y Discord. Es la **segunda capa** sobre el cortafuegos de la app (que sigue activo): aunque el código se viera comprometido, ninguna conexión a otro destino saldría —muere en la red— y tampoco puede iniciar conexiones a tu LAN (192.168.x.x). El panel sigue abriéndose desde tu LAN por el puerto publicado. Coste: ~25 MB de RAM. **100 % Docker**: dos contenedores y dos redes gestionadas por Docker; el sistema operativo del host no se toca (sin iptables, sin ufw, sin servicios ni usuarios del host) — solo comandos de `docker compose`. Verificado con 8 pruebas funcionales (túnel permitido, dominio y puerto bloqueados, HTTP plano bloqueado y el `fetch` nativo de Node 24 atravesando el proxy con `NODE_USE_ENV_PROXY`, sin dependencias); en tu servidor: `bash scripts/prueba-proxy.sh`. **Por qué Squid y no Caddy**: Caddy es un *reverse* proxy (se pone delante de un servidor); como proxy de salida (*forward*) necesita un plugin no oficial con imagen a medida. Squid trae ACLs de dominio de serie, pesa ~7 MB instalados y su config son 20 líneas; tinyproxy es aún más pequeño pero filtra por subcadena (menos estricto).

## Novedades v2.3.0

- **BOE arreglado de verdad**: su orquestador prueba ahora sus 4 accesos directos con **una conexión de 8 s por endpoint** (antes el 1.º consumía 43 s de los 45 de techo y los otros tres respaldos nunca llegaban a probarse). Sin relés ni servicios externos: solo tu red → boe.es. Si un cortafuegos bloquea www.boe.es, la ingesta falla en ~17 s con un mensaje que lo dice claro (y queda anotado 10 min para no repetir la espera); si el BOE contesta 404 (domingo/festivo), se registra como «sin boletín» y no como error.
- **Cortafuegos de salida integrado (lista blanca)**: la app solo puede conectar a los portales de los 16 boletines y a Discord (discord.com/discordapp.com). Cualquier otra conexión —error de código, URL pegada a mano, dependencia comprometida— se bloquea **antes de salir** con un mensaje claro. `CORTAFUEGOS_SALIDA=off` lo desactiva; `SALIDA_EXTRA=host1,host2` añade dominios. Los dominios exactos están en `servidor/cortafuegos.mjs`.
- Prueba nueva `scripts/prueba-cortafuegos.mjs` (permitidas/bloqueadas/interruptores) integrada en la batería completa.

## Novedades v2.2.0

- **Fin del «HTTP 409» en la ingesta**: si ya hay una ingesta en marcha, el panel muestra ahora «Ya hay una ingesta en marcha» con su motivo (y el botón cambia a «⏳ Ingesta en marcha…», deshabilitado) en lugar de un error críptico. La API devuelve el motivo en el campo `error` del 409 y `/api/estado` expone `ingestaEnCurso` (sondeo rápido cada 4 s mientras dura).
- **Botón «⏸ Pausar / ▶ Reactivar» en cada alerta** (antes solo Probar/Editar/Borrar y no había forma de desactivar una alerta desde el panel): pausa la alerta sin borrarla; el estado `activa` se guarda y respeta el programador.
- **Ingestas que ya no se cuelgan**: techo de 45 s por boletín (antes un portal inalcanzable retenía el bloqueo minutos y todo lo demás devolvía 409) y presupuesto total de 90 s para el enriquecimiento del ámbito (si boe.es no responde, se aborta pronto y los anuncios se guardan sin ámbito; antes podía estar hasta 80 minutos intentándolo).
- **BOCM (Madrid) con días pasados**: la portada solo enlaza el último boletín, así que el backfill nunca encontraba el de días anteriores y Madrid salía «sin datos» siempre. Ahora se estima el nº correlativo (lunes a sábado) desde el último boletín, se prueban pocos candidatos y se verifican con `<fecha_publicacion>`; verificado en vivo: 62 anuncios de Madrid de dos días distintos.
- **Servidor accesible desde fuera**: la dirección de escucha era `process.env.HOSTNAME` (el ID del contenedor en Docker, no una IP): el panel podía quedar atado a una interfaz equivocada y no verse desde el navegador. Ahora se usa `HOST` (por defecto `0.0.0.0`).
- **Modo embebible opcional**: `PERMITIR_EMBEBER=1` permite mostrar el panel dentro de un iframe externo (p. ej. paneles de vista previa); por defecto sigue prohibido enmarcar la app (anti-clickjacking).

## Novedades v2.1.0

- **Bug crítico corregido**: el servidor buscaba los estáticos en `publico/static/…` (que no existe), así que **el CSS y el JavaScript del panel daban 404** y la GUI se veía como HTML sin estilos ni interactividad. Ahora `/static/X` se sirve desde `publico/X`.
- **GUI rediseñada completa** (profesional y responsive, estilo opoalerta.es): cabecera con marca, pestañas segmentadas, tarjetas de estadísticas, **franja de los 16 boletines con su estado en el Panel**, chips de boletín por ámbito, tablas y formularios limpios, vista móvil sin desbordes. Además, todos los estilos van por clases: la CSP estricta bloquea los `style="…"` en línea y por eso muchas reglas no se aplicaban.
- **Estado del servicio veraz**: el estado de cada fuente es ahora el del **boletín más reciente con registro** (antes mostraba el del día más viejo del backfill y daba la impresión de que el BOE «estaba caído»). La página de estado muestra ahora los 16 boletines (también los que nunca se han ejecutado), en tarjetas y en tabla.
- **Fin de semana sin falsos errores**: DOGV, DOGC, CIDO y BOCM devuelven ahora «sin datos» (correcto) en lugar de «error» cuando el día no tiene boletín (sábados, domingos y festivos).
- **Personal laboral verificado con el BOE real**: las convocatorias de personal laboral se publican en la **sección 2B** (epígrafes «Personal laboral», «Personal funcionario y laboral»), no en la 2A (que solo trae nombramientos y situaciones de quien ya fue seleccionado). La 2B se lee completa, así que ya entra todo. Ver **informe de verificación**.
- **Menos RAM y disco**: techo de heap 160 MB + semiespacio 2 MB (`NODE_OPTIONS`), purga de `IngestaLog` mayor de 180 días, checkpoint del WAL tras cada purga (el `-wal` no crece sin fin), caché LRU de estáticos en memoria y `.dockerignore` más estricto (sin scripts ni fixtures en el contexto de build).
- **Verificador de firewall en lotes de 4** (~35 s peor caso, antes >2 min en serie).
- Backfill del arranque de **más antiguo a más reciente** (el último registro de cada fuente es siempre el día más nuevo).
- Pruebas idempotentes (`prueba-completa.mjs` limpia su BD al empezar).

## Qué hay dentro

| | |
| --- | --- |
| **Ingesta** | BOE (sección 2B) + BOCM · BOJA · DOGV · DOGC · BOCYL · DOE · BOIB · BOA · BOC (Canarias) · BOPV · DOG · DOCM · BOPA · CIDO · EPSO (UE) — **16 fuentes**, todas las del proyecto open source [opoalerta/opoalerta](https://github.com/opoalerta/opoalerta) |
| **Panel web** | HTML + JS vanilla (4 pestañas: Panel, Convocatorias, Alertas, Sistema) + página «Estado del servicio». Sin framework, sin build |
| **Alertas** | Palabras clave (modo «todas»/«cualquiera»), organismo, ámbito, solo-convocatorias; matching sin acentos ni puntuación |
| **Avisos** | Discord: bot global (token + canal) o webhook por alerta. Reintentos ante rate-limit |
| **Base de datos** | SQLite con `node:sqlite` (integrada en Node). WAL, esquema idempotente, compatible con la v1.2.0 (misma base se reutiliza). Vive en el volumen Docker `opoalerta-data` (permisos correctos sin tocar el host) |
| **Programador** | Cron propio (5 campos, `* , - /`) dentro del proceso. Ingesta 09:00 + reintento 11:35 (hora de España) y *backfill* de los días perdidos al arrancar |
| **Seguridad** | CSP estricta (todo `self`, sin inline), `X-Frame-Options DENY`, `nosniff`, `Referrer-Policy`, webhook solo Discord (o localhost en pruebas), comparación de token en tiempo constante, límite de escrituras por IP, usuario no root, `cap_drop ALL` |

## Fuentes y cómo se leen

Cada boletín es un módulo de `servidor/fuentes/` con la misma interfaz (`id, nombre, ámbito, licencia, obtener(fecha)`). Añadir uno nuevo = un archivo más y registrarlo en `servidor/fuentes/index.mjs`.

| Fuente | Sección de empleo que se lee | Método |
| --- | --- | --- |
| BOE | **2B · Oposiciones y concursos** — aquí se publica TODO el empleo: funcionarios **y personal laboral** (epígrafes «Personal laboral», «Personal funcionario y laboral»…) | 4 endpoints de respaldo: API JSON de datos abiertos → XML del sumario → HTML del sumario → página HTML del día |
| BOCM | I.B Autoridades y Personal + III ayuntamientos («Ofertas de empleo») | XML del sumario |
| BOJA | 2.2 Oposiciones, concursos y otras convocatorias | Feed Atom |
| DOGV | A) Ofertas de empleo público, oposiciones y concursos | API JSON |
| DOGC | Cargos y personal (sin nombramientos) + empleo local | API REST |
| BOCYL | B.2 Oposiciones y Concursos | HTML |
| DOE | Oposiciones y concursos | HTML (ISO-8859-1) |
| BOIB | Sección II · Oposiciones y concursos | RSS + HTML |
| BOA | II.b Oposiciones y concursos | CGI HTML (Latin-1, con retroceso de 6 días) |
| BOC (Canarias) | II Oposiciones y concursos | HTML |
| BOPV | Oposiciones y concursos (último + 2 anteriores) | HTML (ISO-8859-1) |
| DOG | IV. Oposicións e concursos | HTML |
| DOCM | II Autoridades y Personal › Oposiciones y concursos | HTML (ISO-8859-1) |
| BOPA | Autoridades y Personal (filtro positivo de proceso selectivo) | HTML |
| CIDO | Procesos selectius de toda Cataluña (agregador de la Diputació de Barcelona, incluye empleo local) | API JSON:API (CC BY 4.0) |
| EPSO | Oposiciones de la Unión Europea (AD/AST/CAST) | HTML |

Un boletín caído **no impide al resto**: cada fuente se ejecuta por separado y registra su propio estado (ok / sin datos / error). Los boletines que no publican cierto día (fines de semana, festivos) se registran como **«sin datos», que no es un error**.

### Personal laboral (sección 2B, no 2A)

En el BOE, la **2A es «Nombramientos, situaciones e incidencias»**: solo comunica quién ya ha sido nombrado (catedráticos, destinos resueltos…), no convoca plazas. Las **convocatorias de personal laboral** (fijo y temporal) se publican en la **2B «Oposiciones y concursos»** — comprobado con el BOE real del sábado 31/10/2026: epígrafe «Personal laboral» (p. ej. Tribunal de Cuentas, personal laboral fijo por promoción interna) y «Personal funcionario y laboral» (decenas de ayuntamientos). La ingesta lee la 2B completa y el matching cruza con tus palabras clave («personal laboral», categorías…), así que estas plazas **sí disparan tus alertas**. La alerta precargada **«Empleo público · Personal laboral e Ingeniería de obra»** ya viene lista.

## Firewall: qué necesita salir a Internet

**Cortafuegos integrado (v2.3.0)**: además de lo que permita tu red, la app aplica por sí misma una **lista blanca de salida**: solo inicia conexiones hacia esos mismos portales y a Discord, y bloquea cualquier otro destino antes de abrir la conexión. No hace falta iptables ni capacidades extra en el contenedor (`cap_drop: ALL` sigue igual). Para añadir un dominio: `SALIDA_EXTRA=portal.interno.org`; para desactivarlo: `CORTAFUEGOS_SALIDA=off`.

**Modo reforzado (v2.3.1, opcional)**: esa misma garantía también a nivel de red. `docker-compose.reforzado.yml` añade un **proxy interno Squid** y deja la app en una red Docker sin internet: la única salida posible es el proxy, con la misma lista blanca (`proxy/dominios.list`). Dos capas independientes: si un fallo futuro de la app se saltara su lista, la conexión seguiría muriendo en la red. Solo túneles TLS (443), sin caché y sin registro de URLs (las URLs de webhook llevan token). Si usas `SALIDA_EXTRA`, añade el dominio también a `proxy/dominios.list`. Verifica tu despliegue con `bash scripts/prueba-proxy.sh`.

**El panel solo al alcance de tu red (v2.3.3)**: el espejo del cortafuegos de salida — ahora también de **entrada**. La app mira la IP de origen de cada petición y solo sirve el panel a IPs privadas (tu LAN, redes Docker y loopback); una IP pública recibe un 403 inmediato (`CORTAFUEGOS_ENTRADA=lan` por defecto). Por eso el puerto puede publicarse en todas las interfaces sin miedo: internet no obtiene respuesta. Capa extra opcional: `PUERTO_PUBLICADO=<IP-LAN>` hace que Docker ni siquiera escuche en la interfaz pública. Es todo lógica de la app y publicación estándar de Docker: nada de iptables del host, nada del sistema operativo.

**Todo dentro de Docker, nada del sistema operativo**: el modo reforzado son tres contenedores (**frontal** con cortafuegos + app + proxy Squid) y dos redes de Docker. No se instala nada en el host, no se toca iptables ni ufw, no hay servicios ni usuarios nuevos del sistema: el aislamiento lo hace Docker con `internal: true` y el filtrado lo hacen el contenedor del proxy y el frontal. El puerto del panel lo publica el **frontal** — la puerta de entrada, que aplica el mismo cortafuegos solo-LAN a la IP real del visitante (una IP pública recibe 403 antes de tocar la app) y reenvía a la app, porque Docker no puede publicar puertos de redes internas ([moby/moby#53256](https://github.com/moby/moby/discussions/53256)) — y el volumen con nombre `opoalerta-data` (la base de datos).

## Tus datos: dónde viven y cómo copiarlos

Desde v2.3.4 la base de datos vive en el **volumen con nombre** `opoalerta-data` (no en la carpeta `./data` del proyecto): Docker le da los permisos correctos solo, y sobrevive a `docker compose down`, `up --build` y reinicios del servidor.

```bash
# Copia de seguridad (desde la carpeta donde tengas el proyecto):
docker run --rm -v opoalerta-data:/datos -v "$PWD":/respaldo alpine \
  tar czf /respaldo/opoalerta-datos-$(date +%F).tgz -C /datos .

# Restaurar una copia (con el stack parado):
docker run --rm -v opoalerta-data:/datos -v "$PWD":/respaldo alpine sh -c \
  "cd /datos && tar xzf /respaldo/opoalerta-datos-AAAA-MM-DD.tgz && chown -R $(docker run --rm opoalerta-docker:2.3.6 id -u):$(docker run --rm opoalerta-docker:2.3.6 id -g) /datos"

# ¿Venías de un despliegue anterior con ./data y quieres conservarla? (una vez)
docker run --rm -v opoalerta-data:/datos -v "$PWD/data":/origen alpine sh -c \
  "cp -r /origen/. /datos/ && chown -R $(docker run --rm opoalerta-docker:2.3.6 id -u):$(docker run --rm opoalerta-docker:2.3.6 id -g) /datos"
```

El volumen es el mismo en el modo normal y en el reforzado, así que puedes alternar entre ellos sin perder nada. ¿Prefieres volver a la carpeta visible `./data`? Cambia el `volumes:` del compose a `- ./data:/app/data` — pero entonces asegúrate de que `./data` pertenezca al uid del usuario del contenedor (`docker exec opoalerta id -u`), o la app no podrá escribir.

La app solo inicia conexiones HTTPS (443) hacia los portales oficiales y Discord:

`www.boe.es · www.bocm.es · www.juntadeandalucia.es · dogv.gva.es · portaldogc.gencat.cat · dogc.gencat.cat · bocyl.jcyl.es · doe.juntaex.es · www.caib.es · www.boa.aragon.es · www.gobiernodecanarias.org · www.euskadi.eus · www.xunta.gal · docm.jccm.es · miprincipado.asturias.es · sede.asturias.es · api.diba.cat · cido.diba.cat · eu-careers.europa.eu · selection.eu-careers.europa.eu · discord.com · discordapp.com`

**Comprobación integrada**: en el panel → Sistema → «🔌 Comprobar conexión (firewall)» (o `GET /api/fuentes/verificar`) hace una sonda ligera por boletín (en lotes de 4, ~35 s) y te dice exactamente cuáles tienen salida de red desde tu servidor.

## Variables de entorno

| Variable | Por defecto | Qué hace |
| --- | --- | --- |
| `PUERTO` | `3000` | Puerto del panel en el host |
| `PUERTO_PUBLICADO` | `0.0.0.0` | Interfaz donde Docker publica el panel: `0.0.0.0` todas (el filtro de entrada rechaza a internet); `<IP-LAN>` solo la interfaz local, aún más estricto |
| `CORTAFUEGOS_ENTRADA` | `lan` | El panel solo se sirve a IPs privadas (tu LAN); una IP pública recibe un 403. `off` lo desactiva |
| `ENABLE_SCHEDULER` | `1` | Ingesta programada dentro del proceso |
| `HORARIO_INGESTA` | `0 9 * * *,35 11 * * *` | Expresiones cron (admite varias y comas de campo) |
| `ZONA_HORARIA` / `TZ` | `Europe/Madrid` | Zona horaria de los horarios |
| `BACKFILL_DIAS` | `7` (0-30) | Días que se rellenan si falta la ingesta: al arrancar y, desde la v2.3.17, tras el último horario diario |
| `DISCORD_BOT_TOKEN` / `DISCORD_CANAL_ID` | — | Bot global (también desde la web) |
| `ADMIN_TOKEN` | — | Si se define, exige `x-admin-token` en toda escritura de la API y en la consola |
| `LIMITE_MEMORIA` | `256m` | Techo del contenedor (la app ronda 50-80 MB) |
| `LIMITE_FRONTAL` | `64m` | Techo del contenedor «frontal» del modo reforzado (ronda 40-50 MB) |
| `PERMITIR_WEBHOOKS_LOCALES` | — | Solo pruebas: permite webhooks `http://127.0.0.1` |
| `CORTAFUEGOS_SALIDA` | `lista` | Lista blanca de salida activa; `off` la desactiva |
| `SALIDA_EXTRA` | — | Dominios extra permitidos, separados por comas (p. ej. proxy corporativo) |

## Pruebas (sin red, contra servidor falso y en vivo)

```bash
node scripts/prueba-completa.mjs            # batería completa (recomendado; limpia su BD sola)
node scripts/prueba-fixtures.mjs            # 16 parsers con fixtures reales del proyecto original
node scripts/test-matching-e2e.js           # matching offline (personal laboral incluido)
node scripts/prueba-boletines-alerta.mjs    # selector de boletines por alerta (matching real, sin servidor)
node scripts/prueba-cortafuegos.mjs         # cortafuegos de salida e entrada (lista blanca, interruptores y frontal con su 403)
node scripts/prueba-proxy.sh                # modo reforzado con proxy interno (requiere Docker y el stack en marcha; diagnostica si no lo está)
node scripts/prueba-fallback.mjs            # cuádruple respaldo del BOE (con scripts/boe-falso.mjs)
node scripts/prueba-e2e.mjs                 # pipeline completo: demo → matching → Discord (mock)
node scripts/prueba-fuentes.mjs 20261031    # ingesta real de los 16 boletines (fecha AAAAMMDD)
```

## Historia

- **v1.2.0**: port del scraper del BOE + 7 boletines sobre Next.js/React/Prisma.
- **v2.0.0**: reescritura completa sin React (HTML+JS vanilla y Node puro), 16 fuentes, 4.º respaldo del BOE, verificador de firewall integrado, consola y página de estado reescritas.
- **v2.1.0**: corrección del bug de estáticos (CSS/JS 404 → GUI sin estilos), rediseño visual completo y responsive, estado por fuente veraz, fines de semana sin falsos errores, personal laboral verificado contra el BOE real (2B), ajustes de RAM y purga de logs, verificador de firewall paralelizado.
- **v2.2.0**: adios al HTTP 409 (estado de ingesta visible + mensaje claro), botón Pausar/Reactivar en alertas, techo de 45 s por fuente y presupuesto de enriquecimiento (ingestas que no se cuelgan), BOCM con días pasados (backfill de Madrid funcional), escucha en `HOST` correcta y `PERMITIR_EMBEBER` opcional para iframes.
- **v2.3.0**: BOE en cascada de 4 accesos directos (1 conexión de 8 s por endpoint, sin relés, fallo rápido y claro ante cortafuegos, 404 = sin boletín) y **cortafuegos de salida con lista blanca** (solo boletines + Discord; `CORTAFUEGOS_SALIDA`/`SALIDA_EXTRA`).
- **v2.3.1**: modo reforzado opcional con **proxy interno Squid** (red Docker sin internet + lista blanca a nivel de red; `docker-compose.reforzado.yml`, `proxy/`, `scripts/prueba-proxy.sh`).
- **v2.3.2**: el panel se publica por defecto solo en `127.0.0.1` (nunca desde internet); `PUERTO_PUBLICADO` abre el acceso a tu red local y solo a ella.
- **v2.3.3**: **cortafuegos de entrada** — la app solo sirve el panel a IPs privadas (tu LAN); una IP pública de internet recibe un 403 inmediato (`CORTAFUEGOS_ENTRADA=lan`). La publicación vuelve a `0.0.0.0` para que tu LAN entre sin tocar nada, con el filtro en la app como portero.
- **v2.3.4**: la base de datos pasa de `./data` (bind mount con problemas de permisos: Docker creaba la carpeta como root y la app no podía escribir) a un **volumen con nombre** `opoalerta-data` (permisos correctos desde la imagen, estable entre modos y renombres de carpeta; `down -v` lo borra — ver «Tus datos»).
- **v2.3.5**: `scripts/prueba-proxy.sh` con diagnóstico completo (comprobaciones previas del stack, detalle real de cada fallo, salud del proxy, fallback a wget, puerto leído del `.env`).
- **v2.3.6**: prueba del panel como **escalera de diagnóstico A→D** (app → publicación de Docker → loopback → LAN, con causa y arreglo por paso), `curl`/`wget` ajenos al proxy del entorno (fin de los falsos «panel no accesible») y detección de bucles de reinicio de la app.
- **v2.3.7**: prueba directa del host al contenedor por su IP (salta la capa de publicación), publicación real por `docker inspect` (bug `:0` de `compose port`), escucha real del puerto en el host y **detector de colisión de subred** (la ruta del host al contenedor no va por el bridge: VPN u otra red en 172.x) en el diagnóstico del paso C.
- **v2.3.8**: el panel vuelve a ser accesible en el modo reforzado con un contenedor **frontal** que publica el puerto (Docker no publica puertos de contenedores solo en redes `internal: true` — [moby/moby#53256](https://github.com/moby/moby/discussions/53256)); la app conserva su red sin internet; topología reforzada de 3 contenedores en script, compose y docs.
- **v2.3.9**: el frontal deja de ser una tubería socat ciega y aplica el **mismo cortafuegos de entrada** que la app (módulo compartido `permitirEntrada`) a la IP real del visitante: una IP pública recibe el 403 en la puerta, antes de tocar la app; la app conserva su filtro como segunda capa (`LIMITE_FRONTAL=64m`).
- **v2.3.10**: corregido el empaquetado del frontal de la v2.3.9 (con `build: ./frontal` los `COPY` fallaban siempre: «/frontal/frontal.mjs not found»; ahora `context: .` + `dockerfile: frontal/Dockerfile`) y `.dockerignore` en la raíz (contextos de build mínimos; el `.env` nunca sube al demonio).
- **v2.3.11**: rendimiento del panel — esquema comprobado una vez por proceso (antes: ~27 DDL por petición), caché de 3 s en `/api/estado` (invalidada en escrituras), índice `IngestaLog(fuente, fechaBOE, createdAt)` para el estado por fuente, repintado del frontend solo si el estado cambió y sondeo en pausa con la pestaña oculta; registro de peticiones >800 ms.
- **v2.3.12**: portal europeo (EPSO) arreglado — la plataforma se mudó a `selection.eu-careers.europa.eu` y el redirect moría en las listas blancas de app y proxy (ahora directo al dominio nuevo, ambos hosts permitidos); alerta precargada «Informática · TIC · Grupos A1/A2» + plantillas de un clic en el formulario de alertas; GUI minimalista sin marca en cabecera y pie.
- **v2.3.13**: botón «Probar bot» de Discord en Ajustes (`POST /api/discord/probar`, con mensajes precisos de qué falta: token o canal) y aviso panel si hay token sin canal; reintentos ante 5xx en `postFormulario` (DOGC y cualquier fuente POST) con detalle explicativo; pie «Sin telemetría…» eliminado.
- **v2.3.14**: reintentos de la v2.3.13 retirados a petición (la ingesta vuelve al comportamiento de la v2.3.12); el resto de la v2.3.13 se conserva intacto.
- **v2.3.15**: filtro de temática en la búsqueda (10 temáticas, substring sin acentos sobre título+organismo, keywords cortas por palabra completa; endpoint `GET /api/tematicas`); diagnóstico del 401 del bot — detección del Client Secret antes de llamar a Discord y mensajes con la vía exacta del token.
- **v2.3.16**: buscador con rejilla fija (fin de las filas huérfanas tipo «Hasta» a todo lo ancho; Buscar+Temática arriba, resto abajo; tablet en 2 columnas, móvil apilado) y estáticos con `no-cache` (el navegador ya no pinta la interfaz vieja tras actualizar).
- **v2.3.17**: proxy en bucle de reinicio arreglado (pid file residual de Squid en `/tmp`; «Sin conexión con Discord: fetch failed» incluido) con `proxy/entrada.sh`, y relleno de días perdidos ampliado (hasta 30 días) y diario automático tras el último horario, sin reiniciar.
- **v2.3.18**: el frontal corta al instante los intentos https del móvil (primer byte TLS = cierre limpio; adiós al «ERR_TOO_MANY_RETRIES / inactiva o trasladada» cuando Chrome sube http a https por su cuenta) y multi-dispositivo confirmado por diseño.
- **v2.3.19**: boletines seleccionables por alerta (cuadrícula de los 16 en «Alerta nueva» y «Editar»; vacío = todos, retrocompatible; API con validación de ids y «Probar» respetando el filtro).
- **v2.3.20**: arreglo crítico del panel de la v2.3.19 («Cargando…» eterno por un `$("#a-boletines")` con `#` que `getElementById` no entiende; el helper ahora acepta ambos) + verificación completa de GUI, responsive y funcionamiento con navegador real.
- **v2.3.22**: filtro «Estatal» arreglado (los boletines autonómicos llevan ámbito por definición; migración automática de lo ya guardado) + rejilla de boletines estilo chip.
- **v2.3.21**: errores de red con la causa real («fetch failed (ECONNREFUSED …)» en vez de un «fetch failed» mudo) y `scripts/diagnostico-red.sh` para saber en un minuto qué eslabón falla (host, proxy, DNS o portal) cuando la ingesta no baja anuncios.

Datos de los boletines oficiales: reutilización permitida citando la fuente (ver licencia de cada uno en el panel). Código inspirado en [opoalerta/opoalerta](https://github.com/opoalerta/opoalerta).

## Integración Homelab
Esta revisión requiere las redes internas y la imagen común creadas por Homelab. Consulta su README antes de desplegar. Los puertos web individuales ya no se publican.
