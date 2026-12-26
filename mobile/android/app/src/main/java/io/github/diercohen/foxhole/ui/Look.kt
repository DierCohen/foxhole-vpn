package io.github.diercohen.foxhole.ui

import android.app.Activity
import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.PixelCopy
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.clipPath
import io.github.diercohen.foxhole.DataWidget
import io.github.diercohen.foxhole.FoxholeActivity
import kotlin.math.hypot
import kotlin.math.max

// The theme (Settings → Theme; the core's src/theme.ts, and the window's theme.js): Dark, Light, or as the device is
// (System). The core keeps what's picked; it's kept here too, to draw in it from the first frame, before the core is up,
// and for the home screen's widget, which is drawn without the screens.
//
// Another picked, the screens open in it in a circle from the button pressed, over a picture of them as they were; with
// Reduce Motion, or as the device's own look changes, the picture fades instead.

/** Which look the screens are in. */
object Look {
  /** The picks (theme.ts THEMES), in Settings' order. */
  val ALL = listOf("dark", "light", "system")

  /** Till one's picked (theme.ts FIRST_THEME): dark, on a light phone too. */
  private const val FIRST = "dark"

  /** The pick, one of ALL. */
  var picked by mutableStateOf(FIRST)
    private set

  /** The screens are in the light theme. */
  var light by mutableStateOf(false)
    private set

  /** The device is dark. */
  private var night = true

  /** The screens as they were, over them till the new look has opened: from `at` in a circle, or fading (null). */
  class Old(val picture: ImageBitmap, val at: Offset?)

  internal var old by mutableStateOf<Old?>(null)

  private fun prefs(context: Context) = context.getSharedPreferences("theme", Context.MODE_PRIVATE)

  /** The pick as it was kept, for what's drawn without the screens (DataWidget). */
  fun kept(context: Context): String = prefs(context).getString("theme", null)?.takeIf { it in ALL } ?: FIRST

  fun isLight(pick: String, night: Boolean) = pick == "light" || (pick == "system" && !night)

  /** Whether the device is dark. A TV has no such setting, whatever it says: it's dark, as its own screens are. */
  fun isNight(uiMode: Int): Boolean =
    uiMode and Configuration.UI_MODE_TYPE_MASK == Configuration.UI_MODE_TYPE_TELEVISION ||
      uiMode and Configuration.UI_MODE_NIGHT_MASK != Configuration.UI_MODE_NIGHT_NO

  /** As the screens start: what was kept, and how the device is. */
  fun init(context: Context) {
    picked = kept(context)
    night = isNight(context.resources.configuration.uiMode)
    light = isLight(picked, night)
    old = null
  }

  /** The device's look, as it changes. */
  fun device(window: Activity, c: Configuration) {
    night = isNight(c.uiMode)
    turn(window, null)
  }

  /** As the state says: what the core has kept, if it isn't what's here. */
  fun follow(window: Activity?, theme: String?) {
    if (window != null && theme != null && theme != picked && theme in ALL) set(window, theme, null)
  }

  /** Another picked in Settings, its button at `at` in the window. The core keeps it; if it can't, it's as it was. */
  fun pick(window: Activity, theme: String, at: Offset?) {
    val was = picked
    if (theme == was || theme !in ALL) return
    set(window, theme, at)
    Client.scope.launchCatching {
      val kept = runCatching { Client.act("setTheme", theme) == true }.getOrDefault(false)
      if (!kept && picked == theme) set(window, was, null)
    }
  }

  private fun set(window: Activity, theme: String, at: Offset?) {
    picked = theme
    prefs(window).edit().putString("theme", theme).apply()
    DataWidget.redraw(window)
    turn(window, at)
  }

  /** The screens to the look they should be in now, over a picture of them in the one they were. */
  private fun turn(window: Activity, at: Offset?) {
    if (isLight(picked, night) == light || window !== FoxholeActivity.shown) return settle(window)
    picture(window) { p ->
      if (p != null && isLight(picked, night) != light) old = Old(p, at.takeUnless { Motion.still }) // (else picked back meanwhile)
      settle(window)
    }
  }

  private fun settle(window: Activity) {
    light = isLight(picked, night)
    (window as? FoxholeActivity)?.dress()
  }

  /** What the window shows now; null where it can't be had (it's leaving the screen). */
  private fun picture(window: Activity, then: (ImageBitmap?) -> Unit) {
    runCatching {
      val view = window.window.decorView
      val b = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
      PixelCopy.request(window.window, b, { r -> then(b.asImageBitmap().takeIf { r == PixelCopy.SUCCESS }) }, Handler(Looper.getMainLooper()))
    }.onFailure {
      Log.i("foxhole", "theme: no picture of the window: $it")
      then(null)
    }
  }
}

/** How the circle opens: the window's (style.css data-reveal). */
private val Opening = CubicBezierEasing(0.4f, 0f, 0.2f, 1f)

/** The screens as they were, over them as they are now, till the new look has opened. */
@Composable
fun LookOpens() {
  val old = Look.old ?: return
  val gone = remember(old) { Animatable(0f) }
  LaunchedEffect(old) {
    repeat(2) { withFrameNanos { } } // the first frame in another look is a long one: from once it's there
    if (old.at != null) gone.animateTo(1f, tween(550, easing = Opening)) else gone.keptTo(1f, tween(300), stillTween(300))
    if (Look.old === old) Look.old = null
  }
  Canvas(Modifier.fillMaxSize()) {
    val at = old.at
    if (at == null) drawImage(old.picture, alpha = 1f - gone.value)
    else {
      val r = gone.value * hypot(max(at.x, size.width - at.x), max(at.y, size.height - at.y))
      clipPath(Path().apply { addOval(Rect(at, r)) }, ClipOp.Difference) { drawImage(old.picture) }
    }
  }
}
