// Prueba OFFLINE del clasificador v2.5.0 (tipo + temáticas), del extracto del
// BOE, de la combinación reglas/LLM y de la llamada a un llama.cpp simulado.
// Los títulos son reales (fixtures de los boletines) y cada uno fallaba en la
// v2.4: falsas convocatorias, temáticas por el organismo, «tic» ⊂ «política».
import { createServer } from "node:http";
import { clasificarTipo, tematicasDe, contieneTermino, normalizar, objetoDelTitulo } from "../servidor/clasificador.mjs";

let fallos = 0;
function ok(nombre, cond, extra = "") {
  console.log(`${cond ? "✅" : "❌"} ${nombre}${extra ? ` — ${extra}` : ""}`);
  if (!cond) fallos++;
}

// ─── Términos con límites de palabra ────────────────────────────────────────
const t = (texto) => normalizar(texto);
ok("«tic» no casa con «política»", !contieneTermino(t("Técnico de Ciencias Políticas"), "TIC"));
ok("«tic» no casa con «prácticas» ni «estadística»", !contieneTermino(t("prácticas de estadística"), "tic"));
ok("«TIC» casa como palabra", contieneTermino(t("Técnico/a Superior TIC (Grupo A2)"), "TIC"));
ok("«informática» casa con «informático»", contieneTermino(t("plaza de Técnico Informático"), "informática"));
ok("«ingeniero» casa con «ingeniera»", contieneTermino(t("una plaza de ingeniera de caminos"), "ingeniero"));
ok("doble género no parte términos: «Operador/a de Ordenador»", contieneTermino(t("plaza de Operador/a de Ordenador"), "operador de ordenador"));
ok("frase con barra: «Técnico/a Superior TIC»", contieneTermino(t("categoría de Técnico/a Superior TIC"), "Técnico/a Superior TIC"));
ok("«a1» no casa dentro de «a10»", !contieneTermino(t("subgrupo A10"), "A1"));
ok("objeto del título quita el órgano", !objetoDelTitulo("Resolución de 1 de enero, del Instituto Nacional de Gestión Sanitaria, por la que se convoca proceso selectivo para la Escala de Gestión").includes("sanitaria"));

// ─── Tipo ───────────────────────────────────────────────────────────────────
const tipos = [
  ["Orden PJC/782/2025, por la que se aprueba la relación definitiva de personas admitidas y excluidas y se publican las sedes de examen de los procesos selectivos para acceso por turno libre", "lista"],
  ["Resolución de 27 de octubre de 2026, de la Subsecretaría, por la que se convoca la provisión de puestos de trabajo por el sistema de libre designación.", "provision"],
  ["Resolución de 23 de octubre de 2026, del Ayuntamiento de Elda (Alicante/Alacant), referente a la convocatoria para proveer puesto de trabajo por el sistema de concurso.", "provision"],
  ["Resolución de 26 de octubre de 2026, del Ayuntamiento de Girona, referente a la convocatoria para proveer varias plazas.", "convocatoria"],
  ["Orden PJC/1151/2026, por la que se modifica la Orden PJC/930/2026, por la que se nombran los Tribunales calificadores n.º 2 y n.º 3 del proceso selectivo", "resolucion"],
  ["Resolución PRE/2755/2026, de 29 de julio, por la que se resuelve la convocatoria del proceso de selección para proveer plazas en régimen de personal laboral fijo", "resolucion"],
  ["ORDEN de 9 de julio de 2026, por la que se declara desierta la convocatoria para la provisión, por el procedimiento de libre designación, del puesto de trabajo", "resolucion"],
  ["CORRECCIÓN DE ERRORES de la Resolución de 8 de junio de 2026, del Rectorado, por la que se convocan pruebas selectivas", "correccion"],
  ["Anuncio sobre aprobación de la oferta pública de empleo del Ayuntamiento de Forallac para el ejercicio 2026", "oep"],
  ["Anuncio sobre aprobación de las bases y la convocatoria para una plaza de oficial/a de primera conductor/a", "convocatoria"],
  ["Edicto sobre proceso selectivo para la creación de una bolsa de trabajo de ingeniero/a técnico/a (grupo A, subgrupo A2)", "convocatoria"],
  ["RESOLUCIÓN de 22 de julio de 2026, por la que se aprueban las bases de la convocatoria para una plaza de Policía Local.", "convocatoria"],
  ["Resolución de 21 de octubre de 2026, de la Universidad de La Rioja, por la que se convoca concurso de acceso a plazas de cuerpos docentes universitarios.", "convocatoria"],
  ["Acuerdo de 28 de octubre de 2026, de la Comisión de Selección, por el que se publica la puntuación mínima necesaria para superar el primer ejercicio", "lista"],
  ["RESOLUCIÓN de 17 de julio de 2026, por la que se publican las listas de personas aspirantes declaradas aptas y no aptas en la prueba", "lista"],
];
for (const [titulo, esperado] of tipos) {
  const r = clasificarTipo(titulo);
  ok(`tipo ${esperado}: ${titulo.slice(0, 70)}…`, r === esperado, r !== esperado ? `obtenido ${r}` : "");
}
ok("CIDO sin verbo → convocatoria", clasificarTipo("1 plaça d'Agent de la Policia Local", "cido") === "convocatoria");
ok("EPSO sin verbo → convocatoria", clasificarTipo("Ciberseguridad (EPSO/AD/430/26 - 2)", "epso") === "convocatoria");

// ─── Temáticas ──────────────────────────────────────────────────────────────
const temas = [
  [{ titulo: "Resolución de la Universidad de Granada, por la que se convoca proceso selectivo para la Escala de Técnicos de Ciencias Políticas con prácticas en estadística", departamento: "UNIVERSIDADES" }, [], "tic"],
  [{ titulo: "Resolución de 26 de octubre de 2026, del Ayuntamiento de Girona, referente a la convocatoria para proveer varias plazas.", departamento: "ADMINISTRACIÓN LOCAL", resumen: "En el «Boletín Oficial de la Provincia de Girona» se han publicado las bases para proveer dos plazas de Técnico/a de Sistemas Informáticos, escala de administración especial." }, ["tic"]],
  [{ titulo: "Resolución de 20 de julio, por la que se convoca proceso selectivo para ingreso en el Cuerpo de Gestión de Sistemas e Informática de la Administración del Estado", departamento: "MINISTERIO DE HACIENDA" }, ["tic"]],
  [{ titulo: "RESOLUCIÓN de 25 de junio de 2026, por la que se designa el órgano técnico de selección para la provisión definitiva de dos puestos de técnico o técnica de operaciones en redes", departamento: "Conselleria de Economía" }, ["tic"]],
  [{ titulo: "Inteligencia artificial (IA) (EPSO/AD/430/26 - 1)", departamento: "Unión Europea (EPSO)" }, ["tic"]],
  [{ titulo: "1 plaça de Tècnic de Màrqueting (SEO/GEO Specialist)", departamento: "Universitat Oberta de Catalunya (UOC)" }, []],
  [{ titulo: "Resolución, del Instituto Nacional de Gestión Sanitaria, por la que se convoca proceso selectivo para ingreso en la Escala de Gestión", departamento: "MINISTERIO DE SANIDAD" }, ["administrativo"]],
  [{ titulo: "Orden PJC/782/2025, por la que se publican las sedes de examen de los procesos selectivos para acceso a los Cuerpos de Gestión Procesal y Administrativa y de Tramitación Procesal", departamento: "MINISTERIO DE LA PRESIDENCIA, JUSTICIA Y RELACIONES CON LAS CORTES" }, ["justicia"]],
  [{ titulo: "Resolución del Consorcio Provincial contra Incendios e Salvamento da Coruña, referente a la convocatoria para proveer una plaza.", departamento: "ADMINISTRACIÓN LOCAL" }, ["bomberos"]],
  [{ titulo: "Edicto sobre proceso selectivo para la creación de una bolsa de trabajo de ingeniero/a técnico/a", departamento: "Consejo Comarcal" }, ["ingenieria"]],
  [{ titulo: "Resolución por la que se convoca proceso selectivo de ingeniero/a en informática", departamento: "Ayuntamiento" }, ["tic"], "ingenieria"],
  [{ titulo: "1 plaça de Terapeuta Ocupacional Atenció Residencial", departamento: "Consorci Sanitari Integral (CSI)" }, ["sanidad"]],
  // v2.6.0: informática / teleco que antes no salían como «tic»
  [{ titulo: "Bases para la cobertura de una plaza de Administrador/a de Sistemas", departamento: "Ayuntamiento" }, ["tic"]],
  [{ titulo: "Convocatoria para una plaza de Operador/a de Ordenador", departamento: "Ayuntamiento" }, ["tic"]],
  [{ titulo: "Proceso selectivo, Escala de Técnicos Superiores Especialistas, especialidad Ingeniería Telemática", departamento: "CSIC" }, ["tic"]],
  [{ titulo: "Bases para una plaza de Técnico/a de Radiocomunicaciones", departamento: "Consorcio de Emergencias" }, ["tic"]],
  [{ titulo: "Edicto sobre proceso selectivo para la creación de una bolsa de trabajo de ingeniero/a técnico/a (grupo A, subgrupo A2)", departamento: "Consejo Comarcal" }, ["tic", "ingenieria"]],
  [{ titulo: "Bases de la convocatoria para una plaza de Ingeniero/a de Caminos, Canales y Puertos", departamento: "Ayuntamiento" }, ["ingenieria"], "tic"],
  [{ titulo: "Anuncio de una plaza de Ingeniero/a Técnico/a Industrial, especialidad Electricidad", departamento: "Ayuntamiento" }, ["ingenieria"], "tic"],
  [{ titulo: "Convocatoria de una plaza de Analista de Laboratorio", departamento: "Hospital" }, [], "tic"],
  [{ titulo: "Bases para una plaza de Técnico/a de Redes de Abastecimiento", departamento: "Canal" }, [], "tic"],
];
for (const [item, incluye, excluye] of temas) {
  const r = tematicasDe(item);
  const bien = incluye.every((x) => r.includes(x)) && (incluye.length > 0 || !excluye || !r.includes(excluye)) && (!excluye || !r.includes(excluye));
  ok(`temáticas ${JSON.stringify(incluye)}${excluye ? ` sin ${excluye}` : ""}: ${item.titulo.slice(0, 60)}…`, bien, `obtenido ${JSON.stringify(r)}`);
}

// ─── Extracto del BOE ───────────────────────────────────────────────────────
{
  const { parsearDocumentoBOE } = await import("../servidor/fuentes/boe.mjs");
  const xml = `<?xml version="1.0"?><documento><metadatos><ambito codigo="3">Local</ambito></metadatos><texto><p class="parrafo">En el «Boletín Oficial de la Provincia de Girona» número 205 se han publicado las bases para proveer una plaza de <b>Técnico de Sistemas</b>.</p></texto></documento>`;
  const d = parsearDocumentoBOE(xml);
  ok("BOE: ámbito con atributos", d.ambito === "Local", d.ambito);
  ok("BOE: extracto del texto sin etiquetas", d.resumen?.includes("plaza de Técnico de Sistemas"), d.resumen);
}

// ─── Combinación reglas + LLM ───────────────────────────────────────────────
{
  const { combinar, interpretarRespuesta } = await import("../servidor/llm.mjs");
  ok("LLM: veta una falsa convocatoria", combinar({ tipo: "convocatoria", tematicas: [] }, { tipo: "lista", tematicas: [] }).tipo === "lista");
  ok("LLM: no convierte una lista en convocatoria", combinar({ tipo: "lista", tematicas: [] }, { tipo: "convocatoria", tematicas: [] }).tipo === "lista");
  ok("LLM: decide cuando las reglas dicen «otro»", combinar({ tipo: "otro", tematicas: [] }, { tipo: "convocatoria", tematicas: [] }).tipo === "convocatoria");
  ok("LLM: añade temática si las reglas no tenían", JSON.stringify(combinar({ tipo: "convocatoria", tematicas: [] }, { tipo: "convocatoria", tematicas: ["tic"] }).tematicas) === '["tic"]');
  ok("LLM: intersección quita falsos positivos", JSON.stringify(combinar({ tipo: "convocatoria", tematicas: ["tic", "sanidad"] }, { tipo: "convocatoria", tematicas: ["tic"] }).tematicas) === '["tic"]');
  ok("LLM: si discrepa del todo, mandan las reglas", JSON.stringify(combinar({ tipo: "convocatoria", tematicas: ["tic"] }, { tipo: "convocatoria", tematicas: ["sanidad"] }).tematicas) === '["tic"]');
  // v2.6.0: «tic» no se pierde por el LLM
  const tic = (x) => x.tematicas.includes("tic");
  ok("LLM: nunca quita «tic» de las reglas", tic(combinar({ tipo: "convocatoria", tematicas: ["tic", "ingenieria"] }, { tipo: "convocatoria", tematicas: ["ingenieria"] })));
  ok("LLM: añade «tic» si las reglas no reconocen la plaza", tic(combinar({ tipo: "convocatoria", tematicas: [] }, { tipo: "convocatoria", tematicas: ["tic"] })));
  ok("LLM: no añade «tic» a un administrativo", !tic(combinar({ tipo: "convocatoria", tematicas: ["administrativo"] }, { tipo: "convocatoria", tematicas: ["tic", "administrativo"] })));
  ok("LLM: no veta la convocatoria de una plaza TIC", combinar({ tipo: "convocatoria", tematicas: ["tic"] }, { tipo: "provision", tematicas: [] }).tipo === "convocatoria");
  ok("LLM: «informatica_teleco» añade tic", JSON.stringify(interpretarRespuesta('{"informatica_teleco":true,"tipo":"convocatoria","tematicas":["ingenieria"]}')?.tematicas) === '["tic","ingenieria"]');
  ok("LLM: más de 3 temáticas = ruido", JSON.stringify(interpretarRespuesta('{"informatica_teleco":false,"tipo":"convocatoria","tematicas":["sanidad","defensa","policia","educacion"]}')?.tematicas) === "[]");
  ok("LLM: respuesta inválida → null", interpretarRespuesta('{"tipo":"nada"}') === null && interpretarRespuesta("no es json") === null);
  ok("LLM: temáticas desconocidas se filtran", JSON.stringify(interpretarRespuesta('{"tipo":"convocatoria","tematicas":["tic","marte"]}')?.tematicas) === '["tic"]');
}

// ─── llama.cpp simulado ────────────────────────────────────────────────────────
{
  let recibido = null;
  let ruta = null;
  const srv = createServer((req, res) => {
    let cuerpo = "";
    req.on("data", (c) => (cuerpo += c));
    req.on("end", () => {
      recibido = JSON.parse(cuerpo);
      ruta = req.url;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: '{"tipo":"convocatoria","tematicas":["tic"]}' } }] }));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  process.env.LLM_URL = `http://127.0.0.1:${srv.address().port}`;
  const { verificarLote, llmActivo } = await import("../servidor/llm.mjs");
  ok("LLM: activo con LLM_URL", llmActivo());
  const vistos = [];
  const v = await verificarLote([{ titulo: "convocatoria para proveer una plaza", departamento: "Ayto" }], (it, r) => (vistos.push(r), true));
  ok("LLM: verifica el lote", v.revisados === 1 && vistos[0]?.tematicas?.[0] === "tic", JSON.stringify(v));
  ok("LLM: API de llama.cpp, respuesta corta y esquema JSON", ruta === "/v1/chat/completions" && recibido?.max_tokens <= 200 && recibido?.response_format?.json_schema?.schema?.type === "object");
  srv.close();
  delete process.env.LLM_URL;
}

console.log(fallos === 0 ? "\n== Clasificador: todo correcto ✓" : `\n== Clasificador: ${fallos} fallo(s) ✗`);
process.exit(fallos === 0 ? 0 : 1);
