package ir.driverledger.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

class MainActivity : Activity() {
    private lateinit var web: WebView
    private val url = "https://vmaghsoodi2-ops.github.io/snapp-income-manager/"
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        askPermissions()
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.databaseEnabled = true
        web.settings.setGeolocationEnabled(true)
        web.webViewClient = WebViewClient()
        web.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String?, callback: GeolocationPermissions.Callback?) {
                callback?.invoke(origin, true, false)
            }
        }
        web.addJavascriptInterface(NativeGpsBridge(), "AndroidDriverGps")
        setContentView(web)
        web.loadUrl(url)
    }
    private fun askPermissions() {
        val permissions = mutableListOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        if (Build.VERSION.SDK_INT >= 33) permissions.add(Manifest.permission.POST_NOTIFICATIONS)
        val missing = permissions.filter { ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED }
        if (missing.isNotEmpty()) ActivityCompat.requestPermissions(this, missing.toTypedArray(), 100)
    }
    inner class NativeGpsBridge {
        @JavascriptInterface fun startTracking(shiftId: String) {
            val intent = Intent(this@MainActivity, ShiftLocationService::class.java).apply {
                action = ShiftLocationService.ACTION_START
                putExtra(ShiftLocationService.EXTRA_SHIFT_ID, shiftId)
            }
            ContextCompat.startForegroundService(this@MainActivity, intent)
        }
        @JavascriptInterface fun stopTracking() {
            stopService(Intent(this@MainActivity, ShiftLocationService::class.java))
        }
        @JavascriptInterface fun drainPoints(): String = ShiftLocationService.drainPoints(this@MainActivity)
    }
    override fun onBackPressed() {
        if (::web.isInitialized && web.canGoBack()) web.goBack() else super.onBackPressed()
    }
}
