// Liquid Glass engine — one shared WebGL2 context that draws every glass surface on the
// page and copies each result into the surface's own 2D <canvas>, so a page full of
// glass never hits the browser's WebGL context limit.
//
// Zero dependencies. A GLSL lens with tinted glass, a 1 px border, a frosted resting
// state, an opt-in gooey droplet and an opt-in frosted blur (cards). The rim mirrors what
// surrounds the glass: a colourful neighbour shows on the side that faces it.
//
// Cost model: the loop runs only while a spring moves, a surface is dirty or the
// cursor light changes; at rest it stops completely. Off-screen surfaces are not
// drawn, and neither is a frame that would come out exactly as the one on the canvas:
// nothing is asked of the GPU for it, and a frame that is drawn sends only what changed.
// `prefers-reduced-motion` freezes every spring at its target.
// If WebGL2 is missing or the context is lost, every surface falls back to plain CSS.
//
// COPY THIS FILE VERBATIM. Do not rewrite or "simplify" the shader: the look comes
// from the exact constants below. MIT — https://github.com/bilalgursen/liquid-glass

export type Rgb = [number, number, number]
export type Rgba = [number, number, number, number]

/** One frame of one glass shape. Lengths in CSS px; origin = the canvas's top-left. */
export type GlassLens = {
  /** Canvas position inside its positioned parent, and its size. */
  left: number
  top: number
  width: number
  height: number
  /**
   * Room in the canvas that is there for the glass alone, not for its shadow: this much at each
   * side and at the top (CSS px). The drop shadow fades out before the canvas's edge, so a canvas
   * that takes more room in one frame (a pull begins: the glass may stretch) would cast more of
   * it in that frame. With the room named, the shadow ends where it did without it.
   */
  room?: { x: number; top: number }
  /** CSS px per design unit (the shading is designed for a 120-unit-tall lens). */
  unit: number
  /** Body centre and half size. */
  cx: number
  cy: number
  hx: number
  hy: number
  radius: number
  /** The radius of each corner where they differ: top left, top right, bottom right, bottom left (CSS px). Omit it and all four are `radius`. */
  corners?: [number, number, number, number]
  /** Horizontal shift of the body (it pulls back while a droplet separates). */
  bodyX: number
  /** Separated droplet: centre x relative to the lens centre, radius, gooey bridge softness. */
  droplet?: { x: number; r: number; k: number }
  /**
   * More droplets, four at most, each melted into the shape before it (the body, then the
   * droplets listed earlier), so a row of them buds off as one chain (see BUD): centre relative
   * to the lens centre, radius and gooey bridge softness, in CSS px.
   */
  droplets?: { x: number; y: number; r: number; k: number }[]
  /**
   * A second rounded box melted into the body, in any direction: centre relative to the body's
   * centre, half size, corner radius and gooey bridge softness (all CSS px). Omit it and the
   * shape is exactly the body (and droplet) alone.
   */
  blob?: {
    x: number
    y: number
    hx: number
    hy: number
    r: number
    k: number
    /** Gathers the bridge around one point: the softness falls off from `x` (relative to the body's centre) over `w` px, so a thinning bridge narrows into a neck there. */
    neck?: { x: number; w: number }
    /** Fades the softness out towards the body's far edge: `amount` 0–1 (0 = none), recovering over `reach` × the body's height from that edge. */
    fade?: { amount: number; reach: number }
    /**
     * The blob's own glass, when it is not the body's: tint cover (0–1), frost in CSS px, the
     * bend's falloff and depth (as `tune.bendCurve` / `tune.bendDepth`) and a rim line
     * (opacity, width in CSS px). It casts no shadow then, and the two glasses melt at the neck.
     * `color` is its tint colour (left out: the body's `color`), `saturation` how vivid what
     * shows through it is (left out: the lens's own) and `borderShade` the line's grey, from
     * 0 black to 1 white (left out: white).
     */
    material?: { frost: number; blur: number; bendCurve: number; bendDepth: number; borderAlpha: number; borderWidth: number; color?: Rgb; saturation?: number; borderShade?: number }
  }
  /** Bevel width (design units). */
  bevel: number
  /**
   * Width of the band that bends the backdrop (design units), when it must not follow
   * the bevel: a lens with square corners keeps its bevel within the corner radius but
   * still bends as deep as a pill. Omit for the default, `bevel × 0.35`.
   */
  band?: number
  shadow: number
  shadowSoftness: number
  shadowOffset: number
  /** `true`: the drop shadow begins right at the glass's edge. Left out, it comes up a little way off the edge, as the kit's buttons cast it. */
  shadowFlush?: boolean
  /** 0 = flat liquid (no light or shadow), 1 = full glass lighting. */
  strength: number
  color: Rgb
  surface: Rgb
  /** How much the rim thins towards the surface colour (tinted glass). */
  edgeClear: number
  border?: Rgb
  /** Opacity of the border line (0–1, default 1). */
  borderAlpha?: number
  /** Width of the border line in CSS px (default 1). */
  borderWidth?: number
  /** An outline: a second flat line on the very edge of the glass, `width` CSS px wide. The border line, if any, then lies just inside it. */
  outline?: { color: Rgb; alpha: number; width: number }
  /** Textured lens: paints what lies beneath and bends it. */
  refraction?: {
    /**
     * Return `false` when both layers came out exactly as the last time, colours included: they
     * are not uploaded again, not even on a frame that re-read sizes and colours.
     * A painter that declares only `back` has no front layer (none is cleared or uploaded).
     */
    paint: (back: CanvasRenderingContext2D, front: CanvasRenderingContext2D) => void | boolean
    refract: number
    magnify: number
    dispersion: number
    blurCenter: number
    blurEdge: number
    /** 1 = frosted (flat `color`), 0 = perfectly clear. */
    frost: number
    /** Frosted blur of the backdrop: a gaussian deviation in CSS px, like CSS `blur()`. 0 or omitted = sharp. */
    blur?: number
    /** How much of the frost shows over the sharp bend (0–1, default 1). */
    blurMix?: number
    /**
     * Radial bend, as the old SVG card drew it: each point near the rim looks towards the
     * centre, by this fraction of the viewport (0.065 there), falling off as (1 − d/half)^bendCurve,
     * and the frost blurs the bent picture. `refract`, `magnify` and the bend band are then unused.
     */
    radial?: number
    /**
     * Bezel bend, as Glisse's glass bends a picture (github.com/0kzh/glisse, MIT): a point a share
     * x of the bevel's width in from the edge shows what lies `bend × (1 − √((2 − x) x))` further
     * in, along the way in from the rim. `depth` is the bevel's width and `bend` the pull at the
     * very edge, both in CSS px (a bevel as wide as half the glass is a dome: a lens; a negative
     * bend pulls outwards). `zoom` magnifies about the centre (1 = not at all). `split` is how far
     * apart the colours are read along the bend, as a share of it (Glisse: 0.2 × its dispersion).
     * `shine` is the light on the rim, 0–1: a white line 1.2px wide, lit from the upper left and,
     * as its echo, the lower right. `refract`, `magnify`, `radial` and the bend band are then unused.
     */
    bezel?: { depth: number; bend: number; zoom?: number; split?: number; shine?: number }
    /**
     * Glass that travels over a page changing under it (a slide's thumb over its track): the
     * painter paints all of it on every frame, and the glass reads only what lies under its body,
     * bent `refract` at most, and as far again as its blur gathers. Only that part of the
     * picture is uploaded; the rest of the texture keeps what it last held, which the glass never
     * reads (and once it would, the whole picture is painted again). Glass whose reading that does
     * not bound (a bezel, a radial bend, a frost, a blob or droplets, glass melted into another)
     * uploads its whole picture as before.
     */
    part?: boolean
  }
  /**
   * What the rim mirrors, while the glass is clear: the page around it (see MIRROR). `paint` draws it into a context
   * whose origin is the canvas's top-left (one unit = one CSS px), `reach` CSS px past the canvas
   * on every side; leave the glass itself out. `height` is the glass's own height at rest, in CSS
   * px: the rim looks about that far. A neighbour brighter or more colourful than the surface
   * shows on the rim that faces it, and the rim light's far side takes its colour. Without it the
   * glass mirrors the surface colour alone, which shows nothing. The picture is small and taken
   * rarely: when sizes and colours are re-read and when the canvas changes size, a few times a
   * second at most. `live` takes it again while the glass moves, too. A picture that shows
   * something new does not replace the last one at once: the rim goes over to it (MIRROR.fade).
   */
  reflection?: { paint: (around: CanvasRenderingContext2D, reach: number) => void; height: number; live?: boolean }
  /** Fine-tuning of the look. Every field defaults to the kit's own value, noted in brackets. */
  tune?: {
    /** × rim light [1] and × its line's thickness [1]. */
    rim?: number
    rimWidth?: number
    /** × fresnel glow on the lit side [1], × inner shading [1], × top reflection [1], × warm caustic [1]. */
    fresnel?: number
    inner?: number
    reflection?: number
    caustic?: number
    /** × what the rim of clear glass mirrors of its surroundings [1] (see `reflection` above; 0 = nothing). */
    mirror?: number
    /** Falloff of the bend from the rim inwards, an exponent [1.6]; × how far in it reaches [1]. */
    bendCurve?: number
    bendDepth?: number
    /** Saturation of what shows through [1]; × the frost at the rim [1]. */
    saturation?: number
    frostEdge?: number
  }
  /** Rim light leans towards the cursor. */
  cursorLight: boolean
  /**
   * Light let into the glass at one point (a press): centre relative to the body's centre and
   * reach, in CSS px, and how strong (0 = none; see GLOW). It brightens all the glass near it alike, a melted blob
   * included, unless `blob` says how much of it the blob takes (0–1; 0 keeps the light to the body). `halo` lets it
   * spill past one edge, the body's or the blob's (0–1, how much): there
   * it brightens the page's colour the same way. Without it nothing shows outside the glass.
   */
  glow?: { x: number; y: number; r: number; amount: number; blob?: number; halo?: { around: 'body' | 'blob'; amount: number } }
  /** `false`: this glass does not take the light under the pointer (see LIGHT). Every other glass does, unless that light is turned off. */
  pointerLight?: boolean
  /**
   * Another view this glass continues (one shape drawn by two canvases, each on its side of a
   * seam): it takes that view's light of a press (LIGHT) as it is, where it is on screen, instead
   * of one of its own, so the light does not stop at the seam.
   */
  lightOf?: GlassView
  /** Lens centre on screen, for aiming the cursor light. */
  screenX: number
  screenY: number
  /**
   * How large one CSS px of the canvas is on screen: the host's own CSS `scale` and its
   * ancestors' (1 when omitted). Glass that melts into its neighbours (COHESION) is measured with it.
   */
  scale?: number
}

export type GlassView = {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  dirty: boolean
  /**
   * Set it (and wake the engine) when what lies behind the glass may have changed and the glass
   * itself has not, as on scroll: the layers are painted again, sizes and colours are not re-read.
   */
  repaint?: boolean
  /**
   * What surrounds the glass, when it changes and neither the glass nor what lies behind it
   * does, as a box that scrolls beside it. `'moving'` while it changes: the picture the rim
   * mirrors (see `reflection`) is not taken until it rests, whoever asks for it. `'changed'` (and
   * wake the engine) once it has come to rest: that picture is taken again, and nothing else is
   * read. The glasses told so on one frame go over to their new pictures together, a frame apart.
   * The engine sets both itself for a box that scrolls beside glass that mirrors (AROUND_REST);
   * whoever changes the surroundings some other way sets `'changed'`.
   */
  around?: 'moving' | 'changed'
  visible: boolean
  /** Advance springs; return true while anything still moves. */
  step: (dt: number, reducedMotion: boolean) => boolean
  /** The shape to draw, or null to clear. `refresh`: re-read sizes and colours. */
  lens: (refresh: boolean) => GlassLens | null
  /** The first frame reached the canvas. */
  drawn?: () => void
  /** The GPU context is gone: return to the plain CSS look. */
  lost: () => void
  /**
   * `true`: a pointer that holds this glass pulls it after itself (see PULL). Buttons ask for it;
   * no other glass is pulled. A view may change it at any time: set back to `false`, held glass is let go.
   */
  pull?: boolean
  /** Set by the engine: a pointer holds this glass and may be pulling it. The press lasts as long, outside the glass too. */
  held?: boolean
  /**
   * The CSS scale this view wants on its host (1 = none), when it swells its host itself. The
   * engine writes the host's `scale`: this, times the stretch of a pull. A view that sets it
   * never writes `host.style.scale` itself.
   */
  grow?: number
  /**
   * `true`: this glass is a button (see "The light of a press", above GLOW). A press on it lets
   * light in where it lands (GLOW), on top of the light every glass takes under a press (LIGHT).
   * Left out, the glass is a surface (a card, a menu, a lens) and takes LIGHT alone. The engine
   * hears the press and the keys itself: a view only says what it is.
   */
  button?: boolean
  /** With `button`: the element a press must land in, when it is not the glass's host. */
  pressArea?: Element
  /**
   * `false`: this surface does not take the engine's light around a choice pressed in it (see the
   * rule above GLOW), because it brings that light itself (GlassPopup's lists do) or wants none.
   */
  choices?: boolean
  /**
   * Set by the engine: where a pull has this glass (px from its rest) and how it stretches its
   * host (1 = not at all), as written on the host this frame. A view reads it to undo the stretch
   * on its canvas and draw it in the glass instead (GlassLayer and GlassPopup do).
   */
  pulled?: { x: number; y: number; sx: number; sy: number }
  /**
   * Set by the engine: the hosts of the glass this one melts into (COHESION), or none. Melted,
   * they are one body with it, so a view leaves them out of its picture of what lies behind
   * (GlassLayer does). The list is replaced only when the glass it names changes.
   */
  near?: Element[]
}

export type GlassEngine = {
  add: (view: GlassView) => void
  remove: (view: GlassView) => void
  /** Schedule a frame (call after changing state the springs read). */
  wake: () => void
  /**
   * Hands the engine a motion that resizes or moves glass from outside it (a spring on a host's
   * height, written to the DOM). `step` is called at the start of every frame, before any glass
   * is measured or drawn, with the seconds since the last one, and says whether it still moves:
   * the glass is then drawn as its host is on that same frame. A loop of its own beside the
   * engine's runs after the glass has drawn, and the glass shows the frame before. A motion
   * that rests is let go of; the function returned lets go of it sooner.
   */
  drive: (step: (dt: number) => boolean) => () => void
  /**
   * Lights a glass at its centre with no press behind it, for one that answers what has ended by
   * itself (see the rule above GLOW). A button takes the light of a press (GLOW: it comes up,
   * holds a moment and fades as it spreads): GlassLayer calls it with the swell of a `pulse`. A
   * surface takes the soft light of a choice made in it (GLOW's `select` values). `on`: the
   * element the light is measured on when it is not the canvas's parent (a thumb in its track);
   * `press: true` gives a surface the button's light, spilling past its edge as an open
   * surface's does (a thumb that has ended a slide: white glass shows a light only around itself).
   * `brief: true` times it by GLOW_BRIEF: it peaks at once and fades fast.
   */
  light: (view: GlassView, how?: { on?: HTMLElement; press?: boolean; brief?: boolean }) => void
  /**
   * Whether a light is still on this glass (a press's, or one `light` gave it). Glass that is only
   * drawn while it moves (a lens that has landed) stays until this is false: taken away sooner,
   * what is left of the light would go out in one frame.
   */
  lit: (view: GlassView) => boolean
  /** Any CSS colour (oklch, var(), color-mix…) → 0..1 RGBA. */
  resolveColor: (css: string) => Rgba
}

/** Damped spring. `omega` = speed (rad/s), `zeta` = damping ratio (< 1 bounces). Returns true while moving. */
export type Spring = { x: number; v: number }
export function stepSpring(s: Spring, target: number, { omega, zeta }: { omega: number; zeta: number }, dt: number) {
  const d = s.x - target
  if (zeta > 0.9995) {
    const b = s.v + omega * d
    const e = Math.exp(-omega * dt)
    s.x = target + (d + b * dt) * e
    s.v = (s.v - omega * b * dt) * e
  } else {
    const wd = omega * Math.sqrt(1 - zeta * zeta)
    const b = (s.v + zeta * omega * d) / wd
    const e = Math.exp(-zeta * omega * dt)
    const cos = Math.cos(wd * dt)
    const sin = Math.sin(wd * dt)
    const x = (d * cos + b * sin) * e
    s.x = target + x
    s.v = e * wd * (b * cos - d * sin) - zeta * omega * x
  }
  // Thresholds scale with the target so pixel springs do not idle on an invisible tail.
  const scale = Math.max(1, Math.abs(target))
  const settled = Math.abs(s.x - target) < 5e-4 * scale && Math.abs(s.v) < 0.005 * scale
  if (settled) {
    s.x = target
    s.v = 0
  }
  return !settled
}

/**
 * The light of a press. The rule, kept here and applied by the engine:
 *
 * - A button is lit by GLOW: a press lets light in where it lands, the light holds a moment and
 *   fades as it spreads. A view says `button: true` and the engine does the rest (Button, Action
 *   Button and Button Group, through GlassLayer). The control of a surface that opens (GlassPopup)
 *   is a button too and brings the same light itself (`glow` on its lens), because there it goes
 *   on to open the surface.
 * - A surface is lit by LIGHT alone: a soft white light where the press lands, for as long as it
 *   is held. Every glass that is not a button is a surface: a card, a menu or a list that has
 *   opened, a lens, a thumb, a badge. Nothing asks for it; `pointerLight: false` on a lens opts out.
 * - A surface that holds choices also lights up around a choice pressed in it, with GLOW's
 *   `select` values: a wide, soft light that stays inside the glass. A choice is an option, a
 *   menu item, or anything marked `data-glass-item` or `data-glass-pick`. The engine does it for
 *   every surface (a menu, a submenu, a card with rows); the lists of a Select, a Dropdown Menu
 *   and a Popover bring the same light themselves (theirs leaves with the surface) and say
 *   `choices: false`.
 * - A button takes LIGHT too, beneath its GLOW. No light follows the pointer, and a pointer that
 *   only rests on the glass lights nothing.
 * - A button that swells by itself at the end of something (GlassLayer's `pulse`: an action that
 *   has succeeded) takes the same GLOW at its centre, as if pressed there once: the swell is a
 *   press nobody made, and it is lit as one. So is the thumb of a slide that has ended in a
 *   success. A surface that lands by itself (a lens arriving on an option, an accordion's item
 *   that opens) takes the soft light of a choice at its centre. The engine does all of it
 *   (`light`); a component says when it has landed, and never draws the light.
 *
 * A new component follows the rule by saying what it is: it never draws a light of its own.
 *
 * GLOW: a press lets light into the glass where it lands. The light paints nothing: it brightens what
 * is already there, keeping its colour (luminance L becomes L^(1 / (1 + amount)) at the centre,
 * so black stays black and white stays white). These are
 * the values for wider controls; GLOW_SMALL, below, holds the same set for small ones.
 */
export const GLOW = {
  /** One press, at the centre of the light. Presses that land before the last has faded add up, to `stack` presses at most. */
  amount: 3.55,
  stack: 3,
  /**
   * A choice made inside an open surface: this much of a press, and a light of its own size. It
   * is a wide, soft light around the choice (`selectReach` at first, `selectSpread` more as it
   * fades, both × the control's height) and it leaves as the surface starts back in.
   */
  select: 0.45,
  selectReach: 1.6,
  selectSpread: 1.2,
  /** A choice's light is gone once the surface is this far back in (0–1 of the way open; higher = it leaves sooner). */
  selectLeave: 0.5,
  /** The light's reach at first, and how much further it spreads as it fades (both × the control's height). */
  reach: 1.65,
  spread: 3,
  /** It stays for at least this long (seconds), comes up at `riseSpeed`, fades at `fadeSpeed` and spreads at `spreadSpeed` (springs: higher = faster). */
  hold: 0.2,
  riseSpeed: 60,
  fadeSpeed: 5.5,
  spreadSpeed: 5,
  /**
   * The press that opens a surface: its light grows with the surface until it covers it whole
   * (its reach ends at `cover` × the surface's diagonal). It lets go once the surface is this
   * far open (0–1) and fades at `coverFadeSpeed`: a flash, not a wash.
   */
  cover: 0.9,
  coverUntil: 0.1,
  coverFadeSpeed: 10,
  /** How much of the light spills past an open surface's edge (0 = none). */
  halo: 0.35,
}
/**
 * What the rim mirrors of the page around the glass. Each point of the rim looks outwards and
 * takes the colour of what it faces, where that differs from the surface the glass sits on: an
 * orange button above a control shows as an orange edge along its top. Only clear glass
 * mirrors: glass in its own colour (tinted, or a lens frosted over at rest) shows nothing.
 * These values are the look.
 */
export const MIRROR = {
  /**
   * How much of a neighbour shows on the rim's line (1 at most: the line is the rim light's own,
   * as thin as the one that leans towards the cursor), and in the band that begins inside it.
   */
  line: 1,
  band: 0.7,
  /**
   * How deep that band goes: this × the glass's shorter half (or its reach, on taller glass).
   * The rim's edge looks `reach` far; the look shortens with depth and ends here, so a
   * neighbour's picture fills the band where it is near and thins out where the rim turns
   * away from it: a crescent on a round glass.
   */
  depth: 0.58,
  /** How fast the picture fades from the rim inwards, an exponent (1 = evenly, higher = it keeps closer to the rim). */
  fall: 1,
  /** How soft the picture is: the patch each point gathers, × the reach (0 = a sharp mirror). */
  soft: 1,
  /** How much more than its plain difference from the surface a neighbour counts. */
  gain: 1.8,
  /** How much a darker neighbour dims the rim (× the above; 0 = not at all). */
  dim: 0.65,
  /**
   * Glass that lies on a picture (a photo, a coloured block) mirrors what differs from that
   * picture, not from the page: what is under it shows through and is no neighbour, so the tint
   * covers the glass to its edge. The picture counts from this much difference from the page's
   * surface (0–1; below it, it is a neighbour's colour reaching in), and in full from `underFull`.
   */
  under: 0.08,
  underFull: 0.24,
  /** How far the rim's edge looks: this × the glass's height, between `reachMin` and `reachMax` px. */
  reach: 0.55,
  reachMin: 24,
  reachMax: 96,
  /** What a point gathers along its look: shares from its near part, from further out and from its far end. */
  near: 0.25,
  mid: 0.35,
  far: 0.4,
  /** The rim light's far side: its brightness (× the lit side's), and how much of the surroundings' colour it takes (0 = always white). */
  bounce: 0.6,
  tint: 1,
  /**
   * A new picture of the surroundings does not take the old one's place at once: the rim goes
   * over to it in this long (ms), slowly out of the old colours and slowly into the new ones, as
   * a breath (0 = at once). The two pictures are mixed into the one the glass reads, a few
   * thousand texels: the glass itself reads no more than before. A picture that shows what the
   * last one showed starts nothing.
   */
  fade: 0,
}

/**
 * The same light on a small control: a single icon, or a label of about five letters (up to
 * roughly twice as wide as it is tall, as in GOOEY). In between the two sets are blended. The
 * light stays close to the press there, comes up slower and holds until the surface is half open.
 */
export const GLOW_SMALL: typeof GLOW = { ...GLOW, reach: 0.7, spread: 0.7, riseSpeed: 24, coverUntil: 0.5 }

/**
 * The light of a glass lit once by itself and briefly (`light(view, { brief: true })`): the Tabs
 * lens as it lands, a Slide to Confirm thumb that has ended in success. It peaks at once, holds
 * barely and fades fast; these replace GLOW's timing for that one light, whatever the glass's size.
 */
export const GLOW_BRIEF = { hold: 0.05, riseSpeed: 90, fadeSpeed: 11, spreadSpeed: 10 }

/** The light on a morphing control (Popover): GLOW's, staying longer and adding up a little further. */
export const MORPH_GLOW: typeof GLOW = { ...GLOW, stack: 3.5, hold: 0.5 }
export const MORPH_GLOW_SMALL: typeof GLOW = { ...GLOW_SMALL, stack: MORPH_GLOW.stack, hold: MORPH_GLOW.hold }

/**
 * LIGHT, the light every glass takes under a press and the only one a surface takes (the rule is
 * above GLOW): glass lit from within, beginning where the press landed. A press (any
 * pointer, or Space / Enter on the focused control) brings it up, and it stays at that point of
 * the glass for as long as the press is held, wherever the pointer goes; let go, it sinks back.
 * It follows nothing, and a pointer that only rests on the glass lights nothing. It is white laid over the
 * glass: strongest at that point, falling off evenly to nothing at its radius, and it never
 * leaves the glass. Every glass takes it: the kit's controls, and a surface that opens
 * (GlassPopup), on top of its own light (GLOW). A lens that says `pointerLight: false` does not,
 * and `on: false` turns it off everywhere. The light and its numbers are those of Glass HQ's liquid-glass 0.0.2 (MIT,
 * https://github.com/Glass-HQ/liquid-glass). Read on every frame: do not tune them casually.
 */
export const LIGHT = {
  on: true,
  /** How white the glass is under the pointer at full light (0–1): on a light page, and on a dark one. */
  strength: 0.3,
  strengthDark: 0.16,
  /** How much of the full light a press brings. */
  press: 1,
  /** The light's radius: `size ×` the glass's longer side, between `sizeMin` and `sizeMax` px. */
  size: 0.9,
  sizeMin: 36,
  sizeMax: 180,
  /** A press comes up in about `rise` seconds, overshooting a little (`riseBounce`: 0 = none), and sinks back in `fade` seconds, without bounce. */
  rise: 0.24,
  riseBounce: 0.2,
  fade: 0.42,
}

/** Every spring the kit uses. Hover width/height bounce out of phase: the glass wobbles like a drop. */
export const SPRINGS = {
  press: { omega: 16, zeta: 0.6 },
  hoverX: { omega: 17, zeta: 0.42 },
  hoverY: { omega: 12, zeta: 0.34 },
  /** A droplet separating from the body: slow, one small overshoot. */
  dropletOut: { omega: 5, zeta: 0.72 },
  /** The droplet melting back in (pointer leaves or presses). */
  dropletIn: { omega: 13, zeta: 0.7 },
  /** A row of droplets budding off (BUD): the body pulling back, a droplet on its way out, and all of it going back in. */
  budBody: { omega: 9, zeta: 0.6 },
  budOut: { omega: 10.8, zeta: 0.75 },
  budIn: { omega: 31.46, zeta: 1 },
  /** A lens sliding to the newly selected option. */
  slide: { omega: 14, zeta: 0.75 },
  /** A dragged lens following the finger. */
  drag: { omega: 40, zeta: 0.999 },
} as const

/**
 * Glass that a held pointer pulls after itself: press it, drag away, and it follows a little way
 * through a rubber band, stretches along the pull and thins across it, then swings back like gel
 * when let go. It is for buttons: the engine does it for glass whose view says `pull: true`
 * (GlassLayer does, so Button, Action Button and Button Group; `pull={false}` there keeps one in
 * its place), the innermost one under the press, by moving and stretching its host (CSS
 * `translate` and `scale`, content included). The control of a surface that opens (GlassPopup:
 * Select, Dropdown Menu, Popover, Menu) is a button too while it is shut, and opens when the press
 * is let go on it. No other glass is pulled, and `on: false` here turns it off everywhere. The motion and its numbers are those of Glass HQ's liquid-glass 0.0.2 (MIT,
 * https://github.com/Glass-HQ/liquid-glass). Read on every frame: do not tune them casually.
 */
export const PULL = {
  on: true,
  /**
   * Glass whose longer side is at most this (px) is small: it follows the pointer from the point
   * it was pressed at. Larger glass moves only once the pointer is past its edge, by how far past.
   */
  smallUntil: 72,
  /** The furthest the pull moves small glass, px: `smallReach + smallReachPerPx × its longer side`. */
  smallReach: 4,
  smallReachPerPx: 0.15,
  /** The same for larger glass, `reachMax` at most. */
  reach: 3,
  reachPerPx: 0.04,
  reachMax: 10,
  /** How fast the band stiffens: 0.55 is a scroll view's. */
  resistance: 0.55,
  /** Following the pointer takes `follow + followPerPx × the longer side` seconds, without bounce (larger glass is heavier). */
  follow: 0.18,
  followPerPx: 5e-4,
  /** Let go: back to rest in about `release` seconds, overshooting like gel (`releaseBounce`: 0 = none, towards 1 = more). */
  release: 0.5,
  releaseBounce: 0.42,
  /**
   * The stretch along one axis: `stretch × the pull ÷ the glass's size that way`, plus
   * `stretchPerSpeed ×` the pull's own speed and `stretchPerDrift ×` the speed the glass's place
   * on the page moves at (px/s). Small glass stretches by `smallStretchMax` at most, larger by
   * `stretchMax`. Across, the glass thins by the square root of the stretch.
   */
  stretch: 0.5,
  stretchPerSpeed: 7e-5,
  stretchPerDrift: 5e-5,
  smallStretchMax: 0.2,
  stretchMax: 0.12,
  /** The drift speed is smoothed in at this rate while held, and dies out at `driftOut` (per second). */
  driftIn: 12,
  driftOut: 10,
}

/**
 * Cohesion: the glass of two buttons that come near each other melts into one body, as two drops
 * of liquid do. Within reach the sides that face each other lean out, nearer still a bridge forms
 * between them, and it thins and lets go as they part, whatever brings them together: a pull, a
 * swell, the layout. It is for buttons: the engine does it for glass whose view says
 * `button: true` (GlassLayer's, so Button, Action Button and Button Group). A surface (a card, a
 * menu, a lens) never melts, and a button never melts into glass it sits inside. Each canvas
 * draws its own side of the bridge, up to the line where the two glasses are as near, and across
 * the bridge they share their looks (bevel, bend, tint, shadow), so the line does not show (one
 * over the other, each casts its own shadow whole instead: the upper one's falls across the line). Joined,
 * the light of a press on one runs on into the other (`light` says how much of it), as far as it
 * reaches (GLOW and LIGHT, measured from where the press landed). The shape is a smooth union of
 * the glasses' distance fields, the fusion of Liquid Glass Studio (MIT,
 * https://github.com/iyinchao/liquid-glass-studio). `on: false` turns it off everywhere. Read on
 * every frame: do not tune them casually.
 */
export const COHESION = {
  on: true,
  /**
   * How soft the bridge is: `reach ×` the shorter glass's height, between `reachMin` and
   * `reachMax` px. Two glasses begin to melt once the gap between them is under this (it eases in
   * until the gap is half of it), and join into one once the gap is under half of it.
   */
  reach: 1.2,
  reachMin: 2,
  reachMax: 6,
  /**
   * How much of the light of a press on one glass runs on into a glass it has melted into, once
   * the bridge between them has some body (0 = none: each keeps its own light; 1 = all of it, as
   * one body). Short of that, the light crosses only where the two meet.
   */
  light: 0.07,
  /** That light fades as it goes into the other glass, as a reflection would: it is down to a third this far from where the two meet (× that glass's half height). */
  lightFade: 1,
}

/** The bridge's softness between glass of this height (px) and glass as tall or taller (COHESION); 0 while it is off. */
export function cohesionSoftness(height: number) {
  if (!COHESION.on) return 0
  return Math.min(Math.max(COHESION.reach * height, COHESION.reachMin), Math.max(COHESION.reachMin, COHESION.reachMax))
}

/**
 * Budding: a row of droplets let out of a body's end as one chain (GlassLayer with more than one
 * `data-glass-drop`; GlassSearch's layers). The body pulls back, and its end leaves the first
 * droplet behind where that one belongs: it swells there and pinches off. The others come out
 * of the first one's far side as one small string, and grow as they spread to their places,
 * letting go of each other on the way. Going back in is one quick motion (SPRINGS.budIn). Each
 * droplet's own element rides with it (GlassLayer writes where it is and how far out). These
 * values are the look: do not tune them casually.
 */
export const BUD = {
  /**
   * The body has pulled back for this long (seconds) before the first droplet shows. The others
   * follow it together, `lead` later, each of them `stagger` after the one before: the first is
   * out and free of the body while the rest are still a small cluster at its end.
   */
  wait: 0.117,
  lead: 0.05,
  stagger: 0.02,
  /** Where the others start from: this share of the way from the first droplet's place to their own (0 = all out of the first, 1 = each in its place). */
  from: 0.5,
  /** A droplet's size as it comes out (× its own). It is full size this far along its way (0–1), each one after the first that much later. */
  seed: 0.35,
  grown: 0.55,
  grownStep: 0.05,
  /** The furthest a droplet swings past its place (× its way there). The canvas keeps room for it. */
  overshoot: 0.06,
  /** The bridge between a droplet and what it buds from: its softness at most, × the glass's height at rest. */
  softness: 0.26,
}

/**
 * Presses the kit sends itself: GlassPopup keeps a press that would open its surface and hands it
 * on when it is let go. Such a press is no pointer holding the glass: nothing is pulled or lit by
 * it, and no release follows it. Whoever dispatches one adds it here first.
 */
export const HANDED_ON = new WeakSet<Event>()

/**
 * The kit's two tempos. `default`: every motion at the time it was made with. `quick`: the same
 * motions in less time, after Emil Kowalski's rules for interface motion: a list or a menu that opens
 * is in place within 2% by 250 ms and gone by 200 (closing a little faster than opening), a
 * disclosure by 300, a label that changes by 250. Only the time changes, never the shape. The page's tempo is `setGlassTempo`'s
 * (it also marks <html data-glass-tempo>); a component's `tempo` prop overrides it for that one.
 */
export type GlassTempo = 'default' | 'quick'
/** What `quick` plays the motions at. Popups: × their pace. Menu: its spring times (seconds). */
export const QUICK = {
  /** The stretch (Select, Dropdown Menu): 2.12 × as fast opening (in place by 250 ms), 1.12 × closing (gone by 200 ms). */
  stretch: { open: 2.12, close: 1.12 },
  /** The morph (Popover, Dropdown Menu `over`): the way down included, in place by 250 ms; back in by 200 ms. */
  morph: { open: 3.4, close: 2.08 },
  /** The growing menu (Menu): MENU.open and MENU.close in place of Glass HQ's 0.42 and 0.32. */
  menu: { open: 0.4, close: 0.27 },
}
let tempoNow: GlassTempo = 'default'
const tempoListeners = new Set<() => void>()
/** The page's tempo. */
export const glassTempo = () => tempoNow
/** Sets the page's tempo, for every component that has no `tempo` of its own. */
export function setGlassTempo(tempo: GlassTempo) {
  tempoNow = tempo
  if (typeof document !== 'undefined') {
    if (tempo === 'quick') document.documentElement.dataset.glassTempo = 'quick'
    else delete document.documentElement.dataset.glassTempo
  }
  tempoListeners.forEach((l) => l())
}
/** Told whenever the page's tempo changes (for React: useGlassTempo in glass-layer.tsx). */
export function onGlassTempo(listener: () => void) {
  tempoListeners.add(listener)
  return () => void tempoListeners.delete(listener)
}
/** A component's tempo: its own `tempo` prop, else the page's. */
export const tempoOf = (own?: GlassTempo) => own ?? tempoNow
/**
 * The CSS times `quick` changes, as custom properties: a label or an icon that changes (GlassSwap,
 * Action Button's letters, a popup control's label). The nearest `data-glass-tempo` decides, so a
 * component's own `tempo` wins over the page's.
 */
export const TEMPO_CSS = `[data-glass-tempo=quick]{--glass-swap-time:.25s;--glass-swap-ease:cubic-bezier(0.23,1,0.32,1);--glass-letter-time:.25s;--glass-letter-ease:cubic-bezier(0.23,1,0.32,1)}
[data-glass-tempo=default]{--glass-swap-time:.38s;--glass-swap-ease:cubic-bezier(.2,.8,.2,1);--glass-letter-time:.4s;--glass-letter-ease:ease-out}`

/** A rubber band: a short pull follows almost one to one, a long one nears `limit` and never reaches it. */
export function rubberBand(offset: number, limit: number, resistance = 0.55) {
  if (!(limit > 0)) return 0
  return Math.sign(offset) * limit * (1 - 1 / ((Math.abs(offset) * resistance) / limit + 1))
}

/**
 * The gooey popup: a surface (a list, a menu, a popover) that swells out of its anchor as one
 * body of glass, holds on by a neck that thins and snaps, and plays the same motion backwards to
 * close. Used by GlassPopup (`glass-popup.tsx`). These values are the look: do not tune them casually.
 */
export const GOOEY = {
  /** How heavy the two halves are. Heavier glass is thrown less by a jolt and swings back slower. */
  weight: 6,
  /** The panel opening: speed, and damping (below 1 it overshoots as it lands). */
  openSpeed: 11,
  openDamping: 1,
  /** Closing replays the opening backwards, at closeSpeed / openSpeed × its pace (equal = the same pace). */
  closeSpeed: 26,
  /** The panel lets go of the trigger once it is this far open (0–1). */
  detachAt: 0.1,
  /** How fast the neck thins once it lets go (lower = a slower snap). */
  snapSpeed: 5.6,
  /** Bridge softness in px at full strength, and how far the panel leans back towards the trigger. */
  neckSoftness: 50,
  neckPull: 11,
  /** The jolt when the neck snaps: its strength, how fast it swings, how soon it dies out (higher = sooner). */
  kick: 6,
  recoilSpeed: 4,
  recoilDamping: 1,
  /** How far each half is thrown by a jolt, and how far the trigger sags while attached (px). */
  triggerJolt: 0,
  panelJolt: 0,
  triggerSag: 6,
  /** The list: how far open the panel is when the first option appears (0–1), the delay between options and each one's fade (seconds). */
  itemsAt: 0.85,
  itemsGap: 0.06,
  itemsFade: 0.22,
  /**
   * Small controls only: a single icon, or a label of about five letters (up to roughly twice as
   * wide as they are tall). The bridge is as wide as the whole control there, so it gets its own
   * softness in px (in place of neckSoftness), a fade of that softness towards the control's far
   * edge (0–1, and how far in it recovers, × the height) and a neck no thinner than this × the
   * height, at first and once it has gathered. Wider controls keep the values above.
   */
  smallNeckSoftness: 14,
  smallEdgeFade: 1,
  smallEdgeReach: 0.5,
  smallNeck: 0.6,
  smallNeckWide: 1.2,
}

/**
 * The morphing popup: a control that becomes its surface. The surface (Card's glass, as in the
 * gooey popup) comes out over the control itself: round all the way, a little past its own box,
 * then settled, while the control lets go of its label and its glass gives way to the card. The
 * surface's content comes into focus inside it as it grows. Closing is a calmer motion of its
 * own: the content goes first and the surface slides back into the control, slowing as it lands. Used by GlassPopup with `opening: 'morph'` (`glass-popup.tsx`). These values are the
 * look: do not tune them casually.
 */
export const MORPH = {
  /** The side that grows the most: its speed, and damping (below 1 it lands past the surface and comes back). */
  openSpeed: 30,
  openDamping: 1,
  /** The other side follows on a slower spring with more bounce. */
  crossSpeed: 16,
  crossDamping: 0.58,
  /**
   * While the first side runs ahead of the other, the glass is this much thinner across (× how
   * far ahead, 0–1); as the other catches up and passes it, as much wider.
   */
  pinch: 0,
  /** Corners, frost and the content's focus follow at this speed, without a bounce. */
  calmSpeed: 12,
  /** Closing replays the opening backwards, at this × its pace. */
  closePace: 1.7,
  /** The control's label is gone once the surface is this far out (0–1). */
  labelOut: 0.02,
  /** The content fades in with the calm follow, and is fully visible once that is this far (0–1). */
  contentFade: 0.75,
  /** How soft the label gets as it goes, and the content as it starts (a blur, CSS px). */
  labelBlur: 0,
  contentBlur: 5.5,
  /** How much of the surface's growth the content takes: 1 = it is as small as the glass is, 0 = full size from the start, only cut to the glass. */
  zoom: 1,
  /**
   * Not gooey: the surface and the control are two shapes laid over each other, with a clean
   * edge where they meet. `gooey: 1` melts them there instead, by `softness` CSS px.
   */
  gooey: 0,
  softness: 40,
  /** How the surface starts, in the control's middle: 0 = a circle as tall as the control, 1 = the control's own box. */
  seed: 1,
  /** It stays round all the way until the calm follow is this far (0–1); its own corners come after. */
  cornersFrom: 0.3,
  /**
   * Its weight. At the press the control is thrown down (`kick`: how hard; `throw`: how far a
   * throw of 1 carries it, CSS px) and swings back at `swingSpeed`, dying out by `swingDamping`
   * (below 1 it swings to and fro). Heavier glass is thrown less and swings slower.
   */
  weight: 8,
  kick: 8,
  swingSpeed: 17.5,
  swingDamping: 0.6,
  throw: 80,
  /** The surface comes out this long after the press (seconds): the control is thrown first. */
  openDelay: 0.1,
  /**
   * The surface's way into place: as it grows it is carried up to `drop` CSS px above its place
   * (negative: below), and comes down `dropDelay` seconds after the press on a soft spring
   * (`dropSpeed`; `dropDamping` 1 = no bounce). 0 px = it grows where it is.
   */
  drop: 60,
  dropDelay: 0.2,
  dropSpeed: 9,
  dropDamping: 1,
  /** Asked to close, the surface stays as it is this long (seconds) before it goes back in. */
  closeDelay: 0,
  /**
   * `closeSoft: 1`: closing is a motion of its own (`0`: the opening played backwards). The
   * surface goes back into the control on one spring with no bounce (`closeSpeed`), slowing as it
   * lands, and the control stays still: it is not thrown, does not swell and does not light up. The content
   * does not wait for the glass: it is gone `closeFade` seconds after the close begins. A choice's
   * light comes into the control with the surface and narrows to `closeGlowReach` (× the control's
   * height) as it does, so it does not flood the control. `closeKick`:
   * with the opening played backwards, how much of the throw the control takes once the surface
   * is back in (× `kick`; 0 = it stays still).
   */
  closeSoft: 1,
  closeSpeed: 14,
  closeFade: 0.12,
  closeGlowReach: 1,
  closeKick: 1,
  /** The control's own glass (clear, lit) gives way to the card's between these two points of the calm follow (0–1). */
  frostFrom: 0,
  frostTo: 0.05,
}

/**
 * The growing popup: a control whose glass becomes its menu. The control's own outline is thrown
 * towards where the menu lies (below, above or beside it) and swells into it as it goes: the edge
 * that leads runs on one spring and the size on another, on each of the two axes, so the edge on
 * the control's side is carried along behind the body before it comes back to its place, and the
 * glass lands past the menu and settles. On the way it is a pill, round all the way, and takes
 * the menu's own corners once it is there. The control's label goes at once and its clear glass gives
 * way to the card's early on; the menu's content comes into focus
 * under the glass a little larger than it is, from the edge by the control, and settles to its
 * size. Closing, every spring runs back as one: the shape shrinks into the control, box to box.
 * A close that is interrupted carries on from where it is, at the speed it has. It takes no light
 * from a press (GLOW is not used here). Used by GlassPopup with `opening: 'grow'`
 * (`glass-popup.tsx`). The opening is the context menu of iOS 26, measured frame by frame on a
 * screen recording (the box of the glass, its corners and the size of the content on every frame
 * of five openings) and played over this menu's own time; the springs below are the fits. The
 * growing shape itself, and what lies on it, came with Glass HQ's liquid-glass 0.0.2 (MIT,
 * https://github.com/Glass-HQ/liquid-glass). These values are the look: do not tune them casually.
 */
export const MENU = {
  /**
   * The pace of the opening, a spring's period in seconds (`open`) and its bounce: what lies on
   * the glass follows it (the label, the content, the frost, the corners). 0.94 settles in about
   * 0.59 s, as Popover's shape does.
   */
  open: 0.94,
  openBounce: 0.18,
  /** Closing: one spring for everything. 0.56 settles in about 0.42 s, as Popover's closing does. */
  close: 0.56,
  closeBounce: 0.1,
  /**
   * The shape, opening, along the way to the menu: the edge that leads (`reach`, a period in
   * seconds, and how far past the menu it lands, `reachBounce`) and the size (`size`,
   * `sizeBounce`). The size is there first and the edge lands past its place, so the whole body
   * is thrown past the menu and comes back.
   */
  reach: 0.43,
  reachBounce: 0.47,
  size: 0.33,
  sizeBounce: 0,
  /** The same across it: slower, and only a little past the menu. */
  reachAcross: 0.54,
  reachAcrossBounce: 0.28,
  sizeAcross: 0.58,
  sizeAcrossBounce: 0.2,
  /**
   * On the way the corners stay round: no tighter than `round` × the shape's shorter side (0.5: a
   * pill), until the pace is `roundFrom` of the way (0–1), easing to the menu's own corners by `roundUntil`.
   */
  round: 0.5,
  roundFrom: 0.55,
  roundUntil: 0.85,
  /** The control's label goes between these two points of the way (0–1), softening by `labelBlur` CSS px. */
  labelFrom: 0.01,
  labelTo: 0.12,
  labelBlur: 3,
  /** The menu's content shows between these two points, coming out of a blur of `contentBlur` CSS px (0 = none: the cheapest). */
  contentFrom: 0.3,
  contentTo: 0.7,
  /** Closing, the content does not wait for the glass: it is gone this long (seconds) after the close begins. */
  closeFade: 0.12,
  contentBlur: 8,
  /**
   * The content shows larger than it is by `contentZoom` (0.2: a fifth), from the edge by the
   * control, and is its own size by the end of the way; it starts to settle `contentZoomFrom` of the way along.
   */
  contentZoom: 0.22,
  contentZoomFrom: 0.45,
  /** The control's glass (clear, lit) gives way to the card's between these two points. */
  frostFrom: 0,
  frostTo: 0.3,
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
export const rgbCss = (c: Rgb) => `rgb(${Math.round(c[0] * 255)} ${Math.round(c[1] * 255)} ${Math.round(c[2] * 255)})`

const isVisibleColor = (c: string) => !!c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c) && !/\/\s*0\)$/.test(c)

/** The colour an element sits on: the first ancestor with a painted background. */
export function surfaceColorOf(el: Element | null): string {
  for (let a = el; a; a = a.parentElement) {
    const c = getComputedStyle(a).backgroundColor
    if (isVisibleColor(c)) return c
  }
  return getComputedStyle(document.documentElement).colorScheme.includes('dark') ? 'black' : 'white'
}

/** The lens is designed 120 units tall; every optic below is in those units. */
export const DESIGN_HEIGHT = 120

// Persistent controls use their CSS materials. An overlay can warm the optional
// renderer in the background without blocking the interaction that opened it.
let engine: GlassEngine | null = null
let renderer: typeof import('./webgl') | null = null
let requested = false

export function prefersLightweightGlass() {
  return window.matchMedia('(max-width: 767px), (pointer: coarse), (prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)').matches
}

export function prepareGlassEngine() {
  if (requested || typeof window === 'undefined' || prefersLightweightGlass()) return
  requested = true
  const load = async () => {
    if (document.hidden || prefersLightweightGlass()) {
      requested = false
      return
    }
    try {
      const module = await import('./webgl')
      if (document.hidden || prefersLightweightGlass()) {
        requested = false
        return
      }
      engine = module.createEngine(() => {
        engine = null
        renderer = null
      })
      if (engine) renderer = module
    } catch {
      // A failed chunk or unavailable graphics context leaves the CSS surface usable.
      engine = null
    }
  }
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(load)
  else window.setTimeout(load, 200)
}

export function getGlassEngine(): GlassEngine | null {
  return engine && !prefersLightweightGlass() ? engine : null
}

export function getGlassRenderer() {
  return getGlassEngine() ? renderer : null
}
