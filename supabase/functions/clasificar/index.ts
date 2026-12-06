// Edge Function `clasificar`: la disparan pg_cron + pg_net (header x-cron-token).
// Incremental cada 15 min (lugares con comentarios nuevos); completo de noche ({"completo": true}).
// La lógica está en manejar.ts (testeada con node --test); aquí solo se inyectan las dependencias reales.
import { manejar } from "./manejar.ts";

const deps = {
  fetch,
  env: (nombre: string) => Deno.env.get(nombre),
  ahora: () => Date.now(),
};

Deno.serve((req) => manejar(req, deps));
