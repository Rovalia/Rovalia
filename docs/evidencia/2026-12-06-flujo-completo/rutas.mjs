// Pide rutas reales al RPC `ruta` (grafo de veredas de Providencia + Las Condes en Supabase) y guarda el resultado.
import { writeFileSync } from "node:fs";
const URL = "https://kfysmokfvcqryupexher.supabase.co", K = "sb_publishable_o6QiWer6IxVhgxqA6NgLEQ_TzC8iZ3E";
const casos = [
  ["udd_paradero_a_biblioteca", [-33.3899898, -70.5001639], [-33.3919349, -70.5016494]],
  ["udd_biblioteca_a_salcobrand", [-33.3919349, -70.5016494], [-33.3901424, -70.498335]],
  ["providencia_metro_pedro_de_valdivia_a_costanera_center", [-33.42540, -70.61400], [-33.41760, -70.60650]],
  ["providencia_a_las_condes_metro_tobalaba_a_metro_escuela_militar", [-33.41810, -70.60150], [-33.41390, -70.58370]],
  ["las_condes_metro_manquehue_a_udd", [-33.40850, -70.56750], [-33.3919349, -70.5016494]],
];
const out = [];
for (const [nombre, o, d] of casos) for (const perfil of ["normal", "silla", "mayor", "neuro"]) {
  const t0 = performance.now();
  const r = await fetch(`${URL}/rest/v1/rpc/ruta`, { method: "POST", headers: { apikey: K, Authorization: `Bearer ${K}`, "Content-Type": "application/json" },
    body: JSON.stringify({ o_lat: o[0], o_lon: o[1], d_lat: d[0], d_lon: d[1], perfil }) });
  const j = await r.json(); const ms = Math.round(performance.now() - t0);
  const feats = j?.geojson?.features ?? [];
  const resumen = { nombre, perfil, http: r.status, ms, error: j?.error ?? null, tramos: feats.length,
    largo_m: j?.largo_m ?? j?.geojson?.properties?.largo_m ?? feats.reduce((s, f) => s + (f.properties?.largo_m ?? 0), 0),
    claves: Object.keys(j ?? {}) };
  console.log(JSON.stringify(resumen));
  out.push({ ...resumen, respuesta: j });
}
writeFileSync("rutas.json", JSON.stringify(out, null, 1));
