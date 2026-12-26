package io.github.diercohen.foxhole.ui

import android.app.Activity
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.util.Rational
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import io.github.diercohen.foxhole.Disguise
import io.github.diercohen.foxhole.R
import kotlinx.coroutines.delay

// The setup's small window over the browser (Android's picture-in-picture): as its steps are done on another app's
// screen, what to tap next stays in sight there, with buttons to go a line back or on, and to copy the code. It comes
// up as the setup opens the browser (Setup.kt), and goes as Foxhole's back. Without it (a phone that has none, or that
// doesn't let Foxhole), the browser opens as it would.

/** Foxhole's window as that small one. */
object Floating {
  private const val ACTION = "io.github.diercohen.foxhole.SETUP"

  /** It's the small window now (FoxholeActivity says). */
  var on by mutableStateOf(false)

  /** Whether this phone has one; never while Foxhole's disguised: it would show over other apps. */
  fun can(ctx: Context): Boolean = ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) && Disguise.code(ctx) == null

  /** Into the small window; false if Android won't have it. */
  fun enter(a: Activity, d: SetupDraft, w: Words): Boolean = try {
    can(a) && a.enterPictureInPictureMode(params(a, d, w))
  } catch (e: IllegalStateException) {
    false // turned off for Foxhole in Android's settings
  } catch (e: IllegalArgumentException) {
    false
  }

  /** Its shape, and its buttons: a line back, the code copied (where there's code to paste), a line on. */
  fun params(a: Activity, d: SetupDraft, w: Words): PictureInPictureParams {
    fun button(id: Int, icon: Int, title: String, enabled: Boolean = true) = RemoteAction(
      Icon.createWithResource(a, icon), title, title,
      PendingIntent.getBroadcast(a, id, Intent(ACTION).setPackage(a.packageName).putExtra("do", id), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT),
    ).also { it.isEnabled = enabled }
    val all = listOfNotNull(
      button(-1, R.drawable.ic_back, w.t("Previous"), d.beside(-1) != null),
      if (d.step == d.codeStep) button(0, R.drawable.ic_copy, w.t("Copy code")) else null,
      button(1, R.drawable.ic_chevron, w.t("Next"), d.beside(1) != null),
    )
    return PictureInPictureParams.Builder().setAspectRatio(Rational(21, 9)).setActions(all.take(a.maxNumPictureInPictureActions)).build()
  }

  /** Its buttons' taps. */
  fun listen(ctx: Context, d: SetupDraft): BroadcastReceiver {
    val r = object : BroadcastReceiver() {
      override fun onReceive(c: Context, i: Intent) {
        when (val by = i.getIntExtra("do", 2)) {
          0 -> d.copy(c)
          -1, 1 -> d.beside(by)?.let { (step, line) -> d.go(step, line) }
        }
      }
    }
    ContextCompat.registerReceiver(ctx, r, IntentFilter(ACTION), ContextCompat.RECEIVER_NOT_EXPORTED)
    return r
  }
}

/**
 * The small window: which step it is, how far along, and the line to do now, as big as it fits; over the screens,
 * which wait under it.
 */
@Composable
fun SetupFloating(nav: Nav) {
  if (!Floating.on) return
  val d = nav.setup
  val w = LocalWords.current
  val p = LocalPalette.current
  val activity = LocalActivity.current
  DisposableEffect(d) {
    val r = activity?.let { Floating.listen(it, d) }
    onDispose { r?.let { activity.unregisterReceiver(it) } }
  }
  LaunchedEffect(d.kind, d.step, d.line, d.guide, w) { activity?.setPictureInPictureParams(Floating.params(activity, d, w)) }
  var copied by remember { mutableStateOf(false) }
  val before = remember { d.copies }
  LaunchedEffect(d.copies) {
    if (d.copies == before) return@LaunchedEffect
    copied = true
    delay(1600)
    copied = false
  }
  val look = remember(d.bridge) { SetupLook(d.bridge) }
  val g = d.guide
  Column(
    Modifier.fillMaxSize().background(
      if (d.bridge) linear(160f, p.by(Color(0xFF4A1D06), Color(0xFFFFF1E2)), p.by(Color(0xFF1C0A03), Color(0xFFFFEAD5)))
      else linear(160f, p.by(Color(0xFF2B1158), Color(0xFFF3E8FF)), p.by(Color(0xFF12072A), Color(0xFFECE3FF))),
    )
      .pointerInput(Unit) { detectTapGestures { } },
  ) {
    if (g != null) {
      // how far along: a line of it along the top
      val parts = g.steps.size
      Row(Modifier.fillMaxWidth().padding(start = 8.dp, end = 8.dp, top = 6.dp), horizontalArrangement = Arrangement.spacedBy(3.dp)) {
        for (i in 0 until parts) Box(Modifier.weight(1f).height(3.dp).background(if (i < d.step) SolidColor(p.mint) else if (i == d.step) look.fill else SolidColor(p.veil(0.16f)), RoundedCornerShape(2.dp)))
      }
      val text = if (copied) w.t("Copied") else w.t(g.steps[d.step].lines[d.said])
      Row(
        Modifier.weight(1f).fillMaxWidth().padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(9.dp),
      ) {
        if (copied) Ico(R.drawable.ic_check, size = 22.dp, tint = p.mintInk)
        Column(Modifier.weight(1f)) {
          val bold = if (look.bridge) p.by(Color(0xFFFFD9A8), p.cfInk) else p.by(Color(0xFFF0D2FF), p.relayInk)
          val said = remember(text, bold) { markup(lineHtml(text), Mono, SpanStyle(), null, SpanStyle(fontWeight = FontWeight(760), color = bold)) }
          BasicText(
            said, Modifier.weight(1f, fill = false), style = baseText().css(16f, 600, p.toward, lineHeight = 1.3f), overflow = TextOverflow.Ellipsis,
            autoSize = TextAutoSize.StepBased(minFontSize = 8.sp, maxFontSize = 22.sp, stepSize = 0.5.sp),
          )
          // the last of it: what's copied is pasted in the setup
          if (!copied && d.last) CssText(w.t("Then tap here to come back and paste it."), Modifier.padding(top = 3.dp), style = baseText().css(9.5f, 600, look.b, lineHeight = 1.3f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
      }
    }
  }
}
