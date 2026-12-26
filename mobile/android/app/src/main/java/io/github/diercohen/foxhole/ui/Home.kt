package io.github.diercohen.foxhole.ui

import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.RowScope
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.runtime.MutableState
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalContext
import kotlin.math.roundToInt
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.invisibleToUser
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.sp
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.windowInsetsTopHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.SubcomposeLayout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import io.github.diercohen.foxhole.KillSwitch
import io.github.diercohen.foxhole.R
import java.text.NumberFormat
import kotlinx.coroutines.delay

// The home screen (index.html's .titlebar and .hero; app.js renderHeader, renderHero, renderCards, renderToast): the
// title bar, and the orb, what's on, the mode switch and the cards in a glass panel, the toast at its top.

/** A flag's place in a text (the window's flagInline): drawn in by FlagText. */
const val FLAG_MARK = ''

/** A location as the window says where it is: its flag, if it has one, then its name. */
fun where(c: Country?): String = if (c == null) "" else (if (FLAGS.containsKey(c.code.uppercase())) "$FLAG_MARK${c.code}$FLAG_MARK" else "") + c.name

/** A line with a location's flag in it (`where`), the flag 1.2 of the text's height, a little room after it. */
@Composable
fun FlagText(text: String, style: TextStyle, modifier: Modifier = Modifier, maxLines: Int = 1, align: TextAlign = TextAlign.Start) =
  FlagText(AnnotatedString(text), style, modifier, maxLines, align)

/** The same, of a line with styles of its own (a location row's code line: Locations.kt codeLine). */
@Composable
fun FlagText(text: AnnotatedString, style: TextStyle, modifier: Modifier = Modifier, maxLines: Int = 1, align: TextAlign = TextAlign.Start) {
  val codes = mutableListOf<String>() // the flags', between each two marks
  val size = style.fontSize
  val annotated: AnnotatedString = buildAnnotatedString {
    var from = 0
    var flag = false
    for (i in 0..text.length) {
      if (i < text.length && text.text[i] != FLAG_MARK) continue
      if (flag) text.text.substring(from, i).let { codes += it; appendInlineContent("flag:$it", " ") } else append(text.subSequence(from, i))
      flag = !flag
      from = i + 1
    }
  }
  // the flag before its name, the room after it toward the name: on the right in Persian
  val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
  val inline = codes.associate { code ->
    "flag:$code" to InlineTextContent(Placeholder(1.65.em, 1.2.em, PlaceholderVerticalAlign.TextCenter)) {
      Box(Modifier.fillMaxSize(), contentAlignment = if (rtl) androidx.compose.ui.AbsoluteAlignment.CenterRight else androidx.compose.ui.AbsoluteAlignment.CenterLeft) {
        FlagInline(code, with(LocalDensity.current) { (size * 1.2f).toDp() })
      }
    }
  }
  CssText(annotated, modifier, style = style.merge(TextStyle(textAlign = align)), maxLines = maxLines, overflow = TextOverflow.Ellipsis, inlineContent = inline)
}

/** The window's glass panel (style.css .glass, Android's: no blur), its edge lit white at the top and in the phase's color below. */
fun Modifier.glass(p: Palette, radius: Dp = 28.dp): Modifier {
  val shape = RoundedCornerShape(radius)
  return this
    .boxShadow(shape, 40.dp, 90.dp, (-40).dp, p.shade(0.85f))
    .background(
      if (p.light) linear(160f, Stop(Color.White.copy(alpha = 0.74f)), Stop(Color.White.copy(alpha = 0.46f), 0.42f), Stop(Color.White.copy(alpha = 0.6f)))
      else linear(160f, Stop(Color.White.copy(alpha = 0.075f)), Stop(Color.White.copy(alpha = 0.02f), 0.42f), Stop(Color.White.copy(alpha = 0.04f))),
      shape,
    )
    .insetShadow(shape, 1.dp, 0.dp, 0.dp, p.edge(0.07f))
    .insetShadow(shape, 0.dp, 0.dp, 1.dp, p.edge(0.06f))
    .litEdge(p, shape)
}

/** The home screen's measures, as style.css has them for a phone and for a TV (and a window 761 to 999 px wide). */
private class HomeSize(screen: Screen) {
  val phone = screen.phone
  val orb = if (phone) OrbSize(176.dp, 56.dp, 30.dp, 10f, 10.dp) else OrbSize(168.dp, 54.dp, 28.dp, 9.5f, 9.dp)
  val orbTop = if (phone) 46.dp else if (screen.h > 880.dp) 40.dp else 34.dp
  val orbBottom = if (phone) 36.dp else if (screen.h > 880.dp) 30.dp else 26.dp
  val heroTop = if (phone) 18.dp else 16.dp
  val heroSide = if (phone) 14.dp else 24.dp
  val heroBottom = if (phone) 14.dp else 14.dp
  val cardsTop = if (phone) 18.dp else 12.dp
  val cardPad = if (screen.short || !phone) 10.dp else 12.dp
  val twoColumns = !phone || screen.w >= 560.dp
  val toastTop = if (phone) 12.dp else 18.dp
  val toastSide = if (phone) 12.dp else 24.dp
}

@Composable
fun Home(s: State, nav: Nav) {
  val screen = LocalScreen.current
  val p = LocalPalette.current
  val scroll = rememberScrollState()
  val orbFocus = remember { FocusRequester() }
  var focused by remember { mutableStateOf(false) }
  // whether a TV's remote is in the home screen (not in a sheet, nor nowhere)
  val remote = Modifier.onFocusChanged { focused = it.hasFocus }.focusGroup()
  // a phone's Update button (only an arrow), in the window, and whether a toast is up: for its popover (UpdateTip)
  val pill = remember { mutableStateOf<Rect?>(null) }
  val toasting = remember { mutableStateOf(false) }
  // a phone's brand (the logo and the wordmark), in the window, whether its popover's open, and where that is (VersionTip)
  val brand = remember { mutableStateOf<Rect?>(null) }
  val verOpen = remember { mutableStateOf(false) }
  val verBox = remember { mutableStateOf<Rect?>(null) }
  // the kill switch's info mark, in the window, and its note (KillSwitchTip)
  val ksInfo = remember { mutableStateOf<Rect?>(null) }
  val ksOpen = remember { mutableStateOf(false) }
  val ksBox = remember { mutableStateOf<Rect?>(null) }
  if (screen.phone) {
    // a phone's: one column that scrolls, the title bar on top of it, glass once the page is under it
    var at by remember { mutableStateOf(Offset.Zero) }
    Box(
      Modifier.fillMaxSize().then(remote).onGloballyPositioned { at = it.positionInRoot() }
        // a press anywhere but the brand's popover and the brand closes it, as Radix's, and still goes where it was; and so the kill switch's note
        .pointerInput(verOpen.value, ksOpen.value) {
          if (!verOpen.value && !ksOpen.value) return@pointerInput
          awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial).position + at
            if (listOfNotNull(brand.value, verBox.value).none { it.contains(down) }) verOpen.value = false
            if (listOfNotNull(ksInfo.value, ksBox.value).none { it.contains(down) }) ksOpen.value = false
          }
        },
    ) {
      Column(Modifier.fillMaxSize().scrolls(scroll).windowInsetsPadding(WindowInsets.safeDrawing)) {
        Spacer(Modifier.height(60.dp))
        Box(Modifier.padding(start = 12.dp, end = 12.dp, bottom = 14.dp)) { Hero(s, nav, orbFocus, toasting, ksInfo) { ksOpen.value = !ksOpen.value } }
      }
      val d = LocalDensity.current.density
      Column(Modifier.fillMaxWidth()) {
        Spacer(Modifier.fillMaxWidth().windowInsetsTopHeight(WindowInsets.safeDrawing).background(p.page(BAR)))
        Box(
          Modifier.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal))
            .drawBehind { drawRect(p.page(BAR), alpha = (scroll.value / (40f * d)).coerceIn(0f, 1f)) },
        ) { TitleBar(s, nav, pill, brand) { verOpen.value = !verOpen.value } }
      }
      UpdateTip(s, nav, pill.value, toasting.value, aside = verOpen.value || ksOpen.value)
      VersionTip(s, nav, brand.value, verOpen, verBox)
      KillSwitchTip(s, nav, ksInfo.value, ksOpen, ksBox)
    }
  } else {
    // a TV's: the title bar, and under it a column that scrolls
    Column(Modifier.fillMaxSize().then(remote).windowInsetsPadding(WindowInsets.safeDrawing)) {
      TitleBar(s, nav)
      Column(Modifier.weight(1f).scrolls(scroll).padding(start = 24.dp, end = 24.dp, bottom = 24.dp)) { Hero(s, nav, orbFocus) }
    }
  }
  val orbOn = (s.phase != Phase.BUSY || s.cancellable) && (s.signedIn || s.guest != null)
  // something over the home screen: a sheet, a dialog, the sign-in screen, Mozilla's page
  val covered = nav.top != null
  // a TV's remote: on the orb at first (Compose would start on the title bar's first chip), once the window has it
  // (before, a request is lost) and the screen is laid out; back on what opened what was over it as that goes; and on
  // the orb if it's nowhere
  val windowFocused = LocalWindowInfo.current.isWindowFocused
  var first by remember { mutableStateOf(true) }
  LaunchedEffect(screen.tv, orbOn, covered, windowFocused, focused) {
    if (!screen.tv || !orbOn || covered || !windowFocused || (!first && focused)) return@LaunchedEffect
    withFrameNanos {}
    val back = if (first) null else nav.backTo(null)
    if (back == null || !runCatching { back.requestFocus() }.getOrDefault(false)) runCatching { orbFocus.requestFocus() }
    first = false
  }
}

// ── The title bar ────────────────────────────────────────────────────────────────────────────

/**
 * The title bar (style.css .titlebar): its items keep their size, and where they don't all fit the least needed give
 * way whole, in turn (app.js fitBar): the wordmark, the data's words, the logo.
 */
@Composable
private fun TitleBar(s: State, nav: Nav, pill: MutableState<Rect?>? = null, brand: MutableState<Rect?>? = null, onBrand: (() -> Unit)? = null) {
  val screen = LocalScreen.current
  val phone = screen.phone
  val height = if (phone) 60.dp else 68.dp
  SubcomposeLayout(Modifier.fillMaxWidth().height(height).padding(start = if (phone) 16.dp else 28.dp, end = if (phone) 12.dp else 24.dp)) { c ->
    val loose = c.copy(minWidth = 0, maxWidth = Constraints.Infinity)
    var level = 0
    while (level < 3) {
      val need = subcompose("measure$level") {
        androidx.compose.runtime.CompositionLocalProvider(LocalMeasuring provides true) { BarItems(s, nav, level, measuring = true) }
      }.sumOf { it.measure(loose).width }
      if (need <= c.maxWidth) break
      level++
    }
    val row = subcompose("bar") { BarItems(s, nav, level, measuring = false, pill, brand, onBrand) }.map { it.measure(c.copy(minWidth = c.maxWidth)) }
    layout(c.maxWidth, c.maxHeight) { row.forEach { it.place(0, (c.maxHeight - it.height) / 2) } }
  }
}

/**
 * The bar's items at a fit `level` (0: all; 1: no wordmark; 2: no data words; 3: no logo). Measuring: in a row of their
 * own sizes. `pill` is told where the Update button is, `brand` where the brand is (a tap on it: `onBrand`).
 */
@Composable
private fun BarItems(
  s: State,
  nav: Nav,
  level: Int,
  measuring: Boolean,
  pill: MutableState<Rect?>? = null,
  brand: MutableState<Rect?>? = null,
  onBrand: (() -> Unit)? = null,
) {
  val screen = LocalScreen.current
  val phone = screen.phone
  val gap = if (phone) 6.dp else 10.dp
  Row(
    if (measuring) Modifier else Modifier.fillMaxWidth(),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(gap),
  ) {
    if (level < 3) Brand(phone, word = level < 1, brand, onBrand)
    if (!measuring) Spacer(Modifier.weight(1f))
    s.update?.let { UpdatePill(it, phone, nav, if (pill != null) Modifier.onGloballyPositioned { c -> pill.value = c.boundsInRoot() } else Modifier) }
    DataChip(s, phone, words = level < 2, nav)
    AccountChip(s, phone, nav)
    val w = LocalWords.current
    IconBtn(R.drawable.ic_terminal, w.t("Logs")) { nav.open(SheetId.LOGS) }
    IconBtn(R.drawable.ic_sliders, w.t("Settings")) { nav.open(SheetId.SETTINGS) }
  }
}

/**
 * The logo and the wordmark. A phone's, tapped (either: they're one button, and shrink as one), says the version
 * (VersionTip): `bounds` is told where they are.
 */
@Composable
private fun Brand(phone: Boolean, word: Boolean, bounds: MutableState<Rect?>? = null, onTap: (() -> Unit)? = null) {
  val clock = LocalClock.current
  val w = LocalWords.current
  val p = LocalPalette.current
  var m: Modifier = Modifier
  if (bounds != null && onTap != null) {
    DisposableEffect(bounds) { onDispose { bounds.value = null } } // the bar too narrow for it: no popover
    m = m.onGloballyPositioned { bounds.value = it.boundsInRoot() }.tap(10.dp, pressed = 0.95f, label = w.t("Version"), onClick = onTap)
  }
  Row(m, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(if (phone) 8.dp else 10.dp)) {
    // the logo, bobbing
    Image(
      painterResource(R.drawable.fox), null,
      Modifier.size(if (phone) 28.dp else 30.dp).graphicsLayer {
        val f = cycle(clock.value, 3f, alternate = true) { EaseInOut.transform(it) }
        translationY = -2.dp.toPx() * f
        rotationZ = -3f * f
      },
    )
    if (word) {
      CssText(
        "Foxhole",
        style = TextStyle(brush = if (p.light) linear(90f, Stop(p.ink), Stop(Color(0xFFA8430C), 0.62f), Stop(Color(0xFFEC5A14))) else linear(90f, Stop(Color.White), Stop(Color(0xFFFFD2B0), 0.55f), Stop(Color(0xFFFF9F6B))))
          .css(if (phone) 18f else 19f, 750, spacing = -0.02f, lineHeight = 1.2f),
      )
    }
  }
}

/** The data chip (style.css .chip.data): a ring of what's left, and the words (a TV's with their label). */
@Composable
private fun DataChip(s: State, phone: Boolean, words: Boolean, nav: Nav) {
  val p = LocalPalette.current
  val w = LocalWords.current
  val u = s.usage
  val r = s.relayStats
  val nf = remember { NumberFormat.getIntegerInstance() }
  val fraction = if (r != null) (1f - r.relayed / 20000f).coerceAtLeast(0f) else if (u == null) 0f else if (u.unlimited) 1f else u.fraction
  val shown by animateFloatAsState(fraction, tween(1400, easing = Out), label = "ring")
  Chip(w.t("Data: what's left, and the sites that spend it"), start = if (!words) 4.dp else if (phone) 3.dp else 4.dp, end = if (words) (if (phone) 11.dp else 14.dp) else 4.dp, onClick = { nav.open(SheetId.DATA) }) {
    Box(contentAlignment = Alignment.Center) {
      Canvas(Modifier.size(if (phone) 30.dp else 32.dp)) {
        val k = size.width / 36f
        val sw = 3.4f * k
        val rad = 15f * k
        drawCircle(p.veil(0.08f), rad, style = Stroke(sw))
        if (shown > 0.001f) {
          val brush = if (p.unentitled) androidx.compose.ui.graphics.SolidColor(p.mint) else linear(135f, p.mint, p.sky)
          drawArc(brush, -90f, 360f * shown, false, Offset(center.x - rad, center.y - rad), Size(2 * rad, 2 * rad), style = Stroke(sw, cap = StrokeCap.Round))
        }
      }
      // standing alone, without its words: the percent left, rounded down as the Bridge's and Relay's; ∞ unlimited; — not known
      if (!words) {
        val part = fraction.coerceIn(0f, 1f)
        val pct = kotlin.math.floor(part * 100).toInt()
        val inf = r == null && u?.unlimited == true
        val said = when {
          r == null && u == null -> AnnotatedString("—")
          inf -> AnnotatedString("∞")
          else -> buildAnnotatedString {
            append(if (part > 0f && pct == 0) "<1" else pct.toString())
            withStyle(SpanStyle(fontSize = 6.5.sp, fontWeight = FontWeight(700))) { append("%") }
          }
        }
        CssText(
          said,
          Modifier.semantics { invisibleToUser() },
          style = baseText().css(if (inf) 15f else 9f, if (inf) 700 else 800, p.ink, lineHeight = 1f, spacing = if (inf) 0f else -0.04f).merge(TextStyle(fontFeatureSettings = "tnum")),
          maxLines = 1, softWrap = false,
        )
      }
    }
    if (words) {
      Column {
        if (!phone) Key(if (r != null) w.t("Relay") else w.t("Data"), color = p.ink3, size = 10f, lineHeight = 1.15f, spacing = 0.14f)
        CssText(
          if (r != null) w.t("{} sent", nf.format(r.relayed)) else if (u == null) "—" else if (u.unlimited) w.t("Unlimited") else w.t("{} left", u.left),
          style = baseText().css(13f, 650, lineHeight = 1.15f).merge(TextStyle(fontFeatureSettings = "tnum")),
          maxLines = 1,
        )
      }
    }
  }
}

/** An account's picture (Mozilla's profile), else its email's first letter, on the fox's colors. */
@Composable
fun Avatar(email: String?, size: Dp = 28.dp, radius: Dp = 10.dp) {
  val p = LocalPalette.current
  val pictures by Client.avatars.collectAsState()
  val picture = email?.lowercase()?.let { pictures[it] }
  val shape = RoundedCornerShape(radius)
  Box(
    Modifier.size(size).boxShadow(shape, 6.dp, 16.dp, (-6).dp, p.fox2).background(linear(135f, p.fox, p.fox2), shape)
      .insetShadow(shape, 1.dp, 0.dp, 0.dp, Color.White.copy(alpha = 0.35f)).clip(shape),
    contentAlignment = Alignment.Center,
  ) {
    if (picture != null) Image(picture, null, Modifier.fillMaxSize(), contentScale = androidx.compose.ui.layout.ContentScale.Crop)
    else CssText((email?.firstOrNull() ?: '?').uppercase(), style = baseText().css(13f * size.value / 28f, 800, Color.White, lineHeight = 1f))
  }
}

@Composable
private fun AccountChip(s: State, phone: Boolean, nav: Nav) {
  val p = LocalPalette.current
  val w = LocalWords.current
  // a TV's has the account's name, unless the Update button needs its room
  val name = !phone && s.update == null
  // signed out (controller.js #guest), it brings the sign-in screen up, as its "?" asks (app.js "account")
  val guest = s.guest != null
  Chip(
    if (guest) w.t("Sign in") else w.t("Account and settings"), start = if (name) 6.dp else 5.dp, end = if (name) 14.dp else 5.dp,
    onClick = { if (guest) Client.fire("showSignIn") else nav.open(SheetId.SETTINGS) },
  ) {
    Avatar(s.email)
    if (name) Line(s.email ?: if (guest) w.t("Sign in") else w.t("Mozilla account"), baseText().css(13f, 600, p.ink2), Modifier.widthIn(max = 150.dp))
  }
}

/** The title bar's Update button (style.css .pill.update): it fills as the update downloads. */
@Composable
private fun UpdatePill(up: Update, phone: Boolean, nav: Nav, modifier: Modifier = Modifier) {
  val p = LocalPalette.current
  val w = LocalWords.current
  val clock = LocalClock.current
  val shape = RoundedCornerShape(if (phone) 13.dp else 14.dp)
  // pressed, the core not yet heard from (app.js updateAsked): it answers the press at once
  val asked = nav.updateAsked && up.phase == null
  val busy = up.phase != null || asked
  val down = up.phase == "downloading" || asked
  // its ways tried, Firefox VPN turning on for it, and while it installs: the wave runs through it (style.css .pill.update.wait)
  val waits = (up.phase == "downloading" && up.waiting) || up.phase == "installing" || asked
  val text = if (asked) w.t("Starting download…") else updateWords(up, w, w.t("Update to {}", up.version))
  val rtl = LocalType.current.rtl
  val spin = rememberSpinClock(on = busy)
  val waveShown by animateFloatAsState(if (waits) 1f else 0f, tween(500), label = "wave")
  val turned by animateFloatAsState(if (busy) 180f else 0f, tween(450, easing = Out), label = "turn")
  Row(
    modifier.height(if (phone) 38.dp else 40.dp).then(if (phone) Modifier.width(38.dp) else Modifier)
      .tap(13.dp, label = text) { nav.update(up) }
      .dropShadow(shape) {
        // its glow, pulsing softly (not while it works: style.css glowPulse)
        val t = clock.value
        val f = if (up.phase == null && t > 0.9f) cycle(t, 1.3f, delay = 0.9f, alternate = true) { EaseInOut.transform(it) } else 0f
        radius = (26 + 8 * f).dp.toPx()
        spread = (-8 + 4 * f).dp.toPx()
        offset = Offset(0f, 8.dp.toPx())
        color = p.fox2
      }
      .clip(shape)
      .background(linear(135f, p.fox, p.fox2), shape)
      .then(
        if (up.phase != null) Modifier.drawBehind {
          val fill = size.width * ((up.progress ?: 0) / 100f)
          drawRect(Color.White.copy(alpha = 0.3f), Offset(if (rtl) size.width - fill else 0f, 0f), Size(fill, size.height))
        } else Modifier,
      )
      .then(if (waveShown > 0f) Modifier.drawBehind { wave(spin.value, waveShown) } else Modifier)
      .insetShadow(shape, 1.dp, 0.dp, 0.dp, Color.White.copy(alpha = 0.3f))
      .padding(horizontal = if (phone) 0.dp else 14.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
  ) {
    // turned over once pressed; dropping on and on while it downloads (style.css @keyframes drop), not with Reduce Motion
    Ico(
      R.drawable.ic_up,
      Modifier.graphicsLayer {
        rotationZ = turned
        if (down && !Motion.still) {
          // each step eased on its own, as CSS eases between keyframes
          val f = cycle(spin.value, 1.4f, delay = 0.4f)
          val ease = { x: Float -> DROP.transform(x) }
          val (y, a) = when {
            f < 0.18f -> 0f to 1f
            f < 0.52f -> ease((f - 0.18f) / 0.34f).let { 8f * it to 1f - it }
            f < 0.53f -> -8f to 0f
            f < 0.86f -> ease((f - 0.53f) / 0.33f).let { -8f * (1f - it) to it }
            else -> 0f to 1f
          }
          translationY = y.dp.toPx()
          alpha = a
        }
      },
      tint = Color.White,
    )
    if (!phone) CssText(text, style = baseText().css(12.5f, 700, Color.White, lineHeight = 1.2f).merge(TextStyle(fontFeatureSettings = "tnum")), maxLines = 1)
  }
}

/** The Update button's arrow's drop, each step's easing (style.css .pill.update.down .i). */
private val DROP = CubicBezierEasing(0.45f, 0f, 0.55f, 1f)

/** What the Update button does now (app.js "update"'s words): downloading, installing, failed; else `get`. */
private fun updateWords(up: Update, w: Words, get: String): String = when {
  up.phase == "downloading" -> if (up.waiting && (up.progress ?: 0) == 0) w.t("Starting download…") else w.t("Downloading {}%", up.progress ?: 0)
  up.phase == "installing" -> w.t("Installing…")
  up.error != null && up.file != null -> w.t("Install update")
  up.error != null -> w.t("Update failed · retry")
  up.ready -> w.t("Install update")
  else -> get
}

// ── The Update button's popover ─────────────────────────────────────────────────────────────

/** The version whose popover was closed (Foxhole's preferences): a newer one's shows again. */
private const val TIP_CLOSED = "updateTipClosed"

/** Its corners' radius: the arrow keeps clear of them (Radix's arrowPadding). */
private val TIP_RADIUS = 16.dp

/** Its arrow (style.css .popover-arrow): wide and high, and how far below the button its tip is (Radix's sideOffset). */
private val ARROW_W = 20.dp
private val ARROW_H = 9.dp
private val TIP_GAP = 6.dp

/**
 * While there's an update, a popover under a phone's Update button says so, the button being only an arrow there (a
 * TV's and a tablet's have its words, and no popover, as a wide window's: app.js renderUpdateTip), as Radix's Popover lays one out: below
 * it, centered on it, kept 12 dp inside the screen, its arrow on the button's middle wherever the box had to go. A tap
 * on it does what the button does; its × hides it till a newer version. It comes a moment after the home screen, and
 * steps aside while something's over it or a toast is up.
 */
@Composable
private fun UpdateTip(s: State, nav: Nav, pill: Rect?, toasting: Boolean, aside: Boolean) {
  val p = LocalPalette.current
  val w = LocalWords.current
  val context = LocalContext.current
  val prefs = remember { context.getSharedPreferences("foxhole", Context.MODE_PRIVATE) }
  var closed by remember { mutableStateOf(prefs.getString(TIP_CLOSED, null)) }
  var settled by remember { mutableStateOf(false) }
  LaunchedEffect(Unit) {
    delay(1200) // the hero's risen in
    settled = true
  }
  val now = s.update
  // aside: the brand's popover is open (the two would meet)
  val on = settled && now != null && pill != null && now.version != closed && s.signedIn && nav.top == null && !toasting && !aside
  val k = popIn(on)
  // what it says as it goes (the update gone, it fades out with the last one)
  val last = remember { arrayOfNulls<Update>(1) }
  if (now != null) last[0] = now
  val up = last[0] ?: return
  val title = w.t("Foxhole {} is out", up.version)
  val action = updateWords(up, w, w.t("Update now"))
  Popover(
    pill, on, k,
    Modifier.tap(TIP_RADIUS, enabled = on, label = "$title. $action") { nav.update(up) }
      .padding(start = 10.dp, end = 4.dp, top = 9.dp, bottom = 9.dp),
  ) {
    val badge = RoundedCornerShape(11.dp)
    Box(
      Modifier.size(34.dp).boxShadow(badge, 6.dp, 16.dp, (-6).dp, p.fox2).background(linear(135f, p.fox, p.fox2), badge)
        .insetShadow(badge, 1.dp, 0.dp, 0.dp, Color.White.copy(alpha = 0.3f)),
      contentAlignment = Alignment.Center,
    ) { Ico(R.drawable.ic_up, size = 17.dp, tint = Color.White) }
    Column(Modifier.weight(1f, fill = false)) {
      CssText(title, style = baseText().css(13.5f, 700, p.ink, lineHeight = 1.3f))
      CssText(action, style = baseText().css(12.5f, 650, p.foxPale, lineHeight = 1.3f).merge(TextStyle(fontFeatureSettings = "tnum")), maxLines = 1)
    }
    Box(
      Modifier.size(36.dp).tap(12.dp, enabled = on, label = w.t("Close")) {
        closed = up.version
        prefs.edit().putString(TIP_CLOSED, up.version).apply()
      },
      contentAlignment = Alignment.Center,
    ) { Ico(R.drawable.ic_close, size = 15.dp, tint = p.ink3) }
  }
}

// ── The brand's popover ──────────────────────────────────────────────────────────────────────

/**
 * A phone's bar has no version (a TV's neither; a wide window's has it by the wordmark, a narrow one's not: app.js
 * renderVerTip): a tap on the brand (the logo or the wordmark) opens a popover under it that says it, laid out as the
 * Update button's. A tap on the brand again, or anywhere but the popover (Home), or Back closes it, as Radix's Popover;
 * so does a sheet, a dialog or the sign-in screen coming up. `box` is told where it is.
 */
@Composable
private fun VersionTip(s: State, nav: Nav, brand: Rect?, open: MutableState<Boolean>, box: MutableState<Rect?>) {
  val p = LocalPalette.current
  val w = LocalWords.current
  val covered = nav.top != null
  LaunchedEffect(covered, brand == null) { if (covered || brand == null) open.value = false }
  val on = open.value && brand != null && !covered
  if (on) BackHandler { open.value = false } // composed as it opens: before the app's own Back
  val k = popIn(on)
  Popover(
    brand, on, k,
    Modifier.onGloballyPositioned { box.value = it.boundsInRoot() }
      // a tap on it stays on it: it's what's touched, not the card under it
      .pointerInput(Unit) { awaitEachGesture { awaitFirstDown() } }
      .padding(horizontal = 14.dp, vertical = 9.dp),
  ) {
    Column {
      CssText("Foxhole", style = baseText().css(13.5f, 700, p.ink, lineHeight = 1.3f))
      CssText(w.t("Version {}", s.version), style = baseText().css(12.5f, 650, p.ink2, lineHeight = 1.3f).merge(TextStyle(fontFeatureSettings = "tnum")), maxLines = 1)
    }
  }
}

/**
 * The kill switch's note, from its info mark (style.css #ks-tip): what it is, and what it's doing now. It closes as the
 * brand's popover does. `box` is told where it is.
 */
@Composable
private fun KillSwitchTip(s: State, nav: Nav, info: Rect?, open: MutableState<Boolean>, box: MutableState<Rect?>) {
  val k = KillSwitch.state.collectAsState().value ?: return
  val p = LocalPalette.current
  val covered = nav.top != null
  LaunchedEffect(covered, info == null) { if (covered || info == null) open.value = false }
  val on = open.value && info != null && !covered
  if (on) BackHandler { open.value = false }
  val (tone, now) = killSwitchSays(k, s.phase, s.relayOn, LocalWords.current)
  Popover(
    info, on, popIn(on),
    Modifier.onGloballyPositioned { box.value = it.boundsInRoot() }
      .pointerInput(Unit) { awaitEachGesture { awaitFirstDown() } } // a tap on it stays on it
      .padding(horizontal = 14.dp, vertical = 10.dp),
    tone = p.mint,
  ) { KillSwitchNote(tone, now) }
}

// ── Popovers ─────────────────────────────────────────────────────────────────────────────────

/** How far in a popover is, 0 to 1: Radix's slideUpAndFade, 400 ms on (0.16, 1, 0.3, 1), from the arrow; out quicker (with Reduce Motion, a fade in place). */
@Composable
private fun popIn(on: Boolean): Float = keptFloatAsState(if (on) 1f else 0f, tween(if (on) 400 else 150, easing = Out)).value

/**
 * A popover under `anchor` (in the window), as Radix's Popover lays one out (style.css .popover, app.js placeTip):
 * below it, centered on it, kept 12 dp inside the screen, its arrow on the anchor's middle wherever the box had to go.
 * `k`: how far in it is (popIn). `inner`: the box's own (a tap on it, its padding); `content`: what's in it, in a row.
 * With no room under the anchor it's above it. `tone`: its edge's color, the fox's by default.
 */
@Composable
private fun Popover(anchor: Rect?, on: Boolean, k: Float, inner: Modifier, tone: Color? = null, content: @Composable RowScope.() -> Unit) {
  if (anchor == null || (k <= 0.001f && !on)) return
  val p = LocalPalette.current
  var origin by remember { mutableStateOf(Offset.Zero) }
  Layout(
    content = {
      val shape = RoundedCornerShape(TIP_RADIUS)
      Row(
        Modifier.boxShadow(shape, 18.dp, 40.dp, (-18).dp, p.shade(0.9f))
          .boxShadow(shape, 0.dp, 30.dp, (-14).dp, (tone ?: p.fox2).copy(alpha = 0.7f))
          .background(p.pop, shape)
          .insetShadow(shape, 0.dp, 0.dp, 1.dp, tipEdge(tone ?: p.fox, p.pop))
          .then(inner),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        content = content,
      )
      val edge = tipEdge(tone ?: p.fox, p.pop)
      Canvas(Modifier.size(ARROW_W, ARROW_H)) { tipArrow(p.pop, edge) }
    },
    modifier = Modifier.fillMaxSize().onGloballyPositioned { origin = it.positionInRoot() },
  ) { ms, c ->
    val pad = 12.dp.roundToPx() // Radix's collisionPadding
    val box = ms[0].measure(Constraints(maxWidth = minOf(c.maxWidth - 2 * pad, 320.dp.roundToPx())))
    val arrow = ms[1].measure(Constraints())
    val r = anchor.translate(-origin)
    // under the anchor, centered on it, shifted to stay on screen
    val mid = r.center.x
    val x = (mid - box.width / 2f).roundToInt().coerceIn(pad, maxOf(pad, c.maxWidth - pad - box.width))
    val gap = TIP_GAP.toPx() + ARROW_H.toPx()
    val over = r.bottom + gap + box.height > c.maxHeight - pad && r.top - gap - box.height > pad // above it
    val y = (if (over) r.top - gap - box.height else r.bottom + gap).roundToInt()
    // the arrow on the anchor's middle, clear of the corners; its base over the box's top edge
    val inset = TIP_RADIUS.roundToPx()
    val ax = (mid - arrow.width / 2f).roundToInt().coerceIn(x + inset, maxOf(x + inset, x + box.width - inset - arrow.width))
    val ay = if (over) y + box.height - 1.dp.roundToPx() else y - arrow.height + 1.dp.roundToPx()
    val from = TransformOrigin((ax + arrow.width / 2f - x) / box.width, if (over) 1f else 0f)
    layout(c.maxWidth, c.maxHeight) {
      // place, not placeRelative: x is the window's, in Persian too
      box.placeWithLayer(x, y) {
        val f = k.coerceIn(0f, 1f)
        alpha = f
        scaleX = 0.96f + 0.04f * moved(f)
        scaleY = scaleX
        translationY = (1f - moved(f)) * 4.dp.toPx()
        transformOrigin = from
      }
      arrow.placeWithLayer(ax, ay) {
        val f = k.coerceIn(0f, 1f)
        alpha = f
        scaleX = 0.96f + 0.04f * moved(f)
        scaleY = scaleX
        translationY = (1f - moved(f)) * 4.dp.toPx()
        transformOrigin = TransformOrigin(0.5f, 0.5f)
        rotationZ = if (over) 180f else 0f
      }
    }
  }
}

/** The popover's edge (style.css .popover's border): its color, faint, on its `ground`. */
private fun tipEdge(tone: Color, ground: Color) = mix(tone, 0.4f, ground)

/**
 * The popover's arrow (style.css .popover-arrow, the same path): a triangle up to a rounded tip, its sides curving into the
 * box's top edge. Its bottom lies over that edge, which it hides there; its sides carry the edge on.
 */
private fun DrawScope.tipArrow(ground: Color, edge: Color) {
  val u = size.width / 20f // the path's units: 20 by 9
  val side = Path().apply {
    moveTo(0f, 8.5f * u)
    quadraticTo(2f * u, 8.5f * u, 3.17f * u, 7.41f * u)
    lineTo(7.81f * u, 3.05f * u)
    quadraticTo(10f * u, 1f * u, 12.19f * u, 3.05f * u)
    lineTo(16.83f * u, 7.41f * u)
    quadraticTo(18f * u, 8.5f * u, 20f * u, 8.5f * u)
  }
  // down past the edge's last, partly lit pixel (the canvas doesn't clip it)
  val fill = Path().apply {
    addPath(side)
    lineTo(20f * u, 10.5f * u)
    lineTo(0f, 10.5f * u)
    close()
  }
  drawPath(fill, ground) // solid, as the popover's own: where they meet doesn't show
  drawPath(side, edge, style = Stroke(1.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
}

// ── The hero: the orb, what's on, the mode switch, the cards ─────────────────────────────────

@Composable
private fun Hero(
  s: State, nav: Nav, orbFocus: FocusRequester, toasting: MutableState<Boolean>? = null,
  ksInfo: MutableState<Rect?>? = null, onKsInfo: () -> Unit = {},
) {
  val screen = LocalScreen.current
  val p = LocalPalette.current
  val m = remember(screen) { HomeSize(screen) }
  // it rises in, once
  val rise = remember { Animatable(0f) }
  LaunchedEffect(Unit) {
    delay(80)
    rise.keptTo(1f, tween(1000, easing = Out)) // with Reduce Motion, a fade in place
  }
  Box(
    Modifier.fillMaxWidth().graphicsLayer {
      alpha = rise.value
      translationY = (1f - moved(rise.value)) * 18.dp.toPx()
      val k = 0.985f + 0.015f * moved(rise.value)
      scaleX = k
      scaleY = k
    }.glass(p),
  ) {
    Column(Modifier.fillMaxWidth().padding(start = m.heroSide, end = m.heroSide, top = m.heroTop, bottom = m.heroBottom), horizontalAlignment = Alignment.CenterHorizontally) {
      val ph = s.phase
      val c = s.country(s.connecting ?: s.global ?: s.active ?: s.paused?.code ?: s.selected)
      val (title, sub, label) = heroWords(s, ph, c, screen.tv)
      Box(Modifier.padding(top = m.orbTop, bottom = m.orbBottom)) {
        // connecting, it's a Cancel (main.mjs: power cancels it)
        // signed out (controller.js #guest), it connects through Relay, or brings the sign-in up for Firefox VPN's
        Orb(ph, s.lost != null && ph != Phase.BUSY, label, (ph != Phase.BUSY || s.cancellable) && (s.signedIn || s.guest != null), m.orb, orbFocus) { Client.fire("power") }
      }
      val lost = s.lost != null && ph != Phase.BUSY
      val up = if (lost) false else if (ph == Phase.OFF) s.internet?.let { it == "online" } else null
      Status(title, sub, screen, up, cut = s.internet == "cut", lost = lost)
      // no mode switch (the window's #mode): Android has no Proxy only, connecting goes on to the whole system (main.mjs
      // whole()); the kill switch that's beside it there is Android's own here (KillSwitch.kt; none on a TV or Android 9)
      val ks by KillSwitch.state.collectAsState()
      ks?.let { k ->
        KillSwitchPill(k, killSwitchSays(k, ph, s.relayOn, LocalWords.current).first, Modifier.padding(top = 14.dp), info = { ksInfo?.value = it }, onInfo = onKsInfo)
      }
      Cards(s, c, nav, m)
    }
    Toast(s, nav, Modifier.align(Alignment.TopCenter).padding(top = m.toastTop, start = m.toastSide, end = m.toastSide), toasting, orbFocus)
  }
}

/**
 * What the orb and the lines under it say (app.js renderHero): a title, a line with the location, the orb's label. Off,
 * whether the internet's there goes before the line (Status): in a word here, where there's nothing to say but how to connect.
 */
@Composable
private fun heroWords(s: State, ph: Phase, c: Country?, tv: Boolean): Triple<String, String, String> {
  val w = LocalWords.current
  val where = where(c)
  // "Fox Knocks Hub" has no country: where it comes out, once that's known (its row's exit), "for now!" while it's
  // what's connected, else where it came out last time (app.js renderHero)
  val exit = if (c?.code == HUB) c.exit else null
  val whereOn = if (exit?.now == true) w.t("{}: {}, for now!", where, exitPlace(exit, w)) else where
  val whereOff = if (exit != null && !exit.now) w.t("{} · last time {}", where, exitPlace(exit, w)) else where
  val device = if (tv) w.t("TV") else w.t("phone")
  val tap = if (tv) w.t("Press OK") else w.t("Tap")
  val online = if (ph == Phase.OFF && s.internet == "online") "${w.t("Online")} · " else ""
  return when {
    s.restoring -> Triple(w.t("Restoring…"), w.t("Putting your routes and DNS back"), w.t("Wait"))
    ph == Phase.BUSY -> Triple(if (s.connecting != null) w.t("Connecting…") else w.t("Working…"), s.message?.text ?: "", if (s.cancellable) w.t("Cancel") else w.t("Wait"))
    s.lost != null -> {
      val cut = s.lost == "cut"
      Triple(
        if (cut) w.t("International internet looks cut off") else w.t("You're offline"),
        if (s.relayOn) (if (cut) w.t("Foxhole reconnects through your relay by itself once it's back") else w.t("Foxhole reconnects through your relay by itself once you're back online"))
        else if (cut) w.t("Foxhole reconnects to {} by itself once it's back", where) else w.t("Foxhole reconnects to {} by itself once you're back online", where),
        w.t("Disconnect"),
      )
    }
    ph == Phase.GLOBAL && s.relayOn -> Triple(w.t("Relay, system-wide"), w.t("The web through your relay · the rest direct"), w.t("Disconnect"))
    ph == Phase.ON && s.relayOn -> Triple(
      w.t("Relay on"),
      w.t("Through your Google script · apps set to use the proxy"),
      w.t("Disconnect"),
    )
    ph == Phase.GLOBAL -> Triple(w.t("Fully protected"), w.t("{} · all of this {}'s traffic", whereOn, device), w.t("Disconnect"))
    ph == Phase.ON -> Triple(w.t("Connected"), w.t("{} · apps set to use the proxy", whereOn), w.t("Disconnect"))
    s.paused != null -> Triple(w.t("Paused"), online + w.t("{} to resume · {}", tap, whereOff), w.t("Resume"))
    s.entitled == false -> Triple(w.t("VPN not turned on"), w.t("Turn it on in Firefox, for this account"), w.t("Connect"))
    // the one picked is blocked here: said before it's tried (the list says so too), "Fastest here" never is
    c?.here?.blocked == true && c.code != s.active && c.code != FASTEST -> Triple(w.t("Not connected"), w.t("{} is blocked on this network", where), w.t("Connect"))
    // signed out, none of its own picked: Relay, or the sign-in Connect brings up for Firefox VPN's
    c == null && s.guest != null -> Triple(
      w.t("Not connected"),
      if (s.country(RELAY) != null) w.t("Pick Fox Knocks Hub or Relay, or sign in for Firefox VPN's locations")
      else if (s.country(HUB) != null) w.t("Pick Fox Knocks Hub, or sign in for Firefox VPN's locations")
      else w.t("Sign in to a Mozilla account to connect"),
      w.t("Connect"),
    )
    else -> Triple(w.t("Not connected"), online + if (c != null) w.t("{} to connect · {}", tap, whereOff) else w.t("Pick a location to connect"), w.t("Connect"))
  }
}

/**
 * What's on (style.css .status): a title in the phase's light, swapping in as it changes, and a line under it. `up`:
 * whether the internet's there, a dot before that line (app.js netDot), mint or amber; null: not known, no dot. Off with
 * none (`cut`: abroad's cut off), that's the line, as nothing connects till it's back; connected (`lost`), `sub` says it.
 */
@Composable
private fun Status(title: String, sub: String, screen: Screen, up: Boolean?, cut: Boolean, lost: Boolean) {
  val p = LocalPalette.current
  val w = LocalWords.current
  val rtl = LocalType.current.rtl
  val swap = remember { Animatable(1f) }
  var shownTitle by remember { mutableStateOf(title) }
  LaunchedEffect(title) {
    if (title != shownTitle) {
      shownTitle = title
      swap.snapTo(0f)
      swap.keptTo(1f, tween(700, easing = Out)) // with Reduce Motion, a fade in place
    }
  }
  Column(Modifier.width(IntrinsicSize.Max).widthIn(max = screen.w - 52.dp), horizontalAlignment = Alignment.CenterHorizontally) {
    CssText(
      shownTitle,
      Modifier.fillMaxWidth().graphicsLayer {
        alpha = swap.value
        translationY = (1f - moved(swap.value)) * 10.dp.toPx()
      },
      style = TextStyle(
        brush = linear(92f, Stop(p.toward, 0.08f), Stop(p.lit(p.a1, 0.75f, p.d1), 0.58f), Stop(p.lit(p.a2, 0.8f, p.d2), 1f)),
        textAlign = TextAlign.Center,
      ).css(27f, 780, spacing = if (rtl) 0f else -0.03f, lineHeight = 1.15f).merge(TextStyle(fontFamily = LocalType.current.family)),
      maxLines = 2,
    )
    // an empty line takes no room, as an empty <p>: its margin only
    val line = baseText().css(14f, 400, p.ink2)
    if (sub.isEmpty()) Spacer(Modifier.height(8.dp))
    else if (up == null) FlagText(sub, line, Modifier.fillMaxWidth().padding(top = 8.dp), align = TextAlign.Center)
    else Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
      val none = !up && !lost
      val online = w.t("Online")
      NetDot(if (up) p.mint else p.amber, if (up && !sub.startsWith(online)) online else null)
      FlagText(
        if (!none) AnnotatedString(sub)
        else buildAnnotatedString {
          withStyle(SpanStyle(color = p.amberInk, fontWeight = FontWeight(650))) { append(if (cut) w.t("International internet cut off") else w.t("No internet")) }
          append(" · ${w.t("Foxhole can't connect yet")}")
        },
        line, Modifier.weight(1f, fill = false), maxLines = if (none) 2 else 1, align = TextAlign.Center,
      )
    }
  }
}

/** The dot under the big status (style.css .net-dot). `says`: what it stands for, read out where no word beside it says it. */
@Composable
private fun NetDot(tone: Color, says: String?) {
  Box(
    Modifier.padding(start = 4.dp, end = 10.dp).size(8.dp).boxShadow(CircleShape, 0.dp, 9.dp, 0.dp, tone).boxShadow(CircleShape, 0.dp, 0.dp, 3.dp, tone.copy(alpha = 0.22f))
      .background(tone, CircleShape).then(if (says != null) Modifier.semantics { contentDescription = says } else Modifier),
  )
}

/** The Shield's lists, by id: their icon and name (app.js LISTS_SHOWN). */
@Composable
fun listsShown(): Map<String, Pair<Int, String>> {
  val w = LocalWords.current
  return mapOf(
    "malware" to (R.drawable.ic_bug to w.t("Malware")),
    "ads" to (R.drawable.ic_eye to w.t("Ads and trackers")),
    "social" to (R.drawable.ic_share to w.t("Social networks")),
    "porn" to (R.drawable.ic_eggplant to w.t("Porn")),
    "gambling" to (R.drawable.ic_dice to w.t("Gambling")),
    "clickbait" to (R.drawable.ic_hook to w.t("Clickbait and fake news")),
    "vpns" to (R.drawable.ic_lock to w.t("Other VPNs and proxies")),
    "crypto" to (R.drawable.ic_coin to w.t("Crypto miners")),
  )
}

/** The cards (app.js renderCards; a phone's: Location, Shield, Split tunneling, Proxy; no Network card). */
@Composable
private fun Cards(s: State, c: Country?, nav: Nav, m: HomeSize) {
  val p = LocalPalette.current
  val w = LocalWords.current
  val v = baseText().css(15f, 680).merge(TextStyle(fontFeatureSettings = "tnum"))
  val small = baseText().css(12f, 400, p.ink3)
  val lists = s.shield.lists.filter { it.on }
  val names = listsShown()
  val forWhat = w.t("for the whole system") // off too: Android has no Proxy only (main.mjs whole())
  // the badges on screen (signed in, nothing over the home screen): the core starts their two weeks (app.js badgesOnScreen)
  val badged = s.badges.keys.sorted()
  val onScreen = s.signedIn && nav.top == null
  LaunchedEffect(badged, onScreen) { if (onScreen && badged.isNotEmpty()) Client.fire("badgesSeen", badged) }
  /** A card with a badge tapped: after its fifth tap, the badge is gone. */
  fun tapped(card: String) {
    if (s.badges.containsKey(card)) Client.fire("badgeClicked", card)
  }
  val location: @Composable (Modifier) -> Unit = { mod ->
    Box(mod) {
      rememberMinute() // "Fastest here"'s line says how long ago it was heard
      // connected or connecting through "Fastest here" (its pick is the one shown): the card says so, as the Locations do
      val fast = s.country(FASTEST)
      val l = if (s.selected == FASTEST && fast != null && c != null && c.code == fast.to) fast else c
      Card(
        { if (l != null) Flag(l.code, 40.dp) else CardIcon(R.drawable.ic_globe) },
        w.t("Location"),
        { Line(l?.name ?: w.t("Pick a location"), v) },
        // the one picked is blocked here (ServerCheck), said before it's tried: not once it's connected. "Fastest here":
        // where it goes now (Locations.kt fastestLine)
        {
          // only through the user's bridge ("Fastest here": where it goes now), its tag after it, as its row has
          val via = if (l?.code == FASTEST) s.country(l.to) else l
          val bridged = via?.here?.ok == true && via.here.bridge
          val updating = locUpdating(s, w) // in its place, while they are: their head, which says it, is in the sheet, closed
          if (updating != null) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Spinner(11.dp, color = p.d1)
            Line(updating, small.merge(TextStyle(fontFeatureSettings = "tnum")))
          }
          else Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f, fill = false)) {
              when {
                l?.code == FASTEST -> FlagText(fastestLine(l, s, w), small)
                l?.here?.blocked == true && l.code != s.active -> Line(w.t("Blocked on this network"), small.copy(color = p.rosePale))
                l?.code == HUB && l.exit != null -> FlagText(hubLine(l.exit, w), small) // where it comes out, as its row has it
                else -> Line(w.t("Tap to change"), small)
              }
            }
            if (bridged) BridgeTag(12f, hub = via?.here?.hub == true, guest = s.guest != null)
          }
        },
        Modifier.fillMaxSize(), onClick = { tapped("locations"); nav.open(SheetId.LOCATIONS) }, end = { Chevron() },
      )
      CardBadge(s.badges["locations"])
    }
  }
  val shield: @Composable (Modifier) -> Unit = { mod ->
    Box(mod) {
      val named = if (lists.size <= 2) lists.joinToString(if (w.lang == "fa") "، " else ", ") { names[it.id]?.second ?: it.id } else w.t("{} lists", lists.size)
      Card(
        { CardIcon(R.drawable.ic_shield) },
        w.t("Shield"),
        { Line(if (lists.isNotEmpty()) named else w.t("Off"), if (lists.isNotEmpty()) v else v.merge(TextStyle(color = p.ink3))) },
        {
          // how many sites it's stopped since Foxhole started (app.js renderCards), in "for the whole system"'s place:
          // a phone's always is, and the card's half a phone wide
          val stopped = if (s.shield.blocked > 0) w.t("{} sites blocked", "%,d".format(java.util.Locale.US, s.shield.blocked)) else forWhat
          Line(if (lists.isNotEmpty()) stopped else w.t("Block ads, trackers and malware"), small)
        },
        Modifier.fillMaxSize(), onClick = { tapped("shield"); nav.open(SheetId.SHIELD) }, end = { Chevron() },
      )
      CardBadge(s.badges["shield"])
    }
  }
  val split: @Composable (Modifier) -> Unit = { mod ->
    Box(mod) {
      val sum = s.splitSummary
      Card(
        { CardIcon(R.drawable.ic_split) },
        w.t("Split tunneling"),
        { Line(sum ?: w.t("Off"), if (sum != null) v else v.merge(TextStyle(color = p.ink3))) },
        { Line(if (sum != null) forWhat else w.t("everything through the {}", if (s.relayOn) w.t("relay") else "VPN"), small) },
        Modifier.fillMaxSize(), onClick = { tapped("split"); nav.open(SheetId.SPLIT) }, end = { Chevron() },
      )
      CardBadge(s.badges["split"])
    }
  }
  val proxy: @Composable (Modifier) -> Unit = { mod ->
    val px = s.proxy
    var copied by remember { mutableStateOf(false) }
    LaunchedEffect(copied) {
      if (copied) {
        delay(1400)
        copied = false
      }
    }
    Card(
      { CardIcon(R.drawable.ic_plug) },
      w.t("Proxy"),
      {
        // an address reads left to right in Persian too
        androidx.compose.runtime.CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
          Line(px?.addr ?: "—", if (px != null) v else v.merge(TextStyle(color = p.ink3)), Modifier.fillMaxWidth(), align = if (LocalType.current.rtl) TextAlign.Right else TextAlign.Left)
        }
      },
      { Line(if (px != null) w.t("SOCKS5 + HTTP{}", if (px.shared) w.t(" · shared") else "") else w.t("SOCKS5 + HTTP, once connected"), small) },
      mod,
      end = {
        if (px != null) Mini(R.drawable.ic_copy, w.t("Copy the address"), done = copied) {
          Client.fire("copy", px.addr)
          copied = true
        }
      },
    )
  }
  val inner = Modifier.fillMaxWidth()
  Column(Modifier.fillMaxWidth().padding(top = m.cardsTop), verticalArrangement = Arrangement.spacedBy(10.dp)) {
    androidx.compose.runtime.CompositionLocalProvider(LocalCardPad provides m.cardPad) {
      if (m.twoColumns) {
        location(inner)
        Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          shield(Modifier.weight(1f).fillMaxHeight())
          split(Modifier.weight(1f).fillMaxHeight())
        }
        Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          proxy(Modifier.weight(1f).fillMaxHeight())
          Spacer(Modifier.weight(1f))
        }
      } else {
        location(inner)
        shield(inner)
        split(inner)
        proxy(inner)
      }
    }
  }
}

/** A card's badge (src/badges.ts, style.css .tier.new): New or Updated at its top end, over its edge; none for another word. */
@Composable
private fun BoxScope.CardBadge(word: String?) {
  val w = LocalWords.current
  val text = when (word) {
    "new" -> w.t("New")
    "updated" -> w.t("Updated")
    else -> return
  }
  Tier(text, TierKind.NEW, Modifier.align(Alignment.TopEnd).padding(end = 14.dp).graphicsLayer { translationY = -7.dp.toPx() })
}

// ── The toast ───────────────────────────────────────────────────────────────────────────────

/**
 * The last message (app.js renderToast), once nothing is in progress: an error or warning stays until it's tapped
 * away, the rest go after 6 s. A tap on one that's cut short opens the Logs at its line.
 */
@Composable
private fun Toast(s: State, nav: Nav, modifier: Modifier, toasting: MutableState<Boolean>? = null, orbFocus: FocusRequester? = null) {
  val p = LocalPalette.current
  val w = LocalWords.current
  val m = s.message
  val busy = s.phase == Phase.BUSY
  var on by remember { mutableStateOf(false) }
  var cut by remember { mutableStateOf(false) }
  var shown by remember { mutableStateOf<Message?>(null) }
  LaunchedEffect(m?.id, busy) {
    if (m == null || busy) {
      on = false
      return@LaunchedEffect
    }
    shown = m
    on = true
    if (m.tone == "ok" || m.tone == "info") {
      delay(6000)
      on = false
    }
  }
  LaunchedEffect(on) { toasting?.value = on }
  val k by keptFloatAsState(if (on) 1f else 0f, tween(if (on) 550 else 350, easing = if (on) Spring else Out)) // with Reduce Motion, a fade in place
  val msg = shown ?: return
  if (k <= 0.001f && !on) return
  val tone = when (msg.tone) {
    "ok" -> p.mint
    "warn" -> p.amber
    "error" -> p.rose
    else -> p.sky
  }
  val shape = RoundedCornerShape(16.dp)
  // what it offers (controller.js #message's act): where it works, or the relay. On a TV the remote goes to its button,
  // not to the toast round it: OK there does what it offers
  val said = actLabel(msg.act, s, w)
  val tv = LocalScreen.current.tv
  Layout(
    modifier = modifier.graphicsLayer {
      alpha = k.coerceIn(0f, 1f)
      translationY = (1f - moved(k)) * -14.dp.toPx()
      val sc = 0.96f + 0.04f * moved(k)
      scaleX = sc
      scaleY = sc
    }
      .boxShadow(shape, 18.dp, 40.dp, (-18).dp, p.shade(0.9f))
      .boxShadow(shape, 0.dp, 30.dp, (-14).dp, tone)
      .background(p.by(Color(0xF5100C1A), Color(0xF5FFFFFF)), shape)
      .insetShadow(shape, 0.dp, 0.dp, 1.dp, p.line2)
      .tap(16.dp, enabled = on && !(tv && said != null)) {
        on = false
        if (msg.line != null && cut) nav.open(SheetId.LOGS, msg.line)
      }
      .padding(start = 13.dp, end = 16.dp, top = 9.dp, bottom = 9.dp),
    content = {
      Box(
        Modifier.size(8.dp).boxShadow(CircleShape, 0.dp, 12.dp, 0.dp, tone).boxShadow(CircleShape, 0.dp, 0.dp, 3.dp, tone.copy(alpha = 0.22f)).background(tone, CircleShape),
      )
      CssText(msg.text, style = baseText().css(13f, 550), maxLines = 2, overflow = TextOverflow.Ellipsis, onTextLayout = { cut = it.hasVisualOverflow })
      if (said != null) {
        val relay = msg.act?.kind == "relay" || msg.act?.kind == "setupRelay"
        val bridge = msg.act?.kind == "setupBridge"
        val pill = RoundedCornerShape(11.dp)
        // its button, and before it, where it offers Relay instead of Firefox VPN, that that's for emergencies (index.html #toast-sos)
        Row(Modifier.padding(start = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          if (relay) Tier(w.t("Emergency use only"), TierKind.SOS)
          Box(
            Modifier
              .boxShadow(pill, 6.dp, 16.dp, (-8).dp, if (relay) Color(0xFF9B4DFF) else if (bridge) BridgeOrange.a else p.mint)
              .background(if (relay) linear(135f, Stop(Color(0xFFD9A0FF)), Stop(Color(0xFF9B4DFF), 0.55f), Stop(Color(0xFFFF5AD8))) else if (bridge) BRIDGE_FILL else linear(135f, p.mint, p.sky), pill)
              .tap(11.dp, enabled = on, pressed = 0.97f, label = said) {
                on = false
                doAct(msg.act, nav)
                // a TV's remote back on the orb (a Cancel while it connects), not on whatever's next as the toast goes
                if (tv) runCatching { orbFocus?.requestFocus() }
              }
              .padding(horizontal = 12.dp, vertical = 6.dp),
          ) {
            CssText(said, style = baseText().css(12f, 700, if (relay) Color.White else Color(0xFF08100D)), maxLines = 1, softWrap = false)
          }
        }
      }
    },
  ) { parts, room ->
    // the dot, the text, and its button (if any): the button beside the text when all of it fits on a line next to it,
    // else under it at the end, the text then as wide as the toast (style.css .toast)
    val gap = 10.dp.roundToPx()
    val dot = parts[0].measure(Constraints())
    val after = dot.width + gap
    val go = parts.getOrNull(2)?.measure(Constraints(maxWidth = (room.maxWidth - after).coerceAtLeast(0)))
    val next = room.maxWidth - after - (go?.let { gap + it.width } ?: 0) // the text's room beside it
    val beside = go == null || parts[1].maxIntrinsicWidth(Constraints.Infinity) <= next
    val text = parts[1].measure(Constraints(maxWidth = (if (beside) next else room.maxWidth - after).coerceAtLeast(0)))
    if (beside) {
      val h = maxOf(dot.height, text.height, go?.height ?: 0)
      layout(after + text.width + (go?.let { gap + it.width } ?: 0), h) {
        dot.placeRelative(0, (h - dot.height) / 2)
        text.placeRelative(after, (h - text.height) / 2)
        go?.placeRelative(after + text.width + gap, (h - go.height) / 2)
      }
    } else {
      val down = 8.dp.roundToPx()
      val across = maxOf(after + text.width, go!!.width)
      layout(across, text.height + down + go.height) {
        dot.placeRelative(0, (text.height - dot.height) / 2)
        text.placeRelative(after, 0)
        go.placeRelative(across - go.width, text.height + down)
      }
    }
  }
}

/** A message's button (controller.js #message's act), in words; null for none (app.js actLabel). */
private fun actLabel(a: Act?, s: State, w: Words): String? = when (a?.kind) {
  "relay" -> w.t("Use Relay")
  "setupRelay" -> w.t("Set up Relay")
  "setupBridge" -> w.t("Set up a bridge")
  "connect" -> s.country(a.code)?.let { if (s.active != null) w.t("Switch to {}", it.name) else w.t("Connect to {}", it.name) }
  else -> null
}

/**
 * Does what a message's button offers (app.js doAct): connects there, or to the relay, or opens the relay's setup, or
 * the bridge's (Firefox VPN blocked here, or Fox Knocks Hub signed out).
 */
private fun doAct(a: Act?, nav: Nav) {
  when (a?.kind) {
    "setupRelay" -> nav.show(DialogId.RELAY_INTRO)
    "setupBridge" -> goSetUp(nav, "bridge")
    "relay" -> Client.fire("connect", RELAY)
    "connect" -> a.code?.let { Client.fire("connect", it) }
  }
}
