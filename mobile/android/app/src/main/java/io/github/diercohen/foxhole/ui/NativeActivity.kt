package io.github.diercohen.foxhole.ui

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import io.github.diercohen.foxhole.Core
import io.github.diercohen.foxhole.Disguise
import io.github.diercohen.foxhole.FoxholeActivity
import io.github.diercohen.foxhole.Phone

/**
 * Foxhole's native screens (NATIVE-UI.md), drawn by Compose over the same core as the window. Beside the window
 * (FoxholeActivity) till the switch-over; opened with
 *   adb shell am start -n io.github.diercohen.foxhole/.ui.NativeActivity
 */
class NativeActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // dark bars, whatever the phone's theme: the window's background behind them
    enableEdgeToEdge(SystemBarStyle.dark(android.graphics.Color.TRANSPARENT), SystemBarStyle.dark(android.graphics.Color.TRANSPARENT))
    super.onCreate(savedInstanceState)
    Client.start(this)
    opened(intent)
    setContent { App() }
  }

  // a QR code scanned with the camera app: a TV's page opens Foxhole with foxhole://tv?l=… (App.tsx opened)
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    opened(intent)
  }

  private fun opened(intent: Intent?) {
    val url = intent?.data ?: return
    if (url.scheme == "foxhole" && url.host == "tv") url.getQueryParameter("l")?.let { Client.tvLink.value = it }
  }

  // The core sends the screens its state only while they're on screen
  override fun onResume() {
    super.onResume()
    FoxholeActivity.shown = this
    Disguise.recents(this)
    Phone.resumed(this)
    Core.send("""{"t":"ui","on":true}""")
  }

  override fun onPause() {
    if (FoxholeActivity.shown === this) FoxholeActivity.shown = null
    Core.send("""{"t":"ui","on":false}""")
    super.onPause()
  }

  // off the screen: the launcher's entry, Foxhole or disguise mode's calculator, as Settings last set it
  override fun onStop() {
    Disguise.apply(this)
    super.onStop()
  }

  // the answer to Android's question whether Foxhole may be a VPN (Phone.vpnStart)
  @Deprecated("Android's question is asked with startActivityForResult, as the window's")
  @Suppress("DEPRECATION")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    if (requestCode == FoxholeActivity.VPN_CONSENT) Phone.consented(resultCode == RESULT_OK)
  }

  // the answer to Android's question about Location, for the Wi-Fi's name (Phone.wifiAccess)
  @Deprecated("Android's question is asked with requestPermissions, as the window's")
  @Suppress("DEPRECATION")
  override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode == FoxholeActivity.LOCATION) Phone.locationAnswered(permissions, grantResults)
  }
}
