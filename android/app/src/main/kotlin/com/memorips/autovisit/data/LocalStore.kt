package com.memorips.autovisit.data

import android.content.Context
import com.memorips.autovisit.core.Decision
import com.memorips.autovisit.core.Facility
import com.memorips.autovisit.core.PhotoMeta
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

data class Session(
    val accessToken: String,
    val refreshToken: String,
    val expiresAtSec: Long,
    val userId: String,
    val email: String,
)

/**
 * Everything the app remembers lives in app-private storage on the device:
 * the sign-in session, the parent's answers, and a cache of photo dates/positions.
 * None of it is uploaded.
 */
class LocalStore(private val context: Context) {
    private val prefs = context.getSharedPreferences("memorips", Context.MODE_PRIVATE)
    private val cacheFile = File(context.filesDir, "photo_meta_cache.json")

    // --- session ---

    fun loadSession(): Session? {
        val raw = prefs.getString("session", null) ?: return null
        return runCatching {
            val o = JSONObject(raw)
            Session(
                o.getString("access_token"),
                o.getString("refresh_token"),
                o.getLong("expires_at"),
                o.getString("user_id"),
                o.optString("email"),
            )
        }.getOrNull()
    }

    fun saveSession(session: Session?) {
        if (session == null) {
            prefs.edit().remove("session").apply()
            return
        }
        val o = JSONObject()
            .put("access_token", session.accessToken)
            .put("refresh_token", session.refreshToken)
            .put("expires_at", session.expiresAtSec)
            .put("user_id", session.userId)
            .put("email", session.email)
        prefs.edit().putString("session", o.toString()).apply()
    }

    var pkceVerifier: String?
        get() = prefs.getString("pkce_verifier", null)
        set(value) = prefs.edit().putString("pkce_verifier", value).apply()

    // --- decisions ---

    fun loadDecisions(): List<Decision> {
        val raw = prefs.getString("decisions", null) ?: return emptyList()
        return runCatching {
            val array = JSONArray(raw)
            (0 until array.length()).map { i ->
                val o = array.getJSONObject(i)
                Decision(
                    date = o.getString("date"),
                    lat = o.getDouble("lat"),
                    lng = o.getDouble("lng"),
                    startMs = o.getLong("start"),
                    endMs = o.getLong("end"),
                    status = o.getString("status"),
                    visitId = o.optString("visit_id").ifEmpty { null },
                    facilityName = o.optString("facility_name").ifEmpty { null },
                )
            }
        }.getOrDefault(emptyList())
    }

    fun saveDecisions(decisions: List<Decision>) {
        val array = JSONArray()
        for (d in decisions) {
            array.put(
                JSONObject()
                    .put("date", d.date)
                    .put("lat", d.lat)
                    .put("lng", d.lng)
                    .put("start", d.startMs)
                    .put("end", d.endMs)
                    .put("status", d.status)
                    .put("visit_id", d.visitId ?: "")
                    .put("facility_name", d.facilityName ?: ""),
            )
        }
        prefs.edit().putString("decisions", array.toString()).apply()
    }

    // --- photo metadata cache (id -> modified, takenAt, lat, lng) ---

    data class CachedMeta(val modified: Long, val meta: PhotoMeta)

    fun loadPhotoCache(): Map<Long, CachedMeta> {
        if (!cacheFile.exists()) return emptyMap()
        return runCatching {
            val array = JSONArray(cacheFile.readText())
            val map = HashMap<Long, CachedMeta>(array.length())
            for (i in 0 until array.length()) {
                val row = array.getJSONArray(i)
                val id = row.getLong(0)
                val hasGps = !row.isNull(3) && !row.isNull(4)
                map[id] = CachedMeta(
                    modified = row.getLong(1),
                    meta = PhotoMeta(
                        id = id,
                        takenAtMs = row.getLong(2),
                        lat = if (hasGps) row.getDouble(3) else null,
                        lng = if (hasGps) row.getDouble(4) else null,
                    ),
                )
            }
            map
        }.getOrDefault(emptyMap())
    }

    fun savePhotoCache(cache: Map<Long, CachedMeta>) {
        val array = JSONArray()
        for ((id, cached) in cache) {
            array.put(
                JSONArray()
                    .put(id)
                    .put(cached.modified)
                    .put(cached.meta.takenAtMs)
                    .put(cached.meta.lat ?: JSONObject.NULL)
                    .put(cached.meta.lng ?: JSONObject.NULL),
            )
        }
        runCatching { cacheFile.writeText(array.toString()) }
    }

    // --- bundled facility list ---

    fun loadFacilities(): List<Facility> {
        val text = context.assets.open("facilities.json").bufferedReader().use { it.readText() }
        val array = JSONArray(text)
        return (0 until array.length()).map { i ->
            val row = array.getJSONArray(i)
            Facility(
                slug = row.getString(0),
                name = row.getString(1),
                category = row.getString(2),
                prefecture = row.getString(3),
                lat = row.getDouble(4),
                lng = row.getDouble(5),
            )
        }
    }
}
