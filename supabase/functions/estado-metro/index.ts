// Job estado-metro (cada 5 min, pg_cron + pg_net): lee el estado de la red y las fichas de las
// estaciones del área en metro.cl y hace upsert en estado_metro. Lo que no se pudo leer no se escribe.
// La lógica está en manejar.ts (testeada con node --test); aquí solo se inyectan las dependencias reales.
import { manejar } from "./manejar.ts";

const deps = {
  fetch,
  env: {
    SUPABASE_URL: Deno.env.get("SUPABASE_URL")!,
    SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  },
  ahora: () => new Date(),
};

Deno.serve((req) => manejar(req, deps));
