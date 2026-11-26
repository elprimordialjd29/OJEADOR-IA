// Resúmenes extractivos (sin IA): elige las frases más útiles del texto de la
// providencia, en general o según las palabras que interesan al usuario.
import type { Documento, Seccion } from "./documento";
import { norm } from "./consulta";

export interface Frase {
  t: string;
  s: Seccion;
  i: number; // párrafo de origen
  pos: number; // orden dentro del documento
}

export interface Pasaje extends Frase {
  puntos: number;
}

export const NOMBRE_SECCION: Record<Seccion, string> = {
  encabezado: "Encabezado",
  antecedentes: "Antecedentes",
  tramite: "Trámite",
  consideraciones: "Consideraciones",
  decision: "Decisión",
};

const VACIAS = new Set(
  "a al algo ante antes como con contra cual cuando de del desde donde dos el ella ellas ellos en entre era es esa ese eso esta este esto fue ha han hasta hay la las le les lo los mas me mi muy no nos o otra otro para pero por porque que quien se sea segun ser si sin sobre su sus tambien tiene todo tras un una uno unos y ya eps providencia providencias sentencia sentencias tutela tutelas corte sala caso casos sobre año".split(" "),
);

/** Palabras útiles de una consulta: sin tildes, sin palabras vacías, sin años sueltos. */
export function terminosDe(texto: string): string[] {
  // Las frases entre comillas se buscan completas: "consulta previa".
  const frases = [...texto.matchAll(/["“«]([^"”»]{3,60})["”»]/g)].map((m) => norm(m[1]).trim());
  texto = texto.replace(/["“«][^"”»]{3,60}["”»]/g, " ");
  const t = norm(texto)
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !VACIAS.has(w) && !/^(19|20)\d\d$/.test(w));
  return [...new Set([...frases, ...t])];
}

const VOCALES: Record<string, string> = { a: "[aáàä]", e: "[eéèë]", i: "[iíìï]", o: "[oóòö]", u: "[uúùü]", n: "[nñ]" };

/** Expresión que encuentra el término sin importar tildes ni mayúsculas (y sus plurales). */
export function patron(termino: string): RegExp {
  const base = norm(termino.trim())
    .split("")
    .map((c) => VOCALES[c] ?? c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("")
    .replace(/\s+/g, "\\s+");
  const cola = termino.includes(" ") ? "(?:es|s)?" : termino.length >= 6 ? "\\p{L}*" : "(?:es|s)?";
  return new RegExp(`(?<![\\p{L}\\p{N}])${base}${cola}(?![\\p{L}\\p{N}])`, "giu");
}

/** Divide un párrafo en frases sin cortar abreviaturas jurídicas comunes. */
function frasesDe(p: string): string[] {
  const protegido = p.replace(
    /\b(n|No|art|arts|núm|num|inc|lit|num|Dr|Dra|Sr|Sra|M\.P|C\.P|C\.G\.P|C\.S\.T|C\.P\.T|S\.A|S\.A\.S|E\.S\.E|Ltda|pág|págs|cfr|Cfr|ss|etc|vs|Exp|exp|Rad|rad|p\.ej)\./g,
    "$1§",
  );
  return protegido
    .split(/(?<=[.;:!?»”"])\s+(?=[«“"(¿¡]?[A-ZÁÉÍÓÚÑ0-9])/)
    .map((f) => f.replace(/§/g, ".").trim())
    .filter((f) => f.length > 25);
}

export function frases(doc: Documento): Frase[] {
  const out: Frase[] = [];
  doc.parrafos.forEach((p, i) => {
    if (p.titulo) return;
    for (const t of frasesDe(p.t)) out.push({ t, s: p.s, i, pos: out.length });
  });
  return out;
}

// Señales de que una frase contiene la razón de la decisión.
const SENALES: [RegExp, number][] = [
  [/\b(en consecuencia|por consiguiente|por lo tanto|así las cosas|de ahí que|en ese orden|en tal virtud|por ende|en suma|en conclusión)\b/i, 2.2],
  [/\b(la sala (advierte|considera|concluye|observa|encuentra|estima)|esta corporación|la corte (advierte|considera|concluye|observa|encuentra|estima))\b/i, 2],
  [/\b(improcedente|procedente|vulner\w+|amparo|ampar\w+|niega|negar|conced\w+|confirm\w+|revoc\w+|inadmit\w+|nulidad|carece de|no se advierte|no se evidencia)\b/i, 1.5],
  [/\b(problema jur[ií]dico|corresponde a la sala|debe determinar|se contrae a)\b/i, 2.5],
  [/\b(derecho fundamental|derechos fundamentales|debido proceso|salud|seguridad social|consulta previa|enfoque diferencial)\b/i, 0.8],
];

const PESO_SECCION: Record<Seccion, number> = { encabezado: 0.3, antecedentes: 0.9, tramite: 0.6, consideraciones: 1.3, decision: 1.1 };

function senal(t: string): number {
  return SENALES.reduce((a, [re, w]) => a + (re.test(t) ? w : 0), 0);
}

function elegir(cands: Pasaje[], n: number): Pasaje[] {
  const vistos = new Set<string>();
  const r: Pasaje[] = [];
  for (const c of [...cands].sort((a, b) => b.puntos - a.puntos)) {
    const clave = norm(c.t).slice(0, 60);
    if (vistos.has(clave) || r.some((x) => Math.abs(x.pos - c.pos) < 1)) continue;
    vistos.add(clave);
    r.push(c);
    if (r.length >= n) break;
  }
  return r.sort((a, b) => a.pos - b.pos);
}

export interface ResumenGeneral {
  caso: Pasaje[];
  analisis: Pasaje[];
  decision: string[];
}

/** Resumen en tres partes: de qué trata el caso, qué analizó la Corte y qué decidió. */
export function resumenGeneral(doc: Documento): ResumenGeneral {
  const F = frases(doc);
  const enc = F.filter((f) => f.s === "encabezado" && /\b(resuelve|decide|procede|conoce)\b.*\b(corte|sala)\b|\b(corte|sala)\b.*\b(resuelve|decide|procede)\b/i.test(f.t));
  const ant = F.filter((f) => f.s === "antecedentes");
  const caso = [
    ...enc.slice(0, 1),
    ...ant.slice(0, 6).map((f, k) => ({ ...f, puntos: 3 - k * 0.4 + (/\b(pretend|solicit|pidi|reclam|promovi|interpuso|present|demand)\w*/i.test(f.t) ? 1.5 : 0) - (/:\s*$/.test(f.t) ? 3 : 0) })),
  ].map((f) => ({ puntos: 0, ...f }));
  const casoElegido = enc.length ? [{ ...enc[0], puntos: 9 }, ...elegir(caso.slice(1), 2)] : elegir(caso, 3);

  const cons = F.filter((f) => f.s === "consideraciones");
  const total = cons.length || 1;
  const analisis = elegir(
    cons.map((f, k) => ({
      ...f,
      // las conclusiones suelen estar al final de las consideraciones
      puntos: senal(f.t) * PESO_SECCION[f.s] + (k / total) * 1.5 - (f.t.length > 600 ? 1 : 0) - (/^[«“"]/.test(f.t) ? 1.2 : 0),
    })),
    4,
  );

  const decision = doc.resuelve
    .split(/\n|(?=\b(?:PRIMERO|SEGUNDO|TERCERO|CUARTO|QUINTO|SEXTO|SÉPTIMO|OCTAVO|NOVENO|DÉCIMO)\b[.:)])/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 8);

  return { caso: casoElegido, analisis, decision };
}

export interface Mencion {
  i: number; // párrafo
  termino: string;
  antes: string;
  texto: string;
  despues: string;
  s: Seccion;
}

export interface ResumenPalabras {
  conteo: { termino: string; n: number }[];
  pasajes: Pasaje[];
  menciones: Mencion[];
}

/** Resumen según palabras: pasajes que mejor las explican y todas sus menciones. */
export function resumenPorPalabras(doc: Documento, terminos: string[], max = 7): ResumenPalabras {
  const ts = terminos.filter(Boolean);
  if (!ts.length) return { conteo: [], pasajes: [], menciones: [] };
  const pats = ts.map((t) => ({ t, re: patron(t) }));

  const conteo = pats.map(({ t, re }) => ({
    termino: t,
    n: doc.parrafos.reduce((a, p) => a + (p.t.match(re)?.length ?? 0), 0),
  }));
  // Términos raros pesan más (como un idf).
  const peso = new Map(conteo.map((c) => [c.termino, c.n ? 1 + Math.log(1 + 20 / c.n) : 0]));

  const pasajes = elegir(
    frases(doc)
      .map((f) => {
        let p = 0;
        let distintos = 0;
        for (const { t, re } of pats) {
          const n = f.t.match(re)?.length ?? 0;
          if (n) {
            distintos++;
            p += peso.get(t)! * (1 + Math.log(n));
          }
        }
        if (!p) return { ...f, puntos: 0 };
        return { ...f, puntos: p * (1 + 0.6 * (distintos - 1)) * PESO_SECCION[f.s] + senal(f.t) * 0.4 - (f.t.length > 700 ? 1 : 0) };
      })
      .filter((f) => f.puntos > 0),
    max,
  );

  const menciones: Mencion[] = [];
  doc.parrafos.forEach((p, i) => {
    for (const { t, re } of pats) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(p.t)) && menciones.length < 400) {
        const a = Math.max(0, m.index - 140);
        const b = Math.min(p.t.length, m.index + m[0].length + 140);
        menciones.push({
          i,
          termino: t,
          s: p.s,
          antes: (a > 0 ? "…" : "") + p.t.slice(a, m.index),
          texto: m[0],
          despues: p.t.slice(m.index + m[0].length, b) + (b < p.t.length ? "…" : ""),
        });
      }
    }
  });
  menciones.sort((x, y) => x.i - y.i);
  return { conteo, pasajes, menciones };
}

export type Tono = "favorable" | "desfavorable" | "neutro";

/** Etiqueta corta del sentido de la decisión. */
export function sentido(decision?: string, resuelve?: string): { etiqueta: string; tono: Tono } | null {
  const d = norm(`${decision ?? ""} ${(resuelve ?? "").slice(0, 400)}`);
  const reglas: [RegExp, string, Tono][] = [
    [/\bconcede|\bampara|\btutela(r)? los derechos|\bproteger/, "Concede", "favorable"],
    [/\bno casa\b/, "No casa", "desfavorable"],
    [/\bcasa\b/, "Casa", "favorable"],
    [/\bniega|\bnegar/, "Niega", "desfavorable"],
    [/improcedente/, "Improcedente", "desfavorable"],
    [/rechaza/, "Rechaza", "desfavorable"],
    [/inadmit/, "Inadmite", "desfavorable"],
    [/revoca/, "Revoca", "favorable"],
    [/confirma/, "Confirma", "neutro"],
    [/dirime|conflicto de competencia/, "Dirime competencia", "neutro"],
    [/nulidad|anula/, "Nulidad", "neutro"],
    [/hecho superado|carencia actual/, "Hecho superado", "neutro"],
    [/desacato/, "Desacato", "neutro"],
    [/admit/, "Admite", "neutro"],
  ];
  for (const [re, etiqueta, tono] of reglas) if (re.test(d)) return { etiqueta, tono };
  return null;
}
