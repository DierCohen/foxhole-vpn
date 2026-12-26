package io.github.diercohen.foxhole.ui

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
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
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
import androidx.compose.ui.AbsoluteAlignment
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.LineBreak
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

// The Bridge and Relay (index.html #bridge-zone, #relay-zone and #ways-modal; app.js drawWaysSum, dayLeft, renderWays
// and the tables): a section each in Settings, in short; and each one's Manage: what it does, those kept (a row each,
// with this device's requests through it today), and Relay's switch and certificate in Relay's. A phone sets one up step
// by step (Setup.kt), as the window does; it, or a TV, gets one from a computer (DialogId.RELAY_WAIT), or a bridge's
// link is pasted, a relay's ID and key typed. Then Fox Knocks Hub offered without an account at the sign-in
// screen's foot (it goes through the bridge then); and the Bridge tag's note: why a location goes through the bridge.

/** A bridge kept (app.js bridgeKept): with none, what's blocked here offers one. */
fun bridgeKept(s: State) = s.settings.bridges.isNotEmpty()

/** The bridge's own buttons, in Cloudflare's orange (style.css .bridge-zone .btn.primary, #ways-setup). */
val BRIDGE_FILL: Brush = linear(135f, BridgeOrange.a, BridgeOrange.b)

/** Fox Knocks Hub through the bridge, without an account: Relay's purple into Cloudflare's orange (style.css .signin-ways). */
private val WAYS_FILL: Brush = linear(135f, Color(0xFF9B4DFF), Color(0xFFF38020))
private val WAYS_GROUND: Brush = linear(135f, Stop(Color(0x299B4DFF)), Stop(Color(0x0F9B4DFF), 0.45f), Stop(Color(0x29F38020)))

/** A number as the window writes the Bridge's and Relay's (toLocaleString("en-US")): 100,000. */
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
fun keyOk(key: String) = Regex("""^[\w-]{16,}$""").matches(key.trim())

/** Manage's own, as it's typed and said (app.js WT): whose it is, one more bridge or relay, each table's word on its saving, a removal's Undo. */
@Stable
class WaysDraft {
  /** Whose Manage is open, or was last (app.js waysKind): "bridge" or "relay". */
  var kind by mutableStateOf("bridge")

  /** Which of them is waited for from a computer or phone (DialogId.RELAY_WAIT), or was last: "bridge" or "relay". */
  var wait by mutableStateOf("bridge")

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

/** Opens a way's Manage (app.js waysOpen): the bridge's, or (`kind` "relay") Relay's; each table's word of before gone. */
fun Nav.waysOpen(kind: String = "bridge") {
  ways.kind = if (kind == "relay") "relay" else "bridge"
  ways.bridgeSaid = ""
  ways.relaySaid = ""
  ways.bridgeUndo = null
  ways.relayUndo = null
  show(DialogId.WAYS)
}

/** Gets a way from a computer or phone that has it (DialogId.RELAY_WAIT): the bridge, or (`kind` "relay") the relay. */
fun Nav.waitOpen(kind: String) {
  ways.wait = if (kind == "relay") "relay" else "bridge"
  show(DialogId.RELAY_WAIT)
}

/** A way's Manage over Settings (app.js goSetUp): Settings is there as it closes. */
fun manage(nav: Nav, kind: String) {
  if (nav.sheet != SheetId.SETTINGS) nav.open(SheetId.SETTINGS)
  nav.waysOpen(kind)
}

/** Getting a way that isn't here: a phone's setup step by step (Setup.kt); a TV's ways to get one, in Manage. */
fun goSetUp(nav: Nav, kind: String) = if (nav.tv) manage(nav, kind) else nav.setupOpen(kind)

/** A phone's button that sets a way up (app.js #ways-setup): one, another, or the relay whose script's older again. */
@Composable
private fun setUpText(s: State, bridge: Boolean): String {
  val w = LocalWords.current
  return when {
    !bridge && s.relayOld -> w.t("Update the script step by step")
    (if (bridge) s.settings.bridges.size else s.settings.relays.size) > 0 -> w.t("Set up another step by step")
    else -> w.t("Set up step by step")
  }
}

// ── Settings: the Bridge and Relay, in short ─────────────────────────────────────────────────────────

/** A phone's or TV's way to have a bridge or relay: from a computer that made it (a TV's from a phone too). */
@Composable
private fun getIt(): String = if (LocalTv.current) LocalWords.current.t("Get it from your phone or computer") else LocalWords.current.t("Get it from your computer")

/**
 * Settings' Bridge, in short (index.html #bridge-zone; app.js drawWaysSum), in Cloudflare's orange: how many are kept
 * and what this device has left to send through them today; what needs doing; a phone's setup, with none; Manage, Send
 * (to a TV or phone), and Get it (from a computer that has it): where Send to a TV or phone says it is, one kept or not.
 */
@Composable
fun ColumnScope.BridgeSum(s: State, nav: Nav) {
  val w = LocalWords.current
  val tv = LocalTv.current
  val st = s.settings
  IconLabel(R.drawable.ic_shield, w.t("Bridge"), tint = LocalPalette.current.cf2Ink)
  Hint(w.t("Your own Cloudflare Worker carries Firefox VPN to the locations this network blocks, and Mozilla's sign-in and Foxhole's updates where they're blocked. It's tried first."))
  Column(Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
    WaySumRow(
      R.drawable.ic_cloudflare, w.t("Cloudflare Bridge"),
      when (st.bridges.size) {
        0 -> w.t("Not set up yet")
        1 -> w.t("1 Worker")
        else -> w.t("{} Workers", st.bridges.size)
      },
      lit = st.bridges.isNotEmpty(), days = st.bridges.map { it.day }, off = false, cf = true,
    )
  }
  // what needs doing: a Worker's code to update (in Manage: Copy its code), the day spent
  val now = st.bridges.firstOrNull { it.need == "stop" } ?: st.bridges.firstOrNull { it.now }
  val bad = st.bridges.firstOrNull { it.fault != null }
  val old = st.bridges.firstOrNull { it.old }
  val spent = st.bridges.isNotEmpty() && st.bridges.all { it.day.spent != null }
  val warn = when {
    now?.need == "stop" -> w.t("{}'s Worker must be updated before Foxhole uses it again: open Manage.", now.host)
    now != null -> w.t("{}'s Worker must be updated now: open Manage.", now.host)
    bad != null -> w.t("{} doesn't work: {}.", bad.host, w.tr(bad.fault) ?: "")
    old != null -> w.t("{}'s Worker is an older one: update it in Manage.", old.host)
    spent -> w.t("Your bridges' requests are used up for today: back at {}.", clock(st.bridges.minOf { it.day.spent ?: Long.MAX_VALUE }))
    else -> null
  }
  if (warn != null) NoteLine(Note("warn", warn))
  val send = !tv && st.bridges.isNotEmpty()
  RowBtns {
    // none yet, on a phone: setting one up first
    val none = !tv && st.bridges.isEmpty()
    if (none) Btn(setUpText(s, true), icon = R.drawable.ic_spark, primary = true, fill = BRIDGE_FILL, glow = BridgeOrange.a) { nav.setupOpen("bridge") }
    Btn(w.t("Manage"), icon = R.drawable.ic_sliders, primary = !none, fill = BRIDGE_FILL, glow = BridgeOrange.a) { nav.waysOpen("bridge") }
    if (send) Btn(w.t("Send to a TV or phone"), icon = R.drawable.ic_share) { nav.sendOpen(null, "bridge") }
    Btn(getIt(), icon = R.drawable.ic_relay) { nav.waitOpen("bridge") }
  }
  if (send) Hint(w.t("Every device you send your bridge to uses the same Worker: together they get its 100,000 free requests a day."))
}

/**
 * Settings' Relay, in short (index.html #relay-zone; app.js drawWaysSum), in its purple: how many are kept and what
 * this device has left to send through them today, or that they're kept and not used while its switch is off; a script
 * to update; Manage, Send (to a TV or phone), and Get it (where Send to a TV or phone says it is).
 */
@Composable
fun ColumnScope.RelaySum(s: State, nav: Nav) {
  val w = LocalWords.current
  val tv = LocalTv.current
  val st = s.settings
  val on = st.relayOn
  IconLabel(R.drawable.ic_relay, w.t("Relay"), tint = LocalPalette.current.relayInk)
  // a TV has no Relay row: nothing of Locations
  Hint(
    if (tv) w.t("Your own Google script reaches Mozilla for Foxhole where neither Mozilla nor the bridge answers.")
    else w.t("Your own Google script reaches Mozilla for Foxhole where neither Mozilla nor the bridge answers, and is a location of its own while it's on."),
  )
  Column(Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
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
  // its script to update: a TV's on a computer, as it's made there
  if (s.relayOld) NoteLine(Note("warn", if (tv) w.t("Update the script on a computer (Settings → Relay → Manage → Update the script step by step), then send the relay here again.") else w.t("Your Apps Script has older code: update it in Manage.")))
  val send = !tv && st.relays.isNotEmpty()
  RowBtns {
    val none = !tv && st.relays.isEmpty()
    if (none) Btn(setUpText(s, false), icon = R.drawable.ic_spark, primary = true, relay = true) { nav.setupOpen("relay") }
    Btn(w.t("Manage"), icon = R.drawable.ic_sliders, primary = !none, relay = true) { nav.waysOpen("relay") }
    if (send) Btn(w.t("Send to a TV or phone"), icon = R.drawable.ic_share) { nav.sendOpen(null, "relay") }
    Btn(getIt(), icon = R.drawable.ic_relay) { nav.waitOpen("relay") }
  }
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
    left.left == 0L -> p.roseInk
    left.part <= 0.2f -> p.amberInk
    else -> null
  }
  Row(
    Modifier.fillMaxWidth().background(p.by(Color.Black.copy(alpha = 0.22f), Color.White.copy(alpha = 0.66f)), shape)
      .insetShadow(shape, 0.dp, 0.dp, 1.dp, if (cf) p.by(Color(0x38F38020), Color(0x38E27818)) else p.by(Color(0x24C996FF), Color(0x299650F0)))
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
fun Logo(res: Int, size: Dp, pad: Dp = 6.dp) {
  val p = LocalPalette.current
  val shape = RoundedCornerShape(size * 0.31f)
  // by day what's round it is white too: a line round it
  Box(Modifier.size(size).background(Color.White, shape).then(if (p.light) Modifier.insetShadow(shape, 0.dp, 0.dp, 1.dp, p.line) else Modifier).padding(pad), contentAlignment = Alignment.Center) {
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
      drawCircle(if (spent) Color(0x4DFF5A76) else p.veil(0.08f), rad, style = Stroke(sw))
      if (!spent) {
        val brush: Brush = when {
          tone == p.amberInk -> SolidColor(p.amber)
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
 * A way's Manage (index.html #ways-modal; app.js renderWays), in the way's colors: the bridge's (Cloudflare's orange) or
 * Relay's (its purple), by nav.ways.kind. Its head, its name and what it does; what it gives, a phone's setup step by
 * step, and getting one from a computer; those kept, a row each, and one more to add; Relay's switch over the relays,
 * and the certificate, on a phone where Relay can open sites here. `first`: getting one, where a TV's remote goes as
 * it opens, not a link's field.
 */
@Composable
fun ColumnScope.WaysDialog(s: State, nav: Nav, first: FocusRequester) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val tv = LocalTv.current
  val bridge = nav.ways.kind != "relay"
  val c1 = if (bridge) BridgeOrange.a else RelayColors.a
  val c2 = if (bridge) BridgeOrange.b else RelayColors.b
  // its head (#ways-modal header): its badge in the way's colors, its logo on white in it; its name, what it does; its close
  Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
    val badge = RoundedCornerShape(14.dp)
    Box(
      Modifier.size(40.dp).boxShadow(badge, 10.dp, 26.dp, (-10).dp, c1).background(linear(135f, c1, c2), badge)
        .insetShadow(badge, 1.dp, 0.dp, 0.dp, Color.White.copy(alpha = 0.35f)),
      contentAlignment = Alignment.Center,
    ) { Logo(if (bridge) R.drawable.ic_cloudflare else R.drawable.ic_google, 28.dp, 3.dp) }
    Column(Modifier.weight(1f)) {
      CssText(if (bridge) w.t("Cloudflare Bridge") else w.t("Google Relay"), style = baseText().css(19f, 760, lineHeight = 1.25f), maxLines = 1)
      CssText(
        if (bridge) w.t("A free Worker on your own Cloudflare account carries Firefox VPN to the locations this network blocks, and Mozilla's sign-in and Foxhole's updates where they're blocked.")
        else w.t("A free Apps Script on your own Google account reaches Mozilla for Foxhole where neither Mozilla nor the bridge answers, or Mozilla refuses your country."),
        Modifier.padding(top = 2.dp), style = baseText().css(12.5f, 400, p.ink3),
      )
    }
    IconBtn(R.drawable.ic_close, w.t("Close")) { nav.hide(DialogId.WAYS) }
  }
  // what it gives, and getting one here (.way-intro): in the way's colors, where the two ways' cards were
  val points = if (bridge) listOf(w.t("All of Firefox VPN, for every app: no certificate"), w.t("Firefox VPN's connection stays encrypted through it"), w.t("100,000 free requests a day for each account"))
  else listOf(w.t("Web pages only, through Foxhole's own certificate"), w.t("Your script reads the pages it carries"), w.t("About 20,000 free fetches a day for each account"))
  val list: @Composable (Modifier) -> Unit = { m ->
    Column(m, verticalArrangement = Arrangement.spacedBy(6.dp)) {
      for (pt in points) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Ico(R.drawable.ic_check, Modifier.padding(top = 1.dp), size = 15.dp, tint = p.by(c2, if (bridge) p.cfInk else p.relayInk))
        CssText(pt, Modifier.weight(1f), style = baseText().css(12.5f, 400, p.ink2))
      }
    }
  }
  val get: @Composable () -> Unit = {
    if (!tv) {
      Btn(setUpText(s, bridge), icon = R.drawable.ic_spark, primary = true, relay = !bridge, fill = if (bridge) BRIDGE_FILL else null, glow = if (bridge) BridgeOrange.a else null) { nav.setupOpen(nav.ways.kind) }
      Btn(getIt(), icon = R.drawable.ic_relay) { nav.waitOpen(nav.ways.kind) }
    } else Btn(getIt(), Modifier.focusRequester(first), icon = R.drawable.ic_relay, primary = true, relay = !bridge, fill = if (bridge) BRIDGE_FILL else null, glow = if (bridge) BridgeOrange.a else null) { nav.waitOpen(nav.ways.kind) }
  }
  val intro = RoundedCornerShape(18.dp)
  BoxWithConstraints(
    Modifier.fillMaxWidth().background(c1.copy(alpha = 0.09f), intro).insetShadow(intro, 0.dp, 0.dp, 1.dp, c2.copy(alpha = 0.26f))
      .padding(horizontal = 16.dp, vertical = 14.dp),
  ) {
    // its button at the end where there's room (flex-wrap: the window's), under them on a phone
    if (maxWidth >= 520.dp) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(20.dp)) {
      list(Modifier.weight(1f))
      Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { get() }
    }
    else Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
      list(Modifier.fillMaxWidth())
      if (tv) get() else RowBtns { get() } // side by side where they fit
    }
  }
  if (bridge) BridgeTable(s, nav)
  else {
    RelayTable(s, nav)
    // its certificate: for the sites Relay opens here, or to remove it; a TV's apps don't trust it
    if (!tv && ((s.settings.relays.isNotEmpty() && s.settings.relayOn) || s.caOk == true)) WaysSection { Cert(s) }
  }
}

/** A part of Manage (style.css .way-table): its ground, a little darker (by day whiter), its lines in it. */
@Composable
private fun WaysSection(content: @Composable ColumnScope.() -> Unit) {
  val p = LocalPalette.current
  val shape = RoundedCornerShape(18.dp)
  Column(
    Modifier.fillMaxWidth().background(p.by(Color.Black.copy(alpha = 0.18f), Color.White.copy(alpha = 0.66f)), shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, p.by(Color(0x1FFFFFFF), p.line))
      .padding(horizontal = 14.dp, vertical = 14.dp),
    verticalArrangement = Arrangement.spacedBy(10.dp),
    content = content,
  )
}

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
        Ico(R.drawable.ic_check, size = 14.dp, tint = p.mintInk)
        CssText(if (said == "saved") w.t("Your changes are saved") else w.t("Removed"), style = baseText().css(12f, 600, p.mintPale), maxLines = 1)
        if (said == "removed") CssText(
          w.t("Undo"),
          Modifier.tap(8.dp, label = w.t("Undo"), onClick = onUndo).padding(horizontal = 6.dp, vertical = 2.dp),
          style = baseText().css(12f, 700, p.ink).copy(textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline),
        )
      }
    }
  }
}

/**
 * A kept bridge's or relay's day (app.js fillRows' .wt-day): this device's requests through it today, of its day, and
 * a bar, in the way's colors (`bridge`: Cloudflare's orange); or spent till when. With it, whether it's the spare
 * (balance.ts), and its data today.
 */
@Composable
private fun DayLine(day: Day, bridge: Boolean) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val part = if (day.day > 0) (day.today.toFloat() / day.day).coerceIn(0f, 1f) else 0f
  val spent = day.spent != null
  val low = !spent && part >= 0.8f
  val color = if (spent) p.roseInk else if (low) p.amberInk else p.ink3
  Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    val said = if (spent) w.t("Spent today · back at {}", clock(day.spent!!)) else w.t("{} of {}", n(day.today), n(day.day))
    CssText(
      listOfNotNull(if (day.spare) w.t("Spare") else null, said, day.data).joinToString(" · "),
      style = baseText().css(11.5f, 600, color).merge(TextStyle(fontFeatureSettings = "tnum")), maxLines = 1,
    )
    Box(Modifier.fillMaxWidth().height(4.dp).background(p.veil(0.08f), RoundedCornerShape(2.dp))) {
      Box(
        Modifier.fillMaxWidth(if (spent) 1f else part).height(4.dp)
          .background(if (spent) SolidColor(p.rose) else if (low) SolidColor(p.amber) else if (bridge) linear(90f, BridgeOrange.a, BridgeOrange.b) else linear(90f, RelayColors.a, RelayColors.b), RoundedCornerShape(2.dp)),
      )
    }
  }
}

/** A row of a table (style.css .wt-row): its number, what it is, its day, its buttons; amber running low, red spent. */
@Composable
private fun KeptRow(i: Int, day: Day, bridge: Boolean, main: @Composable () -> Unit, acts: @Composable () -> Unit) {
  val p = LocalPalette.current
  val shape = RoundedCornerShape(14.dp)
  val edge = when {
    day.spent != null -> Color(0x47FF5A76)
    day.day > 0 && day.today.toFloat() / day.day >= 0.8f -> p.by(Color(0x47FFC247), Color(0x5CA86200))
    else -> p.line
  }
  Row(
    Modifier.fillMaxWidth().background(p.veil(0.035f), shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, edge)
      .padding(start = 12.dp, end = 8.dp, top = 10.dp, bottom = 10.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    CssText("${i + 1}", Modifier.width(16.dp), style = baseText().css(12f, 700, p.ink4).copy(textAlign = TextAlign.Center))
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      main()
      DayLine(day, bridge)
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
 * Worker's older or fails (and Check again, there or where it doesn't work), Remove (with its Undo); then a link to paste for one more, asked before it's kept (controller.js
 * setBridge), two on one account refused as it's typed.
 */
@Composable
private fun BridgeTable(s: State, nav: Nav) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val tv = LocalTv.current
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
    if (kept.isEmpty()) Hint(if (LocalTv.current) w.t("No bridges yet: get one from your phone or computer, or paste a link you have below.") else w.t("No bridges yet: set one up step by step above, or paste a link you have below."))
    kept.forEachIndexed { i, b ->
      KeptRow(
        i, b.day, bridge = true,
        main = {
          Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            CssText(b.host, Modifier.weight(1f, fill = false), style = baseText().css(13f, 650).copy(fontFamily = Mono), maxLines = 1, overflow = TextOverflow.Ellipsis)
            b.account?.let { AccountMark(it, dup = false) }
          }
          if (b.fault != null) CssText(w.t("It doesn't work: {}.", w.tr(b.fault) ?: ""), style = baseText().css(11.5f, 500, p.roseInk))
          if (b.now) CssText(
            (if (!tv) (if (b.need == "stop") w.t("Its Worker must be updated before Foxhole uses it again: copy its code, and paste it over the old one at Cloudflare.") else w.t("Its Worker must be updated now: copy its code, and paste it over the old one at Cloudflare."))
            else if (b.need == "stop") w.t("Its Worker must be updated before Foxhole uses it again: update it on the computer it was made on (Settings → Bridge there, or <b>foxhole bridge update</b>). The link stays the same.")
            else w.t("Its Worker must be updated now: update it on the computer it was made on (Settings → Bridge there, or <b>foxhole bridge update</b>). The link stays the same.")).let(::plain),
            style = baseText().css(11.5f, 600, p.amberInk),
          )
          else if (b.old) CssText(if (!tv) w.t("Its Worker is an older one: copy its code, and paste it over the old one at Cloudflare. The link stays the same.") else w.t("Its Worker is an older one: update it on the computer it was made on (Settings → Bridge there, or <b>foxhole bridge update</b>). The link stays the same.").let(::plain), style = baseText().css(11.5f, 500, p.amberInk))
          if (b.old || b.fault != null) CheckAgain(b)
        },
        acts = {
          if (b.paste) {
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
      Btn(w.t("Check and save"), primary = true, fill = BRIDGE_FILL, glow = BridgeOrange.a, enabled = d.bridgeSaid != "busy" && d.link.isNotBlank()) { add() }
    }
    if (d.link.isNotBlank()) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      if (acct != null) AccountMark(acct, dup = mate != null)
      else CssText(w.t("Not a workers.dev address"), style = baseText().css(11.5f, 500, p.ink4))
    }
    (d.linkWhy ?: liveWhy)?.let { NoteLine(Note("error", it)) }
    AccountsTip(kept.map { it.account ?: it.host }.toSet().size)
    Hint("${w.t("This device's requests and data through each today. Cloudflare gives each account 100,000 requests a day, from midnight UTC: with several, Foxhole shares the work between them.")} ${w.t("Cloudflare's terms don't allow a VPN or proxy on its services: the account is yours, and so is the call.")}", size = 12f)
  }
}

/**
 * A bridge's Check again (app.js fillRows' .wt-fault), on one whose Worker is to be updated, or that doesn't work: asked
 * now (controller.js checkBridges), as it's updated at Cloudflare, where Foxhole doesn't hear of it. Updated, its row
 * has nothing to say, and this goes; still the older one, that's said.
 */
@Composable
private fun CheckAgain(b: BridgeKept) {
  val w = LocalWords.current
  val p = LocalPalette.current
  var asked by remember(b.link) { mutableStateOf("") } // "busy", being asked; "done", asked
  if (asked == "busy") CssText(w.t("Checking the bridge…"), style = baseText().css(11.5f, 500, p.ink3))
  else if (asked == "done" && b.old && b.fault == null) CssText(w.t("It still has the older code: click Deploy at Cloudflare, then check again."), style = baseText().css(11.5f, 600, p.amberInk))
  LinkPill(w.t("Check again")) {
    if (asked == "busy") return@LinkPill
    asked = "busy"
    Client.scope.launchCatching {
      try {
        Client.act("checkBridges")
      } finally {
        asked = "done"
      }
    }
  }
}

/**
 * The bridges' table's footer (style.css .wt-foot; app.js accountsFootHtml), with `accounts` Cloudflare accounts kept: at least
 * two recommended for daily use, or, with two or more, that it's so.
 */
@Composable
fun AccountsTip(accounts: Int) {
  val w = LocalWords.current
  if (accounts >= 2) return Hint(w.t("{} Cloudflare accounts: good for daily use", accounts), size = 12f)
  Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    Ico(R.drawable.ic_info, Modifier.padding(top = 1.dp), size = 15.dp, tint = LocalPalette.current.ink3)
    Hint(w.t("Recommended for daily use: at least 2 Cloudflare accounts"), Modifier.weight(1f), size = 12f)
  }
}

/** A bridge's Cloudflare account (style.css mark.acct): red where another row's on the same one. */
@Composable
fun AccountMark(name: String, dup: Boolean) {
  val p = LocalPalette.current
  val shape = RoundedCornerShape(6.dp)
  CssText(
    name,
    Modifier.background(if (dup) p.by(Color(0x33FF5A76), Color(0x24EE3560)) else p.by(Color(0x24F38020), Color(0x29F38020)), shape).padding(horizontal = 6.dp, vertical = 1.dp),
    style = baseText().css(11f, 650, if (dup) p.by(Color(0xFFFFB3C0), Color(0xFFA3142F)) else p.by(Color(0xFFFFD3A6), p.cfPale)).copy(fontFamily = Mono), maxLines = 1,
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
          else if (on) w.t("<strong>On:</strong> Firefox VPN goes through it when neither Mozilla nor the bridge answers, or Mozilla refuses your country, and <b>Relay</b> is in Locations.")
          else w.t("<strong>Off:</strong> your relays are kept, and not used. <b>Relay</b> isn't in Locations."),
          size = 12f,
        )
      }
      Switch(on, w.t("Relay"), relay = true) { Client.fire("setRelayOn", !on) }
    }
    if (kept.isEmpty()) Hint(if (tv) w.t("No relays yet: get one from your phone or computer.") else w.t("No relays yet: set one up step by step above, or type one you have below."))
    kept.forEachIndexed { i, r ->
      KeptRow(
        i, r.day, bridge = false,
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
    Hint(w.t("This device's fetches and data through each today. Google gives each account about 20,000 fetches a day: with several, Foxhole shares the sites between them, and of three or more keeps the last as a spare."), size = 12f)
  }
}

// ── Fox Knocks Hub without an account ───────────────────────────────────────────────────────────────

/**
 * At the sign-in screen's foot (app.js signInWays; none while it's checking, nor on a TV): Fox Knocks Hub, to browse
 * without an account meanwhile, or instead (SignInHub). Relay isn't offered here: Fox Knocks Hub, through the user's
 * bridge, takes its place.
 */
@Composable
fun SignInWays(s: State, nav: Nav) {
  if (s.auth.stage == "checking") return
  SignInHub(s, nav)
}

/**
 * Fox Knocks Hub without an account, at the sign-in screen's foot (app.js signInHub; signed out: controller.js
 * #guestHub): the hub's proxies through the user's own Cloudflare bridge. With one kept, it connects (controller.js
 * connectHub); else the bridge's setup.
 */
@Composable
private fun SignInHub(s: State, nav: Nav) {
  val w = LocalWords.current
  val p = LocalPalette.current
  if (s.guest == null || s.country(HUB) == null) return
  val on = s.active == HUB
  val bridge = s.settings.bridges.isNotEmpty()
  val line = when {
    on -> w.t("Connected through it now: no account needed.")
    bridge -> w.t("Browse now without an account, through the hub's free proxies and your own Cloudflare bridge.")
    else -> w.t("Browse without an account through the hub's free proxies: it needs your own Cloudflare bridge.")
  }
  val shape = RoundedCornerShape(18.dp)
  Column(
    Modifier.fillMaxWidth().padding(top = 8.dp).background(WAYS_GROUND, shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, p.by(Color(0x33E0A8FF), Color(0x337A2FD0))).padding(horizontal = 16.dp, vertical = 14.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
      Flag(HUB, 36.dp)
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        CssText("Fox Knocks Hub", style = baseText().css(14.5f, 700))
        CssText(line, style = baseText().css(12.5f, 400, p.ink3, lineHeight = 1.45f))
      }
    }
    when {
      on -> Btn(w.t("Keep using it"), Modifier.fillMaxWidth()) { Client.fire("hideSignIn") }
      bridge -> Btn(w.t("Connect"), Modifier.fillMaxWidth(), icon = R.drawable.ic_power, primary = true, fill = WAYS_FILL, enabled = !s.busy) { Client.fire("connectHub") }
      else -> Btn(w.t("Set up a bridge"), Modifier.fillMaxWidth()) { nav.setupOpen("bridge") }
    }
  }
}

/** A few of Firefox VPN's locations, on the invite to sign in for them (app.js INVITE_FLAGS). */
private val INVITE_FLAGS = listOf("US", "DE", "GB", "JP", "NL")

/**
 * Signed out (controller.js #guest; app.js guestInvite): in place of Firefox VPN's locations, held back, an invite to
 * sign in for them, as the sign-in stands (its button brings the sign-in screen up). Nothing of Relay's: Fox
 * Knocks Hub, over it, is the way without an account. Firefox's Kit looks in over its right edge, near its bottom, in
 * Persian too (style.css .loc-invite::after): the line over the button keeps clear of it.
 */
@Composable
fun GuestInvite(s: State, nav: Nav) {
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
  val text = baseText().css(12.5f, 400, p.ink3, lineHeight = 1.5f).copy(textAlign = TextAlign.Center, lineBreak = LineBreak.Heading)
  Box(card.clip(shape).background(p.raised(0.03f), shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, p.line)) {
    Column(
      Modifier.fillMaxWidth().padding(start = 18.dp, end = 18.dp, top = 20.dp, bottom = 18.dp),
      horizontalAlignment = Alignment.CenterHorizontally,
      verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
      // a stack of their flags, each over the last, and how many more (style.css .flag-stack): 34 each, 10 under the next,
      // ringed in the sheet's own color
      val more = n > INVITE_FLAGS.size
      val count = INVITE_FLAGS.size + if (more) 1 else 0
      val ring = p.rim
      Box(Modifier.padding(bottom = 8.dp).width((39 + 24 * (count - 1)).dp).height(39.dp)) {
        INVITE_FLAGS.forEachIndexed { i, c ->
          Box(Modifier.offset(x = (24 * i).dp).size(39.dp).background(ring, CircleShape).padding(2.5.dp)) { Flag(c, 34.dp) }
        }
        if (more) Box(
          Modifier.offset(x = (24 * INVITE_FLAGS.size).dp).size(39.dp).background(ring, CircleShape).padding(2.5.dp)
            .background(p.plain, CircleShape),
          contentAlignment = Alignment.Center,
        ) { CssText("+${n - INVITE_FLAGS.size}", style = baseText().css(11f, 800, p.ink2, lineHeight = 1f), maxLines = 1) }
      }
      CssText(title, style = baseText().css(15f, 720).copy(textAlign = TextAlign.Center))
      Rich(line, Modifier.padding(horizontal = 37.dp).widthIn(max = 300.dp), style = text, bold = p.ink2)
      Btn(go, Modifier.padding(top = 8.dp), icon = R.drawable.ic_user, primary = true) {
        nav.close()
        Client.fire("showSignIn")
      }
    }
    Image(painterResource(R.drawable.kit_peek), null, Modifier.align(AbsoluteAlignment.BottomRight).padding(bottom = 19.dp).width(49.dp).aspectRatio(363f / 910f))
  }
}

// ── The Bridge tag ──────────────────────────────────────────────────────────────────────────────

/**
 * A location that answers here only through the user's bridge (servercheck.ts `bridge`; app.js bridgeTag): "· bridge"
 * after its line, in sky blue, and its info mark; a tap on it says why (#bridge-tip). A TV's has no mark: its remote
 * goes to the row, not into it.
 */
@Composable
fun BridgeTag(size: Float = 11f, hub: Boolean = false, guest: Boolean = false) {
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
      CssText(w.t("via Bridge"), style = baseText().css(size, 400, p.cfInk, spacing = 0.02f), maxLines = 1, softWrap = false)
      if (!tv) Ico(R.drawable.ic_info, Modifier.padding(start = 3.dp), size = (size * 1.15f).dp, tint = p.cfInk)
    }
    if (open) BridgeNote(hub, guest) { open = false }
  }
}

/**
 * The Bridge tag's note (index.html #bridge-tip, app.js bridgeTip): under the tag, or over it where the window ends
 * first. A hub proxy through the bridge (`hub`): always so signed out (`guest`), else where the network blocks them too.
 */
@Composable
private fun BridgeNote(hub: Boolean, guest: Boolean, close: () -> Unit) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val density = androidx.compose.ui.platform.LocalDensity.current
  val place = remember(density) { TipPlace(with(density) { 12.dp.roundToPx() }, with(density) { 12.dp.roundToPx() }) }
  Popup(popupPositionProvider = place, onDismissRequest = close, properties = PopupProperties(focusable = true)) {
    val shape = RoundedCornerShape(14.dp)
    Column(
      Modifier.widthIn(max = 290.dp)
        .boxShadow(shape, 18.dp, 40.dp, (-12).dp, p.by(Color.Black.copy(alpha = 0.85f), p.veil(0.4f)))
        .background(p.pop, shape)
        .insetShadow(shape, 0.dp, 0.dp, 1.dp, Color(0x8CF38020))
        .clickable(remember { MutableInteractionSource() }, null, onClick = close)
        .padding(start = 12.dp, end = 12.dp, top = 9.dp, bottom = 10.dp),
      verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
      CssText(w.t("Why through the bridge?"), style = baseText().css(13.5f, 700, p.cfPale, lineHeight = 1.3f))
      CssText(
        when {
          !hub -> w.t("This network blocks Firefox VPN's servers for this location. Foxhole reaches them through your bridge, your own Cloudflare Worker, which the network lets through.")
          guest -> w.t("Without a Mozilla account, Fox Knocks Hub's proxies go through your bridge, your own Cloudflare Worker: the network sees it, not them.")
          else -> w.t("This network blocks Firefox VPN's servers and the hub's proxies here. Foxhole reaches the hub's through your bridge, your own Cloudflare Worker, which the network lets through.")
        },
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
