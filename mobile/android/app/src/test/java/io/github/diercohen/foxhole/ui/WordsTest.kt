package io.github.diercohen.foxhole.ui

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assume.assumeTrue
import org.junit.Test

/** Words' t and tr: fa.js's foxholeWords and app.js's tr(), on a table of their own, then on Persian's (prepare.mjs's). */
class WordsTest {
  private val table = JSONObject()
    .put("words", JSONObject()
      .put("Couldn't update: {}", "UPDATE FAILED: {}")
      .put("the server didn't answer", "NO ANSWER")
      .put("{} left", "{} LEFT")
      .put("Connected to {} through {}", "THROUGH {1} TO {0}")
      .put("Germany", "DEUTSCHLAND")
      .put("Version {} is out. <span class=\"link\" id=\"get-update\">Download it</span>", "OUT: {}. <span class=\"link\" id=\"get-update\">GET</span>"))
    .put("countries", JSONObject().put("DE", "DEUTSCHLAND"))
    .toString()
  private val w = Words.of("xx", table)

  @Test fun t() {
    assertEquals("4 GB LEFT", w.t("{} left", "4 GB"))
    assertEquals("THROUGH relay TO Germany", w.t("Connected to {} through {}", "Germany", "relay"))
    assertEquals("  4 GB LEFT\n", w.t("  {} left\n", "4 GB")) // its spaces before and after stay
    assertEquals("OUT: 10. <span class=\"link\" id=\"get-update\">GET</span>", w.t("Version {} is out. <span class=\"link\" id=\"get-update\">Download it</span>", "10"))
    assertEquals("Not there: 1", w.t("Not there: {}", 1)) // none for it: the English
    assertEquals("Not there: 1", Words.EN.t("Not there: {}", 1))
  }

  @Test fun tr() {
    assertEquals("UPDATE FAILED: NO ANSWER", w.tr("Couldn't update: the server didn't answer")) // {} any text, translated in turn
    assertEquals("UPDATE FAILED: something else", w.tr("Couldn't update: something else"))
    assertEquals(" NO ANSWER ", w.tr(" the server didn't answer "))
    assertEquals("NO ANSWER\nUPDATE FAILED: x", w.tr("the server didn't answer\nCouldn't update: x")) // a line each
    assertEquals("Something new", w.tr("Something new"))
    assertEquals("Couldn't update: x", Words.EN.tr("Couldn't update: x"))
    assertEquals(null, w.tr(null))
  }

  @Test fun localize() {
    val s = State.parse(JSONObject("""{"countries":[{"code":"DE","name":"Germany"},{"code":"FR","name":"France"}],"listError":"Couldn't update: Germany","settings":{}}"""))
    val l = w.localize(s)
    assertEquals("DEUTSCHLAND", l.countries[0].name)
    assertEquals("Germany", l.countries[0].en) // what's matched stays
    assertEquals("France", l.countries[1].name) // none in the table: Java's name (English, for a language it doesn't know)
    assertEquals("UPDATE FAILED: DEUTSCHLAND", l.listError)
  }

  /** Where "Fox Knocks Hub" came out (Model.kt Exit, from its row's exit), and its line (Locations.kt hubLine): now, and the last time's. */
  @Test fun hubExit() {
    val s = State.parse(JSONObject("""{"countries":[{"code":"HUB","name":"Fox Knocks Hub","exit":{"code":"NL","name":"Netherlands","now":true}},{"code":"DE","name":"Germany"}],"settings":{}}"""))
    assertEquals(Exit("NL", "Netherlands", true), s.countries[0].exit)
    assertEquals(null, s.countries[1].exit)
    val nl = "${FLAG_MARK}NL${FLAG_MARK}Netherlands" // its flag, drawn in by FlagText
    assertEquals("$nl · for now!", hubLine(s.countries[0].exit, Words.EN))
    assertEquals("No fixed country · last time $nl", hubLine(Exit("NL", "Netherlands", false), Words.EN))
    assertEquals("No fixed country", hubLine(null, Words.EN))
    // a country with no flag here, which the core couldn't name (Android's Node has no ICU): Java's name, no flag
    assertEquals("Iceland · for now!", hubLine(Exit("IS", "IS", true), Words.EN))
  }

  /** Persian's own words, as prepare.mjs writes them: the core's messages found, by their pattern too. */
  @Test fun persian() {
    val file = File("src/main/assets/words/fa.json")
    assumeTrue("prepare.mjs hasn't run", file.exists())
    val fa = Words.of("fa", file.readText())
    for (english in listOf("Couldn't update: the server didn't answer", "Unlimited", "Whole system"))
      assertNotEquals(english, fa.tr(english))
    assertEquals(fa.t("{} left", "4 GB"), fa.tr("4 GB left"))
    // Fox Knocks Hub's line, "for now!" with its exclamation mark in Persian too
    val nl = "${FLAG_MARK}NL${FLAG_MARK}${fa.country("NL", "Netherlands")}"
    assertEquals("$nl · فعلا!", hubLine(Exit("NL", "Netherlands", true), fa))
    assertEquals("کشور ثابتی ندارد · آخرین بار $nl", hubLine(Exit("NL", "Netherlands", false), fa))
  }
}
