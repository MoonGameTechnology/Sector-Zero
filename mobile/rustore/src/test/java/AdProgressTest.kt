package com.moongametechnology.sectorzero

import org.junit.Assert.assertEquals
import org.junit.Test

class AdProgressTest {
    @Test fun interruptedOrInvalid() {
        val closed = AdProgress()
        closed.open()
        assertEquals("cancelled", closed.dismiss())
        closed.reward()
        assertEquals("cancelled", closed.dismiss())
        val early = AdProgress()
        early.reward()
        early.open()
        assertEquals("cancelled", early.dismiss())
    }

    @Test fun completedOnce() {
        val ad = AdProgress()
        ad.open()
        ad.reward()
        ad.reward()
        assertEquals("ok", ad.dismiss())
        assertEquals("cancelled", ad.dismiss())
    }
}
