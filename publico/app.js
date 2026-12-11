// Panel de empleo público v2.3.12 · lógica del panel (JavaScript vanilla, sin framework).
// Todas las llamadas van a la API local con credenciales «same-origin».
// Sin estilos en línea: la CSP los bloquea, todo el aspecto vive en estilo.css.

"use strict";

// Acepta tanto "mi-id" como "#mi-id" (getElementById no admite el prefijo #;
// v2.3.19 lo normaliza porque el selector de boletines lo usaba con #).
const $ = (id) => document.getElementById(String(id).replace(/^#/, ""));

function escapar(texto) {
  const div = document.createElement("div");
  div.textContent = String(texto ?? "");
  return div.innerHTML.replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function fechaBonita(f) {
  if (!f || f.length !== 8) return f ?? "";
  return `${f.slice(6, 8)}/${f.slice(4, 6)}/${f.slice(0, 4)}`;
}

const ETIQUETAS_TIPO = { convocatoria: "Convocatoria", provision: "Provisión de puestos", oep: "Oferta de empleo público", lista: "Listas / Aprobados", resolucion: "Resolución", correccion: "Corrección", otro: "Otro" };
// v2.5.0: temáticas (mismos ids que servidor/clasificador.mjs)
const TEMATICAS_UI = [
  ["tic", "Informática · TIC"],
  ["laboral", "Personal laboral"],
  ["sanidad", "Sanidad"],
  ["educacion", "Educación · Docencia"],
  ["defensa", "Defensa · Militares"],
  ["ingenieria", "Ingeniería · Obra"],
  ["administrativo", "Administración · Gestión"],
  ["justicia", "Justicia"],
  ["policia", "Policía · Seguridad"],
  ["bomberos", "Bomberos · Emergencias"],
];
const nombreTematica = (id) => TEMATICAS_UI.find(([i]) => i === id)?.[1] ?? id;
const ETIQUETAS_AMBITO = { estatal: "Estatal", autonomica: "Autonómico", provincial: "Provincial", local: "Local" };

/** Clase de chip para un id de fuente según su ámbito (estado.fuentes). */
function claseChipFuente(idFuente) {
  const f = (estado?.fuentes ?? []).find((x) => x.id === idFuente);
  if (idFuente === "epso") return "ue";
  if (idFuente === "demo") return "otro";
  const ambito = f?.ambito ?? "otro";
  return ["estatal", "autonomica", "provincial", "local", "mixta"].includes(ambito) ? ambito : "otro";
}

function aviso(titulo, detalle = "", esError = false) {
  const caja = document.createElement("div");
  caja.className = `aviso-flotante${esError ? " error" : ""}`;
  caja.innerHTML = `<div class="titulo">${escapar(titulo)}</div>${detalle ? `<div class="detalle">${escapar(detalle)}</div>` : ""}`;
  $("avisos").appendChild(caja);
  setTimeout(() => caja.remove(), 6500);
}

// ─── Clave de administración (solo si el servidor define ADMIN_TOKEN) ───────
// v2.4.0: diálogo propio en vez de window.prompt. La clave se guarda en esta
// pestaña (sessionStorage) o, si se marca «Recordar», en este navegador
// (localStorage). Sin ADMIN_TOKEN en el servidor el botón ni aparece.
const CLAVE_TOKEN = "boletines.tokenAdmin";
let tokenAdmin = sessionStorage.getItem(CLAVE_TOKEN) || localStorage.getItem(CLAVE_TOKEN) || "";

function guardarToken(valor, recordar) {
  tokenAdmin = valor;
  sessionStorage.removeItem(CLAVE_TOKEN);
  localStorage.removeItem(CLAVE_TOKEN);
  if (valor) (recordar ? localStorage : sessionStorage).setItem(CLAVE_TOKEN, valor);
}

function abrirDialogoToken(motivo = "") {
  const dialogo = $("dialogo-token");
  if (dialogo.open) return;
  $("t-motivo").textContent = motivo;
  $("t-motivo").classList.toggle("oculto", !motivo);
  $("t-valor").value = tokenAdmin;
  $("t-recordar").checked = Boolean(localStorage.getItem(CLAVE_TOKEN));
  dialogo.showModal();
  $("t-valor").focus();
}
$("configurar-token").addEventListener("click", () => abrirDialogoToken());
$("form-token").addEventListener("submit", (ev) => {
  if (ev.submitter?.value === "cancelar") return;
  guardarToken($("t-valor").value.trim(), $("t-recordar").checked);
  aviso(tokenAdmin ? "Clave guardada" : "Clave eliminada", tokenAdmin ? "Repite la acción que querías hacer." : "");
});

async function api(ruta, opciones = {}) {
  const headers = new Headers(opciones.headers);
  if (tokenAdmin && (opciones.method ?? "GET").toUpperCase() !== "GET") {
    headers.set("x-admin-token", tokenAdmin);
  }
  const res = await fetch(ruta, { cache: "no-store", ...opciones, headers });
  // Sesión de Homelab caducada: Nginx redirige a /_login y llega su página en HTML.
  if (res.redirected && new URL(res.url).pathname === "/_login") {
    throw Object.assign(new Error("La sesión de Homelab ha caducado. Recarga la página para volver a entrar."), { estado: 401, datos: {} });
  }
  const datos = await res.json().catch(() => ({}));
  if (res.status === 401) abrirDialogoToken(tokenAdmin ? "La clave guardada no es correcta." : "Esta acción necesita la clave de administración.");
  if (!res.ok) throw Object.assign(new Error(datos.error ?? `HTTP ${res.status}`), { estado: res.status, datos });
  return datos;
}

// Muestra el botón de la clave solo cuando el servidor la exige.
fetch("/api/health", { cache: "no-store" })
  .then((r) => r.json())
  .then((d) => $("configurar-token").classList.toggle("oculto", !d.requiereToken))
  .catch(() => {});

// ─── Pestañas ────────────────────────────────────────────────────────────────

const pestanas = ["panel", "convocatorias", "alertas", "sistema"];
function irAPestana(nombre) {
  for (const p of pestanas) {
    $("tab-" + p).setAttribute("aria-selected", String(p === nombre));
    $("tab-" + p).tabIndex = p === nombre ? 0 : -1;
    $(p).classList.toggle("oculto", p !== nombre);
  }
  if (nombre === "convocatorias") cargarConvocatorias();
  if (nombre === "alertas") cargarAlertas();
  if (nombre === "sistema") cargarFuentes();
}
for (const p of pestanas) $("tab-" + p).addEventListener("click", () => irAPestana(p));
const listaPestanas = $("tab-panel").parentElement;
const panelAmplio = matchMedia("(min-width: 920px)");
function actualizarOrientacion() {
  const vertical = getComputedStyle(listaPestanas).flexDirection === "column";
  listaPestanas.setAttribute("aria-orientation", vertical ? "vertical" : "horizontal");
}
actualizarOrientacion();
panelAmplio.addEventListener("change", actualizarOrientacion);
listaPestanas.addEventListener("keydown", (evento) => {
  const actual = pestanas.findIndex((nombre) => $("tab-" + nombre) === evento.target);
  if (actual < 0) return;
  const vertical = listaPestanas.getAttribute("aria-orientation") === "vertical";
  const anterior = vertical ? "ArrowUp" : "ArrowLeft";
  const siguiente = vertical ? "ArrowDown" : "ArrowRight";
  let destino;
  switch (evento.key) {
    case anterior: destino = (actual + pestanas.length - 1) % pestanas.length; break;
    case siguiente: destino = (actual + 1) % pestanas.length; break;
    case "Home": destino = 0; break;
    case "End": destino = pestanas.length - 1; break;
    default: return;
  }
  evento.preventDefault();
  irAPestana(pestanas[destino]);
  $("tab-" + pestanas[destino]).focus();
});

// ─── Estado general ──────────────────────────────────────────────────────────

let estado = null;
let ingestaManualEnMarcha = false; // clic local en «Ingestar» (aparte del estado del servidor)

function insigniaModo() {
  const demo = estado?.ajustes?.fuente === "demo";
  $("insignia-modo").innerHTML = demo
    ? `<span class="punto-ambar" aria-hidden="true"></span> Modo demo`
    : `<span class="punto-verde" aria-hidden="true"></span> Fuentes oficiales`;
  $("insignia-modo").title = demo ? "Modo demo con datos de ejemplo" : "Ingesta de boletines oficiales activada";
}

/** Franja de tarjetas con el estado de los 16 boletines. */
function pintarFranjaFuentes() {
  const fuentes = estado?.fuentesEstado ?? [];
  const caja = $("franja-fuentes");
  if (!caja) return;
  if (fuentes.length === 0) {
    caja.innerHTML = `<p class="vacio">Ejecuta la primera ingesta para ver aquí el estado de los 16 boletines.</p>`;
    $("franja-detalle").textContent = "";
    return;
  }
  const conDatos = fuentes.filter((f) => f.estado === "ok").length;
  const conError = fuentes.filter((f) => f.estado === "error").length;
  const sinEjecutar = fuentes.filter((f) => f.estado === "sin_ejecutar").length;
  caja.innerHTML = fuentes
    .map((f) => {
      const clase = `tarjeta-fuente estado-${escapar(f.estado)}`;
      const sub =
        f.estado === "ok" && f.fechaBOE
          ? `boletín ${fechaBonita(f.fechaBOE)}`
          : f.estado === "sin_datos" && f.fechaBOE
            ? `sin empleo el ${fechaBonita(f.fechaBOE)}`
            : f.estado === "error"
              ? "error (ver Sistema)"
              : "sin ejecutar";
      return `<div class="${clase}">
        <div class="fuente-cabecera">
          <span class="fuente-id" title="${escapar(f.nombre)}">${escapar((f.clave ?? "").toUpperCase())}</span>
          <span class="fuente-estado" aria-hidden="true"></span>
        </div>
        <div class="fuente-dato">${f.convocatorias}</div>
        <div class="fuente-sub">${escapar(sub)}</div>
      </div>`;
    })
    .join("");
  const partes = [`${conDatos}/16 boletines con datos en la última ingesta`];
  if (conError > 0) partes.push(`${conError} con error`);
  if (sinEjecutar > 0) partes.push(`${sinEjecutar} sin ejecutar todavía`);
  $("franja-detalle").textContent = `${partes.join(" · ")}. Los boletines que no publican ciertos días (fines de semana y festivos) cuentan como «sin datos», que no es un fallo.`;
}

function pintarEstado() {
  if (!estado) return;
  const s = estado.stats;
  $("stat-total").textContent = s.totalConvocatorias;
  $("stat-hoy").textContent = s.hoy;
  $("stat-alertas").textContent = s.alertasActivas;
  $("stat-alertas-detalle").textContent = `de ${s.alertasTotal} totales`;
  $("stat-avisos").textContent = s.notificacionesOk;
  insigniaModo();
  pintarFranjaFuentes();
  pintarPortada();

  // Scheduler (panel + sistema)
  const activo = estado.scheduler?.activo;
  const horarios = (estado.scheduler?.horarios ?? []).join(" y ");
  $("desc-scheduler").innerHTML = activo
    ? `Programación: <b>${escapar(horarios)}</b> (${escapar(estado.scheduler.zona ?? "")})`
    : "desactivada (puedes ingestar a mano o activarla con ENABLE_SCHEDULER=1)";
  $("sched-estado").innerHTML = activo
    ? `Activo · <code>${escapar(horarios)}</code> (${escapar(estado.scheduler.zona ?? "")})`
    : "Desactivado. Actívalo en Docker con la variable <code>ENABLE_SCHEDULER=1</code> (ya viene así en el docker-compose).";
  const ue = estado.scheduler?.ultimaEjecucion;
  $("sched-ultima").textContent = ue ? `Última ingesta automática: BOE ${fechaBonita(ue.fecha)} → ${ue.estado} en ${(ue.duracionMs / 1000).toFixed(1)} s` : "";

  // Último log del panel
  const log = estado.logs?.[0];
  $("ultimo-log").innerHTML = log
    ? `<span class="etiqueta ${claseEstado(log.estado)}">${escapar(log.estado)}</span> <span>último intento: ${fechaBonita(log.fechaBOE)} · boletín <code>${escapar(log.fuente)}</code> · ${log.itemsNuevos} nuevos</span>`
    : "";
  $("ultima-fecha").innerHTML = estado.ultimaFechaBOE
    ? `Último boletín con datos guardados: <b>${fechaBonita(estado.ultimaFechaBOE)}</b>`
    : "";

  // Recursos
  $("res-ram").textContent = `RAM: ${estado.ram?.rssMB ?? "…"} MB`;
  $("res-heap").textContent = `Heap JS: ${estado.ram?.heapMB ?? "…"} MB`;

  // Botones de ingesta + aviso «en marcha» (encuesta rápida mientras dura)
  refrescarBotonesIngesta();

  // Ajustes (solo la primera vez)
  if (!ajustesInicializados && estado.ajustes) {
    ajustesInicializados = true;
    $("aj-fuente").value = estado.ajustes.fuente ?? "real";
    $("aj-canal").value = estado.ajustes.canalPorDefecto ?? "";
    $("aj-webhook").value = "";
    $("aj-webhook").placeholder = estado.ajustes.tieneWebhook
      ? `configurado (${estado.ajustes.webhookPorDefecto}) — déjalo vacío para mantenerlo`
      : estado.ajustes.webhookEnv ? "configurado por DISCORD_WEBHOOK_URL" : "https://discord.com/api/webhooks/…";
    $("aj-llm").textContent = estado.ajustes.llm?.activo
      ? `Verificación con IA local activa (modelo ${estado.ajustes.llm.modelo}, ${estado.ajustes.llm.hilos} hilo/s).`
      : "Verificación con IA local desactivada (opcional: define LLM_URL). La clasificación por reglas funciona igual.";
    $("aj-purga").value = String(estado.ajustes.purgaDias ?? 180);
    $("aj-enr").checked = estado.ajustes.enriquecer !== false;
    $("aj-sinnov").checked = estado.ajustes.notificarSinNovedades === true;
    $("aj-token").placeholder = estado.ajustes.tieneToken ? `configurado (${estado.ajustes.discordBotToken}) — déjalo vacío para mantenerlo` : "MTIzNDU2Nzg5MDEy…";
    // v2.3.13: aviso visible cuando hay token pero falta el canal por defecto
    // (con solo el token el bot no envía nada — error clásico al configurarlo)
    $("aj-bot-aviso").classList.toggle("oculto", !(estado.ajustes.tieneToken && !estado.ajustes.canalPorDefecto));
    activas = estado.ajustes.fuentesActivas; // null = todas
    pintarFuentes();
    $("aj-fuente-aviso").classList.toggle("oculto", estado.ajustes.fuente !== "demo");
  }

  // Tabla de logs de ingesta
  pintarLogs();
}

function claseEstado(v) {
  return v === "ok" ? "ok" : v === "error" ? "error" : v === "sin_datos" || v === "omitida" ? "aviso" : "neutra";
}

function pintarLogs() {
  const logs = estado?.logs ?? [];
  const cuerpo = $("tabla-logs").querySelector("tbody");
  if (logs.length === 0) {
    cuerpo.innerHTML = `<tr><td colspan="9" class="vacio">Todavía no se ha ejecutado ninguna ingesta</td></tr>`;
    return;
  }
  cuerpo.innerHTML = logs
    .slice(0, 15)
    .map(
      (l) => `<tr>
      <td><span class="etiqueta ${claseEstado(l.estado)}">${escapar(l.estado)}</span></td>
      <td class="celda-nofecha">${fechaBonita(l.fechaBOE)}</td>
      <td class="texto-suave">${escapar(l.origen)}</td>
      <td><code>${escapar(l.fuente)}</code></td>
      <td class="num">${l.itemsSeccion}</td>
      <td class="num"><b>${l.itemsNuevos}</b></td>
      <td class="num">${l.notificados}</td>
      <td class="num celda-nofecha">${(l.duracionMs / 1000).toFixed(1)} s</td>
      <td class="celda-mensaje" title="${escapar(l.mensaje ?? "")}">${escapar(l.mensaje ?? "—")}</td>
    </tr>`
    )
    .join("");
}

// Último JSON pintado (sin la RAM, que siempre fluctúa): si el estado no ha
// cambiado desde el sondeo anterior, no se repinta nada (v2.3.11).
let estadoSerializado = null;
let peticionesEstado = 0;

async function recargarEstado(enSegundoPlano = false) {
  if (enSegundoPlano && peticionesEstado) return;
  peticionesEstado++;
  try {
    const datos = await api("/api/estado", { signal: AbortSignal.timeout(10000) });
    $("recuperar-estado").hidden = true;
    $("franja-fuentes").hidden = false;
    const texto = JSON.stringify({ ...datos, ram: null });
    if (texto === estadoSerializado) return;
    estadoSerializado = texto;
    estado = datos;
    pintarEstado();
  } catch (e) {
    estadoSerializado = null;
    const mensaje = e.estado === 401 ? "Token admin requerido" : "Estado no disponible";
    if ($("insignia-modo").textContent !== mensaje) $("insignia-modo").textContent = mensaje;
    if (!estado) {
      $("franja-fuentes").hidden = true;
      $("recuperar-estado").hidden = false;
    }
  } finally {
    peticionesEstado--;
  }
}
$("reintentar-estado").addEventListener("click", async () => {
  const boton = $("reintentar-estado");
  boton.disabled = true;
  try {
    await recargarEstado();
    if ($("recuperar-estado").hidden) {
      $("tab-panel").focus();
      await cargarUltimas();
    }
  } finally {
    boton.disabled = false;
  }
});

// ─── Panel: últimas convocatorias + ingesta ─────────────────────────────────

function enlaceOficial(valor) {
  try {
    const url = new URL(valor);
    return ["https:", "http:"].includes(url.protocol) ? escapar(url.href) : "";
  } catch {
    return "";
  }
}

function itemConvocatoria(c, conFuente) {
  const pdf = enlaceOficial(c.urlPdf);
  const url = enlaceOficial(c.urlHtml) || pdf || "#";
  const chip = conFuente ? `<span class="etiqueta chip-fuente ${claseChipFuente(c.fuente)}">${escapar((c.fuente ?? "").toUpperCase())}</span>` : "";
  const ambito = c.ambito ? `<span class="etiqueta neutra">${escapar(ETIQUETAS_AMBITO[c.ambito] ?? c.ambito)}</span>` : "";
  return `<li>
    <div class="fila">
      <a class="titulo" href="${url}" target="_blank" rel="noreferrer">${escapar(c.titulo)}</a>
      ${pdf ? `<a class="enlace-pdf" href="${pdf}" target="_blank" rel="noreferrer" aria-label="PDF" title="Abrir PDF"><svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M13 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9zM13 3v6h6M8 13h8m-8 4h6"/></svg></a>` : ""}
    </div>
    <div class="meta">
      <span class="etiqueta fuente">${escapar(ETIQUETAS_TIPO[c.tipo] ?? c.tipo)}</span>
      ${ambito}
      ${(c.tematicas ?? []).map((t) => `<span class="etiqueta neutra">${escapar(nombreTematica(t))}</span>`).join("")}
      ${chip}
      <span class="org">${c.departamento ? `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m3 9 9-5 9 5M4 10h16M6 11v7m4-7v7m4-7v7m4-7v7M3 20h18"/></svg> ${escapar(c.departamento)}` : ""}</span>
      <span class="fecha">${fechaBonita(c.fechaBOE)}</span>
    </div>
    ${c.resumen ? `<p class="ayuda resumen-anuncio">${escapar(c.resumen.length > 260 ? c.resumen.slice(0, 257) + "…" : c.resumen)}</p>` : ""}
  </li>`;
}

async function cargarUltimas() {
  try {
    const datos = await api("/api/convocatorias?pagina=1");
    const caja = $("ultimas");
    if (datos.items.length === 0) {
      caja.innerHTML = `<li class="vacio">Todavía no hay convocatorias. Ejecuta la primera ingesta o activa el modo demo en Sistema.</li>`;
      return;
    }
    caja.innerHTML = datos.items.slice(0, 8).map((c) => itemConvocatoria(c, true)).join("");
  } catch {
    /* reintento con la recarga general */
  }
}

async function ingestarAhora(origen = "manual", fecha = undefined) {
  ingestaManualEnMarcha = true;
  programarEstado();
  refrescarBotonesIngesta();
  try {
    const datos = await api("/api/ingesta", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fecha ? { fecha } : {}) });
    pintarResultadoIngesta(datos, origen === "prueba-panel" ? $("resultado-ingesta") : $("resultado-ingesta-2"));
    if (datos.estado === "ok") aviso(`Ingesta completada (${(datos.duracionMs / 1000).toFixed(1)} s)`, `${datos.itemsSeccion} anuncios · ${datos.itemsNuevos} nuevos · ${datos.notificados} avisos Discord`);
    else if (datos.estado === "omitida") aviso("Ya hay una ingesta en marcha", datos.mensaje ?? "Espera a que termine.", false);
    else aviso(`La ingesta terminó con estado: ${datos.estado}`, datos.mensaje, true);
  } catch (e) {
    // 409 = el servidor ya estaba ingestando: no es un fallo, solo hay que esperar.
    if (e.estado === 409) {
      if (e.datos) pintarResultadoIngesta(e.datos, origen === "prueba-panel" ? $("resultado-ingesta") : $("resultado-ingesta-2"));
      aviso("Ya hay una ingesta en marcha", e.datos?.mensaje ?? "Cuando termine verás el resultado aquí.", false);
    } else {
      aviso("Error al ejecutar la ingesta", e.message, true);
    }
  } finally {
    ingestaManualEnMarcha = false;
    refrescarBotonesIngesta();
  }
}

/** Marca los botones de ingesta y el aviso «en marcha» según el estado real
 * del servidor (encuestas cada 4 s mientras dura la ingesta). */
function refrescarBotonesIngesta() {
  const enCurso = estado?.ingestaEnCurso === true || ingestaManualEnMarcha;
  const boton = $("boton-ingestar");
  if (boton) {
    boton.disabled = enCurso;
    boton.setAttribute("aria-busy", String(enCurso));
    const etiqueta = boton.querySelector("[data-etiqueta-ingesta]");
    const texto = enCurso ? "Ingesta en marcha…" : "Ingestar ahora";
    if (etiqueta && etiqueta.textContent !== texto) etiqueta.textContent = texto;
  }
  const botonFecha = $("boton-ingestar-fecha");
  if (botonFecha) botonFecha.disabled = enCurso;
  const caja = $("ingesta-curso");
  if (caja) caja.classList.toggle("oculto", !enCurso);
}

function pintarResultadoIngesta(datos, caja) {
  if (!caja) return;
  const filas = (datos.porFuente ?? [])
    .map((f) => `<div class="${f.estado === "error" ? "mal" : f.estado === "ok" ? "ok" : ""}">${f.estado === "ok" ? "✓" : f.estado === "error" ? "✗" : "–"} ${escapar(f.id)}: ${f.items} anuncios, ${f.nuevos} nuevos${f.detalle ? ` — ${escapar(f.detalle)}` : ""}</div>`)
    .join("");
  caja.innerHTML = `<div class="resultado-mono">
    <div>estado: ${escapar(datos.estado)} · fuente: ${escapar(datos.fuente)} · ${(datos.duracionMs / 1000).toFixed(1)} s</div>
    <div>anuncios: ${datos.itemsSeccion} · nuevos: ${datos.itemsNuevos} · alertas disparadas: ${datos.alertasDisparadas} · avisos: ${datos.notificados}</div>
    ${filas ? `<div class="mt-10">${filas}</div>` : ""}
    ${datos.mensaje ? `<div class="texto-suave">${escapar(datos.mensaje)}</div>` : ""}
  </div>`;
}

$("boton-ingestar").addEventListener("click", async () => {
  await ingestarAhora("prueba-panel");
  await Promise.all([recargarEstado(), cargarUltimas()]);
});
$("boton-ingestar-fecha").addEventListener("click", async () => {
  const fecha = $("aj-fecha").value ? $("aj-fecha").value.replaceAll("-", "") : undefined;
  await ingestarAhora("manual", fecha);
  await recargarEstado();
});

// ─── Convocatorias ───────────────────────────────────────────────────────────

let paginaConvs = 1;
let tematicasCargadas = false;

function rellenarSelectorFuentes() {
  const sel = $("b-fuente");
  if (sel.options.length > 1 || !estado) return;
  for (const f of estado.fuentes ?? []) {
    const o = document.createElement("option");
    o.value = f.id;
    o.textContent = f.id.toUpperCase();
    sel.appendChild(o);
  }
  const oDemo = document.createElement("option");
  oDemo.value = "demo";
  oDemo.textContent = "DEMO";
  sel.appendChild(oDemo);
}

// v2.3.15: temáticas del filtro de búsqueda (una sola vez, desde la API —
// misma lista que usa el servidor para filtrar)
async function rellenarSelectorTematicas() {
  if (tematicasCargadas) return;
  try {
    const datos = await api("/api/tematicas");
    const sel = $("b-tematica");
    for (const t of datos.tematicas ?? []) {
      const o = document.createElement("option");
      o.value = t.id;
      o.textContent = t.nombre;
      sel.appendChild(o);
    }
    tematicasCargadas = true;
  } catch {}
}

let busquedaActual = 0;
function parametrosBusqueda() {
  const params = new URLSearchParams();
  if ($("b-q").value.trim()) params.set("q", $("b-q").value.trim());
  if ($("b-tipo").value) params.set("tipo", $("b-tipo").value);
  if ($("b-ambito").value) params.set("ambito", $("b-ambito").value);
  if ($("b-fuente").value) params.set("fuente", $("b-fuente").value);
  if ($("b-tematica").value) params.set("tematica", $("b-tematica").value);
  if ($("b-desde").value) params.set("desde", $("b-desde").value.replaceAll("-", ""));
  if ($("b-hasta").value) params.set("hasta", $("b-hasta").value.replaceAll("-", ""));
  return params;
}

async function cargarConvocatorias() {
  const solicitud = ++busquedaActual;
  rellenarSelectorFuentes();
  await rellenarSelectorTematicas();
  const params = parametrosBusqueda();
  params.set("pagina", String(paginaConvs));
  try {
    const datos = await api(`/api/convocatorias?${params.toString()}`);
    if (solicitud !== busquedaActual) return;
    $("c-resumen").textContent = `${datos.total} resultado${datos.total === 1 ? "" : "s"}`;
    $("exportar-csv").href = `/api/convocatorias.csv?${parametrosBusqueda().toString()}`;
    $("exportar-csv").classList.toggle("oculto", datos.total === 0);
    $("pag-info").textContent = `Página ${datos.pagina} de ${datos.paginas}`;
    $("pag-anterior").disabled = datos.pagina <= 1;
    $("pag-siguiente").disabled = datos.pagina >= datos.paginas;
    const caja = $("lista-convocatorias");
    if (datos.items.length === 0) {
      caja.innerHTML = `<li class="vacio con-chivi"><svg class="chivi" data-chivi="lee lupa" viewBox="0 0 250 190" aria-hidden="true"></svg><span>Chivi no encuentra nada con esos filtros. Prueba con un rango de fechas más amplio o quita algún filtro.</span></li>`;
      Chivi.pintar(caja);
      return;
    }
    caja.innerHTML = datos.items.map((c) => itemConvocatoria(c, true)).join("");
  } catch (e) {
    if (solicitud === busquedaActual) aviso("No se pudo buscar", e.message, true);
  }
}

$("form-busqueda").addEventListener("submit", (ev) => {
  ev.preventDefault();
  paginaConvs = 1;
  cargarConvocatorias();
});
// Rangos rápidos de fecha (v2.4.0): rellenan Desde/Hasta y buscan.
function isoLocal(fecha) {
  return new Date(fecha.getTime() - fecha.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
for (const boton of document.querySelectorAll("[data-rango]")) {
  boton.addEventListener("click", () => {
    const dias = Number(boton.dataset.rango);
    const hoy = new Date();
    $("b-desde").value = isoLocal(new Date(hoy.getTime() - dias * 86400000));
    $("b-hasta").value = isoLocal(hoy);
    paginaConvs = 1;
    cargarConvocatorias();
  });
}
$("form-busqueda").addEventListener("reset", () => {
  setTimeout(() => { paginaConvs = 1; cargarConvocatorias(); }, 0);
});
$("pag-anterior").addEventListener("click", () => { paginaConvs--; cargarConvocatorias(); });
$("pag-siguiente").addEventListener("click", () => { paginaConvs++; cargarConvocatorias(); });

// ─── Alertas ─────────────────────────────────────────────────────────────────

let cacheAlertas = [];

// v2.3.19: boletines seleccionables por alerta (mismos ids que servidor/fuentes).
const BOLETINES = [
  ["boe", "BOE · Estatal"],
  ["bocm", "BOCM · Madrid"],
  ["boja", "BOJA · Andalucía"],
  ["dogv", "DOGV · C. Valenciana"],
  ["dogc", "DOGC · Cataluña"],
  ["bocyl", "BOCYL · Castilla y León"],
  ["doe", "DOE · Extremadura"],
  ["boib", "BOIB · Baleares"],
  ["boa", "BOA · Aragón"],
  ["boc", "BOC · Canarias"],
  ["bopv", "BOPV · País Vasco"],
  ["dog", "DOG · Galicia"],
  ["docm", "DOCM · C-La Mancha"],
  ["bopa", "BOPA · Asturias"],
  ["cido", "CIDO · Dip. Barcelona"],
  ["epso", "EPSO · UE"],
];
const nombreBoletin = (id) => BOLETINES.find(([i]) => i === id)?.[1] ?? id;

function pintarBoletines(caja) {
  $(caja).innerHTML = BOLETINES.map(
    ([id, nombre]) => `<label class="check-boletin"><input type="checkbox" value="${id}" /> ${nombre}</label>`
  ).join("");
}
pintarBoletines("#a-boletines");
pintarBoletines("#e-boletines");

function pintarTematicas(caja) {
  $(caja).innerHTML = TEMATICAS_UI.map(
    ([id, nombre]) => `<label class="check-boletin"><input type="checkbox" value="${id}" /> ${nombre}</label>`
  ).join("");
}
pintarTematicas("#a-tematicas");
pintarTematicas("#e-tematicas");

const boletinesMarcados = (caja) => [...$(caja).querySelectorAll("input:checked")].map((x) => x.value);
function marcarBoletines(caja, lista) {
  const marcados = new Set(Array.isArray(lista) ? lista : []);
  $(caja).querySelectorAll("input").forEach((x) => (x.checked = marcados.has(x.value)));
}

async function cargarAlertas() {
  try {
    const datos = await api("/api/alertas");
    cacheAlertas = datos.alertas;
    pintarAlertasPanel();
    const caja = $("lista-alertas");
    if (datos.alertas.length === 0) {
      caja.innerHTML = `<p class="vacio">Sin alertas todavía. Crea la primera con el formulario de la derecha.</p>`;
      return;
    }
    caja.innerHTML = datos.alertas
      .map(
        (a) => `<div class="mini-caja-alerta">
        <div class="fila">
          <span class="alerta-nombre">${escapar(a.nombre)}</span>
          <span class="etiqueta ${a.activa ? "ok" : "neutra"}">${a.activa ? "activa" : "pausada"}</span>
        </div>
        <div class="meta">
          ${a.keywords ? `<span>${escapar(a.keywords)}</span>` : "<span>todas</span>"}
          · modo ${escapar(a.modoKeywords)}
          ${a.organismo ? ` · ${escapar(a.organismo)}` : ""}
          · ámbito ${escapar(a.ambito)}
          · ${a.boletines?.length ? a.boletines.map((b) => escapar(nombreBoletin(b))).join(", ") : "todos los boletines"}
          ${a.tematicas?.length ? ` · temática ${a.tematicas.map((t) => escapar(nombreTematica(t))).join(", ")}` : ""}
          ${a.soloConvocatorias ? " · solo convocatorias" : " · cualquier comunicación"}
          ${a.tieneWebhook ? " · webhook propio" : ""}
          ${a.canalId ? ` · canal ${escapar(a.canalId)}` : ""}
        </div>
        <div class="meta">
          <span class="etiqueta neutra">${a.stats.totalNotificaciones} ${a.stats.totalNotificaciones === 1 ? "aviso" : "avisos"}</span>
          <span class="etiqueta neutra">${a.stats.ok7dias} en 7 días</span>
          ${a.ultimaNotificacion ? `<span class="texto-suave">último: ${new Date(a.ultimaNotificacion).toLocaleString("es-ES")}</span>` : ""}
          <span class="alerta-acciones">
            <button class="boton secundario mini" data-probar="${escapar(a.id)}">Probar</button>
            <button class="boton secundario mini" data-toggle="${escapar(a.id)}" title="${a.activa ? "Deja de aplicar esta alerta en las ingestas" : "Vuelve a aplicar esta alerta"}">${a.activa ? "Pausar" : "Reactivar"}</button>
            <button class="boton secundario mini" data-editar="${escapar(a.id)}">Editar</button>
            <button class="boton secundario mini peligro" data-borrar="${escapar(a.id)}">Borrar</button>
          </span>
        </div>
      </div>`
      )
      .join("");
  } catch (e) {
    aviso("No se pudieron cargar las alertas", e.message, true);
  }
}

$("lista-alertas").addEventListener("click", async (ev) => {
  const probar = ev.target.closest("[data-probar]");
  const conmutar = ev.target.closest("[data-toggle]");
  const editar = ev.target.closest("[data-editar]");
  const borrar = ev.target.closest("[data-borrar]");
  if (probar) {
    probar.disabled = true;
    try {
      const datos = await api(`/api/alertas/${encodeURIComponent(probar.dataset.probar)}/probar`, { method: "POST" });
      if (datos.envio.ok) aviso("Mensaje de prueba enviado a Discord", `${datos.coincidencias7dias.total} coincidencias en los últimos 7 días`);
      else aviso("No se pudo enviar", datos.envio.detalle, true);
    } catch (e) {
      aviso("Error en la prueba", e.message, true);
    } finally { probar.disabled = false; }
  }
  if (conmutar) {
    const a = cacheAlertas.find((x) => x.id === conmutar.dataset.toggle);
    if (!a) return;
    conmutar.disabled = true;
    try {
      await api(`/api/alertas/${encodeURIComponent(a.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ activa: !a.activa }) });
      aviso(a.activa ? "Alerta pausada" : "Alerta reactivada", a.activa ? "No se aplicará en las próximas ingestas hasta que la reactives." : "Volverá a aplicarse en la próxima ingesta.");
      await cargarAlertas();
      await recargarEstado();
    } catch (e) {
      aviso("No se pudo cambiar el estado", e.message, true);
      conmutar.disabled = false;
    }
  }
  if (editar) {
    const a = cacheAlertas.find((x) => x.id === editar.dataset.editar);
    if (!a) return;
    $("e-id").value = a.id;
    $("e-nombre").value = a.nombre;
    $("e-keywords").value = a.keywords ?? "";
    $("e-modo").value = a.modoKeywords;
    $("e-ambito").value = a.ambito;
    $("e-organismo").value = a.organismo ?? "";
    marcarBoletines("#e-boletines", a.boletines);
    marcarBoletines("#e-tematicas", a.tematicas);
    $("e-solo").checked = a.soloConvocatorias !== false;
    $("e-webhook").value = "";
    $("e-webhook").placeholder = a.tieneWebhook ? "Webhook guardado" : "";
    $("e-quitar-webhook").checked = false;
    $("e-canal").value = a.canalId ?? "";
    $("dialogo-alerta").showModal();
  }
  if (borrar) {
    if (!confirm("¿Borrar esta alerta y su historial de notificaciones?")) return;
    try {
      await api(`/api/alertas/${encodeURIComponent(borrar.dataset.borrar)}`, { method: "DELETE" });
      aviso("Alerta borrada");
      await cargarAlertas();
      await recargarEstado();
    } catch (e) {
      aviso("No se pudo borrar", e.message, true);
    }
  }
});

$("form-alerta").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const cuerpo = {
    nombre: $("a-nombre").value,
    keywords: $("a-keywords").value,
    modoKeywords: $("a-modo").value,
    organismo: $("a-organismo").value || null,
    ambito: $("a-ambito").value,
    soloConvocatorias: $("a-solo").checked,
    boletines: boletinesMarcados("#a-boletines"),
    tematicas: boletinesMarcados("#a-tematicas"),
    webhook: $("a-webhook").value || null,
    canalId: $("a-canal").value || null,
  };
  try {
    await api("/api/alertas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    aviso("Alerta creada", "Se aplicará en la próxima ingesta");
    ev.target.reset();
    $("a-solo").checked = true;
    marcarBoletines("#a-boletines", []);
    marcarBoletines("#a-tematicas", []);
    await cargarAlertas();
    await recargarEstado();
  } catch (e) {
    aviso("No se pudo crear la alerta", e.message, true);
  }
});

// Plantillas de alerta: rellenan el formulario con un clic (editables antes de crear).
const PLANTILLAS_ALERTA = {
  // v2.5.0: la plantilla TIC usa la temática en vez de una lista de palabras
  // (la anterior incluía «grupo A1, grupo A2» y saltaba con cualquier A1/A2).
  tic: {
    nombre: "Informática · TIC",
    keywords: "",
    tematicas: ["tic"],
  },
  laboral: {
    nombre: "Personal laboral (fijo y temporal)",
    keywords: "personal laboral, personal laboral fijo, personal laboral temporal",
  },
  obra: {
    nombre: "Ingeniería de obra (civil y obras públicas)",
    keywords: "ingeniero de obra, ingeniero de obras, ingeniero técnico de obras públicas, ingeniería de obra, obra civil, ingeniero de caminos",
  },
};
for (const boton of document.querySelectorAll("[data-plantilla]")) {
  boton.addEventListener("click", () => {
    const plantilla = PLANTILLAS_ALERTA[boton.dataset.plantilla];
    if (!plantilla) return;
    $("a-nombre").value = plantilla.nombre;
    $("a-keywords").value = plantilla.keywords;
    $("a-modo").value = "cualquiera";
    marcarBoletines("#a-tematicas", plantilla.tematicas ?? []);
    $("a-nombre").focus();
  });
}

$("e-guardar").addEventListener("click", async (ev) => {
  ev.preventDefault();
  const id = $("e-id").value;
  const cuerpo = {
    nombre: $("e-nombre").value,
    keywords: $("e-keywords").value,
    modoKeywords: $("e-modo").value,
    ambito: $("e-ambito").value,
    organismo: $("e-organismo").value || null,
    soloConvocatorias: $("e-solo").checked,
    boletines: boletinesMarcados("#e-boletines"),
    tematicas: boletinesMarcados("#e-tematicas"),
    webhook: $("e-quitar-webhook").checked ? null : ($("e-webhook").value.trim() || undefined),
    canalId: $("e-canal").value || null,
  };
  try {
    await api(`/api/alertas/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    $("dialogo-alerta").close();
    aviso("Alerta actualizada");
    await cargarAlertas();
  } catch (e) {
    aviso("No se pudo guardar", e.message, true);
  }
});

// ─── Sistema: ajustes, fuentes, consola ──────────────────────────────────────

let ajustesInicializados = false;
let activas = null; // null = todas

$("aj-fuente").addEventListener("change", () => $("aj-fuente-aviso").classList.toggle("oculto", $("aj-fuente").value !== "demo"));

$("boton-guardar-ajustes").addEventListener("click", async () => {
  const boton = $("boton-guardar-ajustes");
  boton.disabled = true;
  try {
    const cuerpo = {
      fuente: $("aj-fuente").value,
      fuentesActivas: activas ?? [],
      enriquecer: $("aj-enr").checked,
      notificarSinNovedades: $("aj-sinnov").checked,
      purgaDias: parseInt($("aj-purga").value || "0", 10) || 0,
      canalPorDefecto: $("aj-canal").value || null,
    };
    if ($("aj-token").value.trim()) cuerpo.discordBotToken = $("aj-token").value.trim();
    if ($("aj-webhook").value.trim()) cuerpo.webhookPorDefecto = $("aj-webhook").value.trim();
    if ($("aj-quitar-webhook").checked) cuerpo.webhookPorDefecto = null;
    await api("/api/ajustes", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    $("aj-token").value = "";
    $("aj-webhook").value = "";
    $("aj-quitar-webhook").checked = false;
    aviso("Ajustes guardados", "Se aplicarán en la próxima ingesta");
    ajustesInicializados = false;
    await recargarEstado();
    ajustesInicializados = true;
  } catch (e) {
    aviso("No se pudieron guardar los ajustes", e.message, true);
  } finally { boton.disabled = false; }
});

// v2.3.13: prueba del bot global — envía un mensaje de verdad al canal por
// defecto. Si falta el token o el canal, la API responde 400 con la pieza
// que falta, así que el fallo se ve aquí y no cuando ya corre la ingesta.
$("boton-probar-bot").addEventListener("click", async () => {
  const boton = $("boton-probar-bot");
  boton.disabled = true;
  const etiqueta = boton.querySelector("[data-etiqueta-prueba]");
  etiqueta.textContent = "Probando…";
  try {
    const datos = await api("/api/discord/probar", { method: "POST" });
    if (datos.ok) aviso("Prueba enviada a Discord", `${datos.detalle} — mira el canal por defecto`);
    else aviso("Discord no aceptó el mensaje", datos.detalle, true);
  } catch (e) {
    aviso("No se pudo probar Discord", e.message, true);
  } finally {
    boton.disabled = false;
    etiqueta.textContent = "Probar Discord";
  }
});

function pintarFuentes() {
  const fuentes = estado?.fuentes ?? [];
  const caja = $("lista-fuentes");
  if (fuentes.length === 0) return;
  caja.innerHTML = fuentes
    .map((f) => {
      const marcada = activas === null || activas.includes(f.id);
      return `<label><input type="checkbox" data-fuente="${escapar(f.id)}" ${marcada ? "checked" : ""} />
      <span><span class="nombre">${escapar(f.nombre)}</span><br /><span class="ambito">ámbito ${escapar(f.ambito)}</span></span></label>`;
    })
    .join("");
  caja.querySelectorAll("input[data-fuente]").forEach((input) => {
    input.addEventListener("change", () => {
      const base = activas === null ? fuentes.map((x) => x.id) : activas;
      const siguientes = input.checked ? [...new Set([...base, input.dataset.fuente])] : base.filter((x) => x !== input.dataset.fuente);
      activas = siguientes.length === fuentes.length ? null : siguientes;
    });
  });
}

async function cargarFuentes() {
  if (!estado) await recargarEstado();
  rellenarSelectorFuentes();
  pintarFuentes();
}

$("boton-verificar-fuentes").addEventListener("click", async () => {
  const boton = $("boton-verificar-fuentes");
  boton.disabled = true;
  $("verificar-info").textContent = "Comprobando… (puede tardar ~35 s)";
  try {
    const datos = await api("/api/fuentes/verificar");
    const filas = datos.fuentes
      .map((f) => `<div class="${f.ok ? "ok" : "mal"}">${f.ok ? "✓" : "✗"} ${escapar(f.id)}: ${escapar(f.detalle)} (${f.ms} ms)</div>`)
      .join("");
    $("resultado-verificar").innerHTML = `<div class="resultado-mono resultado-scroll">${filas}</div>`;
    const okN = datos.fuentes.filter((f) => f.ok).length;
    $("verificar-info").textContent = `${okN}/${datos.fuentes.length} boletines alcanzables desde este servidor. Los que fallen no tienen salida de red (revisa el firewall del host: salidas 443/tcp).`;
  } catch (e) {
    $("verificar-info").textContent = "";
    aviso("No se pudo verificar", e.message, true);
  } finally { boton.disabled = false; }
});



// ─── Resumen: portada con Chivi, recientes por temática y alertas ───────────

/** Portada del resumen: titular del día y cara de Chivi según el estado. */
function pintarPortada() {
  const s = estado.stats;
  const fuentes = estado.fuentesEstado ?? [];
  const cuenta = (e) => fuentes.filter((f) => f.estado === e).length;
  const conDatos = cuenta("ok"), sinDatos = cuenta("sin_datos"), conError = cuenta("error");
  const enCurso = estado.ingestaEnCurso === true || ingestaManualEnMarcha;
  const titulo = enCurso
    ? "Chivi está repasando los boletines"
    : s.hoy > 0 ? `${s.hoy} ${s.hoy === 1 ? "novedad" : "novedades"} hoy` : "Hoy todavía no hay novedades";
  const sub = enCurso
    ? "La ingesta está en marcha. Este resumen se actualiza solo al terminar."
    : conError > 0
      ? `${conError === 1 ? "Un boletín no respondió" : `${conError} boletines no respondieron`} en la última ingesta; el resto se leyó con normalidad.`
      : s.hoy > 0
        ? `Chivi ya ha traído lo publicado hoy. ${s.alertasActivas === 1 ? "Tu alerta activa avisa" : `Tus ${s.alertasActivas} alertas activas avisan`} a Discord de lo que encaje.`
        : "Muchos boletines no publican en fin de semana ni festivos. Chivi vuelve a mirar en la próxima ingesta.";
  if ($("portada-titulo").textContent !== titulo) $("portada-titulo").textContent = titulo;
  $("portada-sub").textContent = sub;
  $("portada-ficha").innerHTML = fuentes.length
    ? `<span><b>${conDatos}</b> con datos</span><span><b>${sinDatos}</b> sin publicar</span><span><b>${conError}</b> con error</span>`
    : "";
  const cara = enCurso ? "lee lupa" : conError > 0 ? "mareo" : s.hoy > 0 ? "feliz carta vuela" : "dormida zz";
  Chivi.poner($("chivi-portada"), cara);
  $("chivi-portada").setAttribute("aria-label", {
    "lee lupa": "Chivi, la paloma de Boletines, repasa los boletines con una lupa",
    mareo: "Chivi, la paloma de Boletines, está mareada: algún boletín ha fallado",
    "feliz carta vuela": "Chivi, la paloma de Boletines, vuela con un sobre en el pico",
    "dormida zz": "Chivi, la paloma de Boletines, duerme: hoy no hay novedades",
  }[cara]);
  Chivi.poner($("chivi-boletines"), enCurso ? "lee lupa" : conError > 0 ? "mareo" : conDatos > 0 ? "feliz carta" : "dormida zz");
}

$("ver-hoy").addEventListener("click", () => {
  irAPestana("convocatorias");
  document.querySelector('[data-rango="0"]').click();
  $("tab-convocatorias").focus();
});
$("ir-alertas").addEventListener("click", () => { irAPestana("alertas"); $("tab-alertas").focus(); });

const CLAVE_TEMA = "boletines.tematica";
let temaActual = (() => {
  try { const t = localStorage.getItem(CLAVE_TEMA); return TEMATICAS_UI.some(([id]) => id === t) ? t : "tic"; } catch { return "tic"; }
})();
const carruselTemas = Chivi.carrusel($("pista-tematicas"), $("puntos-tematicas"), $("tem-anterior"), $("tem-siguiente"));
$("chips-tematicas").innerHTML = TEMATICAS_UI.map(
  ([id, nombre]) => `<button type="button" class="chip" data-tema="${id}" aria-pressed="${id === temaActual}">${escapar(nombre)}</button>`
).join("");
$("chips-tematicas").addEventListener("click", (ev) => {
  const boton = ev.target.closest("[data-tema]");
  if (!boton || boton.dataset.tema === temaActual) return;
  temaActual = boton.dataset.tema;
  try { localStorage.setItem(CLAVE_TEMA, temaActual); } catch {}
  for (const b of $("chips-tematicas").children) b.setAttribute("aria-pressed", String(b === boton));
  cargarTematica();
});

function tarjetaTema(c) {
  const url = enlaceOficial(c.urlHtml) || enlaceOficial(c.urlPdf);
  const titulo = escapar(c.titulo);
  return `<article class="conv">
    <div class="conv-dibujo">${Chivi.tema(temaActual)}<span class="sello">${escapar((c.fuente ?? "").toUpperCase())}</span></div>
    <div class="conv-texto">
      <span class="etiqueta tipo-${escapar(c.tipo)}">${escapar(ETIQUETAS_TIPO[c.tipo] ?? c.tipo ?? "")}</span>
      <h3>${url ? `<a href="${url}" target="_blank" rel="noreferrer">${titulo}</a>` : titulo}</h3>
      ${c.departamento ? `<p class="conv-org">${escapar(c.departamento)}</p>` : ""}
      <p class="conv-fecha">${fechaBonita(c.fechaBOE)}</p>
    </div>
  </article>`;
}

let peticionTema = 0;
async function cargarTematica() {
  const solicitud = ++peticionTema;
  const pista = $("pista-tematicas");
  try {
    const datos = await api(`/api/convocatorias?pagina=1&tematica=${encodeURIComponent(temaActual)}`);
    if (solicitud !== peticionTema) return;
    const items = datos.items.slice(0, 12);
    pista.innerHTML = items.length
      ? items.map(tarjetaTema).join("") +
        (datos.total > items.length ? `<article class="conv conv-mas"><button type="button" class="boton secundario" data-ver-tema>Ver las ${datos.total}</button></article>` : "")
      : `<div class="conv-vacia"><svg class="chivi" data-chivi="dormida zz" viewBox="0 0 250 190" aria-hidden="true"></svg><p>Todavía no hay convocatorias guardadas de <b>${escapar(nombreTematica(temaActual))}</b>.</p></div>`;
    Chivi.pintar(pista);
    pista.classList.remove("cambia");
    void pista.offsetWidth;
    pista.classList.add("cambia");
    carruselTemas.inicio();
  } catch {
    if (solicitud === peticionTema && pista.querySelector(".cargando")) pista.innerHTML = `<p class="vacio">No se pudieron cargar las convocatorias.</p>`;
  }
}
$("pista-tematicas").addEventListener("click", async (ev) => {
  if (!ev.target.closest("[data-ver-tema]")) return;
  await rellenarSelectorTematicas();
  $("b-tematica").value = temaActual;
  paginaConvs = 1;
  irAPestana("convocatorias");
  $("tab-convocatorias").focus();
});

/** Tarjetas de alertas en el resumen (las activas y con más avisos primero). */
function pintarAlertasPanel() {
  const caja = $("panel-alertas");
  if (cacheAlertas.length === 0) {
    caja.innerHTML = `<div class="alerta-vacia">${Chivi.sobre(false)}<p>Aún no tienes alertas. Crea una y Chivi te avisará en Discord.</p><button type="button" class="boton secundario" data-ir-alertas>Crear alerta</button></div>`;
    return;
  }
  const orden = [...cacheAlertas].sort((a, b) => Number(b.activa) - Number(a.activa) || b.stats.ok7dias - a.stats.ok7dias);
  const visibles = orden.slice(0, 6);
  caja.innerHTML =
    visibles
      .map((a) => {
        const palabras = [...(a.tematicas ?? []).map(nombreTematica), ...(a.keywords ?? "").split(",").map((x) => x.trim()).filter(Boolean)].slice(0, 3);
        const ultimo = a.ultimaNotificacion ? new Date(a.ultimaNotificacion).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" }) : "Ninguno";
        return `<article class="alerta-tarjeta${a.activa ? "" : " pausada"}">
        <span class="etiqueta ${a.activa ? "ok" : "neutra"} alerta-estado">${a.activa ? "Activa" : "En pausa"}</span>
        <div class="alerta-cifra">${Chivi.sobre(a.activa && a.stats.ok7dias > 0)}<div><strong>${a.stats.ok7dias}</strong><small>avisos en 7 días</small></div></div>
        <h3>${escapar(a.nombre)}</h3>
        ${palabras.length ? `<div class="palabras">${palabras.map((k) => `<span>${escapar(k)}</span>`).join("")}</div>` : ""}
        <dl>
          <dt>Boletines</dt><dd>${a.boletines?.length ? a.boletines.map((b) => escapar(String(b).toUpperCase())).join(", ") : "Todos"}</dd>
          <dt>Tipo</dt><dd>${a.soloConvocatorias ? "Solo convocatorias" : "Todos"}</dd>
          <dt>Último aviso</dt><dd>${escapar(ultimo)}</dd>
        </dl>
      </article>`;
      })
      .join("") +
    `<button type="button" class="alerta-tarjeta alerta-mas" data-ir-alertas><span class="mas" aria-hidden="true">+</span><strong>${cacheAlertas.length > visibles.length ? `Ver las ${cacheAlertas.length} alertas` : "Gestionar alertas"}</strong><small>Crear, editar, probar o pausar</small></button>`;
}
$("panel-alertas").addEventListener("click", (ev) => {
  if (!ev.target.closest("[data-ir-alertas]")) return;
  irAPestana("alertas");
  $("tab-alertas").focus();
});

// ─── Arranque ────────────────────────────────────────────────────────────────

Chivi.revelar();
recargarEstado().then(cargarUltimas);
cargarTematica();
cargarAlertas();
// Sondeo en pausa mientras la pestaña del navegador no esté visible; refresco
// inmediato al volver a ella (v2.3.11).
let temporizadorEstado;
function programarEstado() {
  clearTimeout(temporizadorEstado);
  if (document.hidden || !navigator.onLine) return;
  temporizadorEstado = setTimeout(actualizarEstadoVisible, (ingestaManualEnMarcha || estado?.ingestaEnCurso) ? 4000 : 45000);
}

async function actualizarEstadoVisible() {
  if (document.hidden || !navigator.onLine) return;
  await recargarEstado(true);
  programarEstado();
}

document.addEventListener("visibilitychange", () => {
  clearTimeout(temporizadorEstado);
  actualizarEstadoVisible();
});
window.addEventListener("offline", programarEstado);
window.addEventListener("online", actualizarEstadoVisible);
programarEstado();

document.querySelector('[role="tablist"]').addEventListener("keydown", (event) => {
  const actual = pestanas.indexOf(event.target.getAttribute("aria-controls"));
  if (actual < 0) return;
  const n = pestanas.length;
  const indices = { ArrowRight: (actual + 1) % n, ArrowLeft: (actual + n - 1) % n, Home: 0, End: n - 1 };
  if (!Object.hasOwn(indices, event.key)) return;
  event.preventDefault();
  const destino = pestanas[indices[event.key]];
  irAPestana(destino);
  $("tab-" + destino).focus();
});
irAPestana(location.hash === "#sistema" ? "sistema" : "panel");
$("form-busqueda").addEventListener("reset", () => {
  paginaConvs = 1;
  $("b-hasta").min = "";
  queueMicrotask(cargarConvocatorias);
});
$("b-desde").addEventListener("input", () => { $("b-hasta").min = $("b-desde").value; });
