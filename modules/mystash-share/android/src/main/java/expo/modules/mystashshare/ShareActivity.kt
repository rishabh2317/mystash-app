package expo.modules.mystashshare

import android.app.Activity
import android.os.Bundle
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.text.InputFilter
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.*
import org.json.JSONObject
import java.net.URI
import java.util.concurrent.Executors

/** Native presentation only. Durable capture and delivery remain in their existing services. */
class ShareActivity : Activity() {
  private val executor = Executors.newSingleThreadExecutor()
  override fun onDestroy() { executor.shutdown(); super.onDestroy() }
  private fun dp(value: Double) = (value * resources.displayMetrics.density).toInt()
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val clip = intent?.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)
    val url = listOf(intent?.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(), clip?.text?.toString(),
      clip?.uri?.toString(), intent?.getStringExtra(Intent.EXTRA_SUBJECT)).filterNotNull().mapNotNull { validatedUrl(it) }.firstOrNull()
    val themes = JSONObject(assets.open("mystash-share/share-theme.json").bufferedReader().use { it.readText() })
    // Use the last theme chosen in the containing app.
    val theme = themes.getJSONObject(getSharedPreferences("share-ui", MODE_PRIVATE).getString("mode", null) ?: themes.getString("defaultMode"))
    val colors = theme.getJSONObject("color"); val sizes = theme.getJSONObject("fontSize")
    val space = theme.getJSONObject("space"); val radii = theme.getJSONObject("radius")
    fun s(key: String) = dp(space.getDouble(key))
    fun color(key: String) = nativeColor(colors.getString(key))
    val regular = Typeface.createFromAsset(assets, "mystash-share/Inter-Regular.ttf")
    val semibold = Typeface.createFromAsset(assets, "mystash-share/Inter-SemiBold.ttf")
    val bold = Typeface.createFromAsset(assets, "mystash-share/Inter-Bold.ttf")
    val iconFont = Typeface.createFromAsset(assets, "mystash-share/Ionicons.ttf")
    val minimum = dp(theme.getDouble("minimumHitTarget"))
    fun background(fill: Int, radius: String = "md", outlined: Boolean = false) = GradientDrawable().apply {
      setColor(fill); cornerRadius = dp(radii.getDouble(radius)).toFloat()
      if (outlined) setStroke(dp(theme.getJSONObject("stroke").getDouble("thin")).coerceAtLeast(1), color("border"))
    }
    fun text(value: String, role: String = "body", muted: Boolean = false) = TextView(this).apply {
      text = value; textSize = sizes.getDouble(role).toFloat(); typeface = regular
      setTextColor(color(if (muted) "textMuted" else "text")); includeFontPadding = false
    }
    fun icon(name: String, foreground: Int, size: Double = space.getDouble("lg")) = TextView(this).apply {
      text = String(Character.toChars(themes.getJSONObject("icons").getInt(name)))
      textSize = size.toFloat(); typeface = iconFont; gravity = Gravity.CENTER
      setTextColor(foreground); importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
      includeFontPadding = false
    }
    fun add(parent: LinearLayout, view: View, top: Int = 0) {
      parent.addView(view, LinearLayout.LayoutParams(-1, -2).apply { topMargin = top })
    }
    fun saveButton() = Button(this).apply {
      text = "Save"; isAllCaps = false; typeface = semibold; textSize = sizes.getDouble("title").toFloat()
      minHeight = minimum; minimumHeight = minimum; setPadding(s("md"), s("sm"), s("md"), s("sm"))
      backgroundTintList = null; stateListAnimator = null
      background = RippleDrawable(ColorStateList.valueOf(color("overlayPressed")),
        background(color("saveFill"), "lg"), null)
      setTextColor(color("saveInk")); gravity = Gravity.CENTER
    }
    window.setBackgroundDrawableResource(android.R.color.transparent)
    window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
    window.attributes = window.attributes.apply { dimAmount = 0.55f }
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE or WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN)
    val root = FrameLayout(this).apply { fitsSystemWindows = true; isFocusableInTouchMode = true }
    val scroll = ScrollView(this)
    root.addView(scroll, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM))
    val content = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL; isFocusableInTouchMode = true
      setPadding(s("md"), s("xs"), s("md"), s("md"))
      val radius = dp(22.0).toFloat()
      background = GradientDrawable().apply {
        setColor(color("sheet")); cornerRadii = floatArrayOf(radius,radius,radius,radius,0f,0f,0f,0f)
      }
    }
    scroll.addView(content)
    content.addView(View(this).apply { background = background(color("border"), "pill") },
      LinearLayout.LayoutParams(dp(38.0), dp(4.0)).apply { gravity = Gravity.CENTER_HORIZONTAL })
    val header = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL }
    header.addView(ImageView(this).apply { setImageDrawable(applicationInfo.loadIcon(packageManager)) },
      LinearLayout.LayoutParams(dp(32.0), dp(32.0)))
    header.addView(text("Save to Mystash", "title").apply { typeface = bold
      if (android.os.Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true
    }, LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = s("sm") })
    val close = icon("close-outline", color("text")).apply {
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES; contentDescription = "Close"
      isFocusable = true; setOnClickListener { finish() }
    }
    header.addView(close, LinearLayout.LayoutParams(minimum, minimum))
    add(content, header, s("xs"))
    val choices = LinearLayout(this).apply { gravity = Gravity.CENTER }
    add(content, choices, s("xs"))
    val save = saveButton()
    val tiles = mutableListOf<FrameLayout>()
    var saving = false
    fun refreshSave() {
      save.isEnabled = !saving && url != null && tiles.any { it.isSelected }
      save.alpha = if (save.isEnabled || saving) 1f else 0.45f
    }
    for ((label, glyph) in listOf("Products" to "cube-outline", "Places" to "location-outline")) {
      val tile = object : FrameLayout(this) {
        override fun onInitializeAccessibilityNodeInfo(info: android.view.accessibility.AccessibilityNodeInfo) {
          super.onInitializeAccessibilityNodeInfo(info)
          info.className = "android.widget.ToggleButton"; info.isCheckable = true; info.isChecked = isSelected
        }
      }
      val stack = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS }
      val symbol = icon(glyph, color("text"), 25.0)
      stack.addView(symbol); stack.addView(text(label,"caption").apply { typeface = semibold },
        LinearLayout.LayoutParams(-2,-2).apply { topMargin = s("xxs") })
      tile.addView(stack, FrameLayout.LayoutParams(-1,-1))
      val check = icon("checkmark", color("selectionInk"), 16.0)
      tile.addView(check, FrameLayout.LayoutParams(dp(22.0),dp(22.0),Gravity.TOP or Gravity.END).apply {
        topMargin = dp(2.0); marginEnd = dp(2.0) })
      tile.isSelected = true; tile.contentDescription = label; tile.isFocusable = true
      fun paint() {
        val selected = tile.isSelected
        tile.background = background(color(if (selected) "selectionFill" else "surface"), "lg").apply {
          setStroke(dp(1.0).coerceAtLeast(1), color(if (selected) "selectionInk" else "border"))
        }
        check.visibility = if (selected) View.VISIBLE else View.INVISIBLE
        symbol.setTextColor(color(if (selected) "selectionInk" else "textMuted"))
      }
      tile.setOnClickListener { tile.isSelected = !tile.isSelected; paint(); refreshSave() }
      paint()
      choices.addView(tile, LinearLayout.LayoutParams(dp(88.0),dp(88.0)).apply { if (tiles.isNotEmpty()) marginStart = s("sm") })
      tiles.add(tile)
    }
    val note = EditText(this).apply {
      hint = "Add a note (optional)"; typeface = regular; textSize = sizes.getDouble("body").toFloat()
      setTextColor(color("text")); setHintTextColor(color("textMuted"))
      setSingleLine(true); imeOptions = android.view.inputmethod.EditorInfo.IME_ACTION_DONE
      filters = arrayOf(InputFilter.LengthFilter(280))
      setPadding(s("sm"),0,s("sm"),0); minHeight = minimum
      background = background(color("sheet"), "md", true)
    }
    add(content, note, s("sm"))
    val message = text("That share does not contain a supported web link.", "caption").apply {
      visibility = if (url == null) View.VISIBLE else View.GONE
      setTextColor(color("danger")); accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    add(content, message, s("xs")); add(content, save, s("sm"))
    fun setSaving(value: Boolean) {
      saving = value; close.isEnabled = !value; note.isEnabled = !value
      tiles.forEach { it.isEnabled = !value }; save.text = if (value) "Saving…" else "Save"; refreshSave()
    }
    refreshSave()
    save.setOnClickListener {
      if (saving || url == null || tiles.none { it.isSelected }) return@setOnClickListener
      val kind = if (tiles.all { it.isSelected }) "both" else if (tiles.first().isSelected) "product" else "place"
      val context = JSONObject().put("kind", kind).put("note", note.text.toString().trim().ifEmpty { null } ?: JSONObject.NULL)
      setSaving(true); message.visibility = View.GONE
      executor.execute {
        try {
          ShareStore.capture(applicationContext, url, context)
          try { ShareDelivery.schedule(applicationContext) } catch (_: Exception) { /* Recovered from the durable outbox. */ }
          runOnUiThread { Toast.makeText(applicationContext, "Saved to Mystash", Toast.LENGTH_SHORT).show(); finish() }
        } catch (_: Exception) {
          runOnUiThread { message.text = "Couldn’t save. Try again."; message.visibility = View.VISIBLE; setSaving(false) }
        }
      }
    }
    if (android.os.Build.VERSION.SDK_INT >= 29) root.isForceDarkAllowed = false
    setContentView(root); window.setLayout(-1, -1); content.requestFocus()
  }
  private fun nativeColor(value: String): Int {
    if (!value.startsWith("rgba(")) return Color.parseColor(value)
    val channels = value.removePrefix("rgba(").removeSuffix(")").split(',').map { it.trim().toDouble() }
    return Color.argb((channels[3] * 255).toInt(), channels[0].toInt(), channels[1].toInt(), channels[2].toInt())
  }
  companion object {
    fun validatedUrl(raw: String): String? {
      if (raw.length > 4000) return null
      val token = Regex("https?://[^\\s]+", RegexOption.IGNORE_CASE).find(raw)?.value?.trimEnd('.', ',', '!', '?', ';', '\'', '"', ')', ']', '}') ?: return null
      return try {
        val uri = URI(token); val host = uri.host?.lowercase()?.trimEnd('.') ?: return null
        if (uri.userInfo != null || host == "localhost" || !host.contains('.') || host.startsWith("[") || Regex("^[0-9.]+$").matches(host) || listOf(".local", ".localhost", ".internal", ".lan", ".home.arpa").any { host.endsWith(it) }) null else token
      } catch (_: Exception) { null }
    }
  }
}
