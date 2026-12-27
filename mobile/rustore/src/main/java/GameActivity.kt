package com.moongametechnology.sectorzero

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.webkit.*
import android.widget.FrameLayout
import androidx.webkit.*
import org.json.JSONObject

private const val ORIGIN = "https://appassets.androidplatform.net"
private const val GAME = "$ORIGIN/assets/sector-zero.html"
private val placements = setOf("shop.sovereigns", "shop.refresh", "shop.lot", "run.double", "run.sovereigns")

class GameActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var web: WebView
    private val ads = AdPlayer(this)
    private val pay = Payments(this)
    private var active: Any? = null
    private var foreground = false
    private var suspended = false

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val root = FrameLayout(this)
        root.setOnApplyWindowInsetsListener { view, insets ->
            view.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop,
                insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            insets
        }
        web = WebView(this)
        web.setBackgroundColor(Color.rgb(7,18,28))
        root.addView(web)
        setContentView(root)
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptCanOpenWindowsAutomatically = false
        }
        WebView.setWebContentsDebuggingEnabled(false)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest) =
                req.url.toString() != GAME
            override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? {
                if (!req.isForMainFrame && req.url.scheme in setOf("blob", "data")) return null
                if (req.isForMainFrame && req.method == "GET" && req.url.toString() == GAME) {
                    loader.shouldInterceptRequest(req.url)?.let { return it }
                }
                return WebResourceResponse("text/plain","UTF-8",404,"Not Found", emptyMap(),null)
            }
        }
        if (!BuildConfig.OFFLINE_STORE && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "SectorZeroStore", setOf(ORIGIN)) {
                _, message, origin, main, reply ->
                if (main && origin.toString().trimEnd('/') == ORIGIN && web.url == GAME &&
                    message.type == WebMessageCompat.TYPE_STRING) {
                    message.data?.takeIf { it.length < 512 }?.let { receive(it, reply) }
                }
            }
        }
        web.loadUrl(GAME)
        if (state == null) pay.handle(intent)
    }

    private fun receive(text: String, reply: JavaScriptReplyProxy) {
        val input = runCatching { JSONObject(text) }.getOrNull() ?: return
        val id = input.optInt("id")
        if (id < 1) return
        val op = input.optString("op")
        val arg = input.optString("arg")
        fun send(result: JSONObject) {
            if (!isDestroyed && !isFinishing) runCatching {
                reply.postMessage(result.put("id", id).toString())
            }
        }
        if (op == "capabilities") {
            send(result("ok").put("ads", BuildConfig.AD_UNIT.isNotEmpty())
                .put("sku", if (pay.enabled) BuildConfig.STORE_SKU else ""))
            return
        }
        if (!foreground || active != null) { send(result("unavailable")); return }
        val token = Any()
        active = token
        fun finish(value: JSONObject) {
            runOnUiThread {
                if (active === token) {
                    active = null
                    handler.removeCallbacksAndMessages(token)
                    send(value)
                }
            }
        }
        val timeout = when (op) {
            "ad" -> 175000L
            "buy" -> 295000L
            "restore" -> 44000L
            else -> 29000L
        }
        handler.postAtTime({
            if (active === token) {
                if (op == "ad") ads.cancel()
                finish(result("unavailable"))
            }
        }, token, android.os.SystemClock.uptimeMillis() + timeout)
        try {
            when {
                op == "ad" && arg in placements && BuildConfig.AD_UNIT.isNotEmpty() ->
                    ads.show({ foreground && active === token }) { finish(result(it)) }
                pay.enabled && op in setOf("offer","buy","restore","ack") ->
                    pay.request(op, arg, { foreground && active === token }, ::finish)
                else -> finish(result("unavailable"))
            }
        } catch (_: Exception) { finish(result("unavailable")) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        pay.handle(intent)
    }
    override fun onPause() {
        foreground = false
        suspended = true
        web.evaluateJavascript("window.dispatchEvent(new Event('pagehide'))", null)
        web.onPause()
        super.onPause()
    }
    override fun onResume() {
        super.onResume()
        foreground = true
        web.onResume()
        if (suspended) {
            suspended = false
            web.evaluateJavascript("window.dispatchEvent(new Event('pageshow'))", null)
        }
    }
    override fun onBackPressed() {
        // A cancelled event means the game consumed Back. Never infer this
        // from the visibility of the screen behind a dialog.
        web.evaluateJavascript("window.dispatchEvent(new Event('sector-zero-back', {cancelable:true}))") {
            if (it == "true" && foreground && !isFinishing && !isDestroyed) {
                AlertDialog.Builder(this).setTitle(R.string.exit_title)
                    .setPositiveButton(R.string.exit) { _, _ -> finish() }
                    .setNegativeButton(R.string.stay, null).show()
            }
        }
    }
    override fun onDestroy() {
        active = null
        handler.removeCallbacksAndMessages(null)
        ads.cancel()
        pay.destroy()
        (web.parent as? FrameLayout)?.removeView(web)
        web.destroy()
        super.onDestroy()
    }
}

internal fun result(status: String) = JSONObject().put("status", status)
