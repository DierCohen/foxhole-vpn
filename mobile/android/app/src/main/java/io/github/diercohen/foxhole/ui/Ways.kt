package io.github.diercohen.foxhole.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import io.github.diercohen.foxhole.R
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// Bridge & Relay (index.html #ways-zone and #ways-modal; app.js drawWaysSum, dayLeft, renderWays and the tables): the
// summary in Settings, and Manage, all of it: each way's card, the bridges and relays kept (a row each, with this
// device's requests through it today), Relay's switch and its certificate. A phone or TV has no setup step by step (the
// window's wizard, a computer's): it gets them from a computer (DialogId.RELAY_WAIT), or a bridge's link is pasted, a
// relay's ID and key typed. Then Relay & Bridge offered on its own, without an account (the sign-in screen's foot, the
// Locations' invite, the offline dialog), tagged for emergencies (app.js sosTag); the Relay row's way, picked on it; and
// the Bridge tag's note: why a location goes through the bridge.

/** Any bridge or relay kept, whatever Relay's switch (app.js waysKept): Relay & Bridge can connect (that turns its switch on). */
fun waysKept(s: State) = s.settings.bridges.isNotEmpty() || s.settings.relays.isNotEmpty()

/** Relay's way through Cloudflare is set up (app.js relayWays): a bridge kept, its Worker new enough to carry Relay. */
fun cfSet(s: State) = s.settings.bridge != null && !s.settings.bridgeOld

/** Relay's way through Google is set up: an Apps Script relay saved. */
fun gsSet(s: State) = s.settings.relay != null

/** The way the Relay row goes (app.js relayWay): the one picked on it, else the one that's set up, Cloudflare where both are. */
fun relayWay(s: State): String {
  if (s.relayVia == "cloudflare" || s.relayVia == "google") return s.relayVia
  return if (cfSet(s) || !gsSet(s)) "cloudflare" else "google"
}

/** The ways' names, as the window has them (app.js VIA_NAME): Cloudflare's and Google's own, in every language. */
val VIA_NAME = mapOf("cloudflare" to "Cloudflare", "google" to "Google")

/** Relay & Bridge's own buttons and grounds: Relay's purple into Cloudflare's orange (style.css .signin-ways .btn.primary). */
val WAYS_FILL: Brush = linear(135f, Color(0xFF9B4DFF), Color(0xFFF38020))
private val WAYS_GROUND: Brush = linear(135f, Stop(Color(0x299B4DFF)), Stop(Color(0x0F9B4DFF), 0.45f), Stop(Color(0x29F38020)))
private val WAYS_EDGE = Color(0x33E0A8FF)

/** Relay & Bridge offered on its own, without Firefox VPN (app.js sosTag): for emergencies. */
@Composable
fun SosTag(modifier: Modifier = Modifier) = Tier(LocalWords.current.t("Emergency use only"), TierKind.SOS, modifier)

/** A number as the window writes Bridge & Relay's (toLocaleString("en-US")): 100,000. */
private fun n(x: Long): String = NumberFormat.getIntegerInstance(Locale.US).format(x)

/** The time `ms` is, here (app.js clock): "03:30". */
fun clock(ms: Long): String = SimpleDateFormat("HH:mm", Locale.UK).format(Date(ms))

/** A bridge's Cloudflare account, from its link (bridge.ts bridgeAccount, app.js accountIn): "<worker>.<account>.workers.dev". */
fun accountIn(link: String): String? {
  val host = Regex("""^\s*(?:https?://)?([^/\s?#]+)""", RegexOption.IGNORE_CASE).find(link)?.groupValues?.get(1)
    ?.replace(Regex(""":\d+$"""), "")?.lowercase() ?: return null
  return Regex("""^[^.]+\.([^.]+)\.workers\.dev$""").find(host)?.groupValues?.get(1)
}

/** An auth key as the script has it (app.js keyOk): 16 or more letters, digits, - or _. */
private fun keyOk(key: String) = Regex("""^[\w-]{16,}$""").matches(key.trim())

/** Manage's own, as it's typed and said (app.js WT): one more bridge or relay, each table's word on its saving, a removal's Undo. */
@Stable
class WaysDraft {
  /** The way whose card's lit as Manage opened at it (goSetUp): "cloudflare" or "google"; null, none. */
  var lit by mutableStateOf<String?>(null)

  /** Counts its openings: the lit card's glow starts again at each. */
  var opened by mutableIntStateOf(0)

  var link by mutableStateOf("") // one more bridge's link, as typed
  var linkWhy by mutableStateOf<String?>(null) // why it isn't kept
  var relayId by mutableStateOf("")
  var relayKey by mutableStateOf("")
  var keyReveal by mutableStateOf(false)
  var relayWhy by mutableStateOf<String?>(null)

  /** Each table's word by its head (app.js waysSay): "busy", "saved", "removed" (with its Undo), or "". */
  var bridgeSaid by mutableStateOf("")
  var relaySaid by mutableStateOf("")
  var saidAt by mutableIntStateOf(0) // counts the words said: each one's own time to go

  /** Each table's lines before a removal, for its Undo. */
  var bridgeUndo: String? = null
  var relayUndo: String? = null
}

/** Opens Manage (app.js waysOpen), its card for `via` lit for a few seconds; each table's word of before gone. */
fun Nav.waysOpen(via: String? = null) {
  ways.lit = via
  ways.opened++
  ways.bridgeSaid = ""
  ways.relaySaid = ""
  ways.bridgeUndo = null
  ways.relayUndo = null
  show(DialogId.WAYS)
}

/** Manage over Settings, at the card of the way to set up, lit (app.js goSetUp): Settings is there as it closes. */
fun goSetUp(nav: Nav, via: String?) {
  if (nav.sheet != SheetId.SETTINGS) nav.open(SheetId.SETTINGS)
  nav.waysOpen(via)
}

/** A way picked on the Relay row (app.js pickVia): kept, and Relay in use goes through it; one not set up opens its place in Manage too. */
fun pickVia(s: State, nav: Nav, via: String) {
  val set = if (via == "cloudflare") cfSet(s) else gsSet(s)
  if (via != relayWay(s) || !set) Client.fire("setRelayVia", via)
  if (!set) goSetUp(nav, via)
}

// ── Settings: the summary ─────────────────────────────────────────────────────────────────────────

/**
 * Settings' Bridge & Relay, in short (index.html #ways-head; app.js drawWaysSum): each way, how many are kept and what
 * this device has left to send through them today; what needs doing; Manage, and Send (both to a TV or phone), or Get
 * them where either's missing here (a phone's and a TV's, as they're made on a computer).
 */
@Composable
fun ColumnScope.WaysSum(s: State, nav: Nav) {
  val w = LocalWords.current
  val tv = LocalTv.current
  val st = s.settings
  IconLabel(R.drawable.ic_shield, w.t("Bridge & Relay"), tint = RelayColors.ink)
  Hint(w.t("Your own ways through where this network blocks Firefox VPN's locations, Mozilla or Foxhole's updates. The bridge is tried first, and Relay only while it's on."))
  val on = st.relayOn
  Column(Modifier.fillMaxWidth().padding(vertical = 2.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
    WaySumRow(
      R.drawable.ic_cloudflare, w.t("Cloudflare Bridge"),
      when (st.bridges.size) {
        0 -> w.t("Not set up yet")
        1 -> w.t("1 Worker")
        else -> w.t("{} Workers", st.bridges.size)
      },
      lit = st.bridges.isNotEmpty(), days = st.bridges.map { it.day }, off = false, cf = true,
    )
    WaySumRow(
      R.drawable.ic_google, w.t("Google Relay"),
      when {
        st.relays.isEmpty() -> w.t("Not set up yet")
        !on -> w.t("Kept, and not used while Relay is off")
        st.relays.size == 1 -> w.t("1 script")
        else -> w.t("{} scripts", st.relays.size)
      },
      lit = st.relays.isNotEmpty() && on, days = st.relays.map { it.day }, off = !on, cf = false,
    )
  }
  // what needs doing: a Worker's code to update (in Manage: Copy its code), a script's (on a computer), the day spent
  val old = st.bridges.firstOrNull { it.old }
  val spent = st.bridges.isNotEmpty() && st.bridges.all { it.day.spent != null }
  val warn = when {
    old != null -> w.t("{}'s Worker is an older one: update it in Manage.", old.host)
    s.relayOld -> w.t("Update the script on a computer (Settings → Bridge & Relay → Update the script step by step), then send the relay here again.")
    spent -> w.t("Your bridges' requests are used up for today: back at {}.", clock(st.bridges.minOf { it.day.spent ?: Long.MAX_VALUE }))
    else -> null
  }
  if (warn != null) NoteLine(Note("warn", warn))
  val missing = st.bridges.isEmpty() || st.relays.isEmpty()
  val send = !tv && waysKept(s)
  RowBtns {
    Btn(w.t("Manage"), icon = R.drawable.ic_sliders, primary = true, fill = WAYS_FILL) { nav.waysOpen() }
    if (send) Btn(w.t("Send to a TV or phone"), icon = R.drawable.ic_share) { nav.sendOpen(null, "relay") }
    if (missing) Btn(if (tv) w.t("Get them from your phone or computer") else w.t("Get them from your computer"), icon = R.drawable.ic_relay) { nav.show(DialogId.RELAY_WAIT) }
  }
  if (send && st.bridges.isNotEmpty()) Hint(w.t("Every device you send your bridge to uses the same Worker: together they get its 100,000 free requests a day."))
}

/** What's left today of a way's kept ones together (app.js dayLeft): to send, of all their days; and what's been sent. */
private class Left(val left: Long, val all: Long, val sent: Long) {
  val part: Float get() = if (all > 0) left.toFloat() / all else 0f

  /** Rounded down: it never says more than's left. */
  val pct: Int get() = if (left >= all) 100 else kotlin.math.floor(part * 100).toInt()
}

private fun dayLeft(days: List<Day>): Left? {
  if (days.isEmpty()) return null
  return Left(days.sumOf { if (it.spent != null) 0L else maxOf(0L, it.day - it.today) }, days.sumOf { it.day }, days.sumOf { it.today })
}

/** A way's line in the summary (style.css .way-sum): its logo, name and what's kept, what's left today, the donut, enabled or not. */
@Composable
private fun WaySumRow(logo: Int, name: String, line: String, lit: Boolean, days: List<Day>, off: Boolean, cf: Boolean) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val shape = RoundedCornerShape(16.dp)
  val left = dayLeft(days)
  val tone = when {
    left == null -> null
    left.left == 0L -> p.rose
    left.part <= 0.2f -> p.amber
    else -> null
  }
  Row(
    Modifier.fillMaxWidth().background(Color.Black.copy(alpha = 0.22f), shape)
      .insetShadow(shape, 0.dp, 0.dp, 1.dp, if (cf) Color(0x38F38020) else Color(0x24C996FF))
      .padding(horizontal = 12.dp, vertical = 10.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    Logo(logo, 32.dp)
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
      CssText(name, style = baseText().css(13.5f, 700), maxLines = 1, overflow = TextOverflow.Ellipsis)
      CssText(line, style = baseText().css(12f, 400, p.ink3))
      if (left != null) CssText(
        w.t("{} of {} left today", n(left.left), n(left.all)),
        Modifier.padding(top = 1.dp).graphicsLayer { alpha = if (off) 0.45f else 1f },
        style = baseText().css(11.5f, 400, tone ?: p.ink2).merge(TextStyle(fontFeatureSettings = "tnum")),
      )
    }
    if (left != null) Donut(left, cf, tone, off)
    Tier(if (lit) w.t("enabled") else w.t("disabled"), if (lit) TierKind.ON else TierKind.OFF)
  }
}

/** A way's logo on white (style.css .way-sum .brand): Cloudflare's cloud, Google's G, in their own colors. */
@Composable
private fun Logo(res: Int, size: Dp, pad: Dp = 6.dp) {
  Box(Modifier.size(size).background(Color.White, RoundedCornerShape(size * 0.31f)).padding(pad), contentAlignment = Alignment.Center) {
    Image(painterResource(res), null, Modifier.fillMaxSize())
  }
}

/** The donut of what's left today (style.css .donut): its arc in the way's colors (amber running low, none spent), the percent in it. */
@Composable
private fun Donut(left: Left, cf: Boolean, tone: Color?, off: Boolean) {
  val p = LocalPalette.current
  val label = LocalWords.current.t("{} of {} left today", n(left.left), n(left.all))
  Box(
    Modifier.size(46.dp).graphicsLayer { alpha = if (off) 0.45f else 1f }.semantics(mergeDescendants = true) { contentDescription = label },
    contentAlignment = Alignment.Center,
  ) {
    Canvas(Modifier.fillMaxSize()) {
      val k = size.width / 36f
      val sw = 3.6f * k
      val rad = 15f * k
      val spent = left.left == 0L
      drawCircle(if (spent) Color(0x4DFF5A76) else Color.White.copy(alpha = 0.08f), rad, style = Stroke(sw))
      if (!spent) {
        val brush: Brush = when {
          tone == p.amber -> SolidColor(p.amber)
          cf -> linear(135f, Color(0xFFF38020), Color(0xFFFAAE40))
          else -> linear(135f, Color(0xFFB76BFF), Color(0xFFFF6BD6))
        }
        drawArc(brush, -90f, 360f * left.part, false, Offset(center.x - rad, center.y - rad), Size(2 * rad, 2 * rad), style = Stroke(sw, cap = StrokeCap.Round))
      }
    }
    CssText(
      (if (left.left > 0 && left.pct == 0) "<1" else left.pct.toString()) + "%",
      style = baseText().css(11f, 800, tone ?: p.ink, lineHeight = 1f, spacing = -0.02f).merge(TextStyle(fontFeatureSettings = "tnum")),
      maxLines = 1,
    )
  }
}

// ── Manage ────────────────────────────────────────────────────────────────────────────────────

/**
 * Manage (index.html #ways-modal; app.js renderWays): signed out, that it needs no account (and Connect, once one's
 * kept); each way's card; the bridges and relays kept, a row each, and one more of each to add; Relay's switch over the
 * relays; the certificate, on a phone where Relay can open sites here.
 */
@Composable
fun ColumnScope.WaysDialog(s: State, nav: Nav) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val tv = LocalTv.current
  // its head (#ways-modal header): its badge, title and line, its close
  Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
    val badge = RoundedCornerShape(14.dp)
    Box(
      Modifier.size(40.dp).boxShadow(badge, 10.dp, 26.dp, (-10).dp, Color(0xFFB76BFF)).background(linear(135f, Color(0xFFF38020), Color(0xFFB76BFF)), badge)
        .insetShadow(badge, 1.dp, 0.dp, 0.dp, Color.White.copy(alpha = 0.35f)),
      contentAlignment = Alignment.Center,
    ) { Ico(R.drawable.ic_shield, size = 20.dp, tint = Color.White) }
    Column(Modifier.weight(1f)) {
      CssText(w.t("Bridge & Relay"), style = baseText().css(19f, 760, lineHeight = 1.25f), maxLines = 1)
      CssText(w.t("Your own ways through, free, on your own accounts."), Modifier.padding(top = 2.dp), style = baseText().css(12.5f, 400, p.ink3))
    }
    IconBtn(R.drawable.ic_close, w.t("Close")) { nav.hide(DialogId.WAYS) }
  }
  if (s.guest != null && !tv) GuestWays(s, nav)
  val get = if (tv) w.t("Get it from your phone or computer") else w.t("Get it from your computer")
  val cards: List<@Composable (Modifier) -> Unit> = listOf(
    { m ->
      WayCard(
        m, cf = true, R.drawable.ic_cloudflare, w.t("Cloudflare Bridge"),
        w.t("A free Worker on your own Cloudflare account carries Firefox VPN to the locations this network blocks, and Mozilla's sign-in and Foxhole's updates where they're blocked."),
        listOf(w.t("All of Firefox VPN, for every app: no certificate"), w.t("Firefox VPN's connection stays encrypted through it"), w.t("100,000 free requests a day for each account")),
        get, nav.ways.lit == "cloudflare", nav.ways.opened,
      ) { nav.show(DialogId.RELAY_WAIT) }
    },
    { m ->
      WayCard(
        m, cf = false, R.drawable.ic_google, w.t("Google Relay"),
        w.t("A free Apps Script on your own Google account reaches Mozilla for Foxhole where neither Mozilla nor the bridge answers, or Mozilla refuses your country."),
        listOf(w.t("Web pages only, through Foxhole's own certificate"), w.t("Your script reads the pages it carries"), w.t("About 20,000 free fetches a day for each account")),
        get, nav.ways.lit == "google", nav.ways.opened,
      ) { nav.show(DialogId.RELAY_WAIT) }
    },
  )
  // side by side where there's room (style.css .way-cards), one over the other on a phone
  BoxWithConstraints(Modifier.fillMaxWidth()) {
    if (maxWidth >= 520.dp) Row(Modifier.fillMaxWidth().height(IntrinsicSize.Max), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
      for (c in cards) c(Modifier.weight(1f).fillMaxHeight())
    }
    else Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) { for (c in cards) c(Modifier.fillMaxWidth()) }
  }
  BridgeTable(s, nav)
  RelayTable(s, nav)
  // its certificate: for the sites Relay opens here (through Cloudflare too), or to remove it; a TV's apps don't trust it
  if (!tv && ((waysKept(s) && s.settings.relayOn) || s.caOk == true)) WaysSection { Cert(s) }
}

/** A part of Manage (style.css .way-table): its ground, a little darker, its lines in it. */
@Composable
private fun WaysSection(content: @Composable ColumnScope.() -> Unit) {
  val shape = RoundedCornerShape(18.dp)
  Column(
    Modifier.fillMaxWidth().background(Color.Black.copy(alpha = 0.18f), shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, Color(0x1FFFFFFF))
      .padding(horizontal = 14.dp, vertical = 14.dp),
    verticalArrangement = Arrangement.spacedBy(10.dp),
    content = content,
  )
}

/** Signed out (#ways-guest): Relay & Bridge needs no account, and once one's kept, it connects from here. */
@Composable
private fun GuestWays(s: State, nav: Nav) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val on = s.active == RELAY
  val kept = waysKept(s)
  val shape = RoundedCornerShape(16.dp)
  Row(
    Modifier.fillMaxWidth().background(WAYS_GROUND, shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, WAYS_EDGE).padding(horizontal = 14.dp, vertical = 12.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    Ico(R.drawable.ic_user, size = 22.dp, tint = Color(0xFFE6C2FF))
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
      FlowLine {
        CssText(w.t("No Mozilla account needed"), style = baseText().css(13.5f, 700))
        SosTag()
      }
      CssText(
        when {
          on -> w.t("You're connected through Relay & Bridge.")
          kept -> w.t("Relay & Bridge is a location of its own: connect through it now, and sign in later for Firefox VPN's.")
          else -> w.t("Relay & Bridge is a location of its own: set up either way below, then connect through it.")
        },
        style = baseText().css(12.5f, 400, p.ink3),
      )
    }
    if (kept && !on) Btn(w.t("Connect"), icon = R.drawable.ic_power, primary = true, fill = WAYS_FILL, enabled = !s.busy) {
      nav.hide(DialogId.WAYS)
      nav.close() // the orb shows the connecting
      Client.fire("connectRelay")
    }
  }
}

/** Words and a tag on one line where they fit, the tag under them where not (the window's inline .sos). */
@Composable
private fun FlowLine(content: @Composable () -> Unit) {
  androidx.compose.foundation.layout.FlowRow(
    horizontalArrangement = Arrangement.spacedBy(8.dp),
    verticalArrangement = Arrangement.spacedBy(4.dp),
    itemVerticalAlignment = Alignment.CenterVertically,
  ) { content() }
}

/**
 * A way's card (style.css .way-card): its logo (Cloudflare's Recommended), name, what it does and its points, and its
 * button: a phone's or TV's are made on a computer, and got from it. `lit`: Manage opened at it, its edge glowing a
 * while (from `opened`).
 */
@Composable
private fun WayCard(
  modifier: Modifier,
  cf: Boolean,
  logo: Int,
  name: String,
  lead: String,
  points: List<String>,
  go: String,
  lit: Boolean,
  opened: Int,
  onGo: () -> Unit,
) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val shape = RoundedCornerShape(22.dp)
  val c1 = if (cf) Color(0xFFF38020) else Color(0xFFB76BFF)
  val c2 = if (cf) Color(0xFFFAAE40) else Color(0xFFFF6BD6)
  val glow = remember { Animatable(0f) }
  LaunchedEffect(lit, opened) {
    if (!lit) return@LaunchedEffect glow.snapTo(0f)
    delay(if (Motion.still) 0L else 350L) // once the dialog's risen, so it's seen
    glow.animateTo(1f, tween(400))
    delay(2600)
    glow.animateTo(0f, tween(600))
  }
  Column(
    modifier
      .boxShadow(shape, 22.dp, 50.dp, (-28).dp, if (cf) Color(0x8CF38020) else Color(0xB39B4DFF))
      .background(
        if (cf) linear(160f, Stop(Color(0xFF4A1D06)), Stop(Color(0xFF2A1004), 0.52f), Stop(Color(0xFF170802)))
        else linear(160f, Stop(Color(0xFF2B1158)), Stop(Color(0xFF1B0B3A), 0.52f), Stop(Color(0xFF12072A))),
        shape,
      )
      .background(radial(1f, 0f, Stop(if (cf) Color(0x33FAAE40) else Color(0x29FF6BD6)), Stop(Color.Transparent, 0.58f), rx = 1.2f, ry = 0.8f), shape)
      .insetShadow(shape, 0.dp, 0.dp, 1.dp, if (cf) Color(0x47FAAE40) else Color(0x42C996FF))
      .insetShadow(shape, 1.dp, 0.dp, 0.dp, Color.White.copy(alpha = 0.1f))
      .then(Modifier.drawLit(shape, c2, glow.value))
      .tap(22.dp, pressed = 0.985f, label = "$name. $go", onClick = onGo)
      .padding(20.dp),
    verticalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.SpaceBetween) {
      Logo(logo, 40.dp, 7.dp)
      if (cf) {
        val pill = RoundedCornerShape(999.dp)
        val rtl = LocalType.current.rtl
        CssText(
          if (rtl) w.t("Recommended") else w.t("Recommended").uppercase(),
          Modifier.background(Color(0x33F38020), pill).insetShadow(pill, 0.dp, 0.dp, 1.dp, Color(0x80FAAE40)).padding(horizontal = 8.dp, vertical = 4.dp),
          style = baseText().css(10f, 800, Color(0xFFFFD9B3), spacing = if (rtl) 0f else 0.1f), maxLines = 1,
        )
      }
    }
    CssText(name, style = baseText().css(18f, 760, spacing = if (LocalType.current.rtl) 0f else -0.01f))
    CssText(lead, style = baseText().css(13f, 400, p.ink2, lineHeight = 1.5f))
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
      for (pt in points) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Ico(R.drawable.ic_check, Modifier.padding(top = 1.dp), size = 15.dp, tint = c2)
        CssText(pt, Modifier.weight(1f), style = baseText().css(12.5f, 400, p.ink2))
      }
    }
    Spacer(Modifier.weight(1f, fill = false))
    // its button (.way-go): in the way's colors
    val pill = RoundedCornerShape(999.dp)
    Row(
      Modifier.padding(top = 2.dp).height(38.dp).boxShadow(pill, 10.dp, 26.dp, (-12).dp, c1).background(linear(135f, c1, c2), pill).padding(horizontal = 16.dp),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
      Ico(R.drawable.ic_relay, size = 15.dp, tint = Color.White)
      CssText(go, style = baseText().css(13f, 700, Color.White, lineHeight = 1.2f), maxLines = 1)
    }
  }
}

/** A card's edge lit (style.css .way-card.lit): 2 inside in its color, a glow around, `k` of the way there. */
private fun Modifier.drawLit(shape: RoundedCornerShape, c: Color, k: Float): Modifier =
  if (k <= 0f) this else this.insetShadow(shape, 0.dp, 0.dp, 2.dp, c.copy(alpha = k)).boxShadow(shape, 0.dp, 44.dp, (-6).dp, c.copy(alpha = 0.55f * k))

/** A table's head (style.css .wt-head): its logo and name, and its word on the saving (app.js waysSay), with a removal's Undo. */
@Composable
private fun TableHead(logo: Int, name: String, said: String, busy: String, onUndo: () -> Unit) {
  val w = LocalWords.current
  val p = LocalPalette.current
  Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    Logo(logo, 22.dp, 3.dp)
    CssText(name, Modifier.weight(1f), style = baseText().css(14f, 680), maxLines = 1)
    when (said) {
      "busy" -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Spinner(13.dp, RelayColors.a)
        CssText(busy, style = baseText().css(12f, 600, p.ink3), maxLines = 1)
      }
      "saved", "removed" -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Ico(R.drawable.ic_check, size = 14.dp, tint = p.mint)
        CssText(if (said == "saved") w.t("Your changes are saved") else w.t("Removed"), style = baseText().css(12f, 600, MintText), maxLines = 1)
        if (said == "removed") CssText(
          w.t("Undo"),
          Modifier.tap(8.dp, label = w.t("Undo"), onClick = onUndo).padding(horizontal = 6.dp, vertical = 2.dp),
          style = baseText().css(12f, 700, p.ink).copy(textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline),
        )
      }
    }
  }
}

/** A kept bridge's or relay's day (app.js fillRows' .wt-day): this device's requests through it today, of its day, and a bar; or spent till when. */
@Composable
private fun DayLine(day: Day) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val part = if (day.day > 0) (day.today.toFloat() / day.day).coerceIn(0f, 1f) else 0f
  val spent = day.spent != null
  val low = !spent && part >= 0.8f
  val color = if (spent) p.rose else if (low) p.amber else p.ink3
  Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    CssText(
      if (spent) w.t("Spent today · back at {}", clock(day.spent!!)) else w.t("{} of {}", n(day.today), n(day.day)),
      style = baseText().css(11.5f, 600, color).merge(TextStyle(fontFeatureSettings = "tnum")), maxLines = 1,
    )
    Box(Modifier.fillMaxWidth().height(4.dp).background(Color.White.copy(alpha = 0.08f), RoundedCornerShape(2.dp))) {
      Box(
        Modifier.fillMaxWidth(if (spent) 1f else part).height(4.dp)
          .background(if (spent) SolidColor(p.rose) else if (low) SolidColor(p.amber) else linear(90f, RelayColors.a, RelayColors.b), RoundedCornerShape(2.dp)),
      )
    }
  }
}

/** A row of a table (style.css .wt-row): its number, what it is, its day, its buttons; amber running low, red spent. */
@Composable
private fun KeptRow(i: Int, day: Day, main: @Composable () -> Unit, acts: @Composable () -> Unit) {
  val p = LocalPalette.current
  val shape = RoundedCornerShape(14.dp)
  val edge = when {
    day.spent != null -> Color(0x47FF5A76)
    day.day > 0 && day.today.toFloat() / day.day >= 0.8f -> Color(0x47FFC247)
    else -> p.line
  }
  Row(
    Modifier.fillMaxWidth().background(Color.White.copy(alpha = 0.035f), shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, edge)
      .padding(start = 12.dp, end = 8.dp, top = 10.dp, bottom = 10.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    CssText("${i + 1}", Modifier.width(16.dp), style = baseText().css(12f, 700, p.ink4).copy(textAlign = TextAlign.Center))
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      main()
      DayLine(day)
    }
    acts()
  }
}

/** Saves a table's lines (controller.js setBridge, setRelays): true, or why it's refused, in the screens' language. */
private suspend fun saveLines(name: String, lines: List<String>, w: Words): String? {
  val r = try {
    Client.act(name, lines.joinToString("\n"))
  } catch (e: ActError) {
    return w.tr(e.message) ?: ""
  }
  if (r == true) return null
  return w.tr((r as? JSONObject)?.optString("why")?.ifEmpty { null } ?: "Couldn't save.") ?: ""
}

/** Each table's word, gone after a while (app.js waysSay): saved, 3.5 s; removed with its Undo, 8 s. */
@Composable
private fun SaidGoes(d: WaysDraft) {
  LaunchedEffect(d.saidAt) {
    val at = d.saidAt
    delay(if (d.bridgeSaid == "removed" || d.relaySaid == "removed") 8000 else 3500)
    if (at != d.saidAt) return@LaunchedEffect
    if (d.bridgeSaid != "busy") d.bridgeSaid = ""
    if (d.relaySaid != "busy") d.relaySaid = ""
    d.bridgeUndo = null
    d.relayUndo = null
  }
}

/**
 * The bridges (#bridge-table): a row each, its Worker's name and Cloudflare account, its day, Copy its code where the
 * Worker's older, Remove (with its Undo); then a link to paste for one more, asked before it's kept (controller.js
 * setBridge), two on one account refused as it's typed.
 */
@Composable
private fun BridgeTable(s: State, nav: Nav) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val d = nav.ways
  val kept = s.settings.bridges
  val links = kept.map { it.link }
  SaidGoes(d)
  suspend fun save(lines: List<String>, removing: Boolean): Boolean {
    d.bridgeSaid = "busy"
    val why = saveLines("setBridge", lines, w)
    d.bridgeSaid = if (why == null) (if (removing) "removed" else "saved") else ""
    d.saidAt++
    if (why != null && !removing) d.linkWhy = why
    return why == null
  }
  WaysSection {
    TableHead(R.drawable.ic_cloudflare, w.t("Your bridges"), d.bridgeSaid, w.t("Checking and saving…")) {
      val undo = d.bridgeUndo ?: return@TableHead
      d.bridgeUndo = null
      Client.scope.launch { save(undo.split("\n").filter { it.isNotBlank() }, removing = false) }
    }
    if (kept.isEmpty()) Hint(w.t("No bridges yet: set one up with Cloudflare Bridge above, or paste a link you have below."))
    kept.forEachIndexed { i, b ->
      KeptRow(
        i, b.day,
        main = {
          Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            CssText(b.host, Modifier.weight(1f, fill = false), style = baseText().css(13f, 650).copy(fontFamily = Mono), maxLines = 1, overflow = TextOverflow.Ellipsis)
            b.account?.let { AccountMark(it, dup = false) }
          }
          if (b.old) CssText(w.t("Its Worker is an older one: update it on the computer it was made on (Settings → Bridge & Relay there, or <b>foxhole bridge update</b>). The link stays the same.").let(::plain), style = baseText().css(11.5f, 500, p.amber))
        },
        acts = {
          if (b.old) {
            var copied by remember { mutableStateOf(false) }
            LaunchedEffect(copied) { if (copied) { delay(1400); copied = false } }
            Mini(R.drawable.ic_copy, w.t("Copy its code"), done = copied) {
              Client.scope.launchCatching { if (Client.act("bridgeCode", b.host) == true) copied = true }
            }
          }
          Mini(R.drawable.ic_trash, w.t("Remove")) {
            d.bridgeUndo = links.joinToString("\n")
            Client.scope.launch { save(links.filterIndexed { k, _ -> k != i }, removing = true) }
          }
        },
      )
    }
    // one more: its account beside it as it's typed; on one already kept, said at once (app.js checkRows, live)
    val acct = accountIn(d.link)
    val mate = acct?.let { a -> kept.indexOfFirst { it.account == a } }?.takeIf { it >= 0 }
    val liveWhy = mate?.let { w.t("On the same Cloudflare account as row {}, {}: its Workers share its 100,000 requests a day, so a second one there adds none. Make each bridge on another account.", it + 1, acct) }
    fun add() {
      val text = d.link.trim()
      if (text.isEmpty() || d.bridgeSaid == "busy") return
      if (liveWhy != null) return run { d.linkWhy = liveWhy }
      if (!Regex("""^(?:https?://)?[^/\s]+\.[^/\s]+(?:/[A-Za-z0-9_-]*)?/?$""", RegexOption.IGNORE_CASE).matches(text)) {
        d.linkWhy = w.t("That isn't a bridge's link: it's the Worker's address with its key after it.")
        return
      }
      d.linkWhy = null
      Client.scope.launch { if (save(links + text, removing = false)) d.link = "" }
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
      TextBox(
        d.link, { d.link = it; d.linkWhy = null }, w.t("Paste a bridge's link: https://<worker>.<account>.workers.dev/<key>"),
        Modifier.weight(1f), latin = true, keys = KeyboardType.Uri, onAction = { add() },
      )
      Btn(w.t("Check and save"), primary = true, fill = linear(135f, Color(0xFFF38020), Color(0xFFFAAE40)), enabled = d.bridgeSaid != "busy" && d.link.isNotBlank()) { add() }
    }
    if (d.link.isNotBlank()) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      if (acct != null) AccountMark(acct, dup = mate != null)
      else CssText(w.t("Not a workers.dev address"), style = baseText().css(11.5f, 500, p.ink4))
    }
    (d.linkWhy ?: liveWhy)?.let { NoteLine(Note("error", it)) }
    Hint("${w.t("This device's requests through each today. Cloudflare gives each account 100,000 a day, from midnight UTC: when one's are spent, Foxhole goes on with the next.")} ${w.t("Cloudflare's terms don't allow a VPN or proxy on its services: the account is yours, and so is the call.")}", size = 12f)
  }
}

/** A bridge's Cloudflare account (style.css mark.acct): red where another row's on the same one. */
@Composable
private fun AccountMark(name: String, dup: Boolean) {
  val shape = RoundedCornerShape(6.dp)
  CssText(
    name,
    Modifier.background(if (dup) Color(0x33FF5A76) else Color(0x24F38020), shape).padding(horizontal = 6.dp, vertical = 1.dp),
    style = baseText().css(11f, 650, if (dup) Color(0xFFFFB3C0) else Color(0xFFFFD3A6)).copy(fontFamily = Mono), maxLines = 1,
  )
}

/**
 * The relays (#relay-table): Relay's switch over them; a row each, its Deployment ID, its day, Check and Remove; then
 * one more's ID and auth key, tested once it's kept (controller.js setRelays); the latest check's answer under them.
 */
@Composable
private fun RelayTable(s: State, nav: Nav) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val tv = LocalTv.current
  val d = nav.ways
  val kept = s.settings.relays
  val lines = kept.map { "${it.deploymentId} ${it.authKey}" }
  val on = s.settings.relayOn
  suspend fun save(next: List<String>, removing: Boolean): Boolean {
    d.relaySaid = "busy"
    nav.settings.relayHidden = s.relayTest?.id ?: 0 // the answer of before isn't this one's
    nav.settings.relayInline = null
    val why = saveLines("setRelays", next, w)
    d.relaySaid = if (why == null) (if (removing) "removed" else "saved") else ""
    d.saidAt++
    if (why != null && !removing) d.relayWhy = why
    return why == null
  }
  fun check(id: String, key: String) {
    nav.settings.relayInline = null
    nav.settings.relayHidden = 0
    Client.scope.launch {
      val v = try {
        Client.act("checkRelay", id, key)
      } catch (e: ActError) {
        JSONObject().put("tone", "error").put("text", e.message)
      }
      // nothing to test (the ID or key missing): the answer's own; else the test's, in the state
      if (v is JSONObject && !v.has("steps")) nav.settings.relayInline = Note.of(v)
    }
  }
  WaysSection {
    TableHead(R.drawable.ic_google, w.t("Your relays"), d.relaySaid, w.t("Saving…")) {
      val undo = d.relayUndo ?: return@TableHead
      d.relayUndo = null
      Client.scope.launch { save(undo.split("\n").filter { it.isNotBlank() }, removing = false) }
    }
    // Relay's switch: off, the relays are kept and not used, and Relay isn't in Locations
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        CssText(w.t("Relay"), style = baseText().css(14f, 680))
        // a TV has no Relay row: nothing of Locations
        Hint(
          if (tv) (if (on) w.t("<strong>On:</strong> Firefox VPN goes through it when neither Mozilla nor the bridge answers, or Mozilla refuses your country.") else w.t("Yours is kept, and not used while this is off."))
          else (if (on) w.t("<strong>On:</strong> Firefox VPN goes through it when neither Mozilla nor the bridge answers, or Mozilla refuses your country, and <b>Relay</b> is in Locations.")
          else w.t("<strong>Off:</strong> your relays are kept, and not used. <b>Relay</b> isn't in Locations.")) + " " + w.t("Relay in Locations goes through your bridge's Worker or one of these scripts: pick which on its row."),
          size = 12f,
        )
      }
      Switch(on, w.t("Relay"), relay = true) { Client.fire("setRelayOn", !on) }
    }
    if (kept.isEmpty()) Hint(if (tv) w.t("No relays yet: get them from your phone or computer, with Google Relay above.") else w.t("No relays yet: set one up with Google Relay above, or type one you have below."))
    kept.forEachIndexed { i, r ->
      KeptRow(
        i, r.day,
        main = {
          CssText(r.deploymentId, style = baseText().css(12.5f, 650).copy(fontFamily = Mono), maxLines = 1, overflow = TextOverflow.Ellipsis)
        },
        acts = {
          Mini(R.drawable.ic_plug, w.t("Check")) { check(r.deploymentId, r.authKey) }
          Mini(R.drawable.ic_trash, w.t("Remove")) {
            d.relayUndo = lines.joinToString("\n")
            Client.scope.launch { save(lines.filterIndexed { k, _ -> k != i }, removing = true) }
          }
        },
      )
    }
    // one more: its ID (or the web app's URL) and auth key, as the script has them
    fun add() {
      if (d.relaySaid == "busy") return
      val id = deploymentId(d.relayId)
      val key = d.relayKey.trim()
      val twice = id?.let { x -> kept.indexOfFirst { it.deploymentId == x } }?.takeIf { it >= 0 }
      d.relayWhy = when {
        twice != null -> w.t("The same relay as row {}: put each script in once.", twice + 1)
        id == null -> w.t("That isn't a Deployment ID or web app URL: copy it again from Google.")
        key.isEmpty() -> w.t("Type its auth key too.")
        !keyOk(key) -> w.t("An auth key is 16 or more letters, digits, - or _, as in the script.")
        else -> null
      }
      if (d.relayWhy != null || id == null) return
      Client.scope.launch {
        if (save(lines + "$id $key", removing = false)) {
          d.relayId = ""
          d.relayKey = ""
        }
      }
    }
    // not on a TV (as its Settings had them): an ID and a key are long to type with a remote, so they're sent to it
    if (!tv) {
      TextBox(d.relayId, { d.relayId = it; d.relayWhy = null }, w.t("Deployment ID or web app URL"), latin = true, ime = ImeAction.Next)
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        TextBox(
          d.relayKey, { d.relayKey = it; d.relayWhy = null }, w.t("Its auth key"), Modifier.weight(1f), latin = true, hidden = !d.keyReveal, onAction = { add() },
          end = { Mini(if (d.keyReveal) R.drawable.ic_eye_off else R.drawable.ic_eye, w.t("Show")) { d.keyReveal = !d.keyReveal } },
        )
        Btn(w.t("Check and save"), primary = true, relay = true, enabled = d.relaySaid != "busy" && d.relayId.isNotBlank()) { add() }
      }
      d.relayWhy?.let { NoteLine(Note("error", it)) }
    }
    RelayCheck(s, nav.settings)
    Hint(w.t("This device's fetches through each today. Google gives each account about 20,000 a day: when one's are used up, Foxhole goes on with the next."), size = 12f)
  }
}

// ── Relay & Bridge without an account ───────────────────────────────────────────────────────────────

/**
 * Relay & Bridge at the sign-in screen's foot (app.js signInWays; none while it's checking, nor on a TV): it needs no
 * Mozilla account, so it's there to browse with meanwhile, or instead. Kept, it connects; else its setup, in Manage
 * (the sign-in screen closed for it). `own`: the screen's own button says it already (Mozilla blocked, none kept).
 */
@Composable
fun SignInWays(s: State, nav: Nav, own: Boolean) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val a = s.auth
  val kept = waysKept(s)
  if (a.stage == "checking" || (own && !kept)) return
  val on = s.active == RELAY
  val line = when {
    on -> w.t("Connected through it now: no account needed.")
    kept -> w.t("Browse now without an account, through your own Cloudflare Worker or Google script.")
    a.stage == "offline" -> w.t("Your own Worker on Cloudflare, or script on Google, gets the sign-in through, and browses without an account. Free, on your own account.")
    else -> w.t("Or browse without an account, through your own Worker on Cloudflare or script on Google. Free, on your own account.")
  }
  val shape = RoundedCornerShape(18.dp)
  Column(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
    Column(
      Modifier.fillMaxWidth().background(WAYS_GROUND, shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, WAYS_EDGE).padding(horizontal = 16.dp, vertical = 14.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Flag(RELAY, 36.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
          FlowLine {
            CssText(w.t("Relay & Bridge"), style = baseText().css(14.5f, 700))
            SosTag()
          }
          CssText(line, style = baseText().css(12.5f, 400, p.ink3, lineHeight = 1.45f))
        }
      }
      when {
        on -> Btn(w.t("Keep using it"), Modifier.fillMaxWidth()) { Client.fire("hideSignIn") }
        kept -> Btn(w.t("Connect"), Modifier.fillMaxWidth(), icon = R.drawable.ic_power, primary = true, fill = WAYS_FILL, enabled = !s.busy) { Client.fire("connectRelay") }
        else -> Btn(w.t("Set up"), Modifier.fillMaxWidth()) { nav.waysOpen() }
      }
    }
    // Manage over the sign-in screen, which waits under it (app.js data-signin-ways="setup")
    if (kept && !on) LinkPill(w.t("Manage Relay & Bridge")) { nav.waysOpen() }
  }
}

/**
 * Relay & Bridge instead, in the offline dialog (index.html .offline-ways; not while it's what waits, nor on a TV): the
 * look knocks at a few sites abroad, and a network that lets only some through may still let a Worker or Google's
 * script through. Kept, it connects through it now; else its setup, the wait ended.
 */
@Composable
fun OfflineWays(s: State, nav: Nav) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val kept = waysKept(s)
  val shape = RoundedCornerShape(16.dp)
  Column(
    Modifier.fillMaxWidth().background(WAYS_GROUND, shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, WAYS_EDGE).padding(horizontal = 14.dp, vertical = 12.dp),
    verticalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
      Flag(RELAY, 36.dp)
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SosTag()
        CssText(
          if (kept) w.t("Not offline after all? Your own Worker or Google script may still get through where the look finds nothing.")
          else w.t("Not offline after all? A network that lets only some sites through may still let your own Cloudflare Worker or Google script through."),
          style = baseText().css(12.5f, 400, p.ink2, lineHeight = 1.45f),
        )
      }
    }
    Btn(if (kept) w.t("Connect through Relay & Bridge") else w.t("Set up Relay & Bridge"), Modifier.fillMaxWidth()) {
      if (kept) return@Btn Client.fire("connectRelay")
      // its setup: the wait ended, Manage where it was (app.js offline-ways)
      Client.scope.launchCatching {
        Client.act("cancelOffline")
        nav.waysOpen()
      }
    }
  }
}

/** A few of Firefox VPN's locations, on the invite to sign in for them (app.js INVITE_FLAGS). */
private val INVITE_FLAGS = listOf("US", "DE", "GB", "JP", "NL")

/**
 * Signed out (controller.js #guest; app.js guestInvite): in place of Firefox VPN's locations, held back, an invite to
 * sign in for them, as the sign-in stands (its button brings the sign-in screen up); and `ways`, with no Relay & Bridge
 * row, Relay & Bridge's own: its setup, or its switch where one's kept but it's off.
 */
@Composable
fun GuestInvite(s: State, nav: Nav, ways: Boolean) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val n = s.guest?.locations ?: 0
  val who = esc(s.email ?: w.t("your account"))
  val (title, line, go) = when (s.auth.stage) {
    "expired" -> Triple(w.t("Your sign-in has ended"), w.t("Sign in to <b>{}</b> again for Firefox VPN's locations.", who), w.t("Sign in again"))
    "offline" -> Triple(w.t("Can't reach Mozilla"), w.t("Firefox VPN's locations wait for the VPN's token for <b>{}</b>.", who), w.t("See why"))
    "choose" -> Triple(if (n > 0) w.t("Firefox VPN's {} locations", n) else w.t("Firefox VPN's locations"), w.t("Free with a Mozilla account: sign in to use them."), w.t("Sign in"))
    else -> Triple(w.t("Finish signing in"), w.t("Firefox VPN's locations wait for your sign-in."), w.t("Continue"))
  }
  val shape = RoundedCornerShape(18.dp)
  val card = Modifier.padding(start = 4.dp, end = 4.dp, top = 8.dp, bottom = 10.dp).fillMaxWidth()
  val text = baseText().css(12.5f, 400, p.ink3, lineHeight = 1.5f).copy(textAlign = TextAlign.Center)
  Column(
    card.background(Color.White.copy(alpha = 0.03f), shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, p.line).padding(start = 18.dp, end = 18.dp, top = 20.dp, bottom = 18.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(6.dp),
  ) {
    // a stack of their flags, each over the last, and how many more (style.css .flag-stack): 34 each, 10 under the next,
    // ringed in the sheet's dark
    val more = n > INVITE_FLAGS.size
    val count = INVITE_FLAGS.size + if (more) 1 else 0
    val ring = Color(0xFF1A1424)
    Box(Modifier.padding(bottom = 8.dp).width((39 + 24 * (count - 1)).dp).height(39.dp)) {
      INVITE_FLAGS.forEachIndexed { i, c ->
        Box(Modifier.offset(x = (24 * i).dp).size(39.dp).background(ring, CircleShape).padding(2.5.dp)) { Flag(c, 34.dp) }
      }
      if (more) Box(
        Modifier.offset(x = (24 * INVITE_FLAGS.size).dp).size(39.dp).background(ring, CircleShape).padding(2.5.dp)
          .background(linear(135f, Color(0xFF2E2545), Color(0xFF171222)), CircleShape),
        contentAlignment = Alignment.Center,
      ) { CssText("+${n - INVITE_FLAGS.size}", style = baseText().css(11f, 800, p.ink2, lineHeight = 1f), maxLines = 1) }
    }
    CssText(title, style = baseText().css(15f, 720).copy(textAlign = TextAlign.Center))
    Rich(line, Modifier.widthIn(max = 300.dp), style = text, bold = p.ink2)
    Btn(go, Modifier.padding(top = 8.dp), icon = R.drawable.ic_user, primary = true) {
      nav.close()
      Client.fire("showSignIn")
    }
  }
  if (!ways) return
  val kept = waysKept(s)
  Column(
    card.background(WAYS_GROUND, shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, WAYS_EDGE).padding(start = 18.dp, end = 18.dp, top = 20.dp, bottom = 18.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(6.dp),
  ) {
    Flag(RELAY, 36.dp, modifier = Modifier.padding(bottom = 4.dp))
    FlowLine {
      CssText(w.t("Relay & Bridge"), style = baseText().css(15f, 720))
      SosTag()
    }
    CssText(
      if (kept) w.t("Kept, and switched off. Turn it on to browse without an account.")
      else w.t("Or browse without an account, through your own Worker on Cloudflare or script on Google. Free, on your own account."),
      Modifier.widthIn(max = 300.dp), style = text,
    )
    if (kept) Btn(w.t("Turn it on"), Modifier.padding(top = 8.dp)) { Client.fire("setRelayOn", true) }
    else Btn(w.t("Set up"), Modifier.padding(top = 8.dp)) { nav.waysOpen() } // over the Locations (app.js data-signin-ways="setup")
  }
}

// ── The Relay row's way ─────────────────────────────────────────────────────────────────────────

/**
 * The Relay row's dropdown (app.js relayRow's .via-pick): the way it goes, Cloudflare (the bridge's Worker, in its
 * orange) or Google (the Apps Script, in Relay's purple); its menu has both, one not set up dimmed but there to pick,
 * which opens its place in Manage.
 */
@Composable
fun ViaPick(s: State, nav: Nav) {
  val w = LocalWords.current
  val via = relayWay(s)
  val cf = via == "cloudflare"
  var open by remember { mutableStateOf(false) }
  val shape = RoundedCornerShape(999.dp)
  val ink = if (cf) Color(0xFFFFD3A6) else Color(0xFFE6C2FF)
  Box {
    Row(
      Modifier.height(26.dp).tap(999.dp, pressed = 0.96f, label = w.t("Which way Relay goes")) { open = !open }
        .background(if (cf) (if (open) Color(0x47F38020) else Color(0x29F38020)) else (if (open) Color(0x3DB76BFF) else Color(0x1FB76BFF)), shape)
        .insetShadow(shape, 0.dp, 0.dp, 1.dp, if (cf) (if (open) Color(0xBFFAAE40) else Color(0x6BF38020)) else (if (open) Color(0x99C996FF) else Color(0x4DB76BFF)))
        .padding(start = 10.dp, end = 6.dp),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
      CssText(VIA_NAME.getValue(via), style = baseText().css(11.5f, 700, ink, lineHeight = 1.2f, spacing = 0.02f), maxLines = 1, softWrap = false)
      Ico(R.drawable.ic_chevron, Modifier.graphicsLayer { rotationZ = if (open) 270f else 90f }, size = 14.dp, tint = ink)
    }
    if (open) ViaMenu(s, nav, via) { open = false }
  }
}

/** The Relay row's menu (app.js relayRow's .via-menu): each way, what it carries or that it's to set up; the one in use checked. */
@Composable
private fun ViaMenu(s: State, nav: Nav, via: String, close: () -> Unit) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val cf = via == "cloudflare"
  val hint = mapOf(
    "cloudflare" to when {
      cfSet(s) -> w.t("Your bridge's Worker: apps too, no certificate")
      s.settings.bridgeOld -> w.t("Its Worker needs updating: in Settings")
      else -> w.t("Not set up yet: set it up in Settings")
    },
    "google" to (if (gsSet(s)) w.t("Your Apps Script: web pages only") else w.t("Not set up yet: set it up in Settings")),
  )
  val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
  val density = androidx.compose.ui.platform.LocalDensity.current
  val place = remember(rtl, density) { MenuPlace(rtl, with(density) { 2.dp.roundToPx() }, with(density) { 8.dp.roundToPx() }) }
  Popup(popupPositionProvider = place, onDismissRequest = close, properties = PopupProperties(focusable = true)) {
    val shape = RoundedCornerShape(16.dp)
    Column(
      Modifier.width(256.dp)
        .boxShadow(shape, 24.dp, 50.dp, (-16).dp, Color.Black.copy(alpha = 0.9f))
        .background(if (cf) linear(160f, Color(0xF754260A), Color(0xFA2A1206)) else linear(160f, Color(0xF72B1158), Color(0xFA160A2E)), shape)
        .insetShadow(shape, 0.dp, 0.dp, 1.dp, if (cf) Color(0x4DFAAE40) else Color(0x47C996FF))
        .padding(6.dp),
      verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
      for (v in listOf("cloudflare", "google")) {
        val set = if (v == "cloudflare") cfSet(s) else gsSet(s)
        Row(
          Modifier.fillMaxWidth().graphicsLayer { alpha = if (set) 1f else 0.45f }
            .tap(11.dp, label = "${VIA_NAME[v]}. ${hint[v]}") {
              close()
              pickVia(s, nav, v)
            }
            .padding(horizontal = 10.dp, vertical = 9.dp),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
          Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            CssText(VIA_NAME.getValue(v), style = baseText().css(13f, 680))
            CssText(hint.getValue(v), style = baseText().css(11f, 400, p.ink3, lineHeight = 1.35f))
          }
          if (v == via) Ico(R.drawable.ic_check, size = 16.dp, tint = if (v == "cloudflare") Color(0xFFFAAE40) else Color(0xFFD9A0FF))
        }
      }
    }
  }
}

/** Where the Relay row's menu goes (style.css .via-menu): under its dropdown, at its end, inside the window. */
private class MenuPlace(val rtl: Boolean, val gap: Int, val margin: Int) : PopupPositionProvider {
  override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset {
    val x = (if (rtl) anchorBounds.left else anchorBounds.right - popupContentSize.width)
      .coerceIn(margin, maxOf(margin, windowSize.width - margin - popupContentSize.width))
    val below = anchorBounds.bottom - gap
    val y = if (below + popupContentSize.height > windowSize.height - margin) anchorBounds.top + gap - popupContentSize.height else below
    return IntOffset(x, maxOf(margin, y))
  }
}

// ── The Bridge tag ──────────────────────────────────────────────────────────────────────────────

/**
 * A location that answers here only through the user's bridge (servercheck.ts `bridge`; app.js bridgeTag): "· bridge"
 * after its line, in sky blue, and its info mark; a tap on it says why (#bridge-tip). A TV's has no mark: its remote
 * goes to the row, not into it.
 */
@Composable
fun BridgeTag(size: Float = 11f) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val tv = LocalTv.current
  var open by remember { mutableStateOf(false) }
  Box {
    Row(
      if (tv) Modifier else Modifier.clickable(remember { MutableInteractionSource() }, null) { open = !open },
      verticalAlignment = Alignment.CenterVertically,
    ) {
      CssText(" · ", style = baseText().css(size, 400, p.ink4), maxLines = 1, softWrap = false)
      CssText(w.t("bridge"), style = baseText().css(size, 400, BridgeText, spacing = 0.02f), maxLines = 1, softWrap = false)
      if (!tv) Ico(R.drawable.ic_info, Modifier.padding(start = 3.dp), size = (size * 1.15f).dp, tint = BridgeText)
    }
    if (open) BridgeNote { open = false }
  }
}

/** The Bridge tag's note (index.html #bridge-tip): under the tag, or over it where the window ends first. */
@Composable
private fun BridgeNote(close: () -> Unit) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val density = androidx.compose.ui.platform.LocalDensity.current
  val place = remember(density) { TipPlace(with(density) { 12.dp.roundToPx() }, with(density) { 12.dp.roundToPx() }) }
  Popup(popupPositionProvider = place, onDismissRequest = close, properties = PopupProperties(focusable = true)) {
    val shape = RoundedCornerShape(14.dp)
    Column(
      Modifier.widthIn(max = 290.dp)
        .boxShadow(shape, 18.dp, 40.dp, (-12).dp, Color.Black.copy(alpha = 0.85f))
        .background(Color(0xFF120E1D), shape)
        .insetShadow(shape, 0.dp, 0.dp, 1.dp, Color(0x8C80CAFF))
        .clickable(remember { MutableInteractionSource() }, null, onClick = close)
        .padding(start = 12.dp, end = 12.dp, top = 9.dp, bottom = 10.dp),
      verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
      CssText(w.t("Why through the bridge?"), style = baseText().css(13.5f, 700, Color(0xFFD6EDFF), lineHeight = 1.3f))
      CssText(
        w.t("This network blocks Firefox VPN's servers for this location. Foxhole reaches them through your bridge, your own Cloudflare Worker, which the network lets through."),
        style = baseText().css(12f, 500, p.ink2, lineHeight = 1.45f),
      )
    }
  }
}

/** Where the Bridge tag's note goes: centered under the tag, inside the window; over it where there's no room under. */
private class TipPlace(val gap: Int, val margin: Int) : PopupPositionProvider {
  override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection, popupContentSize: IntSize): IntOffset {
    val x = (anchorBounds.center.x - popupContentSize.width / 2).coerceIn(margin, maxOf(margin, windowSize.width - margin - popupContentSize.width))
    val below = anchorBounds.bottom + gap
    val y = if (below + popupContentSize.height > windowSize.height - margin) anchorBounds.top - gap - popupContentSize.height else below
    return IntOffset(x, maxOf(margin, y))
  }
}
