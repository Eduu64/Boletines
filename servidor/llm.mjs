// Verificación opcional con un LLM LOCAL (v2.5.0) — Ollama en la misma red.
//
// Desactivada por defecto: solo actúa si se define LLM_URL (p. ej.
// http://ollama:11434). Si no está o no responde, la clasificación por reglas
// (clasificador.mjs) sigue funcionando igual.
//
// Pensada para un servidor con poca RAM y donde la latencia da igual:
//  · un modelo pequeño (por defecto qwen2.5:0.5b, ~400 MB en memoria);
//  · un único hilo de CPU (LLM_HILOS=1) y contexto corto (num_ctx 1536), para
//    no quitarle CPU al resto de servicios;
//  · peticiones de una en una y el modelo se descarga de la RAM a los pocos
//    segundos de terminar (keep_alive), así que fuera de la ingesta diaria
//    no ocupa memoria;
//  · presupuesto de tiempo total por ingesta (LLM_PRESUPUESTO_MIN).
// El modelo devuelve JSON con un esquema cerrado (structured outputs de
// Ollama): tipo de anuncio y temáticas, solo de las listas permitidas.

import { permitirSalida } from "./cortafuegos.mjs";
import { TEMATICAS, IDS_TEMATICAS } from "./clasificador.mjs";

const TIPOS = ["convocatoria", "provision", "lista", "resolucion", "correccion", "oep", "otro"];

function config() {
  const url = (process.env.LLM_URL ?? "").trim().replace(/\/+$/, "");
  const num = (v, def, min, max) => {
    const n = Number.parseInt(v ?? "", 10);
    return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : def;
  };
  return {
    url,
    modelo: (process.env.LLM_MODELO ?? "").trim() || "qwen2.5:0.5b",
    hilos: num(process.env.LLM_HILOS, 1, 1, 16),
    timeoutMs: num(process.env.LLM_TIMEOUT_S, 180, 10, 1800) * 1000,
    presupuestoMs: num(process.env.LLM_PRESUPUESTO_MIN, 30, 1, 600) * 60_000,
    maxItems: num(process.env.LLM_MAX_ITEMS, 300, 1, 5000),
    keepAlive: (process.env.LLM_KEEP_ALIVE ?? "").trim() || "30s",
  };
}

export function llmActivo() {
  return config().url.length > 0;
}

export function llmDescripcion() {
  const c = config();
  return c.url ? { activo: true, modelo: c.modelo, hilos: c.hilos } : { activo: false };
}

const SISTEMA = `Eres un clasificador de anuncios de empleo público de boletines oficiales españoles.
Responde SOLO con JSON. Decide:
1) "informatica_teleco": true si la plaza puede ser para alguien de informática, telecomunicaciones o TIC. Es true, por ejemplo, en:
 - Cuerpos y escalas TIC: Técnicos Auxiliares de Informática, Gestión de Sistemas e Informática, Sistemas y Tecnologías de la Información, Escala de Informática, opción Informática, Ingeniería Técnica en Informática.
 - Puestos: analista, programador, operador de ordenador, administrador de sistemas o de redes, técnico de sistemas, soporte informático, desarrollo web o de software, datos, ciberseguridad o ciberdefensa.
 - Telecomunicaciones: ingeniero o ingeniero técnico de telecomunicación, telemática, radiocomunicaciones, electrónica y telecomunicaciones, redes y comunicaciones.
 - Ingeniero/a, Ingeniero/a Técnico/a o Ingeniero/a Superior SIN especialidad: true (puede ser informática o teleco).
 Es false si la especialidad es claramente otra: caminos, industrial, agrónomo, montes, forestal, minas, obras públicas, aeronáutico, arquitecto.
 Ante la duda, true: es peor perder una plaza de informática que avisar de más.
2) "tipo": uno de
 - "convocatoria": abre un proceso selectivo nuevo al que se puede presentar gente (oposición, concurso-oposición, bolsa de trabajo, bases de selección, plazas). «Bases de la convocatoria», «se convoca», «plaza de…» son convocatoria.
 - "provision": SOLO libre designación, concurso de traslados, concurso de méritos o comisión de servicios entre funcionarios.
 - "lista": listas de admitidos/excluidos, aprobados, notas, fechas o sedes de examen.
 - "resolucion": nombramientos, tribunales, adjudicaciones, plazas desiertas, modificaciones, contrataciones de una persona concreta.
 - "correccion": corrección de errores.
 - "oep": aprobación de la oferta de empleo público anual.
 - "otro": nada de lo anterior.
3) "tematicas": como mucho 3 áreas PROFESIONALES de la plaza, NO del organismo que la convoca (un administrativo del Ministerio de Sanidad NO es "sanidad"). Lista vacía si no está claro. Valores:
${TEMATICAS.map((t) => ` - "${t.id}": ${t.nombre}`).join("\n")}`;

const ESQUEMA = {
  type: "object",
  properties: {
    informatica_teleco: { type: "boolean" },
    tipo: { type: "string", enum: TIPOS },
    tematicas: { type: "array", items: { type: "string", enum: IDS_TEMATICAS }, maxItems: 3 },
  },
  required: ["informatica_teleco", "tipo", "tematicas"],
};

/** Valida la respuesta del modelo. null si no es utilizable. */
export function interpretarRespuesta(texto) {
  let datos;
  try {
    datos = JSON.parse(String(texto ?? "").trim());
  } catch {
    return null;
  }
  if (!datos || !TIPOS.includes(datos.tipo) || !Array.isArray(datos.tematicas)) return null;
  let tematicas = [...new Set(datos.tematicas.filter((x) => IDS_TEMATICAS.includes(x)))];
  // Un modelo pequeño a veces «marca todo»: más de 3 áreas no es una
  // clasificación, es ruido; se ignoran (el «tic» va por su propio campo).
  if (tematicas.length > 3) tematicas = [];
  if (datos.informatica_teleco === true && !tematicas.includes("tic")) tematicas.unshift("tic");
  return { tipo: datos.tipo, tematicas };
}

/** Combina reglas y LLM (el LLM VERIFICA, no manda a ciegas: un modelo
 * pequeño se equivoca, y las reglas aciertan casi siempre cuando el título es
 * explícito).
 *  · «tic» (v2.6.0): el LLM nunca lo quita, y lo añade cuando las reglas no
 *    saben qué plaza es (ninguna temática). Eduardo prefiere un aviso de más
 *    a perder una plaza de informática o teleco.
 *  · tipo: si las reglas dicen «otro», decide el LLM; si las reglas dicen
 *    «convocatoria» y el LLM dice que es lista/resolución/corrección/provisión,
 *    gana el LLM (veta falsas convocatorias), SALVO en los anuncios TIC: ahí
 *    el veto del modelo pequeño se equivocaba casi siempre («Bases de la
 *    convocatoria…» → «provision») y se perdían avisos; en el resto, las reglas.
 *  · resto de temáticas: si las reglas no encontraron ninguna, las del LLM; si
 *    coinciden en alguna, la intersección (quita falsos positivos); si no
 *    coinciden en nada, las reglas. */
export function combinar(reglas, llm) {
  const r = reglas.tematicas ?? [];
  const l = llm.tematicas ?? [];
  // El «sí» del LLM solo cuenta si las reglas no reconocieron la plaza (sin
  // ninguna temática): con 0.5b, «Auxiliar Administrativo» o «Gestión
  // Económica» salían a veces como TIC.
  const tic = r.includes("tic") || (r.length === 0 && l.includes("tic"));
  let tipo = reglas.tipo;
  if (reglas.tipo === "otro") tipo = llm.tipo;
  else if (!tic && reglas.tipo === "convocatoria" && ["lista", "resolucion", "correccion", "provision"].includes(llm.tipo)) tipo = llm.tipo;
  const comunes = r.filter((t) => l.includes(t));
  const base = (r.length === 0 ? l : comunes.length > 0 ? comunes : r).filter((t) => t !== "tic");
  return { tipo, tematicas: tic ? ["tic", ...base] : base };
}

/** Pide al modelo la clasificación de un anuncio. null si falla. */
export async function clasificarConLlm(item, cfg = config()) {
  if (!cfg.url) return null;
  const endpoint = `${cfg.url}/api/chat`;
  try {
    permitirSalida(endpoint);
  } catch {
    return null;
  }
  const usuario = [
    `Título: ${String(item.titulo ?? "").slice(0, 500)}`,
    `Organismo: ${String(item.departamento ?? item.organismo ?? "").slice(0, 150)}`,
    item.resumen ? `Extracto: ${String(item.resumen).slice(0, 700)}` : "",
  ].filter(Boolean).join("\n");
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: cfg.modelo,
        stream: false,
        format: ESQUEMA,
        keep_alive: cfg.keepAlive,
        options: { temperature: 0, num_thread: cfg.hilos, num_ctx: 1536, num_predict: 100 },
        messages: [
          { role: "system", content: SISTEMA },
          { role: "user", content: usuario },
        ],
      }),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
    if (!res.ok) return null;
    const cuerpo = await res.json();
    return interpretarRespuesta(cuerpo?.message?.content);
  } catch {
    return null;
  }
}

/** Verifica una lista de anuncios de uno en uno, dentro del presupuesto.
 * alAcabarUno(item, resultado) se llama con cada respuesta válida.
 * Devuelve { revisados, cambiados, detalle }. */
export async function verificarLote(items, alAcabarUno) {
  const cfg = config();
  if (!cfg.url || items.length === 0) return { revisados: 0, cambiados: 0, detalle: null };
  const fin = Date.now() + cfg.presupuestoMs;
  let revisados = 0;
  let cambiados = 0;
  let fallosSeguidos = 0;
  let detalle = null;
  for (const item of items.slice(0, cfg.maxItems)) {
    if (Date.now() > fin) {
      detalle = `LLM: presupuesto de ${cfg.presupuestoMs / 60000} min agotado (${revisados}/${items.length} revisados)`;
      break;
    }
    const r = await clasificarConLlm(item, cfg);
    if (!r) {
      if (++fallosSeguidos >= 3) {
        detalle = `LLM: sin respuesta válida de ${cfg.url} (modelo ${cfg.modelo}); se mantiene la clasificación por reglas`;
        break;
      }
      continue;
    }
    fallosSeguidos = 0;
    revisados++;
    if (alAcabarUno(item, r)) cambiados++;
  }
  if (items.length > cfg.maxItems && !detalle) detalle = `LLM: revisados solo los ${cfg.maxItems} primeros anuncios (LLM_MAX_ITEMS)`;
  return { revisados, cambiados, detalle };
}
