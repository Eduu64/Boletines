// Receptor mock de webhooks de Discord para verificar el envío E2E.
import http from "node:http";


const recibidos = [];
const PUERTO = 3999;

const server = http.createServer((req, res) => {
  if (req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(recibidos));
    return;
  }
  let cuerpo = "";
  req.on("data", (c) => (cuerpo += c));
  req.on("end", () => {
    recibidos.push({ ts: new Date().toISOString(), path: req.url, body: JSON.parse(cuerpo || "{}") });
    res.writeHead(204);
    res.end();
  });
});

server.listen(PUERTO, "127.0.0.1", () => console.log(`mock webhook listo en 127.0.0.1:${PUERTO}`));
