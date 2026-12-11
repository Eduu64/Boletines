// Motor de coincidencias: decide qué anuncios disparan cada alerta.
// v2.5.0: palabras clave con límites de palabra (antes «tic» casaba con
// «política»), búsqueda también en el resumen extraído del anuncio y filtro
// por temáticas.

import { normalizar, contieneTermino, tematicasDe, parsearTematicas } from "./clasificador.mjs";

export function partirKeywords(kw) {
  return (kw ?? "")
    .split(/[,\n;]+/)
    .map((k) => k.trim())
    .filter((k) => k.length > 0);
}

/**
 * Boletines que vigila una alerta (v2.3.19): lista de ids de fuente.
 * Acepta el JSON tal cual sale de la BD ('["bocm","boe"]'), un array ya
 * parseado o null. Devuelve SIEMPRE un array; [] = todos los boletines.
 */
export function boletinesDe(alerta) {
  const v = alerta?.boletines;
  if (v == null || v === "") return [];
  let lista = v;
  if (typeof v === "string") {
    try {
      lista = JSON.parse(v);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(lista)) return [];
  return lista.map((x) => String(x).trim().toLowerCase()).filter((x) => x.length > 0);
}

/** Temáticas que exige una alerta (JSON de la BD, array o null → []). */
export function tematicasDeAlerta(alerta) {
  const v = alerta?.tematicas;
  if (v == null || v === "") return [];
  if (Array.isArray(v)) return parsearTematicas(v);
  try {
    return parsearTematicas(JSON.parse(v));
  } catch {
    return parsearTematicas(v);
  }
}

/** Temáticas de un anuncio: las guardadas (columna «,tic,») o, si es una fila
 * antigua sin calcular, las de las reglas. */
function tematicasDelItem(item) {
  if (Array.isArray(item.tematicas)) return item.tematicas;
  if (typeof item.tematicas === "string") return parsearTematicas(item.tematicas);
  return tematicasDe(item);
}

/**
 * true si el anuncio coincide con la alerta:
 * · boletines: si la alerta limita boletines, el anuncio debe venir de uno de ellos (v2.3.19)
 * · keywords "todas"/"cualquiera" (sin keywords → todo pasa)
 * · organismo por substring insensible a acentos
 * · ámbito solo excluye si el anuncio tiene ámbito conocido (no perder convocatorias)
 * · soloConvocatorias: solo tipo "convocatoria"
 * · tematicas: si la alerta elige temáticas, el anuncio debe tener alguna
 * · keywords: término con límites de palabra en título + resumen + organismo
 */
export function itemCoincide(alerta, item) {
  const boletines = Array.isArray(alerta?.boletines) ? alerta.boletines : boletinesDe(alerta);
  if (boletines.length > 0 && !boletines.includes(String(item.fuente ?? "").toLowerCase())) return false;
  if (alerta.soloConvocatorias && item.tipo !== "convocatoria") return false;
  if (alerta.organismo && alerta.organismo.trim().length > 0) {
    if (!normalizar(item.departamento).includes(normalizar(alerta.organismo))) return false;
  }
  if (alerta.ambito && alerta.ambito !== "todos" && item.tipoAmbito) {
    if (item.tipoAmbito !== alerta.ambito) return false;
  }
  const temas = tematicasDeAlerta(alerta);
  if (temas.length > 0) {
    const delItem = tematicasDelItem(item);
    if (!temas.some((t) => delItem.includes(t))) return false;
  }
  const kws = partirKeywords(alerta.keywords);
  if (kws.length === 0) return true;
  const texto = normalizar(`${item.titulo ?? ""} ${item.resumen ?? ""} ${item.departamento ?? ""}`);
  const coincide = kws.map((k) => contieneTermino(texto, k));
  return alerta.modoKeywords === "cualquiera" ? coincide.some(Boolean) : coincide.every(Boolean);
}
