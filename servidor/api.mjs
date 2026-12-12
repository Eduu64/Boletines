// Servidor HTTP (node:http, sin frameworks) + enrutador de la API + estáticos.
// Seguridad:
// · Cabeceras duras + CSP estricta (script/style/img/connect solo 'self').
// · Escrituras: mismo origen + cabecera Host de confianza (anti DNS
//   rebinding). Si ADMIN_TOKEN está definido, además exige la cabecera
//   x-admin-token (comparación en tiempo constante). Sin ADMIN_TOKEN el panel
//   es editable desde la LAN, sin contraseñas extra (uso local).
// · Cuerpo JSON con tope de tamaño; rutas/methods cerrados por defecto.
// · Límite simple de peticiones de escritura por IP.
// · PERMITIR_EMBEBER=1 relaja X-Frame-Options/frame-ancestors para poder
//   mostrar el panel embebido (paneles de vista previa tipo iframe); por
//   defecto (0) la app NO puede enmarcarse, como manda el endurecimiento.

import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, posix, extname } from "node:path";
import { timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";

import { bd, asegurarEsquema, obtenerFila, todas, ejecutar, nuevoId, hoyIsoUtc, normalizarBooleanos } from "./bd.mjs";
import { ejecutarIngesta, fechaHoyMadrid, obtenerAjustes, probarDestino, ingestaEnCurso } from "./ingesta.mjs";
import { estadoScheduler } from "./scheduler.mjs";
import { enviarBot, enviarWebhook, payloadPrueba, validarWebhook } from "./discord.mjs";
import { FUENTES, IDS_FUENTES, verificarFuentes } from "./fuentes/index.mjs";
import { TEMATICAS, tematicaPorId, IDS_TEMATICAS, parsearTematicas } from "./clasificador.mjs";
import { itemCoincide, boletinesDe, tematicasDeAlerta } from "./matching.mjs";
import { llmDescripcion } from "./llm.mjs";
import { permitirEntrada, cortafuegosActivo, cortafuegosEntradaActivo } from "./cortafuegos.mjs";
import { fechaBonita } from "./normalizar.mjs";

const VERSION = "2.6.0";
const RAIZ_PUBLICO = join(fileURLToPath(new URL(".", import.meta.url)), "..", "publico");
const TAM_PAGINA = 20;
const MAX_CUERPO = 256 * 1024;
const AMBITOS = ["todos", "estatal", "autonomica", "provincial", "local"];
// v2.3.19: ids válidos para el selector de boletines de las alertas. Además de
// las 16 fuentes reales se acepta «demo» (los datos de demostración se guardan
// con esa fuente: sin ella, una alerta limitada no vería nada en modo demo).
const IDS_BOLETINES_VALIDOS = [...IDS_FUENTES, "demo"];

const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

// ─── Seguridad ───────────────────────────────────────────────────────────────

function igualConstante(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) {
    // compara contra sí mismo para gastar el mismo tiempo y devolver false
    timingSafeEqual(ba, ba);
    return false;
  }
  return timingSafeEqual(ba, bb);
}

function autorizado(req) {
  const token = process.env.ADMIN_TOKEN;
  if (!token) return false;
  const recibido = req.headers["x-admin-token"] || "";
  return recibido && igualConstante(recibido, token);
}

// Anti DNS rebinding (v2.4.0): una web maliciosa puede hacer que su dominio
// resuelva a la IP del servidor; el navegador enviaría entonces «Host:
// evil.example» y el mismo origen se cumpliría. Solo se aceptan IPs literales,
// localhost, nombres sin punto (hostname de la LAN o del contenedor) y los
// sufijos típicos de red local o Tailscale. HOSTS_PERMITIDOS añade más.
const SUFIJOS_LOCALES = [".local", ".lan", ".home", ".home.arpa", ".internal", ".localhost", ".ts.net"];
export function hostPermitido(cabecera) {
  if (process.env.HOSTS_PERMITIDOS === "*") return true;
  const host = String(cabecera ?? "").trim().toLowerCase();
  if (!host || host.length > 255) return false;
  const v6 = /^\[([0-9a-f:.]+)\](?::\d{1,5})?$/.exec(host);
  if (v6) return true;
  const m = /^([a-z0-9.-]+)(?::\d{1,5})?$/.exec(host);
  if (!m) return false;
  const nombre = m[1].replace(/\.$/, "");
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(nombre)) return true;
  if (nombre === "localhost" || !nombre.includes(".")) return true;
  if (SUFIJOS_LOCALES.some((sufijo) => nombre.endsWith(sufijo))) return true;
  const extra = (process.env.HOSTS_PERMITIDOS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return extra.some((x) => nombre === x || (x.startsWith(".") && nombre.endsWith(x)));
}

function cabecerasSeguridad() {
  // PERMITIR_EMBEBER=1 (solo para demostraciones): quita X-Frame-Options y permite
  // frame-ancestors * para que un iframe externo (vista previa) lo muestre.
  const embebible = process.env.PERMITIR_EMBEBER === "1";
  return {
    "X-Content-Type-Options": "nosniff",
    ...(embebible ? {} : { "X-Frame-Options": "DENY" }),
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy": `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors ${embebible ? "*" : "'none'"}; base-uri 'none'; form-action 'self'`,
    "Cross-Origin-Opener-Policy": "same-origin",
  };
}

// Límite de escrituras: 40 por minuto por IP (los flujos normales usan 3-4).
const marcasPorIp = new Map();
function limiteEscrituras(ip) {
  const ahora = Date.now();
  const lista = (marcasPorIp.get(ip) ?? []).filter((t) => ahora - t < 60000);
  if (lista.length >= 40) return false;
  if (!marcasPorIp.has(ip) && marcasPorIp.size >= 5000) {
    for (const [clave, marcas] of marcasPorIp) {
      if (ahora - marcas.at(-1) >= 60000) marcasPorIp.delete(clave);
    }
    if (marcasPorIp.size >= 5000) return false;
  }
  lista.push(ahora);
  marcasPorIp.set(ip, lista);
  return true;
}

// ─── Utilidades de respuesta ─────────────────────────────────────────────────

function json(res, codigo, cuerpo) {
  const datos = JSON.stringify(cuerpo);
  res.writeHead(codigo, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...cabecerasSeguridad(),
  });
  res.end(datos);
}

function error500(res, e) {
  console.error("[opoalerta] error interno:", e instanceof Error ? e.message : e);
  json(res, 500, { error: "Error interno del servidor" });
}

function leerCuerpo(req) {
  return new Promise((resolver, rechazar) => {
    let tamano = 0;
    const trozos = [];
    req.on("data", (t) => {
      tamano += t.length;
      if (tamano > MAX_CUERPO) {
        rechazar(new Error("cuerpo demasiado grande"));
        req.destroy();
        return;
      }
      trozos.push(t);
    });
    req.on("end", () => resolver(Buffer.concat(trozos).toString("utf-8")));
    req.on("error", rechazar);
  });
}

// ─── Estáticos ───────────────────────────────────────────────────────────────

// Caché LRU minúscula de estáticos (los archivos son pocos y pequeños):
// evita leer del disco en cada petición sin gastar memoria apreciable.
const cacheEstaticos = new Map();
const CACHE_ESTATICOS_MAX = 15;

function servirEstatico(res, ruta) {
  const limpia = posix.normalize(ruta).replace(/^(\.\.[/\\])+/, "");
  // BUG v2.0.0 corregido: las páginas piden /static/estilo.css, /static/app.js…,
  // pero el código no quitaba el prefijo /static y buscaba en publico/static/
  // (que no existe): TODOS los estáticos daban 404 y la GUI se veía sin estilos
  // ni JavaScript. Ahora /static/X se sirve desde publico/X.
  const relativa = limpia.startsWith("/static/") ? limpia.slice("/static".length) : limpia;
  const archivo = relativa === "/" || relativa === "" ? join(RAIZ_PUBLICO, "index.html") : join(RAIZ_PUBLICO, relativa);
  if (!archivo.startsWith(RAIZ_PUBLICO) || !existsSync(archivo) || !statSync(archivo).isFile()) return false;
  const tipo = TIPOS[extname(archivo)] ?? "application/octet-stream";
  // v2.3.16: antes CSS/JS iban con max-age=3600 y, al actualizar el contenedor,
  // el navegador seguía pintando el CSS viejo hasta una hora («no se ve bien»
  // tras un upgrade). Son ficheros diminutos en LAN: revalidar SIEMPRE.
  const cacheo = "no-cache";
  const clave = `${archivo}:${statSync(archivo).mtimeMs}`;
  let cuerpo = cacheEstaticos.get(archivo)?.clave === clave ? cacheEstaticos.get(archivo).cuerpo : null;
  if (!cuerpo) {
    cuerpo = readFileSync(archivo);
    if (cacheEstaticos.size >= CACHE_ESTATICOS_MAX) cacheEstaticos.delete(cacheEstaticos.keys().next().value);
    cacheEstaticos.set(archivo, { clave, cuerpo });
  }
  res.writeHead(200, { "Content-Type": tipo, "Cache-Control": cacheo, ...cabecerasSeguridad() });
  res.end(cuerpo);
  return true;
}

// ─── Manejadores de la API ───────────────────────────────────────────────────

// El esquema está garantizado al arrancar (indice.mjs llama asegurarEsquema).
// Antes esta comprobación se re-ejecutaba en CADA petición de la API: ~27
// sentencias DDL sincrónicas por sondeo, trabajo desperdiciado que se notaba
// en equipos modestos. Ahora, una única vez por proceso.
let esquemaAsegurado = false;
function asegurarEsquemaUnaVez() {
  if (esquemaAsegurado) return;
  asegurarEsquema();
  esquemaAsegurado = true;
}

async function apiHealth(res) {
  json(res, 200, { ok: true, servicio: "opoalerta-docker", version: VERSION, requiereToken: Boolean(process.env.ADMIN_TOKEN), ts: new Date().toISOString() });
}

// Caché de /api/estado (v2.3.11): el panel la sondea cada 45 s (y cada 4 s
// durante una ingesta) y la página de estado cada 45 s: reconstruir el JSON
// entero en cada sondeo repetía las mismas consultas de SQLite milisegundos
// después. Con 3 s de TTL, sondeos seguidos comparten respuesta. Cualquier
// escritura (ingesta, ajustes, alertas) la invalida — ver gestionar —, así
// que tras una acción siempre se recalcula. La RAM mostrada puede ir con ≤3 s
// de retraso.
const CACHE_ESTADO_MS = 3000;
const cacheEstado = { cuerpo: null, expira: 0 };
function invalidarCacheEstado() {
  cacheEstado.expira = 0;
}

async function apiEstado(res) {
  const ahora = Date.now();
  if (cacheEstado.cuerpo && ahora < cacheEstado.expira) {
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...cabecerasSeguridad(),
    });
    res.end(cacheEstado.cuerpo);
    return;
  }
  const hoy = fechaHoyMadrid();
  const totalConvocatorias = obtenerFila(`SELECT COUNT(*) AS n FROM Convocatoria`).n;
  const hoyN = obtenerFila(`SELECT COUNT(*) AS n FROM Convocatoria WHERE fechaBOE = ?`, hoy).n;
  const alertasActivas = obtenerFila(`SELECT COUNT(*) AS n FROM Alerta WHERE activa = 1`).n;
  const alertasTotal = obtenerFila(`SELECT COUNT(*) AS n FROM Alerta`).n;
  const notificacionesOk = obtenerFila(`SELECT COUNT(*) AS n FROM Notificacion WHERE estado = 'ok'`).n;
  const ultimaConvocatoria = obtenerFila(`SELECT fechaBOE FROM Convocatoria ORDER BY fechaBOE DESC LIMIT 1`);
  const logs = todas(`SELECT * FROM IngestaLog ORDER BY createdAt DESC LIMIT 20`).map(normalizarBooleanos);
  const ajustes = obtenerAjustes();
  const mem = process.memoryUsage();

  // Estado de la última ingesta por fuente (para la página de estado).
  // IMPORTANTE: por fuente se toma la fila del BOLETÍN MÁS RECIENTE que tenga
  // registro (y dentro de esa fecha, la ejecución más nueva). Antes se ordenaba
  // solo por createdAt: como el backfill inserta primero hoy y después los días
  // anteriores, la página mostraba el estado del día MÁS VIEJO (p. ej. el error
  // de un BOE hace 7 días) dando la impresión de que el boletín estaba caído.
  const filasEstado = todas(
    `SELECT fuente, estado, fechaBOE, mensaje FROM (
       SELECT id, fuente, estado, fechaBOE, mensaje,
              ROW_NUMBER() OVER (PARTITION BY fuente ORDER BY fechaBOE DESC, createdAt DESC) AS rn
       FROM IngestaLog
     ) WHERE rn = 1`
  );
  const resumenPorFuente = todas(
    `SELECT fuente, SUM(itemsNuevos) AS itemsNuevos, COUNT(*) AS ingestas, MAX(createdAt) AS ultima, MAX(fechaBOE) AS ultimaFecha
     FROM IngestaLog GROUP BY fuente`
  );
  const fuentesEstado = FUENTES.map((f) => {
    const g = resumenPorFuente.find((x) => x.fuente === f.id);
    const estadoFila = filasEstado.find((x) => x.fuente === f.id);
    return {
      clave: f.id,
      nombre: f.nombre,
      convocatorias: g?.itemsNuevos ?? 0,
      ingestas: g?.ingestas ?? 0,
      ultimaEjecucion: g?.ultima ?? null,
      estado: estadoFila?.estado ?? "sin_ejecutar",
      fechaBOE: estadoFila?.fechaBOE ?? null,
      mensaje: estadoFila?.mensaje ?? null,
    };
  });

  const datos = {
    stats: { totalConvocatorias, hoy: hoyN, alertasActivas, alertasTotal, notificacionesOk, hoyFecha: hoy },
    ultimaFechaBOE: ultimaConvocatoria?.fechaBOE ?? null,
    ingestaEnCurso: ingestaEnCurso(),
    logs,
    scheduler: estadoScheduler(),
    ajustes: ajustesPublicos(ajustes),
    fuentes: FUENTES.map((f) => ({ id: f.id, nombre: f.nombre, ambito: f.ambito, licencia: f.licencia })),
    fuentesEstado,
    ram: { rssMB: Math.round((mem.rss / 1048576) * 10) / 10, heapMB: Math.round((mem.heapUsed / 1048576) * 10) / 10 },
    cortafuegos: { salida: cortafuegosActivo() ? "lista" : "off", entrada: cortafuegosEntradaActivo() ? "lan" : "off" },
    version: VERSION,
  };
  const cuerpo = JSON.stringify(datos);
  cacheEstado.cuerpo = cuerpo;
  cacheEstado.expira = Date.now() + CACHE_ESTADO_MS;
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...cabecerasSeguridad(),
  });
  res.end(cuerpo);
}

function normalizarFuentesActivas(valor) {
  if (!valor) return null;
  try {
    const lista = JSON.parse(valor);
    if (!Array.isArray(lista)) return null;
    const validos = lista.filter((x) => typeof x === "string" && IDS_FUENTES.includes(x));
    return validos.length > 0 ? validos : null;
  } catch {
    return null;
  }
}

async function apiIngesta(req, res, url) {
  if (req.method === "GET") {
    json(res, 200, { hoy: fechaHoyMadrid(), enCurso: ingestaEnCurso() });
    return;
  }
  let fecha;
  let origen = "manual";
  try {
    const c = JSON.parse((await leerCuerpo(req)) || "{}");
    if (c.fecha) {
      fecha = fechaFiltro(String(c.fecha));
      if (!fecha) {
        json(res, 400, { error: "Fecha no válida (usa AAAA-MM-DD)" });
        return;
      }
    }
    if (c.origen === "prueba") origen = "prueba";
  } catch {
    /* sin cuerpo: hoy */
  }
  const resumen = await ejecutarIngesta({ fecha, origen });
  // 409 = ya había una ingesta en marcha. Se añade «error» para que cualquier
  // cliente (no solo este panel) muestre un mensaje claro y no un «HTTP 409».
  json(res, resumen.estado === "omitida" ? 409 : 200, {
    ...resumen,
    ...(resumen.estado === "omitida" ? { error: resumen.mensaje ?? "Ya hay una ingesta en marcha" } : {}),
  });
}

function normalizarBusqueda(texto) {
  return (texto ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

bd.function("buscar_normalizado", { deterministic: true }, normalizarBusqueda);

function fechaFiltro(valor) {
  if (!valor) return "";
  if (!/^(?:\d{8}|\d{4}-\d{2}-\d{2})$/.test(valor)) return null;
  const compacta = valor.replaceAll("-", "");
  const iso = compacta.replace(/^(....)(..)(..)$/, "$1-$2-$3");
  const fecha = new Date(iso + "T00:00:00Z");
  return Number.isFinite(fecha.getTime()) && fecha.toISOString().slice(0, 10) === iso ? compacta : null;
}

/** Traduce los parámetros de búsqueda a WHERE + parámetros (o null si no son válidos). */
function filtroConvocatorias(p) {
  const q = (p.get("q") || "").trim();
  const idTematica = p.get("tematica") || "";
  const tematica = idTematica ? tematicaPorId(idTematica) : null;
  const desde = fechaFiltro(p.get("desde"));
  const hasta = fechaFiltro(p.get("hasta"));
  const paginaTexto = p.get("pagina") || "1";
  const pagina = Number(paginaTexto);
  if (desde === null || hasta === null || (desde && hasta && desde > hasta) ||
      (idTematica && !tematica) || q.length > 256 || !/^\d+$/.test(paginaTexto) ||
      !Number.isSafeInteger(pagina) || pagina < 1 || pagina > Math.floor(Number.MAX_SAFE_INTEGER / TAM_PAGINA)) {
    return null;
  }

  const condiciones = [];
  const params = [];
  for (const [columna, operador, valor] of [
    ["tipo", "=", p.get("tipo")],
    ["ambito", "=", p.get("ambito")],
    ["fuente", "=", p.get("fuente")],
    ["fechaBOE", ">=", desde],
    ["fechaBOE", "<=", hasta],
  ]) {
    if (!valor) continue;
    condiciones.push(`${columna} ${operador} ?`);
    params.push(valor);
  }
  if (q) {
    condiciones.push("(instr(buscar_normalizado(titulo), ?) > 0 OR instr(buscar_normalizado(departamento), ?) > 0 OR instr(buscar_normalizado(coalesce(resumen, '')), ?) > 0)");
    const termino = normalizarBusqueda(q);
    params.push(termino, termino, termino);
  }
  if (tematica) {
    // v2.5.0: temáticas precalculadas al guardar (columna «,tic,laboral,»):
    // antes se recalculaban con una función JS por cada fila en cada búsqueda.
    condiciones.push("tematicas LIKE ?");
    params.push(`%,${tematica.id},%`);
  }
  const donde = condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";
  return { donde, params, pagina, tematica };
}

const ERROR_FILTRO = "Comprueba la búsqueda, las fechas, la temática y la página";

async function apiConvocatorias(res, url) {
  const filtro = filtroConvocatorias(url.searchParams);
  if (!filtro) return json(res, 400, { error: ERROR_FILTRO });
  const { donde, params, pagina, tematica } = filtro;
  const total = obtenerFila(`SELECT COUNT(*) AS n FROM Convocatoria ${donde}`, ...params).n;
  const items = todas(
    `SELECT id, identificador, titulo, departamento, fechaBOE, tipo, ambito, urlPdf, urlHtml, enriquecido, fuente, resumen, tematicas, verificado FROM Convocatoria ${donde} ORDER BY fechaBOE DESC, titulo ASC, id ASC LIMIT ? OFFSET ?`,
    ...params, TAM_PAGINA, (pagina - 1) * TAM_PAGINA
  ).map((f) => ({ ...normalizarBooleanos(f), tematicas: parsearTematicas(f.tematicas) }));
  json(res, 200, { total, pagina, paginas: Math.max(Math.ceil(total / TAM_PAGINA), 1), items,
    ...(tematica ? { tematica: tematica.id } : {}) });
}

// Exportación CSV (v2.4.0): mismos filtros que la búsqueda, hasta 5000 filas.
// Las celdas que empiezan por = + - @ se prefijan con ' para que una hoja de
// cálculo no las ejecute como fórmula (inyección CSV).
const MAX_CSV = 5000;
function celdaCsv(valor) {
  let texto = String(valor ?? "");
  if (/^[=+\-@\t\r]/.test(texto)) texto = "'" + texto;
  return /[",\n\r;']/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto;
}
async function apiConvocatoriasCsv(res, url) {
  const filtro = filtroConvocatorias(url.searchParams);
  if (!filtro) return json(res, 400, { error: ERROR_FILTRO });
  const filas = todas(
    `SELECT fechaBOE, fuente, tipo, ambito, departamento, titulo, tematicas, resumen, urlHtml, urlPdf FROM Convocatoria ${filtro.donde} ORDER BY fechaBOE DESC, titulo ASC, id ASC LIMIT ?`,
    ...filtro.params, MAX_CSV
  );
  const cabecera = ["fecha", "boletin", "tipo", "ambito", "organismo", "titulo", "tematicas", "extracto", "enlace", "pdf"];
  const lineas = [cabecera.join(",")];
  for (const f of filas) {
    lineas.push([fechaBonita(f.fechaBOE), f.fuente, f.tipo, f.ambito, f.departamento, f.titulo, parsearTematicas(f.tematicas).join(" "), f.resumen, f.urlHtml, f.urlPdf].map(celdaCsv).join(","));
  }
  res.writeHead(200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="convocatorias-${fechaHoyMadrid()}.csv"`,
    "Cache-Control": "no-store",
    ...cabecerasSeguridad(),
  });
  // BOM para que Excel detecte UTF-8 (tildes y eñes)
  res.end("\uFEFF" + lineas.join("\r\n") + "\r\n");
}

// Topes de longitud (v2.4.0): evitan filas gigantes que luego se recorren en
// cada ingesta y en cada pintado del panel.
const LONGITUDES = { nombre: 120, keywords: 2000, organismo: 200, webhook: 300, canalId: 40 };
function erroresLongitud(c) {
  return Object.entries(LONGITUDES)
    .filter(([campo, max]) => c[campo] != null && String(c[campo]).length > max)
    .map(([campo, max]) => `«${campo}» admite como máximo ${max} caracteres`);
}

function validarCuerpoAlerta(c) {
  const errores = [];
  const nombre = String(c.nombre ?? "").trim();
  if (!nombre) errores.push("El nombre es obligatorio");
  errores.push(...erroresLongitud(c));
  const modoKeywords = c.modoKeywords === "cualquiera" ? "cualquiera" : "todas";
  const ambito = AMBITOS.includes(String(c.ambito)) ? String(c.ambito) : "todos";
  const soloConvocatorias = c.soloConvocatorias !== false;
  const activa = c.activa !== false;
  const keywords = String(c.keywords ?? "").trim();
  const organismo = c.organismo ? String(c.organismo).trim() : null;
  const webhook = c.webhook ? String(c.webhook).trim() : null;
  const canalId = c.canalId ? String(c.canalId).replace(/\D/g, "") : null;
  if (webhook && !validarWebhook(webhook)) errores.push("El webhook debe tener el formato https://discord.com/api/webhooks/…");
  if (canalId && !/^\d{5,25}$/.test(canalId)) errores.push("El ID de canal no parece válido");
  // v2.3.19: boletines que vigila la alerta. [] o ausente = todos (como antes).
  // Se deduplican, se limpian y se validan contra el registro de fuentes.
  let boletines = null;
  if (c.boletines !== undefined && c.boletines !== null) {
    if (!Array.isArray(c.boletines)) {
      errores.push("boletines debe ser una lista de ids de boletín (p. ej. [\"bocm\",\"boe\"])");
    } else {
      const lista = [...new Set(c.boletines.map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
      const invalidos = lista.filter((x) => !IDS_BOLETINES_VALIDOS.includes(x));
      if (invalidos.length > 0) errores.push(`Boletín desconocido: ${invalidos.join(", ")}`);
      else if (lista.length > 0) boletines = JSON.stringify(lista);
    }
  }
  let tematicas = null;
  if (c.tematicas !== undefined && c.tematicas !== null) {
    const r = validarTematicas(c.tematicas);
    if (r.error) errores.push(r.error);
    else tematicas = r.valor;
  }
  return { nombre, keywords, modoKeywords, organismo, ambito, soloConvocatorias, activa, webhook, canalId, boletines, tematicas, errores };
}

/** v2.5.0: temáticas de una alerta (lista de ids). [] → null (sin filtro). */
function validarTematicas(v) {
  if (!Array.isArray(v)) return { error: 'tematicas debe ser una lista de ids (p. ej. ["tic"])' };
  const lista = [...new Set(v.map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
  const invalidas = lista.filter((x) => !IDS_TEMATICAS.includes(x));
  if (invalidas.length > 0) return { error: `Temática desconocida: ${invalidas.join(", ")}` };
  return { valor: lista.length ? JSON.stringify(lista) : null };
}

function alertaPublica(alerta) {
  const { webhook, ...datos } = normalizarBooleanos(alerta);
  return { ...datos, tieneWebhook: Boolean(webhook), boletines: boletinesDe(datos), tematicas: tematicasDeAlerta(datos) };
}

async function apiAlertas(req, res) {
  if (req.method === "GET") {
    const hace7dias = new Date(Date.now() - 7 * 86400000).toISOString();
    // v2.4.0: una sola consulta agregada en lugar de 3 por alerta (N+1).
    const resumen = new Map(todas(
      `SELECT alertaId, COUNT(*) AS total,
              SUM(CASE WHEN estado = 'ok' AND enviadoAt >= ? THEN 1 ELSE 0 END) AS ok7,
              MAX(enviadoAt) AS ultima
       FROM Notificacion GROUP BY alertaId`, hace7dias
    ).map((f) => [f.alertaId, f]));
    const alertas = todas(`SELECT * FROM Alerta ORDER BY createdAt DESC`).map((a) => {
      const r = resumen.get(a.id);
      return {
        ...alertaPublica(a),
        stats: { totalNotificaciones: r?.total ?? 0, ok7dias: r?.ok7 ?? 0 },
        ultimaNotificacion: r?.ultima ?? null,
      };
    });
    json(res, 200, { alertas });
    return;
  }
  // POST
  let c;
  try {
    c = JSON.parse((await leerCuerpo(req)) || "{}");
  } catch {
    json(res, 400, { error: "Cuerpo JSON no válido" });
    return;
  }
  const datos = validarCuerpoAlerta(c);
  if (datos.errores.length > 0) {
    json(res, 400, { error: datos.errores.join(" · ") });
    return;
  }
  const id = nuevoId();
  ejecutar(
    `INSERT INTO Alerta (id, nombre, keywords, modoKeywords, organismo, ambito, soloConvocatorias, activa, webhook, canalId, boletines, tematicas) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    datos.nombre,
    datos.keywords,
    datos.modoKeywords,
    datos.organismo,
    datos.ambito,
    datos.soloConvocatorias ? 1 : 0,
    datos.activa ? 1 : 0,
    datos.webhook,
    datos.canalId,
    datos.boletines,
    datos.tematicas
  );
  const creada = normalizarBooleanos(obtenerFila(`SELECT * FROM Alerta WHERE id = ?`, id));
  json(res, 201, { alerta: alertaPublica(creada) });
}

async function apiAlertaId(req, res, url, id) {
  const actual = obtenerFila(`SELECT * FROM Alerta WHERE id = ?`, id);
  if (!actual) {
    json(res, 404, { error: "Alerta no encontrada" });
    return;
  }
  if (req.method === "DELETE") {
    ejecutar(`DELETE FROM Notificacion WHERE alertaId = ?`, id);
    ejecutar(`DELETE FROM Alerta WHERE id = ?`, id);
    json(res, 200, { ok: true });
    return;
  }
  if (req.method === "PATCH") {
    let c;
    try {
      c = JSON.parse((await leerCuerpo(req)) || "{}");
    } catch {
      json(res, 400, { error: "Cuerpo JSON no válido" });
      return;
    }
    const datos = {};
    const largos = erroresLongitud(c);
    if (largos.length > 0) {
      json(res, 400, { error: largos.join(" · ") });
      return;
    }
    if (c.nombre !== undefined) {
      const nombre = String(c.nombre).trim();
      if (!nombre) {
        json(res, 400, { error: "El nombre no puede estar vacío" });
        return;
      }
      datos.nombre = nombre;
    }
    if (c.keywords !== undefined) datos.keywords = String(c.keywords).trim();
    if (c.modoKeywords !== undefined) datos.modoKeywords = c.modoKeywords === "cualquiera" ? "cualquiera" : "todas";
    if (c.organismo !== undefined) datos.organismo = c.organismo ? String(c.organismo).trim() : null;
    if (c.ambito !== undefined) datos.ambito = AMBITOS.includes(String(c.ambito)) ? String(c.ambito) : "todos";
    if (c.soloConvocatorias !== undefined) datos.soloConvocatorias = c.soloConvocatorias !== false ? 1 : 0;
    if (c.activa !== undefined) datos.activa = c.activa !== false ? 1 : 0;
    if (c.webhook !== undefined) {
      const webhook = c.webhook ? String(c.webhook).trim() : null;
      if (webhook && !validarWebhook(webhook)) {
        json(res, 400, { error: "El webhook debe tener el formato https://discord.com/api/webhooks/…" });
        return;
      }
      datos.webhook = webhook;
    }
    if (c.canalId !== undefined) {
      const canalId = c.canalId ? String(c.canalId).replace(/\D/g, "") : null;
      if (canalId && !/^\d{5,25}$/.test(canalId)) {
        json(res, 400, { error: "El ID de canal no parece válido" });
        return;
      }
      datos.canalId = canalId;
    }
    if (c.boletines !== undefined) {
      // v2.3.19: misma validación que en POST; [] vuelve a «todos los boletines»
      if (!Array.isArray(c.boletines)) {
        json(res, 400, { error: 'boletines debe ser una lista de ids de boletín (p. ej. ["bocm","boe"])' });
        return;
      }
      const lista = [...new Set(c.boletines.map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
      const invalidos = lista.filter((x) => !IDS_BOLETINES_VALIDOS.includes(x));
      if (invalidos.length > 0) {
        json(res, 400, { error: `Boletín desconocido: ${invalidos.join(", ")}` });
        return;
      }
      datos.boletines = lista.length > 0 ? JSON.stringify(lista) : null;
    }
    if (c.tematicas !== undefined) {
      const r = validarTematicas(c.tematicas ?? []);
      if (r.error) {
        json(res, 400, { error: r.error });
        return;
      }
      datos.tematicas = r.valor;
    }
    const asignaciones = Object.keys(datos).map((k) => `${k} = ?`);
    if (asignaciones.length > 0) {
      ejecutar(`UPDATE Alerta SET ${asignaciones.join(", ")} WHERE id = ?`, ...Object.values(datos), id);
    }
    const actualizada = normalizarBooleanos(obtenerFila(`SELECT * FROM Alerta WHERE id = ?`, id));
    json(res, 200, { alerta: alertaPublica(actualizada) });
    return;
  }
  json(res, 405, { error: "Método no permitido" });
}

async function apiAlertaProbar(req, res, id) {
  const alerta = obtenerFila(`SELECT * FROM Alerta WHERE id = ?`, id);
  if (!alerta) {
    json(res, 404, { error: "Alerta no encontrada" });
    return;
  }
  const envio = await probarDestino(alerta, alerta.nombre);
  const desde = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC" }).format(new Date(Date.now() - 7 * 86400000)).replace(/-/g, "");
  const guardadas = todas(
    `SELECT identificador, titulo, departamento, fechaBOE, tipo, ambito, fuente, resumen, tematicas FROM Convocatoria WHERE fechaBOE >= ? ORDER BY fechaBOE DESC LIMIT 500`,
    desde
  );
  const coincidentes = guardadas.filter((g) =>
    itemCoincide(
      { ...alerta, soloConvocatorias: alerta.soloConvocatorias !== 0, boletines: boletinesDe(alerta), tematicas: tematicasDeAlerta(alerta) },
      { titulo: g.titulo, departamento: g.departamento, tipo: g.tipo, tipoAmbito: g.ambito ?? undefined, fuente: g.fuente, resumen: g.resumen, tematicas: g.tematicas ?? undefined }
    )
  );
  json(res, 200, {
    envio,
    coincidencias7dias: { total: coincidentes.length, ejemplo: coincidentes.slice(0, 5).map((c) => ({ titulo: c.titulo, fechaBOE: c.fechaBOE, tipo: c.tipo, fuente: c.fuente })) },
  });
}

/** Prueba del bot global de Discord desde Ajustes (v2.3.13): envía un mensaje
 * de prueba al canal por defecto con el token guardado. Antes de salir
 * comprueba que las dos piezas existan — con solo el token el bot no envía
 * nada y hasta ahora eso se descubría tarde, cuando la ingesta ya corría. */
async function apiDiscordProbar(req, res, metodo) {
  if (metodo !== "POST") {
    json(res, 405, { error: "Método no permitido" });
    return;
  }
  const ajustes = obtenerAjustes();
  // v2.5.0: si hay webhook global, se prueba ese (es el destino que se usa)
  const webhookGlobal = (ajustes.webhookPorDefecto || process.env.DISCORD_WEBHOOK_URL || "").trim();
  if (webhookGlobal) {
    json(res, 200, await enviarWebhook(webhookGlobal, payloadPrueba("webhook global")));
    return;
  }
  const token = ajustes.discordBotToken || process.env.DISCORD_BOT_TOKEN || "";
  const canal = ajustes.canalPorDefecto || process.env.DISCORD_CANAL_ID || "";
  if (!token && !canal) {
    json(res, 400, { error: "Sin destino: pega la URL de un webhook de Discord en Ajustes generales y guarda (o configura un bot + canal)" });
    return;
  }
  if (!token) {
    json(res, 400, { error: "Falta el token del bot (Ajustes generales o DISCORD_BOT_TOKEN)" });
    return;
  }
  if (!canal) {
    json(res, 400, { error: "Falta el canal por defecto del bot (Ajustes generales o DISCORD_CANAL_ID): con solo el token el bot no sabe a dónde escribir" });
    return;
  }
  json(res, 200, await enviarBot(token, canal, payloadPrueba("bot de Discord")));
}

/** Ajustes para el panel: secretos enmascarados (token y webhook). */
function ajustesPublicos(a) {
  return {
    ...normalizarBooleanos(a),
    discordBotToken: a.discordBotToken ? `••••${a.discordBotToken.slice(-4)}` : null,
    tieneToken: !!a.discordBotToken,
    webhookPorDefecto: a.webhookPorDefecto ? `https://discord.com/api/webhooks/••••${a.webhookPorDefecto.slice(-4)}` : null,
    tieneWebhook: !!a.webhookPorDefecto,
    webhookEnv: !a.webhookPorDefecto && !!process.env.DISCORD_WEBHOOK_URL,
    fuentesActivas: normalizarFuentesActivas(a.fuentesActivas),
    llm: llmDescripcion(),
  };
}
const conFuentesActivas = ajustesPublicos;

async function apiAjustes(req, res) {
  if (req.method === "GET") {
    json(res, 200, { ajustes: conFuentesActivas(obtenerAjustes()) });
    return;
  }
  // PUT
  obtenerAjustes();
  let c;
  try {
    c = JSON.parse((await leerCuerpo(req)) || "{}");
  } catch {
    json(res, 400, { error: "Cuerpo JSON no válido" });
    return;
  }
  const datos = {};
  if (c.fuente !== undefined) datos.fuente = c.fuente === "demo" ? "demo" : "real";
  if (c.fuentesActivas !== undefined) {
    if (Array.isArray(c.fuentesActivas)) {
      const validas = c.fuentesActivas.filter((x) => typeof x === "string" && IDS_FUENTES.includes(x));
      datos.fuentesActivas = validas.length > 0 ? JSON.stringify(validas) : null; // lista vacía = todas
    } else {
      datos.fuentesActivas = null;
    }
  }
  if (c.enriquecer !== undefined) datos.enriquecer = c.enriquecer !== false ? 1 : 0;
  if (c.notificarSinNovedades !== undefined) datos.notificarSinNovedades = c.notificarSinNovedades !== false ? 1 : 0;
  if (c.purgaDias !== undefined) {
    const dias = parseInt(String(c.purgaDias), 10);
    datos.purgaDias = Number.isFinite(dias) ? Math.min(Math.max(dias, 0), 3650) : 180;
  }
  if (c.canalPorDefecto !== undefined) {
    const canal = c.canalPorDefecto ? String(c.canalPorDefecto).replace(/\D/g, "") : null;
    if (canal && !/^\d{5,25}$/.test(canal)) {
      json(res, 400, { error: "El ID de canal no parece válido" });
      return;
    }
    datos.canalPorDefecto = canal;
  }
  if (c.webhookPorDefecto !== undefined) {
    const w = String(c.webhookPorDefecto ?? "").trim();
    if (w.includes("••")) {
      /* enmascarado sin cambios */
    } else if (!w) {
      datos.webhookPorDefecto = null;
    } else if (w.length > 300 || !validarWebhook(w)) {
      json(res, 400, { error: "El webhook debe tener el formato https://discord.com/api/webhooks/…" });
      return;
    } else {
      datos.webhookPorDefecto = w;
    }
  }
  if (c.discordBotToken !== undefined) {
    const token = String(c.discordBotToken).trim();
    if (token.includes("••")) {
      /* enmascarado sin cambios */
    } else if (!token) {
      datos.discordBotToken = null;
    } else if (token.length < 20) {
      json(res, 400, { error: "El token del bot parece demasiado corto" });
      return;
    } else {
      datos.discordBotToken = token;
    }
  }
  const asignaciones = Object.keys(datos).map((k) => `${k} = ?`);
  if (asignaciones.length > 0) {
    ejecutar(`UPDATE Ajustes SET ${asignaciones.join(", ")}, updatedAt = ? WHERE id = 1`, ...Object.values(datos), hoyIsoUtc());
  }
  json(res, 200, { ajustes: conFuentesActivas(obtenerAjustes()) });
}

// ─── Enrutador ───────────────────────────────────────────────────────────────

async function gestionar(req, res) {
  // Cortafuegos de entrada (primera comprobación, antes de procesar nada):
  // el panel solo se sirve a IPs privadas — tu LAN, redes Docker y loopback.
  // Una IP pública de internet recibe un 403 inmediato. (Se registra en la
  // consola del servidor para que se vea quién intentó entrar.)
  const ipOrigen = req.socket.remoteAddress ?? "";
  if (!permitirEntrada(ipOrigen)) {
    console.log(`[cortafuegos-entrada] petición desde IP pública ${ipOrigen} → 403 (solo se sirve a la red local)`);
    json(res, 403, { error: "Acceso solo permitido desde la red local" });
    return;
  }
  let url;
  try {
    url = new URL(req.url ?? "/", `http://${req.headers.host ?? "local"}`);
  } catch {
    json(res, 400, { error: "URL no válida" });
    return;
  }
  const ruta = url.pathname;
  const metodo = (req.method ?? "GET").toUpperCase();

  try {
    // Estáticos y páginas
    if (metodo === "GET" || metodo === "HEAD") {
      if (ruta === "/" || (!ruta.startsWith("/api/") && !ruta.includes(".") && ruta === "/estado-servicio")) {
        if (servirEstatico(res, ruta === "/" ? "/" : "/estado.html")) return;
      }
      if (ruta === "/favicon.ico" && servirEstatico(res, "/favicon.svg")) return;
      if (ruta.startsWith("/static/") && servirEstatico(res, ruta)) return;
      if (ruta === "/robots.txt") {
        res.writeHead(200, { "Content-Type": "text/plain", ...cabecerasSeguridad() });
        res.end("User-agent: *\nDisallow: /\n");
        return;
      }
    }

    // API
    if (ruta.startsWith("/api/")) {
      const escritura = metodo !== "GET" && metodo !== "HEAD";
      const origen = req.headers.origin;
      const mismoOrigen = !origen || ["http:", "https:"].some(
        protocolo => origen === protocolo + "//" + req.headers.host
      );
      if (escritura && (!mismoOrigen || ["cross-site", "same-site"].includes(req.headers["sec-fetch-site"]))) {
        return json(res, 403, { error: "La escritura requiere el mismo origen" });
      }
      if (!hostPermitido(req.headers.host)) {
        console.log(`[opoalerta] Host no reconocido «${String(req.headers.host).slice(0, 80)}» → 421 (añádelo a HOSTS_PERMITIDOS si es tuyo)`);
        return json(res, 421, { error: "Nombre de host no reconocido. Añádelo a HOSTS_PERMITIDOS en el servidor." });
      }
      if (escritura && process.env.ADMIN_TOKEN && !autorizado(req)) {
        json(res, 401, { error: "Falta el token de administración (cabecera x-admin-token)" });
        return;
      }
      if (escritura && !limiteEscrituras(req.socket.remoteAddress ?? "?")) {
        json(res, 429, { error: "Demasiadas peticiones, espera un minuto" });
        return;
      }
      // Cualquier escritura invalida la caché de /api/estado: tras «Ingestar
      // ahora» o guardar ajustes, el siguiente sondeo recalcula de verdad.
      if (escritura) invalidarCacheEstado();
      // El esquema está garantizado al arrancar (indice.mjs); la comprobación
      // aquí cuesta una sola vez por proceso:
      asegurarEsquemaUnaVez();

      if (ruta === "/api/health") return apiHealth(res);
      if (ruta === "/api/tematicas") {
        json(res, 200, { tematicas: TEMATICAS.map((t) => ({ id: t.id, nombre: t.nombre })) });
        return;
      }
      if (ruta === "/api/estado") return apiEstado(res);
      if (ruta === "/api/ingesta") return apiIngesta(req, res, url);
      if (ruta === "/api/convocatorias") return apiConvocatorias(res, url);
      if (ruta === "/api/convocatorias.csv") return apiConvocatoriasCsv(res, url);
      if (ruta === "/api/alertas") return apiAlertas(req, res);
      if (ruta === "/api/ajustes") return apiAjustes(req, res);
      if (ruta === "/api/fuentes/verificar") {
        json(res, 200, { fuentes: await verificarFuentes() });
        return;
      }
      const mAlerta = /^\/api\/alertas\/([^/]+)$/.exec(ruta);
      if (mAlerta) return apiAlertaId(req, res, url, decodeURIComponent(mAlerta[1]));
      const mProbar = /^\/api\/alertas\/([^/]+)\/probar$/.exec(ruta);
      if (mProbar) return apiAlertaProbar(req, res, decodeURIComponent(mProbar[1]));
      if (ruta === "/api/discord/probar") return apiDiscordProbar(req, res, metodo);
      json(res, 404, { error: "Ruta no encontrada" });
      return;
    }

    // Páginas bonitas para rutas desconocidas
    if (metodo === "GET" && !ruta.includes(".")) {
      if (servirEstatico(res, "/index.html")) return;
    }
    json(res, 404, { error: "No encontrado" });
  } catch (e) {
    if (!res.headersSent) error500(res, e);
    else res.destroy();
  }
}

/** Arranca el servidor HTTP. */
export function arrancarServidor() {
  const puerto = parseInt(process.env.PORT || "3000", 10);
  // OJO: HOSTNAME (Docker) es el ID del contenedor, no una IP de escucha
  // usable: usarlo hacía que el servidor se atara a una interfaz errónea y el
  // panel no fuera accesible desde fuera. La dirección correcta es HOST.
  const maquina = process.env.HOST || "0.0.0.0";
  const servidor = createServer((req, res) => {
    // Registro de peticiones lentas (v2.3.11): si algo vuelve a notarse lento,
    // el log del contenedor dice QUÉ petición y CUÁNTO tardó de verdad.
    const t0 = Date.now();
    res.on("finish", () => {
      const ms = Date.now() - t0;
      if (ms > 800) console.log(`[opoalerta] lento: ${req.method} ${req.url} — ${ms} ms`);
    });
    void gestionar(req, res);
  });
  servidor.listen(puerto, maquina, () => {
    console.log(`[opoalerta] servidor web escuchando en http://${maquina}:${puerto} (v${VERSION})`);
  });
  return servidor;
}

export { fechaBonita };
