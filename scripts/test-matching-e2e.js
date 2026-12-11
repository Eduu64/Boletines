/* Prueba E2E del matching: títulos reales simulados contra las 5 alertas semilla (incluida PERSONAL LABORAL y la TIC/A1-A2) */

// v2.5.0: usa el motor REAL (servidor/matching.mjs), no una réplica.
const { itemCoincide } = await import('../servidor/matching.mjs');

const alertas = [
  { nombre: 'Defensa · Centros docentes militares (Cuerpos de Ingenieros)', kws: ['centros docentes militares', 'Cuerpos de Ingenieros', '452/38202/2026', '45238202', 'ingreso directo y promoción'] },
  { nombre: 'Armada · Ingenieros Técnicos de Arsenales', kws: ['Arsenales de la Armada', 'Ingenieros Técnicos de Arsenales', 'Cuerpo de Ingenieros Técnicos de Arsenales', 'Cuerpo Ingenieros Técnicos de Arsenales de la Armada'] },
  { nombre: 'Ayuntamiento de Madrid · Técnico/a Superior TIC', kws: ['Tecnologías de la Información y la Comunicación', 'Superior TIC', 'Técnico/a Superior TIC', 'Ayuntamiento de Madrid'] },
  { nombre: 'Empleo público · Personal laboral e Ingeniería de obra', kws: ['personal laboral', 'ingeniero de obras', 'ingeniero de obra', 'ingeniero técnico de obras públicas', 'ingeniero técnico de obras públicas e instalaciones', 'ingeniería de obra', 'obra civil', 'ingeniero de caminos'] },
  { nombre: 'Informática · TIC (temática)', kws: [], tematicas: ['tic'] },
];

// Los 3 títulos reales tal como aparecerían en el BOE/BOCM
const titulos = [
  {
    etiqueta: 'BOE · Defensa (452/38202/2026)',
    texto: 'Resolución 452/38202/2026, de 15 de abril, de la Subsecretaría, por la que se convocan procesos de selección para ingreso en los centros docentes militares de formación, mediante las formas de ingreso directo y promoción, para la incorporación como militar de carrera o la adscripción como militar de complemento a las escalas de oficiales y escalas técnicas de los Cuerpos de Ingenieros',
  },
  {
    etiqueta: 'BOE · Armada (Arsenales)',
    texto: 'Resolución de la Subsecretaría por la que se convoca el proceso de selección para el ingreso en el Cuerpo Ingenieros Técnicos de Arsenales de la Armada',
  },
  {
    etiqueta: 'BOCM · Ayuntamiento de Madrid (TIC)',
    texto: 'Resolución de la Dirección General de Recursos Humanos por la que se convoca el proceso de selección para el acceso a la condición de personal laboral fijo en la categoría de Técnico/a Superior TIC, Tecnologías de la Información y la Comunicación del Ayuntamiento de Madrid',
  },
  {
    etiqueta: 'BOE · Ayuntamiento de Madrid (personal laboral, Ingeniero Técnico OP e Instalaciones)',
    texto: 'Resolución de 29 de octubre de 2026, del Ayuntamiento de Madrid, por la que se convoca proceso selectivo para el acceso a la condición de personal laboral fijo, en la categoría de Ingeniero Técnico de Obras Públicas e Instalaciones, turno libre',
  },
  {
    etiqueta: 'BOE · ADIF (personal laboral temporal, Ingeniero de Obra Civil)',
    texto: 'Resolución de 29 de octubre de 2026, de la entidad pública empresarial ADIF, por la que se convoca proceso selectivo para la contratación de personal laboral temporal, puesto de Ingeniero/a de Obra Civil en la Dirección de Construcción e Ingeniería de Infraestructuras',
  },
  {
    etiqueta: 'BOCM · Ayuntamiento (Ofertas de empleo, personal laboral)',
    texto: '– Móstoles. Ofertas de empleo. Bases para la selección de personal laboral fijo, categoría Ingeniero Técnico de Obras Públicas e Instalaciones, del Ayuntamiento de Móstoles',
  },
  {
    etiqueta: 'BOCYL · Bolsa de empleo temporal (personal laboral)',
    texto: 'ORDEN PRE/1108/2026, de 23 de octubre, por la que se convoca la constitución de la bolsa de empleo temporal del personal laboral del Cuerpo de Ayudantes Facultativos (Inspectores de Campo) de la Administración de la Comunidad de Castilla y León',
  },
  {
    etiqueta: 'BOE · Cuerpo de Gestión de Sistemas y Tecnologías de la Información (A1)',
    texto: 'Orden HAC/876/2026, de 12 de octubre, por la que se convoca proceso selectivo para ingreso, por el sistema general de acceso libre, en el Cuerpo de Gestión de Sistemas y Tecnologías de la Información de la Administración del Estado (Grupo A1)',
  },
  {
    etiqueta: 'EPSO · Ciberseguridad (AD 5)',
    texto: 'Ciberseguridad (EPSO/AD/430/26 - 2)',
  },
  {
    etiqueta: 'BOCM · Técnico/a Superior TIC (grupo A2)',
    texto: 'Bases para la selección de personal funcionario de carrera, escala técnica, plaza de Técnico/a Superior TIC (Grupo A2) del Ayuntamiento de Getafe',
  },
  {
    etiqueta: 'BOE · Política y prácticas (A1) — «tic» NO es «política» ni «prácticas»',
    espera: 'ninguna',
    texto: 'Resolución de 3 de noviembre de 2026, de la Universidad de Granada, por la que se convoca proceso selectivo para ingreso en la Escala de Técnicos de Ciencias Políticas, grupo A1, con prácticas en estadística',
  },
  {
    etiqueta: 'BOE · Corrección de errores (actividad administrativa, C1) — NO debe coincidir con ninguna alerta',
    espera: 'ninguna',
    texto: 'Corrección de errores de la Resolución de 15 de octubre de 2026, de la Universidad de Alicante, por la que se convoca concurso de méritos para la provisión de puestos de trabajo de Actividad Administrativa (Subgrupo C1)',
  },
];

const { clasificarTipo } = await import('../servidor/clasificador.mjs');
let fallos = 0;
for (const t of titulos) {
  const texto = t.texto;
  const fuente = t.etiqueta.startsWith('EPSO') ? 'epso' : 'boe';
  const item = { titulo: t.texto, departamento: '', tipo: clasificarTipo(t.texto, fuente), fuente };
  const coincidencias = [];
  for (const a of alertas) {
    const alerta = { keywords: a.kws.join(', '), modoKeywords: 'cualquiera', soloConvocatorias: true, ambito: 'todos', tematicas: a.tematicas ?? [] };
    if (itemCoincide(alerta, item)) coincidencias.push(a.nombre);
  }
  if (t.espera === 'ninguna') {
    if (coincidencias.length > 0) fallos++;
  } else if (coincidencias.length === 0) fallos++;
  console.log(`\n▶ ${t.etiqueta}`);
  console.log('  Título:', texto.slice(0, 90) + '…', `[${item.tipo}]`);
  coincidencias.forEach(c => console.log('  ✓ MATCH:', c));
  if (t.espera === 'ninguna') console.log(coincidencias.length === 0 ? '  ✓ SIN MATCH (correcto)' : '  ✗ ¡COINCIDIÓ Y NO DEBÍA!');
  else if (coincidencias.length === 0) console.log('  ✗ SIN MATCH');
}
console.log(fallos === 0 ? '\n== RESULTADO: los 12 títulos coinciden (o no, según lo esperado) ✓' : `\n== RESULTADO: ${fallos} título(s) mal evaluado(s) ✗`);
process.exit(fallos === 0 ? 0 : 1);
