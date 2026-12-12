package com.memorips.autovisit.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime
import java.time.ZoneId

class OutingsTest {
    private val zone = ZoneId.of("Asia/Tokyo")
    private val zoo = Facility("ueno-zoo", "上野動物園", "動物園", "東京都", 35.7165, 139.7713)
    private val museum = Facility("kahaku", "国立科学博物館", "博物館", "東京都", 35.7163, 139.7765)
    private val farPark = Facility("far-park", "遠い公園", "公園", "千葉県", 35.60, 140.10)
    private val facilities = listOf(zoo, museum, farPark)

    private var nextId = 1L
    private fun photo(day: Int, hour: Int, minute: Int, lat: Double?, lng: Double?) = PhotoMeta(
        id = nextId++,
        takenAtMs = LocalDateTime.of(2026, 12, day, hour, minute).atZone(zone).toInstant().toEpochMilli(),
        lat = lat,
        lng = lng,
    )

    @Test
    fun zooPhotosBecomeOneClearCandidate() {
        val photos = listOf(
            photo(6, 10, 0, 35.7167, 139.7710),
            photo(6, 10, 30, 35.7170, 139.7705),
            photo(6, 11, 0, null, null),
            photo(6, 12, 0, 35.7160, 139.7708),
            photo(6, 13, 0, 35.7168, 139.7712),
        )
        val outings = buildOutings(photos, listOf(zoo, farPark), zone)
        assertEquals(1, outings.size)
        val outing = outings.single()
        assertEquals(Confidence.CLEAR, outing.confidence)
        assertEquals("ueno-zoo", outing.hits.first().facility.slug)
        assertEquals("2026-12-06", outing.date.toString())
        assertEquals(5, outing.photoIds.size)
        assertTrue(outing.representativeId in outing.photoIds)
    }

    @Test
    fun ambiguousNeighboursAreNeverAsserted() {
        // Between the zoo and the museum: must not claim either.
        val photos = (0 until 4).map { photo(6, 10, it * 5, 35.7164, 139.7740) }
        val outing = buildOutings(photos, facilities, zone).single()
        assertEquals(Confidence.NEARBY, outing.confidence)
        assertTrue(outing.hits.size >= 2)
    }

    @Test
    fun differentDaysAndPlacesAreSeparateOutings() {
        val photos = (0 until 3).map { photo(6, 10, it, 35.7167, 139.7710) } +
            (0 until 3).map { photo(7, 10, it, 35.7167, 139.7710) } +
            (0 until 3).map { photo(7, 15, it, 35.6001, 140.1001) }
        val outings = buildOutings(photos, facilities, zone)
        assertEquals(3, outings.size)
        assertEquals(setOf("ueno-zoo", "far-park"), outings.map { it.hits.first().facility.slug }.toSet())
    }

    @Test
    fun tooFewPhotosOrNoGpsGiveNoCandidate() {
        val two = (0 until 2).map { photo(6, 10, it, 35.7167, 139.7710) }
        assertTrue(buildOutings(two, facilities, zone).isEmpty())
        val noGps = (0 until 8).map { photo(6, 10, it, null, null) }
        assertTrue(buildOutings(noGps, facilities, zone).isEmpty())
    }

    @Test
    fun unknownPlaceNeedsMorePhotos() {
        val few = (0 until 4).map { photo(6, 10, it, 34.0, 135.0) }
        assertTrue(buildOutings(few, facilities, zone).isEmpty())
        val many = (0 until 6).map { photo(6, 10, it, 34.0, 135.0) }
        assertEquals(Confidence.UNKNOWN, buildOutings(many, facilities, zone).single().confidence)
    }

    @Test
    fun everydayPlaceIsDropped() {
        val home = (1..5).flatMap { day -> (0 until 6).map { photo(day, 9, it, 34.5, 135.5) } }
        assertTrue(buildOutings(home, facilities, zone).isEmpty())
    }

    @Test
    fun decidedOutingIsNotOfferedAgain() {
        val photos = (0 until 4).map { photo(6, 10, it * 10, 35.7167, 139.7710) }
        val outing = buildOutings(photos, facilities, zone).single()
        val decision = Decision(
            date = "2026-12-06", lat = outing.lat, lng = outing.lng,
            startMs = outing.startMs, endMs = outing.endMs, status = Decision.SKIPPED,
        )
        assertTrue(isDecided(outing, listOf(decision)))

        // Extra photos from the same outing arriving later still match the old decision.
        val more = photos + photo(6, 14, 0, 35.7171, 139.7715)
        assertTrue(isDecided(buildOutings(more, facilities, zone).single(), listOf(decision)))

        val otherDay = decision.copy(date = "2026-12-05")
        assertFalse(isDecided(outing, listOf(otherDay)))
    }

    @Test
    fun manualSlugMatchesWebFormat() {
        // Web: Array.from(name).map(c => c.codePointAt(0).toString(36)).join("-")
        assertEquals("manual-2p-2q", makeManualFacilitySlug(" ab "))
        assertTrue(makeManualFacilitySlug("祖父母の家").startsWith("manual-"))
    }
}
