import {
  AlertCircle,
  CalendarDays,
  Columns3,
  Loader2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import type { CalendarEvent, MacroCopertura, MacroImportance } from "@/api/types";
import {
  AgendaCalendario,
  DayDetailPanel,
  FilterStrip,
  type CalendarKindFilter,
  MonthGrid,
  MonthNav,
  WeekGrid,
} from "@/components/calendar";
import { AvvisoCopertura } from "@/components/calendar/AvvisoCopertura";
import { useCalendar } from "@/hooks/useCalendar";
import { useTitoliSeguiti } from "@/hooks/useTitoliSeguiti";
import { soloDeiMieiTitoli } from "@/lib/calendarioMiei";
import {
  buildMonthGrid,
  buildWeekDays,
  formatMonthLabel,
  formatWeekLabel,
  todayISO,
} from "@/lib/calendarMeta";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { SchedePagina } from "@/components/ui/schede-pagina";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { toLocalIsoDate } from "@/lib/localDate";
import { cn } from "@/lib/utils";
import { TitoloPagina } from "@/components/ui/titolo-pagina";
import { DatoFermo } from "@/components/ui/dato-fermo";
import { statoStabile } from "@/lib/query-client";

type CalendarView = "month" | "week";

/* Prominent Month/Week switch — the request asks for a clearly-visible
 * toggle. Segmented control with icon + label per option. */
/* `Opt` used to be declared inside ViewToggle's body, which made it a fresh
 * component type on every render. Pressing "Settimana" changes `view`, so both
 * buttons were destroyed and rebuilt by the very click that selected one —
 * taking focus to <body> with them, and re-announcing aria-pressed on a node
 * the screen reader had not been following. Same defect as DrawingToolbar; see
 * DrawingToolbar.test.tsx for the reproduction. */
const VIEW_OPTIONS = [
  { id: "month", label: "Mese", icon: CalendarDays },
  { id: "week", label: "Settimana", icon: Columns3 },
] as const satisfies readonly { id: CalendarView; label: string; icon: typeof CalendarDays }[];

/* Lo stesso componente delle schede di Segnali, Diagnostica e Superinvestor
   (2026-09-22). Non e' piu' dichiarato nel corpo di un altro componente: il
   difetto descritto sopra resta chiuso. */
function ViewToggle({
  view,
  onChange,
}: {
  view: CalendarView;
  onChange: (v: CalendarView) => void;
}) {
  return (
    <SchedePagina
      voci={VIEW_OPTIONS}
      attiva={view}
      onCambia={onChange}
      etichetta="Vista del calendario"
      className="sm:w-auto"
    />
  );
}

/* ─── CalendarPage — /calendar route ────────────────────────────────────── */
/* Top-level layout (desktop):
 *
 *   ┌─────────────────────────────────────────────────────────────────┐
 *   │  CALENDARIO EVENTI                                              │
 *   │  Maggio 2026 · earnings + macro                                 │
 *   │                                                                 │
 *   │  ◀ Maggio 2026 ▶  [Oggi]            [Tutti][Earnings][Macro]    │
 *   │                                     [Alta][Media][Bassa]        │
 *   ├─────────────────────────────────────────────────────────────────┤
 *   │  Lun  Mar  Mer  Gio  Ven  Sab  Dom                              │
 *   │  ┌──┬──┬──┬──┬──┬──┬──┐                                         │
 *   │  │  │  │  │  │  │  │  │ × 6 weeks                               │
 *   │  └──┴──┴──┴──┴──┴──┴──┘                                         │
 *   ├─────────────────────────────────────────────────────────────────┤
 *   │  Legenda                                                        │
 *   └─────────────────────────────────────────────────────────────────┘
 *
 * Cursor month is held in component state. The fetched range is computed
 * to cover the entire visible 6-week grid (including leading/trailing
 * days of adjacent months) so events on those edges still render even
 * though their cells are dimmed. This means navigating month-to-month
 * usually re-uses the cache for adjacent ranges. */

export default function CalendarPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialDate = searchParams.get("date");
  const parsedDate = initialDate ? new Date(`${initialDate}T12:00:00`) : new Date();
  const initialView = searchParams.get("view");
  const initialKind = searchParams.get("kind");
  const initialImportance = searchParams.get("importance")?.split(",").filter(
    (value): value is MacroImportance => value === "high" || value === "medium" || value === "low",
  );
  // Cursor and filters are initialized from the URL so calendar deep-links are
  // reproducible after reload or sharing. Subsequent changes are serialized below.
  const [cursor, setCursor] = useState<Date>(() =>
    Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate,
  );
  const [view, setView] = useState<CalendarView>(
    initialView === "week" ? "week" : "month",
  );
  const [selectedDate, setSelectedDate] = useState<string | null>(
    searchParams.get("selected") || null,
  );

  // Filters
  const [kind, setKind] = useState<CalendarKindFilter>(
    initialKind === "earnings" || initialKind === "macro" ? initialKind : "all",
  );
  const [importance, setImportance] = useState<Set<MacroImportance>>(
    () => new Set(initialImportance?.length ? initialImportance : ["high", "medium", "low"]),
  );
  // Solo le trimestrali dei tuoi titoli (preferiti e posizioni aperte). Nel
  // link, come gli altri filtri, cosi' la vista si ricarica uguale.
  const [soloMiei, setSoloMiei] = useState<boolean>(searchParams.get("miei") === "1");

  const today = useMemo(() => new Date(), []);

  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    // ⚠️ Il giorno LOCALE, non quello di Greenwich. La riga sotto rilegge con
    // `new Date(`${d}T12:00:00`)`, cioe in locale: scrivere in UTC e leggere
    // in locale sposta il giorno per una finestra larga quanto il fuso — a
    // ovest e la sera, cioe quando un calendario si guarda davvero.
    next.set("date", toLocalIsoDate(cursor));
    next.set("view", view);
    if (kind === "all") next.delete("kind"); else next.set("kind", kind);
    if (importance.size === 3) next.delete("importance");
    else next.set("importance", Array.from(importance).sort().join(","));
    if (selectedDate) next.set("selected", selectedDate); else next.delete("selected");
    if (soloMiei) next.set("miei", "1"); else next.delete("miei");
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true });
  }, [cursor, view, kind, importance, selectedDate, soloMiei, searchParams, setSearchParams]);

  // Fetch range + nav metadata, adapted to the active view. Month view
  // spans the full 6-week grid (so adjacent-month edges still render);
  // week view spans Mon→Fri of the cursor's week.
  const { fromISO, toISO, navLabel, atCurrent, unitLabel } = useMemo(() => {
    if (view === "week") {
      const days = buildWeekDays(cursor);
      const todayWeek = buildWeekDays(today);
      return {
        fromISO: days[0].iso,
        toISO: days[days.length - 1].iso,
        navLabel: formatWeekLabel(days),
        atCurrent: days[0].iso === todayWeek[0].iso,
        unitLabel: "Settimana",
      };
    }
    const grid = buildMonthGrid(cursor.getFullYear(), cursor.getMonth());
    return {
      fromISO: grid[0].iso,
      toISO: grid[grid.length - 1].iso,
      navLabel: formatMonthLabel(cursor),
      atCurrent:
        cursor.getFullYear() === today.getFullYear() &&
        cursor.getMonth() === today.getMonth(),
      unitLabel: "Mese",
    };
  }, [view, cursor, today]);

  const queryParams = useMemo(() => {
    const kinds: Array<"earnings" | "macro"> | undefined =
      kind === "all" ? undefined : kind === "earnings" ? ["earnings"] : ["macro"];
    const importanceArr =
      importance.size === 3 ? undefined : (Array.from(importance) as MacroImportance[]);
    return {
      from: fromISO,
      to: toISO,
      kinds,
      importance: importanceArr,
    };
  }, [fromISO, toISO, kind, importance]);

  const q = statoStabile(useCalendar(queryParams));
  const { titoli, pronto: titoliPronti } = useTitoliSeguiti();
  // ⚠️ Col filtro acceso e la lista dei tuoi titoli non ancora arrivata, la
  // pagina ASPETTA: filtrare su una lista vuota direbbe «nessun evento».
  const inAttesa = q.isLoading || (soloMiei && !titoliPronti);

  // Prev/Next step by one month (month view) or one week (week view) —
  // both scroll the cursor; the range memo above re-derives everything.
  const goPrev = useCallback(
    () =>
      setCursor((d) =>
        view === "week"
          ? new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7)
          : new Date(d.getFullYear(), d.getMonth() - 1, 1),
      ),
    [view],
  );
  const goNext = useCallback(
    () =>
      setCursor((d) =>
        view === "week"
          ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7)
          : new Date(d.getFullYear(), d.getMonth() + 1, 1),
      ),
    [view],
  );
  const goToday = useCallback(() => {
    setCursor(new Date());
    // Also auto-select today so the detail panel pops with the user's
    // most-relevant context.
    setSelectedDate(todayISO());
  }, []);

  const onSelectDate = useCallback((iso: string) => {
    setSelectedDate(iso);
  }, []);

  const onCloseDetail = useCallback(() => setSelectedDate(null), []);

  // Close panel on Escape — drawer dialog convention
  useEffect(() => {
    if (!selectedDate) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedDate(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectedDate]);

  const onImportanceToggle = useCallback((i: MacroImportance) => {
    setImportance((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      // Don't allow zero — at least one tier should always be enabled.
      // If the user just turned off the last one, restore it (the click
      // becomes a no-op).
      if (next.size === 0) next.add(i);
      return next;
    });
  }, []);

  const events: CalendarEvent[] = useMemo(() => {
    const tutti = q.data?.events ?? [];
    return soloMiei ? soloDeiMieiTitoli(tutti, titoli) : tutti;
  }, [q.data?.events, soloMiei, titoli]);
  // Fin dove arriva l'elenco non dipende dal periodo: si tiene l'ultimo letto,
  // o cambiando mese l'avviso sparirebbe e la griglia salterebbe.
  const [copertura, setCopertura] = useState<MacroCopertura[]>([]);
  if (q.data?.macro_copertura && q.data.macro_copertura !== copertura) {
    setCopertura(q.data.macro_copertura);
  }
  const selectedDayEvents = useMemo(
    () => (selectedDate ? events.filter((e) => e.date === selectedDate) : []),
    [events, selectedDate],
  );

  const totalEarnings = useMemo(
    () => events.filter((e) => e.kind === "earnings").length,
    [events],
  );
  const totalMacros = useMemo(
    () => events.filter((e) => e.kind === "macro").length,
    [events],
  );

  const isPanelOpen = selectedDate !== null;
  // Sotto `lg` (1024px) il calendario e' un'agenda e il giorno si apre in un
  // foglio (D-61, D-62): la griglia a sette colonne li' perdeva i nomi, e il
  // pannello compariva sotto la griglia, fuori schermo, come se il tocco non
  // avesse fatto niente. Un ramo in JS e non in CSS: con `hidden` resterebbero
  // montate due copie, entrambe misurate e lette dagli assistivi.
  const sottoLg = useMediaQuery("(max-width: 1023px)");
  // Gli estremi VISIBILI: per il mese solo i suoi giorni, non quelli di bordo
  // che la griglia mostra per completare le righe.
  const periodoAgenda = useMemo(() => {
    if (view === "week") return { da: fromISO, a: toISO };
    const primo = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const ultimo = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    return { da: toLocalIsoDate(primo), a: toLocalIsoDate(ultimo) };
  }, [view, fromISO, toISO, cursor]);

  return (
    // Full-bleed: the calendar fills the entire available width of
    // <main>, both single-column and split (calendar + day-detail
    // panel). Was capped at 100rem (1600px) which left visible empty
    // gutters on wider monitors and made the split layout feel
    // cramped. Layout's `<main>` already supplies the page padding.
    <div className="space-y-5 w-full">
      {/* ── Page header — typographic, editorial. ───────────────────── */}
      <TitoloPagina icona={CalendarDays} titolo="Calendario eventi"
        descrizione="Pubblicazione utili per i titoli monitorati e principali appuntamenti macro. Cliccare su una giornata per il dettaglio completo." />

      {/* ── Control bar — view switch + period nav (left) + filters
            (right). ──────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <ViewToggle view={view} onChange={setView} />
          <MonthNav
            label={navLabel}
            onPrev={goPrev}
            onNext={goNext}
            onToday={goToday}
            atCurrent={atCurrent}
            unitLabel={unitLabel}
          />
        </div>
        <FilterStrip
          kind={kind}
          onKindChange={setKind}
          importance={importance}
          onImportanceToggle={onImportanceToggle}
          importanceDisabled={kind === "earnings"}
          soloMiei={soloMiei}
          onSoloMieiChange={setSoloMiei}
          soloMieiDisabled={kind === "macro"}
        />
      </div>

      {/* ── Status strip — running counts + load/error indicators. ──── */}
      <div className="flex items-center gap-3 px-1 text-[0.7353rem] font-mono uppercase tracking-[0.16em] text-muted-foreground">
        <DatoFermo q={q} />
        {inAttesa ? (
          <span className="inline-flex items-center gap-1.5">
            <Loader2 className="h-3 w-3 animate-spin" />
            Caricamento eventi…
          </span>
        ) : q.isError ? (
          <span role="alert" className="inline-flex flex-wrap items-center gap-1.5 text-destructive">
            <AlertCircle className="h-3 w-3" aria-hidden />
            Errore nel caricamento
            <button type="button" onClick={() => q.refetch()} disabled={q.isFetching}
              className="min-h-6 font-semibold uppercase underline underline-offset-2 disabled:opacity-50">
              Riprova
            </button>
          </span>
        ) : (
          <>
            <span className="tabular-nums">
              <span className="text-foreground/80 font-bold">
                {totalEarnings}
              </span>{" "}
              earnings
            </span>
            <span className="opacity-30">/</span>
            <span className="tabular-nums">
              <span className="text-foreground/80 font-bold">
                {totalMacros}
              </span>{" "}
              macro
            </span>
            <span className="opacity-30">·</span>
            <span className="tabular-nums">
              {fromISO} — {toISO}
            </span>
          </>
        )}
      </div>

      {/* ── Split layout: calendar grid (left) + day-detail panel (right).
            The panel slides in by claiming a column when a date is
            selected. We use CSS grid with two column templates so the
            calendar shrinks gracefully and the panel mounts/unmounts
            without disrupting the grid above.

            On mobile (md:): always single column — the panel renders
            below the grid (acceptable since the calendar is also
            scrollable vertically there). */}
      <div
        className={cn(
          "grid gap-5 transition-[grid-template-columns] duration-300 ease-out",
          isPanelOpen
            ? // Two-column on lg+: 3fr / 2fr split (calendar 60% / panel 40%).
              // On md, panel below at full width.
              "grid-cols-1 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
            : "grid-cols-1",
        )}
      >
        {/* Calendar column — wraps the grid, empty-state, and the legend.
            Wrapping into one column keeps these aligned with each other
            when the panel is open. */}
        <div className="space-y-5 min-w-0">
          {kind !== "earnings" && (
            <AvvisoCopertura
              voci={copertura.filter((v) => importance.has(v.importance))}
              finoA={periodoAgenda.a}
            />
          )}

          {sottoLg ? (
            <AgendaCalendario
              events={events}
              daISO={periodoAgenda.da}
              aISO={periodoAgenda.a}
              selectedDate={selectedDate}
              onSelectDate={onSelectDate}
              isLoading={inAttesa}
            />
          ) : view === "week" ? (
            <WeekGrid
              cursor={cursor}
              events={events}
              selectedDate={selectedDate}
              onSelectDate={onSelectDate}
              isLoading={inAttesa}
            />
          ) : (
            <MonthGrid
              cursor={cursor}
              events={events}
              selectedDate={selectedDate}
              onSelectDate={onSelectDate}
              isLoading={inAttesa}
            />
          )}

          {!inAttesa && !q.isError && events.length === 0 && (
            <div className="rounded-xl border border-dashed bg-muted/20 px-6 py-10 text-center text-sm text-muted-foreground">
              {soloMiei
                ? `Nessuna trimestrale dei tuoi titoli ${view === "week" ? "questa settimana" : "questo mese"}.`
                : `Nessun evento ${view === "week" ? "questa settimana" : "questo mese"}.`}
            </div>
          )}
        </div>

        {/* Detail-panel column — sticky on lg so it stays visible while the
            calendar scrolls; gives the user a stable surface to read. */}
        {isPanelOpen && !sottoLg && (
          <div className="lg:sticky lg:top-4 lg:self-start lg:max-h-[calc(100vh-5rem)] min-w-0">
            <DayDetailPanel
              date={selectedDate}
              events={selectedDayEvents}
              onClose={onCloseDetail}
            />
          </div>
        )}
      </div>
      {sottoLg && (
        <Dialog open={isPanelOpen} onOpenChange={(aperto) => { if (!aperto) onCloseDetail(); }}>
          <DialogContent pienoSuTelefono titoloFisso="Eventi del giorno" className="p-0">
            <DialogTitle className="sr-only">Eventi del giorno</DialogTitle>
            <DayDetailPanel date={selectedDate} events={selectedDayEvents} onClose={onCloseDetail} chiudiProprio={false} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
