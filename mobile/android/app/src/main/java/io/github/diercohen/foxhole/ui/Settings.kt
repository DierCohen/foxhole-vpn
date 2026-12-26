package io.github.diercohen.foxhole.ui

import androidx.activity.compose.LocalActivity
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.diercohen.foxhole.R
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// Settings (index.html #sheet-settings; app.js renderSettings, renderNet, renderDisguise, renderAccounts): the proxy,
// sharing it, the disguise, the Bridge and Relay (a section each; Relay's certificate in its Manage), the accounts, and
// About.

/** On this network: hidden in the window for now (index.html #net-group, since 58fe932). */
const val SHOW_NET = false

/** What's typed in Settings' fields: it stays till it's saved, as the window's inputs; a change from elsewhere shows. */
class SettingsDraft {
  var port by mutableStateOf("")
  var username by mutableStateOf("")
  var password by mutableStateOf("")
  var reveal by mutableStateOf(false)
  var code by mutableStateOf("")
  var shake by mutableIntStateOf(0)
  var disguiseError by mutableStateOf<String?>(null)
  /** The relay's test whose answer the fields were typed over since (it's shown no more), as app.js relayHidden. */
  var relayHidden by mutableIntStateOf(0)

  /** Check's own answer, where there was nothing to test (app.js relayInline). */
  var relayInline by mutableStateOf<Note?>(null)

  /** The account the sign-out's asked about (app.js askLogout). */
  var logout by mutableStateOf<String?>(null)
}

/** A Deployment ID, from itself or the web app's URL (app.js deploymentId); null if it's neither. */
fun deploymentId(text: String): String? {
  val id = (Regex("""/macros/s/([\w-]+)""").find(text)?.groupValues?.get(1) ?: text).trim()
  return id.takeIf { Regex("""^[\w-]{20,}$""").matches(it) }
}

/** The device as the window's texts name it (app.js DEVICE). */
@Composable
fun deviceWord(): String = if (LocalTv.current) LocalWords.current.t("TV") else LocalWords.current.t("phone")

/** Words of the window's page itself, written for a computer: a phone's say "this phone" (app.js setPlatform). */
@Composable
fun page(key: String): String {
  val w = LocalWords.current
  return w.t(key).replace(w.t("this computer"), w.t("this {}", deviceWord()))
}

/** The first element in `html` that `pick` picks, depth first. */
fun findEl(html: String, pick: (El) -> Boolean): El? {
  fun walk(nodes: List<Node>): El? {
    for (n in nodes) if (n is El) {
      if (pick(n)) return n
      walk(n.kids)?.let { return it }
    }
    return null
  }
  return walk(parseHtml(html))
}

/** The sheet (index.html #sheet-settings). */
@Composable
fun ColumnScope.Settings(s: State, nav: Nav) {
  val w = LocalWords.current
  val tv = LocalTv.current
  val d = nav.settings
  SheetHead(R.drawable.ic_sliders, w.t("Settings"), w.t("The proxy, sharing it, and your account."), nav)
  // typed values stay until saved; a change from elsewhere (a save) shows here
  LaunchedEffect(s.settings.port) { d.port = s.settings.port.toString() }
  LaunchedEffect(s.settings.username) { d.username = s.settings.username }
  LaunchedEffect(s.settings.password) { d.password = s.settings.password }
  LaunchedEffect(s.disguise) { d.disguiseError = null }
  SheetBody {
    val key = nav.opened
    var i = 0
    Group(i++, key) {
      IconLabel(R.drawable.ic_globe, w.t("Language"))
      Seg(
        LANGS.map { null to LANG_NAMES.getValue(it) },
        LANGS.indexOf(s.settings.lang ?: "en"),
        { Client.fire("setLang", LANGS[it]) },
        padX = 16.dp, padY = 7.dp, size = 12.5f,
        families = LANGS.map { if (it == "en") null else familyFor(it) }, // فارسی and Русский in their own fonts, as the window's
      )
    }
    Group(i++, key) { Themes() }
    s.motion?.let { m -> Group(i++, key) { ReduceMotion(m) } }
    if (SHOW_NET && !tv) Group(i++, key) { Net(s) }
    val share = s.settings.share
    Group(i++, key, line = false, bottom = 0.dp) { Share(s) }
    Group(i++, key, line = !share, bottom = if (share) 0.dp else 18.dp) { Port(d) }
    if (share) Group(i++, key) { Login(d) }
    if (!tv) Group(i++, key) { Disguise(s, d) }
    // the Bridge (#bridge-zone), in Cloudflare's orange, then Relay (#relay-zone), in its purple: in short, what's kept
    // and what's left of its day (Ways.kt BridgeSum, RelaySum); all of it in its Manage
    RelayZone(Modifier.groupRise(i++, key), Zone.BRIDGE) {
      Group(0, key, line = false, rise = false) { BridgeSum(s, nav) }
    }
    RelayZone(Modifier.groupRise(i++, key), Zone.RELAY, top = 4.dp) { // 18 under the bridge's, as the window's margins fold together
      Group(0, key, line = false, rise = false) { RelaySum(s, nav) }
    }
    NoteLine(s.settingsNote)
    Group(i++, key) { Channel() }
    // Mozilla accounts (#accounts-zone): a section of its own as the Bridge's and Relay's, in Firefox's purple with its fox
    RelayZone(Modifier.groupRise(i++, key), Zone.ACCOUNTS) {
      Group(0, key, line = false, rise = false) { Accounts(s, nav, d) }
    }
    s.reports?.let { r -> Group(i++, key) { UsageReports(r) } }
    s.posts?.let { n -> Group(i++, key) { NewsCard(n, nav) } }
    Group(i, key, line = false) { About(s, nav) }
  }
}

/** A group's label with its icon (style.css .label, .label .i), and what follows it (a badge). */
@Composable
fun IconLabel(icon: Int, text: String, tint: Color = LocalPalette.current.ink3, after: @Composable () -> Unit = {}) {
  Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    Ico(icon, tint = tint)
    CssText(text, Modifier.weight(1f, fill = false), style = baseText().css(14f, 680), maxLines = 1)
    after()
  }
}

/** Theme (index.html #theme-group, app.js renderTheme): dark, light, or as the device is; another opens from its button (Look.kt). */
@Composable
private fun Themes() {
  val w = LocalWords.current
  val window = LocalActivity.current ?: return
  val at = remember { arrayOfNulls<LayoutCoordinates>(1) }
  IconLabel(R.drawable.ic_theme, w.t("Theme"))
  Seg(
    listOf(R.drawable.ic_moon to w.t("Dark"), R.drawable.ic_sun to w.t("Light"), null to w.t("System")),
    Look.ALL.indexOf(Look.picked),
    { i -> Look.pick(window, Look.ALL[i], at[0]?.takeIf { it.isAttached }?.let { c -> optionAt(c, i, Look.ALL.size, w.rtl) }) },
    Modifier.onGloballyPositioned { at[0] = it },
    padX = 16.dp, padY = 7.dp, size = 12.5f,
  )
}

/** The middle of a Seg's option `i` of `n`, in the window (in Persian the first is on the right). */
private fun optionAt(seg: LayoutCoordinates, i: Int, n: Int, rtl: Boolean): Offset {
  val b = seg.boundsInWindow()
  val k = (i + 0.5f) / n
  return Offset(b.left + b.width * (if (rtl) 1f - k else k), b.center.y)
}

/** Reduce Motion (index.html #motion-group, app.js renderMotion): on or off from now on, whatever the device or Android say. */
@Composable
private fun ReduceMotion(m: MotionState) {
  val w = LocalWords.current
  val on = Motion.still
  val none = w.t("no 3D fox, blur or particles; only quick fades, and a spinner while you wait.")
  val hint = when {
    !on -> w.t("Turn on for less motion: {}", none)
    m.chosen == null && m.why == "device" -> w.t("On for this {}'s graphics: {}", deviceWord(), none)
    m.chosen == null && m.why == "system" -> w.t("On as your system asks for less motion: {}", none)
    else -> w.t("Less motion: {}", none)
  }
  SwitchLine({ IconLabel(R.drawable.ic_spark, w.t("Reduce Motion")) }, hint, on, w.t("Reduce Motion")) { Client.fire("setReduceMotion", !on) }
}

/** Usage reports (index.html #reports-group; reports.ts): off unless the question's answered Share (Alerts.kt), or turned on here. */
@Composable
private fun UsageReports(r: ReportsState) {
  val w = LocalWords.current
  Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    SwitchLine(
      { IconLabel(R.drawable.ic_chart, w.t("Share usage reports")) },
      w.t("Foxhole's version, your device and system, which features you use, how often and for how long, and how well it works, sent to Google Analytics through the VPN with a random ID. Turning this off deletes the ID."),
      r.on, w.t("Share usage reports"),
    ) { Client.fire("setReports", !r.on) }
    if (LocalTv.current) Hint(Links.PRIVACY) // most TVs have no browser: to be opened on a phone
    else ReportsMore()
  }
}

/** A label and its hint beside a switch (style.css .row-line). */
@Composable
fun SwitchLine(label: @Composable () -> Unit, hint: String, on: Boolean, name: String, relay: Boolean = false, onClick: () -> Unit) {
  Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
      label()
      Hint(hint)
    }
    Switch(on, name, relay = relay, onClick = onClick)
  }
}

/** On this network (app.js renderNet): what joining it does, and the other networks' rules. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ColumnScope.Net(s: State) {
  val w = LocalWords.current
  val dev = deviceWord()
  val net = s.net
  val rule = net?.let { s.netRules[it] } ?: ""
  val known = net != null && !Regex("^(Wi-Fi|Wi-Fi · name hidden|Online)$").matches(net) // settings.ts ruleable
  IconLabel(R.drawable.ic_wifi, w.t("On this network"))
  val hint = when {
    net == null -> w.t("Not on a network.")
    !known -> w.t("Foxhole can't see this Wi-Fi's name, so it can't tell it from another.{}", if (net.endsWith("name hidden")) w.t(""" · <span class="link" data-wifi>Show the name</span>""") else "")
    else -> "<b>${esc(w.tr(net))}</b>: " + when (rule) {
      "connect" -> w.t("Foxhole connects when this {} joins it, in the mode last picked.", dev)
      "pause" -> w.t("Foxhole disconnects when this {} joins it, and connects again as before when it leaves.", dev)
      else -> w.t("Foxhole can connect by itself when this {} joins it, or pause here (say, at home, where the router has a VPN) and connect again when it leaves.", dev)
    }
  }
  Hint(hint)
  val rules = listOf("", "connect", "pause")
  Seg(
    listOf(null to w.t("Nothing"), null to w.t("Connect"), null to w.t("Pause")),
    rules.indexOf(rule),
    { if (net != null) Client.fire("setNetRule", net, rules[it].ifEmpty { null }) },
    Modifier.padding(top = 0.dp).graphicsLayer { alpha = if (known) 1f else 0.6f },
    enabled = known, padX = 16.dp, padY = 7.dp, size = 12.5f,
  )
  val others = s.netRules.filterKeys { it != net }
  if (others.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Key(plain(w.t("""<span class="k">Other networks</span>{}""", "")), Modifier.fillMaxWidth().padding(bottom = 2.dp))
    for ((n, r) in others) ChipBtn("$n · ${if (r == "connect") w.t("Connect") else w.t("Pause")} ✕") { Client.fire("setNetRule", n, null) }
  }
}

/** Share with devices on this network (app.js renderSettings): its switch, and how another device uses it. */
@Composable
private fun ColumnScope.Share(s: State) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val dev = deviceWord()
  val on = s.settings.share
  SwitchLine(
    { IconLabel(R.drawable.ic_phone, w.t("Share with devices on this network")) },
    if (on) w.t("Other devices on this Wi-Fi can use the VPN through this {}.", dev) else w.t("Only this {} can use the proxy.", dev),
    on, w.t("Share with devices on this network"),
  ) { Client.fire("setShare", !on) }
  // the share box (#share-box): its texts from the window's template, each in its place
  if (!on) {
    Hint(plain(w.t("""<div class="hint">Turn on to use the VPN from {}, on the same Wi-Fi.</div>""", w.t("a computer or another phone"))))
    return
  }
  val addr = "${s.lanIp ?: w.t("this {}'s IP", dev)}:${s.settings.port}"
  val box = w.t(
    """<div class="hint">Set {} Wi-Fi proxy to</div> <div class="addr"><span class="mono">{}</span><button class="mini" data-copy="{}" title="Copy">{}</button></div> {} {} {}""",
    w.t("the other device's"), esc(addr), esc(addr), "", "", "", "",
  )
  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    findEl(box) { it.has("hint") }?.let { Hint(it.inner) }
    Addr(addr, findEl(box) { it.has("mini") }?.get("title").orEmpty())
    s.shareTg?.let { TgShare(it) }
    s.fwHint?.let { cmds ->
      Hint(plain(w.t("""<div class="hint">If they can't connect, open the port in the firewall:</div>{}""", "")))
      for (c in cmds) Cmd(c)
    }
    if (s.settings.username.isNotEmpty() || s.settings.password.isNotEmpty()) Hint(plain(w.t("""<div class="hint">Devices sign in with the username and password below.</div>""")))
    else CssText(plain(w.t("""<div class="warn-line">No password: anyone on this network can use it. Set one below.</div>""")), style = baseText().css(12.5f, 400, p.amberInk))
  }
}

/** A Mini's copy, lit in mint for a moment once it's copied. */
@Composable
private fun CopyMini(text: String, label: String) {
  var copied by remember { mutableStateOf(false) }
  LaunchedEffect(copied) {
    if (copied) {
      delay(1400)
      copied = false
    }
  }
  Mini(R.drawable.ic_copy, label, done = copied) {
    Client.fire("copy", text)
    copied = true
  }
}

/** The address to set on the other device (style.css .addr): in mono, mint on a mint glow, with its copy. */
@Composable
private fun Addr(addr: String, label: String) {
  val p = LocalPalette.current
  val shape = RoundedCornerShape(14.dp)
  Row(
    Modifier.fillMaxWidth().background(linear(135f, p.by(Color(0x1A2EF2B0), Color(0x2114C795)), p.by(Color(0x0F45B6FF), Color(0x142F9DFF))), shape)
      .insetShadow(shape, 0.dp, 0.dp, 1.dp, p.by(Color(0x3D2EF2B0), Color(0x3805724F)))
      .padding(start = 14.dp, end = 10.dp, top = 10.dp, bottom = 10.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    CssText(addr, Modifier.weight(1f), style = baseText().css(14f, 600, p.by(Color(0xFFB8FFE6), p.mintInk)).copy(fontFamily = Mono, textDirection = androidx.compose.ui.text.style.TextDirection.Ltr))
    CopyMini(addr, label)
  }
}

/** A command to paste (style.css .cmd): in mono, cut into the sheet, with its copy. */
@Composable
private fun Cmd(cmd: String) {
  val p = LocalPalette.current
  val shape = RoundedCornerShape(12.dp)
  Row(
    Modifier.fillMaxWidth().background(p.well(0.3f), shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, p.line)
      .padding(start = 12.dp, end = 6.dp, top = 6.dp, bottom = 6.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    CssText(cmd, Modifier.weight(1f), style = baseText().css(12.5f, 400, p.ink2).copy(fontFamily = Mono), maxLines = 1)
    // the copy button's title, as the window's .addr template says it
    val w = LocalWords.current
    val copy = findEl(w.t("""<div class="addr"><span class="mono">{}</span><button class="mini" data-copy="{}" title="Copy">{}</button></div>""", "", "", "")) { it.has("mini") }?.get("title").orEmpty()
    CopyMini(cmd, copy)
  }
}

/** Telegram's QR code for this proxy, for another phone (app.js tgShare): scanned, Telegram asks to use it. */
@Composable
private fun TgShare(tg: ShareTg) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val html = w.t(
    """<div class="tg-share"><svg class="tg-qr" viewBox="0 0 {} {}" role="img" aria-label="Telegram's QR code for this proxy"><rect width="100%" height="100%" fill="#fff"/><path d="{}"/></svg> <div><b>{}Telegram on {}</b><span>Scan this with its camera: Telegram asks to use this proxy, with its sign-in.</span><button class="mini" data-copy="{}" title="Copy the link">{}</button></div></div>""",
    "", "", "", "", w.t("another phone"), "", "",
  )
  val label = findEl(html) { it.tag == "svg" }?.get("aria-label") ?: ""
  Row(Modifier.fillMaxWidth().padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
    tg.qr?.let { QrCode(it, 112.dp, label = label, radius = 12.dp, glow = false) }
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Ico(R.drawable.ic_telegram, tint = p.ink)
        CssText(plain(findEl(html) { it.tag == "b" }?.inner ?: ""), style = baseText().css(13.5f, 700, p.ink))
      }
      CssText(plain(findEl(html) { it.tag == "span" }?.inner ?: ""), style = baseText().css(12.5f, 400, p.ink3))
      CopyMini(tg.link, findEl(html) { it.has("mini") }?.get("title") ?: "")
    }
  }
}

/** A button's Saved, lit in mint for a moment (app.js flash). */
@Composable
private fun rememberFlash(): androidx.compose.runtime.MutableState<Boolean> {
  val on = remember { mutableStateOf(false) }
  LaunchedEffect(on.value) {
    if (on.value) {
      delay(1400)
      on.value = false
    }
  }
  return on
}

/** The proxy's port (#port-form): digits only, saved with Save. */
@Composable
private fun ColumnScope.Port(d: SettingsDraft) {
  val w = LocalWords.current
  var saved by rememberFlash()
  fun save() = Client.scope.launchCatching { if (Client.act("setPort", d.port.toIntOrNull() ?: 0) == true) saved = true }
  IconLabel(R.drawable.ic_plug, w.t("Proxy port"))
  Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    TextBox(d.port, { v -> d.port = v.filter { it.isDigit() }.take(5) }, "", Modifier.weight(1f), latin = true, keys = KeyboardType.Number, onAction = { save() })
    Btn(if (saved) w.t("{}Saved", "") else w.t("Save"), done = saved) { save() }
  }
  Hint(w.t("One port serves SOCKS5 and HTTP. Default 1080."))
}

/** The login other devices give (#login-form), shown with sharing on: saved with Save. */
@Composable
private fun ColumnScope.Login(d: SettingsDraft) {
  val w = LocalWords.current
  var saved by rememberFlash()
  fun save() = Client.scope.launchCatching { if (Client.act("setLogin", d.username, d.password) == true) saved = true }
  IconLabel(R.drawable.ic_lock, w.t("Login for other devices"))
  TextBox(d.username, { d.username = it }, w.t("Username (optional)"), latin = true, ime = ImeAction.Next)
  Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    TextBox(
      d.password, { d.password = it }, w.t("Password (optional)"), Modifier.weight(1f), latin = true, hidden = !d.reveal, onAction = { save() },
      end = { Mini(if (d.reveal) R.drawable.ic_eye_off else R.drawable.ic_eye, w.t("Show")) { d.reveal = !d.reveal } },
    )
    Btn(if (saved) w.t("{}Saved", "") else w.t("Save"), done = saved) { save() }
  }
  Hint(page("Asked from other devices when sharing is on; apps on this computer don't need it. Empty means no login."))
}

/** Look like a calculator (app.js renderDisguise; Disguise.kt): the code to pick, or the way back. */
@Composable
private fun ColumnScope.Disguise(s: State, d: SettingsDraft) {
  val w = LocalWords.current
  val code = s.disguise
  IconLabel(R.drawable.ic_calc, w.t("Look like a calculator"))
  Hint(
    d.disguiseError ?: if (code != null) w.t("On: once you leave Foxhole, it's <b>Calculator</b> among your apps, and works as one. To open Foxhole, type <b>{}</b> in it, then <b>=</b>. While connected, Android still shows Foxhole's VPN, so disconnect before a search, and remove Foxhole's widget and tile if you added them. Forgot the code? Clearing Foxhole's storage in Android's Settings ends this, and signs you out.", esc(code))
    else w.t("For when your phone may be searched: Foxhole's icon and name become a calculator's, one that works, and the code you pick here, then =, opens Foxhole. Android's own Settings still list Foxhole."),
  )
  if (code != null) {
    Btn(w.t("Show Foxhole again"), Modifier.fillMaxWidth()) { Client.fire("disguise", null) }
    return
  }
  fun go() {
    if (!Regex("""^\d{4,12}$""").matches(d.code)) return run { d.shake++ }
    Client.scope.launch {
      try {
        Client.act("disguise", d.code)
        d.code = ""
      } catch (e: ActError) {
        d.disguiseError = w.tr(e.message) // Android refused
      }
    }
  }
  Row(Modifier.shake(d.shake), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    TextBox(d.code, { v -> d.code = v.filter { it.isDigit() }.take(12) }, w.t("A code of 4 to 12 digits"), Modifier.weight(1f), latin = true, keys = KeyboardType.NumberPassword, onAction = { go() })
    Btn(w.t("Disguise"), primary = true) { go() }
  }
}

/** Shaken side to side at each count past the first (style.css @keyframes shake, 0.4 s). */
@Composable
fun Modifier.shake(count: Int): Modifier {
  val x = remember { Animatable(0f) }
  LaunchedEffect(count) {
    if (count == 0) return@LaunchedEffect
    x.animateTo(0f, keyframes { durationMillis = 400; -9f at 80; 9f at 160; -9f at 240; 9f at 320; 0f at 400 })
  }
  return graphicsLayer { translationX = x.value.dp.toPx() }
}

/** Settings' sections in a card of their own: the Bridge's, Relay's, and Mozilla accounts'. */
private enum class Zone { BRIDGE, RELAY, ACCOUNTS }

/**
 * A section of Settings in a card (style.css .relay-zone): Relay's, in its deep purple; the Bridge's (.bridge-zone),
 * in Cloudflare's deep orange; Mozilla accounts' (.accounts-zone), in the dark purple of Firefox's pages; by day, each in
 * a pastel of its color. A little wider than the groups, its own group in it.
 */
@Composable
private fun RelayZone(modifier: Modifier, zone: Zone, top: Dp = 14.dp, content: @Composable ColumnScope.() -> Unit) {
  val c = LocalPalette.current
  val shape = RoundedCornerShape(22.dp)
  Column(
    modifier.padding(top = top, bottom = 14.dp)
      .layout { m, c ->
        // margin: 14px -8px
        val extra = 16.dp.roundToPx()
        val p = m.measure(c.copy(minWidth = c.minWidth + extra, maxWidth = if (c.hasBoundedWidth) c.maxWidth + extra else Constraints.Infinity))
        layout(p.width - extra, p.height) { p.place(-extra / 2, 0) }
      }
      .dropShadow(shape) {
        radius = 50.dp.toPx()
        spread = (if (c.light) -30 else -26).dp.toPx()
        offset = Offset(0f, 22.dp.toPx())
        color = when (zone) {
          Zone.BRIDGE -> c.by(Color(0x8CF38020), Color(0x99F38020))
          Zone.RELAY -> c.by(Color(0xB39B4DFF), Color(0x999B4DFF))
          Zone.ACCOUNTS -> c.by(Color(0xBF7543E3), Color(0xA67543E3))
        }
      }
      .background(
        when (zone) {
          Zone.BRIDGE -> if (c.light) BRIDGE_DAY else BRIDGE_ZONE
          Zone.RELAY -> if (c.light) RELAY_DAY else ZONE
          Zone.ACCOUNTS -> if (c.light) ACCOUNTS_DAY else ACCOUNTS_ZONE
        },
        shape,
      )
      .insetShadow(
        shape, 0.dp, 0.dp, 1.dp,
        when (zone) {
          Zone.BRIDGE -> c.by(Color(0x47FAAE40), Color(0x47E27818))
          Zone.RELAY -> c.by(Color(0x3DC996FF), Color(0x3D9650F0))
          Zone.ACCOUNTS -> c.by(Color(0x38C7A8FF), Color(0x387543E3))
        },
      )
      .insetShadow(shape, 1.dp, 0.dp, 0.dp, c.edge(0.1f))
      .padding(horizontal = 18.dp),
    content = content,
  )
}

/** The bridge zone's ground (style.css .bridge-zone, the Manage card it had): amber and orange glows on a deep orange. */
private val BRIDGE_ZONE = wayGround(Color(0x33FAAE40), Color(0x38F38020), linear(160f, Stop(Color(0xFF4A1D06)), Stop(Color(0xFF2A1004), 0.52f), Stop(Color(0xFF170802))))

/** Mozilla accounts' ground (style.css .accounts-zone): Firefox's dark purple, by day a pale one, a violet light from above. */
private val ACCOUNTS_ZONE = accountsGround(Color(0x8C7543E3), Color(0xFF210340))
private val ACCOUNTS_DAY = accountsGround(Color(0x578C5CF6), Color(0xFFEFE6FF))

private fun accountsGround(light: Color, ground: Color) =
  layers(radial(0.5f, -0.18f, Stop(light), Stop(Color.Transparent, 0.72f), rx = 0.74f, ry = 1.18f), linear(180f, ground, ground))

/** The relay zone's ground: pink and violet glows on a deep purple. */
private val ZONE = wayGround(Color(0x29FF6BD6), Color(0x3D7C5CFF), linear(160f, Stop(Color(0xFF2B1158)), Stop(Color(0xFF1B0B3A), 0.52f), Stop(Color(0xFF12072A))))

/** The latest answer under Check (#relay-check-state), till the fields are typed over (app.js renderRelayTest). */
@Composable
fun RelayCheck(s: State, d: SettingsDraft) {
  val w = LocalWords.current
  val p = LocalPalette.current
  d.relayInline?.let { return NoteLine(Note(it.tone, w.tr(it.text) ?: "")) }
  val r = s.relayTest ?: return
  if (r.id == d.relayHidden) return
  val color = toneColor(r.tone ?: "") ?: p.ink
  val style = baseText().css(12.5f, 600, color)
  Column {
    val head = if (r.tone != null) "<b>${esc(w.tr(r.title))}</b>" + (if (r.unsaved && r.tone != "error") " " + w.t("Not saved yet.") else "") else esc(w.t("Checking your relay…"))
    Rich(head, style = style, bold = color)
    RelaySteps(r, Modifier.padding(top = 8.dp, bottom = 6.dp), size = 12.5f, weight = 600)
    if (r.tone != null) CssText(w.tr(r.text) ?: "", style = style)
  }
}

/** A relay test's steps (style.css .relay-steps): each one's mark (done, a problem, failed, going, waiting) and words. */
@Composable
fun RelaySteps(r: RelayTest, modifier: Modifier = Modifier, size: Float = 13.5f, weight: Int = 400) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val now = if (r.tone != null) -1 else r.steps.indexOfFirst { it.tone == null }
  Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
    r.steps.forEachIndexed { i, x ->
      val tone = x.tone?.takeIf { it in setOf("ok", "warn", "error") } ?: if (i == now) "busy" else "wait"
      Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        StepMark(tone)
        CssText(w.tr(x.text) ?: "", Modifier.weight(1f), style = baseText().css(size, weight, if (tone == "wait") p.ink3 else p.ink2, lineHeight = 1.4f))
      }
    }
  }
}

/** A step's mark (style.css .relay-steps .mark): ✓, ! or ✕ in its tone, a turning ring, or a dot. */
@Composable
private fun StepMark(tone: String) {
  val p = LocalPalette.current
  when (tone) {
    "busy" -> {
      val clock = rememberSpinClock() // with Reduce Motion too
      val line = p.line2
      Canvas(Modifier.padding(start = 2.dp, end = 2.dp, top = 3.dp).size(14.dp)) {
        val sw = 2.dp.toPx()
        val inset = sw / 2
        val box = androidx.compose.ui.geometry.Size(size.width - sw, size.height - sw)
        drawArc(line, 0f, 360f, false, Offset(inset, inset), box, style = Stroke(sw))
        rotate(360f * cycle(clock.value, 0.8f)) { drawArc(RelayColors.a, -135f, 90f, false, Offset(inset, inset), box, style = Stroke(sw)) }
      }
    }
    "wait" -> Box(Modifier.padding(top = 1.dp).size(18.dp), contentAlignment = Alignment.Center) { Box(Modifier.size(6.dp).background(p.ink4, CircleShape)) }
    else -> {
      val (c, ink, mark) = when (tone) {
        "ok" -> Triple(p.mint, p.mintInk, "✓")
        "warn" -> Triple(p.amber, p.amberInk, "!")
        else -> Triple(p.rose, p.roseInk, "✕")
      }
      Box(Modifier.padding(top = 1.dp).size(18.dp).background(c.copy(alpha = 0.22f), CircleShape), contentAlignment = Alignment.Center) {
        CssText(mark, style = baseText().css(11f, 800, ink, lineHeight = 1f).copy(textAlign = TextAlign.Center))
      }
    }
  }
}

/** Relay certificate (#cert-group): why, whether it's trusted on this device, and Trust it or Remove. */
@Composable
fun ColumnScope.Cert(s: State) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val ok = s.caOk == true
  IconLabel(R.drawable.ic_lock, w.t("Relay certificate"), tint = p.relayInk)
  Hint(page("The relay can only fetch web pages, so Foxhole opens each site's encryption on this computer, with certificates from its own authority: made here, and never sent anywhere. Browsers and apps trust it once."))
  Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
    CssText(
      if (ok) w.t("Trusted on this {}", deviceWord()) else w.t("Not trusted yet: sites won't open through the relay"),
      Modifier.weight(1f), style = baseText().css(14f, 600, if (ok) p.mintPale else p.amberInk),
    )
    if (ok) Btn(w.t("Remove")) { Client.fire("untrustCa") } else Btn(w.t("Trust it"), primary = true, relay = true) { Client.fire("trustCa") }
  }
}

/**
 * Mozilla accounts (#accounts), in their card: each one's row, tapped to use it, its button to sign out; adding one,
 * in the bridge's orange with black words, and signing in another device, Firefox's curious fox beside them.
 */
@Composable
private fun ColumnScope.Accounts(s: State, nav: Nav, d: SettingsDraft) {
  val w = LocalWords.current
  val tv = LocalTv.current
  IconLabel(R.drawable.ic_user, w.t("Mozilla accounts"), tint = LocalPalette.current.by(Color(0xFFC7A8FF), Color(0xFF6A35E8)))
  Hint(w.t("The VPN uses the one in use, from now on too. Tap another to switch to it."))
  if (s.accounts.isEmpty()) Hint(plain(w.t("""<div class="hint">None yet.</div>""")))
  else Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    for (a in s.accounts) AccountRow(a, remove = {
      d.logout = a.id
      nav.show(DialogId.LOGOUT)
    }, purple = true) { Client.fire("useAccount", a.id) }
  }
  AcctFoot {
    // a TV waits for a sign-in from another device; else the choice
    Btn(w.t("Add account"), icon = R.drawable.ic_plus, primary = true, fill = BRIDGE_FILL, glow = BridgeOrange.a, ink = Color(0xFF15141A)) {
      nav.show(if (tv) DialogId.TV_WAIT else DialogId.ADD)
    }
    if (s.accounts.isNotEmpty()) Btn(w.t("Sign in a TV or phone"), icon = R.drawable.ic_tv) { nav.sendOpen(null) } // it sends an account's sign-in
  }
}

/**
 * Mozilla accounts' buttons, Firefox's curious fox beside them (style.css .acct-foot): the fox 200 wide, smaller (to
 * 120) as the buttons need room, at least as wide as the widest of them; the buttons side by side where they fit,
 * each grown alike, else one above the other. The fox stands on the card's foot, under the group's padding, and in
 * Persian at the start of the line, still looking in.
 */
@Composable
private fun AcctFoot(buttons: @Composable () -> Unit) {
  val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
  val fox: @Composable () -> Unit = {
    Image(painterResource(R.drawable.fox_curious), null, Modifier.graphicsLayer { if (rtl) scaleX = -1f })
  }
  Layout(listOf(buttons, fox), Modifier.fillMaxWidth()) { (bs, f), c ->
    val width = c.maxWidth
    val gap = 12.dp.roundToPx()
    val g = 10.dp.roundToPx()
    val mins = bs.map { it.maxIntrinsicWidth(Constraints.Infinity) }
    val foxW = (width - gap - (mins.maxOrNull() ?: 0)).coerceIn(120.dp.roundToPx(), 200.dp.roundToPx())
    val room = (width - gap - foxW).coerceAtLeast(0)
    val side = mins.sum() + g * (mins.size - 1).coerceAtLeast(0) <= room
    val extra = if (side && mins.isNotEmpty()) (room - mins.sum() - g * (mins.size - 1)) / mins.size else 0
    val placed = bs.mapIndexed { k, b -> b.measure(Constraints.fixedWidth(if (side) mins[k] + extra else room)) }
    val btnsH = if (side) placed.maxOfOrNull { it.height } ?: 0 else placed.sumOf { it.height } + g * (placed.size - 1).coerceAtLeast(0)
    val foxH = foxW * 20 / 43
    val sink = 18.dp.roundToPx()
    val fp = f.first().measure(Constraints.fixed(foxW, foxH))
    val height = maxOf(btnsH, foxH - sink)
    layout(width, height) {
      var x = 0
      var y = height - btnsH
      for (pl in placed) {
        pl.placeRelative(x, y)
        if (side) x += pl.width + g else y += pl.height + g
      }
      fp.placeRelative(width - foxW, height - foxH + sink)
    }
  }
}

/** Telegram's blue (style.css .tg-card), whichever the phase. */
private val TG = Color(0xFF2AABEE)

/** Foxhole's Telegram channel (index.html .tg-card): a card as the home screen's, Telegram's logo its tile. */
@Composable
private fun Channel() {
  val w = LocalWords.current
  val p = LocalPalette.current
  Card(
    { Image(painterResource(R.drawable.ic_telegram_logo), null, Modifier.size(40.dp).boxShadow(CircleShape, 10.dp, 24.dp, (-12).dp, TG)) },
    "Telegram",
    { Line("Fox Knocks", baseText().css(15f, 680)) },
    { Line(w.t("Foxhole's news and new versions"), baseText().css(12f, 400, p.ink3)) },
    Modifier.fillMaxWidth(), onClick = { Client.open("telegram") }, end = { Chevron() },
  )
}

/** About (.about): the fox, the version and whether there's a newer one, and the repo. */
@Composable
private fun About(s: State, nav: Nav) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val up = s.update
  val via = when (up?.via) {
    "vpn" -> w.t("through Firefox VPN")
    "bridge" -> w.t("through your bridge")
    "relay" -> w.t("through your relay")
    "direct" -> w.t("directly")
    else -> ""
  }
  val v = esc(up?.version)
  val page = w.t("""<span class="link" data-open="releases">download page</span>""")
  val text = when {
    up == null -> w.t("Firefox's free VPN for your whole system. Unofficial, not affiliated with Mozilla.")
    !up.auto -> w.t("""Version {} is out. <span class="link" id="get-update">Download it</span>""", v)
    up.ready -> w.t(
      """Version {} is downloaded{}. <span class="link" id="get-update">{}</span>""", v,
      if (up.error != null) w.t(", but couldn't be installed: {}", esc(up.error)) else "", if (up.error != null) w.t("Try again") else w.t("Install it"),
    )
    // nothing come yet, its way being tried (the button's "Starting download…")
    up.phase == "downloading" && up.waiting && (up.progress ?: 0) == 0 && via.isNotEmpty() -> w.t("Starting the download of version {} {}…", v, via)
    up.phase == "downloading" && via.isNotEmpty() -> w.t("Downloading version {} {} · {}%…", v, via, up.progress ?: 0)
    up.phase == "downloading" -> w.t("Downloading version {} · {}%…", v, up.progress ?: 0)
    up.phase == "installing" -> w.t("Installing version {}…", v)
    up.error != null && up.file != null -> w.t("""Couldn't update to {} by itself: {}. <span class="link" id="get-update">Install it yourself</span>""", v, esc(up.error))
    up.error != null -> w.t("""Couldn't update to {}: {}. <span class="link" id="get-update">Try again</span> or get it from the {}.""", v, esc(up.error), page)
    else -> w.t("""Version {} is out. <span class="link" id="get-update">Update now</span>""", v)
  }
  Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
    Image(
      painterResource(R.drawable.fox), null,
      // drop-shadow(0 6px 16px), the fox's shape's: a little inside its box
      Modifier.size(40.dp).dropShadow(CircleShape) {
        radius = 16.dp.toPx()
        spread = (-8).dp.toPx()
        offset = Offset(0f, 6.dp.toPx())
        color = Color(0x59FF7A1A)
      },
    )
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
      // <b>Foxhole <span>version</span></b>: the version, as .about span, small and grey; one Latin run, left to right
      // in Persian too
      CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Row {
          CssText("Foxhole ", Modifier.alignByBaseline(), style = baseText().css(14f, 700, p.ink))
          CssText(s.version, Modifier.alignByBaseline(), style = baseText().css(12.5f, 700, p.ink3))
        }
      }
      Rich(text, style = baseText().css(12.5f, 400, p.ink3)) { t ->
        when {
          t["id"] == "get-update" -> nav.update(up)
          t.open != null -> Client.open(t.open!!)
        }
      }
    }
    Btn("GitHub", icon = R.drawable.ic_github) { Client.open("repo") }
  }
}

/**
 * Buttons side by side, sharing the width (style.css .row-btns: wrapped, each flex 1): those that don't fit on a line
 * go to the next, each line's sharing it, none narrower than its words.
 */
@Composable
fun RowBtns(modifier: Modifier = Modifier, gap: Dp = 10.dp, content: @Composable () -> Unit) {
  Layout(content, modifier.fillMaxWidth()) { ms, c ->
    val g = gap.roundToPx()
    val width = c.maxWidth
    val mins = ms.map { it.maxIntrinsicWidth(c.maxHeight) }
    // the lines, as a wrapping flex row fills them
    val lines = ArrayList<MutableList<Int>>()
    var used = 0
    for (i in ms.indices) {
      if (lines.isEmpty() || used + g + mins[i] > width) {
        lines += mutableListOf(i)
        used = mins[i]
      } else {
        lines.last() += i
        used += g + mins[i]
      }
    }
    // each line's share (flex: 1, from 0): equal, but none under its words
    val placed = lines.map { line ->
      val room = width - g * (line.size - 1)
      var free = line.toMutableList()
      var left = room
      val widths = IntArray(ms.size)
      while (true) {
        val share = if (free.isEmpty()) 0 else left / free.size
        val under = free.filter { mins[it] > share }
        if (under.isEmpty()) {
          free.forEachIndexed { k, i -> widths[i] = share + if (k < left - share * free.size) 1 else 0 }
          break
        }
        for (i in under) {
          widths[i] = mins[i]
          left -= mins[i]
        }
        free = free.filterNot { it in under }.toMutableList()
      }
      line.map { i -> ms[i].measure(Constraints.fixedWidth(widths[i].coerceAtMost(width))) }
    }
    val height = placed.sumOf { l -> l.maxOf { it.height } } + g * (placed.size - 1).coerceAtLeast(0)
    layout(width, height) {
      var y = 0
      for (l in placed) {
        var x = 0
        for (pl in l) {
          pl.placeRelative(x, y)
          x += pl.width + g
        }
        y += l.maxOf { it.height } + g
      }
    }
  }
}
