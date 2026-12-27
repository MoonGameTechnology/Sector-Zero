package com.moongametechnology.sectorzero

import android.content.Intent
import android.os.SystemClock
import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Test
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit

/** Exercise the launch intent, actual WebViewAssetLoader and origin-restricted AndroidX port.
 * The runner disables networking before installing this preview. No SDK callbacks are injected. */
class PlayerTest {
    @Test fun offlineCampaignAndShop() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val launch = checkNotNull(context.packageManager.getLaunchIntentForPackage(context.packageName))
        val player = instrumentation.startActivitySync(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as GameActivity
        try {
            lateinit var web: WebView
            instrumentation.runOnMainSync {
                val content = player.findViewById<ViewGroup>(android.R.id.content)
                web = (content.getChildAt(0) as ViewGroup).getChildAt(0) as WebView
            }
            fun evaluate(expression: String): String {
                val answer = ArrayBlockingQueue<String>(1)
                instrumentation.runOnMainSync { web.evaluateJavascript(expression) { answer.offer(it ?: "null") } }
                return checkNotNull(answer.poll(15, TimeUnit.SECONDS)) { "No WebView response" }
            }
            fun waitFor(expression: String) {
                val deadline = SystemClock.elapsedRealtime() + 45000
                while (evaluate("Boolean($expression)") != "true") {
                    check(SystemClock.elapsedRealtime() < deadline) {
                        "Not ready: $expression, " + evaluate("document.body?.innerText?.slice(0,220)")
                    }
                    SystemClock.sleep(200)
                }
            }
            fun tap(selector: String) {
                val node = "document.querySelector('$selector')"
                waitFor("$node?.offsetWidth && !$node.disabled")
                evaluate("$node.click()")
            }
            waitFor("document.querySelector('#sz-home')?.offsetWidth && !document.body.classList.contains('app-starting')")
            if (BuildConfig.OFFLINE_STORE) {
                check(evaluate("!window.SectorZeroStore && !document.querySelector('#dev-notice, #dev-badge') && !!document.querySelector('#sz-data')") == "true")
                tap("#sz-data summary")
                waitFor("document.querySelector('#sz-data').open && document.querySelector('#sz-data p').offsetWidth")
                tap("#sz-data summary")
            } else waitFor("!!window.SectorZeroStore")
            tap("#sz-prep")
            tap("[data-prep=hull][data-id=cruiser]")
            tap("[data-prep=bay][data-slot=utility]")
            tap("[data-info=cargo_bay]")
            tap("dialog.sz-detail[open] button")
            waitFor("!document.querySelector('dialog.sz-detail[open]')")
            tap("[data-prep=tab][data-id=heroes]")
            tap("[data-prep=tab][data-id=shop]")
            if (BuildConfig.OFFLINE_STORE) {
                waitFor("document.querySelector('[data-prep=back]')?.offsetWidth")
                check(evaluate("document.querySelector('[data-prep=ad-sovereigns]') === null") == "true")
            } else waitFor("document.querySelector('[data-prep=ad-sovereigns]')?.offsetWidth")
            check(evaluate("document.querySelector('[data-prep=store-buy]') === null") == "true")
            tap("[data-prep=back]")
            tap("#sz-new")
            waitFor("document.querySelector('#comic img')?.naturalWidth > 0")
            evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}))")
            waitFor("document.querySelector('#top')?.offsetWidth && !document.querySelector('#maploading')?.offsetWidth")
            evaluate("window.dispatchEvent(new Event('pagehide'))")
            waitFor("localStorage.getItem('void.run.v1')")
            instrumentation.runOnMainSync { web.reload() }
            waitFor("document.body && !document.body.classList.contains('app-starting') && document.querySelector('#sz-continue')?.offsetWidth")
            tap("#sz-continue")
            waitFor("document.querySelector('#top')?.offsetWidth && !document.querySelector('#maploading')?.offsetWidth")
            // Cross the real Activity to WebView boundary. Android Back must route to
            // the standard game hint / exit pair, even after reloading the campaign.
            evaluate("window.backCount = 0; window.addEventListener('sector-zero-back', () => window.backCount++)")
            instrumentation.runOnMainSync { player.onBackPressed() }
            waitFor("window.backCount === 1 && document.querySelector('#top')?.offsetWidth")
            instrumentation.runOnMainSync { player.onBackPressed() }
            waitFor("window.backCount === 2 && document.querySelector('#sz-home')?.offsetWidth && document.querySelector('#sz-continue')?.offsetWidth")
        } finally {
            instrumentation.runOnMainSync { player.finish() }
        }
    }
}
