package io.github.diercohen.foxhole.ui

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The setup step by step, as it goes (Setup.kt SetupDraft): Next and Previous, and the small window's lines. */
class SetupTest {
  private val guide = SetupGuide(
    listOf(
      HowToStep("Open", "Open", listOf("What it is.", "Open **the site**."), listOf("1.png")),
      HowToStep("Make", "Make", listOf("Tap **A**.", "Tap **B**."), listOf("2a.png", "2b.png")), // a picture a line
      HowToStep("Finish", "Finish", listOf("Copy **it**.", "Paste it below."), listOf("3.png")),
    ),
    listOf("" to "const K = ", "s" to "\"KEY\""), "KEY", null,
  )

  private fun draft() = SetupDraft().apply { guide = this@SetupTest.guide }

  @Test fun nextGoesThroughAStepsPicturesThenTheSteps() {
    val d = draft()
    val at = mutableListOf(d.step to d.line)
    while (d.next()) at += d.step to d.line
    assertEquals(listOf(0 to 0, 1 to 0, 1 to 1, 2 to 0), at)
    assertTrue(d.last)
  }

  @Test fun previousGoesBackTheSameWay() {
    val d = draft()
    while (d.next()) Unit
    val at = mutableListOf(d.step to d.line)
    while (d.prev()) at += d.step to d.line
    assertEquals(listOf(2 to 0, 1 to 1, 1 to 0, 0 to 0), at)
    assertFalse(d.prev())
  }

  @Test fun theSmallWindowSaysTheLinesWithSomethingToDo() {
    val d = draft()
    assertEquals(1, d.said) // not "What it is."
    assertNull(d.beside(-1))
    assertEquals(1 to 0, d.beside(1))
    d.go(2)
    assertEquals(0, d.said)
    assertNull(d.beside(1)) // "Paste it below." is done in Foxhole
  }

  @Test fun theCodeHasTheKeyInIt() = assertEquals("const K = \"abc\"", guide.code("abc"))

  @Test fun whatsKeptOfAnotherVersionsStepsStaysWithinThese() {
    val d = draft()
    d.read(JSONObject().put("step", 9).put("line", 9).put("key", "k"))
    assertEquals(2 to 1, d.step to d.line)
    assertEquals("k", d.key)
  }
}
