package com.clashofdonations.cloud

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

private const val DEFAULT_API = "https://cod-cloud-foundation.clash-of-donations.pages.dev"
private val Navy = Color(0xFF070B12)
private val Panel = Color(0xFF101A29)
private val Blue = Color(0xFF299DFF)
private val Muted = Color(0xFF8CA2BA)
private val Green = Color(0xFF63D6A0)
private val Red = Color(0xFFFF7777)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val masterKey = MasterKey.Builder(this).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
        val prefs = EncryptedSharedPreferences.create(
            this, "cod_cloud_secure", masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
        setContent {
            CloudApp(
                context = this,
                savedBase = prefs.getString("base", DEFAULT_API) ?: DEFAULT_API,
                savedToken = prefs.getString("token", "") ?: "",
                saveSession = { base, token ->
                    prefs.edit().putString("base", base).putString("token", token).apply()
                },
                clearSession = { prefs.edit().remove("token").apply() }
            )
        }
    }
}

@Composable
private fun CloudApp(
    context: Context,
    savedBase: String,
    savedToken: String,
    saveSession: (String, String) -> Unit,
    clearSession: () -> Unit
) {
    var base by remember { mutableStateOf(savedBase) }
    var token by remember { mutableStateOf(savedToken) }
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var tab by remember { mutableStateOf("Overview") }
    var status by remember { mutableStateOf(JSONObject()) }
    var storage by remember { mutableStateOf(JSONObject()) }
    val scope = rememberCoroutineScope()

    suspend fun request(path: String, method: String = "GET", body: JSONObject? = null): JSONObject =
        withContext(Dispatchers.IO) {
            val cleanBase = base.trim().trimEnd('/')
            require(cleanBase.startsWith("https://")) { "Use an HTTPS API URL." }
            val connection = (URL(cleanBase + path).openConnection() as HttpURLConnection)
            connection.connectTimeout = 15000
            connection.readTimeout = 30000
            connection.requestMethod = method
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("Content-Type", "application/json")
            if (token.isNotBlank()) connection.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                connection.doOutput = true
                connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val raw = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            connection.disconnect()
            val result = if (raw.isBlank()) JSONObject() else JSONObject(raw)
            if (code !in 200..299) throw Exception(result.optString("error", "HTTP $code"))
            result
        }

    suspend fun refreshAll() {
        val nextStatus = request("/api/cloud-status")
        val nextStorage = request("/api/cloud-storage?limit=100")
        status = nextStatus
        storage = nextStorage
    }

    suspend fun login() {
        val result = request(
            "/api/admin-auth",
            "POST",
            JSONObject().put("action", "login").put("username", username.trim()).put("password", password)
        )
        val newToken = result.optString("token")
        if (!result.optBoolean("ok") || newToken.isBlank()) throw Exception(result.optString("error", "Admin login failed."))
        token = newToken
        password = ""
        saveSession(base, newToken)
        refreshAll()
    }

    LaunchedEffect(token) {
        if (token.isNotBlank()) {
            busy = true
            try { refreshAll(); message = "Connected to COD Cloud." }
            catch (e: Exception) { message = e.message ?: "Connection failed"; if (message.contains("expired", true) || message.contains("login", true)) { token = ""; clearSession() } }
            busy = false
        }
    }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) {
            scope.launch {
                busy = true
                try {
                    uploadFile(context, base, token, uri)
                    storage = request("/api/cloud-storage?limit=100")
                    message = "File uploaded."
                } catch (e: Exception) { message = e.message ?: "Upload failed." }
                busy = false
            }
        }
    }

    MaterialTheme(colorScheme = darkColorScheme(
        primary = Blue, background = Navy, surface = Panel,
        onBackground = Color(0xFFEAF4FF), onSurface = Color(0xFFEAF4FF)
    )) {
        Surface(Modifier.fillMaxSize(), color = Navy) {
            if (token.isBlank()) {
                Column(
                    Modifier.fillMaxSize().padding(22.dp),
                    verticalArrangement = Arrangement.Center
                ) {
                    Text("COD CLOUD", color = Blue, fontSize = 27.sp)
                    Text("PRIVATE INFRASTRUCTURE", color = Muted, fontSize = 11.sp, letterSpacing = 2.sp)
                    Spacer(Modifier.height(28.dp))
                    OutlinedTextField(base, { base = it }, label = { Text("COD API URL") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(username, { username = it }, label = { Text("Admin username") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(password, { password = it }, label = { Text("Admin password") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(16.dp))
                    Button(
                        enabled = !busy && username.isNotBlank() && password.isNotBlank() && base.startsWith("https://"),
                        onClick = {
                            scope.launch {
                                busy = true; message = ""
                                try { login(); message = "Connected." }
                                catch (e: Exception) { message = e.message ?: "Login failed." }
                                busy = false
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text(if (busy) "CONNECTING…" else "CONNECT TO COD CLOUD") }
                    if (message.isNotBlank()) Text(message, color = Red, modifier = Modifier.padding(top = 12.dp))
                    Text("Uses the existing private COD admin account. Session token is encrypted on this device.", color = Muted, fontSize = 12.sp, modifier = Modifier.padding(top = 18.dp))
                }
            } else {
                Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("COD CLOUD", color = Blue, fontSize = 23.sp)
                            Text("PRIVATE CONTROL CENTER", color = Muted, fontSize = 10.sp, letterSpacing = 1.5.sp)
                        }
                        TextButton(onClick = { token = ""; clearSession(); status = JSONObject(); storage = JSONObject() }) { Text("LOG OUT") }
                    }
                    Spacer(Modifier.height(12.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("Overview", "Database", "Sync", "Storage").forEach { label ->
                            FilterChip(selected = tab == label, onClick = { tab = label }, label = { Text(label) })
                        }
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(message.ifBlank { "Private COD infrastructure" }, color = Muted, fontSize = 11.sp, modifier = Modifier.weight(1f))
                        TextButton(enabled = !busy, onClick = {
                            scope.launch { busy = true; try { refreshAll(); message = "Updated just now." } catch (e: Exception) { message = e.message ?: "Refresh failed." }; busy = false }
                        }) { Text("REFRESH") }
                    }
                    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                    when (tab) {
                        "Overview" -> OverviewTab(status)
                        "Database" -> DatabaseTab(status)
                        "Sync" -> SyncTab(status)
                        else -> StorageTab(
                            storage = storage,
                            busy = busy,
                            onUpload = { picker.launch(arrayOf("*/*")) },
                            onDownload = { key ->
                                enqueueDownload(context, base, token, key)
                                message = "Download started. Check the Android download notification."
                            },
                            onDelete = { key ->
                                scope.launch {
                                    busy = true
                                    try {
                                        val encoded = URLEncoder.encode(key, "UTF-8")
                                        request("/api/cloud-storage?key=$encoded", "DELETE")
                                        storage = request("/api/cloud-storage?limit=100")
                                        message = "File deleted."
                                    } catch (e: Exception) { message = e.message ?: "Delete failed." }
                                    busy = false
                                }
                            }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun OverviewTab(data: JSONObject) {
    val counts = data.optJSONObject("tableCounts") ?: JSONObject()
    val active = data.optInt("activeClanCount")
    Column(Modifier.fillMaxSize()) {
        Text("Infrastructure overview", color = Color.White, style = MaterialTheme.typography.titleLarge)
        Spacer(Modifier.height(12.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Metric("DATABASE", data.optString("database", "—"), Modifier.weight(1f))
            Metric("ACTIVE CLANS", active.toString(), Modifier.weight(1f))
        }
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Metric("PLAYER SNAPSHOTS", counts.optLong("player_snapshots").toString(), Modifier.weight(1f))
            Metric("CLAN SNAPSHOTS", counts.optLong("clan_snapshots").toString(), Modifier.weight(1f))
        }
        Spacer(Modifier.height(10.dp))
        Metric("DATABASE RESPONSE", data.optInt("databaseLatencyMs").toString() + " ms", Modifier.fillMaxWidth())
        Spacer(Modifier.height(12.dp))
        Text("Storage: " + (data.optJSONObject("storage")?.optString("provider") ?: "—"), color = Blue)
        Text(data.optJSONObject("storage")?.optString("note") ?: "Storage status unavailable.", color = Muted, fontSize = 12.sp)
        Text("Checked: " + data.optString("checkedAt", "—"), color = Muted, fontSize = 11.sp, modifier = Modifier.padding(top = 8.dp))
    }
}

@Composable
private fun DatabaseTab(data: JSONObject) {
    val counts = data.optJSONObject("tableCounts") ?: JSONObject()
    val names = listOf("clans", "clan_snapshots", "player_snapshots", "cod_current_members", "cod_departed_members", "cod_sync_status", "cod_season_clan_latest", "cod_season_player_latest")
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item { Text("COD database tables", color = Color.White, style = MaterialTheme.typography.titleLarge) }
        items(names) { name ->
            Row(Modifier.fillMaxWidth().background(Panel, RoundedCornerShape(12.dp)).padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(name, color = Color(0xFFEAF4FF))
                Text(counts.optLong(name).toString(), color = Blue)
            }
        }
    }
}

@Composable
private fun SyncTab(data: JSONObject) {
    val rows = data.optJSONArray("sync") ?: JSONArray()
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item { Text("Clan synchronization", color = Color.White, style = MaterialTheme.typography.titleLarge) }
        if (rows.length() == 0) item { Text("No sync status rows returned.", color = Muted) }
        items((0 until rows.length()).map { rows.optJSONObject(it) ?: JSONObject() }) { row ->
            Column(Modifier.fillMaxWidth().background(Panel, RoundedCornerShape(12.dp)).padding(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(row.optString("clanTag", "Unknown clan"), color = Color.White, modifier = Modifier.weight(1f))
                    Text(if (row.optBoolean("ok")) "OK" else "ERROR", color = if (row.optBoolean("ok")) Green else Red)
                }
                Text("Members: " + row.optInt("memberCount") + " · Snapshots: " + row.optInt("snapshotsSaved"), color = Muted, fontSize = 12.sp)
                Text("Checked: " + row.optString("checkedAt", "—"), color = Muted, fontSize = 11.sp)
                if (!row.optString("errorMessage").isNullOrBlank()) Text(row.optString("errorMessage"), color = Red, fontSize = 12.sp)
            }
        }
    }
}

@Composable
private fun StorageTab(storage: JSONObject, busy: Boolean, onUpload: () -> Unit, onDownload: (String) -> Unit, onDelete: (String) -> Unit) {
    val configured = storage.optBoolean("configured")
    val objects = storage.optJSONArray("objects") ?: JSONArray()
    Column(Modifier.fillMaxSize()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Private file storage", color = Color.White, style = MaterialTheme.typography.titleLarge)
                Text(storage.optString("provider", "Cloudflare R2"), color = Muted, fontSize = 12.sp)
            }
            Button(enabled = configured && !busy, onClick = onUpload) { Text("UPLOAD") }
        }
        Spacer(Modifier.height(10.dp))
        if (!configured) {
            Text(storage.optString("message", "R2 bucket binding is not connected."), color = Muted, fontSize = 13.sp)
            Text("The storage UI is ready. Connect a private R2 bucket named COD_CLOUD_STORAGE in Cloudflare Pages settings to enable file operations.", color = Blue, fontSize = 12.sp, modifier = Modifier.padding(top = 12.dp))
        } else {
            Text("Listed page usage: " + readableBytes(storage.optLong("pageBytes")) + if (storage.optBoolean("truncated")) " · more files available" else "", color = Muted, fontSize = 12.sp)
            LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items((0 until objects.length()).map { objects.optJSONObject(it) ?: JSONObject() }) { obj ->
                    Column(Modifier.fillMaxWidth().background(Panel, RoundedCornerShape(12.dp)).padding(12.dp)) {
                        Text(obj.optString("key"), color = Color.White, fontSize = 12.sp)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(readableBytes(obj.optLong("size")), color = Muted, modifier = Modifier.weight(1f))
                            TextButton(enabled = !busy, onClick = { onDownload(obj.optString("key")) }) { Text("DOWNLOAD", color = Blue) }
                            TextButton(enabled = !busy, onClick = { onDelete(obj.optString("key")) }) { Text("DELETE", color = Red) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Metric(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier.background(Panel, RoundedCornerShape(14.dp)).padding(14.dp)) {
        Text(label, color = Muted, fontSize = 10.sp, letterSpacing = 1.sp)
        Spacer(Modifier.height(8.dp))
        Text(value, color = Color.White, style = MaterialTheme.typography.titleLarge)
    }
}


private fun enqueueDownload(context: Context, base: String, token: String, key: String) {
    val encoded = URLEncoder.encode(key, "UTF-8")
    val uri = Uri.parse(base.trimEnd('/') + "/api/cloud-storage?key=" + encoded)
    val filename = key.substringAfterLast('/').ifBlank { "cod-cloud-file.bin" }
    val request = DownloadManager.Request(uri)
        .setTitle(filename)
        .setDescription("COD Cloud private file")
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        .setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, filename)
    request.addRequestHeader("Authorization", "Bearer $token")
    val manager = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
    manager.enqueue(request)
}

private suspend fun uploadFile(context: Context, base: String, token: String, uri: Uri) = withContext(Dispatchers.IO) {
    val name = queryDisplayName(context, uri)
    val contentType = context.contentResolver.getType(uri) ?: "application/octet-stream"
    val connection = (URL(base.trimEnd('/') + "/api/cloud-storage").openConnection() as HttpURLConnection)
    connection.connectTimeout = 15000
    connection.readTimeout = 120000
    connection.requestMethod = "PUT"
    connection.doOutput = true
    connection.setChunkedStreamingMode(64 * 1024)
    connection.setRequestProperty("Authorization", "Bearer $token")
    connection.setRequestProperty("Content-Type", contentType)
    connection.setRequestProperty("x-file-name", name)
    context.contentResolver.openInputStream(uri).use { input ->
        requireNotNull(input) { "Could not open selected file." }
        connection.outputStream.use { output -> input.copyTo(output, 64 * 1024) }
    }
    val code = connection.responseCode
    val stream = if (code in 200..299) connection.inputStream else connection.errorStream
    val raw = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
    connection.disconnect()
    val result = if (raw.isBlank()) JSONObject() else JSONObject(raw)
    if (code !in 200..299) throw Exception(result.optString("error", "Upload failed (HTTP $code)."))
}

private fun queryDisplayName(context: Context, uri: Uri): String {
    val cursor = context.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)
    cursor?.use { if (it.moveToFirst()) return it.getString(0) }
    return "upload.bin"
}

private fun readableBytes(bytes: Long): String {
    if (bytes < 1024) return "$bytes B"
    val units = listOf("KB", "MB", "GB", "TB", "PB")
    var value = bytes.toDouble()
    var index = -1
    do { value /= 1024.0; index++ } while (value >= 1024 && index < units.lastIndex)
    return "%.2f %s".format(value, units[index])
}
