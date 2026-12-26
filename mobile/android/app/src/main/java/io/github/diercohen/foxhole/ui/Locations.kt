package io.github.diercohen.foxhole.ui

import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.absolutePadding
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import io.github.diercohen.foxhole.R
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.Locale

// The Locations (index.html #sheet-locations; app.js renderList, rowHtml, reveal): a sheet the Location card opens,
// its search, the relay's row, the countries; and the relay's two dialogs, what it is (#relay-modal) and Mozilla
// blocked here (#blocked-modal).

/**
 * A row of the list: a location, or the relay not set up yet (`intro`: dimmed, and a tap says what it is); `here`:
 * whether its servers answer on this network (Model.kt Here).
 */
private data class Spot(val code: String, val name: String, val en: String, val locked: Boolean, val available: Boolean, val intro: Boolean = false, val here: Here? = null, val to: String? = null, val exit: Exit? = null)

/** The Locations sheet's content (style.css .locations: a phone's from the bottom, a TV's from the side, 420 wide). */
@Composable
fun ColumnScope.Locations(s: State, nav: Nav) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val screen = LocalScreen.current
  val q = nav.search.trim().lowercase()
  // Relay, where its switch is on (Settings → Relay's Manage), set up or not; none on a TV (its apps don't trust relay
  // mode's certificate: controller.js NO_RELAY)
  val relay = if (screen.tv) null
  else s.countries.firstOrNull { it.code == RELAY }?.let { Spot(it.code, it.name, it.en, it.locked, it.available) }
    ?: if (s.settings.relayOn) Spot(RELAY, w.t("Relay"), "Relay", locked = false, available = false, intro = true) else null
  // signed out (controller.js #guest): Fox Knocks Hub and Relay, and Firefox VPN's locations held back, an
  // invite to sign in for them; nothing to count, search or sort (style.css .locations.guest)
  val guest = s.guest != null
  val count = if (guest) 0 else s.countries.count { it.code != RELAY && it.code != FASTEST }
  // "Fastest here" first, then the relay after "Fox Knocks Hub" (app.js renderList: Firefox VPN's own ways first), then the countries
  val spots = s.countries.filter { it.code != RELAY }.map { Spot(it.code, it.name, it.en, it.locked, it.available, here = it.here, to = it.to, exit = it.exit) }
  val heads = spots.filter { it.code == FASTEST } + (if (relay != null) spots.filter { it.code == HUB } + relay else emptyList())
  val all = heads + spots.filter { it !in heads }
  val focus = LocalFocusManager.current
  val shown = all.filter { q.isEmpty() || it.name.lowercase().contains(q) || it.en.lowercase().contains(q) || it.code.lowercase() == q }
  // the line goes under the last of "Fastest here", "Fox Knocks Hub" and the relay (when they're at the top) shown, when countries follow
  val lastHead = shown.indexOfLast { it in heads }
  Column(
    Modifier.weight(1f).fillMaxWidth().windowInsetsPadding(WindowInsets.ime)
      .then(if (screen.phone) Modifier.padding(start = 8.dp, end = 8.dp, top = 18.dp, bottom = 10.dp) else Modifier.padding(start = 14.dp, end = 14.dp, top = 22.dp, bottom = 14.dp)),
  ) {
    // .loc-head: the title, the count at the end, the close button
    Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp), verticalAlignment = Alignment.CenterVertically) {
      CssText(w.t("Locations"), style = baseText().css(18f, 750, spacing = if (LocalType.current.rtl) 0f else -0.015f), maxLines = 1)
      if (count == 0) Spacer(Modifier.weight(1f))
      else {
        // once their servers are looked at (servercheck.ts), how many answer here (app.js locCount)
        val sv = s.servers
        val none = sv != null && sv.looked && !sv.checking && sv.ok == 0
        val said = when {
          sv?.checking == true -> when (sv.step) { // app.js lookDone
            "bridge" -> w.t("Trying with bridge {}/{}…", sv.done, sv.total)
            "hub" -> w.t("Fox Knocks Hub {}/{}…", sv.done, sv.total)
            else -> w.t("Checking {}/{}…", sv.done, sv.total)
          }
          sv?.looked == true -> when (sv.ok) {
            sv.of -> w.t("All {} work here", sv.of)
            0 -> w.t("None work here")
            else -> w.t("{} of {} work here", sv.ok, sv.of)
          }
          else -> w.t("{} countries", count)
        }
        // while it tries the user's bridge, how far it's got, its first number, in the bridge's orange (style.css #loc-count span)
        val done = if (sv?.checking == true && sv.step == "bridge") sv.done.toString() else null
        val line = buildAnnotatedString {
          append(said)
          val at = if (done != null) said.indexOf(done) else -1
          if (done != null && at >= 0) addStyle(SpanStyle(color = BridgeText), at, at + done.length)
        }
        // the room left by the buttons after it, which keep their size; where that's little, a look's count keeps its
        // numbers, at its end, and loses its start
        val cut = if (sv?.checking == true) TextOverflow.StartEllipsis else TextOverflow.Ellipsis
        Box(Modifier.weight(1f).padding(start = 10.dp), contentAlignment = Alignment.CenterEnd) {
          CssText(line, style = baseText().css(12f, color = if (none) BlockedText else p.ink3), overflow = cut, maxLines = 1)
        }
        Spacer(Modifier.width(6.dp)) // .loc-here's gap, then .loc-head's
        CheckBtn(sv?.checking == true)
        Spacer(Modifier.width(10.dp))
      }
      IconBtn(R.drawable.ic_close, w.t("Close")) { nav.close() }
    }
    if (!guest) Search(nav)
    val list = rememberLazyListState()
    if (!guest) SortSeg(s, list)
    Reveal(s, shown, list)
    LazyColumn(
      Modifier.weight(1f).fillMaxWidth().fades().focusProperties { canFocus = false },
      state = list,
      contentPadding = PaddingValues(start = 4.dp, end = 4.dp, top = 6.dp, bottom = 10.dp),
    ) {
      val connect = { c: Spot ->
        focus.clearFocus() // the search's keyboard doesn't come back over what's next
        if (c.intro) nav.show(DialogId.RELAY_INTRO) // none set up: what Relay is, then its setup (the window's #relay-modal)
        else {
          nav.close() // the orb behind it shows the connecting
          Client.fire("connect", c.code)
        }
      }
      when {
        guest -> {
          // Fox Knocks Hub (the hub's proxies through the user's bridge: controller.js #guestHub; without one, a pick says
          // it needs one), then Relay
          val hub = spots.firstOrNull { it.code == HUB }
          if (hub != null) item(key = HUB) { LocRow(hub, s, nav) { connect(hub) } }
          if (relay != null) item(key = RELAY) { LocRow(relay, s, nav) { connect(relay) } }
          item(key = "invite") { GuestInvite(s, nav) }
        }
        // Mozilla's list blocked here: a bridge, while there's none. The relay still goes: it's for emergencies
        s.listError != null -> {
          if (s.listBlocked && !bridgeKept(s)) item { BridgeInvite(w.t("Mozilla's blocked here"), nav) }
          if (relay != null) item { LocRow(relay, s, nav) { connect(relay) } }
          item { Empty(w.t("{}<div class=\"empty\"><b>Couldn't load the locations</b>{}<br><button class=\"btn\" data-act=\"reloadList\">{}Try again</button></div>", "", esc(s.listError), ""), retry = true) }
        }
        s.countries.isEmpty() -> items(7) { Skeleton() }
        shown.isEmpty() -> item { Empty(w.t("<div class=\"empty\"><b>No country matches “{}”</b>Try a name like Germany, or a code like DE.</div>", esc(nav.search.trim())), retry = false) }
        else -> {
          itemsIndexed(shown, key = { _, c -> c.code }) { i, c ->
            if (c.code == FASTEST) FastestRow(c, s) { connect(c) } else LocRow(c, s, nav) { connect(c) }
            if (i == lastHead && shown.size > i + 1) {
              Sep()
              // few of them, or none, answer here, and no bridge is kept: one carries Firefox VPN to the rest
              blockedHere(s)?.let { none -> BridgeInvite(if (none) w.t("All locations are blocked here") else w.t("Most locations are blocked here"), nav) }
            }
          }
        }
      }
    }
    if (!guest) Tip()
  }
}

/** The list fades out over its top 10 and bottom 18 (style.css .list's mask). */
private fun Modifier.fades(): Modifier = graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }.drawWithContent {
  drawContent()
  val h = size.height
  if (h <= 0f) return@drawWithContent
  val top = (10.dp.toPx() / h).coerceAtMost(0.5f)
  val bottom = (1f - 18.dp.toPx() / h).coerceAtLeast(0.5f)
  drawRect(
    Brush.verticalGradient(0f to Color.Transparent, top to Color.Black, bottom to Color.Black, 1f to Color.Transparent),
    blendMode = BlendMode.DstIn,
  )
}

/**
 * The search (style.css .search): a field with its icon at the start. On a TV it's no field till OK, as the window's
 * is read-only till then (app.js typing): a field holds the keyboard's connection, and through it the keyboard takes
 * the remote's arrows, shown or not, so the remote would be stuck in it. OK puts the field in its place and the
 * keyboard up; once the keyboard's gone, or the field's left, it's back to what the remote moves through.
 */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
/** The search (style.css .search): what's typed stays as the sheet closes, as the window's field does. */
@Composable
private fun Search(nav: Nav) {
  val w = LocalWords.current
  val keyboard = LocalSoftwareKeyboardController.current
  Box(Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, top = 14.dp, bottom = 8.dp)) {
    TextBox(nav.search, { nav.search = it }, w.t("Search countries"), Modifier.fillMaxWidth(), icon = R.drawable.ic_search, ime = ImeAction.Search, onAction = { keyboard?.hide() })
  }
}

/**
 * Brings the country being connected to (then the one connected) into view (app.js reveal): at once as the sheet
 * opens, then smoothly, if it's under the list's faded edges.
 */
@Composable
private fun Reveal(s: State, shown: List<Spot>, list: LazyListState) {
  val code = s.connecting ?: s.active
  val first = remember { booleanArrayOf(true) }
  val d = LocalDensity.current.density
  val ready = s.countries.isNotEmpty() && s.listError == null
  LaunchedEffect(code, ready) {
    if (code == null || !ready) return@LaunchedEffect
    val at = shown.indexOfFirst { it.code == code }
    if (at < 0) return@LaunchedEffect
    delay(16) // laid out
    val info = list.layoutInfo
    val item = info.visibleItemsInfo.firstOrNull { it.index == at }
    val inView = item != null && item.offset >= info.viewportStartOffset + 10 * d && item.offset + item.size <= info.viewportEndOffset - 18 * d
    if (inView) return@LaunchedEffect
    val size = item?.size ?: info.visibleItemsInfo.firstOrNull()?.size ?: 0
    val by = -((info.viewportEndOffset - info.viewportStartOffset - size) / 2).toFloat()
    if (first[0]) {
      list.scrollToItem(at)
      list.scrollBy(by)
    } else {
      list.animateScrollToItem(at)
      list.animateScrollBy(by)
    }
    first[0] = false
  }
  LaunchedEffect(Unit) { delay(400); first[0] = false }
}

/**
 * A location's row (style.css .row): its flag, its name and code, its badges and the dot at its end; the one connected
 * lit in the phase's colors with a bar at its start, one being connected to with a spinner, one without servers dimmed.
 */
@Composable
private fun LocRow(c: Spot, s: State, nav: Nav, onClick: () -> Unit) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
  val active = c.code == s.active
  val connecting = c.code == s.connecting
  val off = !c.available && !c.locked
  val relay = c.code == RELAY
  val here = if (relay) null else c.here
  val blocked = here?.blocked == true && !active // its server doesn't answer on this network: dimmed, still there to try
  val shape = RoundedCornerShape(16.dp)
  val label = when {
    active -> w.t("Connected")
    c.intro -> w.t("What's Relay? Set it up")
    relay -> w.t("Browse through your own relay")
    blocked -> w.t("{} is blocked on this network · try it anyway", c.name)
    here?.ok == true && here.ms > 0 -> w.t("Connect to {} · it answers here in {} ms", c.name, here.ms)
    else -> w.t("Connect to {}", c.name)
  }
  Box(Modifier.padding(bottom = 3.dp).fillMaxWidth().graphicsLayer { alpha = if (off) 0.42f else if (blocked) 0.5f else 1f }) {
    Row(
      Modifier.fillMaxWidth().tap(16.dp, pressed = 0.985f, label = label, onClick = onClick)
        .then(
          if (active) Modifier.boxShadow(shape, 14.dp, 34.dp, (-18).dp, p.a1)
            .background(linear(if (rtl) 270f else 90f, mix(p.a1, 0.17f), Color.White.copy(alpha = 0.025f)), shape)
            .insetShadow(shape, 0.dp, 0.dp, 1.dp, mix(p.a1, 0.4f))
          else Modifier,
        )
        // the window's height (its name's and code's lines, 14 × 1.45 + 1 + 11 × 1.45, and 9 above and below): Compose
        // rounds each line up to a pixel, and the rows would come out taller, a little more each
        .height(55.25.dp)
        .absolutePadding(left = 10.dp, right = 12.dp),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
      Flag(c.code, 36.dp, active = active)
      Column(Modifier.weight(1f)) {
        CssText(c.name, style = baseText().css(14f, 640), maxLines = 1, overflow = TextOverflow.Ellipsis)
        Row(Modifier.padding(top = 1.dp), verticalAlignment = Alignment.CenterVertically) {
          // "Fox Knocks Hub", once where it comes out is known: that, its flag in it (hubLine), words and not a code
          val words = c.code == HUB && c.exit != null
          val line = when {
            c.intro -> AnnotatedString(w.t("Not set up yet"))
            relay -> AnnotatedString(w.t("via Google · EMERGENCY USE"))
            else -> codeLine(if (c.code == HUB) hubLine(c.exit, w) else c.code, here, blocked, w, p.ink3, p.ink4)
          }
          val lineStyle = baseText().css(11f, color = p.ink3, spacing = if (LocalType.current.rtl || words) (if (words && !LocalType.current.rtl) 0.02f else 0f) else 0.08f)
          if (c.code == HUB && c.exit != null) FlagText(line, lineStyle, Modifier.weight(1f, fill = false))
          else CssText(line, Modifier.weight(1f, fill = false), style = lineStyle, maxLines = 1, overflow = TextOverflow.Ellipsis)
          // only through the user's bridge (servercheck.ts `bridge`): its tag, a tap on it says why
          if (here?.ok == true && here.bridge) BridgeTag(hub = here.hub, guest = s.guest != null)
        }
      }
      // its badges: a location's, or Relay's purple "relay" (app.js relayRow)
      Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
        for ((kind, text) in tiers(w, c)) Tier(text, kind)
      }
      Box(Modifier.width(14.dp), contentAlignment = Alignment.Center) { StateDot(active, connecting) }
    }
    // the bar at its start (.row.active::before)
    if (active) BarAtStart(RoundedCornerShape(3.dp))
  }
}

/** Soft red: a location blocked here, and none answering (style.css .here.no, #loc-count.none). */
/** What says a location is blocked here: its row, the Locations' head, the home screen's Location card (Home.kt). */
internal val BlockedText = Color(0xFFFF8A99)
internal val BridgeText = Color(0xFFF38020) // Cloudflare's orange, as the window's tag (style.css .bridge-tag): a location that answers only through the user's bridge

/**
 * A country's code, then how quickly it answers here, or that it doesn't, or that it's being looked at (app.js rowHtml's
 * .here): after a dot, without the code's wide letter spacing.
 */
private fun codeLine(code: String, here: Here?, blocked: Boolean, w: Words, ink3: Color, ink4: Color): AnnotatedString = buildAnnotatedString {
  append(code)
  val (said, color) = when {
    here?.ok == true && here.ms > 0 -> w.t("{} ms", here.ms) to ink3
    blocked -> w.t("blocked here") to BlockedText
    here?.checking == true -> w.t("checking…") to ink4
    else -> return@buildAnnotatedString
  }
  // isolated (FSI … PDI, as style.css .here's unicode-bidi): "NL · 124 ms" in a right-to-left line too, not "124 · NL ms"
  append("\u2068")
  withStyle(SpanStyle(color = ink4, letterSpacing = 0.em)) { append(" · ") }
  withStyle(SpanStyle(color = color, letterSpacing = 0.02.em)) { append(said) }
  append("\u2069") // only through the user's bridge: its tag after it (Ways.kt BridgeTag)
}

/**
 * Where "Fox Knocks Hub" came out (Model.kt Exit), as `where` has a location: its flag, where there's one, then its
 * name in this language (Java's, where Foxhole and the core have none: Android's Node has no ICU to name it).
 */
internal fun exitPlace(e: Exit, w: Words): String {
  val named = w.country(e.code, e.en)
  val name = if (named != e.code) named else Locale("", e.code).getDisplayCountry(Locale(w.lang)).ifBlank { e.code }
  return (if (FLAGS.containsKey(e.code)) "$FLAG_MARK${e.code}$FLAG_MARK" else "") + name
}

/**
 * "Fox Knocks Hub"'s line (app.js hubLine; its row and the Location card): it has no country of its own, so where it
 * comes out, "for now!", while it's connected; else that it has none, and where it came out last time, where that's known.
 */
internal fun hubLine(e: Exit?, w: Words): String = when {
  e == null -> w.t("No fixed country")
  e.now -> w.t("{} · for now!", exitPlace(e, w))
  else -> w.t("{} · last time {}", w.t("No fixed country"), exitPlace(e, w))
}

/** The minute now, drawn again as it changes: what says how long ago a look was. */
@Composable
internal fun rememberMinute(): Long {
  val minute by androidx.compose.runtime.produceState(System.currentTimeMillis() / 60_000) {
    while (true) {
      delay(10_000)
      value = System.currentTimeMillis() / 60_000
    }
  }
  return minute
}

/** How long ago a look ended (`at`, ms since 1970), in words: nothing under a minute (app.js ago). */
internal fun ago(at: Long?, w: Words): String? {
  val min = if (at == null) 0L else (System.currentTimeMillis() - at) / 60_000
  return when {
    min < 1 -> null
    min < 60 -> w.t("{} min ago", min)
    else -> w.t("{} h ago", min / 60)
  }
}

/**
 * What the home screen's Location card says while the locations are updating (app.js locUpdating): their list loading,
 * or a look at which of them answer here under way, and how far it's got ("Fox Knocks Hub"'s step without: it counts
 * addresses, not locations); else null. Not signed out, as their head.
 */
internal fun locUpdating(s: State, w: Words): String? {
  val sv = s.servers
  return when {
    s.guest != null -> null
    s.countries.none { it.code != RELAY } -> if (s.listError != null) null else w.t("Updating locations…")
    sv?.checking == true -> if (sv.step == "hub") w.t("Updating locations…") else w.t("Updating locations {}/{}…", sv.done, sv.total)
    else -> null
  }
}

/**
 * "Fastest here"'s line (app.js fastestLine; its row and the Location card): where it goes now, how quickly that answers
 * and when that was heard; or that it's looking, or that none answers.
 */
internal fun fastestLine(c: Country?, s: State, w: Words): String {
  val to = s.country(c?.to)
  if (to == null) return when {
    c?.here?.checking == true -> w.t("checking…")
    c?.here?.blocked == true -> w.t("None work here")
    else -> w.t("The quickest location here")
  }
  val h = c?.here
  val ms = if (h?.ok == true && h.ms > 0) " · " + w.t("{} ms", h.ms) else ""
  val age = ago(s.servers?.at, w)?.let { " · $it" } ?: ""
  // its flag (where: FlagText draws it), and isolated (FSI … PDI): "Netherlands · 124 ms" in a right-to-left line too
  return "${where(to)}\u2068$ms$age\u2069"
}

/** "Fastest here"'s row (app.js fastestRow): lit while it's what's connected, its line where it goes. */
@Composable
private fun FastestRow(c: Spot, s: State, onClick: () -> Unit) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
  rememberMinute()
  val picked = s.selected == FASTEST
  val active = picked && s.active != null
  val connecting = picked && s.busy && s.connecting != null
  val to = s.country(c.to)
  val shape = RoundedCornerShape(16.dp)
  val label = when {
    active -> w.t("Connected")
    to != null -> w.t("Connect to the quickest location here, now {}", to.name)
    else -> w.t("Connect to the quickest location here")
  }
  Box(Modifier.padding(bottom = 3.dp).fillMaxWidth()) {
    Row(
      Modifier.fillMaxWidth().tap(16.dp, pressed = 0.985f, label = label, onClick = onClick)
        .then(
          if (active) Modifier.boxShadow(shape, 14.dp, 34.dp, (-18).dp, p.a1)
            .background(linear(if (rtl) 270f else 90f, mix(p.a1, 0.17f), Color.White.copy(alpha = 0.025f)), shape)
            .insetShadow(shape, 0.dp, 0.dp, 1.dp, mix(p.a1, 0.4f))
          else Modifier,
        )
        .height(55.25.dp)
        .absolutePadding(left = 10.dp, right = 12.dp),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
      Flag(FASTEST, 36.dp, active = active)
      Column(Modifier.weight(1f)) {
        CssText(c.name, style = baseText().css(14f, 640), maxLines = 1, overflow = TextOverflow.Ellipsis)
        FlagText(
          fastestLine(s.country(FASTEST), s, w),
          baseText().css(11f, color = if (c.here?.blocked == true) BlockedText else p.ink3, spacing = 0.02f), Modifier.padding(top = 1.dp),
        )
      }
      Box(Modifier.width(14.dp), contentAlignment = Alignment.Center) { StateDot(active, connecting) }
    }
    if (active) BarAtStart(RoundedCornerShape(3.dp))
  }
}

/** How the list's sorted (index.html #loc-sort): the core sends it in that order (controller.js setSort). */
private val SORTS = listOf("free", "name", "speed")

/** The sort's switch under the search, as wide as it; a pick shows the list from its top, where the sort puts what's asked for. */
@Composable
private fun SortSeg(s: State, list: LazyListState) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val scope = rememberCoroutineScope()
  Seg(
    listOf(null to w.t("Free first"), null to w.t("A–Z"), null to w.t("Fastest")), SORTS.indexOf(s.settings.sort).coerceAtLeast(0),
    {
      Client.fire("setSort", SORTS[it])
      scope.launch { list.animateScrollToItem(0) }
    },
    Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, bottom = 6.dp),
    padX = 8.dp, padY = 6.dp, size = 12f, fill = true,
    thumb = linear(135f, p.mint, p.sky), thumbGlow = p.mint, pickedInk = Color(0xFF08100D), glowY = 6.dp, glowBlur = 18.dp,
  )
}

/**
 * The look's button beside the count (index.html #loc-check), styled as the close button beside it (IconBtn): which
 * locations answer here, looked at again from the start (controller.js checkServersAgain), a look under way stopped and
 * what was heard put away; its icon turns while it looks, the Update button's wave running through it (style.css .wave).
 */
@Composable
private fun CheckBtn(checking: Boolean) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val phone = LocalScreen.current.phone
  val radius = if (phone) 13.dp else 14.dp
  val shape = RoundedCornerShape(radius)
  val clock = rememberSpinClock(on = checking) // turning while it checks, with Reduce Motion too
  val shown by animateFloatAsState(if (checking) 1f else 0f, tween(500), label = "wave") // .wave's opacity, 0.5 s
  Box(
    Modifier.size(if (phone) 38.dp else 40.dp).tap(radius, label = w.t("Check which locations work on this network")) { Client.fire("checkServersAgain") }
      .background(Color.White.copy(alpha = 0.045f), shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, p.line),
    contentAlignment = Alignment.Center,
  ) {
    if (shown > 0f) Box(Modifier.matchParentSize().clip(shape).drawBehind { wave(clock.value, shown) })
    Ico(R.drawable.ic_refresh, Modifier.graphicsLayer { if (checking) rotationZ = 360f * cycle(clock.value, 1f) }, tint = p.ink2)
  }
}

/**
 * The Update button's wave (style.css .pill.update .wave), in what it's clipped to: two white crests along a 48-wide
 * tile, each at its own pace (2.4 s, and the other way 1.5 s), rising and falling (over 2.8 s and 2.2 s), the one
 * further down less faint. With Reduce Motion they stand, and glow (wave-still). `shown`: its fade in and out.
 */
internal fun DrawScope.wave(t: Float, shown: Float) {
  val still = Motion.still
  val u = 1.dp.toPx() // the tile's units (its SVG's px)
  val tile = 48 * u
  val glow = if (still) 0.45f + 0.55f * cycle(t, 1.4f, alternate = true) { EaseInOut.transform(it) } else 1f
  /** One crest: its curve's middle `top` of the way down (moved by `swell`), the tile `along` its width to the left. */
  fun crest(top: Float, alpha: Float, along: Float, swell: Float) {
    val y = size.height * top + swell * u
    var x = -along * tile
    val path = Path().apply {
      moveTo(x, y + 6 * u)
      while (x < size.width) { // M0 6 Q12-2 24 6 T48 6, tile after tile
        quadraticTo(x + 12 * u, y - 2 * u, x + 24 * u, y + 6 * u)
        quadraticTo(x + 36 * u, y + 14 * u, x + 48 * u, y + 6 * u)
        x += tile
      }
      lineTo(x, size.height)
      lineTo(-along * tile, size.height)
      close()
    }
    drawPath(path, Color.White.copy(alpha = alpha * shown * glow))
  }
  val ease = { f: Float -> EaseInOut.transform(f) }
  // ::before: 34% down, 0.13; ::after: 52% down, 0.2, its wave the other way and its swell from the other end
  crest(0.34f, 0.13f, if (still) 0f else cycle(t, 2.4f), if (still) 0f else -2 + 5 * cycle(t, 2.8f, alternate = true, ease = ease))
  crest(0.52f, 0.2f, if (still) 0f else 1f - cycle(t, 1.5f), if (still) 0f else 3 - 5 * cycle(t, 2.2f, alternate = true, ease = ease))
}

/** .row.active::before: 3 wide, from 22% to 78% of the row's height, the phase's colors downward, glowing. */
@Composable
private fun androidx.compose.foundation.layout.BoxScope.BarAtStart(shape: RoundedCornerShape) {
  val p = LocalPalette.current
  Layout(
    content = { Box(Modifier.boxShadow(shape, 0.dp, 12.dp, 0.dp, p.a1).background(linear(180f, p.a1, p.a2), shape)) },
    modifier = Modifier.matchParentSize().padding(bottom = 3.dp),
  ) { m, c ->
    val h = c.maxHeight
    val top = (h * 0.22f).toInt()
    val bar = m[0].measure(Constraints.fixed(3.dp.roundToPx(), h - 2 * top))
    layout(c.maxWidth, h) { bar.placeRelative(0, top) }
  }
}

/** The row's badges (app.js rowHtml's tiers), their words as the language has them. */
private fun tiers(w: Words, c: Spot): List<Pair<TierKind, String>> {
  val html = when {
    c.code == RELAY -> w.t("<span class=\"tier relay\">relay</span>")
    !c.available && !c.locked -> w.t("<span class=\"tier none\">no servers</span>")
    c.locked -> w.t("<span class=\"tier paid\">paid</span><span class=\"tier free\">free</span>")
    else -> w.t("<span class=\"tier free\">free</span>")
  }
  return parseHtml(html).filterIsInstance<El>().map { e ->
    val kind = when {
      e.has("relay") -> TierKind.RELAY
      e.has("none") -> TierKind.NONE
      e.has("paid") -> TierKind.PAID
      else -> TierKind.FREE
    }
    kind to plain(e.inner)
  }
}

/** The dot at a row's end (.state-dot): grey; the one connected's lit and pulsing; one being connected to, a spinner. */
@Composable
private fun StateDot(active: Boolean, connecting: Boolean) {
  val p = LocalPalette.current
  val clock = LocalClock.current
  when {
    connecting -> Spinner(14.dp, p.a1, mix(p.a1, 0.25f))
    active -> Box(
      Modifier.size(9.dp).drawBehind {
        // pulse: 0 0 0 4px of the phase's color at 22%, and a 14px glow; at the half, 7px at 8%, and 20px
        val f = cycle(clock.value, 1.1f, alternate = true) { EaseInOut.transform(it) }
        val r = size.minDimension / 2
        val glow = (14f + 6f * f).dp.toPx()
        drawCircle(Brush.radialGradient(0f to mix(p.a1, 0.3f), 1f to Color.Transparent, center = center, radius = r + glow), r + glow)
        drawCircle(mix(p.a1, 0.22f - 0.14f * f), r + (4f + 3f * f).dp.toPx())
        drawCircle(p.a1, r)
      },
    )
    else -> Box(Modifier.size(9.dp).background(Color.White.copy(alpha = 0.12f), CircleShape))
  }
}

/**
 * The line between the relay and the countries (.list .sep): violet, faded at its ends. Its 8 above takes in the row's
 * 3 under it (CSS's margins collapse).
 */
@Composable
private fun Sep() {
  val c = Color(0x52C996FF)
  Box(
    Modifier.padding(start = 14.dp, end = 14.dp, top = 5.dp, bottom = 10.dp).fillMaxWidth().height(1.dp)
      .background(linear(90f, Stop(Color.Transparent), Stop(c, 0.22f), Stop(c, 0.78f), Stop(Color.Transparent))),
  )
}

/** A row while the list loads (.row.skeleton): a grey flag, and a bar of shimmer for the name (.skel). */
@Composable
private fun Skeleton() {
  val clock = LocalClock.current
  Row(
    Modifier.padding(bottom = 3.dp).fillMaxWidth().height(55.25.dp).absolutePadding(left = 10.dp, right = 12.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    Box(Modifier.size(36.dp).background(Color.White.copy(alpha = 0.06f), CircleShape))
    val shape = RoundedCornerShape(6.dp)
    Box(
      Modifier.width(119.dp).height(13.3.dp).drawWithContent {
        // shimmer: a band 200% wide, sliding left a whole width in 1.3s
        val t = cycle(clock.value, 1.3f)
        val wd = size.width
        val x0 = -2f * wd * t
        val dim = Color.White.copy(alpha = 0.05f)
        val lit = Color.White.copy(alpha = 0.16f)
        val brush = Brush.horizontalGradient(
          0f to dim, 0.5f to lit, 1f to dim,
          startX = x0, endX = x0 + 2f * wd, tileMode = androidx.compose.ui.graphics.TileMode.Repeated,
        )
        drawRoundRect(brush, cornerRadius = androidx.compose.ui.geometry.CornerRadius(6.dp.toPx()))
      },
    )
  }
}

/**
 * Firefox VPN's locations blocked on this network, as the last look heard (app.js blockedHere): true, all of them; false,
 * more than half; null, fewer, or not known, or with a bridge kept, which carries to them where it can.
 */
internal fun blockedHere(s: State): Boolean? {
  val sv = s.servers ?: return null
  if (!sv.looked || sv.checking || sv.of == 0 || bridgeKept(s) || s.guest != null) return null
  return if (sv.ok == 0) true else if (sv.ok * 2 < sv.of) false else null
}

/** The user's own Cloudflare bridge, offered over the locations this network blocks (app.js bridgeInvite, .bridge-invite): `title`, why. */
@Composable
private fun BridgeInvite(title: String, nav: Nav) {
  val p = LocalPalette.current
  val w = LocalWords.current
  val shape = RoundedCornerShape(18.dp)
  Row(
    Modifier.padding(start = 4.dp, end = 4.dp, top = 2.dp, bottom = 10.dp).fillMaxWidth()
      .background(linear(135f, Color(0x29F38020), Color(0x14FAAE40)), shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, Color(0x47FAAE40))
      .padding(start = 14.dp, end = 12.dp, top = 12.dp, bottom = 12.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
      CssText(title, style = baseText().css(13.5f, 700))
      CssText(w.t("Your own free Cloudflare bridge gets you through."), style = baseText().css(12.5f, 400, p.ink2, lineHeight = 1.45f))
    }
    Btn(w.t("Set up a bridge"), primary = true, fill = BRIDGE_FILL, glow = BridgeOrange.a, size = 12.5f, height = 38.dp, padX = 13.dp) {
      if (nav.tv) nav.close() // a phone's setup opens over the Locations, back there as it closes
      goSetUp(nav, "bridge")
    }
  }
}

/** No locations to show (.empty): what's wrong in bold, then why; Try again under a load that failed. */
@Composable
private fun Empty(html: String, retry: Boolean) {
  val p = LocalPalette.current
  val w = LocalWords.current
  val div = parseHtml(html).filterIsInstance<El>().firstOrNull { it.has("empty") } ?: return
  val head = div.elements.firstOrNull { it.tag == "b" }
  val button = div.elements.firstOrNull { it.tag == "button" }
  val rest = div.kids.filter { it !== head && it !== button && !(it is El && it.tag == "br") }.joinToString("") { it.html() }
  Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 30.dp), horizontalAlignment = Alignment.CenterHorizontally) {
    if (head != null) CssText(plain(head.inner), Modifier.padding(bottom = 4.dp), style = baseText().css(14f, 700, p.ink2).copy(textAlign = TextAlign.Center))
    CssText(plain(rest).trim(), style = baseText().css(14f, color = p.ink3).copy(textAlign = TextAlign.Center))
    if (retry) Btn(plain(button?.inner ?: w.t("Try again")).trim(), Modifier.padding(top = 14.dp), icon = R.drawable.ic_refresh) { Client.fire("reloadList") }
  }
}

/** The tip under the list (.tip): a twinkling spark, and why to pick a paid location; a short screen's is smaller. */
@Composable
private fun Tip() {
  val p = LocalPalette.current
  val w = LocalWords.current
  val clock = LocalClock.current
  val short = LocalScreen.current.short && !LocalScreen.current.phone
  val shape = RoundedCornerShape(18.dp)
  val html = w.t("Claude, ChatGPT, Gemini, Netflix, YouTube Music, Spotify and banks often block shared VPN IPs: pick a <b>paid</b> location for them. Foxhole made the paid servers <em>free</em> for you.")
  val em = if (p.unentitled) Color(0xFFFF8A99) else MintText
  val text = remember(html, p.ink2, em) { tipText(html, p.ink2, em) }
  Row(
    Modifier.padding(start = 4.dp, end = 4.dp, top = 6.dp).fillMaxWidth()
      .background(linear(135f, Color(0x1AFF7A1A), Color(0x0FFF3D6E)), shape)
      .insetShadow(shape, 0.dp, 0.dp, 1.dp, Color(0x29FF8C50))
      .padding(horizontal = if (short) 12.dp else 14.dp, vertical = if (short) 11.dp else 13.dp),
    horizontalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    Ico(
      R.drawable.ic_spark,
      Modifier.padding(top = 1.dp).graphicsLayer {
        // twinkle: at the half, dimmer, smaller and turned
        val f = cycle(clock.value, 1.5f, alternate = true) { EaseInOut.transform(it) }
        alpha = 1f - 0.45f * f
        scaleX = 1f - 0.12f * f
        scaleY = scaleX
        rotationZ = 12f * f
      },
      tint = Color(0xFFFFB37A),
    )
    CssText(text, Modifier.weight(1f), style = baseText().css(if (short) 11.5f else 12f, color = p.ink3, lineHeight = 1.5f))
  }
}

/** The tip's words: <b> in the brighter ink, <em> upright in mint (.tip b, .tip em). */
private fun tipText(html: String, b: Color, em: Color): AnnotatedString = buildAnnotatedString {
  for (n in parseHtml(html)) when {
    n is El && n.tag == "b" -> withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = b)) { append(plain(n.inner)) }
    n is El && n.tag == "em" -> withStyle(SpanStyle(fontWeight = FontWeight(650), color = em)) { append(plain(n.inner)) }
    else -> append(plain(n.html()))
  }
}
