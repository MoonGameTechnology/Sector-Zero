package com.moongametechnology.sectorzero

import android.content.Context
import android.content.pm.ActivityInfo
import android.os.Build
import android.os.Bundle
import android.os.Debug
import android.os.PowerManager
import android.os.SystemClock
import android.view.WindowManager
import androidx.test.platform.app.InstrumentationRegistry

/** Runs in the offline preview only. Drive the real game and observe its journal read-only.
 * The only test checkpoint is in private preview preferences, never in the player's save. */
internal fun exerciseLoad(
    player: GameActivity,
    phase: String,
    evaluate: (String) -> String,
    waitFor: (String) -> Unit,
    tap: (String) -> Unit
) {
    val runner = InstrumentationRegistry.getInstrumentation()
    val prefs = player.getSharedPreferences("load_probe", Context.MODE_PRIVATE)
    val journal = "JSON.parse(localStorage.getItem('void.run.v1'))"
    val time = "($journal)?.state.time"
    val map = "document.querySelector('.dl-wave')?.offsetWidth && !document.querySelector('#maploading')?.offsetWidth"
    val identity = "((r) => [r.profileSeed, r.sectorZeroAttempt, r.sectorZeroMission, r.state.seed, r.difficulty, r.mode])($journal)"
    fun report(line: String) = runner.sendStatus(2, Bundle().apply { putString("szProbe", line) })
    fun speed(control: String) {
        if (evaluate("document.querySelector('#spd-$control').offsetWidth") == "0") tap("#phone-speed")
        tap("#spd-$control")
        waitFor("document.querySelector('#spd-$control.on')")
    }
    if (phase == "restore") {
        waitFor("document.querySelector('#sz-continue')?.offsetWidth")
        val before = checkNotNull(prefs.getString("time", null)).toDouble()
        check(before > 0 && evaluate(time).toDouble() == before) { "Saved clock changed on cold launch" }
        check(evaluate("($journal).seal") == prefs.getString("seal", null)) { "Different snapshot on cold launch" }
        tap("#sz-continue")
        waitFor(map)
        waitFor("$time > $before")
        check(evaluate(identity) == prefs.getString("identity", null)) { "Continued a different expedition" }
        check(evaluate("($journal).state.pve.waveNumber").toInt() >= prefs.getInt("wave", 1))
        report("restored gameMs=${evaluate(time)}")
        return
    }

    check(phase == "play")
    val seconds = checkNotNull(InstrumentationRegistry.getArguments().getString("seconds")).toInt()
    check(seconds in 90..480)
    runner.runOnMainSync { player.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    tap("#sz-mission-5")
    tap("#sz-new")
    waitFor("document.querySelector('#comic img')?.naturalWidth > 0")
    tap("#comic-skip")
    waitFor(map)
    waitFor("$time > 10000")
    check(evaluate("($journal).sectorZeroMission") == "5")
    val original = evaluate(identity)
    runner.runOnMainSync { player.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE }
    waitFor("innerWidth > innerHeight && $map")
    runner.runOnMainSync { player.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT }
    waitFor("innerWidth < innerHeight && $map")
    speed("fast")

    // Callback cadence is not rendered FPS. Count long gaps without keeping a frame history.
    evaluate("""
        (() => {
          const s = window.szFrameSample = {callbacks:0, over50ms:0, maxMs:0};
          let last;
          function frame(now) {
            if (last !== undefined) {
              const gap = now - last;
              s.callbacks++;
              if (gap > 50) s.over50ms++;
              s.maxMs = Math.max(s.maxMs, Math.round(gap));
            }
            last = now;
            s.id = requestAnimationFrame(frame);
          }
          s.id = requestAnimationFrame(frame);
        })()
    """.trimIndent())
    val start = SystemClock.elapsedRealtime()
    fun sample() {
        val stats = evaluate("""
            ((r, f) => {
              const fleets = Object.values(r.state.fleets);
              const ships = fleets.reduce((n, fleet) => n + fleet.units.reduce((m, u) => m + u.count, 0), 0);
              return {gameMs: Math.round(r.state.time), wave:r.state.pve.waveNumber,
                fleets:fleets.length, ships, raf:f.callbacks, gaps50:f.over50ms, maxGapMs:f.maxMs};
            })($journal, window.szFrameSample)
        """.trimIndent())
        val thermal = if (Build.VERSION.SDK_INT >= 29) {
            player.getSystemService(PowerManager::class.java)?.currentThermalStatus ?: -1
        } else -1
        report("elapsedMs=${SystemClock.elapsedRealtime() - start} appPssKiB=${Debug.getPss()} thermalStatus=$thermal $stats")
    }
    sample()
    val end = start + seconds * 1000L
    while (SystemClock.elapsedRealtime() < end) {
        SystemClock.sleep((end - SystemClock.elapsedRealtime()).coerceIn(0L, 30000L))
        sample()
    }
    waitFor("($journal)?.state.pve.waveNumber >= ${seconds / 90} && window.szFrameSample.callbacks > 0")
    evaluate("cancelAnimationFrame(window.szFrameSample.id); delete window.szFrameSample")
    check(evaluate(identity) == original)

    // Leave the actual Activity. Android delivers onPause and the game must stay
    // paused on return until the player explicitly resumes it.
    runner.runOnMainSync { check(player.moveTaskToBack(true)) }
    SystemClock.sleep(2500)
    val launch = runner.uiAutomation.executeShellCommand(
        "am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER " +
            "-n ${player.packageName}/${GameActivity::class.java.name}"
    )
    android.os.ParcelFileDescriptor.AutoCloseInputStream(launch).use { it.readBytes() }
    waitFor("!document.hidden && document.querySelector('#spd-pause.on') && $map")
    val paused = evaluate(time).toDouble()
    SystemClock.sleep(5000) // span an autosave interval
    check(evaluate(time).toDouble() == paused) { "Clock ran while paused" }
    speed("play")
    waitFor("$time > $paused")
    speed("pause")
    SystemClock.sleep(6000) // next periodic save, then allow WebView to persist it
    check(evaluate(identity) == original)
    val seal = evaluate("($journal).seal")
    check(seal != "null" && seal.isNotEmpty())
    check(prefs.edit().putString("identity", original).putString("seal", seal)
        .putString("time", evaluate(time)).putInt("wave", evaluate("($journal).state.pve.waveNumber").toInt()).commit())
    report("ready gameMs=${evaluate(time)}")
    SystemClock.sleep(30000)
    error("Host did not force-stop the preview")
}
