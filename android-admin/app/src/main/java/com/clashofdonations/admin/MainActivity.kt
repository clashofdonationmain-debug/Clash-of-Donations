package com.clashofdonations.admin

import android.os.Bundle
import androidx.fragment.app.FragmentActivity
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

private const val SUPABASE_URL = "https://uadpeouexintxgaxathl.supabase.co"
private const val PUBLIC_KEY = "sb_publishable_1PZBuUM8l50Kvr4MCZG5Jg_AG2v911a"
private const val ADMIN_API = "https://clash-of-donations.pages.dev/api/admin"
private val bg = Color(0xFF070B12)
private val panel = Color(0xFF111A27)
private val blue = Color(0xFF28B8FF)

class MainActivity : FragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val prefs = getSharedPreferences("cod_admin", MODE_PRIVATE)
        setContent {
            MaterialTheme(colorScheme = darkColorScheme(primary = blue, background = bg, surface = panel)) {
                var token by remember { mutableStateOf(prefs.getString("token", "") ?: "") }
                var refreshToken by remember { mutableStateOf(prefs.getString("refresh_token", "") ?: "") }
                var email by remember { mutableStateOf("") }
                var password by remember { mutableStateOf("") }
                var message by remember { mutableStateOf("") }
                var busy by remember { mutableStateOf(false) }
                var tab by remember { mutableStateOf("Requests") }
                var data by remember { mutableStateOf(JSONObject()) }
                var deviceUnlocked by remember { mutableStateOf(false) }

                suspend fun request(path: String, body: JSONObject? = null, bearer: String? = null): JSONObject = withContext(Dispatchers.IO) {
                    val conn = (URL(path).openConnection() as HttpURLConnection)
                    conn.connectTimeout = 15000; conn.readTimeout = 20000
                    conn.requestMethod = if (body == null) "GET" else "POST"
                    conn.setRequestProperty("Content-Type", "application/json")
                    if (bearer != null) conn.setRequestProperty("Authorization", "Bearer $bearer")
                    if (body != null) { conn.doOutput = true; conn.outputStream.use { it.write(body.toString().toByteArray()) } }
                    val stream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
                    val raw = stream.bufferedReader().use { it.readText() }
                    conn.disconnect()
                    JSONObject(raw)
                }

                suspend fun refresh() {
                    data = request(ADMIN_API, bearer = token)
                    if (!data.optBoolean("ok")) throw Exception(data.optString("error", "Could not load admin data"))
                }
                suspend fun action(name: String, values: JSONObject = JSONObject()) {
                    values.put("action", name)
                    val result = request(ADMIN_API, values, token)
                    if (!result.optBoolean("ok")) throw Exception(result.optString("error", "Action failed"))
                    refresh()
                }

                suspend fun renewSession(): String = withContext(Dispatchers.IO) {
                    if (refreshToken.isBlank()) throw Exception("Please log in again")
                    val c = URL(SUPABASE_URL + "/auth/v1/token?grant_type=refresh_token").openConnection() as HttpURLConnection
                    c.requestMethod = "POST"; c.doOutput = true
                    c.setRequestProperty("Content-Type", "application/json")
                    c.setRequestProperty("apikey", PUBLIC_KEY)
                    c.outputStream.use { it.write(JSONObject().put("refresh_token", refreshToken).toString().toByteArray()) }
                    val code = c.responseCode
                    val stream = if (code in 200..299) c.inputStream else c.errorStream
                    val raw = stream.bufferedReader().use { it.readText() }
                    c.disconnect()
                    val auth = JSONObject(raw)
                    val nextAccess = auth.optString("access_token")
                    val nextRefresh = auth.optString("refresh_token")
                    if (code !in 200..299 || nextAccess.isBlank() || nextRefresh.isBlank()) throw Exception("Session expired. Please log in again.")
                    refreshToken = nextRefresh
                    prefs.edit().putString("token", nextAccess).putString("refresh_token", nextRefresh).apply()
                    nextAccess
                }

                LaunchedEffect(token) {
                    if (token.isNotBlank()) {
                        busy = true
                        try {
                            try { refresh() } catch (_: Exception) { token = renewSession(); refresh() }
                        } catch (e: Exception) {
                            message = e.message ?: "Session expired"
                            token = ""; refreshToken = ""
                            prefs.edit().remove("token").remove("refresh_token").apply()
                        }
                        busy = false
                    }
                }

                Surface(Modifier.fillMaxSize(), color = bg) {
                    if (token.isNotBlank() && !deviceUnlocked) {
                        Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
                            Text("CLASH OF DONATIONS", color = blue, style = MaterialTheme.typography.titleLarge)
                            Text("ADMIN DEVICE UNLOCK", color = Color.White, style = MaterialTheme.typography.headlineMedium)
                            Spacer(Modifier.height(18.dp))
                            Text("Unlock with fingerprint, face, or screen lock. Your admin session remains protected.", color = Color.LightGray)
                            Spacer(Modifier.height(18.dp))
                            Button(enabled = !busy, onClick = {
                                val authenticators = BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
                                val availability = BiometricManager.from(this@MainActivity).canAuthenticate(authenticators)
                                if (availability != BiometricManager.BIOMETRIC_SUCCESS) {
                                    message = "Set up fingerprint, face unlock, or a secure screen lock in Android Settings first."
                                } else {
                                    val prompt = BiometricPrompt(this@MainActivity, ContextCompat.getMainExecutor(this@MainActivity), object : BiometricPrompt.AuthenticationCallback() {
                                        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) { deviceUnlocked = true; message = "" }
                                        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) { message = errString.toString() }
                                        override fun onAuthenticationFailed() { message = "Could not verify. Try again." }
                                    })
                                    val info = BiometricPrompt.PromptInfo.Builder().setTitle("Unlock COD Admin").setSubtitle("Verify your identity to open the admin panel").setAllowedAuthenticators(authenticators).build()
                                    prompt.authenticate(info)
                                }
                            }, modifier = Modifier.fillMaxWidth()) { Text("UNLOCK WITH DEVICE SECURITY") }
                            if (message.isNotBlank()) Text(message, color = Color(0xFFFF7777))
                        }
                    } else if (token.isBlank()) {
                        Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
                            Text("CLASH OF DONATIONS", color = blue, style = MaterialTheme.typography.titleLarge)
                            Text("ADMIN CONTROL APP", color = Color.White, style = MaterialTheme.typography.headlineMedium)
                            Spacer(Modifier.height(24.dp))
                            OutlinedTextField(email, { email = it }, label = { Text("Admin email") }, modifier = Modifier.fillMaxWidth(), singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
                            Spacer(Modifier.height(10.dp))
                            OutlinedTextField(password, { password = it }, label = { Text("Password") }, modifier = Modifier.fillMaxWidth(), singleLine = true, visualTransformation = PasswordVisualTransformation())
                            Spacer(Modifier.height(16.dp))
                            Button(enabled = !busy && email.isNotBlank() && password.isNotBlank(), onClick = {
                                busy = true; message = ""
                                kotlinx.coroutines.MainScope().launch {
                                    try {
                                        val auth = withContext(Dispatchers.IO) {
                                            val c = URL("$SUPABASE_URL/auth/v1/token?grant_type=password").openConnection() as HttpURLConnection
                                            c.requestMethod = "POST"; c.doOutput = true
                                            c.setRequestProperty("Content-Type", "application/json"); c.setRequestProperty("apikey", PUBLIC_KEY)
                                            c.outputStream.use { it.write(JSONObject().put("email", email.trim()).put("password", password).toString().toByteArray()) }
                                            val s = if (c.responseCode in 200..299) c.inputStream else c.errorStream
                                            val raw = s.bufferedReader().use { it.readText() }; c.disconnect(); JSONObject(raw)
                                        }
                                        val newToken = auth.optString("access_token")
                                        if (newToken.isBlank()) throw Exception(auth.optString("msg", auth.optString("error_description", "Login failed")))
                                        token = newToken
                                        refreshToken = auth.optString("refresh_token")
                                        prefs.edit().putString("token", newToken).putString("refresh_token", refreshToken).apply()
                                        password = ""
                                    } catch (e: Exception) { message = e.message ?: "Login failed" }
                                    busy = false
                                }
                            }, modifier = Modifier.fillMaxWidth()) { Text(if (busy) "Please wait..." else "LOGIN") }
                            Spacer(Modifier.height(8.dp))
                            OutlinedButton(enabled = !busy && email.isNotBlank(), onClick = {
                                busy = true; message = ""
                                kotlinx.coroutines.MainScope().launch {
                                    try {
                                        withContext(Dispatchers.IO) {
                                            val c = URL(SUPABASE_URL + "/auth/v1/recover").openConnection() as HttpURLConnection
                                            c.requestMethod = "POST"; c.doOutput = true
                                            c.connectTimeout = 15000; c.readTimeout = 20000
                                            c.setRequestProperty("Content-Type", "application/json")
                                            c.setRequestProperty("apikey", PUBLIC_KEY)
                                            c.outputStream.use { it.write(JSONObject().put("email", email.trim()).toString().toByteArray()) }
                                            val code = c.responseCode
                                            val stream = if (code in 200..299) c.inputStream else c.errorStream
                                            val raw = stream.bufferedReader().use { it.readText() }
                                            c.disconnect()
                                            if (code !in 200..299) {
                                                val err = try { JSONObject(raw).optString("msg", JSONObject(raw).optString("message", "Could not send reset email")) } catch (_: Exception) { "Could not send reset email" }
                                                throw Exception(err)
                                            }
                                        }
                                        message = "If this email is registered, a password reset link has been sent. Check Inbox and Spam."
                                    } catch (e: Exception) { message = e.message ?: "Password reset request failed" }
                                    busy = false
                                }
                            }, modifier = Modifier.fillMaxWidth()) { Text("FORGOT PASSWORD") }
                            if (message.isNotBlank()) Text(message, color = if (message.startsWith("If this email")) blue else Color(0xFFFF7777))
                        }
                    } else {
                        Column(Modifier.fillMaxSize().padding(16.dp)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Column { Text("COD ADMIN", color = blue, style = MaterialTheme.typography.titleLarge); Text("Control Center", color = Color.LightGray) }
                                TextButton(onClick = { token = ""; refreshToken = ""; deviceUnlocked = false; prefs.edit().remove("token").remove("refresh_token").apply() }) { Text("LOG OUT") }
                            }
                            Spacer(Modifier.height(14.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                listOf("Requests", "Removals", "Clans").forEach { t ->
                                    FilterChip(selected = tab == t, onClick = { tab = t }, label = { Text(t) })
                                }
                                TextButton(onClick = { busy = true; kotlinx.coroutines.MainScope().launch { try { refresh(); message = "Updated" } catch(e:Exception) { message=e.message ?: "Refresh failed" }; busy=false } }) { Text("↻") }
                            }
                            if (message.isNotBlank()) Text(message, color = blue)
                            val rows = when(tab) { "Requests" -> data.optJSONArray("requests") ?: JSONArray(); "Removals" -> data.optJSONArray("removals") ?: JSONArray(); else -> data.optJSONArray("clans") ?: JSONArray() }
                            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                items((0 until rows.length()).map { rows.optJSONObject(it) ?: JSONObject() }) { item ->
                                    Card(colors = CardDefaults.cardColors(containerColor = panel), shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
                                        Column(Modifier.padding(14.dp)) {
                                            Text(item.optString("name", item.optString("tag")), color = Color.White, style = MaterialTheme.typography.titleMedium)
                                            Text("Tag: " + item.optString("tag") + "   •   Leader: " + item.optString("leader_player_tag", item.optString("leader_name", "—")), color = Color.LightGray)
                                            if (tab == "Requests") {
                                                var category by remember(item.optString("tag")) { mutableStateOf("ac") }
                                                Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                                    listOf("ac", "fair", "private").forEach { c -> FilterChip(selected = category == c, onClick = { category = c }, label = { Text(c.uppercase()) }) }
                                                }
                                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                    Button(onClick = { busy=true; kotlinx.coroutines.MainScope().launch { try { action("approve", JSONObject().put("request_id",item.optLong("id")).put("category",category)); message="Clan approved" } catch(e:Exception){message=e.message ?: "Failed"}; busy=false } }) { Text("APPROVE") }
                                                    OutlinedButton(onClick = { busy=true; kotlinx.coroutines.MainScope().launch { try { action("reject", JSONObject().put("request_id",item.optLong("id"))); message="Request rejected" } catch(e:Exception){message=e.message ?: "Failed"}; busy=false } }) { Text("REJECT") }
                                                }
                                            } else if (tab == "Removals") {
                                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                    Button(onClick = { busy=true; kotlinx.coroutines.MainScope().launch { try { action("remove-approve", JSONObject().put("request_id",item.optLong("id"))); message="Clan removed from public site" } catch(e:Exception){message=e.message ?: "Failed"}; busy=false } }) { Text("APPROVE REMOVE") }
                                                    OutlinedButton(onClick = { busy=true; kotlinx.coroutines.MainScope().launch { try { action("remove-reject", JSONObject().put("request_id",item.optLong("id"))); message="Removal rejected" } catch(e:Exception){message=e.message ?: "Failed"}; busy=false } }) { Text("REJECT") }
                                                }
                                            } else {
                                                var category by remember(item.optString("tag")) { mutableStateOf(item.optString("category", "ac")) }
                                                Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                                    listOf("ac", "fair", "private").forEach { c -> FilterChip(selected = category == c, onClick = { category = c }, label = { Text(c.uppercase()) }) }
                                                }
                                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                    Button(onClick = { busy=true; kotlinx.coroutines.MainScope().launch { try { action("category", JSONObject().put("tag",item.optString("tag")).put("category",category)); message="Category updated" } catch(e:Exception){message=e.message ?: "Failed"}; busy=false } }) { Text("SAVE CATEGORY") }
                                                    OutlinedButton(onClick = { busy=true; kotlinx.coroutines.MainScope().launch { try { action(if(item.optBoolean("approved")) "hide" else "restore", JSONObject().put("tag",item.optString("tag"))); message="Clan visibility updated" } catch(e:Exception){message=e.message ?: "Failed"}; busy=false } }) { Text(if(item.optBoolean("approved")) "HIDE" else "RESTORE") }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
