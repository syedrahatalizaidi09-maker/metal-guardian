package com.metalguardian.app.wear

import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Rect
import android.view.SurfaceHolder
import androidx.wear.watchface.CanvasType
import androidx.wear.watchface.ComplicationSlot
import androidx.wear.watchface.ComplicationSlotsManager
import androidx.wear.watchface.DrawMode
import androidx.wear.watchface.Renderer
import androidx.wear.watchface.TapEvent
import androidx.wear.watchface.TapType
import androidx.wear.watchface.WatchFace
import androidx.wear.watchface.WatchFaceService
import androidx.wear.watchface.WatchFaceType
import androidx.wear.watchface.WatchState
import androidx.wear.watchface.style.CurrentUserStyleRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.time.ZonedDateTime

/** The "Trader Grid" watch face. Tap anywhere → full Metal Guardian dashboard on the watch. */
class TraderGridFace : WatchFaceService() {
    override suspend fun createWatchFace(
        surfaceHolder: SurfaceHolder,
        watchState: WatchState,
        complicationSlotsManager: ComplicationSlotsManager,
        currentUserStyleRepository: CurrentUserStyleRepository,
    ): WatchFace {
        Market.load(applicationContext)
        WatchMonitor.start(applicationContext)
        val r = GridRenderer(applicationContext, surfaceHolder, watchState, currentUserStyleRepository)
        return WatchFace(WatchFaceType.DIGITAL, r).setTapListener(object : WatchFace.TapListener {
            override fun onTapEvent(tapType: Int, tapEvent: TapEvent, complicationSlot: ComplicationSlot?) {
                if (tapType == TapType.UP) try {
                    startActivity(Intent(applicationContext, DashActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (_: Exception) { }
            }
        })
    }
}

class GridRenderer(
    private val ctx: Context,
    surfaceHolder: SurfaceHolder,
    private val watchState: WatchState,
    repo: CurrentUserStyleRepository,
) : Renderer.CanvasRenderer2<GridRenderer.Assets>(surfaceHolder, repo, watchState, CanvasType.HARDWARE, 1000L, false) {

    class Assets : Renderer.SharedAssets { override fun onDestroy() {} }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    init {
        scope.launch {
            while (isActive) {
                val visible = watchState.isVisible.value != false
                val ambient = watchState.isAmbient.value == true
                if (visible) {
                    // screen on: price every minute; dim screen: every 5 minutes (battery)
                    if (Market.refreshIfOld(ctx, if (ambient) 5 * 60_000L else 60_000L)) invalidate()
                }
                delay(if (ambient) 60_000L else 20_000L)
            }
        }
    }

    override suspend fun createSharedAssets() = Assets()

    override fun render(canvas: Canvas, bounds: Rect, zonedDateTime: ZonedDateTime, sharedAssets: Assets) {
        GridPainter.draw(canvas, bounds, zonedDateTime, renderParameters.drawMode == DrawMode.AMBIENT, Market.snap)
    }

    override fun renderHighlightLayer(canvas: Canvas, bounds: Rect, zonedDateTime: ZonedDateTime, sharedAssets: Assets) {
        renderParameters.highlightLayer?.let { canvas.drawColor(it.backgroundTint) }
    }

    override fun onDestroy() { scope.cancel(); super.onDestroy() }
}
