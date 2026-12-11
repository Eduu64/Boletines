// Temáticas predefinidas (v2.3.15; reglas nuevas en la v2.5.0).
// La lógica vive en clasificador.mjs: aquí se reexporta para no romper
// importaciones antiguas.

import { TEMATICAS, tematicaPorId, tematicasDe } from "./clasificador.mjs";

export { TEMATICAS, tematicaPorId };

/** true si el anuncio pertenece a la temática (reglas del clasificador). */
export function itemEnTematica(titulo, departamento, tematica, resumen) {
  if (!tematica) return false;
  return tematicasDe({ titulo, departamento, resumen }).includes(tematica.id);
}
