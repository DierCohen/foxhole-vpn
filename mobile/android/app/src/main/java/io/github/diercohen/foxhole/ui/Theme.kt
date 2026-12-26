package io.github.diercohen.foxhole.ui

import androidx.compose.ui.graphics.addOutline
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.composed
import kotlin.math.ceil
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.layout.layout
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.LinearGradientShader
import androidx.compose.ui.graphics.RadialGradientShader
import androidx.compose.ui.graphics.Shader
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.draw.innerShadow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextMotion
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.github.diercohen.foxhole.R
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.sin

// The window's look on Android (gui/renderer/style.css, its .android rules: solid panels, no blur): its colors, by night
// and by day (the light theme: Look.kt), its type, and CSS's gradients and box shadows as Compose draws them.

/**
 * style.css's :root colors, and in the light theme (`light`) its [data-theme="light"] ones, under the names they have there;
 * the account without Firefox's VPN turned on has them all in dark red (body[data-unentitled]). The phase's colors glide
 * from one phase's to the next: they're read where they're drawn, so only what draws them is drawn again as they do, not
 * the screens.
 */
@Stable
class Palette(
  val unentitled: Boolean = false,
  a1: androidx.compose.runtime.State<Color> = mutableStateOf(Color(0xFF8B5CFF)),
  a2: androidx.compose.runtime.State<Color> = mutableStateOf(Color(0xFF45B6FF)),
  onInk: androidx.compose.runtime.State<Color> = mutableStateOf(Color.White),
  val light: Boolean = false,
  d1: androidx.compose.runtime.State<Color> = a1,
  d2: androidx.compose.runtime.State<Color> = a2,
) {
  private val g1 = a1
  private val g2 = a2
  private val g3 = d1
  private val g4 = d2
  private val on = onInk

  /** What's one color by night and another by day. */
  fun by(night: Color, day: Color) = if (light) day else night

  private fun by(night: Long, day: Long) = Color(if (light) day else night)

  /** The same, for the account without Firefox's VPN turned on in reds of its own. */
  private fun by(night: Long, day: Long, nightRed: Long, dayRed: Long) = if (unentitled) by(nightRed, dayRed) else by(night, day)

  val bg = by(0xFF07060C, 0xFFF3F0FA, 0xFF0C0507, 0xFFFAF0F1)
  val ink = by(0xFFF6F3FB, 0xFF1D1631)
  val fox = by(0xFFFF7A1A, 0xFFFF7A1A, 0xFFC0182F, 0xFFC0182F)
  val fox2 = by(0xFFFF3D6E, 0xFFFF3D6E, 0xFF8E1024, 0xFF8E1024)
  val mint = by(0xFF2EF2B0, 0xFF14C795, 0xFFE0384F, 0xFFD8304A)
  val sky = by(0xFF45B6FF, 0xFF2F9DFF, 0xFFA3142A, 0xFFA3142A)
  val violet = by(0xFF8B5CFF, 0xFF7C4DFF, 0xFF8E1024, 0xFF8E1024)
  val amber = by(0xFFFFC247, 0xFFFFB21A, 0xFFD9364A, 0xFFD9364A)
  val rose = by(0xFFFF5A76, 0xFFEE3560, 0xFFE0384F, 0xFFD8304A)

  // The accents as words and icons: as they are by night, deeper by day, where a neon can't be read. The pale ones: paler
  // still by night, for a badge's few letters on its own tint.
  val mintInk = if (light) by(0, 0xFF05724F, 0, 0xFFB0162C) else mint
  val amberInk = if (light) by(0, 0xFF8A5200, 0, 0xFFB0162C) else amber
  val roseInk = if (light) by(0, 0xFFC01F3F, 0, 0xFFB0162C) else rose
  val foxInk = if (light) by(0, 0xFFB34A00, 0, 0xFFB0162C) else fox
  val cfInk = by(0xFFF38020, 0xFFA34F00) // Cloudflare's orange
  val cf2Ink = by(0xFFFAAE40, 0xFFA34F00) // and its amber
  val relayInk = by(0xFFD9A0FF, 0xFF7A2FD0) // Relay's purple
  val mintPale = by(0xFF79FFCF, 0xFF05724F, 0xFF79FFCF, 0xFFB0162C)
  val rosePale = by(0xFFFF8A99, 0xFFC01F3F)
  val amberPale = by(0xFFFFD27A, 0xFF8A5200)
  val foxPale = by(0xFFFFB27A, 0xFFB34A00)
  val relayPale = by(0xFFE6C2FF, 0xFF7A2FD0)
  val cfPale = by(0xFFFFE2C4, 0xFF8F4500)

  /** The phase's two colors (body[data-phase]), gliding from one phase's to the next. */
  val a1: Color get() = g1.value
  val a2: Color get() = g2.value

  /** The same two for words, icons and lines: by day deeper, as on white the bright ones can't be read. */
  val d1: Color get() = g3.value
  val d2: Color get() = g4.value

  /** Text on the lit mode switch. */
  val onInk: Color get() = on.value

  val ink2 = ink.copy(alpha = if (light) 0.74f else 0.7f)
  val ink3 = ink.copy(alpha = if (light) 0.64f else 0.46f)
  val ink4 = ink.copy(alpha = if (light) 0.44f else 0.22f)

  // What's neutral.
  private val veil = by(0xFFFFFFFF, 0xFF341C68)
  private val shade = by(0xFF000000, 0xFFC2BBD2)
  private val well = by(0xFF000000, 0xFFCBBFE6)
  private val page = by(0xFF07060C, 0xFFF6F3FC, 0xFF07060C, 0xFFFCF4F5)
  private val dim = by(0xFF07060C, 0xFFB8A8E0)

  /** A tint over whatever's under it (a row, a track, a line): white by night, ink by day. */
  fun veil(a: Float) = veil.copy(alpha = a)

  /** What's raised on a panel (a card, a button): a paler dark by night, white by day. */
  fun raised(a: Float) = if (light) Color.White.copy(alpha = 0.72f) else Color.White.copy(alpha = a)

  /** A shadow: by day light itself, so that the same strengths are as soft as they should be there. */
  fun shade(a: Float) = shade.copy(alpha = a)

  /** What's cut into a panel (a box to type in, a switch's groove). */
  fun well(a: Float) = well.copy(alpha = a)

  /** The screens' own color again, over them (a bar, a full screen). */
  fun page(a: Float = 1f) = page.copy(alpha = a)

  /** Over the screens, behind a dialog or a sheet. */
  fun dim(a: Float) = dim.copy(alpha = a)

  /** A light edge: along a panel's top and round it by night; by day the panels are white, and so are their edges. */
  fun edge(a: Float) = Color.White.copy(alpha = if (light) minOf(1f, a * 12f) else a)

  val line = veil(if (light) 0.1f else 0.075f)
  val line2 = veil(if (light) 0.17f else 0.14f)

  /** What a color leans to, to be read. */
  val toward = by(0xFFFFFFFF, 0xFF1D1631)

  // The surfaces: a sheet, a dialog's box, a popover, what's behind a flag, and round each of a stack of flags.
  val sheet: Brush = linear(160f, by(0xFF221B32, 0xFFFFFFFF), by(0xFF100D1A, 0xFFF6F2FD))
  val box: Brush = linear(160f, by(0xFF261E38, 0xFFFFFFFF, 0xFF361119, 0xFFFFFCFC), by(0xFF110E1C, 0xFFF6F2FD, 0xFF15070B, 0xFFFCEEF0))
  val pop = by(0xFF120E1D, 0xFFFFFFFF)
  val plain: Brush = linear(135f, by(0xFF2E2545, 0xFFF1EBFD), by(0xFF171222, 0xFFDCD2F2)) // a country's code, where it has no flag
  val bead = by(0xFF1C1628, 0xFFE9E3F6)
  val rim = by(0xFF1A1424, 0xFFFFFFFF)

  /** An accent as words on its own dark tint: toward white by night (color-mix(in oklab, c p, #fff)), `day` by day. */
  fun lit(c: Color, p: Float, day: Color) = if (light) day else lerpWhite(c, p)
}

val LocalPalette = staticCompositionLocalOf { Palette() }

/** The type: the language's fonts, sizes in the window's px (its WebView ignored the system's font size: textZoom 100). */
@Immutable data class Type(val family: FontFamily, val rtl: Boolean)

val LocalType = staticCompositionLocalOf { Type(FontFamily.Default, false) }

/** The relay's purples, its buttons' (by night and by day; its words' and icons': Palette.relayInk, relayPale). */
object RelayColors {
  val a = Color(0xFFB76BFF)
  val b = Color(0xFFFF6BD6)
}

/** The bridge's own colors, its buttons' (as the relay's: its words' are Palette.cfInk, cf2Ink): Cloudflare's orange, its amber. */
object BridgeOrange {
  val a = Color(0xFFF38020)
  val b = Color(0xFFFAAE40)
  val orb = listOf(Color(0xFFFFD29A), Color(0xFFF38020), Color(0xFFFAAE40)) // .bridge-send .lock-orb
}

/** CSS's cubic-bezier(0.16, 1, 0.3, 1), the window's --out, and its --spring. */
val Out = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)
val Spring = CubicBezierEasing(0.2f, 0.9f, 0.25f, 1.2f)

/** color-mix(in oklab, a p, b): with transparent, a at that alpha. */
fun mix(a: Color, p: Float, b: Color = Color.Transparent): Color =
  if (b.alpha == 0f) a.copy(alpha = a.alpha * p) else lerp(b, a, p)

private val variable = intArrayOf(400, 450, 500, 550, 600, 650, 700, 750, 800, 850, 900)

/** Persian in Vazirmatn (its letters only, as the window's: the rest in the system's font), Russian in Golos Text. */
private val vazirmatn = FontFamily(variable.map { w -> Font(R.font.vazirmatn, FontWeight(w), variationSettings = FontVariation.Settings(FontVariation.weight(w))) })
private val golos = FontFamily(variable.map { w -> Font(R.font.golos_text, FontWeight(w), variationSettings = FontVariation.Settings(FontVariation.weight(w))) })

/** A language's own font (the language switch's names are each in theirs). */
fun familyFor(lang: String) = when (lang) {
  "fa" -> vazirmatn
  "ru" -> golos
  else -> FontFamily.Default
}

val Mono = FontFamily.Monospace

/** A phase's colors: its two, the words' on them, and by day its two deeper ones, for words, icons and lines. */
@Immutable data class Tones(val a1: Color, val a2: Color, val onInk: Color, val d1: Color = a1, val d2: Color = a2)

private fun tones(a1: Long, a2: Long, onInk: Long) = Tones(Color(a1), Color(a2), Color(onInk))
private fun tones(a1: Long, a2: Long, onInk: Long, d1: Long, d2: Long) = Tones(Color(a1), Color(a2), Color(onInk), Color(d1), Color(d2))

/** The colors of the phase the state's in (style.css body[data-phase], data-relay, data-lost, data-unentitled), by night or by day. */
fun tonesFor(s: State?, light: Boolean): Tones {
  val ph = s?.phase ?: Phase.OFF
  val lost = s?.lost != null && ph != Phase.BUSY
  val relay = s?.relayOn == true
  return if (light) when {
    s?.entitled == false -> tones(0xFFD8304A, 0xFFA3142A, 0xFFFFFFFF, 0xFFB0162C, 0xFF8E1024)
    lost -> tones(0xFFFFB21A, 0xFFFF9F1A, 0xFF1D1200, 0xFFA86200, 0xFFB06400)
    ph == Phase.BUSY -> tones(0xFFFFB21A, 0xFFFF7A1A, 0xFF1D1200, 0xFFA86200, 0xFFCF4A06)
    ph == Phase.ON && relay -> tones(0xFFB066FF, 0xFFFF62D2, 0xFF1A0326, 0xFF8A35E6, 0xFFC92C9A)
    ph == Phase.GLOBAL && relay -> tones(0xFFC955FF, 0xFF7C5CFF, 0xFFFFFFFF, 0xFF9A2FDC, 0xFF5F3BE6)
    ph == Phase.ON -> tones(0xFF17CF9B, 0xFF2F9DFF, 0xFF03150F, 0xFF008160, 0xFF1470CC)
    ph == Phase.GLOBAL -> tones(0xFFFF7F22, 0xFFFF3D6E, 0xFFFFFFFF, 0xFFCF4A06, 0xFFD81F56)
    else -> tones(0xFF8F63FF, 0xFF3AA5FF, 0xFF1D1631, 0xFF6A35E8, 0xFF1F78D8) // its switch's thumb is white
  } else when {
    s?.entitled == false -> tones(0xFFC0182F, 0xFF7A0F1F, 0xFFFFFFFF)
    lost -> tones(0xFFFFC247, 0xFFFF9F1A, 0xFF1D1200)
    ph == Phase.BUSY -> tones(0xFFFFC247, 0xFFFF7A1A, 0xFF1D1200)
    ph == Phase.ON && relay -> tones(0xFFB76BFF, 0xFFFF6BD6, 0xFF1A0326)
    ph == Phase.GLOBAL && relay -> tones(0xFFD35CFF, 0xFF7C5CFF, 0xFFFFFFFF)
    ph == Phase.ON -> tones(0xFF2EF2B0, 0xFF45B6FF, 0xFF03150F)
    ph == Phase.GLOBAL -> tones(0xFFFF8A2A, 0xFFFF3D6E, 0xFFFFFFFF)
    else -> tones(0xFF8B5CFF, 0xFF45B6FF, 0xFFFFFFFF)
  }
}

/** The colors the screens are in: the phase's, each gliding over 1.4 s, by night or by day (`light`: Look.kt), at once as that changes. */
@Composable
fun phasePalette(s: State?, light: Boolean): Palette {
  val t = tonesFor(s, light)
  val unentitled = s?.entitled == false
  // with Reduce Motion a little quicker, eased out (style.css's still body)
  val glide = tween<Color>(1400, easing = Out)
  return key(light) {
    val g1 = keptColorAsState(t.a1, glide, stillTween(500))
    val g2 = keptColorAsState(t.a2, glide, stillTween(500))
    val g3 = if (light) keptColorAsState(t.d1, glide, stillTween(500)) else g1
    val g4 = if (light) keptColorAsState(t.d2, glide, stillTween(500)) else g2
    val ink = rememberUpdatedState(t.onInk)
    remember(unentitled) { Palette(unentitled, g1, g2, ink, light, g3, g4) }
  }
}

/** The window's text as it's set: 14px, 1.45 high, the line's room shared above and below as CSS does. */
fun TextStyle.css(size: Float, weight: Int = 400, color: Color = Color.Unspecified, lineHeight: Float = 1.45f, spacing: Float = 0f): TextStyle =
  merge(
    TextStyle(
      fontSize = size.sp, fontWeight = FontWeight(weight), color = color, lineHeight = lineHeight.em,
      letterSpacing = spacing.em,
      lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None),
      platformStyle = PlatformTextStyle(includeFontPadding = false),
    ),
  )

/**
 * Text as CSS lays it out: each line its style's line height, and the box no taller. Compose pads a line shorter than
 * its font to the font's height, so no glyph is cut (most of Persian's: Vazirmatn's is 1.56 em, the window's lines
 * mostly 1.45; a big code's, at 1); CSS lets the glyphs stand out of the line instead.
 */
@Composable
fun CssText(
  text: AnnotatedString,
  modifier: Modifier = Modifier,
  style: TextStyle = TextStyle.Default,
  onTextLayout: ((TextLayoutResult) -> Unit)? = null,
  overflow: TextOverflow = TextOverflow.Clip,
  softWrap: Boolean = true,
  maxLines: Int = Int.MAX_VALUE,
  minLines: Int = 1,
  inlineContent: Map<String, InlineTextContent> = mapOf(),
) {
  val lines = remember { IntArray(1) }
  BasicText(
    text, modifier.cssLines(style, lines), style, { lines[0] = it.lineCount; onTextLayout?.invoke(it) },
    overflow, softWrap, maxLines, minLines, inlineContent,
  )
}

@Composable
fun CssText(
  text: String,
  modifier: Modifier = Modifier,
  style: TextStyle = TextStyle.Default,
  onTextLayout: ((TextLayoutResult) -> Unit)? = null,
  overflow: TextOverflow = TextOverflow.Clip,
  softWrap: Boolean = true,
  maxLines: Int = Int.MAX_VALUE,
  minLines: Int = 1,
) = CssText(remember(text) { AnnotatedString(text) }, modifier, style, onTextLayout, overflow, softWrap, maxLines, minLines)

/**
 * A text's box as CSS has it (CssText): `lines` lines, as its layout last had (its onTextLayout), each the style's
 * line height; the padding Compose added above and below cut off, the glyphs where CSS draws them.
 */
fun Modifier.cssLines(style: TextStyle, lines: IntArray): Modifier = layout { m, c ->
  val p = m.measure(c.copy(minHeight = 0, maxHeight = Constraints.Infinity))
  val lh = style.lineHeight
  val fs = style.fontSize
  val line = when {
    lh.isSp -> lh.toPx()
    lh.isEm && fs.isSp -> fs.toPx() * lh.value
    else -> 0f
  }
  // each line ceil(line) high, as Compose's line height sets it; what's over that is its padding, the top's the bigger half
  val css = lines[0] * ceil(line).toInt()
  val extra = p.height - css
  if (lines[0] == 0 || line <= 0f || extra <= 0) layout(p.width, p.height.coerceIn(c.minHeight, c.maxHeight)) { p.place(0, 0) }
  else {
    val h = css.coerceIn(c.minHeight, c.maxHeight)
    layout(p.width, h) { p.place(0, (h - css) / 2 - (extra + 1) / 2) }
  }
}

/**
 * The base text: the language's font, the window's ink. Its glyphs aren't hinted (TextMotion.Animated), as Chrome's
 * aren't: hinted, they're narrower at small sizes (about 1% at 12px), and lines would break elsewhere than the window's.
 */
@Composable
fun baseText(): TextStyle =
  TextStyle(fontFamily = LocalType.current.family, color = LocalPalette.current.ink, textMotion = TextMotion.Animated).css(14f)

/** The language, its font and its way (right to left in Persian), and the window's text sizes, for what's inside. */
@Composable
fun Themed(words: Words, palette: Palette, content: @Composable () -> Unit) {
  val d = LocalDensity.current
  CompositionLocalProvider(
    LocalPalette provides palette,
    LocalType provides Type(familyFor(words.lang), words.rtl),
    LocalWords provides words,
    LocalLayoutDirection provides if (words.rtl) LayoutDirection.Rtl else LayoutDirection.Ltr,
    LocalDensity provides Density(d.density, 1f),
    content = content,
  )
}

val LocalWords = staticCompositionLocalOf { Words.EN }

// ── CSS's gradients ─────────────────────────────────────────────────────────────────────────────────────────

/** A color stop: where (0 to 1; null: spread between its neighbors, as CSS does), and its color. */
data class Stop(val color: Color, val at: Float? = null)

private fun placed(stops: List<Stop>): Pair<List<Color>, List<Float>> {
  val at = stops.map { it.at }.toMutableList()
  if (at.first() == null) at[0] = 0f
  if (at.last() == null) at[at.lastIndex] = 1f
  var i = 0
  while (i < at.size) {
    if (at[i] != null) {
      i++
      continue
    }
    val from = i - 1
    var to = i
    while (at[to] == null) to++
    for (k in i until to) at[k] = at[from]!! + (at[to]!! - at[from]!!) * (k - from) / (to - from)
    i = to
  }
  // CSS: a stop before the one ahead of it is moved up to it
  for (k in 1 until at.size) if (at[k]!! < at[k - 1]!!) at[k] = at[k - 1]
  return stops.map { it.color } to at.map { it!! }
}

/** linear-gradient(<angle>deg, …): 0 up, 90 to the right (the inline end's way: `rtl` mirrors it, as --end does). */
fun linear(angle: Float, vararg stops: Stop): Brush = object : ShaderBrush() {
  override fun createShader(size: Size): Shader {
    val a = angle * PI.toFloat() / 180f
    val dx = sin(a)
    val dy = -cos(a)
    val half = (abs(size.width * dx) + abs(size.height * dy)) / 2f // the gradient line's half length, as CSS has it
    val c = Offset(size.width / 2f, size.height / 2f)
    val (colors, at) = placed(stops.toList())
    return LinearGradientShader(c - Offset(dx * half, dy * half), c + Offset(dx * half, dy * half), colors, at)
  }

  override fun equals(other: Any?) = other is ShaderBrush && other.toString() == toString()
  override fun hashCode() = toString().hashCode()
  override fun toString() = "linear($angle, ${stops.toList()})"
}

fun linear(angle: Float, a: Color, b: Color) = linear(angle, Stop(a), Stop(b))

/** CSS's backgrounds over each other, the first on top, as one brush. */
fun layers(vararg over: Brush): Brush = object : ShaderBrush() {
  override fun createShader(size: Size): Shader =
    over.map { (it as ShaderBrush).createShader(size) }.reduceRight { top, under -> android.graphics.ComposeShader(under, top, android.graphics.PorterDuff.Mode.SRC_OVER) }
}

/** A way's ground (style.css .relay-zone, .bridge-zone): `ground`, a glow at its top end (`end`) and one at its bottom start (`start`) over it. */
fun wayGround(end: Color, start: Color, ground: Brush): Brush = layers(
  radial(1f, 0f, Stop(end), Stop(Color.Transparent, 0.58f), rx = 1.2f, ry = 0.8f),
  radial(0f, 1f, Stop(start), Stop(Color.Transparent, 0.62f), rx = 1f, ry = 0.7f),
  ground,
)

/** By day the bridge's and the relay's, pastels: their cards' in Settings and their dialogs'. */
val BRIDGE_DAY = wayGround(Color(0x4DFAAE40), Color(0x2EF38020), linear(160f, Stop(Color(0xFFFFF1E2)), Stop(Color(0xFFFFEEDD), 0.52f), Stop(Color(0xFFFFEAD5))))
val RELAY_DAY = wayGround(Color(0x33FF62D2), Color(0x337C5CFF), linear(160f, Stop(Color(0xFFF3E8FF)), Stop(Color(0xFFF0E6FF), 0.52f), Stop(Color(0xFFECE3FF))))

/**
 * radial-gradient(circle at x y, …) or an ellipse's (`rx`, `ry`: its radii, as fractions of the box; by default the
 * circle reaching the farthest corner, as CSS's). The center as fractions of the box.
 */
fun radial(cx: Float, cy: Float, vararg stops: Stop, rx: Float? = null, ry: Float? = null, radiusPx: Float? = null): Brush = object : ShaderBrush() {
  override fun createShader(size: Size): Shader {
    val c = Offset(size.width * cx, size.height * cy)
    val far = max(
      max(hypot(c.x, c.y), hypot(size.width - c.x, c.y)),
      max(hypot(c.x, size.height - c.y), hypot(size.width - c.x, size.height - c.y)),
    )
    val (colors, at) = placed(stops.toList())
    if (rx != null && ry != null) {
      // an ellipse: a circle of its width, squeezed to its height
      val r = rx * size.width
      val m = android.graphics.Matrix().apply { setScale(1f, ry * size.height / r, c.x, c.y) }
      return android.graphics.RadialGradient(c.x, c.y, r, colors.map { it.toArgb() }.toIntArray(), at.toFloatArray(), android.graphics.Shader.TileMode.CLAMP).apply { setLocalMatrix(m) }
    }
    return RadialGradientShader(c, radiusPx ?: far, colors, at)
  }

  override fun equals(other: Any?) = other is ShaderBrush && other.toString() == toString()
  override fun hashCode() = toString().hashCode()
  override fun toString() = "radial($cx, $cy, ${stops.toList()}, $rx, $ry, $radiusPx)"
}


// ── CSS's box shadows ───────────────────────────────────────────────────────────────────────────────────────

/**
 * box-shadow: x y blur spread color. Only outside the shape, as CSS draws it: Compose's dropShadow draws under the shape
 * too, and through a see-through background it would show (a lit row, a focused field), where the window's doesn't.
 */
fun Modifier.boxShadow(shape: Shape, y: Dp, blur: Dp, spread: Dp, color: Color, x: Dp = 0.dp): Modifier = composed {
  val graphics = androidx.compose.ui.platform.LocalGraphicsContext.current
  val painter = remember(shape, y, blur, spread, color, x) {
    graphics.shadowContext.createDropShadowPainter(shape, Shadow(radius = blur, color = color, spread = spread, offset = DpOffset(x, y)))
  }
  drawWithCache {
    val inside = androidx.compose.ui.graphics.Path().apply { addOutline(shape.createOutline(size, layoutDirection, this@drawWithCache)) }
    onDrawBehind {
      clipPath(inside, androidx.compose.ui.graphics.ClipOp.Difference) { with(painter) { draw(size) } }
    }
  }
}

/** box-shadow: inset x y blur spread color. */
fun Modifier.insetShadow(shape: Shape, y: Dp, blur: Dp, spread: Dp, color: Color, x: Dp = 0.dp): Modifier =
  innerShadow(shape, Shadow(radius = blur, color = color, spread = spread, offset = DpOffset(x, y)))
