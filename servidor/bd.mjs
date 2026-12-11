// Base de datos SQLite con node:sqlite (integrada en Node 22+, estable en 24).
// · Cero dependencias: nada de Prisma (antes ~50 MB de engine) ni binarios.
// · Mismo esquema que la v1.2.0: una base existente se reutiliza tal cual.
// · WAL para lecturas concurrentes y prepared statements cacheados.

import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { AMBITO_FIJO_POR_FUENTE, ambitoPorDepartamentoBOE } from "./normalizar.mjs"; // backfill de ámbito (v2.3.22)
import { clasificarTipo, tematicasDe, serializarTematicas, parsearTematicas, VERSION_CLASIFICADOR } from "./clasificador.mjs";

const RUTA = (() => {
  const cruda = process.env.DATABASE_URL || "file:/app/data/opoalerta.db";
  return cruda.startsWith("file:") ? cruda.slice(5) : cruda;
})();

mkdirSync(dirname(RUTA), { recursive: true });

export const bd = new DatabaseSync(RUTA);
bd.exec("PRAGMA journal_mode = WAL;");
bd.exec("PRAGMA synchronous = NORMAL;");
bd.exec("PRAGMA foreign_keys = ON;");
bd.exec("PRAGMA busy_timeout = 4000;");

// ─── Esquema (idempotente, igual que la v1.2.0) ─────────────────────────────

const DDL = [
  `CREATE TABLE IF NOT EXISTS "Convocatoria" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "identificador" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "departamento" TEXT NOT NULL,
    "seccion" TEXT NOT NULL DEFAULT '2B',
    "epigrafe" TEXT,
    "fechaBOE" TEXT NOT NULL,
    "fechaPublicacion" DATETIME NOT NULL,
    "urlPdf" TEXT,
    "urlHtml" TEXT,
    "tipo" TEXT NOT NULL DEFAULT 'otro',
    "ambito" TEXT,
    "enriquecido" BOOLEAN NOT NULL DEFAULT false,
    "fuente" TEXT NOT NULL DEFAULT 'boe',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Convocatoria_identificador_key" ON "Convocatoria"("identificador")`,
  `CREATE INDEX IF NOT EXISTS "Convocatoria_fechaBOE_idx" ON "Convocatoria"("fechaBOE")`,
  `CREATE INDEX IF NOT EXISTS "Convocatoria_tipo_idx" ON "Convocatoria"("tipo")`,
  `CREATE INDEX IF NOT EXISTS "Convocatoria_createdAt_idx" ON "Convocatoria"("createdAt")`,
  `CREATE INDEX IF NOT EXISTS "Convocatoria_fuente_idx" ON "Convocatoria"("fuente")`,
  `CREATE TABLE IF NOT EXISTS "Alerta" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "nombre" TEXT NOT NULL,
    "keywords" TEXT NOT NULL DEFAULT '',
    "modoKeywords" TEXT NOT NULL DEFAULT 'todas',
    "organismo" TEXT,
    "ambito" TEXT NOT NULL DEFAULT 'todos',
    "soloConvocatorias" BOOLEAN NOT NULL DEFAULT true,
    "webhook" TEXT,
    "canalId" TEXT,
    "boletines" TEXT,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "Alerta_activa_idx" ON "Alerta"("activa")`,
  `CREATE TABLE IF NOT EXISTS "Notificacion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "alertaId" TEXT NOT NULL,
    "convocatoriaId" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "detalle" TEXT,
    "enviadoAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Notificacion_alertaId_fkey" FOREIGN KEY ("alertaId") REFERENCES "Alerta" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Notificacion_convocatoriaId_fkey" FOREIGN KEY ("convocatoriaId") REFERENCES "Convocatoria" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Notificacion_alertaId_convocatoriaId_key" ON "Notificacion"("alertaId", "convocatoriaId")`,
  `CREATE INDEX IF NOT EXISTS "Notificacion_enviadoAt_idx" ON "Notificacion"("enviadoAt")`,
  `CREATE TABLE IF NOT EXISTS "IngestaLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fechaBOE" TEXT NOT NULL,
    "fuente" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "itemsSeccion" INTEGER NOT NULL DEFAULT 0,
    "itemsNuevos" INTEGER NOT NULL DEFAULT 0,
    "notificados" INTEGER NOT NULL DEFAULT 0,
    "mensaje" TEXT,
    "duracionMs" INTEGER NOT NULL DEFAULT 0,
    "origen" TEXT NOT NULL DEFAULT 'programado',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "IngestaLog_fechaBOE_idx" ON "IngestaLog"("fechaBOE")`,
  `CREATE INDEX IF NOT EXISTS "IngestaLog_createdAt_idx" ON "IngestaLog"("createdAt")`,
  // v2.3.11: el «estado por fuente» (ROW_NUMBER PARTITION BY fuente) y el
  // resumen GROUP BY fuente dejan de recorrer y ordenar la tabla entera en
  // cada sondeo del panel (DDL idempotente: se crea también sobre bases ya
  // existentes al arrancar).
  `CREATE INDEX IF NOT EXISTS "IngestaLog_fuente_fecha_idx" ON "IngestaLog"("fuente", "fechaBOE" DESC, "createdAt" DESC)`,
  `CREATE TABLE IF NOT EXISTS "Ajustes" (
    "id" INTEGER NOT NULL PRIMARY KEY DEFAULT 1,
    "fuente" TEXT NOT NULL DEFAULT 'real',
    "fuentesActivas" TEXT,
    "discordBotToken" TEXT,
    "canalPorDefecto" TEXT,
    "enriquecer" BOOLEAN NOT NULL DEFAULT true,
    "purgaDias" INTEGER NOT NULL DEFAULT 180,
    "notificarSinNovedades" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" DATETIME NOT NULL
  )`,
];

// Migración desde la v1.1.0: columnas nuevas si faltan (sin errores ruidosos).
function columnasDe(tabla) {
  try {
    return new Set(bd.prepare(`PRAGMA table_info("${tabla}")`).all().map((f) => String(f.name).toLowerCase()));
  } catch {
    return new Set();
  }
}

export function asegurarEsquema() {
  for (const sentencia of DDL) bd.exec(sentencia);
  if (!columnasDe("Convocatoria").has("fuente")) {
    bd.exec(`ALTER TABLE "Convocatoria" ADD COLUMN "fuente" TEXT NOT NULL DEFAULT 'boe'`);
    bd.exec(`CREATE INDEX IF NOT EXISTS "Convocatoria_fuente_idx" ON "Convocatoria"("fuente")`);
  }
  if (!columnasDe("Ajustes").has("fuentesactivas")) {
    bd.exec(`ALTER TABLE "Ajustes" ADD COLUMN "fuentesActivas" TEXT`);
  }
  // v2.3.19: boletines que vigila cada alerta (JSON de ids de fuente;
  // NULL/vacío = todos los boletines activos, comportamiento anterior).
  if (!columnasDe("Alerta").has("boletines")) {
    bd.exec(`ALTER TABLE "Alerta" ADD COLUMN "boletines" TEXT`);
  }
  // v2.3.22: backfill del ámbito fijo de los boletines autonómicos/provinciales.
  // Antes esos anuncios se guardaban con ámbito NULL y pasaban CUALQUIER filtro
  // (p. ej. una alerta «estatal» mostraba DOGC/DOGV/BOCM). Idempotente: solo
  // toca filas con ámbito desconocido, y no toca al BOE (se clasifica por
  // documento con el enriquecimiento).
  try {
    const actualizar = bd.prepare(`UPDATE "Convocatoria" SET "ambito" = ?, "enriquecido" = 1 WHERE "fuente" = ? AND "ambito" IS NULL`);
    for (const [fuenteId, ambito] of Object.entries(AMBITO_FIJO_POR_FUENTE)) {
      actualizar.run(ambito, fuenteId);
    }
  } catch {
    // si la tabla aún no existe (primer arranque) no pasa nada: el DDL de
    // arriba ya la creó y los INSERT llevarán su ámbito desde el principio.
  }
  // v2.5.0: resumen extraído del anuncio, temáticas calculadas al guardar
  // («,tic,laboral,») y marca de verificación por LLM; temáticas por alerta;
  // webhook global de Discord.
  const conv = columnasDe("Convocatoria");
  if (!conv.has("resumen")) bd.exec(`ALTER TABLE "Convocatoria" ADD COLUMN "resumen" TEXT`);
  if (!conv.has("tematicas")) bd.exec(`ALTER TABLE "Convocatoria" ADD COLUMN "tematicas" TEXT`);
  if (!conv.has("verificado")) bd.exec(`ALTER TABLE "Convocatoria" ADD COLUMN "verificado" TEXT`);
  if (!columnasDe("Alerta").has("tematicas")) bd.exec(`ALTER TABLE "Alerta" ADD COLUMN "tematicas" TEXT`);
  if (!columnasDe("Ajustes").has("webhookpordefecto")) bd.exec(`ALTER TABLE "Ajustes" ADD COLUMN "webhookPorDefecto" TEXT`);
  migrarPlantillaTic();
  reclasificarSiHaceFalta();
}

/** La plantilla «Informática · TIC» de versiones anteriores incluía
 * «grupo A1, grupo A2» en modo «cualquiera»: cualquier convocatoria A1/A2
 * (de lo que fuera) disparaba la alerta. Las alertas creadas con esa
 * plantilla tal cual pasan a usar la temática «tic» (idempotente). */
function migrarPlantillaTic() {
  try {
    const filas = bd.prepare(`SELECT id, keywords FROM "Alerta" WHERE "modoKeywords" = 'cualquiera' AND ("tematicas" IS NULL OR "tematicas" = '')`).all();
    const upd = bd.prepare(`UPDATE "Alerta" SET "keywords" = '', "tematicas" = '["tic"]' WHERE id = ?`);
    for (const f of filas) {
      const k = String(f.keywords ?? "").toLowerCase();
      if (/\bgrupo a1\b/.test(k) && /\bgrupo a2\b/.test(k) && /inform[aá]tic/.test(k) && /\btic\b/.test(k)) upd.run(f.id);
    }
  } catch {
    /* best-effort */
  }
}

/** Recalcula tipo y temáticas de toda la base cuando cambian las reglas del
 * clasificador (PRAGMA user_version guarda la versión aplicada). Respeta las
 * filas verificadas por el LLM. Unos pocos miles de filas: < 1 s. */
function reclasificarSiHaceFalta() {
  const version = Number(bd.prepare("PRAGMA user_version").get()?.user_version ?? 0);
  if (version >= VERSION_CLASIFICADOR) return;
  const filas = bd.prepare(`SELECT id, titulo, departamento, resumen, fuente, ambito, verificado, tematicas FROM "Convocatoria"`).all();
  const upd = bd.prepare(`UPDATE "Convocatoria" SET "tipo" = ?, "tematicas" = ?, "ambito" = ? WHERE id = ?`);
  bd.exec("BEGIN");
  try {
    const updTemas = bd.prepare(`UPDATE "Convocatoria" SET "tematicas" = ? WHERE id = ?`);
    for (const f of filas) {
      if (f.verificado === "llm") {
        // v2.6.0: el LLM ya no puede quitar «tic»; a las filas verificadas
        // se les devuelve si las reglas nuevas lo encuentran.
        const reglas = tematicasDe(f);
        const guardadas = parsearTematicas(f.tematicas);
        if (reglas.includes("tic") && !guardadas.includes("tic")) updTemas.run(serializarTematicas(["tic", ...guardadas]), f.id);
        continue;
      }
      const ambito = f.ambito ?? (f.fuente === "boe" ? ambitoPorDepartamentoBOE(f.departamento) : null);
      upd.run(clasificarTipo(f.titulo, f.fuente), serializarTematicas(tematicasDe(f)), ambito, f.id);
    }
    bd.exec("COMMIT");
    bd.exec(`PRAGMA user_version = ${VERSION_CLASIFICADOR}`);
  } catch (e) {
    bd.exec("ROLLBACK");
    console.error(`[bd] reclasificación fallida: ${e instanceof Error ? e.message : e}`);
  }
}

// ─── Ayudantes (prepared statements cacheados) ──────────────────────────────

const preparadas = new Map();

/** Statement preparado y cacheado. */
export function st(sql) {
  let s = preparadas.get(sql);
  if (!s) {
    s = bd.prepare(sql);
    preparadas.set(sql, s);
  }
  return s;
}

/** Primera fila o undefined (campos en objeto). */
export function obtenerFila(sql, ...params) {
  return st(sql).get(...params);
}

/** Todas las filas. */
export function todas(sql, ...params) {
  return st(sql).all(...params);
}

/** Ejecuta y devuelve { cambios, ultimaInsercion }. */
export function ejecutar(sql, ...params) {
  return st(sql).run(...params);
}

export function nuevoId() {
  return randomUUID();
}

export function hoyIsoUtc() {
  return new Date().toISOString();
}

export function fechaPublicacionIso(fechaYYYYMMDD) {
  return `${fechaYYYYMMDD.slice(0, 4)}-${fechaYYYYMMDD.slice(4, 6)}-${fechaYYYYMMDD.slice(6, 8)}T00:00:00.000Z`;
}

/** fila cruda de SQLite → objeto API (bools reales, sin dobles tipos). */
export function normalizarBooleanos(fila) {
  if (!fila) return fila;
  const salida = { ...fila };
  for (const k of Object.keys(salida)) {
    if (typeof salida[k] === "number" && (k === "activa" || k === "soloConvocatorias" || k === "enriquecer" || k === "notificarSinNovedades" || k === "enriquecido")) {
      salida[k] = salida[k] !== 0;
    }
  }
  return salida;
}
