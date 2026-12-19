'use client'

// GlassPopup — the gooey popup, as a building block. A surface (a select's list, a menu, a
// popover) and the control that opens it are one body of liquid glass: the surface swells out of
// the whole anchor, a neck gathers between them, thins and snaps, both halves take the jolt, and
// the options come in one after another. Closing is the same motion played backwards.
//
//   const popup = useGlassPopup()
//   <button data-glass-host className="rounded-full …">     // the anchor: any positioned control
//     <GlassPopupAnchor popup={popup} />                     //   first child
//     Open
//   </button>
//   <Content data-glass-popup data-glass-skip className="rounded-3xl …">   // the popup's content
//     <GlassPopupSurface popup={popup} />                                   //   first child
//     <div role="menu">
//       <div role="menuitem" style={{ '--glass-i': 0 }}>…</div>          // --glass-i: its place in the queue
//     </div>
//   </Content>
//
// Contract (what UI SDK's popups do; any headless library that does the same works): the content
// carries `data-open` while open and `data-ending-style` while it closes, and stays mounted
// until every animation inside it has finished. An empty element (`data-glass-hold`) runs a
// long transition while closing and is finished the moment the glass is back inside the anchor:
// the WebGL exit decides when the popup leaves. Items are `role="option"`, `role="menuitem"` or
// `data-glass-item`, inside `role="listbox"`, `role="menu"` or `data-glass-list`. A press on one
// lights the surface where it lands; `data-glass-pick` gives that light to any other control inside.
// One shape, two canvases: the part inside the anchor's box is drawn beneath its label, the rest
// in the popup's layer (the top layer included). Both draw the same field, so the seam cannot show.
// `useGlassPopup({ opening: 'morph' })` is the other way out: the control itself becomes the
// surface. The same two glasses as above (Button's on the control, Card's on the surface) and
// the same light, with the surface coming out over the control: it grows from the control's box
// to its own (round all the way, a little past it, then settled), the control's label softens
// and goes, its glass gives way to the card and the list comes into focus inside. The surface
// lies over the control then: give the content `sideOffset={-<the control's height>}`. One
// canvas, the surface's, draws both glasses while it is out. It closes by a calmer motion of its
// own: the content goes first, the surface slides back into the control and slows as it lands.
// `useGlassPopup({ opening: 'grow' })` is the third way: the control's glass is the surface.
// One shape: the control's outline is thrown towards the surface, wherever the surface lies
// (below, above or beside the control: no negative `sideOffset`), and swells into it. Along the
// way and across it, the edge that leads and the size each run on a spring of their own (MENU in
// engine.ts), so the glass lands past the surface and comes back; it shrinks back into the
// control as one. The control's label goes at once, and the surface's content comes into focus
// under the glass, a little larger than it is, and settles. Reversed half way, it carries on from where it is. The press that opens it lights the
// glass where it landed, and that light fades in its place: it does not widen with the glass as
// the others' does, and nothing spills past its edge.
// GlassMenu is built on it.
// The light of a press follows the kit's rule (above GLOW in engine.ts): the control is a button
// and takes the flash of a press, which here goes on to open the surface; the surface is a
// surface, and a press in it is lit by the engine's own light (LIGHT), where it lands. The list
// of a stretching or a morphing surface keeps its choice light on top of that.
// Shut, the control is a button: held, it stays shut, swells and is pulled after the pointer
// (PULL in engine.ts), and the surface opens when the press is let go on it, from wherever the
// pull has the glass. Let go away from the control, nothing opens.
// A label that comes back letter by letter: the label of a morphing control goes in
// <GlassPopupText> (GlassPopover and GlassDropdownMenu do it for their own triggers). The moment
// its surface is back in, the label returns letter by letter,
// out of a blur and the dark.
// Without WebGL2 the surface is a plain frosted panel and the anchor keeps its CSS look.
// COPY VERBATIM. MIT — https://github.com/bilalgursen/liquid-glass

import { Children, createContext, useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react'

import { getGlassRenderer, prepareGlassEngine, TEMPO_CSS, type GlassTempo, type Rgb } from './engine'
import { GlassStyles, type GlassOptics } from './glass-layer'

/**
 * The surface wears the glass of everything that opens over the page (a dialog's pane has the same
 * values, glass-dialog.tsx), from the moment it leaves the control. It is tuned over a page of
 * text: a 60% tint, white on a light page and black on a dark one, a 10.25 px frost that lets
 * 11% of the sharp page through and is a little heavier at the rim, what shows through 1.5 times
 * as vivid, and a bend that stays close to the edge.
 */
export const CARD = { tint: 0.6, darkTint: 0.6, dark: [0, 0, 0] as Rgb, blur: 10.25, frostMix: 0.89, frostEdge: 1.15, saturation: 1.5, bendCurve: 12, bendDepth: 0.7 }
/** The surface has no light of its own: this 0.3 px line draws its edge (black at 8% on light glass, white at 79% on dark), a soft CSS shadow lifts it. */
export const LINE = { alpha: 0.08, darkAlpha: 0.79, width: 0.3 }
/**
 * The same glass as a GlassCard's props, for a card that belongs to a surface and lies beside it
 * (a menu's submenu): `<GlassCard {...SURFACE_CARD} />`.
 */
export const SURFACE_CARD: { tint: number; blur: number; optics: GlassOptics } = {
  tint: CARD.tint,
  blur: CARD.blur,
  optics: {
    borderColor: '#000000',
    borderAlpha: LINE.alpha,
    borderWidth: LINE.width,
    frostMix: CARD.frostMix,
    frostEdge: CARD.frostEdge,
    saturation: CARD.saturation,
    bendDepth: CARD.bendDepth,
    bendCurve: CARD.bendCurve,
    dark: { tintColor: '#000000', borderColor: '#ffffff', borderAlpha: LINE.darkAlpha },
  },
}
/** What a morphing surface writes on its content for the list: where it is, how large, its cut and its focus. */
/**
 * What a surface writes on its list, on every frame of its motion: where it is, how large, its
 * cut, its focus and its light. Written on the list itself and registered as not inherited
 * (CSS below), so a frame restyles the list alone, not every item and label inside it.
 */
export const RIDE = ['--glass-ride-x', '--glass-ride-y', '--glass-zoom', '--glass-clip', '--glass-soft']
/** Each letter of it: how long it takes (seconds), how long after the one before it starts, how soft it starts (CSS px). */
const LETTER = { duration: 0.4, gap: 0.01, blur: 10 }

const CSS = `
${TEMPO_CSS}
${[...RIDE, '--glass-list-lit'].map((name) => `@property ${name}{syntax:'*';inherits:false}`).join('\n')}
[data-glass-popup]{isolation:isolate;overflow:visible!important;background:transparent}
[data-glass-popup][data-glass-off]{background:rgb(255 255 255 / .86);border:1px solid rgb(0 0 0 / .1);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px)}
:is(.dark,[data-theme=dark]) [data-glass-popup][data-glass-off]{background:rgb(23 23 23 / .86);border-color:rgb(255 255 255 / .14)}
[data-glass-popup]:not([data-glass-off]) :is([role=listbox],[role=menu],[data-glass-list]){opacity:var(--glass-out,0)}
[data-glass-popup]:not([data-glass-off]) :is([role=option],[role=menuitem],[data-glass-item]){--glass-in:clamp(0,calc((var(--glass-items,0) - var(--glass-i,0) * var(--glass-gap)) / var(--glass-fade)),1);opacity:calc(var(--glass-base,1) * var(--glass-in));translate:0 calc((1 - var(--glass-in)) * 6px)}
[data-glass-popup] :is([role=option],[role=menuitem],[data-glass-item])[data-disabled]{--glass-base:.4}
[data-glass-popup][data-glass-arriving] :is([role=listbox],[role=menu],[data-glass-list]){overflow:hidden}
[data-glass-popup][data-glass-off] :is([role=listbox],[role=menu],[data-glass-list]){transition:opacity .16s ease}
[data-glass-popup][data-glass-off]:is([data-starting-style],[data-ending-style]) :is([role=listbox],[role=menu],[data-glass-list]){opacity:0}
[data-glass-anchor]>:not(canvas){translate:0 var(--glass-sway-y,0px);scale:var(--glass-sway-sx,1) var(--glass-sway-sy,1);filter:var(--glass-lit,none)}
[data-glass-popup]:not([data-glass-off]) :is([role=listbox],[role=menu],[data-glass-list]){translate:var(--glass-ride-x,0px) var(--glass-ride-y,0px);scale:var(--glass-zoom,1);clip-path:var(--glass-clip,none);filter:var(--glass-list-lit,) var(--glass-soft,)}
[data-glass-anchor][data-glass-morphing]>:not(canvas){filter:var(--glass-lit,) blur(var(--glass-label-blur,0px)) opacity(var(--glass-label,1))}
[data-glass-hold]{position:absolute;width:0;height:0;opacity:1;pointer-events:none}
[data-glass-card-shadow]{position:absolute;inset:0;z-index:-2;border-radius:inherit;pointer-events:none;opacity:0;box-shadow:0 20px 48px oklch(0 0 0 / .105),0 3px 10px oklch(0 0 0 / .045)}
[data-glass-popup][data-glass-tone=dark]>[data-glass-card-shadow]{box-shadow:0 22px 55px oklch(0 0 0 / .34)}
[data-glass-popup][data-glass-off]>[data-glass-card-shadow]{opacity:1!important}
[data-glass-anchor][data-glass-label=in] :is([data-glass-char],svg){animation:glass-char var(--glass-letter-time,${LETTER.duration}s) var(--glass-letter-ease,ease-out) both;animation-delay:calc(var(--glass-at,0s) + var(--glass-c,0) * ${LETTER.gap}s)}
[data-glass-anchor][data-glass-morphing] :is([data-glass-char],svg){opacity:0}
@keyframes glass-char{from{opacity:0;filter:blur(${LETTER.blur}px) brightness(0)}to{opacity:1;filter:blur(0) brightness(1)}}
@keyframes glass-char-fade{from{opacity:0}}
@keyframes glass-hold{to{opacity:0}}
[data-glass-popup]:not([data-glass-off])[data-ending-style]>[data-glass-hold]{animation:glass-hold 60s linear forwards}
@media (prefers-reduced-motion:reduce){
[data-glass-anchor]:not([data-glass-label=in]) :is([data-glass-char],svg){opacity:1!important;animation:none!important}
[data-glass-anchor][data-glass-label=in] :is([data-glass-char],svg){animation:glass-char-fade .15s ease-out both!important}
[data-glass-popup]:not([data-glass-off])[data-ending-style]>[data-glass-hold]{animation:none}
}
`

function createPopup(matchWidth: boolean, opening: GlassPopupOpening, from: GlassPopupFrom) {
  let tempo: GlassTempo | undefined
  let active: ReturnType<typeof import('./popup-renderer').createMorph> | null = null
  let anchorCanvas: HTMLCanvasElement | null = null
  const setTrigger = (canvas: HTMLCanvasElement | null) => {
    anchorCanvas = canvas
    const anchor = canvas?.parentElement
    anchor?.addEventListener('pointerenter', prepareGlassEngine)
    anchor?.addEventListener('focusin', prepareGlassEngine)
    return () => {
      anchor?.removeEventListener('pointerenter', prepareGlassEngine)
      anchor?.removeEventListener('focusin', prepareGlassEngine)
      anchorCanvas = null
    }
  }

  const setPanel = (canvas: HTMLCanvasElement | null, hold: HTMLElement | null, shadow: HTMLElement | null) => {
    const panel = canvas?.parentElement
    if (!panel) return
    prepareGlassEngine()
    const renderer = getGlassRenderer()
    if (!renderer || !anchorCanvas?.isConnected) {
      panel.dataset.glassOff = ''
      return () => { delete panel.dataset.glassOff }
    }
    active = renderer.createMorph(matchWidth, opening, from, anchorCanvas)
    active.setTempo(tempo)
    const detach = active.setPanel(canvas, hold, shadow)
    return () => {
      detach()
      active = null
    }
  }
  const setTempo = (next: GlassTempo | undefined) => {
    tempo = next
    active?.setTempo(next)
  }
  return { setTrigger, setPanel, setTempo }
}

export type GlassPopup = ReturnType<typeof createPopup>

/**
 * How the surface comes out. `stretch`: it swells out of the control and holds on by a neck that
 * thins and snaps. `morph`: the control itself becomes the surface, which then lies over it (give
 * the content a negative `sideOffset`, the control's height). `grow`: the control's glass grows
 * into the surface wherever it lies (below, above or beside the control) and shrinks back.
 */
export type GlassPopupOpening = 'stretch' | 'morph' | 'grow'

/**
 * With `opening: 'morph'`, which way the surface comes into place. `top`: the control is thrown
 * down and the surface comes down from above. `bottom`: the other way up.
 */
export type GlassPopupFrom = 'top' | 'bottom'

/**
 * Classes that centre a popup over its control, whatever the control's height: UI SDK keeps that
 * height on the content (`--anchor-height`), so it is pulled back by half of it and then by half
 * of its own height. Always with a transform: UI SDK places the box as if it had none, while a
 * margin it would take for its own error and undo the moment the control moves (a hover's swell).
 */
export const OVER_CENTER =
  '[position-try-fallbacks:none]! data-[side=bottom]:-translate-y-1/2 data-[side=top]:translate-y-1/2 data-[side=bottom]:[transform:translateY(calc(var(--anchor-height)*-0.5))] data-[side=top]:[transform:translateY(calc(var(--anchor-height)*0.5))]'

/**
 * The popup a control inside may anchor: GlassDropdownMenu provides it, and a GlassButtonGroup
 * under it becomes the anchor, so the menu swells out of the whole group.
 */
/**
 * And classes that lay a popup edge on edge with its control, growing away from it: pulled back
 * by the control's whole height, from whichever side it landed on.
 */
export const OVER_EDGE = 'data-[side=bottom]:[transform:translateY(calc(var(--anchor-height)*-1))] data-[side=top]:[transform:translateY(var(--anchor-height))]'

export const GlassPopupContext = createContext<GlassPopup | null>(null)

const canvasStyle = { position: 'absolute', zIndex: -1, maxWidth: 'none', pointerEvents: 'none', width: 0, height: 0 } as const

/** The surface's share of the glass: the first child of the popup's content. */
export function GlassPopupSurface({ popup: morph }: { popup: GlassPopup }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const holdRef = useRef<HTMLSpanElement>(null)
  const shadowRef = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => morph.setPanel(canvasRef.current, holdRef.current, shadowRef.current), [morph])
  return (
    <>
      <canvas ref={canvasRef} aria-hidden style={canvasStyle} />
      <span ref={holdRef} aria-hidden data-glass-hold="" />
      <span ref={shadowRef} aria-hidden data-glass-card-shadow="" />
    </>
  )
}

/** The anchor's share of the glass: the first child of the control that opens the popup. */
export function GlassPopupAnchor({ popup }: { popup: GlassPopup }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => popup.setTrigger(canvasRef.current), [popup])
  return (
    <>
      <GlassStyles />
      <style href="liquid-glass-popup" precedence="default">
        {CSS}
      </style>
      <canvas ref={canvasRef} aria-hidden style={canvasStyle} />
    </>
  )
}

/**
 * The label of a morphing control, coming back letter by letter the moment the surface is back in,
 * with the control's swell. `delay` (seconds) starts it that much later. Read aloud as one string.
 */
export function GlassPopupText({ children, delay = 0, className }: { children: string; delay?: number; className?: string }) {
  return (
    <span className={className}>
      <span className="sr-only">{children}</span>
      <span aria-hidden style={{ '--glass-at': `${delay}s` } as CSSProperties}>
        {Array.from(children, (char, i) => (
          <span key={i} data-glass-char="" style={{ '--glass-c': i } as CSSProperties}>
            {char}
          </span>
        ))}
      </span>
    </span>
  )
}

/** A control's children, each plain text among them in GlassPopupText: its label comes back letter by letter. */
export const spellLabel = (children: ReactNode) => Children.map(children, (child) => (typeof child === 'string' && child.trim() ? <GlassPopupText>{child}</GlassPopupText> : child))

/** One gooey popup: hand the result to its GlassPopupAnchor and GlassPopupSurface. `matchWidth` keeps the surface as wide as the anchor; `opening` picks the motion (see GlassPopupOpening) and `from` the way a morphing surface comes in (see GlassPopupFrom). */
export function useGlassPopup({ matchWidth = false, opening = 'stretch', from = 'top', tempo }: { matchWidth?: boolean; opening?: GlassPopupOpening; from?: GlassPopupFrom; tempo?: GlassTempo } = {}): GlassPopup {
  const popup = useMemo(() => createPopup(matchWidth, opening, from), [matchWidth, opening, from])
  // (Read on every frame: a change takes effect at once, with nothing made again.)
  popup.setTempo(tempo)
  return popup
}
