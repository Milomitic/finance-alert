"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/80  data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

/* ⚠️ Il focus torna a chi ha aperto il dialogo — anche quando Radix non lo fa.
 *
 * Trovato nel collaudo in browser (2026-09-16): dal pulsante «segnale» di un
 * setup il dialogo si apriva, Esc lo chiudeva, e il focus finiva sul BODY, cioe'
 * chi naviga da tastiera ripartiva dall'inizio della pagina. Quasi ogni dialogo
 * dell'app e' aperto da uno STATO (`open={x !== null}`) e non da un
 * `DialogTrigger`, e spesso sparisce del tutto appena lo stato torna nullo: in
 * quel caso il ripristino di Radix non arriva. Risolverlo qui, una volta, vale
 * per tutti; `dialog.focus.test.tsx` lo riproduce.
 *
 * Due strade, perche' il dialogo puo' chiudersi in due modi: chiuso (Radix
 * chiama `onCloseAutoFocus`) o smontato di colpo (resta solo la pulizia
 * dell'effetto). In entrambe il focus si restituisce SOLO se e' rimasto sul
 * BODY: se l'app l'ha gia' mandato altrove, quella scelta vince.
 */
function restituisciFocus(opener: HTMLElement | null) {
  if (!opener) return
  setTimeout(() => {
    const ora = document.activeElement
    // `preventScroll`: chi chiude il dialogo puo' aver chiesto di andare
    // altrove — «Mostra sul grafico» scorre fino al grafico — e riportare la
    // vista sull'apertore annullerebbe proprio quel gesto.
    if (opener.isConnected && (ora === null || ora === document.body)) {
      opener.focus({ preventScroll: true })
    }
  }, 0)
}

/* La finestra centrata, com'e' sempre stata. */
const CENTRATA =
  "grid left-[50%] top-[50%] max-w-lg translate-x-[-50%] translate-y-[-50%] data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-lg"

/* FA-228: sotto `sm` tutto lo schermo, da `sm` in su la finestra centrata.
 * ⚠️ Sotto `sm` e' `flex` e non `grid`: un elemento `sticky` dentro una griglia
 * resta chiuso nella sua riga, e la barra con la X scorrerebbe via. Le
 * animazioni di scorrimento stanno solo da `sm`: partono dal centraggio. */
const PIENA_SU_TELEFONO =
  "flex flex-col [&>*]:shrink-0 inset-0 h-dvh max-w-none overflow-y-auto scroll-pt-11 sm:grid sm:inset-auto sm:left-[50%] sm:top-[50%] sm:h-auto sm:max-h-[90dvh] sm:max-w-lg sm:translate-x-[-50%] sm:translate-y-[-50%] sm:scroll-pt-0 sm:rounded-lg sm:data-[state=closed]:zoom-out-95 sm:data-[state=open]:zoom-in-95 sm:data-[state=closed]:slide-out-to-left-1/2 sm:data-[state=closed]:slide-out-to-top-[48%] sm:data-[state=open]:slide-in-from-left-1/2 sm:data-[state=open]:slide-in-from-top-[48%]"

const CHIUDI =
  "rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground"

type DialogContentProps = React.ComponentPropsWithoutRef<
  typeof DialogPrimitive.Content
> & {
  /** Sotto `sm` la finestra prende lo schermo e la X sta in una barra ferma. */
  pienoSuTelefono?: boolean
  /** Che cosa dice quella barra mentre si scorre (solo sotto `sm`). */
  titoloFisso?: React.ReactNode
}

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, onOpenAutoFocus, onCloseAutoFocus, pienoSuTelefono, titoloFisso, ...props }, ref) => {
  const opener = React.useRef<HTMLElement | null>(null)
  React.useEffect(
    () => () => {
      restituisciFocus(opener.current)
    },
    [],
  )
  return (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      onOpenAutoFocus={(e) => {
        const attivo = document.activeElement
        opener.current =
          attivo instanceof HTMLElement && attivo !== document.body ? attivo : null
        onOpenAutoFocus?.(e)
      }}
      onCloseAutoFocus={(e) => {
        onCloseAutoFocus?.(e)
        if (!e.defaultPrevented) restituisciFocus(opener.current)
        opener.current = null
      }}
      className={cn(
        "fixed z-50 w-full gap-4 border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
        pienoSuTelefono ? PIENA_SU_TELEFONO : CENTRATA,
        className,
        pienoSuTelefono && "pb-[env(safe-area-inset-bottom)] sm:pb-0"
      )}
      {...props}
    >
      {pienoSuTelefono ? (
        <>
          {/* Un bottone solo: da `sm` la barra sparisce (`contents`) e la X
              torna nell'angolo. Sta prima del contenuto, cosi' aprendo il
              focus cade qui e non sulla prima azione della finestra. */}
          <div className="sticky top-0 z-20 flex min-h-[3.25rem] items-center gap-2 border-b bg-background pl-4 pt-[env(safe-area-inset-top)] sm:contents">
            <span aria-hidden data-testid="titolo-fisso" className="min-w-0 flex-1 truncate text-base font-bold sm:hidden">
              {titoloFisso}
            </span>
            <DialogPrimitive.Close className={cn(CHIUDI, "focus:ring-0 focus:ring-offset-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 mr-1 sm:mr-0 flex h-11 w-11 shrink-0 items-center justify-center sm:absolute sm:right-4 sm:top-4 sm:z-10 sm:h-auto sm:w-auto")}>
              <X className="h-5 w-5 sm:h-4 sm:w-4" />
              <span className="sr-only">Chiudi</span>
            </DialogPrimitive.Close>
          </div>
          {children}
        </>
      ) : (
        <>
          {children}
          <DialogPrimitive.Close className={cn(CHIUDI, "absolute right-4 top-4")}>
            <X className="h-4 w-4" />
            <span className="sr-only">Chiudi</span>
          </DialogPrimitive.Close>
        </>
      )}
    </DialogPrimitive.Content>
  </DialogPortal>
  )
})
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-1.5 text-center sm:text-left",
      className
    )}
    {...props}
  />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
      className
    )}
    {...props}
  />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "text-lg font-semibold leading-none tracking-tight",
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
