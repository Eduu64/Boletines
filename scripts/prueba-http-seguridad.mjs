// Prueba de las protecciones HTTP del panel (v2.4.0). Autónoma: arranca la app
// en un puerto libre con una base temporal, dos veces (sin y con ADMIN_TOKEN).
// Uso: node scripts/prueba-http-seguridad.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request, createServer } from "node:http";
import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "boletines-http-"));
let fallos = 0;
const ok = (nombre, cond, detalle = "") => {
  console.log(`${cond ? "✅" : "❌"} ${nombre}${detalle ? " — " + detalle : ""}`);
  if (!cond) fallos++;
};

// node:http permite fijar la cabecera Host a mano (fetch no).
function pedir(puerto, metodo, ruta, { cabeceras = {}, cuerpo } = {}) {
  return new Promise((resolver, rechazar) => {
    const req = request({ host: "127.0.0.1", port: puerto, method: metodo, path: ruta,
      headers: { host: `127.0.0.1:${puerto}`, ...(cuerpo ? { "content-type": "application/json" } : {}), ...cabeceras } }, (res) => {
      let datos = "";
      res.on("data", (d) => (datos += d));
      res.on("end", () => resolver({ status: res.statusCode, headers: res.headers, texto: datos }));
    });
    req.on("error", rechazar);
    if (cuerpo) req.write(JSON.stringify(cuerpo));
    req.end();
  });
}

async function conApp(puerto, env, fn) {
  const app = spawn("node", ["servidor/indice.mjs"], { cwd: RAIZ, stdio: "ignore",
    env: { ...process.env, DATABASE_URL: join(dir, `p${puerto}.db`), PORT: String(puerto), HOST: "127.0.0.1",
      ENABLE_SCHEDULER: "0", CORTAFUEGOS_SALIDA: "lista", ADMIN_TOKEN: "", HOSTS_PERMITIDOS: "", ...env } });
  try {
    for (let i = 0; i < 40; i++) {
      try { if ((await pedir(puerto, "GET", "/api/health")).status === 200) break; } catch {}
      await esperar(250);
    }
    await fn();
  } finally {
    app.kill("SIGTERM");
    await new Promise((r) => app.once("exit", r));
  }
}

// v2.5.0: receptor local que hace de webhook de Discord
const capturas = [];
const receptor = createServer((req, res) => {
  let d = "";
  req.on("data", (c) => (d += c));
  req.on("end", () => { capturas.push(d); res.writeHead(204); res.end(); });
});
await new Promise((r) => receptor.listen(3911, "127.0.0.1", r));

await conApp(3901, { PERMITIR_WEBHOOKS_LOCALES: "1" }, async () => {
  const p = 3901;
  const salud = JSON.parse((await pedir(p, "GET", "/api/health")).texto);
  ok("sin ADMIN_TOKEN el panel no pide clave", salud.requiereToken === false);
  ok("sin ADMIN_TOKEN se puede guardar desde la LAN", (await pedir(p, "PUT", "/api/ajustes", { cuerpo: { purgaDias: 90 } })).status === 200);
  ok("Host desconocido (DNS rebinding) → 421", (await pedir(p, "GET", "/api/estado", { cabeceras: { host: "evil.example.com" } })).status === 421);
  ok("Host desconocido no puede escribir", (await pedir(p, "PUT", "/api/ajustes", { cabeceras: { host: "evil.example.com", origin: "http://evil.example.com" }, cuerpo: { purgaDias: 1 } })).status === 421);
  ok("Host .lan aceptado", (await pedir(p, "GET", "/api/estado", { cabeceras: { host: "servidor.lan:3000" } })).status === 200);
  ok("Host sin punto aceptado (nombre de la LAN)", (await pedir(p, "GET", "/api/estado", { cabeceras: { host: "boletines:3000" } })).status === 200);
  ok("Host IPv6 aceptado", (await pedir(p, "GET", "/api/estado", { cabeceras: { host: "[::1]:3000" } })).status === 200);
  ok("Origin ajeno no puede escribir", (await pedir(p, "PUT", "/api/ajustes", { cabeceras: { origin: "http://otro.lan" }, cuerpo: {} })).status === 403);
  ok("sec-fetch-site cross-site bloquea", (await pedir(p, "PUT", "/api/ajustes", { cabeceras: { "sec-fetch-site": "cross-site" }, cuerpo: {} })).status === 403);
  ok("fecha de ingesta imposible → 400", (await pedir(p, "POST", "/api/ingesta", { cuerpo: { fecha: "2026-02-31" } })).status === 400);
  ok("nombre de alerta demasiado largo → 400", (await pedir(p, "POST", "/api/alertas", { cuerpo: { nombre: "x".repeat(500) } })).status === 400);
  const creada = await pedir(p, "POST", "/api/alertas", { cuerpo: { nombre: "=HYPERLINK(\"x\")", keywords: "a" } });
  ok("alerta normal se crea", creada.status === 201);
  const alertas = JSON.parse((await pedir(p, "GET", "/api/alertas")).texto).alertas;
  ok("listado de alertas con estadísticas agregadas", alertas.length > 0 && alertas.every((a) => typeof a.stats.totalNotificaciones === "number"));
  const csv = await pedir(p, "GET", "/api/convocatorias.csv");
  ok("exportación CSV", csv.status === 200 && /text\/csv/.test(csv.headers["content-type"]) && csv.texto.includes("fecha,boletin"));
  ok("CSV con filtros no válidos → 400", (await pedir(p, "GET", "/api/convocatorias.csv?desde=2026-99-99")).status === 400);

  // v2.5.0: webhook global de Discord (sin bot)
  const sinDestino = await pedir(p, "POST", "/api/discord/probar");
  ok("probar Discord sin destino → 400 que pide webhook", sinDestino.status === 400 && /webhook/i.test(sinDestino.texto));
  const guardado = await pedir(p, "PUT", "/api/ajustes", { cuerpo: { webhookPorDefecto: "http://127.0.0.1:3911/captura" } });
  const aj = JSON.parse(guardado.texto).ajustes ?? {};
  ok("webhook global guardado y enmascarado", guardado.status === 200 && aj.tieneWebhook === true && !String(aj.webhookPorDefecto).includes("3911"));
  const prueba = await pedir(p, "POST", "/api/discord/probar");
  ok("probar Discord usa el webhook global", prueba.status === 200 && JSON.parse(prueba.texto).ok === true && capturas.length === 1, prueba.texto);
  ok("webhook global no-Discord rechazado", (await pedir(p, "PUT", "/api/ajustes", { cuerpo: { webhookPorDefecto: "https://evil.com/api/webhooks/x" } })).status === 400);
  ok("temática desconocida en alerta → 400", (await pedir(p, "POST", "/api/alertas", { cuerpo: { nombre: "x", tematicas: ["marte"] } })).status === 400);
  const alertaTic = await pedir(p, "POST", "/api/alertas", { cuerpo: { nombre: "TIC", tematicas: ["tic"] } });
  ok("alerta con temática tic", alertaTic.status === 201 && JSON.stringify(JSON.parse(alertaTic.texto).alerta.tematicas) === '["tic"]');
});
receptor.close();

await conApp(3902, { ADMIN_TOKEN: "clave-de-prueba-123" }, async () => {
  const p = 3902;
  const salud = JSON.parse((await pedir(p, "GET", "/api/health")).texto);
  ok("con ADMIN_TOKEN el panel lo anuncia", salud.requiereToken === true);
  ok("con ADMIN_TOKEN, escritura sin clave → 401", (await pedir(p, "PUT", "/api/ajustes", { cuerpo: {} })).status === 401);
  ok("con ADMIN_TOKEN, clave errónea → 401", (await pedir(p, "PUT", "/api/ajustes", { cabeceras: { "x-admin-token": "mala" }, cuerpo: {} })).status === 401);
  ok("con ADMIN_TOKEN, clave correcta → 200", (await pedir(p, "PUT", "/api/ajustes", { cabeceras: { "x-admin-token": "clave-de-prueba-123" }, cuerpo: {} })).status === 200);
  ok("las lecturas no piden clave", (await pedir(p, "GET", "/api/estado")).status === 200);
});

rmSync(dir, { recursive: true, force: true });
console.log(fallos === 0 ? "\n== HTTP: todo pasa ✓" : `\n== HTTP: ${fallos} fallo(s) ✗`);
process.exitCode = fallos ? 1 : 0;
