package com.moongametechnology.sectorzero

/** Only an opened, completed and dismissed creative may grant, once. */
internal class AdProgress {
    private var opened = false
    private var rewarded = false
    private var closed = false
    fun open() { if (!closed) opened = true }
    fun reward() { if (opened && !closed) rewarded = true }
    fun dismiss(): String {
        val success = !closed && opened && rewarded
        closed = true
        return if (success) "ok" else "cancelled"
    }
}
