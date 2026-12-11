// Clasificador de anuncios (v2.5.0): tipo de anuncio y temáticas.
//
// Problemas que corrige respecto a la v2.4:
//  · Las palabras clave se buscaban como SUBCADENA: «tic» casaba con
//    «polí-tic-a», «prác-tic-as», «estadís-tic-a»… y una alerta de informática
//    saltaba con cualquier cosa. Ahora un término tiene que empezar en inicio
//    de palabra, y los cortos (≤ 4 letras: «tic», «a1») tienen que ser una
//    palabra completa.
//  · Las temáticas miraban el ORGANISMO y el preámbulo del título («Resolución
//    de…, del Instituto Nacional de Gestión Sanitaria, por la que…»), así que
//    una plaza de gestión administrativa del Ministerio de Sanidad salía como
//    «Sanidad». Ahora se mira el OBJETO del anuncio (lo que va tras «por la
//    que…») y el texto extra que se haya podido extraer; el organismo solo
//    cuenta como pista débil.
//  · El tipo «convocatoria» se daba a todo lo que contuviera «convoca», así
//    que listas de admitidos, tribunales, adjudicaciones, «se resuelve la
//    convocatoria» o «declara desierta» llegaban como convocatorias nuevas.
//    Ahora se descartan primero las correcciones, listas y resoluciones de
//    trámite, y la provisión de puestos entre funcionarios (libre designación,
//    concursos de traslados/méritos) tiene su propio tipo.

/** Como normalizar() de normalizar.mjs, pero la puntuación se convierte en
 * espacio: «técnico/a» → «tecnico a», «d'informació» → «d informacio»,
 * «concurso-oposición» → «concurso oposicion». */
export function normalizar(texto) {
  return String(texto ?? "")
    .toLowerCase()
    // v2.6.0: el doble género no parte los términos: «Operador/a de
    // Ordenador» → «operador de ordenador», «Ingeniero/a Técnico/a» →
    // «ingeniero tecnico», «mitjà/ana» → «mitjà», «Técnico(a)» → «técnico».
    .replace(/\/(?:a|as|o|os|ra|ras|ora|oras|na|ana|anes)(?![\p{L}\p{N}])|\((?:a|as|o|os)\)/gu, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ─── Términos ────────────────────────────────────────────────────────────────

const cacheTerminos = new Map();

/** Compila un término (palabra o frase) a una expresión con límites de
 * palabra. Reglas:
 *  · empieza siempre en inicio de palabra;
 *  · ≤ 4 letras → palabra completa («tic», «a1», «ti»);
 *  · si no, la última palabra admite sufijos (raíces: «informatic» →
 *    informática, informáticos…) y, si el usuario la escribió completa
 *    («informática», «ingeniero»), se le quita el género/número para que
 *    también case «informático» o «ingeniera». */
export function compilarTermino(termino, { raiz = true } = {}) {
  const clave = `${raiz ? 1 : 0}|${termino}`;
  let re = cacheTerminos.get(clave);
  if (re) return re;
  let t = normalizar(termino);
  if (!t) {
    re = null;
  } else {
    const palabras = t.split(" ");
    let ultima = palabras.at(-1);
    if (raiz && ultima.length > 5) ultima = ultima.replace(/(?:as|os|es|a|o)$/, "");
    palabras[palabras.length - 1] = ultima;
    t = palabras.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(" ");
    const corto = normalizar(termino).replace(/ /g, "").length <= 4;
    re = new RegExp(`(?:^| )${t}${corto ? "(?= |$)" : ""}`);
  }
  cacheTerminos.set(clave, re);
  return re;
}

/** ¿Aparece el término en un texto YA normalizado? */
export function contieneTermino(textoNormalizado, termino, opciones) {
  const re = compilarTermino(termino, opciones);
  return re ? re.test(textoNormalizado) : false;
}

/** Objeto del anuncio: lo que va tras «por la que / por el que / referente
 * a…». En los títulos oficiales lo anterior es el órgano que firma, que no
 * dice nada de la plaza. Si no hay conector, el título entero. Cubre también
 * gallego («pola que») y catalán («per la qual»). */
export function objetoDelTitulo(titulo) {
  const t = normalizar(titulo);
  const m = /\b(?:por (?:la|el) que|pola que|polo que|per la qual|per la que|pel qual|referente a|relativa? a|sobre)\b/.exec(t);
  if (m && m.index > 0 && m.index < t.length - 15) return t.slice(m.index);
  return t;
}

// ─── Tipo de anuncio ────────────────────────────────────────────────────────

const RE_CORRECCION = /^(?:correccion|correccio|anuncio de correccion|correccion de errores)|correccion de (?:errores|erratas|errores materiales)|correccio d ?errades|se corrigen (?:los )?errores|corrigen (?:los )?errores|correccion de erros/;
const RE_LISTA = new RegExp(
  [
    "admitid[oa]s", "excluid[oa]s", "admeses", "admitidas e excluidas",
    "relacion (?:definitiva |provisional )?de (?:personas )?aprobad", "relacion de aprobados", "relacion (?:definitiva |provisional )?de (?:personas |aspirantes )?(?:que han superado|seleccionad)",
    "lista(?:s|do)? (?:provisional|definitiv)", "aprobacion de (?:las )?listas", "notas de corte", "puntuacion(?:es)? (?:minima|final|definitiva|provisional|obtenida)",
    "calificaciones", "aspirantes (?:que han )?(?:superado|aprobado)", "personas (?:que han )?(?:superado|aprobado)", "declaradas? aptas?", "aptos y no aptos", "aptas y no aptas",
    "fecha(?:s)?,? (?:hora |lugar )?(?:y lugar )?de (?:celebracion|realizacion|examen)", "sedes de examen", "orden de actuacion",
  ].join("|")
);
const RE_RESOLUCION = new RegExp(
  [
    "nombra(?:n|miento)?s? (?:los |las |el |la )?(?:tribunal|organo|comision|funcionari|personal)", "tribunal(?:es)? calificador", "organo tecnico de seleccion", "designa (?:el|la|los) ",
    "se nombra", "nombramiento", "nomenamento", "se adjudica", "adjudican", "adjudicacion", "se resuelve", "resuelve (?:la|el) (?:convocatoria|concurso|proceso)", "pola que se resolve", "per la qual es resol",
    "declara desiert", "contratacion (?:laboral )?de la persona", "prorroga (?:el|del) plazo", "toma de posesion", "se modifica", "modifica (?:la|el) (?:orden|resolucion|composicion)", "cese", "jubilacion", "se deja sin efecto", "desistimiento",
  ].join("|")
);
const RE_OEP = /oferta (?:de )?(?:empleo|emprego|ocupacio) public|oferta publica de (?:empleo|emprego|ocupacio)/;
const RE_PROVISION = /libre designacion|lliure designacio|concurso (?:general |especifico |unitario )?de (?:traslados|meritos)|concurs (?:general |especific )?de (?:trasllats|merits)|concurso especifico|concurso xeral|provision de (?:los |las |un |una |dos |tres |\d+ )?(?:puestos?|postos?|llocs?)|provision definitiva de|proveer (?:el |un |los )?puestos? de trabajo|comision de servicios|cobertura de puestos|provisio de llocs|redistribucion de efectivos|movilidad (?:interna|interadministrativa)/;
const RE_CONVOCATORIA = new RegExp(
  [
    "se convoca", "convoca[n ]", "convocan", "convoca$", "convocatoria (?:para|de|del|publica|proceso|unificada|extraordinaria)", "convocatoria", "bases (?:especificas |generales |reguladoras )?(?:de la convocatoria|que han de regir|para (?:la )?(?:seleccion|provision|cobertura))",
    "aproba(?:n|cion de) (?:las )?bases", "pruebas selectivas", "proves selectives", "probas selectivas", "procesos? selectiv", "proces selectiu", "procedimientos? selectiv", "proceso de seleccion", "procediment de seleccio",
    "bolsa (?:de trabajo|de empleo)", "(?:una|la|nueva) bolsa d", "bases para (?:una|la|el|cubrir|la creacion)", "borsa de treball", "bolsa de traballo", "concurso oposicion", "oposicion libre", "turno libre", "acceso libre", "promocion interna", "ingreso (?:por el sistema|en (?:el|la) (?:cuerpo|escala))",
    "concurso (?:de acceso|publico)", "plazas? (?:de|vacantes)", "places? de", "praza", "contratacion (?:temporal|laboral)", "oferta publica de (?:una|\\d+|diferentes|varias) plaza",
  ].join("|")
);

/** Tipo de anuncio a partir del título (y de la fuente: CIDO y EPSO solo
 * publican procesos abiertos, así que por defecto son convocatorias).
 *   correccion · lista · resolucion · provision · convocatoria · oep · otro */
export function clasificarTipo(titulo, fuente) {
  const t = normalizar(titulo);
  if (RE_CORRECCION.test(t)) return "correccion";
  if (RE_LISTA.test(t)) return "lista";
  if (RE_RESOLUCION.test(t)) return "resolucion";
  if (RE_OEP.test(t) && !/se convoca|convocatoria/.test(t)) return "oep";
  if (RE_PROVISION.test(t)) return "provision";
  if (RE_CONVOCATORIA.test(t)) return "convocatoria";
  if (fuente === "cido" || fuente === "epso") return "convocatoria";
  if (/^(?:resolucion|orden|acuerdo|decreto|edicto|anuncio|resolucio|ordre|edicte|anunci)\b/.test(t)) return "resolucion";
  return "otro";
}

// ─── Temáticas ───────────────────────────────────────────────────────────────
// terminos: se buscan en el OBJETO del título y en el resumen extraído.
// organismos: pista débil en el organismo; solo cuenta si el objeto no
//   encaja en ninguna otra temática.
// excluir: si aparece, la temática no se asigna aunque case un término.

export const TEMATICAS = [
  {
    id: "tic",
    nombre: "Informática · TIC",
    terminos: [
      "informatic", "tic", "stic", "tecnologias de la informacion", "tecnologia de la informacion", "tecnoloxias da informacion", "tecnologies de la informacio",
      "sistemas de informacion", "sistemes d informacio", "sistemas informaticos", "sistemas y tecnologias",
      "ciberseguridad", "ciberseguretat", "ciberseguridade", "seguridad informatica", "seguridad de la informacion",
      "ciencia de datos", "ciencia de dades", "cientific de dades", "cientifico de datos", "analista de datos", "ingeniero de datos", "ingenieria de datos", "big data", "bases de datos", "base de datos",
      "inteligencia artificial", "aprendizaje automatico", "machine learning",
      "programador", "programacion", "programacio", "analista programador", "desarrollador", "desenvolupador", "desarrollo de aplicaciones", "desarrollo de software", "software",
      "operaciones en redes", "administrador de redes", "administracion de redes", "redes y sistemas", "redes informaticas", "tecnico de sistemas", "tecnica de sistemas", "tecnico de redes",
      "telecomunicacion", "telecomunicacio", "telecomunicacions", "teleco",
      "transformacion digital", "administracion electronica", "administracion digital", "administracio digital", "digitalizacion", "microinformatic", "devops", "cloud",
      // v2.6.0: cuerpos, escalas y puestos de informática y teleco que antes
      // se perdían (o salían solo como «Ingeniería»)
      "gestion de sistemas", "sistemas e informatica", "sistemas y comunicaciones", "redes y comunicaciones", "sistemas y tecnologia", "infraestructuras tecnologicas", "tecnologia informatica",
      "tecnologias de informacion", "proceso de datos", "procesos de datos", "tratamiento de la informacion",
      "analista", "analistes", "administrador de sistemas", "administradora de sistemas", "administradores de sistemas", "administrador de bases de datos", "administrador de sistemes",
      "operador de ordenador", "operadores de ordenador", "operador de sistemas", "operador de consola", "operador informatic",
      "ingeniero de sistemas", "ingeniera de sistemas", "ingenieros de sistemas", "ingenieria de sistemas", "ingeniero de software", "ingeniera de software", "ingenieria del software", "ingenieria de software",
      "ingeniero de redes", "ingenieria de redes", "enginyer de sistemes", "enginyeria de sistemes",
      "telecomunicac", "telekomunikazio", "radiocomunicac", "radiocomunicacio", "telematic", "telematica", "comunicaciones electronicas", "informatik", "informatika",
      "ciberdefensa", "ciberseg", "cyber", "cibernetic", "seguridad tic", "seguridad de las tecnologias",
      "desarrollo web", "desarrollador web", "programador web", "tecnico web", "frontend", "front end", "backend", "back end", "full stack", "fullstack",
      "tecnico de soporte", "tecnica de soporte", "soporte a usuarios", "soporte tecnico informatic", "helpdesk", "help desk", "centro de atencion a usuarios", "cau",
      "data scien", "data analy", "data engineer", "software engineer", "ict", "information technology", "information and communication", "information systems", "it security", "digital transformation",
    ],
    organismos: [
      "agencia de ciberseguridad", "agencia de ciberseguretat", "administracion digital", "tecnologias de la informacion", "centre de telecomunicacions", "istec", "amtega", "ejie", "agencia digital",
    ],
    excluir: ["tecnico de sistemas de climatizacion", "sistemas de riego", "analista de laboratorio", "analista clinic", "analistas clinic", "analista quimic", "analisis clinic", "redes de abastecimiento", "redes de saneamiento", "redes de agua", "redes de distribucion", "redes electricas", "redes de riego", "redes de gas", "redes de alcantarillado"],
  },
  {
    id: "laboral",
    nombre: "Personal laboral",
    terminos: ["personal laboral", "laboral fijo", "laboral fija", "laboral temporal", "contrato laboral", "contratacion laboral", "convenio colectivo", "personal laboral fix", "laboral indefinid"],
    organismos: [],
  },
  {
    id: "sanidad",
    nombre: "Sanidad",
    terminos: [
      "sanitari", "enfermer", "infermer", "medic", "facultativo especialista", "facultatiu", "farmac", "psicolog", "veterinari", "fisioterap", "matron", "odontolog",
      "auxiliar de enfermeria", "tecnico en cuidados", "tcae", "celador", "terapeuta", "logoped", "radiodiagnost", "laboratorio clinico", "anatomia patologica", "pediatr", "cirugia", "anestesi",
      "salud publica", "atencion primaria", "estatutario", "ciencias de la salud", "ciencias da saude",
    ],
    organismos: ["servicio de salud", "servicio andaluz de salud", "servizo galego de saude", "osakidetza", "institut catala de la salut", "hospital", "organizacion sanitaria", "gestion sanitaria", "consorci sanitari", "atencion primaria"],
    excluir: ["gestion economica", "auxiliar administrativ"],
  },
  {
    id: "educacion",
    nombre: "Educación · Docencia",
    terminos: [
      "docen", "maestr", "mestres", "profesor", "profesorado", "professor", "professorat", "profesa", "educador", "educacion infantil", "educacion especial", "ensenanza", "ensenanzas",
      "inspector de educacion", "inspeccion educativa", "cuerpo de maestros", "catedratic", "ayudante doctor", "profesor contratado", "escuela oficial de idiomas", "conservatorio", "formacion profesional",
    ],
    organismos: ["consejeria de educacion", "departament d educacio", "conselleria de educacion", "direccion general de personal docente"],
    excluir: ["personal de administracion y servicios", "personal tecnico de gestion", "escala de tecnicos de gestion", "escala administrativa", "escala auxiliar"],
  },
  {
    id: "defensa",
    nombre: "Defensa · Militares",
    terminos: ["militar", "fuerzas armadas", "ejercito", "armada", "arsenal", "intendencia", "tropa y marineria", "oficial de las fuerzas armadas", "guardia civil", "cuerpos de ingenieros"],
    organismos: ["ministerio de defensa"],
  },
  {
    id: "ingenieria",
    nombre: "Ingeniería · Obra",
    terminos: ["ingenier", "enginyer", "enxeneir", "obra civil", "obras publicas", "obra publica", "arquitect", "aparejador", "delineant", "delineacion", "topograf", "caminos canales y puertos", "agronom", "montes"],
    organismos: [],
    excluir: [
      "ingeniero informatic", "ingeniera informatic", "ingeniero a informatic", "ingenieria informatic", "ingeniero en informatic", "ingeniera en informatic", "ingeniero a en informatic",
      "ingeniero de telecomunicacion", "ingeniero a de telecomunicacion", "ingenieria de telecomunicacion", "ingeniero de datos", "ingenieria de datos", "enginyer informatic", "enginyeria informatica",
    ],
  },
  {
    id: "administrativo",
    nombre: "Administración · Gestión",
    terminos: [
      "administrativ", "auxiliar administrativ", "cuerpo de gestion", "escala de gestion", "tecnicos de gestion", "tecnico de gestion", "tecnica de gestion", "cuerpo general", "cuerpo superior de administradores",
      "administracion general", "administracio general", "tecnico de administracion", "subalterno", "ordenanza", "conserje", "ayudante de archivos", "archivero", "bibliotec", "gestion administrativa", "secretaria intervencion", "habilitacion nacional", "interventor", "tesorer",
    ],
    organismos: [],
    excluir: ["gestion procesal", "tramitacion procesal", "cuerpo general de la policia", "cuerpo general de policia", "gestion de sistemas", "sistemas e informatica"],
  },
  {
    id: "justicia",
    nombre: "Justicia",
    terminos: ["judicial", "xudicial", "carrera judicial", "carrera fiscal", "auxilio judicial", "auxilio xudicial", "tramitacion procesal", "gestion procesal", "letrado de la administracion de justicia", "abogado del estado", "abogacia del estado", "notari", "registrador", "medico forense", "forense", "fiscal"],
    organismos: ["administracion de justicia", "consejo general del poder judicial"],
    excluir: ["inspeccion fiscal", "gestion fiscal", "agencia tributaria", "fiscalidad"],
  },
  {
    id: "policia",
    nombre: "Policía · Seguridad",
    terminos: ["policia", "policias", "polic", "agente de la policia", "guardia civil", "mossos", "ertzaintza", "escolta", "seguridad ciudadana", "vigilante", "agent de policia", "escala basica"],
    organismos: ["direccion general de la policia", "direccion general de seguridad"],
    excluir: ["policlinic", "policia sanitaria"],
  },
  {
    id: "bomberos",
    nombre: "Bomberos · Emergencias",
    terminos: ["bomber", "extincion de incendios", "prevencion y extincion", "emergencia", "emerxencia", "proteccion civil", "salvamento", "socorrista", "agente forestal", "agente medioambiental"],
    organismos: ["consorcio de extincion de incendios", "consorcio provincial contra incendios", "contra incendios", "agencia de emergencias"],
  },
];

export const IDS_TEMATICAS = TEMATICAS.map((t) => t.id);

export function tematicaPorId(id) {
  return TEMATICAS.find((t) => t.id === id) ?? null;
}

function casaAlguno(texto, terminos) {
  return (terminos ?? []).some((k) => contieneTermino(texto, k, { raiz: false }));
}

// ─── Ingeniería sin especialidad: posible TIC ───────────────────────────────
// Muchas plazas salen como «Ingeniero/a Técnico/a», «Ingeniero/a Superior» o
// «Técnico/a de Ingeniería» sin decir la rama, y suelen admitir Ingeniería
// Informática o de Telecomunicación. Eduardo prefiere un aviso de más a
// perder una: si hay ingeniería y NINGUNA especialidad claramente ajena a la
// informática y las telecomunicaciones, se marca también como «tic».

const INGENIERO = ["ingenier", "enginyer", "enxeneir", "engineer", "ingeniari"];
const ESPECIALIDADES_NO_TIC = [
  "caminos", "canales", "obras publicas", "obra publica", "obra civil", "civil", "agronom", "agricol", "agricola", "agroaliment", "agroforestal", "alimentari", "montes", "forestal", "forest",
  "industrial", "industriales", "minas", "minero", "minera", "naval", "navales", "aeronautic", "aeroespacial", "quimic", "mecanic", "electricidad", "electrica", "electricista", "energetic", "energia",
  "edificacion", "geodes", "cartograf", "topograf", "geomatic", "hidraul", "puertos", "medio ambiente", "ambiental", "materiales", "textil", "biomedic", "sanitari", "de procesos", "organizacion industrial",
  "agronomos", "agricolas", "camins", "agronoms", "forestals", "industrials", "obres publiques", "mecanica", "quimica", "seguridad y salud", "prevencion de riesgos",
];

/** ¿Pide ingeniería sin especialidad (o con una que puede ser TIC)?
 * objeto: texto ya normalizado. */
export function ingenieriaSinEspecialidad(objeto) {
  return casaAlguno(objeto, INGENIERO) && !casaAlguno(objeto, ESPECIALIDADES_NO_TIC);
}

/** ¿El «tic» de este anuncio sale solo de la regla de ingeniería sin
 * especialidad? (para avisar «posible TIC» en vez de afirmarlo) */
export function ticDudoso(item) {
  const objeto = `${objetoDelTitulo(item.titulo ?? "")} ${normalizar(item.resumen ?? "")}`.trim();
  const tic = TEMATICAS[0];
  return !(casaAlguno(objeto, tic.terminos) && !casaAlguno(objeto, tic.excluir)) && ingenieriaSinEspecialidad(objeto);
}

/** Temáticas de un anuncio. Devuelve una lista de ids (vacía si ninguna).
 * item: { titulo, departamento | organismo, resumen? } */
export function tematicasDe(item) {
  const objeto = `${objetoDelTitulo(item.titulo ?? "")} ${normalizar(item.resumen ?? "")}`.trim();
  const organismo = normalizar(item.departamento ?? item.organismo ?? "");
  const porObjeto = TEMATICAS.filter((t) => casaAlguno(objeto, t.terminos) && !casaAlguno(objeto, t.excluir)).map((t) => t.id);
  if (!porObjeto.includes("tic") && ingenieriaSinEspecialidad(objeto)) porObjeto.unshift("tic");
  if (porObjeto.length > 0) return porObjeto;
  // Sin pistas en el objeto: el organismo (o el título completo, que lo
  // incluye) como pista débil — p. ej. «Consorcio contra Incendios…, referente
  // a la convocatoria para proveer una plaza».
  const tituloCompleto = normalizar(item.titulo ?? "");
  return TEMATICAS.filter((t) => casaAlguno(`${organismo} ${tituloCompleto}`, t.organismos) && !casaAlguno(objeto, t.excluir)).map((t) => t.id);
}

/** Serializa la lista para la columna de la BD: «,tic,laboral,» (permite
 * filtrar con LIKE '%,tic,%' sin funciones a medida). */
export function serializarTematicas(lista) {
  const limpia = [...new Set((lista ?? []).filter((x) => IDS_TEMATICAS.includes(x)))];
  return limpia.length ? `,${limpia.join(",")},` : "";
}

export function parsearTematicas(valor) {
  if (Array.isArray(valor)) return valor.filter((x) => IDS_TEMATICAS.includes(x));
  return String(valor ?? "").split(",").map((x) => x.trim()).filter((x) => IDS_TEMATICAS.includes(x));
}

/** Versión del clasificador: al cambiar, el arranque reclasifica la BD. */
export const VERSION_CLASIFICADOR = 3;
