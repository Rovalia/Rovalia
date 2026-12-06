import { leerFragmento } from "./enlace";

/** Muestra el carnet que trae el enlace del QR. Cada línea "Etiqueta: valor" se ve como un campo. */
function mostrar() {
  const texto = leerFragmento(location.hash);
  const lista = document.getElementById("campos")!;
  const aviso = document.getElementById("aviso")!;
  lista.replaceChildren();
  if (!texto?.trim()) {
    aviso.hidden = false;
    return;
  }
  aviso.hidden = true;
  for (const linea of texto.split("\n").filter(l => l.trim())) {
    const corte = linea.indexOf(": ");
    const campo = document.createElement("div");
    const etiqueta = document.createElement("dt");
    const valor = document.createElement("dd");
    etiqueta.textContent = corte > 0 ? linea.slice(0, corte) : "";
    valor.textContent = corte > 0 ? linea.slice(corte + 2) : linea;
    campo.append(etiqueta, valor);
    lista.append(campo);
  }
}

mostrar();
addEventListener("hashchange", mostrar);
