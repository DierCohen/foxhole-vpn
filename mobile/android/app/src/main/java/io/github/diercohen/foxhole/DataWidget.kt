package io.github.diercohen.foxhole

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.widget.RemoteViews
import io.github.diercohen.foxhole.ui.Look

/**
 * The home screen's widget: the month's data left as a ring with the fox in it, as the window's header has it, and
 * whether Foxhole's on. A tap opens Foxhole. In Foxhole's theme (ui/Look.kt); its System one's is a layout of its own,
 * whose colors the launcher has as the phone is, by day and at night, without Foxhole running.
 */
class DataWidget : AppWidgetProvider() {
  override fun onUpdate(ctx: Context, manager: AppWidgetManager, ids: IntArray) = manager.updateAppWidget(ids, views(ctx))

  companion object {
    fun redraw(ctx: Context) {
      val manager = AppWidgetManager.getInstance(ctx) ?: return // none on a TV
      val ids = manager.getAppWidgetIds(ComponentName(ctx, DataWidget::class.java))
      if (ids.isNotEmpty()) manager.updateAppWidget(ids, views(ctx))
    }

    private fun views(ctx: Context): RemoteViews {
      val s = Status.read(ctx)
      val theme = Look.kept(ctx)
      return RemoteViews(ctx.packageName, if (theme == "system") R.layout.data_widget_system else R.layout.data_widget).apply {
        // dark says its colors too, though the layout has them: the launcher puts an update over the widget as it was
        if (theme != "system") {
          val light = theme == "light"
          setInt(R.id.widget, "setBackgroundResource", if (light) R.drawable.widget_bg_light else R.drawable.widget_bg)
          setInt(R.id.fox, "setColorFilter", if (light) INK else 0xFFFFFFFF.toInt())
          setTextColor(R.id.left, if (light) INK else 0xFFF6F3FB.toInt())
          setTextColor(R.id.state, if (light) INK2 else 0xFFB9B1C9.toInt())
        }
        setImageViewBitmap(R.id.ring, ring(s.fraction, s.on, theme))
        setTextViewText(R.id.left, s.left.ifEmpty { "Foxhole" })
        val w = Status.words(ctx)
        setTextViewText(R.id.state, w.getString(s.leaving ?: if (s.busy) R.string.connecting else if (s.on) R.string.on_at else if (s.paused) R.string.paused else R.string.widget_off, s.where))
        setOnClickPendingIntent(R.id.widget, PendingIntent.getActivity(ctx, 0, Intent(ctx, FoxholeActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
      }
    }

    // the light theme's words, as values/colors.xml has them for the System one by day
    private const val INK = 0xFF1D1631.toInt()
    private const val INK2 = 0xFF5A5270.toInt()

    /**
     * What's left of the data over a dim track: green while connected, else the fox's orange; none while it's not known.
     * A picture, the same by day and at night: the System theme's track is a grey seen on both.
     */
    private fun ring(fraction: Float, on: Boolean, theme: String): Bitmap {
      val size = 144
      val stroke = 14f
      val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(bitmap)
      val box = RectF(stroke / 2, stroke / 2, size - stroke / 2, size - stroke / 2)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = stroke
        strokeCap = Paint.Cap.ROUND
      }
      canvas.drawArc(box, 0f, 360f, false, paint.apply { color = if (theme == "dark") 0x2EFFFFFF else if (theme == "light") 0x24341C68 else 0x4D857D96 })
      if (fraction > 0f) canvas.drawArc(box, -90f, 360f * fraction.coerceAtMost(1f), false, paint.apply { color = if (!on) 0xFFFF7A1A.toInt() else if (theme == "dark") 0xFF2EE6A8.toInt() else 0xFF14C795.toInt() })
      return bitmap
    }
  }
}
