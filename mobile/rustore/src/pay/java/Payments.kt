package com.moongametechnology.sectorzero

import android.app.Activity
import android.content.Intent
import org.json.JSONObject
import ru.rustore.sdk.pay.RuStorePayClient
import ru.rustore.sdk.pay.model.*
import java.net.URL
import java.util.UUID
import java.util.concurrent.Executors
import javax.net.ssl.HttpsURLConnection

private data class Quote(val order: String, val proof: String, val amount: Long)
private data class Grant(val order: String, val invoice: String, val purchase: PurchaseId)

internal class Payments(private val activity: Activity) {
    private val sku = BuildConfig.STORE_SKU
    private val mode = BuildConfig.STORE_MODE
    val enabled = mode != "off" && sku.isNotEmpty()
    private val io = Executors.newSingleThreadExecutor()
    private val prefs by lazy { activity.getSharedPreferences("pending-$mode", Activity.MODE_PRIVATE) }
    private val purchases get() = RuStorePayClient.instance.getPurchaseInteractor()
    private var quote: Quote? = null
    private var grant: Grant? = null

    fun handle(intent: Intent) {
        if (enabled && intent.data?.scheme == "${activity.packageName}.rustore.scheme") {
            runCatching { RuStorePayClient.instance.getIntentInteractor().proceedIntent(intent) }
        }
    }
    fun destroy() { io.shutdownNow() }

    private fun post(path: String, data: JSONObject): JSONObject {
        val connection = URL(BuildConfig.VERIFIER + path).openConnection() as HttpsURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 5000
            connection.readTimeout = 16000
            connection.requestMethod = "POST"
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
            val bytes = data.put("sku", sku).put("mode", mode).toString().toByteArray()
            connection.setFixedLengthStreamingMode(bytes.size)
            connection.outputStream.use { it.write(bytes) }
            check(connection.responseCode == 200)
            return JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
        } finally { connection.disconnect() }
    }

    private fun pending(p: ProductPurchase): Boolean =
        p.productType == ProductType.CONSUMABLE_PRODUCT && p.productId.value == sku &&
        p.sandbox == (mode == "sandbox") && p.status == ProductPurchaseStatus.CONFIRMED &&
        p.acknowledgementState == AcknowledgementState.PENDING && p.orderId?.value?.let { prefs.contains(it) } == true

    fun request(op: String, arg: String, allowed: () -> Boolean, done: (JSONObject) -> Unit) {
        fun fail() = done(result("unavailable"))
        if (!enabled || !allowed()) return fail()
        fun online(path: String, data: JSONObject, success: (JSONObject) -> Unit) {
            if (io.isShutdown) return fail()
            io.execute {
                val response = runCatching { post(path, data) }.getOrNull()
                activity.runOnUiThread {
                    if (allowed() && response != null) runCatching { success(response) }.onFailure { fail() }
                    else fail()
                }
            }
        }
        fun verify(p: ProductPurchase, expected: Quote?) {
            val id = p.orderId?.value ?: return fail()
            if (!pending(p) || (expected != null && id != expected.order)) return fail()
            val invoice = p.invoiceId.value.toString()
            online("/verify", JSONObject().put("order", id).put("proof", prefs.getString(id,null))
                .put("invoice", invoice).put("purchase", p.purchaseId.value)) { response ->
                val amount = response.getLong("amount")
                check(response.getString("receipt") == invoice && response.getString("sku") == sku &&
                    amount > 0 && (expected == null || expected.amount == amount))
                grant = Grant(id, invoice, p.purchaseId)
                done(response.put("status", "ok"))
            }
        }
        when (op) {
            "offer" -> {
                quote = null
                purchases.getPurchaseAvailability().addOnFailureListener { fail() }.addOnSuccessListener { availability ->
                    if (availability !is PurchaseAvailabilityResult.Available || !allowed()) fail()
                    else RuStorePayClient.instance.getProductInteractor().getProducts(listOf(ProductId(sku)))
                        .addOnFailureListener { fail() }.addOnSuccessListener products@{ items ->
                            val product = items.singleOrNull { it.productId.value == sku &&
                                it.type == ProductType.CONSUMABLE_PRODUCT } ?: return@products fail()
                            val price = product.price?.value ?: return@products fail()
                            val proof = UUID.randomUUID().toString()
                            online("/offer", JSONObject().put("proof",proof).put("price",price)
                                .put("currency",product.currency.value)) { response ->
                                val id = UUID.fromString(response.getString("order")).toString()
                                val amount = response.getLong("amount")
                                check(amount > 0)
                                quote = Quote(id, proof, amount)
                                done(result("ok").put("sku",sku).put("amount",amount)
                                    .put("price",product.amountLabel.value))
                            }
                        }
                }
            }
            "buy" -> {
                val q = quote ?: return fail()
                quote = null
                if (arg != sku || !prefs.edit().putString(q.order,q.proof).commit()) return fail()
                purchases.purchase(ProductPurchaseParams(productId = ProductId(sku), orderId = OrderId(q.order)))
                    .addOnFailureListener { error ->
                        if (error is RuStorePaymentException.ProductPurchaseCancelled) {
                            prefs.edit().remove(q.order).apply()
                            done(result("cancelled"))
                        } else fail()
                    }.addOnSuccessListener { payment ->
                        if (payment.sandbox != (mode == "sandbox") || activity.isDestroyed) fail()
                        else purchases.getPurchase(payment.purchaseId).addOnFailureListener { fail() }
                            .addOnSuccessListener { if (it is ProductPurchase) verify(it, q) else fail() }
                    }
            }
            "restore" -> {
                if (arg != sku) return fail()
                purchases.getPurchases().addOnFailureListener { fail() }.addOnSuccessListener { items ->
                    val item = items.filterIsInstance<ProductPurchase>().firstOrNull(::pending)
                    if (item == null) done(result("cancelled")) else verify(item, null)
                }
            }
            "ack" -> {
                val g = grant?.takeIf { it.invoice == arg } ?: return fail()
                grant = null
                purchases.updateAcknowledgementState(purchaseId = g.purchase, state = AcknowledgementState.ACKNOWLEDGED)
                    .addOnFailureListener { fail() }.addOnSuccessListener { state ->
                        if (state == AcknowledgementState.ACKNOWLEDGED) {
                            prefs.edit().remove(g.order).apply()
                            done(result("ok"))
                        } else fail()
                    }
            }
            else -> fail()
        }
    }
}
