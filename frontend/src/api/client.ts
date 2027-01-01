export class ApiError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(`HTTP ${status}: ${detail}`);
    this.status = status;
    this.detail = detail;
  }
}

/** Oltre questo una lettura si considera persa (FA-249): la piu' lenta misurata
 *  e' di 6,4 s. Solo le GET: una scrittura puo' durare, e interromperla non
 *  dice se e' avvenuta. `setTimeout` e non `AbortSignal.timeout`, che gli
 *  orologi finti dei test non fanno avanzare. */
const SCADENZA_MS = 20_000;
/** L'eccezione: le letture che aspettano un terzo. Il server da' a eToro 20 s
 *  piu' le attese sui 429, poi risponde con l'ultimo dato: annullare prima lo
 *  butterebbe via. Lo stesso per un aggiornamento forzato da Yahoo. */
const SCADENZA_LENTA_MS = 60_000;
const LENTE = /^\/api\/etoro\/|[?&]force=true/;

export async function api<T>(
  path: string,
  init?: RequestInit & { signal?: AbortSignal }
): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (init?.method && init.method.toUpperCase() !== "GET") return richiesta<T>(path, init, headers);

  const fine = new AbortController();
  const annulla = () => fine.abort(init?.signal?.reason);
  if (init?.signal?.aborted) annulla();
  init?.signal?.addEventListener("abort", annulla);
  const scadenza = setTimeout(
    () => fine.abort(new DOMException("La richiesta e' scaduta", "TimeoutError")),
    LENTE.test(path) ? SCADENZA_LENTA_MS : SCADENZA_MS,
  );
  try {
    return await richiesta<T>(path, { ...init, signal: fine.signal }, headers);
  } finally {
    clearTimeout(scadenza);
    init?.signal?.removeEventListener("abort", annulla);
  }
}

async function richiesta<T>(path: string, init: RequestInit | undefined, headers: Headers): Promise<T> {
  const resp = await fetch(path, {
    ...init,
    headers,
    credentials: "same-origin",
  });
  if (!resp.ok) {
    let detail = resp.statusText;
    try {
      const data = await resp.json();
      detail = data.detail ?? detail;
    } catch {
      /* ignore */
    }
    throw new ApiError(resp.status, detail);
  }
  if (resp.status === 204) return undefined as T;
  return (await resp.json()) as T;
}
