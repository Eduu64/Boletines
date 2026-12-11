// Chivi, la mascota de Boletines: una paloma mensajera dibujada en SVG.
// Sin recursos externos ni estilos en línea (la CSP los bloquea): solo
// atributos de presentación SVG y clases que anima estilo.css.
// Uso: <svg class="chivi" data-chivi="cara prop [vuela]" viewBox="0 0 250 190">.

"use strict";

window.Chivi = (() => {
  const K = "#182630", B = "#cddbe1", BD = "#9fb8c3", OC = "#e3a43c", N = "#7f8fc4";

  const ojos = (px, py) =>
    `<ellipse cx="168" cy="64" rx="9.5" ry="10.5" fill="#fff" stroke="${K}" stroke-width="3"/><ellipse cx="146" cy="66" rx="7" ry="9" fill="#fff" stroke="${K}" stroke-width="3"/><circle cx="${168 + px}" cy="${65 + py}" r="4.8" fill="${K}"/><circle cx="${147 + px}" cy="${67 + py}" r="3.8" fill="${K}"/><circle cx="${166 + px}" cy="${62 + py}" r="1.6" fill="#fff"/>`;
  const rubor = `<ellipse cx="176" cy="84" rx="7" ry="4" fill="#f2a7a0" opacity=".75"/>`;

  const caras = {
    feliz: `<g class="chivi-parpadeo">${ojos(2, 1)}</g>${rubor}`,
    lee: `${ojos(2, 4)}<path d="M157 56q11-5 21 0v6h-21zM139 58q7-4 14 0v5h-14z" fill="${B}"/><path d="M157 61q11-4 21 0M139 62q7-3 14 0" fill="none" stroke="${K}" stroke-width="3" stroke-linecap="round"/>${rubor}`,
    dormida: `<path d="M160 66q8 6 16 0M140 68q6 5 12 0" fill="none" stroke="${K}" stroke-width="3.5" stroke-linecap="round"/>${rubor}`,
    mareo: `<path d="M168 64m-2 0a2 2 0 1 1 4 0a5 5 0 1 1-8-1a8 8 0 1 1 12 7" fill="#fff" stroke="${K}" stroke-width="2.6" stroke-linecap="round"/><path d="M146 66m-1.5 0a1.5 1.5 0 1 1 3 0a4 4 0 1 1-6-1a6 6 0 1 1 9 5" fill="#fff" stroke="${K}" stroke-width="2.4" stroke-linecap="round"/><g class="chivi-gira"><path d="M126 28l3 6 6 1-5 4 1 6-5-3-6 3 1-6-4-4 6-1z" fill="${OC}" stroke="${K}" stroke-width="2"/><path d="M178 22l2 4 4 .6-3 3 .7 4-3.7-2-3.6 2 .7-4-3-3 4-.6z" fill="${OC}" stroke="${K}" stroke-width="2"/></g>`,
  };

  const carta = `<g transform="translate(194 64) rotate(12)"><rect width="38" height="26" rx="3" fill="#fff" stroke="${K}" stroke-width="3.5"/><path d="M2 3l17 12 17-12" fill="none" stroke="${K}" stroke-width="3" stroke-linejoin="round"/><circle cx="19" cy="15" r="4" fill="${OC}" stroke="${K}" stroke-width="2"/></g>`;
  const extras = {
    lupa: `<g class="chivi-busca"><circle cx="168" cy="65" r="17" fill="#fff" fill-opacity=".3" stroke="${K}" stroke-width="4.5"/><path d="M157 78l-12 16" stroke="${K}" stroke-width="7" stroke-linecap="round"/></g>`,
    zz: `<g class="chivi-zz" fill="none" stroke="${K}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M186 30h10l-10 11h10"/><path d="M202 14h7l-7 8h7"/></g>`,
  };

  function dibujo(cara = "feliz", prop = "", pose = "") {
    const vuela = pose === "vuela";
    const patas = vuela
      ? ""
      : `<path d="M104 146v18M128 148v16" stroke="${K}" stroke-width="5" stroke-linecap="round"/><ellipse cx="108" cy="166" rx="11" ry="5.5" fill="${OC}" stroke="${K}" stroke-width="3"/><ellipse cx="133" cy="165" rx="11" ry="5.5" fill="${OC}" stroke="${K}" stroke-width="3"/>`;
    const ala = vuela
      ? `<g class="chivi-aleteo"><path d="M86 100C70 70 78 34 108 16c10 26 18 56 24 82z" fill="${BD}" stroke="${K}" stroke-width="4" stroke-linejoin="round"/><path d="M98 86q0-24 8-44M110 92q2-20 4-36" fill="none" stroke="${K}" stroke-width="3" stroke-linecap="round" opacity=".45"/></g>`
      : `<path d="M80 98c20-16 52-12 66 8-10 24-42 32-64 22-10-8-10-22-2-30z" fill="${BD}" stroke="${K}" stroke-width="4" stroke-linejoin="round"/><path d="M94 112q14 6 30 4M98 122q12 4 24 2" fill="none" stroke="${K}" stroke-width="3" stroke-linecap="round" opacity=".45"/>`;
    return `<g class="${vuela ? "chivi-flota" : ""}">
<ellipse cx="116" cy="${vuela ? 182 : 174}" rx="${vuela ? 50 : 66}" ry="${vuela ? 5 : 7}" fill="${K}" opacity="${vuela ? 0.1 : 0.16}"/>${patas}
<path d="M66 112L24 96q-6 14 4 22q-10 8-2 18l44-8z" fill="${BD}" stroke="${K}" stroke-width="4" stroke-linejoin="round"/>
<ellipse cx="112" cy="116" rx="55" ry="40" fill="${B}" stroke="${K}" stroke-width="4.5"/>
<ellipse cx="132" cy="128" rx="28" ry="18" fill="#fff" opacity=".55"/>
<path d="M140 94L92 128" stroke="#a86f17" stroke-width="5" stroke-linecap="round"/>
<rect x="74" y="122" width="34" height="26" rx="6" fill="${OC}" stroke="${K}" stroke-width="3.5"/><path d="M74 130h34l-17 9z" fill="#c98a24" stroke="${K}" stroke-width="3" stroke-linejoin="round"/>
${ala}
<circle cx="158" cy="70" r="31" fill="${B}" stroke="${K}" stroke-width="4.5"/>
<path d="M150 42q2-12 13-9q-2 7-7 10" fill="${B}" stroke="${K}" stroke-width="3" stroke-linejoin="round"/>
<path d="M134 93q24 14 48-3" fill="none" stroke="${N}" stroke-width="8" stroke-linecap="round" opacity=".85"/>
${prop === "carta" ? carta : ""}
<path d="M186 66l20 7-20 9z" fill="${OC}" stroke="${K}" stroke-width="3.5" stroke-linejoin="round"/>
<ellipse cx="186" cy="64" rx="5" ry="3.5" fill="#fff" stroke="${K}" stroke-width="2.5"/>
${caras[cara] ?? caras.feliz}${extras[prop] ?? ""}</g>`;
  }

  /** Pinta (o repinta) un <svg data-chivi="cara prop pose">. */
  function poner(svg, valor) {
    if (!svg) return;
    if (valor) svg.dataset.chivi = valor;
    const [cara, prop, pose] = (svg.dataset.chivi ?? "").split(" ");
    const clave = `${cara}|${prop}|${pose}`;
    if (svg.dataset.pintado === clave) return;
    svg.dataset.pintado = clave;
    svg.innerHTML = dibujo(cara, prop, pose);
  }

  function pintar(raiz = document) {
    raiz.querySelectorAll("svg[data-chivi]").forEach((s) => poner(s));
  }

  // Dibujos por temática (mismos ids que servidor/clasificador.mjs).
  const P = "#22566b", W = "#fff";
  const S = `stroke="${K}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"`;
  const base = `<ellipse cx="60" cy="84" rx="40" ry="4" fill="${K}" opacity=".12"/>`;
  const temas = {
    tic: `<rect x="18" y="14" width="84" height="56" rx="7" fill="${W}" ${S}/><rect x="25" y="21" width="70" height="42" rx="3" fill="${P}"/><path d="M46 33l-9 9 9 9M74 33l9 9-9 9M65 30l-10 24" fill="none" stroke="${OC}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M50 70l-4 12h28l-4-12" fill="${W}" ${S}/>`,
    laboral: `<rect x="20" y="30" width="80" height="48" rx="8" fill="${OC}" ${S}/><path d="M46 30v-8a5 5 0 0 1 5-5h18a5 5 0 0 1 5 5v8" fill="none" ${S}/><path d="M20 50h80" ${S}/><rect x="52" y="44" width="16" height="12" rx="3" fill="${W}" ${S}/>`,
    ingenieria: `<path d="M22 64a38 34 0 0 1 76 0z" fill="${OC}" ${S}/><path d="M52 31h16v33H52z" fill="#f3c46e" ${S}/><rect x="14" y="62" width="92" height="12" rx="6" fill="${OC}" ${S}/>`,
    administrativo: `<path d="M16 26h30l6 7h52v43H16z" fill="${OC}" ${S}/><rect x="28" y="16" width="62" height="40" rx="3" fill="${W}" ${S}/><path d="M36 26h40M36 34h46" stroke="${K}" stroke-width="3" stroke-linecap="round" opacity=".45"/><path d="M16 40h88v36H16z" fill="#f0bb5c" ${S}/><circle cx="84" cy="58" r="9" fill="${P}" ${S}/>`,
    sanidad: `<rect x="18" y="26" width="84" height="52" rx="10" fill="${W}" ${S}/><path d="M46 26v-7a4 4 0 0 1 4-4h20a4 4 0 0 1 4 4v7" fill="none" ${S}/><path d="M53 36h14v10h10v14H67v10H53V60H43V46h10z" fill="${P}" ${S}/>`,
    educacion: `<path d="M14 66q23-8 46 2q23-10 46-2v12q-23-8-46 2q-23-10-46-2z" fill="${W}" ${S}/><path d="M60 68v12" ${S}/><path d="M60 14l44 16-44 16-44-16z" fill="${P}" ${S}/><path d="M38 38v14q22 12 44 0V38" fill="${P}" ${S}/><path d="M98 32v18" ${S}/><circle cx="98" cy="54" r="4" fill="${OC}" ${S}/>`,
    defensa: `<path d="M30 20h60v30c0 16-14 26-30 32-16-6-30-16-30-32z" fill="${P}" ${S}/><path d="M60 30l6 12 13 2-9 9 2 13-12-6-12 6 2-13-9-9 13-2z" fill="${W}" ${S}/>`,
    justicia: `<path d="M60 14v60M36 78h48M30 26h60" ${S} fill="none"/><path d="M30 26l-12 26h24zM90 26l-12 26h24z" fill="none" ${S}/><path d="M16 52a14 8 0 0 0 28 0zM76 52a14 8 0 0 0 28 0z" fill="${OC}" ${S}/><circle cx="60" cy="14" r="5" fill="${P}" ${S}/>`,
    policia: `<path d="M60 10l34 12v22c0 18-14 30-34 38-20-8-34-20-34-38V22z" fill="${P}" ${S}/><path d="M60 28l6 12 13 2-9 9 2 13-12-6-12 6 2-13-9-9 13-2z" fill="${OC}" ${S}/>`,
    bomberos: `<path d="M60 10c4 16 26 24 26 44a26 26 0 0 1-52 0c0-12 8-18 12-26 2 8 6 12 10 12-2-12 0-22 4-30z" fill="${OC}" ${S}/><path d="M60 50c2 8 12 10 12 20a12 12 0 0 1-24 0c0-6 4-10 6-14 2 4 4 6 6 6z" fill="#f6d79c" ${S}/>`,
    otro: `<rect x="30" y="12" width="60" height="70" rx="5" fill="${W}" ${S}/><path d="M40 28h40M40 38h40M40 48h28" stroke="${K}" stroke-width="3" stroke-linecap="round" opacity=".45"/><circle cx="74" cy="66" r="9" fill="${OC}" ${S}/>`,
  };
  const tema = (id) => `<svg viewBox="0 0 120 90" aria-hidden="true" focusable="false">${base}${temas[id] ?? temas.otro}</svg>`;

  /** Sobre pequeño de las alertas; con «llena» se mece y lleva lacre ocre. */
  const sobre = (llena) =>
    `<svg class="sobre" viewBox="0 0 64 48" aria-hidden="true" focusable="false"><g class="${llena ? "chivi-tilin" : ""}"><rect x="4" y="8" width="54" height="36" rx="5" fill="#fff" stroke="${K}" stroke-width="3.5"/><path d="M6 11l25 18 25-18" fill="none" stroke="${K}" stroke-width="3.5" stroke-linejoin="round"/><circle cx="31" cy="29" r="5.5" fill="${llena ? OC : "#cfd6d9"}" stroke="${K}" stroke-width="2.5"/></g></svg>`;

  // Aparición suave al hacer scroll (desactivada con «reducir movimiento»).
  const reducir = matchMedia("(prefers-reduced-motion: reduce)");
  const observador =
    !reducir.matches && "IntersectionObserver" in window
      ? new IntersectionObserver(
          (entradas) => entradas.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("visible"); observador.unobserve(e.target); } }),
          { rootMargin: "0px 0px -6% 0px", threshold: 0.08 }
        )
      : null;
  function revelar(raiz = document) {
    raiz.querySelectorAll(".aparece:not(.visible)").forEach((el) => (observador ? observador.observe(el) : el.classList.add("visible")));
  }
  document.documentElement.classList.add("con-js");
  document.addEventListener("visibilitychange", () => document.documentElement.classList.toggle("en-pausa", document.hidden));

  /** Carrusel nativo: botones, puntos y flechas del teclado. */
  function carrusel(pista, puntos, anterior, siguiente) {
    const elementos = () => [...pista.children].filter((x) => !x.classList.contains("cargando"));
    // Paradas reales del scroll: si caben varias tarjetas, las últimas comparten la
    // posición final. Hay un punto por parada, no por tarjeta, para que marque bien dónde estás.
    const paradas = () => {
      const lista = elementos();
      if (!lista.length) return [];
      const max = Math.max(0, pista.scrollWidth - pista.clientWidth), base = lista[0].offsetLeft, out = [];
      for (const el of lista) {
        const x = Math.min(max, el.offsetLeft - base);
        if (!out.length || x - out.at(-1) > 4) out.push(x);
      }
      if (max - out.at(-1) > 4) out.push(max);
      return out;
    };
    const actual = () => {
      const p = paradas(), x = pista.scrollLeft;
      return p.reduce((m, v, i) => (Math.abs(v - x) < Math.abs(p[m] - x) ? i : m), 0);
    };
    const ir = (i) => {
      const p = paradas();
      if (!p.length) return;
      pista.scrollTo({ left: p[Math.max(0, Math.min(p.length - 1, i))], behavior: reducir.matches ? "auto" : "smooth" });
    };
    const actualizar = () => {
      const p = paradas();
      if (puntos.childElementCount !== p.length) {
        puntos.innerHTML = p.map((_, i) => `<button type="button" aria-label="Ir a la posición ${i + 1} de ${p.length}"></button>`).join("");
      }
      const i = actual();
      [...puntos.children].forEach((b, j) => b.setAttribute("aria-current", String(j === i)));
      anterior.disabled = pista.scrollLeft < 4;
      siguiente.disabled = pista.scrollLeft + pista.clientWidth >= pista.scrollWidth - 4;
      puntos.hidden = p.length < 2;
    };
    anterior.addEventListener("click", () => ir(actual() - 1));
    siguiente.addEventListener("click", () => ir(actual() + 1));
    puntos.addEventListener("click", (ev) => {
      const b = ev.target.closest("button");
      if (b) ir([...puntos.children].indexOf(b));
    });
    pista.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowRight") { ev.preventDefault(); ir(actual() + 1); }
      if (ev.key === "ArrowLeft") { ev.preventDefault(); ir(actual() - 1); }
    });
    pista.addEventListener("scroll", actualizar, { passive: true });
    const vigia = new ResizeObserver(actualizar);
    vigia.observe(pista);
    return { actualizar, inicio: () => { pista.scrollLeft = 0; actualizar(); } };
  }

  pintar();
  return { pintar, poner, tema, sobre, revelar, carrusel };
})();
