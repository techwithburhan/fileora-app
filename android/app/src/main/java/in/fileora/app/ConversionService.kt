package `in`.fileora.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

/**
 * App 1.6: keeps Fileora running while a file conversion is in progress and the person has gone
 * to another app. Android only lets an app go on working in the background with a visible
 * notification (a "foreground service"), so this shows the progress ("Converting 3 of 7 · 42%")
 * for as long as the conversion runs. The service does no work of its own: the upload, the
 * waiting and the download stay in JavaScript (serverJob.ts). It stops when JavaScript says the
 * conversion has ended, or when the person swipes the app away.
 *
 * Started only while the app is open (the person has just tapped Convert), which is when Android
 * allows it. If Android refuses anyway, the conversion still runs and its result can be fetched
 * when the person returns (App 1.2.5 "Get the results").
 */
class ConversionService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent == null || intent.action == ACTION_STOP) {
      stopSelfNow()
      return START_NOT_STICKY
    }
    val n = progress(this, intent.getStringExtra(EXTRA_TITLE) ?: "Fileora", intent.getStringExtra(EXTRA_TEXT) ?: "", intent.getIntExtra(EXTRA_PERCENT, -1), intent.getStringExtra(EXTRA_DATA) ?: "")
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      else startForeground(ID, n)
    } catch (e: Exception) {
      // Android refused (for example the app is no longer in front): the conversion goes on without it
      stopSelf()
    }
    return START_NOT_STICKY
  }

  /** The person swiped Fileora away: nothing is converting any more. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    stopSelfNow()
    super.onTaskRemoved(rootIntent)
  }

  private fun stopSelfNow() {
    running = false
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  companion object {
    const val ID = 7106
    const val CHANNEL = "fileora_progress"
    const val ACTION_STOP = "in.fileora.app.CONVERSION_STOP"
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"
    const val EXTRA_PERCENT = "percent"
    const val EXTRA_DATA = "data"

    /** true from start() until stop(): update() must not post a notification for a service that isn't running */
    @Volatile private var running = false

    /** The progress notification: silent, can't be swiped away while it runs, opens the Conversion screen. */
    fun progress(ctx: Context, title: String, text: String, percent: Int, data: String): Notification {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (nm?.getNotificationChannel(CHANNEL) == null) {
          val ch = NotificationChannel(CHANNEL, "File conversion progress", NotificationManager.IMPORTANCE_LOW)
          ch.description = "Shows how far a file conversion is while Fileora works in the background"
          ch.setSound(null, null)
          nm?.createNotificationChannel(ch)
        }
      }
      val open = Intent(ctx, MainActivity::class.java).apply {
        action = FileoraNotify.ACTION_OPEN
        putExtra(FileoraNotify.EXTRA, data)
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      val pi = PendingIntent.getActivity(ctx, ID, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      val b = NotificationCompat.Builder(ctx, CHANNEL)
        .setSmallIcon(R.drawable.ic_notification)
        .setColor(0xFF17AF64.toInt())
        .setContentTitle(title)
        .setContentText(text)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        .setContentIntent(pi)
      // 0–100 is a bar; -1 is a moving bar (the step can't be measured)
      if (percent in 0..100) b.setProgress(100, percent, false) else b.setProgress(0, 0, true)
      return b.build()
    }

    fun start(ctx: Context, title: String, text: String, percent: Int, data: String): Boolean {
      val i = Intent(ctx, ConversionService::class.java)
        .putExtra(EXTRA_TITLE, title).putExtra(EXTRA_TEXT, text).putExtra(EXTRA_PERCENT, percent).putExtra(EXTRA_DATA, data)
      return try {
        ContextCompat.startForegroundService(ctx, i)
        running = true
        true
      } catch (e: Exception) {
        false
      }
    }

    /** Changes the text and the bar of the running notification (no new service start). */
    fun update(ctx: Context, title: String, text: String, percent: Int, data: String): Boolean {
      if (!running) return false
      val nm = NotificationManagerCompat.from(ctx)
      if (!nm.areNotificationsEnabled()) return false
      return try {
        nm.notify(ID, progress(ctx, title, text, percent, data))
        true
      } catch (e: SecurityException) {
        false
      }
    }

    fun stop(ctx: Context) {
      running = false
      try {
        ctx.stopService(Intent(ctx, ConversionService::class.java))
      } catch (e: Exception) {
        // already stopped
      }
    }
  }
}
