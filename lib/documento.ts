// Descarga el PDF oficial de una providencia desde OJEADOR, extrae su texto y lo
// organiza por secciones (antecedentes, consideraciones, decisión…). Sin IA.
import { extractText, getDocumentProxy } from "unpdf";
import { BACKEND } from "./ojeador";

export type Seccion = "encabezado" | "antecedentes" | "tramite" | "consideraciones" | "decision";

export interface Parrafo {
  s: Seccion;
  t: string;
  titulo?: boolean; // el párrafo es un título de sección
}

export interface Documento {
  parrafos: Parrafo[];
  resuelve: string; // parte resolutiva completa
  partes: { demandante?: string; demandado?: string };
  paginas: number;
  palabras: number;
}

const TITULOS: [RegExp, Seccion][] = [
  [/^(?:[IVX]+\.?\s*)?(?:ANTECEDENTES|HECHOS|LA DEMANDA|EL RECURSO|LA ACCIÓN|LA TUTELA|SITUACIÓN FÁCTICA)\b/, "antecedentes"],
  [/^(?:[IVX]+\.?\s*)?(?:TRÁMITE|TRAMITE|ACTUACI[OÓ]N|RESPUESTA|LA SENTENCIA IMPUGNADA|SENTENCIA IMPUGNADA|IMPUGNACI[OÓ]N|EL FALLO|FALLO IMPUGNADO|DECISI[OÓ]N DE PRIMER|PRIMERA INSTANCIA|INTERVENCIONES|ALEGATOS|CONCEPTO)/, "tramite"],
  [/^(?:[IVX]+\.?\s*)?(?:CONSIDERACIONES|CONSIDERACI[OÓ]N|LA CORTE CONSIDERA|PROBLEMA JUR[IÍ]DICO|CASO CONCRETO|CONSIDERA LA SALA)/, "consideraciones"],
  [/^(?:[IVX]+\.?\s*)?(?:DECISI[OÓ]N|R\s?E\s?S\s?U\s?E\s?L\s?V\s?E)\b/, "decision"],
];

const FIN = /^(?:Notif[ií]quese|C[oó]piese|Comun[ií]quese|Publ[ií]quese|Firmado electr[oó]nicamente|Este documento fue generado)/i;

function limpiarLineas(texto: string): string[] {
  const lineas = texto.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim());
  // Encabezados y pies que se repiten en cada página (radicado, código del formato…).
  const veces = new Map<string, number>();
  for (const l of lineas) {
    const k = l.replace(/\d+\s*$/, "").trim();
    if (k.length > 3 && k.length < 90) veces.set(k, (veces.get(k) ?? 0) + 1);
  }
  return lineas.filter((l) => {
    if (!l) return false;
    if (/^\d{1,3}$/.test(l)) return false; // número de página suelto
    const k = l.replace(/\d+\s*$/, "").trim();
    return (veces.get(k) ?? 0) < 3;
  });
}

const esTituloLinea = (l: string) =>
  l.length >= 6 &&
  l.length <= 70 &&
  !/[\d$%,]/.test(l.replace(/^[IVX]+\./, "")) &&
  !/[.,;]$/.test(l) &&
  l.split(" ").length <= 9 &&
  /[A-ZÁÉÍÓÚÑ]/.test(l) &&
  l === l.toUpperCase() &&
  !/^(PRIMERO|SEGUNDO|TERCERO|CUARTO|QUINTO|SEXTO|SÉPTIMO|OCTAVO|NOVENO|DÉCIMO)\b/.test(l);

const iniciaBloque = (l: string) =>
  /^(?:[IVX]+\.|\d{1,2}(?:\.\d{1,2})*[.)]\s|[a-z]\)\s|[ivx]+\.\s|(?:PRIMERO|SEGUNDO|TERCERO|CUARTO|QUINTO|SEXTO|SÉPTIMO|OCTAVO|NOVENO|DÉCIMO)\b)/.test(l);

/** Une las líneas del PDF en párrafos. */
function aParrafos(lineas: string[]): string[] {
  const salida: string[] = [];
  let actual = "";
  const cerrar = () => {
    if (actual.trim()) salida.push(actual.trim());
    actual = "";
  };
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i];
    const titulo =
      (l.length < 90 && TITULOS.some(([re]) => re.test(l))) || (esTituloLinea(l) && (!actual || /[.:;]["”»]?$/.test(actual)));
    if (titulo || iniciaBloque(l)) cerrar();
    actual = actual ? (actual.endsWith("-") ? actual.slice(0, -1) + l : `${actual} ${l}`) : l;
    const sig = lineas[i + 1] ?? "";
    // Fin de párrafo: título, o línea corta terminada en punto/dos puntos.
    if (titulo || (/[.:;]["”»]?$/.test(l) && l.length < 52) || (/[.:]["”»]?$/.test(l) && /^[A-ZÁÉÍÓÚÑ«“"]/.test(sig) && iniciaBloque(sig)))
      cerrar();
  }
  cerrar();
  return salida;
}

function partes(texto: string): Documento["partes"] {
  const t = texto.slice(0, 2500).replace(/\s+/g, " ");
  const m =
    t.match(/(?:presentad[ao]|promovid[ao]|instaurad[ao]|interpuest[ao]|formulad[ao]|elevad[ao])\s+por\s+(.{3,240}?)\s+contra\s+(?:el |la |los |las )?(.{3,200}?)(?:[,.;]|\s+dentro\s|\s+trámite\s|\s+al que\s|\s+por la presunta\s|\s+con\s+vinculaci)/i) ??
    t.match(/(?:Decide|Resuelve) la (?:Corte|Sala)[^.]{0,80}?\s+(?:de|que)\s+(.{3,240}?)\s+contra\s+(?:el |la |los |las )?(.{3,200}?)(?:[,.;]|\s+dentro\s)/i);
  if (!m) return {};
  const limpio = (s: string) => s.replace(/\s+/g, " ").replace(/[“”"]/g, "").trim();
  if (/^(?:sentencia|auto|providencia|fallo|decisi)/i.test(m[2])) return { demandante: limpio(m[1]) };
  return { demandante: limpio(m[1]), demandado: limpio(m[2]) };
}

export async function leerDocumento(ubicacion: string): Promise<Documento> {
  const u = new URL(`${BACKEND}/document/descargar`);
  u.searchParams.set("path", ubicacion);
  const res = await fetch(u, { headers: { Accept: "application/pdf" }, signal: AbortSignal.timeout(45_000) });
  if (res.status === 429) throw new Error("La Corte limita las descargas por minuto; intente de nuevo en un momento");
  if (!res.ok) throw new Error(`OJEADOR respondió HTTP ${res.status} al descargar la providencia`);
  const buf = new Uint8Array(await res.arrayBuffer());
  const pdf = await getDocumentProxy(buf);
  const { text, totalPages } = await extractText(pdf, { mergePages: true });

  const lineas = limpiarLineas(text);
  const bloques = aParrafos(lineas);
  const parrafos: Parrafo[] = [];
  let seccion: Seccion = "encabezado";
  let resuelve: string[] = [];
  let terminado = false;
  for (const b of bloques) {
    if (FIN.test(b)) {
      terminado = true;
      continue;
    }
    if (terminado) continue; // firmas y constancias finales
    const titulo = TITULOS.find(([re]) => re.test(b));
    // "RESUELVE:" puede venir pegado al preámbulo ("En mérito de lo expuesto… RESUELVE:")
    const pegado = /\bR\s?E\s?S\s?U\s?E\s?L\s?V\s?E\s*:?\s*$/.test(b);
    if (titulo && b.length < 90) {
      seccion = titulo[1];
      parrafos.push({ s: seccion, t: b, titulo: true });
      continue;
    }
    if (pegado) {
      parrafos.push({ s: seccion, t: b });
      seccion = "decision";
      continue;
    }
    if (esTituloLinea(b) && seccion !== "encabezado") {
      parrafos.push({ s: seccion, t: b, titulo: true });
      continue;
    }
    parrafos.push({ s: seccion, t: b });
    if (seccion === "decision" && !/^En m[eé]rito de lo expuesto|administrando justicia en nombre/i.test(b)) resuelve.push(b);
  }
  if (!resuelve.length) {
    const m = text.match(/R\s?E\s?S\s?U\s?E\s?L\s?V\s?E\s*:?([\s\S]{20,4000}?)(?:Notif[ií]quese|C[oó]piese|Comun[ií]quese|Firmado electr)/);
    if (m) resuelve = [m[1].replace(/\s+/g, " ").trim()];
  }
  return {
    parrafos,
    resuelve: resuelve.join("\n").trim(),
    partes: partes(lineas.join(" ")),
    paginas: totalPages,
    palabras: text.split(/\s+/).length,
  };
}
