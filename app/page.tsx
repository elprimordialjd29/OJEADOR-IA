"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buscarEnCatalogo,
  consultaEnVivo,
  describir,
  interpretar,
  type Interpretacion,
  type Providencia,
} from "@/lib/consulta";
import { patron, sentido, terminosDe } from "@/lib/resumen";
import Lector from "./Lector";

const BACKEND = "https://buscadorjurisprudenciabackend.cortesuprema.gov.co";
const DIAS_NUEVA = 30;

interface Catalogo {
  actualizado: string;
  total: number;
  providencias: Providencia[];
}

interface BloqueVivo {
  estado: "cargando" | "ok" | "error";
  total?: number;
  estimado?: boolean;
  resultados?: Providencia[];
  error?: string;
  pagina?: number;
}

interface Mensaje {
  id: number;
  de: "yo" | "bot";
  texto: string;
  interp?: Interpretacion;
  catalogo?: Providencia[];
  vivo?: BloqueVivo;
  consultaVivo?: string;
  terminos?: string[]; // palabras de la pregunta, para resaltar y resumir
}

type Abrir = (p: Providencia, terminos: string[]) => void;

const SUGERENCIAS = [
  "Tutelas contra Mallamas en 2024",
  "Novedades de Dusakawi",
  "Traslado de afiliados indígenas",
  "Anas Wayuu en la Sala Laboral",
  "EPSI desde 2022",
  "Nueva EPS negación de medicamentos",
];

const pdf = (ubicacion: string) => `${BACKEND}/document/descargar?path=${encodeURIComponent(ubicacion)}`;

const fechaCorta = (f: string) =>
  f ? new Date(`${f}T12:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }) : "";

const capital = (s: string) => (s ? s.charAt(0) + s.slice(1).toLowerCase() : "");

const esNueva = (p: Providencia) =>
  !!p.agregado && Date.now() - new Date(`${p.agregado}T12:00:00`).getTime() < DIAS_NUEVA * 864e5;

const nombreCorto = (c: string) => {
  const s = c.replace(/ \(.*\)$/, "").replace(/^Relacionadas: /, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

function descargarCsv(filas: Providencia[], nombre: string) {
  const esc = (v: string) => `"${(v ?? "").replace(/"/g, '""')}"`;
  const cab = ["numerador", "fecha", "sala", "tipo", "clase", "ponente", "tema", "categorias", "pdf"];
  const lineas = filas.map((p) =>
    [p.numerador, p.fecha, p.sala, p.tipo, p.clase ?? p.clase_actuacion ?? "", p.ponente, p.tema, (p.categorias ?? []).join("; "), pdf(p.ubicacion)]
      .map(esc)
      .join(","),
  );
  const blob = new Blob(["﻿" + [cab.join(","), ...lineas].join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(a.href);
}

function resaltar(texto: string, re: RegExp | null) {
  if (!re) return texto;
  const out: React.ReactNode[] = [];
  let ultimo = 0;
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto))) {
    if (m.index > ultimo) out.push(texto.slice(ultimo, m.index));
    out.push(<mark key={m.index}>{m[0]}</mark>);
    ultimo = m.index + m[0].length;
  }
  out.push(texto.slice(ultimo));
  return out;
}

function Tarjeta({ p, re, terminos, onAbrir }: { p: Providencia; re: RegExp | null; terminos: string[]; onAbrir: Abrir }) {
  const clase = capital(p.clase ?? p.clase_actuacion ?? "");
  const s = sentido(p.decision, p.resuelve);
  const abrir = () => onAbrir(p, terminos);
  return (
    <article className="prov">
      <div className="prov-cab">
        <button className="prov-num" onClick={abrir} title="Leer y resumir">
          {p.numerador}
        </button>
        {s && <span className={`sentido sentido-${s.tono}`}>{s.etiqueta}</span>}
        {esNueva(p) && <span className="sello-nueva">Nueva</span>}
        <time className="prov-fecha" dateTime={p.fecha}>
          {fechaCorta(p.fecha)}
        </time>
      </div>
      <p className="prov-meta">
        <span className={`sala sala-${p.sala.toLowerCase()}`}>{capital(p.sala)}</span>
        <span>{clase || capital(p.tipo)}</span>
        {p.ponente && <span className="prov-ponente">{p.ponente.replace(/^DRA? /, "")}</span>}
      </p>
      {p.tema && <p className="prov-tema">{p.tema.split(">>").map((t) => capital(t.trim())).join(" › ")}</p>}
      {p.fragmento && (
        <blockquote className="prov-cita" onClick={abrir}>
          {resaltar(p.fragmento, re)}
        </blockquote>
      )}
      <div className="prov-pie">
        <button type="button" className="btn-leer" onClick={abrir}>
          Leer y resumir
        </button>
        {(p.categorias ?? []).map((c) => (
          <span key={c} className="etiqueta">
            {nombreCorto(c)}
          </span>
        ))}
        <a className="prov-pdf" href={pdf(p.ubicacion)} target="_blank" rel="noopener noreferrer">
          PDF
        </a>
      </div>
    </article>
  );
}

function unirTerminos(ts: string[]): RegExp | null {
  return ts.length ? new RegExp(ts.map((t) => patron(t).source).join("|"), "giu") : null;
}

function Lista({ items, paso = 6, terminos = [], onAbrir }: { items: Providencia[]; paso?: number; terminos?: string[]; onAbrir: Abrir }) {
  const [n, setN] = useState(paso);
  const re = useMemo(() => unirTerminos(terminos), [terminos]);
  return (
    <>
      <div className="lista">
        {items.slice(0, n).map((p, i) => (
          <Tarjeta key={`${p.id ?? p.numerador}-${i}`} p={p} re={re} terminos={terminos} onAbrir={onAbrir} />
        ))}
      </div>
      {n < items.length && (
        <button className="btn-texto" onClick={() => setN(n + 12)}>
          Mostrar {Math.min(12, items.length - n)} más de {items.length}
        </button>
      )}
    </>
  );
}

/** Filtros rápidos por sentido de la decisión y por sala sobre una lista de resultados. */
function Filtros({ items, valor, onCambio }: { items: Providencia[]; valor: string; onCambio: (v: string) => void }) {
  const opciones = useMemo(() => {
    const c = new Map<string, number>();
    for (const p of items) {
      const s = sentido(p.decision, p.resuelve)?.etiqueta;
      if (s) c.set(`d:${s}`, (c.get(`d:${s}`) ?? 0) + 1);
      c.set(`s:${capital(p.sala)}`, (c.get(`s:${capital(p.sala)}`) ?? 0) + 1);
    }
    return [...c.entries()].filter(([, n]) => n < items.length || items.length < 3).sort((a, b) => b[1] - a[1]);
  }, [items]);
  if (opciones.length < 2) return null;
  return (
    <div className="filtros" role="group" aria-label="Filtrar resultados">
      {opciones.map(([k, n]) => (
        <button key={k} className={`filtro${valor === k ? " activo" : ""}`} aria-pressed={valor === k} onClick={() => onCambio(valor === k ? "" : k)}>
          {k.slice(2)} <span>{n}</span>
        </button>
      ))}
    </div>
  );
}

const pasaFiltro = (p: Providencia, f: string) =>
  !f || (f.startsWith("d:") ? sentido(p.decision, p.resuelve)?.etiqueta === f.slice(2) : capital(p.sala) === f.slice(2));

function RespuestaBot({ m, onVivo, onMasVivo, onAbrir }: { m: Mensaje; onVivo: () => void; onMasVivo: () => void; onAbrir: Abrir }) {
  const [filtro, setFiltro] = useState("");
  const todos = m.catalogo ?? [];
  const cat = useMemo(() => todos.filter((p) => pasaFiltro(p, filtro)), [todos, filtro]);
  const v = m.vivo;
  const terminos = m.terminos ?? [];
  return (
    <div className="bot">
      <p className="bot-texto">{m.texto}</p>
      {m.interp && describir(m.interp) && <p className="bot-filtros">Entendí: {describir(m.interp)}</p>}

      {todos.length > 0 && (
        <section className="bloque">
          <div className="bloque-cab">
            <h3>
              Catálogo EPSI <span className="cuenta">{cat.length}</span>
            </h3>
            <button className="btn-texto" onClick={() => descargarCsv(cat, "providencias-epsi.csv")}>
              Descargar CSV
            </button>
          </div>
          {todos.length > 2 && <Filtros items={todos} valor={filtro} onCambio={setFiltro} />}
          <Lista key={filtro} items={cat} terminos={terminos} onAbrir={onAbrir} />
        </section>
      )}

      {!v && m.consultaVivo && (
        <button className="btn-borde" onClick={onVivo}>
          Buscar también en toda la Corte
        </button>
      )}

      {v && (
        <section className="bloque">
          <div className="bloque-cab">
            <h3>
              Toda la Corte, en vivo{" "}
              {v.estado === "ok" && (
                <span className="cuenta">
                  {v.estimado ? "+" : ""}
                  {(v.total ?? 0).toLocaleString("es-CO")}
                </span>
              )}
            </h3>
          </div>
          {v.estado === "cargando" && !v.resultados?.length && <p className="cargando">Consultando OJEADOR…</p>}
          {v.estado === "error" && (
            <p className="error">
              {v.error} <button className="btn-texto" onClick={onVivo}>Reintentar</button>
            </p>
          )}
          {!!v.resultados?.length && <Lista items={v.resultados} paso={8} terminos={terminos} onAbrir={onAbrir} />}
          {v.estado !== "error" && !!v.resultados?.length && v.resultados.length < (v.total ?? 0) && (
            <button className="btn-texto" disabled={v.estado === "cargando"} onClick={onMasVivo}>
              {v.estado === "cargando" ? "Cargando…" : "Traer 20 más de la Corte"}
            </button>
          )}
          {v.estado === "ok" && !v.resultados?.length && <p className="cargando">La Corte no devolvió resultados para esta consulta.</p>}
        </section>
      )}
    </div>
  );
}

// Palabras de la pregunta útiles para resaltar (sin filtros como sala, tipo o "novedades").
const FILTROS = /^(novedad\w*|nuev\w*|recient\w*|ultim\w*|desde|hasta|civil|laboral|penal|plena|casacion|autos?|desacatos?|primera|segunda|instancia|providencias?|sobre|epsi|indigenas?)$/;
const terminosConsulta = (t: string) =>
  /^[a-z]{2,4}\d{2,6}-\d{4}$/i.test(t.trim()) ? [] : terminosDe(t).filter((w) => !FILTROS.test(w));

export default function Pagina() {
  const [cat, setCat] = useState<Catalogo | null>(null);
  const [errorCat, setErrorCat] = useState("");
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [entrada, setEntrada] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const finRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(1);
  const [lector, setLector] = useState<{ p: Providencia; terminos: string[] } | null>(null);

  const abrir = useCallback<Abrir>((p, terminos) => {
    const ts = terminos.length ? terminos : [...new Set((p.terminos ?? []).map((t) => t.toLowerCase()))];
    setLector({ p, terminos: ts });
    const u = new URL(window.location.href);
    u.searchParams.set("leer", p.numerador);
    window.history.replaceState(null, "", u);
  }, []);

  const cerrar = useCallback(() => {
    setLector(null);
    const u = new URL(window.location.href);
    u.searchParams.delete("leer");
    u.searchParams.delete("q");
    window.history.replaceState(null, "", u);
  }, []);

  // Enlace directo: ?leer=STL17164-2026&q=palabras
  useEffect(() => {
    if (!cat) return;
    const u = new URL(window.location.href);
    const num = u.searchParams.get("leer");
    if (!num) return;
    const p = cat.providencias.find((x) => x.numerador.toLowerCase() === num.toLowerCase());
    if (p) abrir(p, terminosDe(u.searchParams.get("q") ?? ""));
  }, [cat, abrir]);

  useEffect(() => {
    fetch("/epsi.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setCat)
      .catch((e) => setErrorCat(String(e)));
  }, []);

  useEffect(() => {
    const atajo = (e: KeyboardEvent) => {
      const enCampo = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if ((e.key === "/" && !enCampo) || (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", atajo);
    return () => window.removeEventListener("keydown", atajo);
  }, []);

  const novedades = useMemo(() => {
    const P = cat?.providencias ?? [];
    return [...P]
      .sort((a, b) => (b.agregado ?? "").localeCompare(a.agregado ?? "") || b.fecha.localeCompare(a.fecha))
      .slice(0, 10);
  }, [cat]);

  const entidades = useMemo(() => {
    const c = new Map<string, number>();
    for (const p of cat?.providencias ?? []) for (const k of p.categorias ?? []) c.set(k, (c.get(k) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]);
  }, [cat]);

  const nuevasMes = useMemo(() => (cat?.providencias ?? []).filter(esNueva).length, [cat]);

  const actualizarBot = useCallback((id: number, f: (m: Mensaje) => Mensaje) => {
    setMensajes((prev) => prev.map((m) => (m.id === id ? f(m) : m)));
  }, []);

  const pedirVivo = useCallback(
    async (id: number, q: string, i: Interpretacion, pagina = 1) => {
      actualizarBot(id, (m) => ({ ...m, vivo: { ...(m.vivo ?? {}), estado: "cargando" } as BloqueVivo }));
      try {
        const u = new URLSearchParams({ q, pagina: String(pagina), orden: i.soloNuevas ? "recientes" : "relevancia" });
        if (i.sala) u.set("sala", i.sala);
        if (i.desde) u.set("desde", `${i.desde}-01-01`);
        if (i.hasta) u.set("hasta", `${i.hasta}-12-31`);
        const r = await fetch(`/api/buscar?${u}`);
        const d = await r.json();
        if (!r.ok) throw new Error(d.error ?? `Error ${r.status}`);
        actualizarBot(id, (m) => ({
          ...m,
          vivo: {
            estado: "ok",
            total: d.total,
            estimado: d.total_es_estimado,
            pagina,
            resultados: pagina > 1 ? [...(m.vivo?.resultados ?? []), ...d.resultados] : d.resultados,
          },
        }));
      } catch (e) {
        actualizarBot(id, (m) => ({
          ...m,
          vivo: {
            ...(m.vivo ?? {}),
            estado: "error",
            error: `No se pudo consultar la Corte (${e instanceof Error ? e.message : String(e)}).`,
          },
        }));
      }
    },
    [actualizarBot],
  );

  function preguntar(texto: string) {
    const t = texto.trim();
    if (!t) return;
    setEntrada("");
    const i = interpretar(t);
    const enCat = cat ? buscarEnCatalogo(cat.providencias, i) : [];
    if (i.soloNuevas && enCat.length) enCat.sort((a, b) => (b.agregado ?? "").localeCompare(a.agregado ?? "") || b.fecha.localeCompare(a.fecha));
    const q = consultaEnVivo(t, i);
    const autoVivo = !i.indigena || enCat.length === 0;

    let respuesta: string;
    if (i.numerador && enCat.length) respuesta = `Esta es la providencia ${i.numerador}.`;
    else if (enCat.length) respuesta = `Encontré ${enCat.length} ${enCat.length === 1 ? "providencia" : "providencias"} en el catálogo EPSI, de la más reciente a la más antigua.`;
    else if (i.indigena) respuesta = "No encontré esto en el catálogo EPSI. Lo busco en toda la Corte.";
    else respuesta = "Busco esto en toda la Corte Suprema.";

    const idYo = idRef.current++;
    const idBot = idRef.current++;
    setMensajes((prev) => [
      ...prev,
      { id: idYo, de: "yo", texto: t },
      { id: idBot, de: "bot", texto: respuesta, interp: i, catalogo: enCat, consultaVivo: q, terminos: terminosConsulta(t) },
    ]);
    if (autoVivo) pedirVivo(idBot, q, i);
    requestAnimationFrame(() => document.getElementById(`m-${idYo}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  return (
    <div className="pagina">
      <header className="barra">
        <div className="marca">
          <span className="marca-sello" aria-hidden="true" />
          <div>
            <h1>Ojeador EPSI</h1>
            <p>Jurisprudencia de la Corte Suprema sobre EPS y EPS indígenas</p>
          </div>
        </div>
        {cat && (
          <p className="barra-estado">
            {cat.total} providencias en el catálogo
            <br />
            Revisado el {new Date(cat.actualizado).toLocaleDateString("es-CO", { day: "numeric", month: "long" })}
          </p>
        )}
      </header>

      <section className="novedades" aria-labelledby="t-nov">
        <div className="seccion-cab">
          <h2 id="t-nov">Lo más reciente</h2>
          <p>{nuevasMes > 0 ? `${nuevasMes} nuevas este mes` : "Se actualiza cada lunes"}</p>
        </div>
        {errorCat && <p className="error">No se pudo cargar el catálogo: {errorCat}</p>}
        {!cat && !errorCat && <p className="cargando">Cargando…</p>}
        <div className="carril">
          {novedades.map((p) => (
            <button key={p.id ?? p.numerador} className="nov" onClick={() => preguntar(p.numerador)}>
              <span className="nov-num">{p.numerador}</span>
              <span className="nov-fecha">{fechaCorta(p.fecha)}</span>
              <span className="nov-ent">{nombreCorto(p.categorias?.[0] ?? "")}</span>
              <span className={`sala sala-${p.sala.toLowerCase()}`}>{capital(p.sala)}</span>
              {esNueva(p) && <span className="sello-nueva">Nueva</span>}
            </button>
          ))}
        </div>
      </section>

      <section className="entidades" aria-labelledby="t-ent">
        <h2 id="t-ent">Por entidad o tema</h2>
        <div className="entidades-lista">
          {entidades.map(([c, n]) => (
            <button key={c} className="ent" onClick={() => preguntar(`Providencias sobre ${nombreCorto(c)}`)}>
              <span>{nombreCorto(c)}</span>
              <span className="ent-n">{n}</span>
            </button>
          ))}
        </div>
      </section>

      <main className="hilo" aria-live="polite">
        {mensajes.length === 0 && (
          <div className="vacio">
            <h2>Pregunte como le hablaría a un colega</h2>
            <p>
              Escriba una entidad, un tema, un año o un número de providencia. Busco primero en el catálogo EPSI y, si
              hace falta, en toda la Corte.
            </p>
          </div>
        )}
        {mensajes.map((m) =>
          m.de === "yo" ? (
            <div key={m.id} id={`m-${m.id}`} className="yo">
              {m.texto}
            </div>
          ) : (
            <RespuestaBot
              key={m.id}
              m={m}
              onVivo={() => m.interp && pedirVivo(m.id, m.consultaVivo ?? "", m.interp)}
              onMasVivo={() => m.interp && pedirVivo(m.id, m.consultaVivo ?? "", m.interp, (m.vivo?.pagina ?? 1) + 1)}
              onAbrir={abrir}
            />
          ),
        )}
        <div ref={finRef} />
      </main>
      {lector && <Lector key={lector.p.ubicacion} p={lector.p} terminosIniciales={lector.terminos} onCerrar={cerrar} />}

      <div className="redactor">
        {mensajes.length === 0 && (
          <div className="sugerencias">
            {SUGERENCIAS.map((s) => (
              <button key={s} onClick={() => preguntar(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            preguntar(entrada);
          }}
        >
          <textarea
            ref={inputRef}
            rows={1}
            value={entrada}
            placeholder="Ej.: Mallamas 2024"
            aria-label="Escriba su consulta"
            onChange={(e) => setEntrada(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                preguntar(entrada);
              }
            }}
          />
          <button type="submit" disabled={!entrada.trim()}>
            Buscar
          </button>
        </form>
        <p className="aviso">
          Datos de{" "}
          <a href="https://ojeador.cortesuprema.gov.co/" target="_blank" rel="noopener noreferrer">
            OJEADOR
          </a>
          , Corte Suprema de Justicia. Herramienta no oficial: verifique la providencia completa antes de citarla.
        </p>
      </div>
    </div>
  );
}
