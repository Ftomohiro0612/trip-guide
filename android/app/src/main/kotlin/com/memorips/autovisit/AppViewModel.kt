package com.memorips.autovisit

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.memorips.autovisit.core.Confidence
import com.memorips.autovisit.core.Decision
import com.memorips.autovisit.core.Facility
import com.memorips.autovisit.core.Outing
import com.memorips.autovisit.core.buildOutings
import com.memorips.autovisit.core.haversineKm
import com.memorips.autovisit.core.isDecided
import com.memorips.autovisit.core.makeManualFacilitySlug
import com.memorips.autovisit.core.normalizeFacilityName
import com.memorips.autovisit.data.ExistingVisit
import com.memorips.autovisit.data.LocalStore
import com.memorips.autovisit.data.PhotoScanner
import com.memorips.autovisit.data.Session
import com.memorips.autovisit.data.SupabaseApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.LocalDate
import java.time.ZoneId

/** The place a parent confirmed for an outing. */
sealed interface Place {
    val name: String

    data class Known(val facility: Facility) : Place {
        override val name: String get() = facility.name
    }

    data class Manual(override val name: String) : Place
}

data class RecordedInfo(val visitId: String?, val facilityName: String, val alreadyExisted: Boolean)

data class UiState(
    val hasPhotoAccess: Boolean = false,
    val hasLocationAccess: Boolean = false,
    val scanning: Boolean = false,
    val scannedOnce: Boolean = false,
    val photoCount: Int = 0,
    val gpsPhotoCount: Int = 0,
    val outings: List<Outing> = emptyList(),
    val skippedCount: Int = 0,
    val email: String? = null,
    val savingKey: String? = null,
    val loggingIn: Boolean = false,
    val loginError: String? = null,
    val message: String? = null,
    val lastRecorded: RecordedInfo? = null,
    /** Outing waiting for sign-in before it can be saved. */
    val pendingRecord: Pair<Outing, Place>? = null,
    val showLogin: Boolean = false,
)

class AppViewModel(app: Application) : AndroidViewModel(app) {
    private val store = LocalStore(app)
    val scanner = PhotoScanner(app, store)
    private val api = SupabaseApi(store)
    private val zone: ZoneId = ZoneId.systemDefault()

    private var facilities: List<Facility> = emptyList()
    private var allOutings: List<Outing> = emptyList()

    private val _state = MutableStateFlow(UiState(email = store.loadSession()?.email))
    val state: StateFlow<UiState> = _state

    val googleSignInUrl: String get() = api.buildGoogleSignInUrl()

    fun refreshPermissions() {
        val photo = scanner.hasPhotoAccess()
        val location = scanner.hasLocationAccess()
        val changed = photo != _state.value.hasPhotoAccess || location != _state.value.hasLocationAccess
        _state.update { it.copy(hasPhotoAccess = photo, hasLocationAccess = location) }
        if (photo && (changed || !_state.value.scannedOnce)) rescan()
    }

    fun rescan() {
        if (_state.value.scanning || !scanner.hasPhotoAccess()) return
        _state.update { it.copy(scanning = true) }
        viewModelScope.launch {
            try {
                val (outings, result) = withContext(Dispatchers.IO) {
                    if (facilities.isEmpty()) facilities = store.loadFacilities()
                    val since = System.currentTimeMillis() - SCAN_WINDOW_DAYS * 24L * 3600 * 1000
                    val result = scanner.scan(since)
                    buildOutings(result.photos, facilities, zone) to result
                }
                allOutings = outings
                _state.update { it.copy(photoCount = result.scanned, gpsPhotoCount = result.withGps) }
                hideAlreadyRecorded()
                publish()
            } catch (error: Exception) {
                _state.update { it.copy(message = "写真の読み取りに失敗しました: ${error.message}") }
            } finally {
                _state.update { it.copy(scanning = false, scannedOnce = true) }
            }
        }
    }

    /** Outings the parent already recorded on the web must not be offered again. */
    private suspend fun hideAlreadyRecorded() {
        val decisions = store.loadDecisions()
        val open = allOutings.filter { it.confidence == Confidence.CLEAR && !isDecided(it, decisions) }
        if (open.isEmpty()) return
        val existing = runCatching {
            withContext(Dispatchers.IO) {
                val session = api.freshSession() ?: return@withContext emptyList<ExistingVisit>()
                api.listVisitsOn(session, open.map { it.date.toString() })
            }
        }.getOrDefault(emptyList())
        if (existing.isEmpty()) return
        val added = open.mapNotNull { outing ->
            val facility = outing.hits.first().facility
            val match = existing.firstOrNull {
                it.visitedOn == outing.date.toString() && it.facilitySlug == facility.slug
            } ?: return@mapNotNull null
            decisionFor(outing, Decision.RECORDED, match.id, facility.name)
        }
        if (added.isNotEmpty()) store.saveDecisions(decisions + added)
    }

    private fun publish() {
        val decisions = store.loadDecisions()
        val today = LocalDate.now(zone).toString()
        // Decisions older than the scan window can no longer match a candidate.
        val skipped = decisions.count { it.status == Decision.SKIPPED }
        _state.update {
            it.copy(
                outings = allOutings.filter { outing -> !isDecided(outing, decisions) && outing.date.toString() <= today },
                skippedCount = skipped,
            )
        }
    }

    private fun decisionFor(outing: Outing, status: String, visitId: String?, name: String?) = Decision(
        date = outing.date.toString(),
        lat = outing.lat,
        lng = outing.lng,
        startMs = outing.startMs,
        endMs = outing.endMs,
        status = status,
        visitId = visitId,
        facilityName = name,
    )

    fun skip(outing: Outing) {
        store.saveDecisions(store.loadDecisions() + decisionFor(outing, Decision.SKIPPED, null, null))
        publish()
        _state.update { it.copy(message = "見送りました。この候補はもう表示されません。") }
    }

    fun restoreSkipped() {
        store.saveDecisions(store.loadDecisions().filter { it.status != Decision.SKIPPED })
        publish()
    }

    /** Facilities to offer in "場所を直す": nearest first, optionally filtered by name. */
    fun searchPlaces(outing: Outing, query: String): List<Pair<Facility, Double>> {
        val needle = normalizeFacilityName(query)
        if (needle.isEmpty()) return outing.hits.map { it.facility to it.distanceKm }
        return facilities.asSequence()
            .filter { normalizeFacilityName(it.name).contains(needle) }
            .map { it to haversineKm(outing.lat, outing.lng, it.lat, it.lng) }
            .sortedBy { it.second }
            .take(30)
            .toList()
    }

    fun record(outing: Outing, place: Place) {
        if (_state.value.savingKey != null) return
        if (store.loadSession() == null) {
            _state.update { it.copy(pendingRecord = outing to place, loginError = null) }
            return
        }
        _state.update { it.copy(savingKey = outing.key, pendingRecord = null) }
        viewModelScope.launch {
            try {
                val info = withContext(Dispatchers.IO) { save(outing, place) }
                if (info == null) {
                    _state.update { it.copy(pendingRecord = outing to place, email = null, loginError = "もう一度ログインしてください。") }
                } else {
                    publish()
                    _state.update { it.copy(lastRecorded = info) }
                }
            } catch (error: Exception) {
                _state.update { it.copy(message = "記録できませんでした: ${error.message}") }
            } finally {
                _state.update { it.copy(savingKey = null) }
            }
        }
    }

    /** Returns null when sign-in is required again. */
    private fun save(outing: Outing, place: Place): RecordedInfo? {
        val session = api.freshSession() ?: return null
        val visitedOn = outing.date.toString()
        val name = place.name.trim()
        val slug = when (place) {
            is Place.Known -> place.facility.slug
            is Place.Manual -> makeManualFacilitySlug(name)
        }

        val existing = api.listVisitsOn(session, listOf(visitedOn)).firstOrNull {
            it.facilitySlug == slug || normalizeFacilityName(it.facilityName) == normalizeFacilityName(name)
        }
        if (existing != null) {
            remember(outing, existing.id, name)
            return RecordedInfo(existing.id, name, alreadyExisted = true)
        }

        val manual = place is Place.Manual
        val visitId = api.insertVisit(
            session = session,
            facilitySlug = slug,
            facilityName = name,
            visitedOn = visitedOn,
            today = LocalDate.now(zone).toString(),
            placeLat = if (manual) outing.lat else null,
            placeLng = if (manual) outing.lng else null,
        )
        // From here the visit exists: remember it first so a photo failure cannot duplicate it.
        remember(outing, visitId, name)

        val photoIds = (listOf(outing.representativeId) + outing.previewIds).distinct().take(MAX_PHOTOS_PER_VISIT)
        var uploaded = 0
        for ((index, photoId) in photoIds.withIndex()) {
            runCatching {
                val encoded = scanner.encodeForUpload(photoId)
                api.uploadVisitPhoto(session, visitId, encoded, visitedOn, index)
            }.onSuccess { uploaded += 1 }
        }
        if (uploaded == 0 && photoIds.isNotEmpty()) {
            _state.update { it.copy(message = "記録は残しましたが、写真は添付できませんでした。") }
        }
        return RecordedInfo(visitId, name, alreadyExisted = false)
    }

    private fun remember(outing: Outing, visitId: String?, name: String) {
        store.saveDecisions(store.loadDecisions() + decisionFor(outing, Decision.RECORDED, visitId, name))
    }

    // ---------- sign-in ----------

    fun signIn(email: String, password: String) {
        if (_state.value.loggingIn) return
        _state.update { it.copy(loggingIn = true, loginError = null) }
        viewModelScope.launch {
            try {
                val session = withContext(Dispatchers.IO) { api.signInWithPassword(email.trim(), password) }
                onSignedIn(session)
            } catch (error: Exception) {
                _state.update { it.copy(loginError = error.message ?: "ログインできませんでした。") }
            } finally {
                _state.update { it.copy(loggingIn = false) }
            }
        }
    }

    fun completeGoogleSignIn(code: String?, errorDescription: String?) {
        if (code == null) {
            _state.update {
                it.copy(message = "Googleログインを完了できませんでした。${errorDescription ?: ""}")
            }
            return
        }
        _state.update { it.copy(loggingIn = true, loginError = null) }
        viewModelScope.launch {
            try {
                val session = withContext(Dispatchers.IO) { api.exchangeAuthCode(code) }
                onSignedIn(session)
            } catch (error: Exception) {
                _state.update { it.copy(message = "Googleログインを完了できませんでした: ${error.message}") }
            } finally {
                _state.update { it.copy(loggingIn = false) }
            }
        }
    }

    private suspend fun onSignedIn(session: Session) {
        val pending = _state.value.pendingRecord
        _state.update { it.copy(email = session.email, pendingRecord = null, showLogin = false, loginError = null, loggingIn = false) }
        hideAlreadyRecorded()
        publish()
        if (pending != null) record(pending.first, pending.second)
    }

    fun openSignIn() = _state.update { it.copy(showLogin = true, loginError = null) }

    fun cancelSignIn() {
        _state.update { it.copy(pendingRecord = null, showLogin = false, loginError = null) }
    }

    fun signOut() {
        viewModelScope.launch {
            withContext(Dispatchers.IO) { api.signOut() }
            _state.update { it.copy(email = null, message = "ログアウトしました。") }
        }
    }

    fun clearMessage() = _state.update { it.copy(message = null) }
    fun clearRecorded() = _state.update { it.copy(lastRecorded = null) }

    companion object {
        const val SCAN_WINDOW_DAYS = 90
        const val MAX_PHOTOS_PER_VISIT = 2
    }
}
