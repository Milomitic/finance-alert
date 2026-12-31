import { ArrowDown, ArrowUp } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";

import { NoValue } from "@/components/ui/no-value";
import { hasValue } from "@/lib/hasValue";
import { useIsPhone } from "@/hooks/useMediaQuery";
import { useLiveAssets, type LiveAsset } from "@/hooks/useLiveAssets";
import { useNowTick } from "@/hooks/useNowTick";
import { eFermo, oraBreve } from "@/lib/marketPhase";
import { formatLivello, formatVariazione } from "@/lib/marketNumber";
import { cn } from "@/lib/utils";
import { advanceScroll } from "@/lib/tickerScroll";
import { TESTO_GIU, TESTO_SU } from "@/lib/toni";

/* ─── MarketTickerTape ──────────────────────────────────────────────────── *
 *
 * Horizontal scrolling tape at the very top of the dashboard. Mimics
 * the financial-news / trading-floor "stock ticker" — a continuous
 * left-bound stream of price updates with red/green Δ% beats giving
 * the page a live heartbeat. Reuses the same `useLiveAssets` query
 * the LiveAssetsPanel uses, so there's no extra network cost.
 *
 * Motion: the rail is a real horizontal SCROLLER and the auto-advance
 * writes its `scrollLeft`. It used to be a CSS `transform: translateX`
 * inside `overflow: hidden`, which is cheaper — but that box has nothing
 * for a finger to drag, and adding one does not work: transform and
 * native scroll are two independent offsets that add up, so a drag
 * pulls the loop seam into view and letting go strands the tape where
 * the keyframes never accounted for. One axis, driven by both, composes;
 * two axes have to be arbitrated. The track still contains the row TWICE,
 * so wrapping at half the width lands on pixel-identical content.
 *
 * Pauses on hover and for a beat after any touch or wheel, so reading or
 * dragging is never fought. Honours prefers-reduced-motion by not
 * advancing — while staying scrollable by hand, which the CSS version
 * was not.
 *
 * Loading + error states fall back to a static placeholder strip
 * rather than disappearing — the dashboard's visual rhythm depends
 * on this band being there.
 */

/** Drive the rail's own scroll position, yielding to the user on contact. */
function useAutoScroll(durationSeconds: number, pronto: boolean) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // `pronto`: finche' i dati non ci sono il contenitore non esiste, e senza
    // ripartire al loro arrivo il nastro restava fermo.
    const el = ref.current;
    if (!el || !pronto) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    let raf = 0;
    let last = performance.now();
    let hovering = false;
    let resumeAt = 0;

    // A touch or a wheel wins outright for a beat. The generous window after
    // touchend is for iOS momentum, which fires no events while it coasts —
    // writing scrollLeft into it would stutter the flick.
    const hold = (ms: number) => {
      resumeAt = Math.max(resumeAt, performance.now() + ms);
    };
    const onDown = () => hold(3000);
    const onUp = () => hold(2000);
    const onWheel = () => hold(2000);
    const onEnter = () => { hovering = true; };
    const onLeave = () => { hovering = false; };

    // Leggere `scrollWidth` a ogni fotogramma costringe il browser a rifare i
    // conti: si rilegge solo quando il contenuto cambia misura. Senza
    // `ResizeObserver` (jsdom) si legge come prima.
    let half = 0;
    const misura =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(() => { half = el.scrollWidth / 2; })
        : null;
    misura?.observe(el);
    for (const figlio of Array.from(el.children)) misura?.observe(figlio);

    const step = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      if (!hovering && now >= resumeAt) {
        const mezzo = misura ? half : el.scrollWidth / 2;
        el.scrollLeft = advanceScroll(
          el.scrollLeft, mezzo, mezzo / durationSeconds, dt,
        );
      }
      raf = requestAnimationFrame(step);
    };
    const parti = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      raf = requestAnimationFrame(step);
    };
    // Fuori dalla vista il nastro si ferma: scorreva anche con la pagina in
    // fondo, tenendo acceso il processore (FA-222).
    const vista =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver((voci) => {
            // Con il thread occupato arrivano piu' voci insieme: vale l'ultima.
            if (voci[voci.length - 1].isIntersecting) parti();
            else cancelAnimationFrame(raf);
          })
        : null;
    if (vista) vista.observe(el);
    else parti();

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("touchstart", onDown, { passive: true });
    el.addEventListener("pointerup", onUp);
    el.addEventListener("touchend", onUp, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      vista?.disconnect();
      misura?.disconnect();
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("touchstart", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("touchend", onUp);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointerleave", onLeave);
    };
  }, [durationSeconds, pronto]);

  return ref;
}

/* ⚠️ La formattazione sta in `lib/marketNumber` e NON qui, perche' questo
 * nastro e la fascia del battito subito sotto mostrano lo STESSO paniere a
 * pochi pixel di distanza. Due formattatori diversi si notano solo quando
 * divergono, ed erano gia' divergenti: qui «67.63» col punto decimale accanto
 * a «65.620» col punto delle migliaia, lo stesso segno per due significati. */

/* Returns null when there is no number — the caller renders <NoValue/>.
 *
 * This used to return "0.00%", and that was the bug behind "the whole ticker
 * is empty": it was not empty, it was FABRICATED. Every index read
 * "Nasdaq 0.00%", which does not say "no data" — it says "the index did not
 * move", a specific and false claim, delivered with the same confidence as a
 * real quote. A missing value must look missing. */
function fmtPct(v: number | null | undefined): string | null {
  if (!hasValue(v)) return null;
  return formatVariazione(v);
}

function TickerItem({ asset, copia, fermoDa }: {
  asset: LiveAsset;
  copia: boolean;
  /** L'ora dell'ultima risposta buona, se il server tace da un po' (FA-225). */
  fermoDa: number | null;
}) {
  const q = asset.quote;
  const price = q?.price ?? null;
  const changePct = q?.change_pct ?? null;
  const isLive = q?.market_state === "OPEN" && q?.error == null;
  const tone =
    changePct == null
      ? "text-muted-foreground"
      : changePct > 0
      ? TESTO_SU
      : changePct < 0
      ? TESTO_GIU
      : "text-muted-foreground";
  const ArrowIcon = changePct == null
    ? null
    : changePct > 0
    ? ArrowUp
    : changePct < 0
    ? ArrowDown
    : null;

  const pct = fmtPct(changePct);
  // La copia del nastro sta sotto `aria-hidden`: niente di ciò che contiene
  // deve ricevere il Tab, né il link né l'aiuto del «—» (che appare quando
  // manca la quotazione).
  const tabIndex = copia ? -1 : undefined;
  // Say WHY it is missing. The upstream error is the most useful answer when
  // there is one; otherwise the honest statement is that the quote has not
  // arrived, not a guess at the cause.
  const unavailableHint = q?.error
    ? `${asset.name}: quotazione non disponibile (${q.error})`
    : `${asset.name}: quotazione non ancora ricevuta`;

  // Each tile is a Link to the MarketDetailPage for that symbol —
  // same routing convention as LiveAssetsPanel uses. The hover-pause
  // on the parent rail keeps working because the animation is on the
  // outer .ticker-rail, not on the Link itself; the Link inherits the
  // pointer-events normally so click flows through.
  return (
    <Link
      to={`/markets/${encodeURIComponent(asset.symbol)}`}
      className="inline-flex items-center gap-2 px-4 py-0.5 border-r border-border/40 whitespace-nowrap shrink-0 hover:bg-accent/40 transition-colors"
      title={`${asset.name} — apri la pagina di dettaglio`}
      tabIndex={tabIndex}
    >
      {/* Green dot for OPEN markets — the "live" tell.
          When cash is closed but futures price is being shown, an
          amber "FUT" badge replaces the dot so the user understands
          the source. The two are mutually exclusive. */}
      {isLive && fermoDa ? (
        <span className="shrink-0 text-[0.6471rem] font-bold tabular-nums text-orange-700 dark:text-orange-300">
          {oraBreve(fermoDa)}
        </span>
      ) : isLive ? (
        <span className="relative inline-flex h-1.5 w-1.5 shrink-0">
          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
        </span>
      ) : asset.using_futures ? (
        <span
          className="shrink-0 px-1 py-0 rounded text-[0.6471rem] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200"
          title="Cash market chiuso · prezzo dal contratto futures"
        >
          FUT
        </span>
      ) : null}
      {/* Font bumped from text-[0.7059rem] → text-sm (~14px). The ticker
          tape used to feel cramped; the readability gain at this
          size is worth the slight extra horizontal footprint. */}
      <span className="font-mono font-semibold text-sm tracking-tight">
        {asset.name}
      </span>
      <span className="font-mono text-sm tabular-nums text-foreground/85">
        {hasValue(price) ? formatLivello(price) : <NoValue hint={unavailableHint} tabIndex={tabIndex} />}
      </span>
      <span
        className={cn(
          "inline-flex items-center gap-0.5 font-mono font-semibold text-sm tabular-nums",
          tone,
        )}
      >
        {ArrowIcon && <ArrowIcon className="h-3.5 w-3.5" />}
        {pct ?? <NoValue hint={unavailableHint} tabIndex={tabIndex} />}
      </span>
    </Link>
  );
}

export function MarketTickerTape() {
  const q = useLiveAssets();
  const adesso = useNowTick(15_000);
  const fermoDa = eFermo(q.dataUpdatedAt, adesso) ? q.dataUpdatedAt : null;
  // One rail width per N seconds — the same "duration" semantics the CSS had,
  // so the tuned desktop pace is unchanged. The phone window is ~5x narrower,
  // so the same pixel speed shows two tickers and a long wait; it read as
  // stalled rather than live. 28s conceded that, 18s overshot — at that pace a
  // symbol crosses the narrow window faster than it can be read. 24s is where
  // it still feels alive and a name stays legible on the way past.
  const isPhone = useIsPhone();
  const assets = q.data?.assets ?? [];
  const railRef = useAutoScroll(isPhone ? 24 : 60, assets.length > 0);

  // Loading / empty: thin animated bar to keep the layout stable.
  // Empty isn't really expected (the dashboard auth gate already
  // guarantees the user has the data) but defensive.
  // Height bumped 7→9 (28→36px) to match the live rail's new
  // text-sm font (was text-[0.7059rem]).
  if (q.isLoading || assets.length === 0) {
    return (
      <div className="relative w-full overflow-hidden border bg-card/40 h-9 -mx-3 rounded-none border-x-0 sm:mx-0 sm:rounded-md sm:border-x">
        <div className="absolute inset-0 animate-pulse bg-muted/30" />
      </div>
    );
  }

  // Duplicate the rail so the loop seam is invisible. `aria-hidden`
  // on the duplicate prevents the screen reader from reading the
  // same tickers twice, and `tabIndex={-1}` keeps its links out of the
  // Tab order: hidden AND focusable meant the keyboard landed on
  // something the reader could not announce. Not `inert`, which would
  // also block the click on tiles that are plainly visible.
  const rail = (copia: boolean) => (
    <div className="ticker-track inline-flex items-center">
      {assets.map((a) => (
        <TickerItem key={a.symbol} asset={a} copia={copia} fermoDa={fermoDa} />
      ))}
    </div>
  );

  // CRITICAL: every ancestor of the scrolling track must be width-
  // constrained, or the inline-flex content (which is wider than the
  // viewport) propagates upward and turns the WHOLE PAGE into a
  // horizontally scrollable box. Both `w-full` (responds to the parent
  // width) and `max-w-full` (clamp at the parent's width even if a
  // grandchild tries to grow) are needed; one without the other still
  // leaks. `min-w-0` on the inner flex row is the standard escape
  // hatch for letting overflow:hidden actually clip.
  return (
    <div
      className={cn(
        // overflow-hidden stays on the OUTER box: the inner scroller clips
        // its own content, but without this the inline-flex track's width
        // still propagates up and turns the whole page into a horizontal
        // scroller. Both guards are needed; neither alone is enough.
        "relative w-full max-w-full overflow-hidden border bg-card",
        // Full-bleed on phones: cancel the main's p-3 with -mx-3 so the tape
        // runs edge to edge, and drop the rounding/side borders that only
        // make sense for an inset card. Back to an inset rounded card at sm+.
        "-mx-3 rounded-none border-x-0 sm:mx-0 sm:rounded-md sm:border-x",
      )}
    >
      {/* THIS is the scroller — the element the finger drags and the element
          the auto-advance writes. `ticker-scroller` hides the scrollbar (a
          36px strip has no room for one) and contains horizontal overscroll
          so a flick cannot trigger the browser's back gesture. Vertical
          touch is left to the page: overflow-y is hidden, so an upward swipe
          that starts on the tape scrolls the dashboard as expected. */}
      <div ref={railRef} className="flex items-center h-9 min-w-0 overflow-x-auto overflow-y-hidden ticker-scroller">
        {rail(false)}
        <div aria-hidden>{rail(true)}</div>
      </div>
    </div>
  );
}
