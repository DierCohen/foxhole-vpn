package io.github.diercohen.foxhole.ui

import android.content.res.Configuration
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The theme (Look.kt) and its colors (Theme.kt), which are the window's. */
class LookTest {
  @Test
  fun picksTheLook() {
    for (night in listOf(true, false)) {
      assertFalse(Look.isLight("dark", night))
      assertTrue(Look.isLight("light", night))
      assertEquals(!night, Look.isLight("system", night))
    }
    assertFalse("nothing there is: as none picked", Look.isLight("blue", false))
  }

  @Test
  fun readsTheDevicesLook() {
    val phone = Configuration.UI_MODE_TYPE_NORMAL
    assertTrue(Look.isNight(phone or Configuration.UI_MODE_NIGHT_YES))
    assertFalse(Look.isNight(phone or Configuration.UI_MODE_NIGHT_NO))
    assertTrue("not said: dark, as Foxhole's own", Look.isNight(phone or Configuration.UI_MODE_NIGHT_UNDEFINED))
    // a TV has no such setting, and says it's light
    for (says in listOf(Configuration.UI_MODE_NIGHT_NO, Configuration.UI_MODE_NIGHT_YES)) assertTrue(Look.isNight(Configuration.UI_MODE_TYPE_TELEVISION or says))
  }

  /** style.css's tokens in the block that starts with `selector`: hex, "r g b" and rgba() ones. */
  private fun tokens(selector: String): Map<String, Color> {
    val css = File("../../../gui/renderer/style.css").readText()
    val block = css.substringAfter("\n$selector {").substringBefore("\n}").replace(Regex("""/\*.*?\*/""", RegexOption.DOT_MATCHES_ALL), "")
    return Regex("""--([\w-]+):\s*([^;]+);""").findAll(block).mapNotNull { m ->
      val v = m.groupValues[2].trim()
      val hex = Regex("""#([0-9a-f]{3}|[0-9a-f]{6})""").matchEntire(v)?.groupValues?.get(1)?.let { if (it.length == 3) it.map { c -> "$c$c" }.joinToString("") else it }
      val rgb = Regex("""(?:rgba?\()?(\d+)[ ,]+(\d+)[ ,]+(\d+)(?:, ([\d.]+))?\)?""").matchEntire(v)?.groupValues
      when {
        hex != null -> m.groupValues[1] to Color(0xFF000000 or hex.toLong(16))
        rgb != null -> m.groupValues[1] to Color(rgb[1].toInt(), rgb[2].toInt(), rgb[3].toInt()).copy(alpha = rgb[4].ifEmpty { "1" }.toFloat())
        else -> null
      }
    }.toMap()
  }

  @Test
  fun hasTheWindowsColors() {
    for ((css, p) in listOf(tokens(":root") to Palette(), tokens(":root[data-theme=\"light\"]") to Palette(light = true))) {
      val ours = mapOf(
        "bg" to p.bg, "ink" to p.ink, "ink-2" to p.ink2, "ink-3" to p.ink3, "ink-4" to p.ink4, "line" to p.line, "line-2" to p.line2,
        "mint" to p.mint, "sky" to p.sky, "violet" to p.violet, "amber" to p.amber, "rose" to p.rose,
        "cf-ink" to p.cfInk, "cf-2-ink" to p.cf2Ink, "relay-ink" to p.relayInk,
        "mint-pale" to p.mintPale, "rose-pale" to p.rosePale, "amber-pale" to p.amberPale, "fox-pale" to p.foxPale, "relay-pale" to p.relayPale, "cf-pale" to p.cfPale,
        "veil" to p.veil(1f), "shade" to p.shade(1f), "well" to p.well(1f), "dim" to p.dim(1f), "page" to p.page(), "toward" to p.toward, "bead" to p.bead,
      ) + if (p.light) mapOf("mint-ink" to p.mintInk, "amber-ink" to p.amberInk, "rose-ink" to p.roseInk, "fox-ink" to p.foxInk) else emptyMap()
      for ((name, color) in ours) assertEquals("--$name, ${if (p.light) "light" else "dark"}", css[name], color)
    }
  }

  private fun state(vararg set: Pair<String, Any>) = State.parse(JSONObject().put("countries", JSONArray()).put("accounts", JSONArray()).also { o -> set.forEach { (k, v) -> o.put(k, v) } })

  private val states = mapOf(
    "off" to state(), "busy" to state("busy" to true), "on" to state("active" to "NL"), "global" to state("active" to "NL", "global" to "NL", "globalOn" to true),
    "relay" to state("active" to RELAY, "relayOn" to true), "lost" to state("active" to "NL", "lost" to "wifi"), "unentitled" to state("entitled" to false),
  )

  private fun contrast(a: Color, b: Color): Float {
    val (hi, lo) = listOf(a.luminance(), b.luminance()).sortedDescending()
    return (hi + 0.05f) / (lo + 0.05f)
  }

  @Test
  fun canBeReadByDay() {
    val grounds = listOf(Color.White, Palette(light = true).bg)
    for (ground in grounds) {
      for (red in listOf(false, true)) Palette(red, light = true).run {
        for (c in listOf(mintInk, amberInk, roseInk, foxInk, cfInk, cf2Ink, relayInk, mintPale, rosePale, amberPale, foxPale, relayPale, cfPale))
          assertTrue("$c on $ground: ${contrast(c, ground)}", contrast(c, ground) >= 4.5f) // small words
      }
      for ((name, s) in states) tonesFor(s, light = true).run {
        for (c in listOf(d1, d2)) assertTrue("$name: $c on $ground: ${contrast(c, ground)}", contrast(c, ground) >= 3f) // the big status, icons, lines
      }
    }
  }

  @Test
  fun eachPhaseHasItsColors() {
    for (light in listOf(false, true)) {
      val all = states.mapValues { tonesFor(it.value, light) }
      assertEquals("each its own", all.size, all.values.map { it.a1 to it.a2 }.toSet().size)
      for (t in all.values) if (!light) assertEquals("by night the words' are the phase's own", t.a1 to t.a2, t.d1 to t.d2) else assertNotEquals(t.a1, t.d1)
    }
  }

  @Test
  fun readsThePick() {
    assertEquals("light", state("settings" to JSONObject().put("theme", "light")).settings.theme)
    assertEquals("a core from before there was one", null, state().settings.theme)
  }

  @Test
  fun theFoxIsLitByDay() {
    for (mood in FoxMood.entries) assertEquals(mood.goal.size, mood.goal(true).size)
    assertTrue(FoxMood.OFF.goal(false) contentEquals FoxMood.OFF.goal)
    assertFalse("asleep, it's lit by the day round it", FoxMood.OFF.goal(true) contentEquals FoxMood.OFF.goal)
  }
}
