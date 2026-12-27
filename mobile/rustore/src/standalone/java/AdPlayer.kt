package com.moongametechnology.sectorzero

import android.app.Activity

/** The standalone build links no ad SDK. A request can never earn a reward. */
@Suppress("UNUSED_PARAMETER")
internal class AdPlayer(activity: Activity) {
    fun cancel() = Unit
    fun show(allowed: () -> Boolean, reply: (String) -> Unit) = reply("unavailable")
}
