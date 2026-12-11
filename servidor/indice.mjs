// OpoAlerta Docker v2.5.0 · punto de entrada
// Un solo proceso Node: servidor HTTP + programador + SQLite (node:sqlite).
// Sin React, sin Next.js, sin dependencias npm: node_modules no existe.

import { asegurarEsquema, bd } from "./bd.mjs";
import { sembrarAlertasIniciales } from "./semilla.mjs";
import { arrancarServidor } from "./api.mjs";
import { iniciarScheduler } from "./scheduler.mjs";


// 1) Esquema SQLite garantizado antes de servir peticiones
try {
  asegurarEsquema();
} catch (e) {
  console.error("[opoalerta] no se pudo preparar la base de datos:", e instanceof Error ? e.message : e);
  process.exit(1);
}

// 2) Servidor web (el panel y la API)
const servidor = arrancarServidor();

// Parada limpia (v2.4.0): con «docker stop» llega SIGTERM. Se deja de aceptar
// conexiones, se vuelca el WAL a la base y se cierra SQLite antes de salir,
// en vez de esperar 10 s a que Docker mate el proceso.
let parando = false;
function parar(senal) {
  if (parando) return;
  parando = true;
  console.log(`[opoalerta] ${senal} recibido: cerrando…`);
  const salir = () => {
    try {
      bd.exec("PRAGMA wal_checkpoint(TRUNCATE);");
      bd.close();
    } catch (e) {
      console.warn("[opoalerta] cierre de la base:", e instanceof Error ? e.message : e);
    }
    process.exit(0);
  };
  servidor.close(salir);
  servidor.closeIdleConnections?.();
  setTimeout(salir, 4000).unref();
}
process.on("SIGTERM", () => parar("SIGTERM"));
process.on("SIGINT", () => parar("SIGINT"));

// 3) Alertas precargadas (se crean solo si no existen)
try {
  sembrarAlertasIniciales();
} catch (e) {
  console.warn("[opoalerta] no se pudieron sembrar las alertas iniciales:", e instanceof Error ? e.message : e);
}

// 4) El programador solo se activa si ENABLE_SCHEDULER=1 (así el docker-compose
//    lo enciende y el entorno de desarrollo no consume recursos de más).
if (process.env.ENABLE_SCHEDULER === "1") {
  iniciarScheduler();
} else {
  console.log("[opoalerta] programador desactivado (ENABLE_SCHEDULER != 1); puedes ingestar a mano desde el panel");
}
