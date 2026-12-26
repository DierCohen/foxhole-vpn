package io.github.diercohen.foxhole.ui

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Fxa.say: Foxhole's word to its part in Mozilla's sign-in page (gui/signinpage.js), as the page is to hear it. */
class SignInTest {
  private val fa = Words.of(
    "fa",
    JSONObject()
      .put("words", JSONObject().put("One moment…", "WAIT").put("Signed in", "DONE").put("Foxhole is finishing up. This page closes by itself.", "FINISHING"))
      .put("countries", JSONObject())
      .toString(),
  )

  /** What the page's foxholeSignInPage is called with. */
  private fun said(js: String): JSONObject {
    val call = "window.foxholeSignInPage && window.foxholeSignInPage("
    assertTrue(js, js.startsWith(call) && js.endsWith(");"))
    return JSONObject(js.substring(call.length, js.length - 2))
  }

  @Test fun wordsOnlyForAPageNewlyOpened() {
    val m = said(Fxa.say(null, Words.EN, calm = false, light = false))
    assertFalse(m.has("state"))
    assertEquals("One moment…", m.getJSONObject("words").getString("wait"))
    assertEquals("Signed in", m.getJSONObject("words").getString("done"))
    assertEquals("Foxhole is finishing up. This page closes by itself.", m.getJSONObject("words").getString("doneText"))
    assertFalse(m.getBoolean("rtl"))
    assertFalse(m.getBoolean("calm"))
    assertFalse(m.getBoolean("light"))
  }

  @Test fun theCoresLineInTheScreensLanguage() {
    val done = said(Fxa.say("""{"t":"signInPage","state":"done"}""", fa, calm = true, light = true))
    assertEquals("done", done.getString("state"))
    assertEquals("DONE", done.getJSONObject("words").getString("done"))
    assertEquals("FINISHING", done.getJSONObject("words").getString("doneText"))
    assertTrue(done.getBoolean("rtl")) // Persian
    assertTrue(done.getBoolean("calm")) // Reduce Motion
    assertTrue(done.getBoolean("light")) // the light theme
    val none = said(Fxa.say("""{"t":"signInPage","state":"none","n":3}""", fa, calm = false, light = false))
    assertEquals("none", none.getString("state"))
    assertEquals(3, none.getInt("n")) // the question it answers: the page takes its cover away only for its latest
  }

  @Test fun onlyWhatThePageKnows() {
    // not a line, or a state the page has none of: its words only, and nothing of the line's goes into the page
    assertFalse(said(Fxa.say("not json", Words.EN, calm = false, light = false)).has("state"))
    val odd = said(Fxa.say("""{"t":"signInPage","state":"</script><script>alert(1)","more":"x"}""", Words.EN, calm = false, light = false))
    assertFalse(odd.has("state"))
    assertFalse(odd.has("more"))
  }
}
