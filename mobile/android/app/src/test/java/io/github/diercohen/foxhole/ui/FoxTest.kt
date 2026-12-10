package io.github.diercohen.foxhole.ui

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer
import java.util.Base64
import kotlin.random.Random

/** The fox (Fox.kt): its model, the window's own, and its mind, a frame at a time, without a GPU. */
class FoxTest {
  private val model = FoxModel(File("src/main/res/raw/fox.bin").readBytes())
  private val dt = 1.0 / 60
  private val orange = 0xFFFF7A1A.toInt()
  private val violet = 0xFF8B5CFF.toInt()

  private fun input(mood: FoxMood, still: Boolean = false, lookX: Double = 0.0, lookY: Double = 0.0) =
    FoxInput(mood, orange, violet, still, lookX, lookY)

  private fun FoxMind.run(mood: FoxMood, seconds: Double, still: Boolean = false): FoxFrame {
    var f = step(dt, input(mood, still), 600, 600)
    repeat((seconds / dt).toInt()) { f = step(dt, input(mood, still), 600, 600) }
    return f
  }

  @Test
  fun hasTheWindowsModel() {
    // gui/fox-model.mjs writes both
    val window = File("../../../gui/renderer/foxmodel.js").readText()
    fun found(re: String) = checkNotNull(Regex(re).find(window)) { re }.groupValues.drop(1)
    assertEquals(found("scale: (\\d+)")[0].toFloat(), model.scale)
    for ((name, p) in listOf("ear" to model.ear, "eye" to model.eye, "tear" to model.tear))
      assertArrayEquals(name, found("\n  $name: \\[([^]]*)]")[0].split(",").map { it.toDouble() }.toDoubleArray(), p, 1e-6)
    fun ByteBuffer.all() = ByteArray(capacity()).also { duplicate().get(it) }
    for ((name, p) in listOf("head" to model.head, "eyes" to model.eyes, "glints" to model.glints)) {
      val (count, verts, faces) = found("$name: \\{ count: (\\d+), verts: \"([^\"]*)\", faces: \"([^\"]*)\"")
      assertArrayEquals(name, Base64.getDecoder().decode(verts), p.verts.all())
      assertArrayEquals(name, Base64.getDecoder().decode(faces), p.faces.all())
      // whole vertices, and no triangle of one that isn't there
      assertEquals(name, 0, p.verts.capacity() % p.stride)
      assertEquals(name, count.toInt(), p.faces.capacity() / 2)
      val corners = p.faces.duplicate().order(p.faces.order()).asShortBuffer()
      assertTrue(name, (0 until corners.capacity()).all { corners[it] in 0 until p.verts.capacity() / p.stride })
    }
  }

  @Test
  fun settlesInEachMood() {
    for (mood in FoxMood.entries) {
      val f = FoxMind(model, Random(1)).also { it.run(FoxMood.OFF, 1.0) }.run(mood, 8.0)
      assertEquals("$mood droop", mood.goal[3], f.droop.toDouble(), 1e-3)
      assertEquals("$mood sat", mood.goal[5], f.sat.toDouble(), 1e-3)
      assertEquals("$mood light", mood.goal[6], f.light.toDouble(), 1e-3)
      assertEquals("$mood glow", mood.goal[8], f.glowAmt.toDouble(), 1e-3)
      assertEquals("$mood under", mood.goal[9], f.under.toDouble(), 1e-3)
      assertEquals("$mood scan", mood.goal[10], f.scan.toDouble(), 1e-3)
      assertEquals("$mood tears", mood.goal[18], f.red.toDouble(), 1e-3)
    }
  }

  @Test
  fun popsOnceConnected() {
    // connecting, then connected: a pop and a burst of light
    val fox = FoxMind(model, Random(1))
    fox.run(FoxMood.BUSY, 2.0)
    assertEquals(-9.0, fox.burst, 0.0)
    fox.step(dt, input(FoxMood.ON), 600, 600)
    assertTrue(fox.burst > 0)
    assertTrue(fox.frame.pointCount >= 26) // the burst's ring
    // straight from off (the core's state as the app opens), none
    val other = FoxMind(model, Random(1))
    other.run(FoxMood.OFF, 1.0)
    other.run(FoxMood.ON, 1.0)
    assertEquals(-9.0, other.burst, 0.0)
    assertEquals(0.0, other.pop, 0.0)
  }

  @Test
  fun holdsStillWithAnimationsOff() {
    // the mood's pose at once, its eyes open, facing ahead wherever it's told to look, no pop
    val fox = FoxMind(model, Random(1))
    fox.run(FoxMood.BUSY, 1.0, still = true)
    var f = fox.step(dt, FoxInput(FoxMood.ON, orange, violet, true, 1.0, 1.0, 1.0), 600, 600)
    assertEquals(1f, f.sat)
    repeat(600) { f = fox.step(dt, FoxInput(FoxMood.ON, orange, violet, true, 1.0, 1.0, 1.0), 600, 600) }
    assertEquals(1f, f.open)
    assertEquals(0.0, fox.pop, 0.0)
    val ahead = FoxMind(model, Random(1)).run(FoxMood.ON, 0.0, still = true)
    assertTrue(f.head.indices.all { kotlin.math.abs(f.head[it] - ahead.head[it]) < 1e-6 })
  }

  @Test
  fun sparklesInWholeSystemMode() {
    fun FoxMind.seen(mood: FoxMood) = run(mood, 8.0).let { List(200) { step(dt, input(mood), 600, 600).stars.copyOf() } } // past one 3.2 s round
    val whole = FoxMind(model, Random(1)).seen(FoxMood.GLOBAL)
    for (star in 0 until 6) {
      val bright = whole.map { it[star * 4 + 3] }
      assertTrue("$star: ${bright.min()} to ${bright.max()}", bright.min() < 0.01f && bright.max() > 0.95f)
      assertTrue(whole.all { it[star * 4 + 2] > 0.1f }) // the shader divides by its size
    }
    for (stars in FoxMind(model, Random(1)).seen(FoxMood.ON)) for (star in 0 until 6) assertEquals(0f, stars[star * 4 + 3], 1e-3f)
  }

  @Test
  fun slowsToAStopOutOfFocusAndPicksUpAgain() {
    // how fast the first of the ring's stars goes around (radians a second), frame by frame
    fun FoxMind.speeds(focused: Boolean, seconds: Double): List<Double> {
      val at = FoxInput(FoxMood.GLOBAL, orange, violet, false, focused = focused)
      var was = step(dt, at, 600, 600).points.copyOf(3)
      return List((seconds / dt).toInt()) {
        val now = step(dt, at, 600, 600).points.copyOf(3)
        val moved = kotlin.math.sqrt((0 until 3).sumOf { (now[it] - was[it]).toDouble().let { d -> d * d } }) / 1.4
        was = now
        moved / dt
      }
    }
    fun smooth(speeds: List<Double>) = assertTrue(speeds.zipWithNext().all { (a, b) -> kotlin.math.abs(a - b) < 0.02 }) // a jump: 0.62 at once
    val out = FoxInput(FoxMood.GLOBAL, orange, violet, false, focused = false)
    val fox = FoxMind(model, Random(1)).also { it.run(FoxMood.GLOBAL, 8.0) }
    val slowing = fox.speeds(false, 4.0)
    assertEquals(0.62, slowing.first(), 0.01)
    assertTrue(slowing[(2.0 / dt).toInt()] > 0.1) // still going after 2 s
    assertEquals(0.0, slowing.last(), 1e-9)
    assertTrue("nothing more to draw", (0 until 60).any { fox.settled(out).also { fox.step(dt, out, 600, 600) } })
    val starting = fox.speeds(true, 3.0)
    assertTrue(starting.first() < 0.01 && starting[(1.0 / dt).toInt()] < 0.5)
    assertEquals(0.62, starting.last(), 0.01)
    assertTrue(!fox.settled(out))
    // back before it's stopped: it goes on from the speed it has
    val back = fox.speeds(false, 1.5) + fox.speeds(true, 3.0)
    assertTrue(back.min() > 0.2)
    for (speeds in listOf(slowing, starting, back)) smooth(speeds)
    // off the screen and back: from a stop, smoothly too
    fox.rest()
    val again = fox.speeds(true, 3.0)
    assertTrue(again.first() < 0.01)
    smooth(again)
    // out of focus, a change of mood is still drawn, then it stops again
    fox.speeds(false, 5.0)
    val off = FoxInput(FoxMood.OFF, orange, violet, false, focused = false)
    assertTrue(!fox.settled(off))
    repeat((10 / dt).toInt()) { if (!fox.settled(off)) fox.step(dt, off, 600, 600) }
    assertTrue(fox.settled(off))
    assertEquals(FoxMood.OFF.goal[5], fox.frame.sat.toDouble(), 2e-3)
  }

  @Test
  fun staysInViewWhateverItDoes() {
    val r = Random(7)
    for (mood in FoxMood.entries) {
      val fox = FoxMind(model, Random(2))
      repeat(1200) {
        val f = fox.step(dt * r.nextDouble(0.0, 3.0), input(if (it % 300 < 150) mood else FoxMood.BUSY, lookX = r.nextDouble(-1.0, 1.0), lookY = r.nextDouble(-1.0, 1.0)), 673, 673)
        for (m in listOf(f.view, f.head, f.gaze, f.ears)) assertTrue(m.all { v -> v.isFinite() })
        assertTrue(f.points.take(f.pointCount * 9).all { v -> v.isFinite() })
        // the head's middle, seen: in the clip space's middle half
        val x = f.view[0] * f.head[12] + f.view[8] * f.head[14] + f.view[12]
        val y = f.view[5] * f.head[13] + f.view[9] * f.head[14] + f.view[13]
        val w = f.view[3] * f.head[12] + f.view[7] * f.head[13] + f.view[11] * f.head[14] + f.view[15]
        assertTrue("$mood: ${x / w}, ${y / w}", kotlin.math.abs(x / w) < 0.5 && kotlin.math.abs(y / w) < 0.5)
      }
    }
  }
}
