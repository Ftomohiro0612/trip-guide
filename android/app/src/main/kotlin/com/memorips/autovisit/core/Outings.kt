package com.memorips.autovisit.core

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Pure, on-device logic that turns photo timestamps + positions into "did you go to X?"
 * outing candidates. Nothing in this file touches the network or Android APIs.
 */

data class PhotoMeta(
    val id: Long,
    val takenAtMs: Long,
    val lat: Double?,
    val lng: Double?,
) {
    val hasGps: Boolean get() = lat != null && lng != null
}

data class Facility(
    val slug: String,
    val name: String,
    val category: String,
    val prefecture: String,
    val lat: Double,
    val lng: Double,
)

data class FacilityHit(val facility: Facility, val distanceKm: Double)

enum class Confidence {
    /** One facility is clearly the closest: safe to ask "did you go to X?". */
    CLEAR,

    /** Facilities are nearby but ambiguous: never assert, ask the parent to choose. */
    NEARBY,

    /** No known facility nearby: only the date is suggested. */
    UNKNOWN,
}

data class Outing(
    val key: String,
    val date: LocalDate,
    val startMs: Long,
    val endMs: Long,
    val lat: Double,
    val lng: Double,
    val photoIds: List<Long>,
    val representativeId: Long,
    val previewIds: List<Long>,
    val hits: List<FacilityHit>,
    val confidence: Confidence,
)

/** A parent's answer for one outing; kept on the device so it is never offered twice. */
data class Decision(
    val date: String,
    val lat: Double,
    val lng: Double,
    val startMs: Long,
    val endMs: Long,
    val status: String,
    val visitId: String? = null,
    val facilityName: String? = null,
) {
    companion object {
        const val RECORDED = "recorded"
        const val SKIPPED = "skipped"
    }
}

object OutingRules {
    const val CLUSTER_RADIUS_KM = 2.0
    const val ATTACH_WINDOW_MS = 15 * 60 * 1000L
    const val MIN_PHOTOS = 3
    const val MIN_PHOTOS_UNKNOWN_PLACE = 5

    const val CLEAR_DISTANCE_KM = 0.7
    const val CLEAR_GAP_KM = 0.7
    const val CLEAR_RATIO = 3.0
    const val NEARBY_DISTANCE_KM = 2.0
    const val SUGGEST_DISTANCE_KM = 10.0
    const val MAX_HITS = 5

    const val ROUTINE_RADIUS_KM = 0.3
    const val ROUTINE_MIN_DATES = 4

    const val SAME_OUTING_RADIUS_KM = 1.0
}

private const val EARTH_RADIUS_KM = 6371.0

fun haversineKm(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
    val dLat = Math.toRadians(lat2 - lat1)
    val dLng = Math.toRadians(lng2 - lng1)
    val a = sin(dLat / 2) * sin(dLat / 2) +
        cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLng / 2) * sin(dLng / 2)
    return EARTH_RADIUS_KM * 2 * atan2(sqrt(a), sqrt(1 - a))
}

private fun median(values: List<Double>): Double {
    val sorted = values.sorted()
    val mid = sorted.size / 2
    return if (sorted.size % 2 == 1) sorted[mid] else (sorted[mid - 1] + sorted[mid]) / 2
}

private class Cluster(val date: LocalDate) {
    val gps = mutableListOf<PhotoMeta>()
    val extra = mutableListOf<PhotoMeta>()
    val lat: Double get() = median(gps.map { it.lat!! })
    val lng: Double get() = median(gps.map { it.lng!! })
    val startMs: Long get() = gps.minOf { it.takenAtMs }
    val endMs: Long get() = gps.maxOf { it.takenAtMs }
    val size: Int get() = gps.size + extra.size
}

fun matchFacilities(lat: Double, lng: Double, facilities: List<Facility>): Pair<List<FacilityHit>, Confidence> {
    // Cheap latitude/longitude box first; the list has thousands of rows.
    val latBox = OutingRules.SUGGEST_DISTANCE_KM / 110.0
    val lngBox = OutingRules.SUGGEST_DISTANCE_KM / (111.0 * cos(Math.toRadians(lat)).coerceAtLeast(0.2))
    val hits = facilities.asSequence()
        .filter { kotlin.math.abs(it.lat - lat) <= latBox && kotlin.math.abs(it.lng - lng) <= lngBox }
        .map { FacilityHit(it, haversineKm(lat, lng, it.lat, it.lng)) }
        .filter { it.distanceKm <= OutingRules.SUGGEST_DISTANCE_KM }
        .sortedBy { it.distanceKm }
        .take(OutingRules.MAX_HITS)
        .toList()

    val first = hits.getOrNull(0) ?: return hits to Confidence.UNKNOWN
    val second = hits.getOrNull(1)
    val clear = first.distanceKm <= OutingRules.CLEAR_DISTANCE_KM && (
        second == null ||
            second.distanceKm - first.distanceKm >= OutingRules.CLEAR_GAP_KM ||
            second.distanceKm / first.distanceKm.coerceAtLeast(0.01) >= OutingRules.CLEAR_RATIO
        )
    val confidence = when {
        clear -> Confidence.CLEAR
        first.distanceKm <= OutingRules.NEARBY_DISTANCE_KM -> Confidence.NEARBY
        else -> Confidence.UNKNOWN
    }
    return hits to confidence
}

/**
 * Groups photos into outings: same calendar day and within [OutingRules.CLUSTER_RADIUS_KM]
 * of each other. Photos without a position join an outing only when they sit inside its
 * time range; a day with no positioned photo produces no candidate at all.
 */
fun buildOutings(photos: List<PhotoMeta>, facilities: List<Facility>, zone: ZoneId): List<Outing> {
    fun dateOf(ms: Long): LocalDate = Instant.ofEpochMilli(ms).atZone(zone).toLocalDate()

    val sorted = photos.sortedBy { it.takenAtMs }
    val clusters = mutableListOf<Cluster>()

    for (photo in sorted) {
        if (!photo.hasGps) continue
        val date = dateOf(photo.takenAtMs)
        // Join the nearest same-day cluster so returning to a place later in the day merges.
        val target = clusters
            .filter { it.date == date }
            .map { it to haversineKm(photo.lat!!, photo.lng!!, it.lat, it.lng) }
            .filter { it.second <= OutingRules.CLUSTER_RADIUS_KM }
            .minByOrNull { it.second }
            ?.first
        if (target != null) {
            target.gps.add(photo)
        } else {
            clusters.add(Cluster(date).also { it.gps.add(photo) })
        }
    }

    for (photo in sorted) {
        if (photo.hasGps) continue
        val date = dateOf(photo.takenAtMs)
        clusters.firstOrNull {
            it.date == date &&
                photo.takenAtMs >= it.startMs - OutingRules.ATTACH_WINDOW_MS &&
                photo.takenAtMs <= it.endMs + OutingRules.ATTACH_WINDOW_MS
        }?.extra?.add(photo)
    }

    val outings = clusters.filter { it.size >= OutingRules.MIN_PHOTOS }.map { cluster ->
        val lat = cluster.lat
        val lng = cluster.lng
        val (hits, confidence) = matchFacilities(lat, lng, facilities)
        val all = (cluster.gps + cluster.extra).sortedBy { it.takenAtMs }
        val gpsSorted = cluster.gps.sortedBy { it.takenAtMs }
        val representative = gpsSorted[gpsSorted.size / 2]
        val previews = evenlySpaced(all.map { it.id }.filter { it != representative.id }, 3)
        Outing(
            key = "${cluster.date}|${cluster.startMs}",
            date = cluster.date,
            startMs = cluster.startMs,
            endMs = cluster.endMs,
            lat = lat,
            lng = lng,
            photoIds = all.map { it.id },
            representativeId = representative.id,
            previewIds = previews,
            hits = hits,
            confidence = confidence,
        )
    }

    return outings
        .filter { it.confidence != Confidence.UNKNOWN || it.photoIds.size >= OutingRules.MIN_PHOTOS_UNKNOWN_PLACE }
        .filter { !isRoutinePlace(it, outings) }
        .sortedByDescending { it.startMs }
}

private fun <T> evenlySpaced(items: List<T>, count: Int): List<T> {
    if (items.size <= count) return items
    return (0 until count).map { items[(it * (items.size - 1)) / (count - 1)] }
}

/**
 * Home, nursery and other everyday spots show up on many different days. Unless a
 * facility is a clear match, those are not outings worth asking about.
 */
private fun isRoutinePlace(outing: Outing, all: List<Outing>): Boolean {
    if (outing.confidence == Confidence.CLEAR) return false
    val dates = all
        .filter { haversineKm(outing.lat, outing.lng, it.lat, it.lng) <= OutingRules.ROUTINE_RADIUS_KM }
        .map { it.date }
        .toSet()
    return dates.size >= OutingRules.ROUTINE_MIN_DATES
}

/** True when the parent already recorded or skipped this outing. */
fun isDecided(outing: Outing, decisions: List<Decision>): Boolean {
    val date = outing.date.toString()
    return decisions.any { decision ->
        decision.date == date && (
            haversineKm(outing.lat, outing.lng, decision.lat, decision.lng) <= OutingRules.SAME_OUTING_RADIUS_KM ||
                (outing.startMs <= decision.endMs && decision.startMs <= outing.endMs)
            )
    }
}

/** Mirrors the web app's `makeManualFacilitySlug` so manual places look the same in the DB. */
fun makeManualFacilitySlug(name: String): String {
    val trimmed = name.trim()
    val parts = mutableListOf<String>()
    var index = 0
    while (index < trimmed.length) {
        val codePoint = trimmed.codePointAt(index)
        parts.add(codePoint.toString(36))
        index += Character.charCount(codePoint)
    }
    val encoded = parts.joinToString("-").take(120)
    return "manual-" + encoded.ifEmpty { System.currentTimeMillis().toString(36) }
}

fun normalizeFacilityName(name: String): String = name.trim().lowercase()
