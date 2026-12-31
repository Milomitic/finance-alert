import {
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NavbarSearch } from "@/components/NavbarSearch";
import { BarraInferiore } from "@/components/BarraInferiore";
import { useTestataNascosta } from "@/hooks/useTestataNascosta";
import { useRitornoInPrimoPiano } from "@/hooks/useRitornoInPrimoPiano";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { UsoPagineReporter } from "@/components/UsoPagineReporter";
import { ScanProgressToast } from "@/components/ScanProgressToast";
import { ScoreRecomputeToast } from "@/components/ScoreRecomputeToast";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useLogout, useMe } from "@/hooks/useAuth";
import { useScrollRestoration } from "@/hooks/useScrollRestoration";
import { useTheme, type Theme } from "@/hooks/useTheme";
import { NAV, NAV_GROUPS } from "@/lib/nav";
import { cn } from "@/lib/utils";



/** The nav link list — shared verbatim by the desktop sidebar and the
 *  mobile drawer so there's a single source of truth for entries +
 *  active styling. `onNavigate` lets the mobile drawer close itself
 *  the moment a link is tapped. When `collapsed` the desktop rail
 *  renders icons only (labels hidden, full label moved to the hover
 *  tooltip + accessible label) so navigation stays usable at w-16. */
function NavList({
  onNavigate,
  collapsed = false,
}: {
  onNavigate?: () => void;
  collapsed?: boolean;
}) {
  return (
    <nav className="flex flex-1 flex-col gap-1 p-3 overflow-y-auto min-h-0">
      {NAV_GROUPS.map((group, gi) => (
        <div
          key={group.label ?? `anchor-${gi}`}
          // Gruppo VERO, non solo disegnato: con `aria-label` un lettore di
          // schermo annuncia «Analisi, gruppo» invece di leggere nove voci di
          // seguito, che e' esattamente la piattezza che questa voce corregge.
          role={group.label ? "group" : undefined}
          aria-label={group.label ?? undefined}
          className="flex flex-col gap-1"
        >
          {/* ⚠️ Un gruppo SENZA etichetta che segue uno etichettato porta
              comunque un confine. Trovato dalla verifica a schermo: nel DOM
              `Diagnostica` e fuori da ogni gruppo — il test lo asserisce e
              passa — ma resa senza stacco, subito sotto `Posizioni`, si LEGGE
              come l'ultima voce di Monitoraggio. Struttura giusta, lettura
              sbagliata, ed e esattamente la classe di difetto che il quinto
              criterio di chiusura del piano affida a chi guarda.
              Il primo gruppo non ne porta: sopra non c'e niente da separare. */}
          {!group.label && gi > 0 && (
            <Separator data-nav-separator="true" className="my-1.5" />
          )}
          {group.label &&
            (collapsed ? (
              // Nel binario a 64px un'intestazione di testo sarebbe
              // illeggibile: resta il confine, che e' la meta dell'informazione
              // che l'intestazione porta.
              <Separator data-nav-separator="true" className="my-1.5" />
            ) : (
              <div className="px-3 pt-3 pb-1 text-[0.65rem] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                {group.label}
              </div>
            ))}
          {group.items.map((entry) => {
        const Icon = entry.icon;
        const base = cn(
          "flex items-center rounded text-base transition-colors",
          collapsed ? "justify-center px-0 py-2.5" : "gap-2 px-3 py-2",
        );
        if (!entry.enabled) {
          return (
            <span
              key={entry.to}
              title={`${entry.label} — Disponibile nelle prossime fasi`}
              className={cn(base, "cursor-not-allowed text-muted-foreground")}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && entry.label}
            </span>
          );
        }
        return (
          <NavLink
            key={entry.to}
            to={entry.to}
            end={entry.to === "/"}
            onClick={onNavigate}
            // Title only when collapsed — expanded shows the label inline,
            // so a tooltip would be redundant noise.
            title={collapsed ? entry.label : undefined}
            aria-label={collapsed ? entry.label : undefined}
            className={({ isActive }) =>
              cn(
                base,
                isActive
                  ? "bg-primary text-primary-foreground"
                  : "text-foreground hover:bg-accent",
              )
            }
          >
            <Icon className="h-4 w-4 shrink-0" />
            {!collapsed && entry.label}
          </NavLink>
        );
          })}
        </div>
      ))}
    </nav>
  );
}

function SidebarBrand() {
  return (
    <div className="px-5 py-4">
      <p className="text-base font-semibold">Finance Alert</p>
      <p className="text-xs text-muted-foreground">v0.1 — Fase 1</p>
    </div>
  );
}

/** Light/dark theme switch — icon-only (no text label), lives in the sidebar
 *  footer. Sun when dark (→ switch to light), Moon when light. The accessible
 *  name lives on title/aria-label so the icon alone stays unambiguous. */
function ThemeToggleButton({
  theme,
  onToggle,
}: {
  theme: Theme;
  onToggle: () => void;
}) {
  const isDark = theme === "dark";
  const Icon = isDark ? Sun : Moon;
  const label = isDark ? "Tema chiaro" : "Tema scuro";
  return (
    <button
      type="button"
      onClick={onToggle}
      title={label}
      aria-label={label}
      className="flex items-center justify-center rounded p-2 text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
    >
      <Icon className="h-4 w-4 shrink-0" />
    </button>
  );
}

/** Sidebar footer pinned below the nav: il controllo del tema.
 *
 *  ⚠️ Qui c'era un link «Impostazioni» sotto un ingranaggio, e portava a una
 *  pagina di diagnostica. E stato tolto invece di essere rinominato: la
 *  diagnostica ha adesso la sua voce nel menu principale, e l'ingranaggio
 *  significa preferenze ovunque.
 *
 *  ⚠️ E NON e stato sostituito da una pagina di preferenze vuota. Le
 *  preferenze reali esistono ma vivono ognuna accanto alla funzione che
 *  serve — tema e barra laterale qui, timeframe del grafico nel grafico,
 *  viste salvate nel filtro, colonne nella tabella — e una destinazione vuota
 *  creata per simmetria del menu sarebbe un posto dove non trovare niente.
 *  L'ingranaggio torna quando c'e qualcosa da metterci dentro.
 *
 *  Il tema resta qui perche e l'unica preferenza globale che l'app abbia. */
function SidebarFooter({
  theme,
  onToggle,
  collapsed = false,
}: {
  theme: Theme;
  onToggle: () => void;
  collapsed?: boolean;
}) {
  return (
    <div className="p-3 flex flex-col gap-1">
      <div className={cn("flex", collapsed ? "justify-center" : "justify-end")}>
        <ThemeToggleButton theme={theme} onToggle={onToggle} />
      </div>
    </div>
  );
}

export default function Layout() {
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, toggle: toggleTheme } = useTheme();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileCloseRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  // Lo scorrimento dell'app sta in <main>, non nella finestra: la sua posizione
  // segue la cronologia (vedi l'hook).
  const mainRef = useRef<HTMLElement>(null);
  // Su telefono e tablet la testata esce scorrendo in giu' e torna scorrendo
  // in su (richiesta del 2026-11-22). Da lg resta sempre: c'e' spazio.
  const testataNascosta = useTestataNascosta(mainRef, { chiave: location.pathname });
  // FA-179: al ritorno sulla pagina dopo un minuto, i dati si ricaricano subito.
  useRitornoInPrimoPiano();
  useScrollRestoration(mainRef);
  // Al cambio di pagina il focus va al contenuto (E-02): restava sul link
  // del menu appena premuto, e chi naviga da tastiera o con un lettore di
  // schermo non sapeva che la pagina era cambiata. Non al primo caricamento:
  // li' il focus e' gia' all'inizio del documento.
  const primaPagina = useRef(true);
  useEffect(() => {
    if (primaPagina.current) {
      primaPagina.current = false;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
  }, [location.pathname]);
  // Desktop sidebar collapse (icon-rail). Persisted so the choice
  // survives reloads. Lazy init reads localStorage once; the effect
  // mirrors every change back. Defaults to expanded.
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("sidebar-collapsed") === "1";
    } catch {
      return false;
    }
  });
  // The tab said "Finance-Alert" on every page, so a window with the screener,
  // a stock and the calendar open showed three identical tabs. The label comes
  // from NAV, the same array that renders the menu, so the two cannot drift.
  //
  // Detail routes (/stocks/NVDA, /alerts/123) are deliberately NOT guessed
  // from a prefix: /stocks/NVDA is a stock, not "Screener", and a confidently
  // wrong title is worse than a generic one. Those pages can set their own.
  useEffect(() => {
    const exact = NAV.find((entry) => entry.to === location.pathname);
    // `/settings` e `/health` ora reindirizzano su `/diagnostics`, che e in
    // NAV: il caso speciale che c'era qui non serve piu.
    // Solo le voci di menu: le pagine di dettaglio scrivono il proprio titolo
    // (`useTitoloScheda`), e il loro effetto gira PRIMA di questo, quindi
    // scrivere qui «Finance-Alert» lo cancellerebbe (C-65).
    const label = exact?.label ?? null;
    if (label) document.title = `${label} · Finance-Alert`;
  }, [location.pathname]);

  useEffect(() => {
    try {
      localStorage.setItem("sidebar-collapsed", sidebarCollapsed ? "1" : "0");
    } catch {
      /* private mode / quota — non-fatal, just don't persist */
    }
  }, [sidebarCollapsed]);

  /* Chiude il cassetto a ogni cambio di rotta — tocchi sul menu, la ricerca
   * che salta a un titolo, avanti/indietro del browser.
   *
   * ⚠️ In render e non in effect: da effect la pagina nuova viene DIPINTA con
   * il cassetto ancora aperto sopra, e si vede un lampo di menu sulla rotta
   * di destinazione. */
  const [rottaPrec, setRottaPrec] = useState(location.pathname);
  if (location.pathname !== rottaPrec) {
    setRottaPrec(location.pathname);
    setMobileNavOpen(false);
  }

  // Treat the mobile navigation as a dialog: move focus inside on open,
  // trap Tab, close on Escape, and return focus to the hamburger on close.
  useEffect(() => {
    if (!mobileNavOpen) {
      // Il fuoco si restituisce solo dopo un'apertura vera: al primo montaggio
      // restava sul bottone del menu, e la testata non usciva piu' (FA-222).
      const trigger = previouslyFocusedRef.current;
      if (trigger && document.contains(trigger)) trigger.focus({ preventScroll: true });
      previouslyFocusedRef.current = null;
      return;
    }
    mobileCloseRef.current?.focus();
    const drawer = mobileCloseRef.current?.closest("aside");
    if (!drawer) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileNavOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        drawer.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    drawer.addEventListener("keydown", onKeyDown);
    return () => drawer.removeEventListener("keydown", onKeyDown);
  }, [mobileNavOpen]);

  // Lock body scroll while the drawer overlay is open so the page
  // behind it doesn't scroll under the user's thumb.
  useEffect(() => {
    if (!mobileNavOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileNavOpen]);

  const onLogout = async () => {
    await logout.mutateAsync();
    navigate("/login", { replace: true });
  };

  return (
    <div className="flex h-screen h-dvh overflow-hidden bg-background">
      {/* FIRST focusable element in the document, deliberately. Placed after
          the sidebar it skipped nothing: the rail's collapse toggle and its
          ~12 links came first, which is precisely what a keyboard user needs
          to get past. A regression test asserts the ordering, because the
          link looks correct wherever it sits. */}
      <a
        href="#contenuto"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:border focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:shadow-md"
      >
        Salta al contenuto
      </a>
      {/* Desktop sidebar — hidden below lg; the mobile drawer below
          replaces it on phones/tablets. Collapses to a w-16 icon rail
          via the toggle; the width animates while labels swap in/out. */}
      <aside
        className={cn(
          "hidden lg:flex flex-col border-r bg-card transition-[width] duration-200 ease-out",
          sidebarCollapsed ? "w-16" : "w-60",
        )}
      >
        {/* Brand + collapse toggle. When collapsed, the brand text is
            dropped and the toggle centers in the rail; expanded shows
            the brand on the left and the toggle on the right. */}
        <div
          className={cn(
            "flex items-center py-4",
            sidebarCollapsed ? "justify-center px-2" : "justify-between pl-5 pr-2",
          )}
        >
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <p className="text-base font-semibold truncate">Finance Alert</p>
              <p className="text-xs text-muted-foreground">v0.1 — Fase 1</p>
            </div>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label={sidebarCollapsed ? "Espandi menu" : "Comprimi menu"}
            title={sidebarCollapsed ? "Espandi menu" : "Comprimi menu"}
            onClick={() => setSidebarCollapsed((c) => !c)}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-5 w-5" />
            ) : (
              <PanelLeftClose className="h-5 w-5" />
            )}
          </Button>
        </div>
        <Separator />
        <NavList collapsed={sidebarCollapsed} />
        {/* Impostazioni + theme toggle pinned to the bottom of the rail
            (NavList is flex-1 and scrolls; this footer stays visible). */}
        <Separator />
        <SidebarFooter
          theme={theme}
          onToggle={toggleTheme}
          collapsed={sidebarCollapsed}
        />
      </aside>

      {/* Mobile drawer: overlay + slide-in panel. Rendered only when
          open so it stays out of the a11y tree otherwise. */}
      {mobileNavOpen && (
        /* ⚠️ `role` + `aria-modal` non sono decorazione: il drawer si
           COMPORTA gia da modale — il fuoco entra, resta in trappola nelle due
           direzioni, ESC chiude e il fuoco torna al bottone, lo scorrimento e
           bloccato — ma senza queste due parole un lettore di schermo non
           annuncia un confine e non sa che il resto della pagina e fuori
           gioco. L'utente sente il trap come «il fuoco non si muove piu»
           invece che come «sono dentro un pannello», che e' la forma peggiore:
           funziona per chi guarda e confonde chi ascolta.
           Trovato collaudando FA-011 su un browser vero; axe non lo prende,
           perche un `div` senza ruolo non viola nulla — e un'ASSENZA, non una
           dichiarazione sbagliata. */
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menu di navigazione"
          className="fixed inset-0 z-50 lg:hidden"
        >
          <button
            type="button"
            aria-label="Chiudi menu"
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="absolute left-0 top-0 flex h-full w-64 max-w-[80vw] flex-col border-r bg-card shadow-xl animate-in slide-in-from-left duration-200">
            <div className="flex items-center justify-between pr-2">
              <SidebarBrand />
              <Button
                ref={mobileCloseRef}
                variant="ghost"
                size="icon"
                aria-label="Chiudi menu"
                onClick={() => setMobileNavOpen(false)}
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
            <Separator />
            <div className="flex-1 overflow-y-auto">
              <NavList onNavigate={() => setMobileNavOpen(false)} />
            </div>
            <Separator />
            <SidebarFooter
              theme={theme}
              onToggle={toggleTheme}
            />
          </aside>
        </div>
      )}

      {/* `min-w-0` is essential: flex children default to
          `min-width: auto` which means "fit content". When a child
          (e.g. the dashboard's MarketTickerTape with its duplicated
          scrolling track) has intrinsic content wider than the
          viewport, the WHOLE page becomes horizontally scrollable
          unless this column allows itself to shrink below its
          content. Same trick applied on `<main>`. */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* ⚠️ Esce col margine, non con una trasformazione: cosi' `<main>`
            si allunga davvero e i 56px vanno ai dati. La tiene visibile solo
            un fuoco VISIBILE (ricerca, tastiera): un bottone toccato col dito
            la terrebbe ferma. */}
        <header
          className={cn(
            "flex h-14 shrink-0 items-center gap-2 border-b px-3 transition-[margin-top] duration-200 motion-reduce:transition-none sm:gap-4 sm:px-6",
            testataNascosta && "max-lg:-mt-14 has-[:focus-visible]:!mt-0",
          )}
        >
          {/* Hamburger — only on screens without the persistent
              sidebar. */}
          <Button
            ref={mobileMenuTriggerRef}
            variant="ghost"
            size="icon"
            className="lg:hidden shrink-0"
            aria-label="Apri menu"
            onClick={() => { previouslyFocusedRef.current = document.activeElement as HTMLElement; setMobileNavOpen(true); }}
          >
            <Menu className="h-5 w-5" />
          </Button>
          <NavbarSearch />
          <span className="ml-auto hidden text-sm text-muted-foreground sm:inline">
            {me.data ? me.data.username : ""}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={onLogout}
            disabled={logout.isPending}
            className="shrink-0"
          >
            <LogOut className="h-4 w-4 sm:mr-2" />
            {/* sr-only rather than hidden: `hidden` removes the word from the
                accessibility tree too, so on a phone this button was an icon
                with no name at all. This way the accessible name is the same
                text desktop users read, from one source. */}
            <span className="sr-only sm:not-sr-only">Esci</span>
          </Button>
        </header>
        <main ref={mainRef} id="contenuto" tabIndex={-1} className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-6 focus:outline-none">
          {/* Keyed by pathname so the boundary is a fresh instance per route:
              boundaries never clear their own error state, so without this a
              single crash would leave every subsequent page blank until a full
              reload. Navigating away is the recovery. The header and nav sit
              OUTSIDE it and stay usable. */}
          <ErrorBoundary key={location.pathname} label={location.pathname}>
            {/* Larghezza massima del contenuto (A-41): a 3.840px le schede
                arrivavano a 3.500px e una riga di tabella stendeva undici
                colonne su tutto lo schermo, con nome e Forza a due metri di
                distanza. 2.400px e' dove la dashboard passa a quattro
                colonne (`dense-4`): oltre, piu' larghezza non aggiunge
                niente da leggere. */}
            <div className="mx-auto w-full max-w-[2400px]">
              <Outlet />
            </div>
          </ErrorBoundary>
        </main>
        <BarraInferiore
          altroAperto={mobileNavOpen}
          onAltro={() => { previouslyFocusedRef.current = document.activeElement as HTMLElement; setMobileNavOpen(true); }}
        />
      </div>
      {/* Persistent progress notifications — mounted globally so they
          survive route changes. The user can navigate around while a
          background job runs and still see live progress. Both toasts
          float bottom-right; in practice only one shows at a time
          (concurrent scan + recompute is server-blocked by the 409
          guard, and the post-completion windows rarely overlap). Each
          auto-dismisses 30s after completion; click anywhere on the
          toast body to dismiss earlier. */}
      {/* `fallback={null}`: these are chrome. If one throws, the right outcome
          is that it disappears and the dashboard behind it keeps working —
          exactly what did NOT happen when the scan toast called a hook after an
          early return and took the whole page down with it. The console still
          gets the error. */}
      <ErrorBoundary fallback={null} label="ScanProgressToast">
        <ScanProgressToast />
      </ErrorBoundary>
      <ErrorBoundary fallback={null} label="ScoreRecomputeToast">
        <ScoreRecomputeToast />
      </ErrorBoundary>
      {/* Il contatore d'uso delle pagine (FA-114): non disegna niente. */}
      <ErrorBoundary fallback={null} label="UsoPagineReporter">
        <UsoPagineReporter />
      </ErrorBoundary>
    </div>
  );
}
