package com.memorips.autovisit

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.memorips.autovisit.core.Confidence
import com.memorips.autovisit.core.Outing
import com.memorips.autovisit.data.PhotoScanner
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.time.format.DateTimeFormatter
import java.util.Locale

private val Sky = Color(0xFF0284C7)
private val Ink = Color(0xFF0F172A)
private val Muted = Color(0xFF64748B)
private val Paper = Color(0xFFF8FAFC)

class MainActivity : ComponentActivity() {
    private val viewModel: AppViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        handleAuthCallback(intent)
        setContent {
            MaterialTheme(colorScheme = lightColorScheme(primary = Sky, background = Paper, surface = Color.White)) {
                App(viewModel)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleAuthCallback(intent)
    }

    private fun handleAuthCallback(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme != "memorips" || data.host != "auth-callback") return
        viewModel.completeGoogleSignIn(
            code = data.getQueryParameter("code"),
            errorDescription = data.getQueryParameter("error_description"),
        )
        intent.data = null
    }
}

private fun photoPermissions(): Array<String> = buildList {
    when {
        Build.VERSION.SDK_INT >= 34 -> {
            add(Manifest.permission.READ_MEDIA_IMAGES)
            add(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
        }
        Build.VERSION.SDK_INT >= 33 -> add(Manifest.permission.READ_MEDIA_IMAGES)
        else -> add(Manifest.permission.READ_EXTERNAL_STORAGE)
    }
    add(Manifest.permission.ACCESS_MEDIA_LOCATION)
}.toTypedArray()

@Composable
private fun App(viewModel: AppViewModel) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val snackbar = remember { SnackbarHostState() }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { viewModel.refreshPermissions() }

    // Re-check on every return to the app: permissions can change in system settings.
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) viewModel.refreshPermissions()
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    LaunchedEffect(state.message) {
        state.message?.let {
            snackbar.showSnackbar(it)
            viewModel.clearMessage()
        }
    }

    var fixing by remember { mutableStateOf<Outing?>(null) }

    fun openUrl(url: String) {
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    }

    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        containerColor = Paper,
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize()) {
            Header(
                email = state.email,
                onSignIn = viewModel::openSignIn,
                onSignOut = viewModel::signOut,
            )
            when {
                !state.hasPhotoAccess -> Welcome(onAllow = { permissionLauncher.launch(photoPermissions()) })
                else -> CandidateList(
                    state = state,
                    scanner = viewModel.scanner,
                    onRecord = { outing ->
                        // Only a clear match may be saved in one tap; anything else is confirmed first.
                        if (outing.confidence == Confidence.CLEAR) {
                            viewModel.record(outing, Place.Known(outing.hits.first().facility))
                        } else {
                            fixing = outing
                        }
                    },
                    onFix = { fixing = it },
                    onSkip = viewModel::skip,
                    onRescan = viewModel::rescan,
                    onRestoreSkipped = viewModel::restoreSkipped,
                    onAllowLocation = { permissionLauncher.launch(photoPermissions()) },
                )
            }
        }
    }

    fixing?.let { outing ->
        PlaceDialog(
            outing = outing,
            search = { query -> viewModel.searchPlaces(outing, query) },
            onPick = { place ->
                fixing = null
                viewModel.record(outing, place)
            },
            onDismiss = { fixing = null },
        )
    }

    if (state.showLogin || state.pendingRecord != null) {
        LoginDialog(
            loading = state.loggingIn,
            error = state.loginError,
            forRecord = state.pendingRecord != null,
            onSubmit = viewModel::signIn,
            onGoogle = { openUrl(viewModel.googleSignInUrl) },
            onDismiss = viewModel::cancelSignIn,
        )
    }

    state.lastRecorded?.let { info ->
        AlertDialog(
            onDismissRequest = viewModel::clearRecorded,
            title = { Text(if (info.alreadyExisted) "すでに記録がありました" else "記録しました") },
            text = {
                Text(
                    if (info.alreadyExisted) {
                        "この日の「${info.facilityName}」はメモリップに記録済みでした。重複しないよう、新しい記録は作っていません。"
                    } else {
                        "「${info.facilityName}」をメモリップの訪問履歴に残しました。子どもの反応やメモは、メモリップであとから足せます。"
                    },
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    viewModel.clearRecorded()
                    openUrl(
                        if (info.visitId != null) "${BuildConfig.SITE_URL}/mypage/visits/${info.visitId}"
                        else "${BuildConfig.SITE_URL}/mypage/visits",
                    )
                }) { Text("メモリップで見る") }
            },
            dismissButton = { TextButton(onClick = viewModel::clearRecorded) { Text("閉じる") } },
        )
    }
}

@Composable
private fun Header(email: String?, onSignIn: () -> Unit, onSignOut: () -> Unit) {
    Surface(color = Color.White, shadowElevation = 1.dp) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text("メモリップ", fontWeight = FontWeight.Bold, fontSize = 18.sp, color = Ink)
                Text(
                    if (email != null) "$email でログイン中" else "おでかけ候補",
                    fontSize = 12.sp, color = Muted, maxLines = 1,
                )
            }
            if (email != null) {
                TextButton(onClick = onSignOut) { Text("ログアウト") }
            } else {
                TextButton(onClick = onSignIn) { Text("ログイン") }
            }
        }
    }
}

@Composable
private fun Welcome(onAllow: () -> Unit) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Spacer(Modifier.height(16.dp))
        Text("写真を選ばなくても、\nおでかけの候補が並びます", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = Ink)
        Text(
            "この端末の写真の「撮った日時」と「撮った場所」を読み取り、同じおでかけの写真をまとめて、行き先の候補を出します。",
            color = Ink,
        )
        Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("写真の扱い", fontWeight = FontWeight.Bold, color = Ink)
                Text("・候補づくりはすべてこの端末の中で行います。", color = Ink)
                Text("・あなたが「記録する」を押すまで、写真も位置情報もどこにも送りません。", color = Ink)
                Text("・記録するときに送るのは、行き先・日付と、代表の写真(最大2枚、位置情報を取り除いたもの)だけです。", color = Ink)
                Text("・顔の認識はしません。", color = Ink)
            }
        }
        Button(onClick = onAllow, modifier = Modifier.fillMaxWidth()) {
            Text("写真へのアクセスを許可する")
        }
        Text(
            "次の画面で「すべて許可」を選ぶと、これから撮る写真も自動で候補になります。位置情報の確認が出たら「許可」を選んでください。",
            fontSize = 13.sp, color = Muted,
        )
    }
}

private val dateFormat = DateTimeFormatter.ofPattern("M月d日(E)", Locale.JAPAN)

private fun titleFor(outing: Outing): String {
    val day = outing.date.format(dateFormat)
    val name = outing.hits.firstOrNull()?.facility?.name
    return when (outing.confidence) {
        Confidence.CLEAR -> "$day、${name}に行きましたか？"
        Confidence.NEARBY -> "$day、${name}の近くにおでかけしましたか？"
        Confidence.UNKNOWN -> "$day、おでかけしましたか？"
    }
}

@Composable
private fun CandidateList(
    state: UiState,
    scanner: PhotoScanner,
    onRecord: (Outing) -> Unit,
    onFix: (Outing) -> Unit,
    onSkip: (Outing) -> Unit,
    onRescan: () -> Unit,
    onRestoreSkipped: () -> Unit,
    onAllowLocation: () -> Unit,
) {
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        if (!state.hasLocationAccess) {
            item {
                Notice(
                    "写真の「撮った場所」を読む許可がありません。行き先の候補を出すには許可が必要です。",
                    "許可する", onAllowLocation,
                )
            }
        }
        if (state.scanning && state.outings.isEmpty()) {
            item {
                Row(Modifier.fillMaxWidth().padding(24.dp), horizontalArrangement = Arrangement.Center) {
                    CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
                    Spacer(Modifier.width(12.dp))
                    Text("写真を読み取っています…", color = Muted)
                }
            }
        }
        if (!state.scanning && state.scannedOnce && state.outings.isEmpty()) {
            item { EmptyState(state) }
        }
        if (state.outings.isNotEmpty()) {
            item {
                Text("新しいおでかけの候補 ${state.outings.size}件", fontWeight = FontWeight.Bold, color = Ink)
            }
        }
        items(state.outings, key = { it.key }) { outing ->
            OutingCard(
                outing = outing,
                scanner = scanner,
                saving = state.savingKey == outing.key,
                busy = state.savingKey != null,
                onRecord = { onRecord(outing) },
                onFix = { onFix(outing) },
                onSkip = { onSkip(outing) },
            )
        }
        item {
            Column(
                Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                OutlinedButton(onClick = onRescan, enabled = !state.scanning) {
                    Text(if (state.scanning) "読み取り中…" else "写真をもう一度読み取る")
                }
                if (state.skippedCount > 0) {
                    TextButton(onClick = onRestoreSkipped) { Text("見送った候補(${state.skippedCount}件)を戻す") }
                }
                if (state.scannedOnce) {
                    Text(
                        "直近${AppViewModel.SCAN_WINDOW_DAYS}日の写真 ${state.photoCount}枚(うち位置情報つき ${state.gpsPhotoCount}枚)を端末内で確認しました。",
                        fontSize = 12.sp, color = Muted,
                    )
                }
            }
        }
    }
}

@Composable
private fun Notice(text: String, action: String, onAction: () -> Unit) {
    Card(colors = CardDefaults.cardColors(containerColor = Color(0xFFFFF7ED))) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(text, color = Ink)
            OutlinedButton(onClick = onAction) { Text(action) }
        }
    }
}

@Composable
private fun EmptyState(state: UiState) {
    Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("いま確認できる新しいおでかけはありません", fontWeight = FontWeight.Bold, color = Ink)
            val hint = when {
                state.photoCount == 0 ->
                    "直近${AppViewModel.SCAN_WINDOW_DAYS}日の写真が見つかりませんでした。写真へのアクセスが「選択した写真のみ」になっている場合は、端末の設定で「すべて許可」に変えると自動で候補が出ます。"
                state.gpsPhotoCount == 0 ->
                    "写真に位置情報がついていませんでした。カメラアプリの設定で「位置情報タグ(撮影場所を保存)」をオンにすると、次のおでかけから候補が出ます。"
                else ->
                    "同じ場所で3枚以上撮った日があると、ここに候補が並びます。記録済み・見送り済みのおでかけは表示しません。"
            }
            Text(hint, color = Muted)
        }
    }
}

@Composable
private fun OutingCard(
    outing: Outing,
    scanner: PhotoScanner,
    saving: Boolean,
    busy: Boolean,
    onRecord: () -> Unit,
    onFix: () -> Unit,
    onSkip: () -> Unit,
) {
    Card(
        colors = CardDefaults.cardColors(containerColor = Color.White),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
    ) {
        Column {
            Thumb(scanner, outing.representativeId, 1080, Modifier.fillMaxWidth().aspectRatio(4f / 3f))
            if (outing.previewIds.isNotEmpty()) {
                Row(
                    Modifier.padding(start = 12.dp, end = 12.dp, top = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    outing.previewIds.forEach { id ->
                        Thumb(scanner, id, 240, Modifier.size(56.dp).clip(RoundedCornerShape(8.dp)))
                    }
                    Text("写真 ${outing.photoIds.size}枚", fontSize = 12.sp, color = Muted)
                }
            }
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(titleFor(outing), fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Ink)
                when (outing.confidence) {
                    Confidence.CLEAR -> {
                        val facility = outing.hits.first().facility
                        Text("${facility.prefecture}・${facility.category}", fontSize = 13.sp, color = Muted)
                    }
                    Confidence.NEARBY -> Text(
                        "写真の場所から行き先をひとつに決められませんでした。行き先を選んでから記録します。",
                        fontSize = 13.sp, color = Muted,
                    )
                    Confidence.UNKNOWN -> Text(
                        "近くにメモリップの施設が見つかりませんでした。行き先を選ぶか、名前を入力して記録できます。",
                        fontSize = 13.sp, color = Muted,
                    )
                }
                Button(onClick = onRecord, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                    if (saving) {
                        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = Color.White)
                        Spacer(Modifier.width(8.dp))
                        Text("記録しています…")
                    } else {
                        Text(if (outing.confidence == Confidence.CLEAR) "記録する" else "行き先を選んで記録する")
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (outing.confidence == Confidence.CLEAR) {
                        OutlinedButton(onClick = onFix, enabled = !busy, modifier = Modifier.weight(1f)) {
                            Text("場所を直す")
                        }
                    }
                    OutlinedButton(
                        onClick = onSkip, enabled = !busy, modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = Muted),
                    ) { Text("見送る") }
                }
            }
        }
    }
}

@Composable
private fun Thumb(scanner: PhotoScanner, id: Long, sizePx: Int, modifier: Modifier) {
    val bitmap by produceState<android.graphics.Bitmap?>(initialValue = null, id, sizePx) {
        value = withContext(Dispatchers.IO) { scanner.loadThumbnail(id, sizePx) }
    }
    Box(modifier.background(Color(0xFFE2E8F0))) {
        bitmap?.let {
            Image(
                bitmap = it.asImageBitmap(),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

@Composable
private fun PlaceDialog(
    outing: Outing,
    search: (String) -> List<Pair<com.memorips.autovisit.core.Facility, Double>>,
    onPick: (Place) -> Unit,
    onDismiss: () -> Unit,
) {
    var query by remember { mutableStateOf("") }
    val results = remember(query) { search(query) }
    val day = outing.date.format(dateFormat)

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("$day の行き先") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    label = { Text("施設名でさがす") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    if (query.isBlank()) "写真の場所に近い施設" else "検索結果(写真の場所に近い順)",
                    fontSize = 12.sp, color = Muted,
                )
                Column(Modifier.heightIn(max = 280.dp).verticalScroll(rememberScrollState())) {
                    if (results.isEmpty()) {
                        Text("見つかりませんでした。", color = Muted, modifier = Modifier.padding(vertical = 8.dp))
                    }
                    results.forEach { (facility, distanceKm) ->
                        Column(
                            Modifier.fillMaxWidth()
                                .clickable { onPick(Place.Known(facility)) }
                                .padding(vertical = 10.dp),
                        ) {
                            Text(facility.name, color = Ink, fontWeight = FontWeight.Medium)
                            Text(
                                "${facility.prefecture}・${facility.category}・${formatDistance(distanceKm)}",
                                fontSize = 12.sp, color = Muted,
                            )
                        }
                        HorizontalDivider(color = Color(0xFFE2E8F0))
                    }
                }
                if (query.isNotBlank()) {
                    TextButton(onClick = { onPick(Place.Manual(query.trim())) }) {
                        Text("「${query.trim()}」という名前で記録する")
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("やめる") } },
    )
}

private fun formatDistance(km: Double): String =
    if (km < 1) "約${(km * 1000).toInt()}m" else "約${"%.1f".format(km)}km"

@Composable
private fun LoginDialog(
    loading: Boolean,
    error: String?,
    forRecord: Boolean,
    onSubmit: (String, String) -> Unit,
    onGoogle: () -> Unit,
    onDismiss: () -> Unit,
) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("メモリップにログイン") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    if (forRecord) "訪問履歴に残すために、メモリップのアカウントでログインしてください。ログイン後、そのまま記録します。"
                    else "メモリップと同じアカウントでログインします。",
                    fontSize = 13.sp, color = Muted,
                )
                Button(onClick = onGoogle, enabled = !loading, modifier = Modifier.fillMaxWidth()) {
                    Text("Googleでログイン")
                }
                Text("または、メールアドレスでログイン", fontSize = 12.sp, color = Muted)
                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it },
                    label = { Text("メールアドレス") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text("パスワード") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    modifier = Modifier.fillMaxWidth(),
                )
                if (error != null) Text(error, color = Color(0xFFB91C1C), fontSize = 13.sp)
                OutlinedButton(
                    onClick = { onSubmit(email, password) },
                    enabled = !loading && email.isNotBlank() && password.isNotEmpty(),
                    modifier = Modifier.fillMaxWidth(),
                ) { Text(if (loading) "ログイン中…" else "ログイン") }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("あとで") } },
    )
}
