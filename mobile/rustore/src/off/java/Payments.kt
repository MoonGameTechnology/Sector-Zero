package com.moongametechnology.sectorzero

import android.app.Activity
import android.content.Intent
import org.json.JSONObject

/** No Pay SDK, credentials, product IDs or simulated purchases in a preview. */
@Suppress("UNUSED_PARAMETER")
internal class Payments(activity: Activity) {
    val enabled = false
    fun handle(intent: Intent) {}
    fun destroy() {}
    fun request(op: String, arg: String, allowed: () -> Boolean, done: (JSONObject) -> Unit) {
        done(result("unavailable"))
    }
}
