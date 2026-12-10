package com.memorips.autovisit.data

import android.util.Base64
import com.memorips.autovisit.BuildConfig
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom

class ApiException(val status: Int, message: String) : Exception(message)

data class ExistingVisit(
    val id: String,
    val facilitySlug: String,
    val facilityName: String,
    val visitedOn: String,
)

/**
 * Minimal client for the same Supabase project the web app uses. Row-level security on
 * the server decides what a signed-in parent may read or write; this class only ever
 * sends data the parent has confirmed.
 */
class SupabaseApi(private val store: LocalStore) {
    private val baseUrl = BuildConfig.SUPABASE_URL.trimEnd('/')
    private val anonKey = BuildConfig.SUPABASE_ANON_KEY

    val isConfigured: Boolean get() = baseUrl.startsWith("https://") && anonKey.isNotEmpty()

    // ---------- auth ----------

    fun signInWithPassword(email: String, password: String): Session {
        val body = JSONObject().put("email", email).put("password", password)
        val json = request("POST", "/auth/v1/token?grant_type=password", body.toString(), token = null)
        return parseSession(JSONObject(json)).also(store::saveSession)
    }

    /** Starts Google sign-in in the browser; the browser returns to memorips://auth-callback. */
    fun buildGoogleSignInUrl(): String {
        val random = ByteArray(48).also { SecureRandom().nextBytes(it) }
        val verifier = Base64.encodeToString(random, URL_SAFE)
        store.pkceVerifier = verifier
        val digest = MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII))
        val challenge = Base64.encodeToString(digest, URL_SAFE)
        return "$baseUrl/auth/v1/authorize?provider=google" +
            "&redirect_to=" + enc(AUTH_CALLBACK) +
            "&code_challenge=" + enc(challenge) +
            "&code_challenge_method=s256"
    }

    fun exchangeAuthCode(code: String): Session {
        val verifier = store.pkceVerifier ?: throw ApiException(0, "ログインをやり直してください。")
        val body = JSONObject().put("auth_code", code).put("code_verifier", verifier)
        val json = request("POST", "/auth/v1/token?grant_type=pkce", body.toString(), token = null)
        store.pkceVerifier = null
        return parseSession(JSONObject(json)).also(store::saveSession)
    }

    fun signOut() {
        val session = store.loadSession()
        store.saveSession(null)
        if (session != null) {
            runCatching { request("POST", "/auth/v1/logout?scope=local", "{}", token = session.accessToken) }
        }
    }

    /** Returns a session whose access token is still valid, refreshing it when needed. */
    fun freshSession(): Session? {
        val session = store.loadSession() ?: return null
        val now = System.currentTimeMillis() / 1000
        if (session.expiresAtSec - now > 60) return session
        return try {
            val body = JSONObject().put("refresh_token", session.refreshToken)
            val json = request("POST", "/auth/v1/token?grant_type=refresh_token", body.toString(), token = null)
            parseSession(JSONObject(json)).also(store::saveSession)
        } catch (error: ApiException) {
            // 400/401 means the refresh token is no longer valid: sign-in is required again.
            if (error.status == 400 || error.status == 401) {
                store.saveSession(null)
                null
            } else {
                throw error
            }
        }
    }

    private fun parseSession(json: JSONObject): Session {
        val user = json.getJSONObject("user")
        val expiresAt = if (json.has("expires_at")) {
            json.getLong("expires_at")
        } else {
            System.currentTimeMillis() / 1000 + json.optLong("expires_in", 3600)
        }
        return Session(
            accessToken = json.getString("access_token"),
            refreshToken = json.getString("refresh_token"),
            expiresAtSec = expiresAt,
            userId = user.getString("id"),
            email = user.optString("email"),
        )
    }

    // ---------- visits ----------

    fun listVisitsOn(session: Session, dates: Collection<String>): List<ExistingVisit> {
        if (dates.isEmpty()) return emptyList()
        val list = dates.distinct().joinToString(",")
        val path = "/rest/v1/visits?select=id,facility_slug,facility_name,visited_on" +
            "&user_id=eq.${session.userId}&visited_on=in.(${enc(list)})"
        val array = JSONArray(request("GET", path, null, session.accessToken))
        return (0 until array.length()).map { i ->
            val o = array.getJSONObject(i)
            ExistingVisit(
                id = o.getString("id"),
                facilitySlug = o.optString("facility_slug"),
                facilityName = o.optString("facility_name"),
                visitedOn = o.optString("visited_on"),
            )
        }
    }

    /** Same payload shape as the web app's "写真から記録" flow. */
    fun insertVisit(
        session: Session,
        facilitySlug: String,
        facilityName: String,
        visitedOn: String,
        today: String,
        placeLat: Double?,
        placeLng: Double?,
    ): String {
        val (year, month) = visitedOn.split("-").let { it[0].toInt() to it[1].toInt() }
        fun payload(withCoordinates: Boolean) = JSONObject()
            .put("user_id", session.userId)
            .put("facility_slug", facilitySlug)
            .put("facility_name", facilityName)
            .put("status", "published")
            .put("visited_on", visitedOn)
            .put("visited_year", year)
            .put("visited_month", month)
            .put("date_precision", "exact")
            .put("is_past_entry", visitedOn < today)
            .put("family_revisit", JSONObject.NULL)
            .put("parent_fatigue", JSONObject.NULL)
            .put("parent_memo", JSONObject.NULL)
            .apply {
                if (withCoordinates) {
                    put("place_latitude", placeLat)
                    put("place_longitude", placeLng)
                }
            }

        val wantsCoordinates = placeLat != null && placeLng != null
        val json = try {
            request(
                "POST", "/rest/v1/visits?select=id", payload(wantsCoordinates).toString(),
                session.accessToken, prefer = "return=representation",
            )
        } catch (error: ApiException) {
            // Older databases may lack the optional coordinate columns (same fallback as web).
            if (!wantsCoordinates || !error.message.orEmpty().contains("place_l")) throw error
            request(
                "POST", "/rest/v1/visits?select=id", payload(false).toString(),
                session.accessToken, prefer = "return=representation",
            )
        }
        return JSONArray(json).getJSONObject(0).getString("id")
    }

    fun deleteVisit(session: Session, visitId: String) {
        request("DELETE", "/rest/v1/visits?id=eq.$visitId&user_id=eq.${session.userId}", null, session.accessToken)
    }

    fun uploadVisitPhoto(
        session: Session,
        visitId: String,
        photo: EncodedPhoto,
        takenOn: String,
        sortOrder: Int,
    ) {
        val photoId = java.util.UUID.randomUUID().toString()
        val storagePath = "${session.userId}/$visitId/$photoId.jpg"
        val thumbPath = "${session.userId}/$visitId/${photoId}_thumb.jpg"
        val uploaded = mutableListOf<String>()
        try {
            upload(session, storagePath, photo.body)
            uploaded.add(storagePath)
            upload(session, thumbPath, photo.thumb)
            uploaded.add(thumbPath)
            val row = JSONObject()
                .put("visit_id", visitId)
                .put("user_id", session.userId)
                .put("storage_path", storagePath)
                .put("thumb_path", thumbPath)
                .put("width", photo.width)
                .put("height", photo.height)
                .put("bytes", photo.body.size)
                .put("taken_on", takenOn)
                .put("sort_order", sortOrder)
            request("POST", "/rest/v1/visit_photos", row.toString(), session.accessToken)
        } catch (error: Exception) {
            if (uploaded.isNotEmpty()) {
                runCatching {
                    val body = JSONObject().put("prefixes", JSONArray(uploaded))
                    request("DELETE", "/storage/v1/object/$BUCKET", body.toString(), session.accessToken)
                }
            }
            throw error
        }
    }

    private fun upload(session: Session, path: String, bytes: ByteArray) {
        request(
            "POST", "/storage/v1/object/$BUCKET/$path", null, session.accessToken,
            rawBody = bytes, contentType = "image/jpeg",
        )
    }

    // ---------- http ----------

    private fun request(
        method: String,
        path: String,
        jsonBody: String?,
        token: String?,
        prefer: String? = null,
        rawBody: ByteArray? = null,
        contentType: String = "application/json",
    ): String {
        if (!isConfigured) throw ApiException(0, "アプリの接続設定がありません。")
        val connection = URL(baseUrl + path).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = method
            connection.connectTimeout = 15_000
            connection.readTimeout = 60_000
            connection.setRequestProperty("apikey", anonKey)
            connection.setRequestProperty("Authorization", "Bearer ${token ?: anonKey}")
            connection.setRequestProperty("Accept", "application/json")
            if (prefer != null) connection.setRequestProperty("Prefer", prefer)
            val payload = rawBody ?: jsonBody?.toByteArray(Charsets.UTF_8)
            if (payload != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", contentType)
                connection.setFixedLengthStreamingMode(payload.size)
                connection.outputStream.use { it.write(payload) }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            if (status !in 200..299) throw ApiException(status, describeError(status, text))
            return text
        } finally {
            connection.disconnect()
        }
    }

    private fun describeError(status: Int, text: String): String {
        val message = runCatching {
            val o = JSONObject(text)
            listOf("msg", "message", "error_description", "error")
                .map { o.optString(it) }
                .firstOrNull { it.isNotEmpty() }
        }.getOrNull() ?: text.take(200)
        return when {
            message.contains("Invalid login credentials") -> "メールアドレスまたはパスワードが間違っています"
            else -> "$message ($status)"
        }
    }

    private fun enc(value: String) = URLEncoder.encode(value, "UTF-8")

    companion object {
        const val AUTH_CALLBACK = "memorips://auth-callback"
        private const val BUCKET = "visit-photos"
        private const val URL_SAFE = Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
    }
}
