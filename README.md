# OpoAlerta

Consulta el BOE y otros boletines oficiales para detectar convocatorias de empleo público. Guarda anuncios, alertas y estado de ingesta en SQLite. El panel permite revisar coincidencias y configurar avisos de Discord (por webhook, sin bot).

En **Convocatorias** puedes filtrar por texto (título, organismo y extracto), temática, tipo, ámbito, boletín y fechas (con atajos «Hoy», «7 días» y «30 días») y descargar el resultado en CSV para abrirlo en una hoja de cálculo.

## Aspecto del panel

Chivi, una paloma mensajera dibujada en SVG (`publico/chivi.js`), acompaña al panel: su cara cambia según la última ingesta (sobre en el pico si hay novedades, lupa mientras consulta, dormida si los boletines no publican y mareada si alguno falla). El resumen tiene una portada del día, un carrusel de convocatorias recientes por temática, tus alertas en tarjetas y cada boletín como un sello. Tema claro y oscuro según el sistema; las animaciones se apagan con «reducir movimiento» y se pausan con la pestaña oculta. Todo va dentro de la app, sin fuentes ni imágenes externas.

## Despliegue en Homelab

Desde [Homelab](https://github.com/Eduu64/Homelab), ejecuta `sh networks.sh` y `sh build-shared.sh`. Después, desde Boletines:

```sh
docker compose -f docker-compose.reforzado.yml config --quiet
docker compose -f docker-compose.reforzado.yml up -d --build
docker compose -f docker-compose.reforzado.yml ps
```

Actualiza el frontal de Homelab con `sh install.sh` y abre `http://IP_LAN_DEL_SERVIDOR:3000/`. El puerto del panel lo publica Nginx de Homelab. La red `homelab_boletines` conecta el panel con Nginx y la app con su proxy de salida.

## Salida a Internet y privacidad

La app consulta los boletines configurados y envía a Discord los avisos que tengas habilitados. Tinyproxy transporta ese tráfico y limita los destinos. Su [configuración](tinyproxy.conf) restringe CONNECT al puerto 443, admite clientes de la red interna y deniega los dominios que no coinciden con [la lista](permitidos). El puerto 3128 queda dentro de Docker. En un túnel HTTPS, el proxy puede conocer y registrar el destino, mientras que los portales y Discord reciben el contenido que les envía la aplicación.

Para habilitar un portal nuevo, revisa tanto la lista de la aplicación en `servidor/cortafuegos.mjs` como `permitidos` y utiliza una expresión anclada al dominio exacto. Una autorización por dominio no limita las rutas HTTPS ni impide enviar datos al propio destino autorizado.

En el panel, **Sistema → Comprobar conexión** verifica la salida por fuente. Si falla la ingesta, ejecuta `bash scripts/diagnostico-red.sh` para distinguir un fallo de DNS, del proxy o del portal.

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

## Clasificación de anuncios (v2.5.0, TIC en v2.6.0)

Cada anuncio guardado lleva un **tipo**, unas **temáticas** y, cuando se puede, un **extracto** del texto. Todo se calcula en `servidor/clasificador.mjs`:

- **Tipo**: `convocatoria` (proceso nuevo al que puedes presentarte), `provision` (libre designación, concursos de traslados o méritos entre funcionarios), `lista` (admitidos, aprobados, notas, fechas de examen), `resolucion` (tribunales, nombramientos, adjudicaciones, plazas desiertas), `correccion`, `oep` (oferta de empleo público anual) y `otro`. «Solo convocatorias» deja pasar solo el primero.
- **Temáticas** (Informática · TIC, Sanidad, Personal laboral…): se deducen del **objeto** del anuncio (lo que va tras «por la que…»), no del organismo que lo firma, y del extracto. El organismo solo cuenta como pista débil. Una alerta puede limitarse a una o varias temáticas.
- **Palabras clave**: se buscan como palabra (o inicio de palabra), no como trozo de texto: «TIC» ya no casa con «política» ni «prácticas», e «informática» casa con «informático».
- **Extracto**: del BOE se lee el primer párrafo de cada documento (los anuncios locales solo dicen «proveer varias plazas» en el título; la plaza real está en el texto). Del CIDO se toma la titulación, el tipo de personal y el plazo.

### Informática, telecomunicaciones y TIC (v2.6.0)

La temática **Informática · TIC** prioriza **no perder ninguna plaza** sobre evitar avisos de más:

- Reconoce cuerpos y escalas TIC (Técnicos Auxiliares de Informática, Gestión de Sistemas e Informática, Sistemas y Tecnologías de la Información, opción Informática…), puestos (analista, programador, operador de ordenador, administrador de sistemas, soporte, desarrollo web, ciberseguridad y ciberdefensa…), telecomunicaciones (ingeniería de telecomunicación, telemática, radiocomunicaciones…) y términos en catalán, gallego, euskera e inglés (EPSO).
- El doble género ya no parte los términos: «Operador/a de Ordenador» casa con «operador de ordenador».
- **Ingeniero/a sin especialidad** («Ingeniero/a Técnico/a», «Ingeniero/a Superior», «Técnico/a Superior de Ingeniería») se marca también como TIC, porque suele admitir Ingeniería Informática o de Telecomunicación. No se marca si la especialidad es claramente otra (caminos, industrial, agrónomo, montes, minas…). En Discord sale como «Informática · TIC (posible: ingeniería sin especialidad)».
- Con IA local, el modelo **nunca quita** «tic» a lo que las reglas marcaron, puede **añadirlo** cuando las reglas no reconocen la plaza, y no puede convertir en «provisión» o «resolución» una convocatoria TIC (con 0.5b lo hacía a menudo y se perdían avisos).

`scripts/fixtures/casos-tic.json` reúne casos de prueba (claros, ambiguos de «ingeniero» y no TIC). Para medir:

```sh
node scripts/evaluar-tic.mjs                                   # solo reglas
LLM_URL=http://localhost:8080 node scripts/evaluar-tic.mjs    # reglas + llama.cpp
node scripts/evaluar-tic.mjs --conjunto=validacion             # solo los casos no usados para ajustar
```

Al arrancar una versión con reglas nuevas, la base existente se reclasifica sola (unos segundos). Las alertas creadas con la antigua plantilla TIC, que incluía «grupo A1, grupo A2» y saltaba con cualquier plaza A1/A2, pasan a usar la temática TIC.

### Verificación con IA local (opcional)

Si defines `LLM_URL`, cada anuncio nuevo se revisa además con un modelo pequeño servido por [llama.cpp](https://github.com/ggml-org/llama.cpp) en la misma red interna. El modelo **verifica** las reglas, no las sustituye: puede vetar una falsa convocatoria, quitar temáticas en las que no coincide y proponer temáticas cuando las reglas no encontraron ninguna. Si no responde, se quedan las reglas.

Está pensado para un servidor con poca RAM: un hilo de CPU con prioridad baja, contexto corto, caché en q8, una petición cada vez, sin swap y el modelo se descarga de la memoria a los 30 s de terminar. Tarda más (unos segundos por anuncio), pero solo durante la ingesta diaria.

Queda aislado: el contenedor `llm` solo está en la red interna `opoalerta-llm` (sin internet, sin Nginx ni el proxy), no publica puertos, va en solo lectura y sin capacidades. El modelo se descarga una vez desde un contenedor aparte de usar y tirar:

```sh
docker compose -f docker-compose.reforzado.yml --profile llm-descarga run --rm llm-descarga   # ~400 MB, una vez
# en .env: LLM_URL=http://llm:8080
docker compose -f docker-compose.reforzado.yml --profile llm up -d
```

`qwen2.5:1.5b` acierta más, pero necesita ~1,1 GB mientras clasifica (sube `LIMITE_MEMORIA_LLM`).

## Datos y copias de seguridad

La base de datos vive en el volumen `opoalerta-data`. Para una copia coherente, detén el servicio de la app antes de copiar el volumen y vuelve a arrancarlo cuando termines:

```sh
docker compose -f docker-compose.reforzado.yml stop opoalerta
docker run --rm -v opoalerta-data:/datos:ro -v "$PWD":/respaldo alpine \
  tar czf /respaldo/opoalerta-datos-$(date +%F).tgz -C /datos .
docker compose -f docker-compose.reforzado.yml start opoalerta
```

Conserva una copia independiente y comprueba su restauración antes de migrar o borrar datos. `docker compose down -v` elimina el volumen.

## Configuración

| Variable | Uso |
| --- | --- |
| `ENABLE_SCHEDULER` | `1` activa la ingesta programada. |
| `ZONA_HORARIA` y `TZ` | Por defecto, `Europe/Madrid`. |
| `BACKFILL_DIAS` | Días que se revisan para recuperar ingestas pendientes. Por defecto, 7. |
| `DISCORD_WEBHOOK_URL` | Webhook global de Discord (recomendado, sin bot). También se puede pegar en **Sistema → Ajustes generales**. Una alerta con webhook propio lo usa en su lugar. |
| `DISCORD_BOT_TOKEN` y `DISCORD_CANAL_ID` | Modo antiguo con bot. Solo se usa si no hay ningún webhook. Guarda el token fuera de Git. |
| `LLM_URL`, `LLM_MODELO`, `LLM_HILOS`, `LLM_PRESUPUESTO_MIN` | Verificación opcional con IA local (ver arriba). Vacío = desactivada. |
| `ADMIN_TOKEN` | Opcional. Vacío: el panel se edita libremente desde la LAN (detrás del login de Homelab). Con valor: guardar cambios pide esa clave, que el panel solicita en un diálogo y puede recordar en el navegador. |
| `HOSTS_PERMITIDOS` | Nombres extra con los que abres el panel (p. ej. `boletines.midominio.es`), separados por comas. Las IPs, `localhost`, los nombres sin punto y los sufijos `.lan`, `.local`, `.home.arpa`, `.internal` y `.ts.net` ya valen. Protege frente a DNS rebinding. |
| `CORTAFUEGOS_SALIDA` y `SALIDA_EXTRA` | Controlan el filtro de salida de la aplicación. Tinyproxy tiene también su lista independiente. |

## Pruebas

```sh
npm run pruebas
node scripts/prueba-fixtures.mjs
```

Comprueba la salida real con **Sistema → Comprobar conexión** y valida la entrada desde una red autorizada y desde otra separada. Los scripts antiguos que esperan un puerto publicado directamente por Boletines requieren adaptación para validar el frontal central de Homelab.

Los datos proceden de los boletines oficiales. Consulta la licencia de cada fuente en el panel. El código se inspira en [opoalerta/opoalerta](https://github.com/opoalerta/opoalerta).
