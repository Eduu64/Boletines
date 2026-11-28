import { obtenerFila } from "./bd.mjs";
import { ejecutarIngesta, ingestaEnCurso, obtenerAjustes, backfillDiario } from "./ingesta.mjs";

const zona = process.env.ZONA_HORARIA || "Europe/Madrid";
const reloj = new Intl.DateTimeFormat("en-GB", {
  timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});
const estado = { activo: false, horarios: ["09:00"], zona };
export const estadoScheduler = () => estado;

export function fechaPendiente(ahora) {
  const p = Object.fromEntries(reloj.formatToParts(ahora).map(({type,value}) => [type,value]));
  if (+p.hour < 9) return null;
  const fecha = p.year + p.month + p.day;
  const demo = obtenerAjustes().fuente === "demo";
  const hecho = obtenerFila(
    `SELECT 1 FROM IngestaLog WHERE fechaBOE = ? AND estado IN ('ok','sin_datos')
     AND (fuente = 'demo') = ? LIMIT 1`, fecha, Number(demo));
  return hecho ? null : fecha;
}

export function iniciarScheduler() {
  if (estado.activo) return;
  estado.activo = true;
  let ocupado = false, reintentar = 0, ultimoHistorico = "";
  async function comprobar() {
    if (ocupado || ingestaEnCurso()) return;
    ocupado = true;
    try {
      const ahora = new Date();
      const fecha = fechaPendiente(ahora);
      if (fecha && ahora.getTime() >= reintentar) {
        const r = await ejecutarIngesta({ fecha, origen: "programado" });
        estado.ultimaEjecucion = { fecha, origen: "programado", estado: r.estado,
          duracionMs: r.duracionMs, en: new Date().toISOString() };
        reintentar = r.estado === "error" ? Date.now() + 15 * 60000 : 0;
      }
      const dia = reloj.format(ahora).split(",")[0];
      if (!fecha && ultimoHistorico !== dia && Number(reloj.formatToParts(ahora).find(p => p.type === "hour").value) >= 9) {
        ultimoHistorico = dia;
        await backfillDiario();
      }
    } catch (error) {
      console.error("[programador]", error.message);
    } finally { ocupado = false; }
  }
  void comprobar();
  setInterval(comprobar, 20000).unref();
}
