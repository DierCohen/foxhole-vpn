package io.github.diercohen.foxhole

import android.content.Context
import android.net.VpnService
import android.os.Build
import android.provider.Settings
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The kill switch on a phone is Android's own: Foxhole's "Always-on VPN" and "Block connections without VPN", in
 * Android's VPN settings. No app may turn them on or off: Foxhole's switch (ui/KillSwitch.kt) opens those settings
 * (Phone.killSwitch), and shows what they say. Android 10 and later; not on a TV, few of which have them.
 */
object KillSwitch {
  /**
   * `on`: nothing gets around the VPN (both are on). `always`: Always-on VPN is, whether or not it blocks. `sure`:
   * Android says so now; else it's as it was when it last said (it may tell the VPN app only while its VPN is up).
   */
  data class Now(val on: Boolean, val always: Boolean, val sure: Boolean)

  private val now = MutableStateFlow<Now?>(null)

  /** What the switch shows; null: there's none on this device. */
  val state: StateFlow<Now?> = now.asStateFlow()

  fun here(ctx: Context) = Build.VERSION.SDK_INT >= 29 && !Phone.isTv(ctx)

  private fun prefs(ctx: Context) = ctx.getSharedPreferences("killswitch", Context.MODE_PRIVATE)

  /** The switch opened Android's settings (Phone.killSwitch): what they say is asked once Foxhole's back from them. */
  @Volatile var opened = false

  /**
   * Looks at Android's settings: as Foxhole's VPN comes up, and (`back`) as Foxhole comes to the screen, from them maybe.
   * Where Android doesn't tell then, the VPN being down, and it may have changed, it's asked with an empty VPN, up for a
   * moment (FoxholeService.probe); what was shown stays till that's answered.
   */
  fun look(ctx: Context, back: Boolean = false) {
    if (!here(ctx)) return
    val said = ask(ctx)
    val last = prefs(ctx).run { Now(getBoolean("on", false), getBoolean("always", false), false) }
    val probing = said == null && back && (opened || last.always) && FoxholeService.probe(ctx)
    if (back) opened = false
    if (!probing || now.value == null) show(ctx, said)
  }

  /** What Android said (kept, for when it doesn't tell), or null: what it last said. */
  private fun show(ctx: Context, said: Now?) {
    if (said != null) prefs(ctx).edit().putBoolean("on", said.on).putBoolean("always", said.always).apply()
    now.value = said ?: prefs(ctx).run { Now(getBoolean("on", false), getBoolean("always", false), false) }
  }

  /** The probe's answer: `vpn` asked while its empty VPN was up; null: it didn't come up. */
  fun probed(ctx: Context, vpn: VpnService?) = show(ctx, vpn?.let(::askBy))

  /** Android's word to its VPN app, `vpn`, whose VPN is up. */
  private fun askBy(vpn: VpnService): Now? =
    if (Build.VERSION.SDK_INT < 29) null
    else runCatching { Now(vpn.isAlwaysOn && vpn.isLockdownEnabled, vpn.isAlwaysOn, true) }.getOrNull()

  /** What Android says, or null where it doesn't tell. */
  private fun ask(ctx: Context): Now? {
    // not the phone's VPN app (never allowed, or another took its place): not the always-on one either
    if (runCatching { VpnService.prepare(ctx) != null }.getOrDefault(false)) return Now(on = false, always = false, sure = true)
    // its VPN's up: Android tells the app whose it is
    FoxholeService.up()?.let(::askBy)?.let { return it }
    // down: the settings themselves, which later versions of Android keep from apps
    return runCatching {
      val always = Settings.Secure.getString(ctx.contentResolver, "always_on_vpn_app") == ctx.packageName
      Now(always && Settings.Secure.getInt(ctx.contentResolver, "always_on_vpn_lockdown", 0) == 1, always, true)
    }.getOrNull()
  }
}
