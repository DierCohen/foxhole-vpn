package io.github.diercohen.foxhole.ui

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.SurfaceTexture
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLSurface
import android.opengl.GLES20
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import android.view.TextureView
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import io.github.diercohen.foxhole.R
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.tan
import kotlin.random.Random

// The hero's fox (gui/renderer/fox3d.js), drawn natively: the logo's, its head in 3D, with OpenGL ES 2 on a TextureView
// of its own over the orb, lit by the phase's colors and in a mood for each phase: asleep when off, searching while
// busy, awake when connected and watching where a finger is (the window's: the pointer), its eyes sparkling in a ring of
// stars in whole-system mode; looking slowly about while connected with no internet; sad, in tears, when the account
// hasn't turned on Firefox's VPN. The model (gui/fox-model.mjs), the shaders and the moods are fox3d.js's, to the number.
// Where OpenGL can't start, the orb keeps its power sign.

// ── The model: x right, y up, z toward the viewer. A right half, the left its mirror image ──────────────────────

private typealias V = DoubleArray

private fun v(x: Double, y: Double, z: Double) = doubleArrayOf(x, y, z)
private fun lerp3(a: V, b: V, t: Double) = V(3) { a[it] + (b[it] - a[it]) * t }
private fun flip3(a: V) = v(-a[0], a[1], a[2])
private val WHITE = v(1.0, 1.0, 1.0)

/**
 * A part of the model as the GPU takes it: its vertices, and its triangles (their corners' numbers, 16 bits each). A
 * vertex: where it is and how much an ear's (16-bit numbers; in all its `places`: an eye's also shut, and sad), then
 * bytes: which way it faces and its kind (0 fur, 1 eye, 2 glint, 3 nose), its color and how much of the sky it sees.
 */
internal class FoxPart(val verts: ByteBuffer, val faces: ByteBuffer, val places: Int) {
  /** Bytes a vertex. */
  val stride = places * 8 + 8
}

/** The model, from its file (res/raw/fox.bin, which gui/fox-model.mjs writes, little-endian). */
internal class FoxModel(file: ByteArray) {
  private val all = ByteBuffer.wrap(file).order(ByteOrder.LITTLE_ENDIAN)

  /** What its 16-bit numbers are to be divided by. */
  val scale = all.float

  /** Of the right half: what its ear turns about, its eye's middle, and where a tear wells up. */
  val ear = point()
  val eye = point()
  val tear = point()
  val head = part(1)
  val eyes = part(3)
  val glints = part(3)

  private fun point() = V(3) { all.float.toDouble() }

  private fun part(places: Int) = FoxPart(bytes(), bytes(), places)

  private fun bytes(): ByteBuffer {
    val b = ByteArray(all.int).also { all.get(it) }
    return ByteBuffer.allocateDirect(b.size).order(ByteOrder.nativeOrder()).put(b).apply { position(0) }
  }
}

// ── Matrices, column-major ──────────────────────────────────────────────────────────────────────────────────────

private fun mul(a: DoubleArray, b: DoubleArray): DoubleArray {
  val o = DoubleArray(16)
  for (c in 0 until 4) for (r in 0 until 4) {
    var s = 0.0
    for (k in 0 until 4) s += a[k * 4 + r] * b[c * 4 + k]
    o[c * 4 + r] = s
  }
  return o
}

private fun move(x: Double, y: Double, z: Double) = doubleArrayOf(1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, x, y, z, 1.0)
private fun grow(s: Double) = doubleArrayOf(s, 0.0, 0.0, 0.0, 0.0, s, 0.0, 0.0, 0.0, 0.0, s, 0.0, 0.0, 0.0, 0.0, 1.0)
private fun turn(axis: V, a: Double): DoubleArray {
  val (x, y, z) = axis
  val c = cos(a)
  val s = sin(a)
  val t = 1 - c
  return doubleArrayOf(
    t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0.0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0.0,
    t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0.0, 0.0, 0.0, 0.0, 1.0,
  )
}
private fun place(m: DoubleArray, p: V) = V(3) { r -> m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r] }
private const val FOV = 0.46 // ≈ 26°, from CAM units away
private const val CAM = 7.0

/** A point `d` nearer the viewer, seen where it was. */
private fun toward(p: V, d: Double) = V(3) { p[it] + ((if (it == 2) CAM else 0.0) - p[it]) * (d / (CAM - p[2])) }
private fun perspective(aspect: Double): DoubleArray {
  val f = 1 / tan(FOV / 2)
  val near = 2.0
  val far = 12.0
  return doubleArrayOf(f / aspect, 0.0, 0.0, 0.0, 0.0, f, 0.0, 0.0, 0.0, 0.0, (far + near) / (near - far), -1.0, 0.0, 0.0, (2 * far * near) / (near - far), 0.0)
}
private val X = v(1.0, 0.0, 0.0)
private val Y = v(0.0, 1.0, 0.0)
private val Z = v(0.0, 0.0, 1.0)

// ── Moods: where each phase takes the fox; what's drawn eases toward it ─────────────────────────────────────────

private const val PITCH = 0
private const val ROLL = 1
private const val EAR = 2
private const val DROOP = 3
private const val OPEN = 4
private const val SAT = 5
private const val LIGHT = 6
private const val RIM = 7
private const val GLOW = 8
private const val UNDER = 9
private const val SCAN = 10
private const val SEARCH = 11
private const val WATCH = 12
private const val GATHER = 13
private const val DRIFT = 14
private const val STARS = 15
private const val BREATHE = 16
private const val LIFT = 17
private const val TEARS = 18

/** The moods, as fox3d.js's MOODS: pitch, roll, ear, droop, open, sat, light, rim, glow, under, scan, search, watch, gather, drift, stars, breathe, lift, tears. */
enum class FoxMood(vararg val goal: Double) {
  OFF(-0.34, 0.13, -0.3, 0.3, 0.0, 0.14, 0.72, 0.55, 0.0, 0.6, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.06, 0.0),
  BUSY(0.03, 0.0, 0.22, 0.0, 1.0, 1.0, 1.0, 0.9, 0.0, 0.85, 1.0, 1.0, 0.2, 1.0, 0.0, 0.0, 0.3, 0.02, 0.0),
  ON(0.0, 0.0, 0.08, 0.0, 1.0, 1.0, 1.0, 0.8, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0, 0.5, 0.0, 0.0),
  GLOBAL(0.07, 0.0, 0.12, 0.0, 1.0, 1.04, 1.0, 1.0, 1.0, 1.4, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.5, 0.03, 0.0),
  /** bowed, its ears hanging, its eyes half shut, sighing, in tears */
  SAD(-0.6, -0.12, -0.4, 0.95, 1.0, 0.85, 0.8, 0.85, 0.0, 0.6, 0.0, 0.0, 0.12, 0.0, 0.0, 0.0, 1.8, 0.06, 1.0),
  /** connected, with no internet: its ears up, looking slowly about for it */
  LOST(0.02, 0.0, 0.3, 0.0, 1.0, 0.9, 0.94, 0.85, 0.0, 0.85, 0.45, 0.55, 0.25, 0.0, 0.0, 0.0, 0.7, 0.02, 0.0),
}

/** By day (the light theme), where a mood's darker by night (fox3d.js BY_DAY). */
private val BY_DAY = mapOf(
  FoxMood.OFF to FoxMood.OFF.goal.copyOf().also { it[LIGHT] = 1.0; it[RIM] = 0.7 },
  FoxMood.SAD to FoxMood.SAD.goal.copyOf().also { it[LIGHT] = 0.95 },
)

/** What it does in a mood, by night or by day. */
internal fun FoxMood.goal(day: Boolean): DoubleArray = BY_DAY[this].takeIf { day } ?: goal

/**
 * What the screens tell the fox each frame: its mood, the phase's colors (ARGB), whether animations are off (Android's
 * Remove animations: it holds the mood's pose), where to look (-1..1 around it) and how much to perk its ears,
 * whether the app has the focus (out of it, it slows to a stop), and whether it's day (the light theme), with the phase's
 * deeper colors there.
 */
class FoxInput(
  val mood: FoxMood, val a1: Int, val a2: Int, val still: Boolean, val lookX: Double = 0.0, val lookY: Double = 0.0, val perk: Double = 0.0,
  val focused: Boolean = true, val day: Boolean = false, val d1: Int = a1, val d2: Int = a2,
)

/** The most points of light drawn at once: 30 gathering, 14 drifting, 32 stars, 2 glints' rays, 6 tears, 26 of a burst. */
private const val MAX_POINTS = 110

/** One frame, as the GPU draws it. */
class FoxFrame {
  val view = FloatArray(16)
  val head = FloatArray(16)

  /** The eyes', a little ahead of the head's to what it watches. */
  val gaze = FloatArray(16)

  /** How far forward each ear's bent, the left and the right; and how far out, both. */
  val ears = FloatArray(2)
  var droop = 0f
  var open = 1f
  val rim = FloatArray(3)
  val fill = FloatArray(3)

  /** Each eye's three stars, the left's and the right's: where in it each is (x, y), how big and how bright. */
  val stars = FloatArray(24)
  var sat = 1f
  var light = 1f
  var rimAmt = 0f
  var glowAmt = 0f
  var red = 0f
  var under = 0f
  var scan = 0f
  var scanY = 0f
  var day = 0f
  var px = 1f
  /** Each point: position, color and alpha, size, spark. */
  val points = FloatArray(MAX_POINTS * 9)
  var pointCount = 0
}

private fun DoubleArray.into(o: FloatArray) {
  for (i in indices) o[i] = this[i].toFloat()
}

private fun rgb(argb: Int) = v(((argb shr 16) and 0xFF) / 255.0, ((argb shr 8) and 0xFF) / 255.0, (argb and 0xFF) / 255.0)

// the stars' two rings, tilted each its way; a tear's color, and by day a clearer blue, and gold for what's white by night
private val RINGS = listOf(turn(v(1.0, 0.0, -0.3), -0.42), turn(v(1.0, 0.0, 0.3), 0.5))
private val TEAR = v(0.7, 0.85, 1.0)
private val DAY_TEAR = v(0.2, 0.55, 1.0)
private val GOLD = v(1.0, 0.7, 0.1)

// how many seconds it takes to slow to a stop out of focus, and to pick up again (fox3d.js's)
private const val SLOWS = 3.0
private const val STARTS = 2.0

private fun hash(i: Int) = ((sin(i * 127.1 + 311.7) * 43758.5453) % 1 + 1) % 1

/** The fox's mind: its mood easing toward the phase's, its look, blinks, twitches and the pop on connecting, a frame at a time. */
internal class FoxMind(private val model: FoxModel, private val random: Random = Random.Default) {
  private var mood: FoxMood? = null
  private var day = false
  private val cur = DoubleArray(FoxMood.OFF.goal.size)
  private var t = 0.0
  // what goes on and on (the stars turning, the points of light, its breath) has a clock of its own, flow: out of focus
  // it slows to a stop, back in focus it picks up again. pace: how far along that is, 0 stopped to 1 at full speed
  private var flow = 0.0
  private var pace = 0.0
  // where it looks, easing toward where it's told; perk: its ears up
  private var lookX = 0.0
  private var lookY = 0.0
  private var perk = 0.0
  // one-offs: a blink, an ear's twitch, the pop and burst of light on connecting
  private var blink = -9.0
  private var nextBlink = 1.5
  private var twitch = -9.0
  private var twitchEar = 0
  private var nextTwitch = 3.0
  internal var pop = 0.0
  private var popV = 0.0
  internal var burst = -9.0
  val frame = FoxFrame()

  /** Nothing on its way: the mood reached, the look turned. */
  private fun calm(input: FoxInput) =
    mood == input.mood && day == input.day && cur.indices.all { abs(cur[it] - input.mood.goal(day)[it]) < 0.002 } && abs(pop) + abs(popV) < 0.002 &&
      abs(lookX - input.lookX) + abs(lookY - input.lookY) + abs(perk - input.perk) < 0.002 && t - burst > 1.1

  /** Whether, out of focus, there's nothing more to draw: calm and slowed down, no blink or twitch midway. */
  fun settled(input: FoxInput) = !input.focused && calm(input) && pace == 0.0 && t - blink > 0.17 && t - twitch > 0.32

  /** Out of sight till now: it picks up from a stop. */
  fun rest() {
    pace = 0.0
  }

  fun step(dtIn: Double, input: FoxInput, w: Int, h: Int): FoxFrame {
    val still = input.still
    val dt = if (still) 0.0 else dtIn
    t += dt
    pace = (pace + if (input.focused || !calm(input)) dt / STARTS else -dt / SLOWS).coerceIn(0.0, 1.0)
    flow += dt * pace * pace * (3 - 2 * pace)
    val now = input.mood
    val goal = now.goal(input.day)
    if (day != input.day) { // another theme: in its light at once, as the screens are
      day = input.day
      cur[LIGHT] = goal[LIGHT]
      cur[RIM] = goal[RIM]
    }
    val was = mood
    if (was == null) goal.copyInto(cur)
    else if (now != was && (was == FoxMood.BUSY || was == FoxMood.LOST) && (now == FoxMood.ON || now == FoxMood.GLOBAL) && !still) {
      popV += 7 // connected, or the internet back
      burst = t
    }
    mood = now
    val k = if (still) 1.0 else 1 - exp(-dt / 0.45)
    for (i in cur.indices) cur[i] += (goal[i] - cur[i]) * k
    val kl = 1 - exp(-dt / 0.2)
    if (still) {
      lookX = 0.0 // facing ahead, not following the finger
      lookY = 0.0
      perk = 0.0
    }
    lookX += (input.lookX - lookX) * kl
    lookY += (input.lookY - lookY) * kl
    perk += (input.perk - perk) * kl
    popV += (-140 * pop - 11 * popV) * dt // a spring
    pop += popV * dt
    if (t > nextBlink) {
      blink = t
      nextBlink = t + 2.4 + random.nextDouble() * 3.6
    }
    // listening while it searches: its ears twitch more often
    if (t > nextTwitch) {
      twitch = t
      twitchEar = if (random.nextDouble() < 0.5) 0 else 1
      nextTwitch = t + if (cur[SEARCH] > 0.5) 0.9 + random.nextDouble() * 1.4 else 3 + random.nextDouble() * 5
    }
    fun pulse(since: Double, len: Double) = if (since >= 0 && since < len) sin(since / len * PI) else 0.0
    val open = cur[OPEN] * (1 - pulse(t - blink, 0.17))
    val twitched = pulse(t - twitch, 0.32) * (0.3 + 0.2 * cur[OPEN])

    // the head: searching side to side, or turned to the finger; asleep, bowed and breathing
    val search = cur[SEARCH] * sin(flow * 2.1) * 0.52
    val yaw = search + cur[WATCH] * lookX * 0.5 + sin(flow * 0.6) * 0.05
    val pitch = cur[PITCH] - cur[WATCH] * lookY * 0.3 + sin(flow * 0.8) * 0.025 + pop * -0.12
    val roll = cur[ROLL] - yaw * 0.18 + cur[SEARCH] * sin(flow * 2.1 + 0.7) * 0.07
    val size = (1 + sin(flow * 1.25) * 0.016 * cur[BREATHE]) * (1 + pop * 0.07)
    val head = mul(mul(mul(mul(move(0.0, 0.03 + cur[LIFT] + sin(flow * 1.1) * 0.03, 0.0), turn(Y, yaw)), turn(X, -pitch)), turn(Z, roll)), grow(size))
    // its eyes go a little ahead of its head, to what it watches
    val gaze = mul(head, mul(turn(Y, cur[WATCH] * lookX * 0.07), turn(X, cur[WATCH] * lookY * 0.06)))

    val f = frame
    // in whole-system mode its eyes sparkle: three stars to each, one after another, 3.2 s each, the right eye's a little
    // after the left's. The glint is the first, a star as it swells; two small ones rise below it, as embers do
    val alight = cur[GLOW] * open
    fun along(side: Int, after: Double) = ((flow - after - side * 0.14) / 3.2).mod(1.0)
    fun bright(p: Double) = sin(p * PI).pow(2)
    for (side in 0..1) {
      val b = along(side, 1.1)
      val c = along(side, 2.2)
      val l = bright(along(side, 0.0))
      val m = bright(b)
      val n = bright(c)
      doubleArrayOf(0.255, 0.19, 0.32 + 0.6 * l, l * alight, -0.3, -0.36 + 0.16 * b, 0.2 + 0.34 * m, m * alight, 0.2, -0.58 + 0.16 * c, 0.18 + 0.3 * n, n * alight)
        .forEachIndexed { i, x -> f.stars[side * 12 + i] = x.toFloat() }
    }

    val view = mul(perspective(w.toDouble() / h), move(0.0, 0.0, -CAM))
    view.into(f.view)
    head.into(f.head)
    gaze.into(f.gaze)
    // an ear bends at its base: forward for more, back for less (and by the droop, out)
    for (i in f.ears.indices) f.ears[i] = (cur[EAR] + perk * 0.2 * cur[OPEN] + if (twitchEar == i) twitched else 0.0).toFloat()
    f.droop = cur[DROOP].toFloat()
    f.open = open.toFloat()
    val a1 = rgb(input.a1)
    val a2 = rgb(input.a2)
    a1.into(f.rim)
    lerp3(a2, WHITE, 0.55).into(f.fill)
    f.day = if (day) 1f else 0f
    f.sat = cur[SAT].toFloat()
    f.light = cur[LIGHT].toFloat()
    f.rimAmt = (cur[RIM] * (1 + 0.15 * cur[GLOW] * sin(flow * 2.4))).toFloat() // in whole-system mode its light breathes
    f.glowAmt = cur[GLOW].toFloat()
    f.red = cur[TEARS].toFloat()
    f.under = cur[UNDER].toFloat()
    f.scan = cur[SCAN].toFloat()
    f.scanY = (((flow * 0.9) % 1.6) * 2.4 - 1.4).toFloat()
    f.px = (h / (2 * tan(FOV / 2))).toFloat()

    // the points of light's colors: the phase's and white; by day its deeper ones and gold
    val p1 = if (day) lerp3(a1, rgb(input.d1), 0.4) else a1
    val p2 = if (day) lerp3(a2, rgb(input.d2), 0.4) else a2
    val white = if (day) GOLD else WHITE
    val pale = if (day) p1 else lerp3(a1, WHITE, 0.3)
    // points of light: gathering in while busy, drifting up while connected, orbiting in whole-system mode (made of
    // numbers, not arrays: up to 110 a frame)
    f.pointCount = 0
    fun put(x: Double, y: Double, z: Double, c: V, alpha: Double, size: Double, spark: Double = 0.0) {
      if (alpha <= 0.004 || f.pointCount >= MAX_POINTS) return
      var at = f.pointCount++ * 9
      val o = f.points
      o[at++] = x.toFloat()
      o[at++] = y.toFloat()
      o[at++] = z.toFloat()
      o[at++] = c[0].toFloat()
      o[at++] = c[1].toFloat()
      o[at++] = c[2].toFloat()
      o[at++] = min(alpha, 1.0).toFloat()
      o[at++] = size.toFloat()
      o[at] = spark.toFloat()
    }
    if (cur[GATHER] > 0.01) for (i in 0 until 30) {
      val s = hash(i)
      val p = (flow * 0.42 + s) % 1
      val r = 1.9 * (1 - p) + 0.55
      val a = s * 19 + p * 3.4
      put(r * cos(a), (hash(i + 50) - 0.5) * 1.9 * (1 - p) + 0.1, r * sin(a) * 0.75, p1, sin(p * PI) * cur[GATHER], 0.07 + 0.06 * (1 - p))
    }
    if (cur[DRIFT] > 0.01) {
      for (i in 0 until 14) {
        val s = hash(i + 9)
        val p = (flow * 0.09 + s) % 1
        val a = s * 23 + flow * 0.22
        val r = 1.28 + sin(flow + i) * 0.12
        put(r * cos(a), -1.25 + p * 2.7, r * sin(a) * 0.6, pale, sin(p * PI) * 0.75 * cur[DRIFT], 0.06)
      }
    }
    if (cur[STARS] > 0.01) for (i in 0 until 32) {
      val ring = i % 2
      val th = (i / 32.0) * PI * 2 * 2 + flow * (if (ring == 1) -0.5 else 0.62)
      val m = RINGS[ring]
      val x = 1.4 * cos(th)
      val z = 1.4 * sin(th)
      val tw = 0.5 + 0.5 * sin(flow * 3.1 + i * 1.7)
      put(m[0] * x + m[8] * z, m[1] * x + m[9] * z + 0.12, m[2] * x + m[10] * z, if (i % 3 == 0) white else if (i % 3 == 1) p1 else p2, (0.35 + 0.65 * tw) * cur[STARS], 0.09 + 0.07 * tw, tw * tw)
    }
    // the rays of each eye's glint, out past the eye's edge at its brightest
    if (alight > 0.004) for (side in 0..1) {
      val l = bright(along(side, 0.0))
      val (x, y, z) = model.eye
      val at = toward(place(gaze, v((if (side == 1) x else -x) + 0.034, y + 0.025, z + 0.08)), 0.5)
      put(at[0], at[1], at[2], WHITE, alight * l.pow(3) * 0.45, 0.17 + 0.17 * l, 1.0)
    }
    // tears: from each eye's lower corner, welling up, then running down and falling
    if (cur[TEARS] > 0.01) for (i in 0 until 6) {
      val side = i % 2
      val p = (flow * 0.32 + hash(i + 70)) % 1
      val from = place(head, if (side == 1) model.tear else flip3(model.tear))
      val fall = maxOf(0.0, p - 0.25) / 0.75
      put(
        from[0] + (if (side == 1) 1 else -1) * fall * 0.08, from[1] - 0.02 - fall * fall * 1.6, from[2] + 0.06, if (day) DAY_TEAR else TEAR,
        cur[TEARS] * min(1.0, p * 6) * (1 - fall), 0.09 + 0.06 * min(1.0, p * 4), 0.3,
      )
    }
    val b = (t - burst) / 1.1
    if (b >= 0 && b < 1) {
      for (i in 0 until 26) {
        val a = (i / 26.0) * PI * 2
        val r = 0.7 + b * 1.4
        put(r * cos(a), r * sin(a) * 0.9 + 0.1, 0.2, pale, (1 - b) * (1 - b), 0.11, 0.4)
      }
    }
    return f
  }
}

// ── OpenGL ES 2 ─────────────────────────────────────────────────────────────────────────────────────────────────

// Where its vertices go: an ear bends at its base (uEar: forward; uDroop: out), an eye's lids close (uOpen) and droop
// (uRed). The eyes are as if a little nearer (uLift), so the face never comes through them.
private const val MESH_VS = """
  attribute vec4 aPos, aShut, aSad, aNormal, aColor;
  uniform mat4 uModel, uView; uniform vec3 uEarAt, uEyeAt; uniform float uScale, uSide, uEar, uDroop, uEye, uLift;
  uniform mediump float uOpen, uRed; // mediump: the fragment shader's precision, as it uses it too
  varying vec3 vNormal, vColor, vWorld; varying vec2 vEye; varying float vKind, vSky;
  vec2 spin(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
  void main() {
    vec4 at = mix(aPos, mix(aShut, mix(aPos, aSad, uRed), uOpen), uEye) / uScale;
    vec3 p = at.xyz, n = aNormal.xyz;
    vEye = (p.xy - uEyeAt.xy) * vec2(uSide, 1.0) / vec2(0.113, 0.133); // from an eye's middle: -1 to 1 across, and up
    float ear = at.w * uEar, droop = at.w * -uDroop;
    p -= uEarAt;
    p.yz = spin(p.yz, ear); n.yz = spin(n.yz, ear);
    p.xy = spin(p.xy, droop); n.xy = spin(n.xy, droop);
    p += uEarAt;
    p.x *= uSide; n.x *= uSide;
    vec4 w = uModel * vec4(p, 1.0), near = uView * (w + vec4(0.0, 0.0, uLift, 0.0));
    vWorld = w.xyz; vNormal = (uModel * vec4(n, 0.0)).xyz; vColor = aColor.rgb; vSky = aColor.a;
    vKind = floor(aNormal.w * 127.5);
    gl_Position = uView * w;
    gl_Position.z = near.z / near.w * gl_Position.w;
  }"""

// Soft, as a toy's: a warm light from the top left, its shadows as warm, deeper where little of the sky's seen (vSky);
// the phase's second color filling from the right, a rim of its first, a sheen; the eyes and nose glossy. Asleep, the
// colors drain away to a moonlit grey (uSat), silver by day (uDay). In whole-system mode the eyes are alight (uGlowAmt)
// and sparkle (uStars: where in an eye each star is, how big and how bright).
private const val MESH_FS = """
  precision mediump float;
  varying vec3 vNormal, vColor, vWorld; varying vec2 vEye; varying float vKind, vSky;
  uniform vec3 uRim, uFill; uniform vec4 uStars[3];
  uniform float uDay, uSat, uLight, uRimAmt, uGlowAmt, uScan, uScanY, uOpen, uRed, uUnder;
  float star(vec2 p) { // four-pointed, in a little light of its own
    p = abs(p);
    return smoothstep(-0.02, 0.3, 1.0 - sqrt(p.x + 0.002) - sqrt(p.y + 0.002)) + 0.2 * exp(-6.0 * dot(p, p));
  }
  void main() {
    vec3 n = normalize(vNormal), v = normalize(vec3(0.0, 0.0, 7.0) - vWorld);
    vec3 key = normalize(vec3(-0.42, 0.65, 0.7)), fill = normalize(vec3(0.9, -0.1, 0.35));
    float lit = smoothstep(0.0, 0.92, dot(n, key) * 0.5 + 0.5) * mix(0.5, 1.0, vSky);
    float shine = max(dot(n, normalize(key + v)), 0.0), graze = clamp(1.0 - dot(n, v), 0.0, 1.0);
    vec3 grey = dot(vColor, vec3(0.3, 0.59, 0.11)) * vec3(0.9, 0.93, 1.16);
    vec3 base = mix(mix(grey, 0.34 + grey * vec3(0.66, 0.62, 0.62), uDay * step(vKind, 0.5)), vColor, uSat);
    base = mix(base, pow(dot(base, vec3(0.5, 0.35, 0.15)), 2.0) * vec3(1.05, 0.13, 0.18), uRed); // sad: its fur gone dark red
    vec3 dusk = mix(mix(vec3(0.4, 0.4, 0.56), vec3(0.56, 0.52, 0.74), uDay), mix(vec3(0.7, 0.36, 0.34), vec3(0.8, 0.45, 0.4), uDay), uSat); // its shadows
    vec3 c = base * mix(dusk, vec3(1.04), lit) * uLight;
    c += base * uFill * max(dot(n, fill), 0.0) * 0.1 * uLight;
    c += (pow(shine, 24.0) * 0.16 + pow(shine, 5.0) * 0.02) * uLight;
    c += uRim * uRimAmt * pow(graze, 4.0) * 0.5 * mix(0.35, 1.0, vSky);
    if (vKind > 0.5) c += pow(shine, 60.0) * uLight * (vKind < 1.5 ? 0.45 * uOpen : 0.75);
    // the orb's light on it from below: what faces down, and brightest along the edge of its jaw
    float low = (1.0 - smoothstep(-0.6, 0.3, vWorld.y)) * uUnder;
    vec3 lamp = uRim * mix(vec3(1.0), uRim, 0.75);
    c = mix(c, lamp * (0.5 + 0.65 * max(c.r, c.g)), min(low * 0.95 * pow(clamp(0.35 - 0.65 * n.y, 0.0, 1.0), 2.4), 0.92));
    c = mix(c, mix(lamp, uRim, 0.4) * 1.25, min(low * 0.6 * pow(graze, 2.0) * smoothstep(-0.1, 0.5, -n.y), 1.0));
    c += uRim * uScan * smoothstep(0.22, 0.0, abs(vWorld.y - uScanY)) * 0.55;
    if (vKind > 1.5 && vKind < 2.5) c = vec3(1.0); // a glint
    else if (vKind > 0.5 && vKind < 1.5) { // an eye: alight, a crescent of the orb's light low in it, gold (Relay's: lilac), then stars
      float moon = (1.0 - smoothstep(0.72, 1.04, length((vEye + vec2(0.0, 0.07)) / vec2(0.76, 0.78)))) *
        smoothstep(0.7, 1.22, length((vEye - vec2(0.0, 0.26)) / vec2(0.74, 0.7))) * (0.23 + 0.67 * uRimAmt);
      float relay = smoothstep(0.4, 0.9, uRim.b);
      vec3 deep = mix(vec3(0.76, 0.29, 0.03), vec3(0.45, 0.16, 0.76), relay), gold = mix(vec3(1.0, 0.76, 0.27), vec3(0.87, 0.66, 1.0), relay);
      vec3 glow = mix(mix(deep, gold, smoothstep(0.12, 0.6, moon)), vec3(1.0, 0.97, 0.88), 0.65 * smoothstep(0.6, 1.0, moon));
      c = mix(c, glow, smoothstep(0.0, 0.4, moon) * uGlowAmt * uOpen);
      for (int i = 0; i < 3; i++) c = mix(c, vec3(1.0), min(star((vEye * vec2(0.85, 1.0) - uStars[i].xy) / uStars[i].z) * uStars[i].w, 1.0));
    }
    gl_FragColor = vec4(c, 1.0);
  }"""

// Points of light: a bright core in a soft halo, and for a star (aSpark), four rays. They add to what's behind them; by day
// (uDay), as nothing can be added to white, they cover it
private const val DOT_VS = """
  attribute vec3 aPos; attribute vec4 aColor; attribute float aSize, aSpark;
  uniform mat4 uView; uniform float uPx;
  varying vec4 vColor; varying float vSpark;
  void main() { vec4 p = uView * vec4(aPos, 1.0); gl_Position = p; gl_PointSize = aSize * uPx / p.w; vColor = aColor; vSpark = aSpark; }"""

private const val DOT_FS = """
  precision mediump float;
  varying vec4 vColor; varying float vSpark; uniform float uDay;
  void main() {
    vec2 c = (gl_PointCoord - 0.5) * 2.0;
    float d = dot(c, c);
    float a = exp(-d * 16.0) + exp(-d * 3.5) * 0.4;
    a += vSpark * (exp(-abs(c.x) * 26.0 - abs(c.y) * 2.8) + exp(-abs(c.y) * 26.0 - abs(c.x) * 2.8));
    a *= smoothstep(1.0, 0.7, max(abs(c.x), abs(c.y))) * vColor.a;
    a = mix(a, min(a, 1.0), uDay);
    gl_FragColor = vec4(vColor.rgb * a, a * mix(0.75, 1.0, uDay));
  }"""

/** An attribute's part of a vertex: `size` numbers of a `type`, from its byte `at`. A byte's counts as 0 to 1, or -1 to 1. */
private class Attr(val name: String, val size: Int, val type: Int, val at: Int)

private class Program(vs: String, fs: String) {
  val id = GLES20.glCreateProgram()
  private val locs = HashMap<String, Int>()

  init {
    for ((type, src) in listOf(GLES20.GL_VERTEX_SHADER to vs, GLES20.GL_FRAGMENT_SHADER to fs)) {
      val s = GLES20.glCreateShader(type)
      GLES20.glShaderSource(s, src)
      GLES20.glCompileShader(s)
      val ok = IntArray(1)
      GLES20.glGetShaderiv(s, GLES20.GL_COMPILE_STATUS, ok, 0)
      if (ok[0] == 0) error(GLES20.glGetShaderInfoLog(s))
      GLES20.glAttachShader(id, s)
    }
    GLES20.glBindAttribLocation(id, 0, "aPos") // always an array's, as the first should be
    GLES20.glLinkProgram(id)
    val ok = IntArray(1)
    GLES20.glGetProgramiv(id, GLES20.GL_LINK_STATUS, ok, 0)
    if (ok[0] == 0) error(GLES20.glGetProgramInfoLog(id))
  }

  fun at(name: String) = locs.getOrPut(name) { if (name[0] == 'a') GLES20.glGetAttribLocation(id, name) else GLES20.glGetUniformLocation(id, name) }

  /** Each attribute, from the bound buffer, `stride` bytes a vertex. */
  fun attributes(stride: Int, list: List<Attr>) {
    for (a in list) {
      val l = at(a.name)
      if (l < 0) continue
      GLES20.glEnableVertexAttribArray(l)
      GLES20.glVertexAttribPointer(l, a.size, a.type, a.type == GLES20.GL_BYTE || a.type == GLES20.GL_UNSIGNED_BYTE, stride, a.at)
    }
  }

  fun done(list: List<Attr>) {
    for (a in list) at(a.name).let { if (it >= 0) GLES20.glDisableVertexAttribArray(it) }
  }
}

/** A part's, as FoxPart has them. */
private fun meshAttrs(p: FoxPart) = List(p.places) { Attr(listOf("aPos", "aShut", "aSad")[it], 4, GLES20.GL_SHORT, it * 8) } +
  Attr("aNormal", 4, GLES20.GL_BYTE, p.places * 8) + Attr("aColor", 4, GLES20.GL_UNSIGNED_BYTE, p.places * 8 + 4)

private val DOT_ATTRS = listOf(Attr("aPos", 3, GLES20.GL_FLOAT, 0), Attr("aColor", 4, GLES20.GL_FLOAT, 12), Attr("aSize", 1, GLES20.GL_FLOAT, 28), Attr("aSpark", 1, GLES20.GL_FLOAT, 32))

private fun direct(n: Int): FloatBuffer = ByteBuffer.allocateDirect(n * 4).order(ByteOrder.nativeOrder()).asFloatBuffer()

/** The fox's GPU side, on the GL thread with its context current: the parts' buffers, the two programs, a frame drawn. */
private class FoxGl(model: FoxModel) {
  private val mesh = Program(MESH_VS, MESH_FS)
  private val dots = Program(DOT_VS, DOT_FS)

  /** A part as it's drawn: on both `sides` or the right alone, with the head or the eyes, as if `lift` nearer. */
  private inner class Drawn(val part: FoxPart, val sides: List<Int>, val eye: Boolean, val lift: Float) {
    val attrs = meshAttrs(part)
    val verts = buffer(GLES20.GL_ARRAY_BUFFER, part.verts)
    val faces = buffer(GLES20.GL_ELEMENT_ARRAY_BUFFER, part.faces)
    val count = part.faces.capacity() / 2
  }

  private val parts = listOf(
    Drawn(model.head, listOf(1, 0), false, 0f),
    Drawn(model.eyes, listOf(1, 0), true, 0.03f),
    Drawn(model.glints, listOf(1), true, 0.04f),
  )
  private val dotBuffer = buffer(GLES20.GL_ARRAY_BUFFER, null)
  private val dotData = direct(MAX_POINTS * 9)

  init {
    GLES20.glEnable(GLES20.GL_DEPTH_TEST)
    GLES20.glEnable(GLES20.GL_CULL_FACE)
    GLES20.glUseProgram(mesh.id)
    GLES20.glUniform1f(mesh.at("uScale"), model.scale)
    for ((name, p) in listOf("uEarAt" to model.ear, "uEyeAt" to model.eye))
      GLES20.glUniform3f(mesh.at(name), p[0].toFloat(), p[1].toFloat(), p[2].toFloat())
  }

  private fun buffer(kind: Int, data: ByteBuffer?): Int {
    val id = IntArray(1)
    GLES20.glGenBuffers(1, id, 0)
    GLES20.glBindBuffer(kind, id[0])
    if (data != null) GLES20.glBufferData(kind, data.capacity(), data, GLES20.GL_STATIC_DRAW)
    return id[0]
  }

  fun draw(f: FoxFrame, w: Int, h: Int) {
    GLES20.glViewport(0, 0, w, h)
    // depth writes back on first: the points left them off, and a clear doesn't clear what's masked (WebGL's depth
    // buffer starts each frame cleared; this one is kept, and the head would fail the depth test against the last)
    GLES20.glDepthMask(true)
    GLES20.glClearColor(0f, 0f, 0f, 0f)
    GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT or GLES20.GL_DEPTH_BUFFER_BIT)

    val m = mesh
    GLES20.glUseProgram(m.id)
    GLES20.glDisable(GLES20.GL_BLEND)
    GLES20.glUniformMatrix4fv(m.at("uView"), 1, false, f.view, 0)
    GLES20.glUniform3fv(m.at("uRim"), 1, f.rim, 0)
    GLES20.glUniform3fv(m.at("uFill"), 1, f.fill, 0)
    GLES20.glUniform1f(m.at("uDay"), f.day)
    GLES20.glUniform1f(m.at("uSat"), f.sat)
    GLES20.glUniform1f(m.at("uLight"), f.light)
    GLES20.glUniform1f(m.at("uRimAmt"), f.rimAmt)
    GLES20.glUniform1f(m.at("uGlowAmt"), f.glowAmt)
    GLES20.glUniform1f(m.at("uRed"), f.red)
    GLES20.glUniform1f(m.at("uUnder"), f.under)
    GLES20.glUniform1f(m.at("uScan"), f.scan)
    GLES20.glUniform1f(m.at("uScanY"), f.scanY)
    GLES20.glUniform1f(m.at("uOpen"), f.open)
    GLES20.glUniform1f(m.at("uDroop"), f.droop)
    for (p in parts) {
      GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, p.verts)
      GLES20.glBindBuffer(GLES20.GL_ELEMENT_ARRAY_BUFFER, p.faces)
      m.attributes(p.part.stride, p.attrs)
      GLES20.glUniformMatrix4fv(m.at("uModel"), 1, false, if (p.eye) f.gaze else f.head, 0)
      GLES20.glUniform1f(m.at("uEye"), if (p.eye) 1f else 0f)
      GLES20.glUniform1f(m.at("uLift"), p.lift)
      for (side in p.sides) {
        GLES20.glUniform1f(m.at("uSide"), if (side == 1) 1f else -1f)
        GLES20.glUniform1f(m.at("uEar"), f.ears[side])
        if (p.eye) GLES20.glUniform4fv(m.at("uStars"), 3, f.stars, side * 12)
        GLES20.glFrontFace(if (side == 1) GLES20.GL_CCW else GLES20.GL_CW) // mirrored, what went around one way goes around the other
        GLES20.glDrawElements(GLES20.GL_TRIANGLES, p.count, GLES20.GL_UNSIGNED_SHORT, 0)
      }
    }
    for (p in parts) m.done(p.attrs)

    if (f.pointCount == 0) return
    val d = dots
    GLES20.glUseProgram(d.id)
    GLES20.glEnable(GLES20.GL_BLEND)
    GLES20.glBlendFunc(GLES20.GL_ONE, GLES20.GL_ONE_MINUS_SRC_ALPHA)
    GLES20.glDepthMask(false)
    GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, dotBuffer)
    dotData.clear()
    dotData.put(f.points, 0, f.pointCount * 9).position(0)
    GLES20.glBufferData(GLES20.GL_ARRAY_BUFFER, f.pointCount * 9 * 4, dotData, GLES20.GL_DYNAMIC_DRAW)
    d.attributes(9 * 4, DOT_ATTRS)
    GLES20.glUniformMatrix4fv(d.at("uView"), 1, false, f.view, 0)
    GLES20.glUniform1f(d.at("uPx"), f.px)
    GLES20.glUniform1f(d.at("uDay"), f.day)
    GLES20.glDrawArrays(GLES20.GL_POINTS, 0, f.pointCount)
    d.done(DOT_ATTRS)
  }
}

/** An OpenGL ES 2 context drawing to a SurfaceTexture: with 4× multisampling (fox3d.js's antialias) where there's one. */
private class Egl(texture: SurfaceTexture) {
  private val display: EGLDisplay = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
  private var context: EGLContext = EGL14.EGL_NO_CONTEXT
  private var surface: EGLSurface = EGL14.EGL_NO_SURFACE

  init {
    try {
      val version = IntArray(2)
      check(EGL14.eglInitialize(display, version, 0, version, 1)) { "eglInitialize: ${EGL14.eglGetError()}" }
      val config = choose(4) ?: choose(0) ?: error("no EGL config")
      context = EGL14.eglCreateContext(display, config, EGL14.EGL_NO_CONTEXT, intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE), 0)
      check(context != EGL14.EGL_NO_CONTEXT) { "eglCreateContext: ${EGL14.eglGetError()}" }
      surface = EGL14.eglCreateWindowSurface(display, config, texture, intArrayOf(EGL14.EGL_NONE), 0)
      check(surface != EGL14.EGL_NO_SURFACE) { "eglCreateWindowSurface: ${EGL14.eglGetError()}" }
      check(EGL14.eglMakeCurrent(display, surface, surface, context)) { "eglMakeCurrent: ${EGL14.eglGetError()}" }
    } catch (e: Exception) {
      release()
      throw e
    }
  }

  private fun choose(samples: Int): EGLConfig? {
    val attrs = intArrayOf(
      EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8, EGL14.EGL_DEPTH_SIZE, 16,
      EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL14.EGL_SAMPLE_BUFFERS, if (samples > 0) 1 else 0, EGL14.EGL_SAMPLES, samples,
      EGL14.EGL_NONE,
    )
    val configs = arrayOfNulls<EGLConfig>(1)
    val n = IntArray(1)
    return if (EGL14.eglChooseConfig(display, attrs, 0, configs, 0, 1, n, 0) && n[0] > 0) configs[0] else null
  }

  /** Shows what was drawn; false if the context is lost. */
  fun swap() = EGL14.eglSwapBuffers(display, surface)

  // Not eglTerminate: the display is the process's, which Android's own drawing uses too
  fun release() {
    EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
    if (surface != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(display, surface)
    if (context != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(display, context)
    surface = EGL14.EGL_NO_SURFACE
    context = EGL14.EGL_NO_CONTEXT
  }
}

/**
 * The fox's view: a see-through TextureView, drawn on a thread of its own ("fox"), a frame for each of the screens'
 * (frame()), so it stops with them when the app's off the screen. `failed` is told, on the main thread, when OpenGL
 * can't start.
 */
class FoxView(context: Context, private val failed: () -> Unit) : TextureView(context), TextureView.SurfaceTextureListener {
  private val thread = HandlerThread("fox").also { it.start() }
  private val gl = Handler(thread.looper)
  @Volatile private var input: FoxInput? = null
  @Volatile private var nanos = 0L
  private val queued = AtomicBoolean()
  // the GL thread's
  private var texture: SurfaceTexture? = null
  private var egl: Egl? = null
  private var gpu: FoxGl? = null
  private var w = 0
  private var h = 0
  private var last = 0L
  private val model by lazy { FoxModel(resources.openRawResource(R.raw.fox).use { it.readBytes() }) }
  private val mind by lazy { FoxMind(model) }
  private var drawn: Any? = null // with animations off, or settled out of focus: what the last frame showed, so it's drawn again only when that changes

  init {
    isOpaque = false
    surfaceTextureListener = this
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO // a picture: the orb says what it does (fox3d.js's aria-hidden)
  }

  /** A frame of the screens' at `nanos` (Compose's frame time): drawn on the fox's thread, at most one waiting. */
  fun frame(nanos: Long, input: FoxInput) {
    this.input = input
    this.nanos = nanos
    if (queued.compareAndSet(false, true)) gl.post {
      queued.set(false)
      render()
    }
  }

  private fun start() {
    val st = texture ?: return
    try {
      egl = Egl(st)
      gpu = FoxGl(model)
      drawn = null
      render()
    } catch (e: Exception) {
      Log.w("Foxhole", "fox: $e")
      stop()
      texture = null
      post { failed() }
    }
  }

  private fun stop() {
    gpu = null
    egl?.release()
    egl = null
  }

  private fun render() {
    val e = egl ?: return
    val g = gpu ?: return
    val i = input ?: return
    if (w <= 0 || h <= 0) return
    val n = nanos
    val dt = if (last == 0L) 0.0 else ((n - last) / 1e9).coerceIn(0.0, 0.05)
    if (n - last > 1_000_000_000) mind.rest() // off the screen till now, with no frames
    last = n
    if (i.still || mind.settled(i)) {
      val shows = listOf(i.mood, i.a1, i.a2, i.day, w, h)
      if (shows == drawn) return
      drawn = shows
    } else drawn = null
    g.draw(mind.step(dt, i, w, h), w, h)
    if (!e.swap()) {
      // the context lost (EGL_CONTEXT_LOST): made anew, on the same surface
      Log.w("Foxhole", "fox: eglSwapBuffers: ${EGL14.eglGetError()}")
      stop()
      start()
    }
  }

  override fun onSurfaceTextureAvailable(st: SurfaceTexture, width: Int, height: Int) {
    gl.post {
      texture = st
      w = width
      h = height
      start()
    }
  }

  override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, width: Int, height: Int) {
    gl.post {
      w = width
      h = height
      drawn = null
      render()
    }
  }

  // The surface goes once the GL thread's done with it
  override fun onSurfaceTextureDestroyed(st: SurfaceTexture): Boolean {
    val done = CountDownLatch(1)
    val posted = gl.post {
      stop()
      texture = null
      done.countDown()
    }
    if (posted) done.await(1, TimeUnit.SECONDS)
    return true
  }

  override fun onSurfaceTextureUpdated(st: SurfaceTexture) {}

  /** For good: its context and its thread go. */
  fun release() {
    gl.post {
      stop()
      thread.quitSafely()
    }
  }
}

/**
 * Where a finger is on the screen (FoxholeActivity's touches, in the screen's pixels): what the fox, awake, looks
 * toward, as the window's does the pointer, for a moment after the finger's lifted too.
 */
object Gaze {
  @Volatile var x = 0f
    private set
  @Volatile var y = 0f
    private set
  @Volatile var down = false
    private set
  @Volatile private var upAt = 0L

  fun touched(e: MotionEvent) {
    when (e.actionMasked) {
      MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE -> {
        x = e.rawX
        y = e.rawY
        down = true
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
        down = false
        upAt = SystemClock.uptimeMillis()
      }
    }
  }

  /** Whether the fox still looks where the finger was: while it's down, and 1.2 s after. */
  val looking get() = down || SystemClock.uptimeMillis() - upAt < 1200
}

/**
 * The fox, over the orb (style.css .fox3d: 150% of the orb, centered, 4% higher), in its `mood`, in the palette's
 * colors. `failed`: OpenGL couldn't start (the orb shows its power sign instead).
 */
@Composable
fun Fox(mood: FoxMood, modifier: Modifier, failed: () -> Unit) {
  val p = LocalPalette.current
  val ctx = LocalContext.current
  val palette by rememberUpdatedState(p) // another theme's is another
  val mood by rememberUpdatedState(mood)
  val failed by rememberUpdatedState(failed)
  val view = remember { FoxView(ctx) { failed() } }
  DisposableEffect(view) { onDispose { view.release() } }
  AndroidView({ view }, modifier)
  LaunchedEffect(view) {
    val at = IntArray(2)
    val screen = ctx.resources.displayMetrics
    while (true) withFrameNanos { n ->
      var lookX = 0.0
      var lookY = 0.0
      var perk = 0.0
      if (Gaze.looking && view.width > 0) {
        view.getLocationOnScreen(at)
        val cx = at[0] + view.width / 2f
        val cy = at[1] + view.height / 2f
        // across the screen (the window's: 420 px and 320 px from it, in a window about 900 by 800)
        lookX = ((Gaze.x - cx) / (screen.widthPixels / 2f)).coerceIn(-1f, 1f).toDouble()
        lookY = ((Gaze.y - cy) / (screen.heightPixels * 0.4f)).coerceIn(-1f, 1f).toDouble()
        // a finger on the orb (its middle 4% of it below the view's), as the pointer over it
        val d = view.width / 1.5f
        if (Gaze.down && kotlin.math.hypot(Gaze.x - cx, Gaze.y - (cy + d * 0.04f)) < d / 2) perk = 1.0
      }
      val c = palette
      view.frame(
        n,
        FoxInput(
          mood, c.a1.toArgb(), c.a2.toArgb(), !ValueAnimator.areAnimatorsEnabled(), lookX, lookY, perk, view.hasWindowFocus(),
          c.light, c.d1.toArgb(), c.d2.toArgb(),
        ),
      )
    }
  }
}

/** The fox's mood for the orb's phase: sad without Firefox's VPN, lost with no internet (fox3d.js phaseNow). */
fun foxMood(phase: Phase, lost: Boolean, unentitled: Boolean) = when {
  phase == Phase.OFF && unentitled -> FoxMood.SAD
  (phase == Phase.ON || phase == Phase.GLOBAL) && lost -> FoxMood.LOST
  phase == Phase.BUSY -> FoxMood.BUSY
  phase == Phase.ON -> FoxMood.ON
  phase == Phase.GLOBAL -> FoxMood.GLOBAL
  else -> FoxMood.OFF
}

