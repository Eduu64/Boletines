# OpoAlerta

Consulta el BOE y otros boletines oficiales para detectar convocatorias de empleo público. Guarda anuncios, alertas y estado de ingesta en SQLite. El panel permite revisar coincidencias y configurar avisos de Discord.

En **Convocatorias** puedes filtrar por texto, temática, tipo, ámbito, boletín y fechas (con atajos «Hoy», «7 días» y «30 días») y descargar el resultado en CSV para abrirlo en una hoja de cálculo.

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
| `DISCORD_BOT_TOKEN` y `DISCORD_CANAL_ID` | Credenciales y canal para los avisos. Guarda el token fuera de Git. |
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
