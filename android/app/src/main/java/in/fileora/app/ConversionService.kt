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
import android.util.Log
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
 * App 1.6.1: the notification no longer depends on the service alone. start() posts it directly
 * first, then asks Android for the foreground service; if a phone refuses the service (some
 * Xiaomi / HyperOS versions do), the progress notification is still there. It is on its own channel
 * ("File conversion progress", normal importance but silent) because some phones fold "low"
 * channels away where nobody sees them.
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
      // Android refused (for example the app is no longer in front): the conversion goes on, and the
      // notification that start() posted stays; only the "keep running" part is missing
      Log.w(TAG, "startForeground refused: " + e)
      post(this, n)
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
    NotificationManagerCompat.from(this).cancel(ID)
    stopSelf()
  }

  companion object {
    const val TAG = "FileoraConv"
    const val ID = 7106
    /** 1.6.1: a new channel (an existing channel's importance can't be raised by the app) */
    const val CHANNEL = "fileora_progress2"
    private const val OLD_CHANNEL = "fileora_progress"
    const val ACTION_STOP = "in.fileora.app.CONVERSION_STOP"
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"
    const val EXTRA_PERCENT = "percent"
    const val EXTRA_DATA = "data"
    /** if the app is killed while a conversion runs, a notification Android no longer owns goes away by itself */
    private const val TIMEOUT_MS = 20L * 60 * 1000

    /** true from start() until stop(): update() must not post a notification for a service that isn't running */
    @Volatile private var running = false

    private fun channel(ctx: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
      if (nm.getNotificationChannel(CHANNEL) == null) {
        val ch = NotificationChannel(CHANNEL, "File conversion progress", NotificationManager.IMPORTANCE_DEFAULT)
        ch.description = "Shows how far a file conversion is while Fileora works in the background"
        ch.setSound(null, null)
        ch.enableVibration(false)
        ch.enableLights(false)
        ch.setShowBadge(false)
        nm.createNotificationChannel(ch)
      }
      if (nm.getNotificationChannel(OLD_CHANNEL) != null) nm.deleteNotificationChannel(OLD_CHANNEL)
    }

    /** The progress notification: silent, can't be swiped away while it runs, opens the Conversion screen. */
    fun progress(ctx: Context, title: String, text: String, percent: Int, data: String): Notification {
      channel(ctx)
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
        .setShowWhen(false)
        .setCategory(NotificationCompat.CATEGORY_PROGRESS)
        .setPriority(NotificationCompat.PRIORITY_DEFAULT)
        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .setTimeoutAfter(TIMEOUT_MS)
        .setContentIntent(pi)
      // 0–100 is a bar; -1 is a moving bar (the step can't be measured)
      if (percent in 0..100) b.setProgress(100, percent, false) else b.setProgress(0, 0, true)
      return b.build()
    }

    /** Posts (or replaces) the notification; false when notifications are off or the permission is missing. */
    private fun post(ctx: Context, n: Notification): Boolean {
      val nm = NotificationManagerCompat.from(ctx)
      if (!nm.areNotificationsEnabled()) {
        Log.w(TAG, "notifications are off for Fileora")
        return false
      }
      return try {
        nm.notify(ID, n)
        true
      } catch (e: SecurityException) {
        Log.w(TAG, "notify refused: " + e)
        false
      }
    }

    fun start(ctx: Context, title: String, text: String, percent: Int, data: String): Boolean {
      running = true
      // 1) the notification itself, so it shows even if the phone refuses the service below
      val shown = try {
        post(ctx, progress(ctx, title, text, percent, data))
      } catch (e: Exception) {
        Log.w(TAG, "progress notification failed: " + e)
        false
      }
      // 2) the foreground service, which keeps Android from stopping Fileora while it is in another app
      val i = Intent(ctx, ConversionService::class.java)
        .putExtra(EXTRA_TITLE, title).putExtra(EXTRA_TEXT, text).putExtra(EXTRA_PERCENT, percent).putExtra(EXTRA_DATA, data)
      return try {
        ContextCompat.startForegroundService(ctx, i)
        shown
      } catch (e: Exception) {
        Log.w(TAG, "foreground service not started: " + e)
        shown
      }
    }

    /** Changes the text and the bar of the running notification (no new service start). */
    fun update(ctx: Context, title: String, text: String, percent: Int, data: String): Boolean {
      if (!running) return false
      return try {
        post(ctx, progress(ctx, title, text, percent, data))
      } catch (e: Exception) {
        Log.w(TAG, "update failed: " + e)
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
      try {
        NotificationManagerCompat.from(ctx).cancel(ID)
      } catch (e: Exception) {
        // nothing to remove
      }
    }
  }
}
