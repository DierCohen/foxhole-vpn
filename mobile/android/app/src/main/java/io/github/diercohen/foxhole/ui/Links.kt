package io.github.diercohen.foxhole.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build

/** What the screens open outside the app (as gui/main.js does): named pages, the repo's, Telegram's link to the proxy, and what the news link. */
object Links {
  const val REPO = "https://github.com/DierCohen/foxhole-vpn"
  const val PRIVACY = "diercohen.github.io/foxhole-vpn/privacy.html"
  private val NAMED = mapOf(
    "repo" to REPO,
    "releases" to "$REPO/releases",
    "firefox" to "https://www.mozilla.org/firefox/new/",
    "relay" to "$REPO#where-vpnmozillaorg-is-blocked-eg-iran",
    "gas" to "https://script.google.com/home",
    "cloudflare" to "https://dash.cloudflare.com/",
    "telegram" to "https://t.me/FoxKnocks", // Foxhole's channel: its news and new versions
    "privacy" to "https://$PRIVACY", "privacy-fa" to "https://$PRIVACY#fa", "privacy-ru" to "https://$PRIVACY#ru", // what usage reports are
  )
  private val TELEGRAM = Regex("""^tg://socks\?server=127\.0\.0\.1&port=\d{1,5}$""")

  /** A named link, a page of the repo (the update's notes link its pull requests), or Telegram's; anything else isn't opened. */
  fun open(ctx: Context, which: String) {
    view(ctx, NAMED[which] ?: which.takeIf { it.startsWith("$REPO/") || TELEGRAM.matches(it) } ?: return)
  }

  /**
   * Back to the browser a named link's open in, as it was left (a setup's site: Setup.kt): the one this phone opens
   * links with. Where that isn't known (it asks each time which), the link, again.
   */
  fun browser(ctx: Context, which: String) {
    val pm = ctx.packageManager
    val at = pm.resolveActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com/")).addCategory(Intent.CATEGORY_BROWSABLE), PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName
    val go = at?.let { pm.getLaunchIntentForPackage(it) } ?: return open(ctx, which)
    try {
      ctx.startActivity(go.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: ActivityNotFoundException) {
      open(ctx, which)
    }
  }

  /**
   * A page of the web that a post of Foxhole's news links (its button's, a link in its words, a video's on its own
   * site): the posts come from the core, signed by Foxhole's developer (src/news.ts), and only an https address is
   * opened (the core passes no other: markdown.ts httpsUrl). Whether something opened it: most TVs have no browser,
   * and the post shows the address then, to be opened on a phone (News.kt).
   */
  fun web(ctx: Context, url: String): Boolean = url.startsWith("https://") && url.none { it.isWhitespace() } && view(ctx, url, real = true)

  /**
   * `real`: not to Android TV's stand-in for a browser, which takes every web address where there's no browser, opens
   * nothing and says "You don't have an app that can do this" in passing. Where that's the device's browser, only an
   * app of the address's own opens it (YouTube's, for its video).
   */
  private fun view(ctx: Context, url: String, real: Boolean = false): Boolean = try {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    val pm = ctx.packageManager
    val standIn = real && stub(pm, Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com/")).addCategory(Intent.CATEGORY_BROWSABLE))
    if (standIn && Build.VERSION.SDK_INT >= 30) intent.addFlags(Intent.FLAG_ACTIVITY_REQUIRE_NON_BROWSER)
    if (standIn && Build.VERSION.SDK_INT < 30 && stub(pm, intent)) false // (before Android 11 every app's seen, the address's own too)
    else {
      ctx.startActivity(intent)
      true
    }
  } catch (e: ActivityNotFoundException) {
    false // no browser, or no app for it (Telegram's, a video's on a TV): nothing to open
  }

  /** Whether `intent` would go to Android TV's stand-in (com.android.tv.frameworkpackagestubs: its BrowserStub and the like). */
  private fun stub(pm: PackageManager, intent: Intent): Boolean =
    pm.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName?.endsWith(".frameworkpackagestubs") == true
}
