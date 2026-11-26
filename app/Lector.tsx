"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Providencia } from "@/lib/consulta";
import type { Documento } from "@/lib/documento";
import {
  NOMBRE_SECCION,
  patron,
  resumenGeneral,
  resumenPorPalabras,
  sentido,
  terminosDe,
  type Pasaje,
} from "@/lib/resumen";

const BACKEND = "https://buscadorjurisprudenciabackend.cortesuprema.gov.co";
const pdf = (u: string) => `${BACKEND}/document/descargar?path=${encodeURIComponent(u)}`;
const capital = (s: string) => (s ? s.charAt(0) + s.slice(1).toLowerCase() : "");
const fechaLarga = (f: string) =>
  f ? new Date(`${f}T12:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" }) : "";

type Pestana = "resumen" | "palabras" | "decision" | "texto";

// Las providencias no cambian: se guardan mientras la página esté abierta.
const cache = new Map<string, Promise<Documento>>();
function cargar(ubicacion: string): Promise<Documento> {
  let p = cache.get(ubicacion);
  if (!p) {
    p = fetch(`/api/documento?path=${encodeURIComponent(ubicacion)}`).then(async (r) => {
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? `Error ${r.status}`);
      return d as Documento;
    });
    p.catch(() => cache.delete(ubicacion));
    cache.set(ubicacion, p);
  }
  return p;
}

/** Resalta los términos dentro de un texto. */
function Marcado({ texto, re }: { texto: string; re: RegExp | null }) {
  if (!re) return <>{texto}</>;
  const partes: ReactNode[] = [];
  let ultimo = 0;
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto))) {
    if (m.index > ultimo) partes.push(texto.slice(ultimo, m.index));
    partes.push(<mark key={m.index}>{m[0]}</mark>);
    ultimo = m.index + m[0].length;
    if (m[0].length === 0) re.lastIndex++;
  }
  partes.push(texto.slice(ultimo));
  return <>{partes}</>;
}

function unir(terminos: string[]): RegExp | null {
  const ts = terminos.filter(Boolean);
  if (!ts.length) return null;
  return new RegExp(ts.map((t) => patron(t).source).join("|"), "giu");
}

function citaDe(p: Providencia) {
  const cui = p.cui || p.radicado_cui;
  const sala = p.sala === "PLENA" ? "Sala Plena" : `Sala de Casación ${capital(p.sala)}`;
  return [
    `Corte Suprema de Justicia, ${sala}`,
    `${capital(p.tipo)} ${p.numerador} de ${fechaLarga(p.fecha)}`,
    p.ponente ? `M. P. ${p.ponente.replace(/^DRA? /, "")}` : "",
    cui ? `Rad. ${cui}` : "",
  ]
    .filter(Boolean)
    .join(", ") + ".";
}

export default function Lector({
  p,
  terminosIniciales,
  onCerrar,
}: {
  p: Providencia;
  terminosIniciales: string[];
  onCerrar: () => void;
}) {
  const [doc, setDoc] = useState<Documento | null>(null);
  const [error, setError] = useState("");
  const [intento, setIntento] = useState(0);
  const [pestana, setPestana] = useState<Pestana>(terminosIniciales.length ? "palabras" : "resumen");
  const [terminos, setTerminos] = useState<string[]>(terminosIniciales);
  const [nuevo, setNuevo] = useState("");
  const [buscarTexto, setBuscarTexto] = useState("");
  const [actual, setActual] = useState(0);
  const [verTodas, setVerTodas] = useState(false);
  const [aviso, setAviso] = useState("");
  const [destino, setDestino] = useState<number | null>(null);
  const cuerpoRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setDoc(null);
    setError("");
    let vivo = true;
    cargar(p.ubicacion)
      .then((d) => vivo && setDoc(d))
      .catch((e) => vivo && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      vivo = false;
    };
  }, [p.ubicacion, intento]);

  // Bloquea el desplazamiento de la página de fondo y enfoca el panel.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && onCerrar();
    window.addEventListener("keydown", tecla);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", tecla);
    };
  }, [onCerrar]);

  const general = useMemo(() => (doc ? resumenGeneral(doc) : null), [doc]);
  const porPalabras = useMemo(() => (doc ? resumenPorPalabras(doc, terminos) : null), [doc, terminos]);
  const reTerminos = useMemo(() => unir(terminos), [terminos]);
  const terminosBusqueda = useMemo(() => (buscarTexto.trim() ? [buscarTexto.trim()] : terminos), [buscarTexto, terminos]);
  const reTexto = useMemo(() => unir(terminosBusqueda), [terminosBusqueda]);
  const s = sentido(p.decision, doc?.resuelve ?? p.resuelve);

  // Total de coincidencias en el texto completo (para "3 de 41").
  const totalTexto = useMemo(() => {
    if (!doc || !reTexto) return 0;
    return doc.parrafos.reduce((a, x) => a + (x.t.match(reTexto)?.length ?? 0), 0);
  }, [doc, reTexto]);

  useEffect(() => setActual(0), [reTexto]);

  // Lleva la vista a una coincidencia o a un párrafo.
  useEffect(() => {
    if (pestana !== "texto" || !cuerpoRef.current) return;
    requestAnimationFrame(() => {
      const raiz = cuerpoRef.current;
      if (!raiz) return;
      raiz.querySelectorAll(".actual").forEach((el) => el.classList.remove("actual"));
      if (destino !== null) {
        const el = raiz.querySelector(`[data-i="${destino}"]`);
        el?.scrollIntoView({ block: "center" });
        el?.classList.add("destello");
        setTimeout(() => el?.classList.remove("destello"), 1600);
        setDestino(null);
        return;
      }
      const marcas = raiz.querySelectorAll("mark");
      const el = marcas[actual];
      if (el) {
        el.classList.add("actual");
        el.scrollIntoView({ block: "center" });
      }
    });
  }, [pestana, actual, destino, reTexto, doc]);

  function irAlTexto(i: number) {
    setDestino(i);
    setPestana("texto");
  }

  function agregar(t: string) {
    const nuevos = terminosDe(t);
    if (nuevos.length) setTerminos((prev) => [...new Set([...prev, ...nuevos])]);
    setNuevo("");
  }

  async function copiar(texto: string, mensaje: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setAviso(mensaje);
    } catch {
      setAviso("No se pudo copiar");
    }
    setTimeout(() => setAviso(""), 1800);
  }

  function textoResumen() {
    if (!general) return citaDe(p);
    return [
      citaDe(p),
      "",
      "El caso:",
      ...general.caso.map((f) => `- ${f.t}`),
      "",
      "Lo que analizó la Corte:",
      ...general.analisis.map((f) => `- ${f.t}`),
      "",
      "Decisión:",
      ...general.decision.map((d) => `- ${d}`),
    ].join("\n");
  }

  const enlace = () => {
    const u = new URL(window.location.href);
    u.search = "";
    u.searchParams.set("leer", p.numerador);
    if (terminos.length) u.searchParams.set("q", terminos.join(" "));
    return u.toString();
  };

  const Pasajes = ({ items, re }: { items: Pasaje[]; re: RegExp | null }) => (
    <ul className="pasajes">
      {items.map((f) => (
        <li key={f.pos}>
          <span className="pasaje-sec">{NOMBRE_SECCION[f.s]}</span>
          <p>
            <Marcado texto={f.t} re={re} />
          </p>
          <button className="lector-link" onClick={() => irAlTexto(f.i)}>
            Ver en el texto
          </button>
        </li>
      ))}
    </ul>
  );

  const indice = useMemo(() => {
    if (!doc) return [];
    const vistos = new Set<string>();
    return doc.parrafos
      .map((x, i) => ({ ...x, i }))
      .filter((x) => x.titulo && !vistos.has(x.s) && vistos.add(x.s));
  }, [doc]);

  const menciones = porPalabras?.menciones ?? [];

  return (
    <div className="lector-fondo" onClick={onCerrar}>
      <aside
        ref={panelRef}
        tabIndex={-1}
        className="lector"
        role="dialog"
        aria-modal="true"
        aria-label={`Providencia ${p.numerador}`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="lector-cab">
          <div className="lector-titulo">
            <h2>{p.numerador}</h2>
            {s && <span className={`sentido sentido-${s.tono}`}>{s.etiqueta}</span>}
            <button className="lector-cerrar" onClick={onCerrar} aria-label="Cerrar">
              ×
            </button>
          </div>
          <p className="lector-meta">
            <span className={`sala sala-${p.sala.toLowerCase()}`}>{capital(p.sala)}</span>
            <span>{capital(p.clase ?? p.clase_actuacion ?? p.tipo)}</span>
            <span>{fechaLarga(p.fecha)}</span>
            {p.ponente && <span>M. P. {p.ponente.replace(/^DRA? /, "")}</span>}
          </p>
          <div className="lector-acciones">
            <button onClick={() => copiar(citaDe(p), "Cita copiada")}>Copiar cita</button>
            <button onClick={() => copiar(textoResumen(), "Resumen copiado")} disabled={!general}>
              Copiar resumen
            </button>
            <button onClick={() => copiar(enlace(), "Enlace copiado")}>Compartir</button>
            <a href={pdf(p.ubicacion)} target="_blank" rel="noopener noreferrer">
              PDF oficial
            </a>
            {aviso && (
              <span className="lector-aviso" role="status">
                {aviso}
              </span>
            )}
          </div>
          <nav className="pestanas" role="tablist">
            {(
              [
                ["resumen", "Resumen"],
                ["palabras", "Por palabras"],
                ["decision", "Decisión"],
                ["texto", "Texto completo"],
              ] as [Pestana, string][]
            ).map(([k, n]) => (
              <button key={k} role="tab" aria-selected={pestana === k} onClick={() => setPestana(k)}>
                {n}
                {k === "palabras" && porPalabras && menciones.length > 0 && <span className="pestana-n">{menciones.length}</span>}
              </button>
            ))}
          </nav>
        </header>

        <div className="lector-cuerpo" ref={cuerpoRef}>
          {!doc && !error && (
            <div className="cargando-doc" aria-busy="true">
              <p>Leyendo la providencia completa…</p>
              <span className="esqueleto" />
              <span className="esqueleto" />
              <span className="esqueleto corto" />
            </div>
          )}
          {error && (
            <div className="error-doc">
              <p className="error">No se pudo leer el texto completo: {error}</p>
              <button className="btn-borde" onClick={() => setIntento((n) => n + 1)}>
                Reintentar
              </button>
              {p.fragmento && (
                <>
                  <h4>Fragmento disponible</h4>
                  <p className="serif">{p.fragmento}</p>
                </>
              )}
            </div>
          )}

          {doc && general && pestana === "resumen" && (
            <>
              <dl className="ficha-grid">
                {doc.partes.demandante && (
                  <div>
                    <dt>{doc.partes.demandado ? "Demandante o accionante" : "Recurrente"}</dt>
                    <dd>{doc.partes.demandante}</dd>
                  </div>
                )}
                {doc.partes.demandado && (
                  <div>
                    <dt>Contra</dt>
                    <dd>{doc.partes.demandado}</dd>
                  </div>
                )}
                {(p.cui || p.radicado_cui) && (
                  <div>
                    <dt>Radicado</dt>
                    <dd className="tabular">{p.cui || p.radicado_cui}</dd>
                  </div>
                )}
                <div>
                  <dt>Extensión</dt>
                  <dd>
                    {doc.paginas} págs. · {doc.palabras.toLocaleString("es-CO")} palabras · ~{Math.max(1, Math.round(doc.palabras / 230))} min de
                    lectura
                  </dd>
                </div>
                {p.tema && (
                  <div className="ancho">
                    <dt>Tema</dt>
                    <dd>{p.tema.split(">>").map((t) => capital(t.trim())).join(" › ")}</dd>
                  </div>
                )}
              </dl>

              <section className="res-bloque">
                <h3>El caso</h3>
                <Pasajes items={general.caso} re={reTerminos} />
              </section>
              <section className="res-bloque">
                <h3>Lo que analizó la Corte</h3>
                {general.analisis.length ? (
                  <Pasajes items={general.analisis} re={reTerminos} />
                ) : (
                  <p className="tenue">No se identificó la sección de consideraciones en este documento.</p>
                )}
              </section>
              <section className="res-bloque">
                <h3>Decisión</h3>
                <ol className="ordenes">
                  {general.decision.slice(0, 4).map((d, k) => (
                    <li key={k}>{d}</li>
                  ))}
                </ol>
                {general.decision.length > 4 && (
                  <button className="lector-link" onClick={() => setPestana("decision")}>
                    Ver las {general.decision.length} órdenes
                  </button>
                )}
              </section>
              {!!p.normas?.length && (
                <section className="res-bloque">
                  <h3>Normas citadas</h3>
                  <div className="chips">
                    {p.normas.map((n) => (
                      <button key={n} className="chip" onClick={() => { agregar(`"${n.replace(/^el\s+/i, "")}"`); setPestana("palabras"); }}>
                        {n}
                      </button>
                    ))}
                  </div>
                </section>
              )}
              <p className="nota">
                Resumen extractivo: son frases textuales de la providencia elegidas automáticamente. Verifique el texto completo antes de
                citar.
              </p>
            </>
          )}

          {doc && porPalabras && pestana === "palabras" && (
            <>
              <form
                className="terminos"
                onSubmit={(e) => {
                  e.preventDefault();
                  agregar(nuevo);
                }}
              >
                {terminos.map((t) => {
                  const n = porPalabras.conteo.find((c) => c.termino === t)?.n ?? 0;
                  return (
                    <span key={t} className={`termino${n ? "" : " sin"}`}>
                      {t} <b>{n}</b>
                      <button type="button" aria-label={`Quitar ${t}`} onClick={() => setTerminos(terminos.filter((x) => x !== t))}>
                        ×
                      </button>
                    </span>
                  );
                })}
                <input
                  value={nuevo}
                  onChange={(e) => setNuevo(e.target.value)}
                  placeholder={terminos.length ? "Agregar palabra…" : 'Escriba palabras o "frases exactas"'}
                  aria-label="Agregar palabra para resumir"
                />
              </form>
              {!terminos.length && (
                <p className="tenue">
                  Escriba palabras (por ejemplo: <i>traslado</i>, <i>medicamentos</i>, <i>&quot;consulta previa&quot;</i>) y verá los pasajes que
                  mejor las explican y cada vez que aparecen.
                </p>
              )}
              {terminos.length > 0 && (
                <>
                  <section className="res-bloque">
                    <h3>
                      Pasajes clave <span className="cuenta">{porPalabras.pasajes.length}</span>
                    </h3>
                    {porPalabras.pasajes.length ? (
                      <Pasajes items={porPalabras.pasajes} re={reTerminos} />
                    ) : (
                      <p className="tenue">Ninguna de estas palabras aparece en la providencia.</p>
                    )}
                  </section>
                  {menciones.length > 0 && (
                    <section className="res-bloque">
                      <h3>
                        Todas las menciones <span className="cuenta">{menciones.length}</span>
                      </h3>
                      <ul className="menciones">
                        {(verTodas ? menciones : menciones.slice(0, 12)).map((m, k) => (
                          <li key={k}>
                            <button onClick={() => irAlTexto(m.i)}>
                              <span className="pasaje-sec">{NOMBRE_SECCION[m.s]}</span>
                              <span>
                                {m.antes}
                                <mark>{m.texto}</mark>
                                {m.despues}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                      {menciones.length > 12 && (
                        <button className="lector-link" onClick={() => setVerTodas(!verTodas)}>
                          {verTodas ? "Ver menos" : `Ver las ${menciones.length}`}
                        </button>
                      )}
                    </section>
                  )}
                </>
              )}
            </>
          )}

          {doc && general && pestana === "decision" && (
            <section className="res-bloque">
              {s && (
                <p className="decision-sentido">
                  Sentido de la decisión: <span className={`sentido sentido-${s.tono}`}>{s.etiqueta}</span>
                </p>
              )}
              <ol className="ordenes grande">
                {general.decision.map((d, k) => (
                  <li key={k}>
                    <Marcado texto={d} re={reTerminos} />
                  </li>
                ))}
              </ol>
              {!general.decision.length && <p className="tenue">No se encontró la parte resolutiva en el documento.</p>}
            </section>
          )}

          {doc && pestana === "texto" && (
            <>
              <div className="buscador-texto">
                <input
                  value={buscarTexto}
                  onChange={(e) => setBuscarTexto(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && totalTexto) {
                      e.preventDefault();
                      setActual((a) => (e.shiftKey ? (a - 1 + totalTexto) % totalTexto : (a + 1) % totalTexto));
                    }
                  }}
                  placeholder={terminos.length ? `Buscar en el texto (resaltando: ${terminos.join(", ")})` : "Buscar en el texto…"}
                  aria-label="Buscar en el texto completo"
                />
                <span className="tabular">{totalTexto ? `${actual + 1} de ${totalTexto}` : reTexto ? "0" : ""}</span>
                <button disabled={!totalTexto} onClick={() => setActual((a) => (a - 1 + totalTexto) % totalTexto)} aria-label="Anterior">
                  ↑
                </button>
                <button disabled={!totalTexto} onClick={() => setActual((a) => (a + 1) % totalTexto)} aria-label="Siguiente">
                  ↓
                </button>
              </div>
              {indice.length > 1 && (
                <div className="chips indice">
                  {indice.map((x) => (
                    <button key={x.i} className="chip" onClick={() => setDestino(x.i)}>
                      {NOMBRE_SECCION[x.s]}
                    </button>
                  ))}
                </div>
              )}
              <article className="texto-completo">
                {doc.parrafos.map((x, i) => (
                  <Fragment key={i}>
                    {x.titulo ? (
                      <h4 data-i={i}>{x.t}</h4>
                    ) : (
                      <p data-i={i} className={x.s === "decision" ? "resolutivo" : undefined}>
                        <Marcado texto={x.t} re={reTexto} />
                      </p>
                    )}
                  </Fragment>
                ))}
              </article>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
