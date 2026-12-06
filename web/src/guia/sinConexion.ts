// Registro del service worker (web/offline/sw.js): la guía queda guardada en el celular.

export const LISTA_SIN_CONEXION = "Lista para usar sin conexión.";

type Contenedor = Pick<ServiceWorkerContainer, "controller" | "register" | "ready">;

/**
 * Registra el service worker. La primera vez, cuando terminó de guardar todo, avisa con `informar`
 * (desde ahí la guía abre sin internet). Si el navegador no tiene service workers o el registro
 * falla, la guía sigue funcionando con red, sin decir nada.
 */
export async function prepararSinConexion(
  url: string,
  informar: (texto: string) => void,
  contenedor: Contenedor | undefined = globalThis.navigator?.serviceWorker,
): Promise<void> {
  if (!contenedor) return;
  const primeraVez = !contenedor.controller;
  try {
    await contenedor.register(url);
  } catch {
    return;
  }
  if (!primeraVez) return;
  await contenedor.ready;
  informar(LISTA_SIN_CONEXION);
}
