package com.memorips.autovisit.data

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Size
import androidx.core.content.ContextCompat
import androidx.exifinterface.media.ExifInterface
import com.memorips.autovisit.core.PhotoMeta
import java.io.ByteArrayOutputStream
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.max
import kotlin.math.roundToInt

data class ScanResult(
    val photos: List<PhotoMeta>,
    val scanned: Int,
    val withGps: Int,
)

class EncodedPhoto(val body: ByteArray, val thumb: ByteArray, val width: Int, val height: Int)

/** Reads photo dates and positions from the device's own media library. Local only. */
class PhotoScanner(private val context: Context, private val store: LocalStore) {
    private val resolver get() = context.contentResolver
    private val collection: Uri = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL)

    fun uriFor(id: Long): Uri = ContentUris.withAppendedId(collection, id)

    fun hasPhotoAccess(): Boolean {
        fun granted(permission: String) =
            ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
        return when {
            Build.VERSION.SDK_INT >= 34 ->
                granted(Manifest.permission.READ_MEDIA_IMAGES) ||
                    granted(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
            Build.VERSION.SDK_INT >= 33 -> granted(Manifest.permission.READ_MEDIA_IMAGES)
            else -> granted(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
    }

    fun hasLocationAccess(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_MEDIA_LOCATION) ==
            PackageManager.PERMISSION_GRANTED

    fun scan(sinceMs: Long): ScanResult {
        val cache = store.loadPhotoCache()
        val nextCache = HashMap<Long, LocalStore.CachedMeta>()
        val photos = ArrayList<PhotoMeta>()
        val canReadLocation = hasLocationAccess()

        val projection = arrayOf(
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.DATE_TAKEN,
            MediaStore.Images.Media.DATE_ADDED,
            MediaStore.Images.Media.DATE_MODIFIED,
            MediaStore.Images.Media.RELATIVE_PATH,
        )
        val selection =
            "${MediaStore.Images.Media.DATE_TAKEN} >= ? OR ${MediaStore.Images.Media.DATE_ADDED} >= ?"
        val args = arrayOf(sinceMs.toString(), (sinceMs / 1000).toString())

        resolver.query(collection, projection, selection, args, null)?.use { cursor ->
            val idCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
            val takenCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_TAKEN)
            val addedCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_ADDED)
            val modifiedCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_MODIFIED)
            val pathCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.RELATIVE_PATH)
            while (cursor.moveToNext()) {
                val path = cursor.getString(pathCol) ?: ""
                if (path.contains("Screenshot", ignoreCase = true)) continue
                val id = cursor.getLong(idCol)
                val modified = cursor.getLong(modifiedCol)
                val storeTaken = cursor.getLong(takenCol).takeIf { it > 0 }
                val added = cursor.getLong(addedCol) * 1000

                val cached = cache[id]
                // Cache entries are only written for definite answers (see below).
                val meta = if (cached != null && cached.modified == modified) {
                    cached.meta
                } else {
                    val exif = readExif(id, canReadLocation)
                    // Copied or restored photos often have no DATE_TAKEN; the EXIF date is the truth.
                    PhotoMeta(id, storeTaken ?: exif.takenAtMs ?: added, exif.lat, exif.lng)
                }
                // Only remember definite answers; "no position" is cheap to re-check later
                // but must not hide a photo forever if permissions change.
                if (meta.hasGps || canReadLocation) nextCache[id] = LocalStore.CachedMeta(modified, meta)
                if (meta.takenAtMs < sinceMs) continue
                photos.add(meta)
            }
        }

        store.savePhotoCache(nextCache)
        return ScanResult(photos, photos.size, photos.count { it.hasGps })
    }

    private class ExifInfo(val lat: Double?, val lng: Double?, val takenAtMs: Long?)

    private fun readExif(id: Long, withLocation: Boolean): ExifInfo {
        val uri = uriFor(id)
        // Without setRequireOriginal Android strips the position from the file it hands out.
        val candidates = if (withLocation) listOf(MediaStore.setRequireOriginal(uri), uri) else listOf(uri)
        for (candidate in candidates) {
            try {
                resolver.openInputStream(candidate)?.use { stream ->
                    val exif = ExifInterface(stream)
                    val position = exif.latLong?.takeIf { isPlausible(it[0], it[1]) }
                    return ExifInfo(position?.get(0), position?.get(1), parseExifDate(exif))
                }
            } catch (_: Exception) {
                // Try the next way of opening the photo.
            }
        }
        return ExifInfo(null, null, null)
    }

    private fun parseExifDate(exif: ExifInterface): Long? {
        val raw = exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL)
            ?: exif.getAttribute(ExifInterface.TAG_DATETIME)
            ?: return null
        return try {
            // EXIF stores the wall-clock time where the photo was taken.
            LocalDateTime.parse(raw.trim(), EXIF_DATE).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
        } catch (_: Exception) {
            null
        }
    }

    private fun isPlausible(lat: Double, lng: Double) =
        lat in -90.0..90.0 && lng in -180.0..180.0 && !(lat == 0.0 && lng == 0.0)

    fun loadThumbnail(id: Long, sizePx: Int): Bitmap? = try {
        resolver.loadThumbnail(uriFor(id), Size(sizePx, sizePx), null)
    } catch (_: Exception) {
        null
    }

    /**
     * Re-encodes a confirmed photo for upload. Decoding to pixels and compressing again
     * drops every EXIF field, including the GPS position, exactly like the web uploader.
     */
    fun encodeForUpload(id: Long): EncodedPhoto {
        val source = ImageDecoder.createSource(resolver, uriFor(id))
        val full = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val (w, h) = scaled(info.size.width, info.size.height, MAIN_MAX_EDGE)
            decoder.setTargetSize(w, h)
        }
        val (tw, th) = scaled(full.width, full.height, THUMB_MAX_EDGE)
        val thumb = Bitmap.createScaledBitmap(full, tw, th, true)
        try {
            return EncodedPhoto(jpeg(full), jpeg(thumb), full.width, full.height)
        } finally {
            if (thumb !== full) thumb.recycle()
            full.recycle()
        }
    }

    private fun jpeg(bitmap: Bitmap): ByteArray = ByteArrayOutputStream().use { out ->
        bitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, out)
        out.toByteArray()
    }

    private fun scaled(width: Int, height: Int, maxEdge: Int): Pair<Int, Int> {
        val longest = max(width, height)
        if (longest <= maxEdge) return width to height
        val ratio = maxEdge.toDouble() / longest
        return max(1, (width * ratio).roundToInt()) to max(1, (height * ratio).roundToInt())
    }

    companion object {
        private val EXIF_DATE = DateTimeFormatter.ofPattern("yyyy:MM:dd HH:mm:ss")
        private const val MAIN_MAX_EDGE = 1600
        private const val THUMB_MAX_EDGE = 400
        private const val JPEG_QUALITY = 82
    }
}
