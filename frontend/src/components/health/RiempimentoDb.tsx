import { Database, HardDrive } from "lucide-react";

import { CATEGORICA } from "@/lib/coloriGrafico";
import { cn } from "@/lib/utils";

/* ─── Quanto e' pieno il database (2026-12-01) ─────────────────────────────
 *
 * Prima la scheda mostrava «app.db 387,5 MB · SQLite WAL»: in produzione era
 * il file SQLite rimasto dal passaggio a Postgres, fermo a luglio. Ora:
 *
 *   anello    il database contro la capacita' dichiarata del suo volume;
 *   barra     di che cosa e' fatto, tabella per tabella;
 *   disco     il limite fisico vero: `local-path` non fa rispettare la
 *             capacita' dichiarata, il disco del nodo si'.
 *
 * Soglie dell'anello: sotto il 70% normale, fino all'85% attenzione, oltre
 * pericolo. Classi letterali per il purger di Tailwind. */

export type MisuraDb = {
  motore?: string | null;
  byte?: number | null;
  capacita_byte?: number | null;
  tabelle?: { nome: string; byte: number }[];
  disco?: { totale_byte: number; usato_byte: number } | null;
  size_mb?: number;
};

const NUM = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });

export function dimensione(byte: number): string {
  const unita = ["B", "KB", "MB", "GB", "TB"];
  let v = byte;
  let i = 0;
  while (v >= 1024 && i < unita.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${NUM.format(v)} ${unita[i]}`;
}

export function livello(quota: number): "ok" | "attenzione" | "pericolo" {
  return quota >= 0.85 ? "pericolo" : quota >= 0.7 ? "attenzione" : "ok";
}

const TRATTO: Record<ReturnType<typeof livello>, string> = {
  ok: "stroke-sky-500 dark:stroke-sky-400",
  attenzione: "stroke-amber-500 dark:stroke-amber-400",
  pericolo: "stroke-red-600 dark:stroke-red-400",
};

const BARRA: Record<ReturnType<typeof livello>, string> = {
  ok: "bg-sky-500/80 dark:bg-sky-400/70",
  attenzione: "bg-amber-500/80 dark:bg-amber-400/70",
  pericolo: "bg-red-600/80 dark:bg-red-400/70",
};

function Anello({ quota }: { quota: number }) {
  const r = 34;
  const giro = 2 * Math.PI * r;
  const pieno = Math.min(1, Math.max(0, quota));
  return (
    <svg viewBox="0 0 80 80" className="h-24 w-24 shrink-0 -rotate-90" aria-hidden>
      <circle cx="40" cy="40" r={r} fill="none" strokeWidth="9" className="stroke-muted" />
      <circle cx="40" cy="40" r={r} fill="none" strokeWidth="9" strokeLinecap="round"
        className={cn("transition-[stroke-dasharray] duration-700", TRATTO[livello(quota)])}
        strokeDasharray={`${pieno * giro} ${giro}`} />
    </svg>
  );
}

export function RiempimentoDb({ db }: { db: MisuraDb }) {
  const byte = db.byte ?? (db.size_mb ? db.size_mb * 1024 * 1024 : null);
  const capacita = db.capacita_byte ?? null;
  const quota = byte != null && capacita ? byte / capacita : null;
  const tabelle = db.tabelle ?? [];
  const nelleTabelle = tabelle.reduce((s, t) => s + t.byte, 0);
  const altro = byte != null ? Math.max(0, byte - nelleTabelle) : 0;
  const disco = db.disco;
  const quotaDisco = disco ? disco.usato_byte / disco.totale_byte : null;
  const postgres = db.motore === "postgresql";

  return (
    <div className="space-y-3 py-3 px-4 bg-muted/10">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium inline-flex items-center gap-1.5">
          <Database className="h-4 w-4" />
          {postgres ? "PostgreSQL" : db.motore === "sqlite" ? "SQLite" : "Database"}
        </span>
        <span className="text-[0.7059rem] text-muted-foreground">
          {postgres ? "backup giornaliero + WAL continuo" : ""}
        </span>
      </div>

      {byte == null ? (
        <p className="text-[0.7059rem] text-muted-foreground">Dimensione non disponibile in questo momento.</p>
      ) : (
        <div className="flex items-center gap-4">
          {quota != null && (
            <div className="relative" role="img"
              aria-label={`Database al ${NUM.format(quota * 100)}% della capacità dichiarata: ${dimensione(byte)} su ${dimensione(capacita!)}`}>
              <Anello quota={quota} />
              <div className="absolute inset-0 flex flex-col items-center justify-center leading-tight">
                <span className="text-lg font-bold tabular-nums">{NUM.format(quota * 100)}%</span>
                <span className="text-[0.6471rem] text-muted-foreground">pieno</span>
              </div>
            </div>
          )}
          <dl className="min-w-0 flex-1 space-y-1 text-[0.7353rem]">
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Occupato</dt>
              <dd className="font-mono tabular-nums">{dimensione(byte)}</dd>
            </div>
            {capacita != null && (
              <>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Dimensione massima</dt>
                  <dd className="font-mono tabular-nums">{dimensione(capacita)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">Libero</dt>
                  <dd className="font-mono tabular-nums">{dimensione(Math.max(0, capacita - byte))}</dd>
                </div>
              </>
            )}
          </dl>
        </div>
      )}

      {byte != null && tabelle.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            {tabelle.map((t, i) => (
              <div key={t.nome} style={{ width: `${(t.byte / byte) * 100}%`, backgroundColor: CATEGORICA[i % CATEGORICA.length] }} />
            ))}
            {altro > 0 && <div className="bg-muted-foreground/30" style={{ width: `${(altro / byte) * 100}%` }} />}
          </div>
          <ul className="grid grid-cols-1 gap-x-3 gap-y-0.5 text-[0.6765rem] sm:grid-cols-2" aria-label="Le tabelle più grandi">
            {tabelle.map((t, i) => (
              <li key={t.nome} className="flex min-w-0 items-center gap-1.5">
                <span className="h-2 w-2 shrink-0 rounded-sm" style={{ backgroundColor: CATEGORICA[i % CATEGORICA.length] }} aria-hidden />
                <span className="min-w-0 flex-1 truncate font-mono" title={t.nome}>{t.nome}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{dimensione(t.byte)}</span>
              </li>
            ))}
            {altro > 0 && (
              <li className="flex min-w-0 items-center gap-1.5">
                <span className="h-2 w-2 shrink-0 rounded-sm bg-muted-foreground/30" aria-hidden />
                <span className="min-w-0 flex-1 truncate">altro</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{dimensione(altro)}</span>
              </li>
            )}
          </ul>
        </div>
      )}

      {disco && quotaDisco != null && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[0.7059rem]">
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <HardDrive className="h-3 w-3" aria-hidden /> Disco del nodo (limite fisico)
            </span>
            <span className="font-mono tabular-nums">
              {dimensione(disco.usato_byte)} / {dimensione(disco.totale_byte)} · {NUM.format(quotaDisco * 100)}%
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className={cn("h-full rounded-full", BARRA[livello(quotaDisco)])} style={{ width: `${quotaDisco * 100}%` }} />
          </div>
        </div>
      )}
    </div>
  );
}
