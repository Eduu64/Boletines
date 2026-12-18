// Mide el filtro de informática / telecomunicaciones / TIC contra los casos
// de scripts/fixtures/casos-tic.json.
//
// Uso:
//   node scripts/evaluar-tic.mjs                 → solo reglas (offline)
//   node scripts/evaluar-tic.mjs --conjunto=validacion   (o ajuste)
//   SERVIDOR=/ruta/a/otra/copia/servidor node scripts/evaluar-tic.mjs
//                                                → mide otra versión (p. ej. la anterior)
//
// «Avisa» = la alerta típica de Eduardo (temática «tic», solo convocatorias)
// saltaría con ese anuncio, usando el mismo itemCoincide() que la ingesta.
// Sale con código 1 si se pierde algún caso TIC (claro o ambiguo) y EVALUAR_ESTRICTO=1,
// para que la batería offline lo vigile.
import { readFileSync } from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";
import { join, resolve } from "node:path";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const SERVIDOR = resolve(process.env.SERVIDOR ?? join(RAIZ, "servidor"));
const mod = (f) => import(pathToFileURL(join(SERVIDOR, f)).href);
const { clasificarTipo, tematicasDe } = await mod("clasificador.mjs");
const { itemCoincide } = await mod("matching.mjs");

const conjunto = process.argv.find((a) => a.startsWith("--conjunto="))?.split("=")[1];
const { casos: todos } = JSON.parse(readFileSync(join(RAIZ, "scripts/fixtures/casos-tic.json"), "utf8"));
// --conjunto=validacion → solo los casos escritos después de ajustar las
// reglas; --conjunto=ajuste → los usados para ajustarlas.
const casos = conjunto ? todos.filter((c) => (c.conjunto ?? "ajuste") === conjunto) : todos;
const alerta = { tematicas: ["tic"], soloConvocatorias: true, keywords: "" };

const filas = [];
for (const c of casos) {
  const reglas = { tipo: clasificarTipo(c.titulo, c.fuente), tematicas: tematicasDe(c) };
  filas.push({ c, reglas: itemCoincide(alerta, { ...c, ...reglas }), reglasTemas: reglas.tematicas });
}

const pct = (a, b) => (b ? `${Math.round((100 * a) / b)} %` : "—");
function resumen(campo) {
  const out = {};
  for (const g of ["claro", "ambiguo", "no"]) {
    const fs = filas.filter((f) => f.c.grupo === g && f[campo] !== null);
    const bien = fs.filter((f) => f[campo] === f.c.tic).length;
    out[g] = `${bien}/${fs.length} (${pct(bien, fs.length)})`;
  }
  const tic = filas.filter((f) => f.c.tic && f[campo] !== null);
  const noTic = filas.filter((f) => !f.c.tic && f[campo] !== null);
  const vp = tic.filter((f) => f[campo]).length;
  const fp = noTic.filter((f) => f[campo]).length;
  out.recall = `${vp}/${tic.length} (${pct(vp, tic.length)})`;
  out.falsosPositivos = `${fp}/${noTic.length}`;
  return out;
}

console.log(`Servidor medido: ${SERVIDOR}`);
console.log(`Casos: ${casos.length} (${casos.filter((c) => c.tic).length} TIC, ${casos.filter((c) => !c.tic).length} no TIC)`);
console.table({ "Solo reglas": resumen("reglas") });

const fallos = filas.filter((f) => f.reglas !== f.c.tic);
if (fallos.length > 0) {
  console.log("\nFallos:");
  for (const f of fallos) console.log(`  ${f.c.tic ? "PERDIDA " : "SOBRANTE"} [${f.c.grupo}] ${f.c.titulo.slice(0, 90)} · temáticas ${JSON.stringify(f.reglasTemas)}`);
}

const perdidas = filas.filter((f) => f.c.tic && !f.reglas).length;
if (process.env.EVALUAR_ESTRICTO === "1" && perdidas > 0) {
  console.log(`\n❌ ${perdidas} anuncio(s) TIC sin aviso con las reglas`);
  process.exit(1);
}
