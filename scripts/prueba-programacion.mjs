import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

test("Ingesta diaria de Madrid: hora, recuperación y registro persistente",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"boletines-reloj-"));
  process.env.DATABASE_URL=join(dir,"historial.db");
  process.env.ZONA_HORARIA="Europe/Madrid";
  const {bd,asegurarEsquema}=await import("../servidor/bd.mjs");
  try {
    asegurarEsquema();
    const {fechaPendiente}=await import("../servidor/scheduler.mjs");
    const pendiente=iso=>fechaPendiente(new Date(iso));
    assert.equal(pendiente("2026-11-28T07:59:59Z"),null);
    assert.equal(pendiente("2026-11-28T08:00:00Z"),"20261128");
    assert.equal(pendiente("2026-07-18T07:00:00Z"),"20260718");
    const registrar=bd.prepare("INSERT INTO IngestaLog (id,fechaBOE,fuente,estado,origen) VALUES (?,?,?,?,?)");
    registrar.run("fallo","20261128","boe","error","programado");
    assert.equal(pendiente("2026-11-28T12:00:00Z"),"20261128");
    registrar.run("manual","20261128","boe","sin_datos","manual");
    assert.equal(pendiente("2026-11-28T10:35:00Z"),null);
    assert.equal(pendiente("2026-11-28T22:59:00Z"),null);
    assert.equal(pendiente("2026-11-29T12:00:00Z"),"20261129");
  } finally {bd.close();rmSync(dir,{recursive:true,force:true});}
});
