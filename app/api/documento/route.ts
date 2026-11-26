// Texto completo y estructurado de una providencia (para el lector y los resúmenes).
// Las providencias publicadas no cambian, así que la respuesta se guarda en caché.
import { leerDocumento } from "@/lib/documento";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: Request) {
  const ubicacion = new URL(req.url).searchParams.get("path") ?? "";
  if (!ubicacion || ubicacion.length > 400 || /[\r\n]|:\/\//.test(ubicacion)) {
    return Response.json({ error: "Ubicación de providencia no válida" }, { status: 400 });
  }
  try {
    const doc = await leerDocumento(ubicacion);
    return Response.json(doc, {
      headers: { "Cache-Control": "public, s-maxage=2592000, stale-while-revalidate=31536000" },
    });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
