package io.github.diercohen.foxhole.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri

/** What the screens open outside the app (as gui/main.js does): named pages, the repo's, and Telegram's link to the proxy. */
object Links {
  const val REPO = "https://github.com/Diercohen/foxhole-vpn"
  private val NAMED = mapOf(
    "repo" to REPO,
    "releases" to "$REPO/releases",
    "firefox" to "https://www.mozilla.org/firefox/new/",
    "relay" to "$REPO#where-vpnmozillaorg-is-blocked-eg-iran",
    "gas" to "https://script.google.com/home",
    "telegram" to "https://t.me/FoxKnocks", // Foxhole's channel: its news and new versions
  )
  private val TELEGRAM = Regex("""^tg://socks\?server=127\.0\.0\.1&port=\d{1,5}$""")

  /** A named link, a page of the repo (the update's notes link its pull requests), or Telegram's; anything else isn't opened. */
  fun open(ctx: Context, which: String) {
    val url = NAMED[which] ?: which.takeIf { it.startsWith("$REPO/") || TELEGRAM.matches(it) } ?: return
    try {
      ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: ActivityNotFoundException) {
      // no browser, or no Telegram: nothing to open
    }
  }
}
