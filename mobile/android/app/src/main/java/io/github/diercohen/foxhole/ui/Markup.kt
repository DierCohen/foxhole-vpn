package io.github.diercohen.foxhole.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

// Words with markup in them (fa.js and ru.js keep the window's, keyed by its HTML): bold, a code or key, and a button
// or link inside a line of text, which the window draws as a grey pill (style.css's .link). A small part of HTML, read
// into styled text: the tags the window's sentences have, the rest's text kept.

/** A button or link inside a text: its tag (span, button, a) and attributes (data-act, data-arg, data-open, href, …). */
@Immutable
data class Tap(val tag: String, val attrs: Map<String, String>) {
  val act get() = attrs["data-act"]
  val arg get() = attrs["data-arg"]
  val open get() = attrs["data-open"] ?: attrs["href"]
  operator fun get(name: String) = attrs[name]
}

/** A background behind a run: the window's pill (a button in a sentence), or code's and a key's box. */
private enum class Bg(val pad: Float, val radius: Float, val fill: Float, val edge: Boolean) {
  PILL(9f, 999f, 0.06f, true),
  CODE(6f, 6f, 0.07f, false),
}

private val TAG = Regex("""<(/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z_:][-a-zA-Z0-9_:.]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(/?)>""")
private val ATTR = Regex("""([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?""")
private val ENTITY = Regex("""&(#x?[0-9a-fA-F]+|[a-zA-Z]+);""")
private val NAMED = mapOf("amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'", "nbsp" to " ", "rarr" to "→", "larr" to "←", "middot" to "·", "hellip" to "…", "mdash" to "—", "ndash" to "–")

/** HTML's entities as their characters. */
fun unescape(s: String): String =
  if ('&' !in s) s
  else ENTITY.replace(s) { m ->
    val e = m.groupValues[1]
    when {
      e.startsWith("#x") || e.startsWith("#X") -> e.drop(2).toIntOrNull(16)?.let { String(Character.toChars(it)) }
      e.startsWith("#") -> e.drop(1).toIntOrNull()?.let { String(Character.toChars(it)) }
      else -> NAMED[e]
    } ?: m.value
  }

/** The text without its markup (an accessibility label, a check): what the window's textContent would be. */
fun plain(html: String): String = unescape(html.replace(Regex("""<br\s*/?>"""), "\n").replace(TAG, ""))

private const val PAD = "pad:"

/**
 * The words' markup as styled text: <b> and <strong> bold, <em> and <i> italic, <code> and <kbd> monospace in a box,
 * <br> a new line, and a <button>, <a> or <span class="link"> a pill that `onTap` hears. A pill doesn't break across
 * lines, as the window's (white-space: nowrap).
 */
fun markup(html: String, mono: androidx.compose.ui.text.font.FontFamily, pill: SpanStyle, onTap: ((Tap) -> Unit)?): AnnotatedString = buildAnnotatedString {
  data class Open(val tag: String, val tap: Tap?, val bg: Bg?, val styleAt: Int, val start: Int)
  val open = ArrayList<Open>()
  var at = 0
  fun inPill() = open.any { it.bg == Bg.PILL }
  fun text(s: String) {
    var t = unescape(s)
    if (open.isNotEmpty() && inPill()) t = t.replace(' ', ' ')
    append(t)
  }
  for (m in TAG.findAll(html)) {
    if (m.range.first > at) text(html.substring(at, m.range.first))
    at = m.range.last + 1
    val closing = m.groupValues[1] == "/"
    val tag = m.groupValues[2].lowercase()
    if (closing) {
      val i = open.indexOfLast { it.tag == tag }
      if (i < 0) continue
      // what's left open inside it closes with it
      while (open.size > i) {
        val o = open.removeAt(open.lastIndex)
        if (o.bg != null) {
          appendInlineContent(PAD + o.bg.name, " ")
          addStringAnnotation("bg", o.bg.name, o.start, length)
        }
        if (o.tap != null && onTap != null) {
          val tap = o.tap
          addLink(LinkAnnotation.Clickable(tap.tag, TextLinkStyles(pill), { onTap(tap) }), o.start, length)
        }
        if (o.styleAt >= 0) pop(o.styleAt)
      }
      continue
    }
    val attrs = ATTR.findAll(m.groupValues[3]).associate { a ->
      a.groupValues[1].lowercase() to unescape(a.groupValues[2].ifEmpty { a.groupValues[3].ifEmpty { a.groupValues[4] } })
    }
    val cls = attrs["class"].orEmpty().split(' ')
    when (tag) {
      "br" -> append('\n')
      "b", "strong" -> open += Open(tag, null, null, pushStyle(SpanStyle(fontWeight = FontWeight(650))), length)
      "em", "i" -> open += Open(tag, null, null, pushStyle(SpanStyle(fontStyle = FontStyle.Italic)), length)
      "small" -> open += Open(tag, null, null, pushStyle(SpanStyle(fontSize = 0.85.em)), length)
      "code", "kbd" -> {
        val start = length
        appendInlineContent(PAD + Bg.CODE.name, " ")
        open += Open(tag, null, Bg.CODE, pushStyle(SpanStyle(fontFamily = mono, fontSize = 0.89.em)), start)
      }
      "button", "a" -> {
        val start = length
        appendInlineContent(PAD + Bg.PILL.name, " ")
        open += Open(tag, Tap(tag, attrs), Bg.PILL, pushStyle(pill), start)
      }
      "span" ->
        if ("link" in cls) {
          val start = length
          appendInlineContent(PAD + Bg.PILL.name, " ")
          open += Open(tag, Tap(tag, attrs), Bg.PILL, pushStyle(pill), start)
        } else open += Open(tag, null, null, -1, length)
      "p", "div", "li" -> {
        if (length > 0 && !toString().endsWith("\n")) append('\n')
        open += Open(tag, null, null, -1, length)
      }
      else -> if (m.groupValues[4] != "/") open += Open(tag, null, null, -1, length)
    }
  }
  if (at < html.length) text(html.substring(at))
}

/**
 * Words with markup, drawn: `html` as `markup` reads it, in `style`, its pills' taps to `onTap`. Plain words are drawn
 * as they are, the same.
 */
@Composable
fun Rich(
  html: String,
  modifier: Modifier = Modifier,
  style: TextStyle = baseText(),
  maxLines: Int = Int.MAX_VALUE,
  onTap: (Tap) -> Unit = {},
) {
  val p = LocalPalette.current
  val tap by rememberUpdatedState(onTap)
  val pill = SpanStyle(fontWeight = FontWeight(650), color = p.ink2)
  val text = remember(html, p.ink2) { markup(html, Mono, pill) { tap(it) } }
  var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
  val size = if (style.fontSize == TextUnit.Unspecified) 14.sp else style.fontSize
  val d = LocalDensity.current
  val inline = remember(size) {
    Bg.entries.associate { bg ->
      PAD + bg.name to InlineTextContent(Placeholder((bg.pad / size.value).em, 0.1.em, PlaceholderVerticalAlign.TextCenter)) { Box(Modifier) }
    }
  }
  BasicText(
    text,
    modifier.drawBehind {
      val l = layout ?: return@drawBehind
      for (r in text.getStringAnnotations("bg", 0, text.length)) {
        val bg = Bg.valueOf(r.item)
        val h = with(d) { size.toPx() } * 1.2f + with(d) { 2.sp.toPx() }
        val first = l.getLineForOffset(r.start)
        val last = l.getLineForOffset((r.end - 1).coerceAtLeast(r.start))
        for (line in first..last) {
          val s = maxOf(r.start, l.getLineStart(line))
          val e = minOf(r.end, l.getLineEnd(line))
          if (e <= s) continue
          val box = l.getPathForRange(s, e).getBounds()
          val mid = (l.getLineTop(line) + l.getLineBottom(line)) / 2f
          val corner = with(d) { bg.radius.sp.toPx() }.coerceAtMost(h / 2f)
          val topLeft = Offset(box.left, mid - h / 2f)
          val area = Size(box.width, h)
          drawRoundRect(Color.White.copy(alpha = bg.fill), topLeft, area, CornerRadius(corner))
          if (bg.edge) {
            val w = with(d) { 1.sp.toPx() }
            drawRoundRect(p.line, Offset(topLeft.x + w / 2, topLeft.y + w / 2), Size(area.width - w, area.height - w), CornerRadius(corner - w / 2), style = Stroke(w))
          }
        }
      }
    },
    style = style,
    maxLines = maxLines,
    overflow = if (maxLines == Int.MAX_VALUE) TextOverflow.Clip else TextOverflow.Ellipsis,
    inlineContent = inline,
    onTextLayout = { layout = it },
  )
}
