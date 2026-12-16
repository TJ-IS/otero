'use client'

// Use GlassLayer inside a positioned data-glass-host. Persistent controls use
// the host's CSS material. An overlay can opt into the WebGL renderer once
// it is available. The first drawn frame sets data-glass-ready on its host.
// MIT — https://github.com/bilalgursen/liquid-glass

import { isValidElement, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'

import { TEMPO_CSS, getGlassEngine, getGlassRenderer, onGlassTempo, prepareGlassEngine, tempoOf, type GlassTempo } from './engine'

export type GlassMaterial = 'clear' | 'tinted'
export type GlassDroplet = 'none' | 'apart' | 'merged'

/**
 * Fine-tuning of the glass. Read on every frame: changing a value redraws the glass without
 * rebuilding it, so it can follow a slider. Colours and frost apply to clear glass.
 */
export type GlassOptics = {
  /** Tint colour, any CSS colour. Default: white on a light page, black on a dark one. */
  tintColor?: string
  /** A line just inside the rim: its colour, opacity (0–1, default 0: none) and width in px (default 1). */
  borderColor?: string
  borderAlpha?: number
  borderWidth?: number
  /** An outline on the very edge of clear glass, outside that line: its colour (default black), opacity (0–1, default 0: none) and width in px (default 1). */
  outlineColor?: string
  outlineAlpha?: number
  outlineWidth?: number
  /** With `blur`: how much of the frost shows over the sharp bend (0–1, default 1). */
  frostMix?: number
  /** With `blur`: × the frost at the rim, where the glass bends (default 1). */
  frostEdge?: number
  /** Saturation of what shows through the glass (default 1; 1.5 = more vivid, 0 = grey). */
  saturation?: number
  /** Without frost: blur of the clear glass in its middle and at its rim, in mip levels (default 0.35 and 2.2). */
  clearBlur?: number
  clearBlurEdge?: number
  /** The bend at the rim, × the kit's own (default 1). */
  refraction?: number
  /**
   * How the rim bends. `edge` (default): along the rim, as deep as the bevel. `radial`: towards
   * the centre, by 6.5% of the viewport × `refraction`, fading over half the glass (`bendCurve`
   * sets how fast, `bendDepth` how far), and the frost blurs the bent picture: the SVG card's rim.
   * `bezel`: straight in from the rim, as light bends through a rounded bezel (Glisse's glass,
   * github.com/0kzh/glisse, MIT). `bendDepth` is then the bevel's width as a share of half the
   * glass's shorter side (0–1; 1 is a dome: a lens; left out: 0.3 of the shorter side, 36px at
   * most), `refraction` how far the rim bends as a share of that width (default 2; half of it is
   * the pull at the very edge; below 0 it bends the other way), `dispersion` how far the colours
   * split (default 0.6) and `zoom` how much the middle magnifies. `bendCurve` and `magnify` are unused.
   */
  bendMode?: 'edge' | 'radial' | 'bezel'
  /** × how far in from the rim the bend reaches (default 1). */
  bendDepth?: number
  /** How sharply the bend falls off from the rim inwards, an exponent (default 1.6; higher = tighter to the rim). */
  bendCurve?: number
  /** Colour split at the rim (default 0.12). */
  dispersion?: number
  /** Magnification of the middle (default 0). */
  magnify?: number
  /** With `bendMode: 'bezel'`: how many times larger the glass shows what is behind it, about its centre (default 1). */
  zoom?: number
  /** With `bendMode: 'bezel'`: the light on the rim, 0–1 (default 0): a white line 1.2px wide, lit from the upper left and, as its echo, the lower right. */
  rimShine?: number
  /** Light on the glass, all of it (default 1). */
  light?: number
  /** × the rim light (default 1) and × its line's thickness (default 1). */
  rim?: number
  rimWidth?: number
  /** × the width of the bevel that shades the rim (default 1). */
  bevel?: number
  /** × the fresnel glow, inner shading, top reflection and warm caustic (each default 1). */
  fresnel?: number
  inner?: number
  reflection?: number
  caustic?: number
  /** Clear glass: × what the rim mirrors of the page around it, where a colourful neighbour lights the rim that faces it (default 1, 0 = nothing). Tinted glass mirrors nothing. */
  mirror?: number
  /** The rim light leans towards the cursor (default true). */
  cursorLight?: boolean
  /** The drop shadow: × its strength, softness and offset (each default 1). */
  shadow?: number
  shadowSoftness?: number
  shadowOffset?: number
  /** `true`: the drop shadow begins right at the glass's edge, as a card's does. By default it comes up a little way off the edge. */
  shadowFlush?: boolean
  /** Dark glass (on a dark page): its own tint cover (in place of `tint`), tint colour (in place of black; `tintColor` still wins) and rim line. Unset values follow the rest. */
  dark?: { tint?: number; tintColor?: string; borderColor?: string; borderAlpha?: number; outlineColor?: string; outlineAlpha?: number }
}

export type GlassLayerProps = {
  /**
   * `clear`: transparent glass that bends the page behind it (default).
   * `tinted`: glass painted in the host's own CSS background colour, with light and shadow.
   */
  material?: GlassMaterial
  /**
   * The host's `[data-glass-drop]` child as a gooey droplet: `apart` (separated; it melts in
   * while pressed) or `merged` (one body). Changing it animates the split or the merge. Default `none`.
   */
  droplet?: GlassDroplet
  /** Clear glass: how much of the tint covers the backdrop (0 = invisible, 1 = solid). */
  tint?: number
  /** Clear glass: frost the backdrop with a blur of this many px, like CSS `blur()` (default 0: sharp). */
  blur?: number
  /** Clear glass: CSS selector of the ancestor whose content is refracted (default: the page). */
  backdrop?: string
  /** Clear glass: repaint the backdrop every frame (for animated content behind the glass). */
  live?: boolean
  /**
   * Clear glass that travels or grows over a still page (an accordion's tiles): the picture of
   * the page is taken this many px wider on every side, and the glass keeps reading from it
   * for as long as it stays inside, instead of picturing the page again on every frame it
   * moves. Default 0: a picture the size of the glass. Glass that only travels one way takes its
   * room that way alone (`{ y: 256 }`: up and down, as a stack of tiles does): the picture is that
   * much smaller. Glass that travels sideways but keeps its width (a toast under a swipe) says
   * `fixedWidth`: its canvas then ends 8 px past the glass, with no columns to spare beside it.
   */
  slack?: number | { x?: number; y?: number; fixedWidth?: boolean }
  /** Clear glass: CSS selector of elements left out of what it bends (glass that moves alongside it). */
  except?: string
  /** Listen for hover/press on this ancestor instead of the host (e.g. a whole card link). */
  trigger?: string
  /** Turn the glass off and keep the host's CSS look. */
  disabled?: boolean
  /** Swell on hover and grow when pressed (default). `false` keeps the glass still under the pointer. */
  swell?: boolean
  /**
   * Change it (a counter) and the glass answers once: it swells as if hovered and pressed for a
   * moment. Meanwhile the host has `--glass-bend`, for content that
   * stretches with it (`scale: var(--glass-bend, 1)`). Nothing happens on mount, or under reduced motion.
   */
  pulse?: unknown
  /** How long a pulse stays swollen before it lets go, in seconds (default 0.16: a nod). */
  pulseHold?: number
  /**
   * Hold the glass and drag: it follows the pointer a little way through a rubber band (small glass
   * from where it was pressed, larger glass once the pointer is past its edge), stretches along the
   * pull and thins across it, and swings back like gel when let go. The host is moved and scaled
   * with CSS `translate` and `scale`, content included. Default `true`; `false` keeps the glass in
   * its place. Glass that does not swell (`swell={false}`) is never pulled.
   */
  pull?: boolean
  /**
   * Shade the glass as if it were this tall, in px (default: its own height). Glass that grows
   * (GlassSearch's field opening into its results) keeps the rim, the bend and the shadow of the
   * height it has at rest.
   */
  restHeight?: number
  /** Fine-tuning: tint colour, a rim line, frost mix, bend, light and shadow (see GlassOptics). */
  optics?: GlassOptics
}

export const lightOf = new WeakMap<Element, () => void>()
/**
 * Lights the glass layer of this host once, at its centre, with no press behind it: for glass
 * that has landed by itself (an item that has opened). A button takes the light of a press, a
 * surface the soft light of a choice (the engine's rule, above GLOW). Nothing where there is no glass.
 */
export const lightGlass = (host: Element) => lightOf.get(host)?.()

/** The CSS the glass relies on. Rendered once per page by <GlassStyles /> (React 19 dedupes it). */
export const GLASS_CSS = `
${TEMPO_CSS}
/* Layered, so a utility class on the host (absolute, fixed) still wins over relative. */
@layer components{:where([data-glass-host]){position:relative;isolation:isolate}}
/* Unlayered on purpose: once the glass draws, it must beat the host's own fill utilities. */
/* No grey flash on a tap: the glass answers the press itself. */
[data-glass-host],[data-glass-anchor]{-webkit-tap-highlight-color:transparent}
[data-glass-host][data-glass-ready]{background:transparent!important;border-color:transparent!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
@keyframes glass-marquee{to{transform:translateX(-50%)}}
[data-glass-marquee]{animation:glass-marquee var(--glass-marquee-duration,5s) linear infinite}
/* Swapped labels and icons rise from a soft blur; a check draws itself in. */
@keyframes glass-in{from{opacity:0;filter:blur(3px);transform:translateY(4px)}}
[data-glass-in]{animation:glass-in var(--glass-swap-time,.38s) var(--glass-swap-ease,cubic-bezier(.2,.8,.2,1)) both}
/* What a button says changes letter by letter, each letter out of a blur and the dark (GlassSwap). */
@keyframes glass-letter{from{opacity:0;filter:blur(10px) brightness(0)}}
[data-glass-letter]{animation:glass-letter var(--glass-letter-time,.4s) var(--glass-letter-ease,ease-out) both;animation-delay:calc(var(--glass-c,0) * .01s)}
@keyframes glass-draw{from{stroke-dashoffset:25}}
[data-glass-draw]{stroke-dasharray:25;animation:glass-draw .42s cubic-bezier(.65,0,.35,1) .12s both}
@keyframes glass-spin{to{transform:rotate(1turn)}}
[data-glass-spin]{animation:glass-spin .8s linear infinite}
[data-glass-ready] [data-glass-fallback]{visibility:hidden}
/* A hidden fallback stops moving too. Its marquee ran on unseen, on the main thread, and made the browser work out the page's layers again on every frame of anything else on the page. */
[data-glass-ready] [data-glass-fallback] [data-glass-marquee]{animation:none}
/* Reduced motion keeps what is not movement: a swap fades, a spinner breathes instead of turning. */
@keyframes glass-fade{from{opacity:0}}
@keyframes glass-breathe{50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){[data-glass-marquee],[data-glass-draw]{animation:none}[data-glass-in],[data-glass-letter]{animation:glass-fade .15s ease-out both}[data-glass-spin]{animation:glass-breathe 1.6s ease-in-out infinite}}
`

/**
 * Whether two things a button shows look the same: the same text, or the same element with the
 * same look (its type and key, what it is given that is plain text or a number, an `icon` it is
 * handed, and what is inside it). Handlers, styles and other objects are made again on every
 * render and say nothing about the look: they are not read.
 */
function sameLook(a: ReactNode, b: ReactNode): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => sameLook(item, b[i]))
  if (!isValidElement(a) || !isValidElement(b)) return false
  if (a.type !== b.type || a.key !== b.key) return false
  const pa = a.props as Record<string, unknown>
  const pb = b.props as Record<string, unknown>
  for (const key of new Set([...Object.keys(pa), ...Object.keys(pb)])) {
    const x = pa[key]
    const y = pb[key]
    if (key === 'children') {
      if (!sameLook(x as ReactNode, y as ReactNode)) return false
    } else if (key === 'icon' || ((x === null || typeof x !== 'object') && typeof x !== 'function') || ((y === null || typeof y !== 'object') && typeof y !== 'function')) {
      if (!Object.is(x, y) && !(typeof x === 'function' && typeof y === 'function')) return false
    }
  }
  return true
}

/**
 * What a button says or shows, changing as it does in every glass button: when it becomes
 * something else, plain text comes in letter by letter, each letter out of a blur and the dark,
 * and anything else (an icon) rises in as one piece out of a soft blur. Nothing plays for what
 * was there from the start, and until the first change the children are rendered as they are.
 * GlassButton and GlassButtonGroupItem wrap their label and their icon in it; use it for a label
 * of your own that changes inside glass.
 */
/** A component's tempo, as React state: its own `tempo`, else the page's (setGlassTempo), kept up to date. */
export function useGlassTempo(own?: GlassTempo): GlassTempo {
  return useSyncExternalStore(onGlassTempo, () => tempoOf(own), () => own ?? 'default')
}

export function GlassSwap({ children }: { children?: ReactNode }) {
  const [shown, setShown] = useState({ look: children, turn: 0 })
  // Several things side by side (an icon and a word) each change by themselves, and stay the host's own children: its gap still lies between them.
  const many = Array.isArray(children)
  // (Derived during render: the new look is on the screen in the same paint as the change.)
  if (!many && !sameLook(shown.look, children)) setShown({ look: children, turn: shown.turn + 1 })
  if (many) return <>{children.map((child, i) => <GlassSwap key={i}>{child}</GlassSwap>)}</>
  if (shown.turn === 0 || children === null || children === undefined || typeof children === 'boolean') return <>{children}</>
  if (typeof children === 'string' || typeof children === 'number') {
    const text = String(children)
    return (
      <>
        <span key={shown.turn} aria-hidden>
          {Array.from(text, (char, i) => (
            <span key={i} data-glass-letter="" style={{ '--glass-c': i } as CSSProperties}>
              {char}
            </span>
          ))}
        </span>
        <span className="sr-only">{text}</span>
      </>
    )
  }
  return (
    <span key={shown.turn} data-glass-in="" style={{ display: 'inline-flex' }}>
      {children}
    </span>
  )
}

/**
 * How a button changes between its icon and its word (GlassReveal): 320 ms that begin as gently
 * as they end, as the buttons of a notification centre do. (An ease-out of the same length is
 * four fifths over in its first 120 ms, and reads as a snap.) Put it on whatever else of the
 * button changes with it: its padding.
 */
export const GLASS_REVEAL = 'duration-[320ms] ease-[cubic-bezier(0.4,0,0.6,1)] motion-reduce:transition-none'

/**
 * An icon that opens into its word, and back: the other way something changes inside a glass
 * button (GlassSwap is the first). The button grows or shrinks to what it shows (the word is
 * measured) and its far edge cuts the word; nothing slides.
 * - `keep`: the icon stays where it is and the word comes in beside it, out of nothing.
 *   `--glass-open: 1` on anything around it keeps the word shown whatever `shown` says: set it
 *   from a breakpoint, and a button has its word where there is room and shows it when asked
 *   where there is not.
 * - Otherwise the word takes the icon's place: the two lie one over the other at the button's
 *   leading edge and fade through each other, as the buttons of a notification centre do.
 * Hand it `shown` from something a GlassSwap around it does not read (state of its own, a
 * context): a GlassSwap builds what it holds anew when that is given something else, and a face
 * built anew has nothing to change from.
 */
export function GlassReveal({ word, shown, keep = false, children }: { word: ReactNode; shown: boolean; keep?: boolean; children?: ReactNode }) {
  const text = useRef<HTMLSpanElement>(null)
  const mark = useRef<HTMLSpanElement>(null)
  const [wide, setWide] = useState<{ word: number; icon: number }>()
  useLayoutEffect(() => {
    const a = text.current
    const b = mark.current
    if (!a) return
    // (The style's width, not the box on screen: a pressed button is scaled.)
    const measure = () => {
      const word = parseFloat(getComputedStyle(a).width)
      const icon = b ? parseFloat(getComputedStyle(b).width) : 0
      if (word > 0 && (icon > 0 || !b)) setWide((was) => (was && was.word === word && was.icon === icon ? was : { word, icon }))
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(a)
    if (b) watch.observe(b)
    return () => watch.disconnect()
  }, [keep])
  if (keep) {
    // How open it is: 1 when shown, or when the page says so (`--glass-open`).
    const open = `max(var(--glass-open, 0), ${shown ? 1 : 0})`
    return (
      <span className="inline-flex items-center">
        {children}
        {/* (Until the word is measured it is as wide as it is, or not there: right from the first paint.) */}
        {/* (`interpolate-size: numeric-only`: once measured, the width goes from `auto` to a number. On a page that sets `interpolate-size: allow-keywords` that is a transition, from the whole word to none: a closed button opened and shut by itself as the page loaded.) */}
        <span
          aria-hidden={!shown}
          className={`block overflow-hidden [interpolate-size:numeric-only] transition-[width,opacity] ${GLASS_REVEAL}`}
          style={wide ? { width: `calc(${wide.word}px * ${open})`, opacity: open } : { maxWidth: `calc(999px * ${open})`, opacity: open }}
        >
          {/* (The space between the icon and the word is the word's own, so it opens with it: `--glass-gap`, else half an em.) */}
          <span ref={text} className="block w-max ps-[var(--glass-gap,0.5em)] whitespace-nowrap">
            {word}
          </span>
        </span>
      </span>
    )
  }
  // (Until it is measured, a word that is not shown takes no room: the button is its icon's size from the first paint.)
  const unseen = wide || shown ? '' : 'w-0'
  const fade = `col-start-1 row-start-1 transition-opacity ${GLASS_REVEAL}`
  return (
    <span className={`relative grid items-center overflow-hidden [interpolate-size:numeric-only] transition-[width] ${GLASS_REVEAL}`} style={{ width: wide && (shown ? wide.word : wide.icon) }}>
      <span aria-hidden={!shown} className={`block ${fade} ${unseen}`} style={{ opacity: shown ? 1 : 0 }}>
        <span ref={text} className="block w-max whitespace-nowrap">
          {word}
        </span>
      </span>
      <span ref={mark} aria-hidden={shown} className={`flex w-max items-center justify-self-start ${fade}`} style={{ opacity: shown ? 0 : 1 }}>
        {children}
      </span>
    </span>
  )
}

/** The roots whose glass is being followed. */
const followed = new WeakSet<Element>()
/**
 * Glass that CSS moves (a button that grows pushes the ones beside it) is told nothing: for as
 * long as anything under `root` moves, every glass host in it is measured at the start of the
 * engine's frame, before the glass draws, and one that changed is told (`glass-measure`), so it
 * is drawn where it is on that same frame. A quarter of a second after the last of them came to
 * rest, the measuring stops. Call it when the move begins.
 */
export function followGlass(root: Element) {
  const engine = getGlassEngine()
  if (!engine || followed.has(root)) return
  followed.add(root)
  const placed = new Map<Element, string>()
  let still = 0
  engine.drive((dt) => {
    let moved = false
    const hosts = root.querySelectorAll('[data-glass-host]')
    for (const el of root.matches('[data-glass-host]') ? [root, ...hosts] : hosts) {
      const box = el.getBoundingClientRect()
      const at = `${box.left.toFixed(2)}|${box.top.toFixed(2)}|${box.width.toFixed(2)}|${box.height.toFixed(2)}`
      if (at === placed.get(el)) continue
      placed.set(el, at)
      el.dispatchEvent(new Event('glass-measure'))
      moved = true
    }
    still = moved ? 0 : still + dt
    if (still < 0.25 && root.isConnected) return true
    followed.delete(root)
    return false
  })
}

/** Injects GLASS_CSS once (React 19 hoists and dedupes `<style href precedence>`). */
export function GlassStyles() {
  return (
    <style href="liquid-glass" precedence="default">
      {GLASS_CSS}
    </style>
  )
}

// The first interaction may still be warming up the renderer. Stick with the
// material chosen at mount so an open panel never switches mid-animation.
function Overlay({ props }: { props: GlassLayerProps }) {
  const [Layer] = useState(() => getGlassRenderer()?.OverlayLayer)
  useEffect(prepareGlassEngine, [])
  return Layer ? <Layer {...props} /> : null
}

export function GlassLayer({ overlay, ...props }: GlassLayerProps & { overlay?: boolean }) {
  return (
    <>
      <GlassStyles />
      {overlay && !props.disabled && <Overlay props={props} />}
    </>
  )
}

export default GlassLayer
