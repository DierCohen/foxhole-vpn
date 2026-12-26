package io.github.diercohen.foxhole.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.animation.core.tween
import io.github.diercohen.foxhole.KillSwitch
import io.github.diercohen.foxhole.Phone
import io.github.diercohen.foxhole.R

/** What the kill switch is doing: its lock's color, or, blocking, the whole of it red (style.css .ks.armed, .warn, .blocking). */
enum class KsTone { NONE, ARMED, WARN, BLOCKING }

/** What the kill switch is doing now, and the words for it in its note (app.js renderKillSwitch, a phone's). */
fun killSwitchSays(k: KillSwitch.Now, phase: Phase, relay: Boolean, w: Words): Pair<KsTone, String> = when {
  // Always-on VPN alone doesn't block a thing
  !k.on && k.always -> KsTone.WARN to w.t("Not blocking yet: turn on Block connections without VPN too, in Android's VPN settings.")
  !k.on -> KsTone.NONE to w.t("Off: if the VPN drops, the internet goes on without it.")
  phase == Phase.BUSY -> KsTone.ARMED to w.t("On: only Foxhole is online while it connects.")
  phase == Phase.GLOBAL && relay -> KsTone.WARN to w.t("On, but Relay carries only the web: the rest goes out directly.")
  phase == Phase.GLOBAL -> KsTone.ARMED to w.t("On: nothing gets around the VPN.")
  // it may have been turned off since: Android says so once Foxhole's VPN is up again
  !k.sure -> KsTone.WARN to w.t("On when Foxhole was last connected. Connect to check it.")
  else -> KsTone.BLOCKING to w.t("On, and blocking the internet. Connect, or turn it off to unblock.")
}

/**
 * The kill switch under the status (style.css .ks, the window's beside its mode switch): a lock, its name, an info mark
 * that opens its note (`onInfo`; `info` is told where the mark is, in the window), and a small switch showing what
 * Android's settings say. A tap opens those settings (Phone.killSwitch): only the user can change them.
 */
@Composable
fun KillSwitchPill(k: KillSwitch.Now, tone: KsTone, modifier: Modifier = Modifier, info: (Rect) -> Unit, onInfo: () -> Unit) {
  val p = LocalPalette.current
  val w = LocalWords.current
  val context = LocalContext.current
  val shape = RoundedCornerShape(999.dp)
  val blocking = tone == KsTone.BLOCKING
  val pale = p.by(Color(0xFFFFD0D8), Color(0xFFA3142F))
  val ink = if (blocking) pale else if (k.on) p.ink else p.ink3
  Row(
    modifier.height(48.dp)
      .semantics { toggleableState = ToggleableState(k.on) }
      .tap(999.dp, pressed = 0.98f, label = w.t("Kill switch"), role = Role.Switch) { Phone.killSwitch(context, k.on) }
      .then(if (blocking) Modifier.boxShadow(shape, 0.dp, 24.dp, (-8).dp, p.by(Color(0xFFFF4D6D), Color(0xFFEE3560))) else Modifier)
      .background(if (blocking) p.by(Color(0x24FF4D6D), Color(0x1FEE3560)) else p.well(0.22f), shape)
      .insetShadow(shape, 0.dp, 0.dp, 1.dp, if (blocking) p.by(Color(0x66FF6E82), Color(0x66D8264C)) else p.line)
      .then(if (blocking) Modifier else Modifier.insetShadow(shape, 2.dp, 6.dp, 0.dp, p.well(0.35f)))
      .padding(start = 16.dp, end = 8.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(9.dp),
  ) {
    Ico(
      R.drawable.ic_lock, size = 17.dp,
      tint = when (tone) {
        KsTone.BLOCKING -> p.rosePale
        KsTone.ARMED -> p.mintInk
        KsTone.WARN -> p.amberInk
        KsTone.NONE -> ink
      },
    )
    CssText(if (blocking) w.t("Internet blocked") else w.t("Kill switch"), style = baseText().css(13.5f, 650, ink, lineHeight = 1.2f), maxLines = 1)
    Box(
      Modifier.onGloballyPositioned { info(it.boundsInRoot()) }.size(36.dp).tap(999.dp, label = w.t("What's the kill switch?"), onClick = onInfo),
      contentAlignment = Alignment.Center,
    ) { Ico(R.drawable.ic_info, size = 15.dp, tint = if (blocking) pale else p.ink3) }
    Knob(k.on)
  }
}

/** The small switch in it (style.css .ks-knob): shown only, the whole of the pill being what's tapped. */
@Composable
private fun Knob(on: Boolean) {
  val p = LocalPalette.current
  val shape = RoundedCornerShape(999.dp)
  val at by keptFloatAsState(if (on) 1f else 0f, tween(500, easing = Spring))
  val lit by keptFloatAsState(if (on) 1f else 0f, tween(400))
  val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
  Box(
    Modifier.size(38.dp, 24.dp)
      .then(if (on) Modifier.boxShadow(shape, 0.dp, 16.dp, (-4).dp, p.mint) else Modifier)
      .background(p.veil(0.1f), shape)
      .drawBehind { if (lit > 0f) drawRoundRect(linear(135f, p.mint, p.sky), alpha = lit.coerceAtMost(1f), cornerRadius = CornerRadius(size.height / 2)) }
      .insetShadow(shape, 0.dp, 0.dp, 1.dp, p.line2.copy(alpha = p.line2.alpha * (1f - lit.coerceIn(0f, 1f)))),
  ) {
    Box(
      Modifier.padding(3.dp).graphicsLayer { translationX = at * 14.dp.toPx() * (if (rtl) -1f else 1f) }
        .size(18.dp).boxShadow(CircleShape, 2.dp, 6.dp, 0.dp, p.by(Color.Black.copy(alpha = 0.45f), p.veil(0.3f))).background(Color.White, CircleShape),
    )
  }
}

/** Its note's words (style.css #ks-tip): what it is, and under a line what it's doing now. */
@Composable
fun KillSwitchNote(tone: KsTone, now: String) {
  val p = LocalPalette.current
  val w = LocalWords.current
  Column {
    CssText(w.t("What's the kill switch?"), style = baseText().css(13f, 700, p.by(Color(0xFFC8FFE9), p.mintInk), lineHeight = 1.3f))
    CssText(
      w.t("While it's on, this phone has no internet outside the VPN, even if the VPN drops or is off. The switch opens Android's VPN settings."),
      Modifier.padding(top = 3.dp), style = baseText().css(12f, 500, p.ink2),
    )
    Box(Modifier.padding(top = 6.dp).drawBehind { drawRect(p.line, size = size.copy(height = 1.dp.toPx())) }.padding(top = 6.dp)) {
      CssText(
        now,
        style = baseText().css(
          12f, 500,
          when (tone) {
            KsTone.BLOCKING -> p.rosePale
            KsTone.WARN -> p.amberInk
            KsTone.ARMED -> p.mintInk
            KsTone.NONE -> p.ink
          },
        ),
      )
    }
  }
}
