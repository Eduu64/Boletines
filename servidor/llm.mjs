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
1) "tipo": uno de
 - "convocatoria": abre un proceso selectivo nuevo al que se puede presentar gente (oposición, concurso-oposición, bolsa de trabajo, bases de selección, plazas).
 - "provision": provisión de puestos entre personal que ya es funcionario (libre designación, concurso de traslados, concurso de méritos, comisión de servicios).
 - "lista": listas de admitidos/excluidos, aprobados, notas, fechas o sedes de examen.
 - "resolucion": nombramientos, tribunales, adjudicaciones, plazas desiertas, modificaciones, contrataciones de una persona concreta.
 - "correccion": corrección de errores.
 - "oep": aprobación de la oferta de empleo público anual.
 - "otro": nada de lo anterior.
2) "tematicas": lista (puede estar vacía) con las áreas PROFESIONALES de la plaza, NO del organismo que la convoca. Un administrativo del Ministerio de Sanidad NO es "sanidad". Valores posibles:
${TEMATICAS.map((t) => ` - "${t.id}": ${t.nombre}`).join("\n")}
Usa "tic" solo si el puesto es de informática, sistemas, redes, telecomunicaciones, datos, ciberseguridad o desarrollo de software.`;

const ESQUEMA = {
  type: "object",
  properties: {
    tipo: { type: "string", enum: TIPOS },
    tematicas: { type: "array", items: { type: "string", enum: IDS_TEMATICAS } },
  },
  required: ["tipo", "tematicas"],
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
  return { tipo: datos.tipo, tematicas: [...new Set(datos.tematicas.filter((x) => IDS_TEMATICAS.includes(x)))] };
}

/** Combina reglas y LLM (el LLM VERIFICA, no manda a ciegas: un modelo
 * pequeño se equivoca, y las reglas aciertan casi siempre cuando el título es
 * explícito).
 *  · tipo: si las reglas dicen «otro», decide el LLM; si las reglas dicen
 *    «convocatoria» y el LLM dice que es lista/resolución/corrección/provisión,
 *    gana el LLM (veta falsas convocatorias); en el resto, las reglas.
 *  · temáticas: si las reglas no encontraron ninguna, las del LLM; si
 *    coinciden en alguna, la intersección (quita falsos positivos); si no
 *    coinciden en nada, las reglas. */
export function combinar(reglas, llm) {
  let tipo = reglas.tipo;
  if (reglas.tipo === "otro") tipo = llm.tipo;
  else if (reglas.tipo === "convocatoria" && ["lista", "resolucion", "correccion", "provision"].includes(llm.tipo)) tipo = llm.tipo;
  const r = reglas.tematicas ?? [];
  const comunes = r.filter((t) => llm.tematicas.includes(t));
  const tematicas = r.length === 0 ? llm.tematicas : comunes.length > 0 ? comunes : r;
  return { tipo, tematicas };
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
        options: { temperature: 0, num_thread: cfg.hilos, num_ctx: 1536, num_predict: 60 },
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
