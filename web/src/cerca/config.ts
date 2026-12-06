// Dónde está el backend de Rovalia (Supabase). La clave publicable es pública por diseño:
// Supabase la pensó para ir en el navegador; los datos los protegen las RPC y la RLS.
// Se pueden cambiar con VITE_SUPABASE_URL y VITE_SUPABASE_KEY (por ejemplo, para un proyecto de pruebas).
export const URL_SUPABASE: string = import.meta.env.VITE_SUPABASE_URL ?? "https://kfysmokfvcqryupexher.supabase.co";
export const CLAVE_PUBLICABLE: string = import.meta.env.VITE_SUPABASE_KEY ?? "sb_publishable_o6QiWer6IxVhgxqA6NgLEQ_TzC8iZ3E";
