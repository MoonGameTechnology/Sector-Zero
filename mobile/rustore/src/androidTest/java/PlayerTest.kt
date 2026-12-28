package com.moongametechnology.sectorzero

import android.content.Intent
import android.os.SystemClock
import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit

/** Exercise the launch intent, actual WebViewAssetLoader and origin-restricted AndroidX port.
 * The runner disables networking before installing this preview. No SDK callbacks are injected. */
class PlayerTest {
    @Test fun offlineCampaignAndShop() = play()

    // The host runs both halves separately. A force-stop kills the instrumentation too.
    @Test fun offlineLoadAndRestore() {
        val phase = InstrumentationRegistry.getArguments().getString("soakPhase")
        assumeTrue(phase != null)
        check(BuildConfig.OFFLINE_STORE)
        play(checkNotNull(phase))
    }

    private fun play(phase: String? = null) {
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
            fun backUntil(closed: String) {
                instrumentation.runOnMainSync { player.onBackPressed() }
                waitFor(closed)
            }
            fun atRoot() {
                // Check the exit contract without showing or accepting the system dialog.
                check(evaluate("window.dispatchEvent(new Event('sector-zero-back', {cancelable:true}))") == "true")
            }
            waitFor("document.querySelector('#sz-home')?.offsetWidth && !document.body.classList.contains('app-starting')")
            if (phase != null) {
                exerciseLoad(player, phase, ::evaluate, ::waitFor, ::tap)
                return
            }
            atRoot()
            tap("#sz-settings")
            waitFor("document.querySelector('#settings.show')")
            backUntil("!document.querySelector('#settings.show')")
            tap("#sz-lang")
            waitFor("document.querySelector('.locmenu')")
            backUntil("!document.querySelector('.locmenu')")
            tap("#sz-mission-1")
            waitFor("!document.querySelector('#sz-map-panel').hidden")
            backUntil("document.querySelector('#sz-map-panel').hidden")
            atRoot()
            if (BuildConfig.OFFLINE_STORE) {
                check(evaluate("!window.SectorZeroStore && !document.querySelector('#dev-notice, #dev-badge') && !!document.querySelector('#sz-data')") == "true")
                tap("#sz-data summary")
                waitFor("document.querySelector('#sz-data').open && document.querySelector('#sz-data p').offsetWidth")
                backUntil("!document.querySelector('#sz-data').open")
                atRoot()
            } else waitFor("!!window.SectorZeroStore")
            tap("#sz-prep")
            tap("[data-prep=hull][data-id=cruiser]")
            tap("[data-prep=bay][data-slot=utility]")
            tap("[data-info=cargo_bay]")
            waitFor("document.querySelector('dialog.sz-detail[open]')")
            backUntil("!document.querySelector('dialog.sz-detail[open]') && document.querySelector('#sz-workshop').offsetWidth")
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
            tap("#sz-new")
            waitFor("document.querySelector('#sz-cancel')?.offsetWidth")
            backUntil("!document.querySelector('#sz-cancel').offsetWidth && document.querySelector('#sz-continue').offsetWidth")
            atRoot()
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
