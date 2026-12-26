package io.github.diercohen.foxhole.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.BitmapFactory
import android.util.Base64
import androidx.activity.compose.LocalActivity
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import io.github.diercohen.foxhole.R
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.security.SecureRandom

// The bridge's and Relay's setup step by step, on a phone (the window's #wizard, app.js openWizard; a TV has none: it
// gets them from a phone or computer). The steps and the code are the core's (controller.js bridgeSetup, relaySetup),
// with a phone's own words for what's tapped there. The site is in the browser, so the setup is made to be left and
// come back to: where it is, its key and what's typed are kept (SetupDraft), and while the browser's up, a small window
// over it says what to tap next (Floating.kt).

/** A setup's content (controller.js bridgeSetup, relaySetup): its steps, its code (kind and text, the key's place marked), the first step's box to tick. */
class SetupGuide(val steps: List<HowToStep>, val tokens: List<Pair<String, String>>, val placeholder: String, val limits: Triple<String, String, String>?) {
  /** The code, with `key` in it: what's copied. */
  fun code(key: String) = tokens.joinToString("") { it.second }.replace(placeholder, key)

  companion object {
    fun of(o: JSONObject): SetupGuide {
      fun strings(a: JSONArray) = List(a.length()) { a.getString(it) }
      return SetupGuide(
        o.getJSONArray("steps").map { HowToStep(it.getString("title"), it.getString("short"), strings(it.getJSONArray("lines")), strings(it.getJSONArray("shots"))) },
        o.getJSONArray("tokens").let { a -> List(a.length()) { i -> a.getJSONArray(i).let { t -> t.getString(0) to t.getString(1) } } },
        o.getString("placeholder"),
        o.obj("limits")?.let { Triple(it.getString("title"), it.getString("text"), it.getString("check")) },
      )
    }
  }
}

/** A strong random key: 32 URL-safe characters, as relaysetup.ts newAuthKey(), bridge.ts newBridgeKey(). */
private fun newKey(): String = Base64.encodeToString(ByteArray(24).also { SecureRandom().nextBytes(it) }, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)

/** How long after it was last touched a setup left open comes back by itself, Android having closed Foxhole behind the browser. */
private const val COMES_BACK_MS = 2 * 3600_000L

/** A setup as it goes: where it is, and what's kept of it (SharedPreferences "setup") till a bridge or relay is. */
@Stable
class SetupDraft {
  /** Whose setup it is: "bridge" or "relay". */
  var kind by mutableStateOf("bridge")
    private set
  val bridge get() = kind != "relay"

  private val guides = mutableStateMapOf<String, SetupGuide>()

  /** Its steps and code; null till the core gives them. */
  var guide: SetupGuide?
    get() = guides[kind]
    set(g) {
      if (g == null) return
      guides[kind] = g
      step = step.coerceIn(g.steps.indices)
      line = line.coerceIn(g.steps[step].lines.indices)
    }

  var step by mutableIntStateOf(0)
    private set

  /** The step's line it's at: the one its picture shows, in a step with a picture a line; the one the small window says. */
  var line by mutableIntStateOf(0)
    private set

  /** The key in the code, the bridge's or the relay's once it's made: it stays, so what's deployed with it still fits. */
  var key by mutableStateOf("")

  /** What's pasted in the last step: the Worker's address, or the Deployment ID. */
  var typed by mutableStateOf("")

  /** The first step's box is ticked (the relay's: SetupGuide.limits). */
  var understood by mutableStateOf(false)

  /** The site's been opened; the code's been copied: the button that does it isn't the one to press next any more. */
  var went by mutableStateOf(false)
  var copied by mutableStateOf(false)

  /** Counts the copies: each lights its button for a moment. */
  var copies by mutableIntStateOf(0)

  /** The relay's: in place of one whose script's older (app.js wz.update). */
  var update by mutableStateOf(false)

  /** Opened where it was left, some time ago: it says so, and offers to start over. */
  var resumed by mutableStateOf(false)

  var busy by mutableStateOf(false)
  var note by mutableStateOf<String?>(null)
  var shakes by mutableIntStateOf(0)

  /** The bridge just kept, its Worker's name: the setup's done. */
  var kept by mutableStateOf<String?>(null)

  /** The relay's kept, its test under way or failed: "Back to the setup" comes back here, another opening starts anew. */
  private var tried = false

  /** The step with the code, and the one with what's pasted. */
  val codeStep get() = if (bridge) 2 else 1
  val last get() = guide?.let { step == it.steps.lastIndex } ?: false

  /** A picture a line: Next goes through them. */
  val many get() = guide?.let { it.steps[step].shots.size > 1 } ?: false

  /** The first step's box still to tick. */
  val unticked get() = guide?.limits != null && !understood

  /** Opened: where it was left, or anew. `again`: the same one, come back to (no word of it). */
  fun open(kind: String, update: Boolean = false, again: Boolean = false) {
    this.kind = if (kind == "relay") "relay" else "bridge"
    val o = try {
      JSONObject(Client.prefs(PREFS)?.getString(this.kind, null) ?: "{}")
    } catch (e: JSONException) {
      JSONObject()
    }
    read(if (o.optBoolean("tried") && !again) JSONObject() else o)
    resumed = !again && (step > 0 || line > 0)
    this.update = update
    busy = false
    note = null
    kept = null
    save()
  }

  fun read(o: JSONObject) {
    step = o.optInt("step").coerceAtLeast(0)
    line = o.optInt("line").coerceAtLeast(0)
    guides[kind]?.let { guide = it } // within its steps
    key = o.optString("key").ifEmpty(::newKey)
    typed = o.optString("typed")
    understood = o.optBoolean("understood")
    went = o.optBoolean("went")
    copied = o.optBoolean("copied")
    tried = false
  }

  /** Kept as it is now, with the setup open. */
  fun save() {
    Client.prefs(PREFS)?.edit()?.putString("open", kind)?.putLong("at", System.currentTimeMillis())?.putString(
      kind,
      JSONObject().put("step", step).put("line", line).put("key", key).put("typed", typed).put("understood", understood).put("went", went).put("copied", copied).put("tried", tried).toString(),
    )?.apply()
  }

  /** Closed by the user: it isn't opened again by itself; what's kept stays. */
  fun closed() {
    Client.prefs(PREFS)?.edit()?.remove("open")?.apply()
  }

  /** The bridge's kept: the next one starts anew, with a key of its own. */
  fun done() {
    Client.prefs(PREFS)?.edit()?.remove("open")?.remove(kind)?.apply()
  }

  /** The relay's kept: its test says how it went. */
  fun tried() {
    tried = true
    save()
    closed()
  }

  /** The setup that was open as Android closed Foxhole behind the browser, a short while ago; else null. */
  fun left(): String? {
    val p = Client.prefs(PREFS) ?: return null
    return p.getString("open", null)?.takeIf { System.currentTimeMillis() - p.getLong("at", 0) in 0..COMES_BACK_MS }
  }

  fun go(step: Int, line: Int = 0) {
    this.step = step
    this.line = line
    resumed = false
    note = null
    save()
  }

  /** Next: the step's next line where each has its picture, else the next step; false at the end. */
  fun next(): Boolean {
    val g = guide ?: return false
    if (many && line < g.steps[step].shots.lastIndex) go(step, line + 1)
    else if (step < g.steps.lastIndex) go(step + 1)
    else return false
    return true
  }

  /** Previous: the line before where each has its picture, else the step before (on its last line); false at the start. */
  fun prev(): Boolean {
    val g = guide ?: return false
    if (many && line > 0) go(step, line - 1)
    else if (step > 0) go(step - 1, g.steps[step - 1].shots.lastIndex)
    else return false
    return true
  }

  // The small window over the browser says a line at a time, those with something to do (**…**): whichever the picture

  private fun toDo(step: Int): List<Int> = guide?.steps?.getOrNull(step)?.lines?.let { l -> l.indices.filter { "**" in l[it] } }.orEmpty()

  /** The line the small window says: this step's where it is, or its first with something to do. */
  val said: Int get() = toDo(step).let { t -> t.firstOrNull { it >= line } ?: t.lastOrNull() ?: line }

  /** Where the small window's next (or, `by` -1, previous) is: the step and line; null at the end. */
  fun beside(by: Int): Pair<Int, Int>? {
    val g = guide ?: return null
    val all = g.steps.indices.flatMap { s -> toDo(s).map { s to it } }
    val at = all.indexOf(step to said)
    return if (at < 0) null else all.getOrNull(at + by)
  }

  /** The code, its key in it, to the clipboard. */
  fun copy(ctx: Context) {
    val code = guide?.code(key) ?: return
    ctx.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Foxhole", code))
    copied = true
    copies++
    save()
  }

  fun say(text: String) {
    note = text
    shakes++
  }

  companion object {
    private const val PREFS = "setup"
  }
}

/** Opens a way's setup step by step (app.js openWizard): the bridge's, or (`kind` "relay") Relay's. A phone's. */
fun Nav.setupOpen(kind: String, again: Boolean = false) {
  setup.open(kind, update = kind == "relay" && Client.state.value?.relayOld == true, again = again)
  show(DialogId.SETUP)
}

/** Closed, where it is kept for the next time. */
fun Nav.setupClose() {
  setup.closed()
  hide(DialogId.SETUP)
}

/** Back: a click back, or closed at the first (or done). */
fun Nav.setupBack() {
  if (setup.busy) return
  if (setup.kept != null || !setup.prev()) setupClose()
}

/** A setup's own colors: Cloudflare's orange, or Relay's purple. */
class SetupLook(val bridge: Boolean) {
  val a = if (bridge) BridgeOrange.a else RelayColors.a
  val b = if (bridge) BridgeOrange.b else RelayColors.b
  val logo = if (bridge) R.drawable.ic_cloudflare else R.drawable.ic_google
  val fill: Brush get() = linear(135f, a, b)
}

/** The core's line, **…** in bold, as the screens' markup. */
fun lineHtml(text: String) = esc(text).replace(Regex("""\*\*(.+?)\*\*"""), "<b>$1</b>")

/**
 * The setup (DialogId.SETUP): its head, how far along it is, the step, and Previous and Next, which stay in place as
 * the step scrolls; once a bridge is kept, what's next.
 */
@Composable
fun ColumnScope.SetupDialog(s: State, nav: Nav) {
  val d = nav.setup
  val w = LocalWords.current
  val look = remember(d.bridge) { SetupLook(d.bridge) }
  LaunchedEffect(d.kind) {
    if (d.guide != null) return@LaunchedEffect
    try {
      (Client.act("${d.kind}Setup") as? JSONObject)?.let { d.guide = SetupGuide.of(it) }
    } catch (e: ActError) {
      d.note = w.tr(e.message)
    }
  }
  // the step reached, for the usage reports (app.js wizardAt)
  LaunchedEffect(d.kind, d.step, d.kept) {
    if (Client.state.value?.reports?.on == true && d.kept == null) Client.fire("setupStep", d.kind, d.step + 1)
  }
  val g = d.guide
  val kept = d.kept
  Head(d, look, nav)
  when {
    kept != null -> Done(kept, s, nav)
    g == null -> Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
      val note = d.note
      if (note != null) NoteLine(Note("error", note), Modifier.padding(20.dp)) else Spinner(24.dp, look.a)
    }
    else -> {
      if (LocalRoom.current >= 400.dp) Progress(g, d, look)
      Step(g, s, nav, look)
    }
  }
}

/** Its head (.wizard header): a badge in the way's colors, its logo on white in it; what it is, on whose account; its close. */
@Composable
private fun Head(d: SetupDraft, look: SetupLook, nav: Nav) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val low = LocalRoom.current < 400.dp // a phone on its side, or the keyboard up on a small one
  Row(
    Modifier.fillMaxWidth().padding(start = 16.dp, end = 14.dp, top = if (low) 10.dp else 16.dp, bottom = if (low) 8.dp else 12.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    val badge = RoundedCornerShape(14.dp)
    Box(
      Modifier.size(if (low) 32.dp else 40.dp).boxShadow(badge, 10.dp, 26.dp, (-10).dp, look.a).background(look.fill, badge)
        .insetShadow(badge, 1.dp, 0.dp, 0.dp, Color.White.copy(alpha = 0.35f)),
      contentAlignment = Alignment.Center,
    ) { Logo(look.logo, if (low) 22.dp else 28.dp, 3.dp) }
    Column(Modifier.weight(1f)) {
      CssText(if (d.bridge) w.t("Set up your bridge") else w.t("Set up the VPN relay"), style = baseText().css(if (low) 16f else 18f, 760, lineHeight = 1.25f), maxLines = 1, overflow = TextOverflow.Ellipsis)
      if (!low) CssText(
        if (d.bridge) w.t("A few minutes, free, on your own Cloudflare account.") else w.t("A few minutes, free, on your own Google account."),
        Modifier.padding(top = 2.dp), style = baseText().css(12f, 400, p.ink3), maxLines = 2,
      )
    }
    IconBtn(R.drawable.ic_close, w.t("Close")) { nav.setupClose() }
  }
}

/** How far along it is (.wz-stepper): a bar a step with its name, those done in mint, this one's as far as its clicks; a tap on one done goes back to it. */
@Composable
private fun Progress(g: SetupGuide, d: SetupDraft, look: SetupLook) {
  val w = LocalWords.current
  val p = LocalPalette.current
  Row(
    Modifier.fillMaxWidth()
      .drawBehind { drawLine(p.line, Offset(0f, size.height), Offset(size.width, size.height), 1.dp.toPx()) }
      .padding(start = 12.dp, end = 12.dp, bottom = 6.dp),
  ) {
    g.steps.forEachIndexed { i, st ->
      val done = i < d.step
      val on = i == d.step
      val name = w.t(st.short)
      val clicks = st.shots.size
      val part by keptFloatAsState(if (done) 1f else if (on) (if (clicks > 1) (d.line + 1f) / (clicks + 1) else 0.5f) else 0f, tween(500, easing = Out))
      Column(
        Modifier.weight(1f)
          .then(if (done) Modifier.tap(10.dp, label = name) { d.go(i) } else Modifier)
          .padding(horizontal = 4.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
      ) {
        val bar = RoundedCornerShape(2.dp)
        Box(Modifier.fillMaxWidth().height(4.dp).background(p.veil(0.1f), bar)) {
          Box(Modifier.fillMaxWidth(part.coerceIn(0f, 1f)).height(4.dp).background(if (done) SolidColor(p.mint) else linear(90f, look.a, look.b), bar))
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally)) {
          if (done) Ico(R.drawable.ic_check, size = 11.dp, tint = p.mintInk)
          CssText(name, Modifier.weight(1f, fill = false), style = baseText().css(11f, if (on) 700 else 600, if (on) p.ink else if (done) p.mintPale else p.ink4, lineHeight = 1.3f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
      }
    }
  }
}

/** The step it's at: its lines, what it has to do here, its picture; then Previous and Next. */
@Composable
private fun ColumnScope.Step(g: SetupGuide, s: State, nav: Nav, look: SetupLook) {
  val d = nav.setup
  val w = LocalWords.current
  val p = LocalPalette.current
  val ctx = LocalContext.current
  val activity = LocalActivity.current
  val st = g.steps[d.step]
  val pictures by pictures(d.kind, g)
  var big by remember { mutableStateOf<Pair<ImageBitmap, Offset>?>(null) }
  val scroll = rememberScrollState()
  LaunchedEffect(d.step) { scroll.scrollTo(0) }

  // to the site, or back to the browser it's open in: with what to do there in a small window over it
  fun leave(open: () -> Unit) {
    if (d.unticked) return d.say(w.t("Tick the box above to go on."))
    d.save()
    if (activity != null) Floating.enter(activity, d, w)
    open()
  }
  val site = if (d.bridge) "cloudflare" else "gas"
  fun back() = leave { Links.browser(ctx, site) }

  val mate = mateOf(d, s)
  fun finish() {
    if (d.busy) return
    Client.scope.launch { finish(nav, w, mate != null) }
  }
  fun next() {
    if (d.step == 0 && d.unticked) return d.say(w.t("Tick the box above to go on."))
    if (d.step == d.codeStep && !keyOk(d.key)) return d.say(w.t("The key needs at least 16 letters, digits, - or _. Press ↻ for a new one."))
    if (!d.next()) finish()
  }

  // a step that's all taps on the site: its picture's what to look at, then the way back there
  val taps = d.step > 0 && !d.last && !(d.step == d.codeStep && (!d.many || d.line == 1))
  val again: @Composable () -> Unit = { Tool(w.t("Back to the browser"), R.drawable.ic_external, look, primary = false) { back() } }
  val words: @Composable () -> Unit = {
    if (d.resumed) Resumed(d, look)
    CssText("${d.step + 1}. ${w.t(st.title)}", style = baseText().css(17f, 740, lineHeight = 1.3f))
    Lines(st, d, look)
    if (d.step == 0) g.limits?.let { Limits(it, d) }
    when {
      d.step == 0 -> Tool(if (d.bridge) w.t("Open dash.cloudflare.com") else w.t("Open script.google.com"), R.drawable.ic_external, look, primary = !d.went) {
        leave {
          d.went = true
          d.save()
          Client.open(site)
        }
      }
      d.last -> {
        Address(d, look, mate, onDone = ::finish)
        again()
      }
      !taps -> {
        Code(g, d, look)
        again()
      }
    }
    if (d.step == 0 && Floating.can(ctx)) Hint(w.t("While you're in the browser, a small Foxhole window over it shows you each step. Tap it to come back here."), size = 12f)
  }
  val picture: @Composable (Modifier) -> Unit = { m ->
    val shot = st.shots.getOrNull(if (d.many) d.line else 0)
    pictures["${d.kind}/$shot"]?.let { bmp -> Picture(bmp, shot!!, if (d.many) w.t("{} of {}", d.line + 1, st.shots.size) else null, m) { at -> big = bmp to at } }
  }
  val more: @Composable () -> Unit = {
    if (taps) again()
    if (d.step > 0 && !d.last) Hint(w.t("Can't find a button, or the page looks cut off? Turn on <b>Desktop site</b> in the browser's menu (<b>⋮</b>): the pictures show it that way."), size = 12f)
    if (d.step == 0) {
      if (d.bridge) Hint(w.t("Each connection is one of the Worker's 100,000 free requests a day. Cloudflare's terms don't allow a VPN or proxy on its services: the account is yours, and so is the call."), size = 12f)
      LinkPill(w.t("Get it from your computer")) {
        nav.setupClose()
        nav.waitOpen(d.kind)
      }
    }
    if (d.last && d.bridge) Hint(w.t("Anyone who has your key, or this bridge's link, can browse any site through your Worker, on your Cloudflare account: keep both to yourself, and send the bridge only to devices you trust."), size = 12f)
  }

  BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
    val wide = maxWidth >= 560.dp
    Column(Modifier.fillMaxSize().verticalScroll(scroll).padding(horizontal = 16.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
      if (wide) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(18.dp)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(14.dp)) { words() }
        picture(Modifier.weight(if (LocalRoom.current < 400.dp) 0.7f else 0.9f))
      }
      else {
        words()
        picture(Modifier.fillMaxWidth())
      }
      more()
    }
  }

  // Previous and Next, in place under what scrolls; the step's own button is the one lit till it's pressed
  val low = LocalRoom.current < 400.dp
  Column(
    Modifier.fillMaxWidth()
      .drawBehind { drawLine(p.line, Offset.Zero, Offset(size.width, 0f), 1.dp.toPx()) }
      .padding(start = 16.dp, end = 16.dp, top = if (low) 8.dp else 12.dp, bottom = if (low) 10.dp else 16.dp),
    verticalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    if (d.busy) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
      Spinner(15.dp, look.a)
      CssText(if (d.bridge) w.t("Checking the bridge…") else w.t("Saving…"), style = baseText().css(12.5f, 600, p.ink2))
    }
    else d.note?.let { NoteLine(Note("error", it), Modifier.fillMaxWidth().shake(d.shakes)) }
    val first = d.step == 0 && !(d.many && d.line > 0)
    val here = when {
      d.step == 0 -> !d.went
      d.last -> d.typed.isBlank()
      d.step == d.codeStep -> (!d.many || d.line == 1) && !d.copied
      else -> false
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
      Btn(w.t("Previous"), Modifier.weight(1f), enabled = !first && !d.busy) { d.prev() }
      Btn(
        if (d.last) w.t("Finish") else w.t("Next"), Modifier.weight(1.5f), icon = if (d.last) R.drawable.ic_check else null,
        primary = !here, fill = look.fill, glow = look.a, enabled = !d.busy && !(d.last && mate != null),
      ) { next() }
    }
  }
  big?.let { (bmp, at) -> Zoomed(bmp, at) { big = null } }
}

/** The last step's button (app.js bridgeFinish; the relay's): what's pasted, with the key, to the core; kept, it's done. */
private suspend fun finish(nav: Nav, w: Words, twice: Boolean) {
  val d = nav.setup
  if (twice) return
  val text = d.typed.trim()
  suspend fun ask(name: String, vararg args: Any?): Any? {
    d.busy = true
    d.note = null
    return try {
      Client.act(name, *args)
    } catch (e: ActError) {
      JSONObject().put("why", e.message)
    } finally {
      d.busy = false
    }
  }
  if (d.bridge) {
    if (text.isEmpty()) return d.say(w.t("Paste the Worker's address first."))
    val r = ask("bridgeFinish", text, d.key)
    if (r != true) return d.say(w.tr((r as? JSONObject)?.optString("why")?.ifEmpty { null } ?: "Couldn't keep the bridge.") ?: "")
    d.done()
    d.kept = hostIn(text) ?: ""
    return
  }
  val id = deploymentId(text) ?: return d.say(if (text.isEmpty()) w.t("Paste the Deployment ID first.") else w.t("That isn't a Deployment ID or web app URL: copy it again from Google."))
  if (ask("setRelay", id, d.key, if (d.update) "update" else "wizard") != true) return d.say(w.t("Couldn't save it: see the note in Settings."))
  // the core tests it at once: its dialog, under Manage's, says how it went (Alerts.kt RelayTestDialog)
  d.tried()
  nav.hide(DialogId.SETUP)
  nav.hide(DialogId.WAYS)
}

/** The Worker's name in what's pasted: its address's host. */
private fun hostIn(text: String): String? = Regex("""^\s*(?:https?://)?([^/\s:?#]+)""", RegexOption.IGNORE_CASE).find(text)?.groupValues?.get(1)?.lowercase()

/** A bridge kept on the Cloudflare account of the one being made (app.js wzAccount): its day is shared, so it won't do. */
private fun mateOf(d: SetupDraft, s: State): BridgeKept? {
  if (!d.bridge || !d.last) return null
  val account = accountIn(d.typed) ?: return null
  val host = hostIn(d.typed)
  return s.settings.bridges.firstOrNull { it.account == account && it.host.lowercase() != host }
}

/** The pictures, read once it opens (prepare.mjs puts them in the app's files: assets/bridge, assets/relay). */
@Composable
private fun pictures(kind: String, g: SetupGuide): androidx.compose.runtime.State<Map<String, ImageBitmap>> {
  val ctx = LocalContext.current
  return produceState(emptyMap(), kind, g) {
    value = withContext(Dispatchers.IO) {
      g.steps.flatMap { it.shots }.distinct().mapNotNull { f ->
        runCatching { ctx.assets.open("$kind/$f").use { BitmapFactory.decodeStream(it) } }.getOrNull()?.let { "$kind/$f" to it.asImageBitmap() }
      }.toMap()
    }
  }
}

/** Opened where it was left: it says so, and starts over if that's asked. */
@Composable
private fun Resumed(d: SetupDraft, look: SetupLook) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val shape = RoundedCornerShape(14.dp)
  Row(
    Modifier.fillMaxWidth().background(look.a.copy(alpha = 0.1f), shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, look.b.copy(alpha = 0.28f)).padding(start = 14.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    CssText(w.t("You're where you left off."), Modifier.weight(1f), style = baseText().css(12.5f, 600, p.ink2))
    LinkPill(w.t("Start over")) {
      d.went = false
      d.copied = false
      d.go(0)
    }
  }
}

/** The step's lines (.wz-body .steps): in a step with a picture a line, the one shown lit, those before it ticked; a tap goes to one. */
@Composable
private fun Lines(st: HowToStep, d: SetupDraft, look: SetupLook) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val many = d.many
  // what comes first with nothing to do in it: what the step is about, not one of its clicks
  val intro = if (!many && st.lines.size > 1 && "**" !in st.lines[0]) 1 else 0
  Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(if (many) 6.dp else 10.dp)) {
    if (intro == 1) CssText(w.t(st.lines[0]), style = baseText().css(13.5f, 400, p.ink3, lineHeight = 1.5f))
    st.lines.forEachIndexed { i, text ->
      if (i < intro) return@forEachIndexed
      val on = many && i == d.line
      val done = many && i < d.line
      val shape = RoundedCornerShape(14.dp)
      // the one it's at stays in sight (a phone on its side shows two or so)
      val seen = remember { BringIntoViewRequester() }
      if (on && i > 0) LaunchedEffect(d.step, d.line) { seen.bringIntoView() }
      Row(
        Modifier.fillMaxWidth().bringIntoViewRequester(seen)
          .then(if (many) Modifier.tap(14.dp) { d.go(d.step, i) } else Modifier)
          .then(if (on) Modifier.background(look.a.copy(alpha = 0.12f), shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, look.a.copy(alpha = 0.45f)) else Modifier)
          .then(if (many) Modifier.padding(horizontal = 10.dp, vertical = 9.dp) else Modifier)
          .graphicsLayer { alpha = if (done) 0.6f else 1f },
        horizontalArrangement = Arrangement.spacedBy(12.dp),
      ) {
        val dot = RoundedCornerShape(9.dp)
        Box(
          Modifier.size(26.dp).then(
            when {
              done -> Modifier.background(p.mint, dot)
              on || !many -> Modifier.boxShadow(dot, 6.dp, 16.dp, (-6).dp, look.a).background(look.fill, dot)
              else -> Modifier.background(p.veil(0.08f), dot)
            },
          ),
          contentAlignment = Alignment.Center,
        ) {
          if (done) Ico(R.drawable.ic_check, size = 14.dp, tint = Color(0xFF03150F))
          else CssText("${i + 1 - intro}", style = baseText().css(12f, 800, if (on || !many) Color.White else p.ink3, lineHeight = 1f))
        }
        Rich(lineHtml(w.t(text)), Modifier.weight(1f).padding(top = 2.dp), style = baseText().css(14f, color = if (on) p.ink else p.ink2, lineHeight = 1.5f), bold = p.ink)
      }
    }
  }
}

/** A step's own button, as wide as the dialog. */
@Composable
private fun Tool(text: String, icon: Int, look: SetupLook, primary: Boolean, done: Boolean = false, onClick: () -> Unit) {
  Btn(text, Modifier.fillMaxWidth(), icon = icon, primary = primary, done = done, fill = look.fill, glow = look.a, height = 46.dp, size = 14f, onClick = onClick)
}

/** The relay's first step's note (app.js limitsBox): not every site opens through Relay; its box is ticked before going on. */
@Composable
private fun Limits(limits: Triple<String, String, String>, d: SetupDraft) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val (title, text, check) = limits
  val shape = RoundedCornerShape(14.dp)
  Column(
    Modifier.fillMaxWidth().shake(d.shakes).background(p.by(Color(0x12FFC247), Color(0x2EFFB21A)), shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, p.by(Color(0x4DFFC247), Color(0x52A86200))).padding(start = 15.dp, end = 15.dp, top = 13.dp, bottom = 8.dp),
    verticalArrangement = Arrangement.spacedBy(6.dp),
  ) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      Ico(R.drawable.ic_globe, size = 17.dp, tint = p.amberPale)
      CssText(w.t(title), style = baseText().css(13.5f, 740, p.amberPale))
    }
    CssText(w.t(text), style = baseText().css(12.5f, 400, p.ink2, lineHeight = 1.55f))
    Row(
      Modifier.fillMaxWidth().tap(10.dp, role = Role.Checkbox) {
        d.understood = !d.understood
        d.note = null
        d.save()
      }.semantics { toggleableState = if (d.understood) ToggleableState.On else ToggleableState.Off }.padding(vertical = 10.dp),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
      val box = RoundedCornerShape(6.dp)
      Box(
        Modifier.size(22.dp).background(if (d.understood) p.amber else p.veil(0.05f), box).insetShadow(box, 0.dp, 0.dp, 1.5.dp, if (d.understood) p.amber else p.by(Color(0x99FFC247), Color(0x99A86200))),
        contentAlignment = Alignment.Center,
      ) { if (d.understood) Ico(R.drawable.ic_check, size = 15.dp, tint = Color(0xFF1D1200)) }
      CssText(w.t(check), Modifier.weight(1f), style = baseText().css(13.5f, 650))
    }
  }
}

/**
 * The step with the code (app.js keyAndCode): Copy code, its key in it; how a phone empties the site's editor and
 * pastes there; and, asked for, the key, to change it, and the code itself.
 */
@Composable
private fun Code(g: SetupGuide, d: SetupDraft, look: SetupLook) {
  val w = LocalWords.current
  val ctx = LocalContext.current
  var lit by remember { mutableStateOf(false) }
  var open by remember { mutableStateOf(false) }
  val before = remember { d.copies } // not for a copy before this step was drawn
  LaunchedEffect(d.copies) {
    if (d.copies == before) return@LaunchedEffect
    lit = true
    delay(1400)
    lit = false
  }
  Tool(if (lit) w.t("Copied") else w.t("Copy code"), R.drawable.ic_copy, look, primary = !d.copied, done = lit) {
    if (keyOk(d.key)) d.copy(ctx) else d.say(w.t("The key needs at least 16 letters, digits, - or _. Press ↻ for a new one."))
  }
  Hint(w.t("To empty the editor, tap in it and hold your keyboard's <b>⌫</b>. If <b>Paste</b> doesn't show up there, paste from your keyboard's clipboard."), size = 12f)
  LinkPill(if (open) w.t("Hide the code") else w.t("See the code and your secret key")) { open = !open }
  if (!open) return
  CssText(w.t("Your secret key"), style = baseText().css(12.5f, 650, LocalPalette.current.ink2))
  TextBox(
    d.key, {
      d.key = it.filter { c -> c.isLetterOrDigit() && c.code < 128 || c == '-' || c == '_' }.take(128) // a plain JS string in the code: nothing to escape
      d.copied = false // the one copied has the other key
      d.save()
    },
    w.t("Your secret key"), latin = true, mono = true, size = 13f, keys = KeyboardType.Ascii,
    end = {
      Mini(R.drawable.ic_refresh, w.t("Make a new key")) {
        d.key = newKey()
        d.copied = false
        d.save()
      }
    },
  )
  CodeView(g, d.key, look)
}

/** The code's colors, by what it is (style.css .wizard .code), by night and by day. */
private val INKS = inks(0xFF8A8299, 0xFFB5F5A6, 0xFFD68CFF, 0xFF7FD7FF, 0xFFFFB86B)
private val INKS_DAY = inks(0xFF7A7090, 0xFF2B6E14, 0xFF8B2BD0, 0xFF0B63AD, 0xFFA34F00)

private fun inks(comment: Long, string: Long, word: Long, name: Long, number: Long) = mapOf(
  "c" to SpanStyle(color = Color(comment), fontStyle = FontStyle.Italic), "s" to SpanStyle(color = Color(string)), "kw" to SpanStyle(color = Color(word)),
  "fn" to SpanStyle(color = Color(name)), "n" to SpanStyle(color = Color(number)), "re" to SpanStyle(color = Color(number)),
)

/** The code, its key marked: it scrolls both ways, left to right in Persian too. */
@Composable
private fun CodeView(g: SetupGuide, key: String, look: SetupLook) {
  val p = LocalPalette.current
  val inks = if (p.light) INKS_DAY else INKS
  val shape = RoundedCornerShape(14.dp)
  val mark = SpanStyle(color = Color(0xFF1D0D00), background = look.b)
  val text: AnnotatedString = remember(g, key, look, inks) {
    buildAnnotatedString {
      for ((kind, part) in g.tokens) withStyle(inks[kind] ?: SpanStyle()) {
        part.split(g.placeholder).forEachIndexed { i, x ->
          if (i > 0) withStyle(mark) { append(key) }
          append(x)
        }
      }
    }
  }
  CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
    Box(
      Modifier.fillMaxWidth().height(220.dp).clip(shape).background(p.by(Color.Black.copy(alpha = 0.45f), Color(0xFFF4F0FB)), shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, p.line)
        .verticalScroll(rememberScrollState()).horizontalScroll(rememberScrollState()).padding(12.dp),
    ) { BasicText(text, style = TextStyle(fontFamily = Mono).css(11f, 400, p.by(Color(0xFFE9E4F5), Color(0xFF2B2440)), lineHeight = 1.6f), softWrap = false) }
  }
}

/**
 * The last step: what the site gave, pasted (the Worker's address, or the Deployment ID); the bridge's Cloudflare
 * account as it's read in it, or why one there won't do (app.js wzAccount).
 */
@Composable
private fun Address(d: SetupDraft, look: SetupLook, mate: BridgeKept?, onDone: () -> Unit) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val ctx = LocalContext.current
  fun type(text: String) {
    d.typed = text
    d.note = null
    d.save()
  }
  Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    TextBox(
      d.typed, ::type, if (d.bridge) "photo-notes.your-account.workers.dev" else w.t("Deployment ID or web app URL"),
      Modifier.weight(1f), height = 46.dp, size = 13f, latin = true, mono = d.bridge, keys = KeyboardType.Uri, onAction = onDone,
      end = if (d.typed.isEmpty()) null else ({ Mini(R.drawable.ic_close, w.t("Clear")) { type("") } }),
    )
    Btn(w.t("Paste"), icon = R.drawable.ic_copy, primary = d.typed.isBlank(), fill = look.fill, glow = look.a, height = 46.dp) {
      val clip = ctx.getSystemService(ClipboardManager::class.java).primaryClip
      val text = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(ctx)?.toString()?.trim().orEmpty()
      val line = text.lineSequence().firstOrNull().orEmpty().trim()
      if (line.isEmpty()) d.say(w.t("There's nothing to paste: copy it in the browser first."))
      // the code, still there from before: not what's asked for
      else if (text.length > 600) d.say(if (d.bridge) w.t("That's the code: copy the Worker's address in the browser, then paste it here.") else w.t("That's the code: copy the Deployment ID in the browser, then paste it here."))
      else type(line.take(300))
    }
  }
  val account = if (d.bridge) accountIn(d.typed) else null
  if (mate != null) NoteLine(Note("error", w.t("Your bridge {} is on this Cloudflare account already, {}: its Workers share its 100,000 requests a day, so a second one there adds none. Sign in to Cloudflare with another account, and make this Worker there.", mate.host, account)))
  else if (account != null || (!d.bridge && deploymentId(d.typed) != null)) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    Ico(R.drawable.ic_check, size = 15.dp, tint = p.mintInk)
    if (account != null) {
      CssText(plain(w.t("Cloudflare account: {}", "")).trim(), style = baseText().css(12.5f, 600, p.ink2))
      AccountMark(account, dup = false)
    } else CssText(w.t("Looks right"), style = baseText().css(12.5f, 600, p.mintPale))
  }
}

/** A step's picture (.wz-shot): which of the step's it is; a tap shows it bigger, from where it's tapped. */
@Composable
private fun Picture(bmp: ImageBitmap, name: String, caption: String?, modifier: Modifier, onTap: (Offset) -> Unit) {
  val w = LocalWords.current
  val shape = RoundedCornerShape(14.dp)
  val label = w.t("Tap to enlarge")
  Box(
    modifier.rise(0, name).boxShadow(shape, 16.dp, 34.dp, (-18).dp, LocalPalette.current.shade(0.9f)).clip(shape).insetShadow(shape, 0.dp, 0.dp, 1.dp, LocalPalette.current.line2)
      .semantics { contentDescription = label }
      .pointerInput(bmp) { detectTapGestures { onTap(Offset(it.x / size.width, it.y / size.height)) } },
  ) {
    Image(bmp, null, Modifier.fillMaxWidth().aspectRatio(bmp.width.toFloat() / bmp.height), contentScale = ContentScale.FillWidth)
    val tag = RoundedCornerShape(999.dp)
    Row(
      Modifier.align(Alignment.BottomEnd).padding(8.dp).background(Color(0xD9120E1D), tag).padding(horizontal = 9.dp, vertical = 5.dp),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
      if (caption != null) CssText(caption, style = baseText().css(11f, 700, Color.White, lineHeight = 1.2f))
      Ico(R.drawable.ic_search, size = 12.dp, tint = Color.White)
    }
  }
}

/** A picture over the whole screen, big, where it was tapped (`at`, of its size) in the middle: moved and pinched; a tap puts it away. */
@Composable
private fun Zoomed(bmp: ImageBitmap, at: Offset, close: () -> Unit) {
  Dialog(onDismissRequest = close, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
    val w = LocalWords.current
    var box by remember { mutableStateOf(IntSize.Zero) }
    var zoom by remember { mutableFloatStateOf(1f) }
    var off by remember { mutableStateOf(Offset.Zero) }
    val ratio = bmp.width.toFloat() / bmp.height
    // as it fits: the window's width, or its height on one on its side
    fun fit(): Offset = if (box.width / ratio <= box.height) Offset(box.width.toFloat(), box.width / ratio) else Offset(box.height * ratio, box.height.toFloat())
    fun held(o: Offset, z: Float): Offset {
      val f = fit()
      val x = maxOf(0f, (f.x * z - box.width) / 2)
      val y = maxOf(0f, (f.y * z - box.height) / 2)
      return Offset(o.x.coerceIn(-x, x), o.y.coerceIn(-y, y))
    }
    LaunchedEffect(box) {
      if (box == IntSize.Zero) return@LaunchedEffect
      val f = fit()
      zoom = (box.height * 0.6f / f.y).coerceIn(1f, 2.6f)
      off = held(Offset((0.5f - at.x) * f.x * zoom, (0.5f - at.y) * f.y * zoom), zoom)
    }
    Box(
      Modifier.fillMaxSize().background(LocalPalette.current.page(0.95f))
        .onSizeChanged { box = it }
        .pointerInput(Unit) {
          detectTransformGestures { _, pan, z, _ ->
            zoom = (zoom * z).coerceIn(1f, 5f)
            off = held(off + pan, zoom)
          }
        }
        .pointerInput(Unit) { detectTapGestures { close() } },
      contentAlignment = Alignment.Center,
    ) {
      Image(
        bmp, null,
        Modifier.fillMaxSize().graphicsLayer {
          scaleX = zoom
          scaleY = zoom
          translationX = off.x
          translationY = off.y
        },
        contentScale = ContentScale.Fit,
      )
      Box(Modifier.align(Alignment.TopEnd).windowInsetsPadding(WindowInsets.safeDrawing).padding(14.dp).background(LocalPalette.current.pop.copy(alpha = 0.7f), RoundedCornerShape(13.dp))) {
        IconBtn(R.drawable.ic_close, w.t("Close"), onClick = close)
      }
    }
  }
}

/** The bridge is kept: that it works, what it does, and what's next (Done; another, on another account; send it to a TV or phone). */
@Composable
private fun ColumnScope.Done(host: String, s: State, nav: Nav) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val text = blockText(BlockLook.DIALOG, null).copy(textAlign = TextAlign.Center)
  Column(
    Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 22.dp, vertical = 10.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically),
  ) {
    LockOrb(R.drawable.ic_check, colors = listOf(Color(0xFF9DFFE0), p.mint, p.sky), glow = p.mint)
    Title(w.t("Your bridge is ready"), BlockLook.DIALOG)
    if (host.isNotEmpty()) CssText(host, style = baseText().css(13f, 650, p.ink2).copy(fontFamily = Mono, textAlign = TextAlign.Center))
    CssText(w.t("Foxhole checked it: it answers. The locations this network blocks go through it by themselves from now on."), style = text)
    AccountsTip(s.settings.bridges.map { it.account ?: it.host }.toSet().size)
  }
  Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
    if (!s.signInOpen) Btn(w.t("Send to a TV or phone"), Modifier.fillMaxWidth(), icon = R.drawable.ic_share) {
      nav.hide(DialogId.SETUP)
      nav.hide(DialogId.WAYS)
      nav.sendOpen(null, "bridge")
    }
    Btn(w.t("Set up another step by step"), Modifier.fillMaxWidth(), icon = R.drawable.ic_spark) { nav.setup.open("bridge") }
    Btn(w.t("Done"), Modifier.fillMaxWidth().heightIn(min = 46.dp), icon = R.drawable.ic_check, primary = true, fill = BRIDGE_FILL, glow = BridgeOrange.a) { nav.setupClose() }
  }
}
