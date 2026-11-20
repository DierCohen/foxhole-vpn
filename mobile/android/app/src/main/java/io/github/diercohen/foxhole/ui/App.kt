package io.github.diercohen.foxhole.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import io.github.diercohen.foxhole.R

/** The native screens: the state, in the language and colors it has. */
@Composable
fun App() {
  val state by Client.state.collectAsState()
  val words by Client.language.collectAsState()
  val palette = phasePalette(state)
  Themed(words, palette) {
    Box(Modifier.fillMaxSize().background(palette.bg)) {
      Check(state)
    }
  }
}

private val ICONS = listOf(
  R.drawable.ic_apps, R.drawable.ic_bug, R.drawable.ic_calculator, R.drawable.ic_calc, R.drawable.ic_camera, R.drawable.ic_chart,
  R.drawable.ic_check, R.drawable.ic_chevron, R.drawable.ic_close, R.drawable.ic_coin, R.drawable.ic_copy, R.drawable.ic_dice,
  R.drawable.ic_eggplant, R.drawable.ic_external, R.drawable.ic_eye_off, R.drawable.ic_eye, R.drawable.ic_github, R.drawable.ic_globe,
  R.drawable.ic_hook, R.drawable.ic_lock, R.drawable.ic_logout, R.drawable.ic_monitor, R.drawable.ic_notify, R.drawable.ic_phone,
  R.drawable.ic_play, R.drawable.ic_plug, R.drawable.ic_plus, R.drawable.ic_power, R.drawable.ic_refresh, R.drawable.ic_relay,
  R.drawable.ic_search, R.drawable.ic_share, R.drawable.ic_shield, R.drawable.ic_sliders, R.drawable.ic_spark, R.drawable.ic_split,
  R.drawable.ic_telegram, R.drawable.ic_terminal, R.drawable.ic_trash, R.drawable.ic_tv, R.drawable.ic_up, R.drawable.ic_user,
  R.drawable.ic_wifi_off, R.drawable.ic_wifi,
)

/** Phase 0's check (NATIVE-UI.md): the client, the words, the type, the icons and flags. Home takes its place. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Check(s: State?) {
  val w = LocalWords.current
  val p = LocalPalette.current
  val text = baseText()
  Column(Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
      Image(painterResource(R.drawable.fox), null, Modifier.size(64.dp))
      Column {
        BasicText("Foxhole ${s?.version ?: "…"}", style = text.css(20f, 700))
        BasicText(
          if (s == null) "…" else "${s.auth.stage} · ${s.phase} · ${s.country(s.active ?: s.selected)?.name ?: "—"}",
          style = text.css(13f, 500, p.ink2),
        )
      }
    }
    BasicText(listOf(w.t("Proxy"), w.t("Whole system"), w.t("Connecting…"), w.t("Unlimited"), w.t("{} left", "4.2 GB")).joinToString(" · "), style = text)
    BasicText(listOf(w.tr("Nov 1"), w.tr("Couldn't update: the server didn't answer"), s?.usage?.reset).joinToString(" · "), style = text.css(13f, 400, p.ink2))
    Rich(w.t("Version {} is out. <span class=\"link\" id=\"get-update\">Download it</span>", "10.0.0"), onTap = { Client.fire("power") })
    s?.message?.let { Rich(it.text, style = text.css(13f, 600, p.rose)) }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      for ((label, act) in listOf(w.t("Connect") to { Client.fire("power") }, "English" to { Client.fire("setLang", "en") }, "فارسی" to { Client.fire("setLang", "fa") }, "Русский" to { Client.fire("setLang", "ru") })) {
        BasicText(
          label,
          Modifier.background(linear(135f, p.a1, p.a2), RoundedCornerShape(999.dp)).clickable(onClick = act).padding(horizontal = 14.dp, vertical = 8.dp),
          style = text.css(13f, 700, p.onInk),
        )
      }
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
      for (i in ICONS) Image(painterResource(i), null, Modifier.size(24.dp), colorFilter = ColorFilter.tint(p.ink2))
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      for ((_, f) in FLAGS) Image(painterResource(f), null, Modifier.size(30.dp))
    }
    for (c in s?.countries.orEmpty().take(8)) BasicText("${c.code} · ${c.name}", style = text.css(13f, 500, p.ink2))
  }
}
