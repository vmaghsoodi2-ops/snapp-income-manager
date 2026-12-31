package ir.driverledger.app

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
import com.google.android.gms.location.*
import org.json.JSONArray
import org.json.JSONObject

class ShiftLocationService : Service() {
    private lateinit var fused: FusedLocationProviderClient
    private var callback: LocationCallback? = null
    private var shiftId: String = ""
    private fun readQueue(): String = getSharedPreferences(PREFS, MODE_PRIVATE).getString(QUEUE_KEY, "[]") ?: "[]"
    override fun onCreate() {
        super.onCreate()
        fused = LocationServices.getFusedLocationProviderClient(this)
        createChannel()
    }
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().remove("active_shift_id").putString(QUEUE_KEY, "[]").apply()
            stopTracking()
            stopSelf()
            return START_NOT_STICKY
        }
        if (intent == null) {
            shiftId = getSharedPreferences(PREFS, MODE_PRIVATE).getString("active_shift_id", "") ?: ""
            if (shiftId.isNotBlank()) { startForegroundCompat(); startTracking() }
        }
        if (intent?.action == ACTION_START) {
            shiftId = intent.getStringExtra(EXTRA_SHIFT_ID) ?: ""
            val prefs = getSharedPreferences(PREFS, MODE_PRIVATE)
            if (prefs.getString("active_shift_id", "") != shiftId) prefs.edit().putString(QUEUE_KEY, "[]").apply()
            prefs.edit().putString("active_shift_id", shiftId).apply()
            startForegroundCompat()
            startTracking()
        }
        return START_STICKY
    }
    private fun startForegroundCompat() {
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        else startForeground(NOTIFICATION_ID, notification)
    }
    private fun buildNotification(): Notification {
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingFlags())
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL_ID) else Notification.Builder(this)
        return builder.setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("شیفت رانندگی فعال است")
            .setContentText("ثبت مسیر GPS ادامه دارد؛ برای پایان شیفت وارد برنامه شوید.")
            .setOngoing(true).setContentIntent(open).build()
    }
    private fun startTracking() {
        if (callback != null) return
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 5000L)
            .setMinUpdateIntervalMillis(3000L).setMinUpdateDistanceMeters(3f).build()
        callback = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                val arr = JSONArray(readQueue())
                for (location in result.locations) {
                    if (location.accuracy > 35f || location.latitude !in -90.0..90.0 || location.longitude !in -180.0..180.0) continue
                    arr.put(JSONObject().put("lat", location.latitude).put("lon", location.longitude)
                        .put("time", location.time).put("accuracy", location.accuracy.toDouble()).put("shiftId", shiftId))
                }
                val trimmed = JSONArray()
                val start = maxOf(0, arr.length() - 12000)
                for (i in start until arr.length()) trimmed.put(arr.getJSONObject(i))
                getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(QUEUE_KEY, trimmed.toString()).apply()
            }
        }
        try { fused.requestLocationUpdates(request, callback!!, mainLooper) }
        catch (_: SecurityException) { stopSelf() }
    }
    private fun stopTracking() {
        callback?.let { fused.removeLocationUpdates(it) }
        callback = null
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE) else { @Suppress("DEPRECATION") stopForeground(true) }
    }
    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(NotificationChannel(CHANNEL_ID, "شیفت و مکان‌یابی", NotificationManager.IMPORTANCE_LOW))
        }
    }
    override fun onBind(intent: Intent?): IBinder? = null
    override fun onDestroy() { stopTracking(); super.onDestroy() }
    companion object {
        const val ACTION_START = "ir.driverledger.START"
        const val ACTION_STOP = "ir.driverledger.STOP"
        const val EXTRA_SHIFT_ID = "shift_id"
        private const val CHANNEL_ID = "driver_shift_tracking"
        private const val NOTIFICATION_ID = 1201
        private const val PREFS = "driver_gps_queue"
        private const val QUEUE_KEY = "points"
        private fun PendingFlags(): Int = if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE else PendingIntent.FLAG_UPDATE_CURRENT
        // Read without deleting: JavaScript acknowledges only after the
        // location points have been persisted to the local driver ledger.
        fun peekPoints(context: Context): String {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            return prefs.getString(QUEUE_KEY, "[]") ?: "[]"
        }
        fun ackPoints(context: Context, count: Int) {
            if (count <= 0) return
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val current = JSONArray(prefs.getString(QUEUE_KEY, "[]") ?: "[]")
            val remaining = JSONArray()
            for (i in count until current.length()) remaining.put(current.getJSONObject(i))
            prefs.edit().putString(QUEUE_KEY, remaining.toString()).apply()
        }
        fun drainPoints(context: Context): String {
            val value = peekPoints(context)
            ackPoints(context, JSONArray(value).length())
            return value
        }
    }
}
