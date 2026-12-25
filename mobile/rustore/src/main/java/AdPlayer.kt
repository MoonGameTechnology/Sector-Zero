package com.moongametechnology.sectorzero

import android.app.Activity
import android.os.Handler
import android.os.Looper
import com.yandex.mobile.ads.common.*
import com.yandex.mobile.ads.rewarded.*

internal class AdPlayer(private val activity: Activity) {
    private val handler = Handler(Looper.getMainLooper())
    private var loader: RewardedAdLoader? = null
    private var creative: RewardedAd? = null
    private var session: Any? = null

    fun cancel() {
        session = null
        handler.removeCallbacksAndMessages(null)
        creative?.setAdEventListener(null)
        creative = null
        loader?.cancelLoading()
    }

    fun show(allowed: () -> Boolean, reply: (String) -> Unit) {
        val current = Any()
        session = current
        val progress = AdProgress()
        fun finish(status: String) {
            if (session !== current) return
            cancel()
            reply(status)
        }
        handler.postDelayed({ finish("unavailable") }, 15000)
        YandexAds.setLocationTracking(false)
        YandexAds.setAppAdAnalyticsReporting(false)
        YandexAds.initialize(activity.applicationContext) {
            activity.runOnUiThread {
                if (session !== current) return@runOnUiThread
                if (!allowed()) { finish("unavailable"); return@runOnUiThread }
                try {
                    val l = loader ?: RewardedAdLoader(activity).also { loader = it }
                    l.loadAd(AdRequest.Builder(BuildConfig.AD_UNIT).build(), object : RewardedAdLoadListener {
                        override fun onAdFailedToLoad(error: AdRequestError) = finish("unavailable")
                        override fun onAdLoaded(ad: RewardedAd) {
                            if (session !== current || creative != null) return
                            if (!allowed()) { finish("unavailable"); return }
                            creative = ad
                            ad.setAdEventListener(object : RewardedAdEventListener {
                                override fun onAdShown() {
                                    if (session !== current) return
                                    handler.removeCallbacksAndMessages(null)
                                    progress.open()
                                }
                                override fun onRewarded(reward: Reward) = progress.reward()
                                override fun onAdDismissed() = finish(progress.dismiss())
                                override fun onAdFailedToShow(error: AdError) = finish("unavailable")
                                override fun onAdClicked() {}
                                override fun onAdImpression(impressionData: ImpressionData?) {}
                            })
                            try { ad.show(activity) } catch (_: Exception) { finish("unavailable") }
                        }
                    })
                } catch (_: Exception) { finish("unavailable") }
            }
        }
    }
}
