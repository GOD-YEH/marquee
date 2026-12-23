package io.github.godyeh.marquee.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.EaseInOut
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.ApiException
import io.github.godyeh.marquee.core.PublicUser
import io.github.godyeh.marquee.core.QuickConnectStart
import io.github.godyeh.marquee.core.Session
import io.github.godyeh.marquee.ui.drift
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.Relogin
import io.github.godyeh.marquee.ui.components.Artwork
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqIconButton
import io.github.godyeh.marquee.ui.components.MqSpinner
import io.github.godyeh.marquee.ui.components.MqTextField
import io.github.godyeh.marquee.ui.components.Pressable
import io.github.godyeh.marquee.ui.components.SkeletonBox
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.thisDevice
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** In the order they come, for which way the card moves. */
private enum class Step { Server, Who, User, Quick }

private const val POLL_MS = 3_000L

/** What's being waited for: the address, a password, a code, or someone without a password (their id). */
private const val SERVER = "server"
private const val USER = "user"
private const val QUICK = "quick"

/**
 * Sign-in (§7): the server's address, then who's watching, then their password or Quick Connect. The
 * same steps and words as on the desktop. After signing out it starts with who's watching, on the
 * same server; when the server ended the session, with that person's password.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LoginScreen(given: Relogin?) {
    val app = LocalApp.current
    val auth = app.graph.auth
    val sessions = app.graph.sessions
    val device = thisDevice()
    val scope = rememberCoroutineScope()
    // Kept as it was: it's gone the moment signing in works, while this page is still on its way out.
    val relogin = remember { given }

    val first = remember { if (relogin != null) Step.User else if (sessions.lastServer != null) Step.Who else Step.Server }
    var step by rememberSaveable { mutableStateOf(first) }
    var server by rememberSaveable { mutableStateOf(relogin?.server ?: sessions.lastServer.orEmpty()) }
    var serverName by rememberSaveable { mutableStateOf((if (relogin != null) relogin.serverName else sessions.lastServerName).orEmpty()) }
    var user by rememberSaveable { mutableStateOf(relogin?.userName ?: sessions.lastUser.orEmpty()) }
    /** Who the server shows on its sign-in page (null: not here yet), and the one picked. */
    var people by remember { mutableStateOf<List<PublicUser>?>(null) }
    var who by remember { mutableStateOf<PublicUser?>(null) }
    var pw by remember { mutableStateOf("") }
    var seePw by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf<String?>(null) }
    var err by remember { mutableStateOf("") }
    var shakes by remember { mutableIntStateOf(0) }
    var quickOn by remember { mutableStateOf(false) }
    var quick by remember { mutableStateOf<QuickConnectStart?>(null) }

    fun show(next: Step) {
        err = ""
        step = next
    }

    fun fail(text: String) {
        err = text
        shakes++
    }

    fun done(s: Session) = app.signedIn(s.copy(serverName = serverName.ifEmpty { null }))

    /** One thing at a time; whatever goes wrong shows under the form. */
    fun work(what: String, otherwise: String, block: suspend () -> Unit) {
        if (busy != null) return
        err = ""
        busy = what
        scope.launch {
            try {
                block()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                fail(e.message ?: otherwise)
            } finally {
                busy = null
            }
        }
    }

    fun connect() {
        val typed = server.trim()
        if (typed.isEmpty()) return
        work(SERVER, "") {
            val found = try {
                auth.findServer(typed)
            } catch (e: ApiException) {
                throw ApiException(
                    e.status,
                    if (e.status != 0) "${e.message} Check the address and port."
                    else "Couldn’t reach a Jellyfin server at $typed. Check the address, and that $device is on the same network.",
                )
            }
            val users = runCatching { auth.publicUsers(found.server) }.getOrDefault(emptyList())
            server = found.server
            serverName = found.info.serverName
            people = users
            who = null
            user = ""
            pw = ""
            show(if (users.isEmpty()) Step.User else Step.Who)
        }
    }

    fun signIn(name: String, password: String, from: String) = work(from, "Couldn’t sign in.") { done(auth.login(server, name, password)) }

    fun startQuick() = work(QUICK, "Couldn’t start Quick Connect.") {
        quick = try {
            auth.quickConnectStart(server)
        } catch (e: ApiException) {
            throw if (e.status == 401) ApiException(401, "Quick Connect is turned off on this server.") else e
        }
        if (step != Step.Quick) show(Step.Quick)
    }

    // Signed out: the server stays, for whoever watches next. Asked again when Android had to start the app over.
    LaunchedEffect(step == Step.Who && people == null) {
        if (step != Step.Who || people != null) return@LaunchedEffect
        try {
            people = auth.publicUsers(server)
            if (people!!.isEmpty()) show(Step.User)
        } catch (e: ApiException) {
            show(Step.Server)
        }
    }

    // Offer Quick Connect only when the server has it turned on.
    val signingIn = step == Step.Who || step == Step.User
    LaunchedEffect(signingIn, server) {
        if (signingIn && server.isNotEmpty()) quickOn = auth.quickConnectEnabled(server)
    }

    // While a code is showing, ask the server every few seconds whether it was approved.
    LaunchedEffect(step, quick) {
        val c = quick
        if (step != Step.Quick || c == null) return@LaunchedEffect
        while (true) {
            delay(POLL_MS)
            val approved = try {
                auth.quickConnectApproved(server, c.secret)
            } catch (e: ApiException) {
                if (e.status == 404) {
                    quick = null
                    err = "That code has expired."
                    return@LaunchedEffect
                }
                false // Anything else (a network blip): keep waiting.
            }
            if (!approved) continue
            try {
                done(auth.quickConnectLogin(server, c.secret))
            } catch (e: ApiException) {
                quick = null
                err = e.message ?: "Quick Connect sign-in failed."
            }
            return@LaunchedEffect
        }
    }

    /** The step before this one, and what its arrow says. */
    val before = when (step) {
        Step.Server -> null
        Step.Who -> Step.Server to "Change Server"
        Step.User -> if (people.isNullOrEmpty()) Step.Server to "Change Server" else Step.Who to "Back"
        Step.Quick -> (if (people.isNullOrEmpty()) Step.User else Step.Who) to "Use a Password"
    }

    fun back() {
        quick = null
        before?.let { (to) -> show(to) }
    }
    // Back leaves the app from the step it opened with.
    BackHandler(before != null && step != first) { back() }

    val compact = LocalMqLayout.current.compact
    val shake = shaking(shakes)
    Box(Modifier.fillMaxSize().background(MqColor.bg)) {
        Glow()
        Column(
            Modifier
                .fillMaxSize()
                .windowInsetsPadding(WindowInsets.safeDrawing)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = MqSpace.sp4, vertical = MqSpace.sp6),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Column(
                Modifier
                    .offset { IntOffset((shake.value * density).toInt(), 0) }
                    .widthIn(max = 420.dp)
                    .fillMaxWidth()
                    .dropShadow(MqShape.lg, Shadow(radius = 80.dp, color = Color.Black, offset = DpOffset(0.dp, 30.dp), alpha = 0.5f))
                    .clip(MqShape.lg)
                    .background(CardFill)
                    .border(1.dp, MqColor.line, MqShape.lg)
                    .padding(horizontal = if (compact) MqSpace.sp6 else MqSpace.sp10, vertical = if (compact) MqSpace.sp8 else MqSpace.sp10),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2), modifier = Modifier.clearAndSetSemantics { contentDescription = "Marquee" }) {
                        Box(Modifier.size(12.dp).dropShadow(MqShape.full, Shadow(radius = 14.dp, color = MqColor.accent, alpha = 0.7f)).background(BrandDot, MqShape.full))
                        Text("Marquee", color = MqColor.text, fontSize = MqType.xl2, fontWeight = FontWeight.Bold, letterSpacing = (-0.02).em)
                    }
                    if (before != null) MqIconButton(R.drawable.ic_back, before.second, ::back, Modifier.align(Alignment.CenterStart).offset(x = (-14).dp), restTint = MqColor.text2)
                }
                Spacer(Modifier.height(MqSpace.sp6))
                AnimatedContent(step, Modifier.fillMaxWidth(), transitionSpec = stepping(), contentAlignment = Alignment.TopCenter, label = "sign-in step") { at ->
                    Column(
                        Modifier.fillMaxWidth().animateContentSize(MqMotion.arriving(MqMotion.base)),
                        verticalArrangement = Arrangement.spacedBy(MqSpace.sp3), horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        val where = listOf(serverName, server.replace(Regex("^https?://"), "")).filter { it.isNotEmpty() }.joinToString(" · ")
                        when (at) {
                            Step.Server -> {
                                val focus = remember { FocusRequester() }
                                LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
                                Title("Connect to Jellyfin")
                                Said("Enter your server’s address.")
                                MqTextField(
                                    server, { server = it }, "Server address", placeholder = "192.168.1.10 or jellyfin.example.com",
                                    keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, onIme = ::connect,
                                    modifier = Modifier.fillMaxWidth().focusRequester(focus),
                                )
                                FormError(err)
                                MqButton("Continue", ::connect, Modifier.fillMaxWidth(), kind = ButtonKind.Primary, enabled = server.isNotBlank(), busy = busy == SERVER)
                            }
                            Step.Who -> {
                                // With a keyboard or a remote, the first person is ready to be chosen.
                                val firstPerson = remember { FocusRequester() }
                                val keys = LocalInputModeManager.current.inputMode == InputMode.Keyboard
                                LaunchedEffect(people != null, keys) { if (keys) runCatching { firstPerson.requestFocus() } }
                                Title("Who’s Watching?")
                                Said(where)
                                FlowRow(
                                    Modifier.fillMaxWidth().heightIn(max = 340.dp).verticalScroll(rememberScrollState()).padding(vertical = MqSpace.sp2),
                                    horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2, Alignment.CenterHorizontally),
                                    verticalArrangement = Arrangement.spacedBy(MqSpace.sp4),
                                ) {
                                    people?.forEachIndexed { i, u ->
                                        PersonTile(u.name, enabled = busy == null, modifier = if (i == 0) Modifier.focusRequester(firstPerson) else Modifier, onClick = {
                                            // Without a password there's nothing to ask for.
                                            if (!u.hasPassword) signIn(u.name, "", u.id)
                                            else {
                                                who = u
                                                user = u.name
                                                pw = ""
                                                show(Step.User)
                                            }
                                        }) { Avatar(server, u, busy = busy == u.id) }
                                    } ?: repeat(2) {
                                        Column(Modifier.width(TILE).clearAndSetSemantics {}, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
                                            SkeletonBox(Modifier.size(FACE), MqShape.full)
                                            SkeletonBox(Modifier.width(64.dp).height(12.dp))
                                        }
                                    }
                                    PersonTile("Someone Else", enabled = busy == null, onClick = {
                                        who = null
                                        user = ""
                                        pw = ""
                                        show(Step.User)
                                    }) {
                                        Box(Modifier.size(FACE).background(MqColor.fill2, MqShape.full), contentAlignment = Alignment.Center) {
                                            Icon(painterResource(R.drawable.ic_person), contentDescription = null, tint = MqColor.muted, modifier = Modifier.size(30.dp))
                                        }
                                    }
                                }
                                FormError(err)
                                if (quickOn) MqButton("Use Quick Connect", ::startQuick, Modifier.fillMaxWidth(), enabled = busy == null, busy = busy == QUICK)
                            }
                            Step.User -> {
                                val name = remember { FocusRequester() }
                                val password = remember { FocusRequester() }
                                LaunchedEffect(Unit) { runCatching { (if (user.isEmpty()) name else password).requestFocus() } }
                                val picked = who
                                if (picked != null) Avatar(server, picked)
                                Title(picked?.name ?: "Sign In")
                                Said(where)
                                if (relogin != null) Notice("Your server signed you out. Sign in again to carry on.")
                                if (picked == null) {
                                    MqTextField(
                                        user, { user = it }, "Username", autofill = ContentType.Username, modifier = Modifier.fillMaxWidth().focusRequester(name),
                                    )
                                }
                                val go = { if (user.isNotBlank()) signIn(user.trim(), pw, USER) }
                                MqTextField(
                                    pw, { pw = it }, "Password", password = true, revealed = seePw, imeAction = ImeAction.Go, onIme = go, autofill = ContentType.Password,
                                    trailing = { MqIconButton(if (seePw) R.drawable.ic_eye_off else R.drawable.ic_eye, if (seePw) "Hide Password" else "Show Password", { seePw = !seePw }, iconSize = 18.dp) },
                                    modifier = Modifier.fillMaxWidth().focusRequester(password),
                                )
                                FormError(err)
                                MqButton("Sign In", go, Modifier.fillMaxWidth(), kind = ButtonKind.Primary, enabled = user.isNotBlank() && busy == null, busy = busy == USER)
                                if (quickOn) MqButton("Use Quick Connect", ::startQuick, Modifier.fillMaxWidth(), enabled = busy == null, busy = busy == QUICK)
                            }
                            Step.Quick -> {
                                val focus = LocalFocusManager.current
                                LaunchedEffect(Unit) { focus.clearFocus() }
                                Title("Quick Connect")
                                Said(where)
                                Text(
                                    buildAnnotatedString {
                                        append("On a phone or computer where you’re signed in to Jellyfin, open your user settings, choose ")
                                        withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Quick Connect") }
                                        append(" and enter this code:")
                                    },
                                    color = MqColor.text, style = MaterialTheme.typography.bodyLarge, textAlign = TextAlign.Center, modifier = Modifier.padding(bottom = MqSpace.sp2),
                                )
                                val c = quick
                                if (c != null) {
                                    Code(c.code)
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
                                        MqSpinner(size = 18.dp)
                                        Text("Waiting for approval…", color = MqColor.muted, style = MaterialTheme.typography.bodySmall)
                                    }
                                } else {
                                    MqButton("Get a New Code", ::startQuick, Modifier.fillMaxWidth(), kind = ButtonKind.Primary, busy = busy == QUICK)
                                }
                                FormError(err)
                            }
                        }
                    }
                }
            }
        }
    }
}

private val CardFill = Color(0xB814161C)
private val TILE = 108.dp
private val FACE = 84.dp
private val BrandDot = Brush.radialGradient(0f to Color(0xFFFFF3D1), 0.45f to MqColor.accent, 1f to MqColor.accent2)

/** From one step to the next, like screens: one goes out and the other comes in, while the card changes size around them. */
@Composable
private fun stepping(): androidx.compose.animation.AnimatedContentTransitionScope<Step>.() -> ContentTransform {
    val reduced = LocalReducedMotion.current
    val far = with(LocalDensity.current) { 28.dp.roundToPx() }
    return {
        val way = if (targetState > initialState) 1 else -1
        val fadeIn = fadeIn(MqMotion.arriving(MqMotion.base, MqMotion.gap))
        val fadeOut = fadeOut(MqMotion.fading(MqMotion.press))
        ContentTransform(
            if (reduced) fadeIn else fadeIn + slideInHorizontally(MqMotion.arriving(delay = MqMotion.gap)) { far * way },
            if (reduced) fadeOut else fadeOut + slideOutHorizontally(MqMotion.arriving()) { -far * way },
            sizeTransform = SizeTransform(clip = false) { _, _ -> MqMotion.moving() },
        )
    }
}

/** What didn't work shakes its head: 7 dp to either side, twice. */
@Composable
private fun shaking(times: Int): State<Float> {
    val reduced = LocalReducedMotion.current
    val x = remember { Animatable(0f) }
    LaunchedEffect(times) {
        if (times == 0 || reduced) return@LaunchedEffect
        x.snapTo(0f)
        x.animateTo(0f, keyframes {
            durationMillis = 420
            0f at 0 using MqMotion.easeMove
            -7f at 84 using MqMotion.easeMove
            7f at 168 using MqMotion.easeMove
            -7f at 252 using MqMotion.easeMove
            7f at 336 using MqMotion.easeMove
        })
    }
    return x.asState()
}

/** Two soft lights behind the card, drifting. */
@Composable
private fun Glow() {
    val at = remember { mutableFloatStateOf(0f) }
    if (!LocalReducedMotion.current) {
        LaunchedEffect(Unit) {
            while (true) {
                drift(0f, 1f, 18_000, EaseInOut) { at.floatValue = it }
                drift(1f, 0f, 18_000, EaseInOut) { at.floatValue = it }
            }
        }
    }
    val lights = remember { listOf(Color(0xFFF6B84B) to 0.18f, Color(0xFF785AFF) to 0.16f).map { (c, a) -> Brush.radialGradient(listOf(c.copy(alpha = a), c.copy(alpha = 0f)), center = Offset.Zero, radius = 1000f) } }
    Box(
        Modifier
            .fillMaxSize()
            .graphicsLayer {
                translationX = size.width * 0.056f * at.floatValue
                translationY = -size.height * 0.042f * at.floatValue
                val s = 1f + 0.06f * at.floatValue
                scaleX = s
                scaleY = s
            }
            .drawBehind {
                // Ovals as wide and high as the window asks for: circles, stretched.
                fun light(brush: Brush, x: Float, y: Float, reach: Float) = withTransform({
                    translate(size.width * x, size.height * y)
                    scale(size.width * reach / 1000f, size.height * reach / 1000f, Offset.Zero)
                }) { drawCircle(brush, 1000f, Offset.Zero) }
                light(lights[0], 0.22f, 0.22f, 0.392f)
                light(lights[1], 0.85f, 0.78f, 0.441f)
            },
    )
}

@Composable
private fun Title(text: String) =
    Text(text, style = MaterialTheme.typography.displaySmall, color = MqColor.text, textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })

@Composable
private fun Said(text: String) {
    if (text.isNotEmpty()) Text(text, style = MaterialTheme.typography.bodyLarge, color = MqColor.muted, textAlign = TextAlign.Center, modifier = Modifier.padding(bottom = MqSpace.sp2))
}

@Composable
private fun Notice(text: String) = Text(
    text, style = MaterialTheme.typography.bodySmall.copy(lineHeight = 1.45.em), color = MqColor.text,
    modifier = Modifier
        .fillMaxWidth()
        .background(MqColor.accentSoft, MqShape.sm)
        .border(1.dp, MqColor.accent.copy(alpha = 0.35f), MqShape.sm)
        .padding(horizontal = MqSpace.sp4, vertical = MqSpace.sp3),
)

@Composable
private fun FormError(err: String) {
    if (err.isEmpty()) return
    Text(
        err, color = MqColor.danger, style = MaterialTheme.typography.bodySmall.copy(lineHeight = 1.45.em), textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Assertive },
    )
}

/** Quick Connect's code, "123 456", read out one digit at a time. */
@Composable
private fun Code(code: String) = Text(
    if (code.length == 6) "${code.take(3)} ${code.drop(3)}" else code,
    color = MqColor.text, fontSize = MqType.xl4, fontWeight = FontWeight.ExtraBold, letterSpacing = 0.12.em, textAlign = TextAlign.Center, maxLines = 1,
    modifier = Modifier
        .fillMaxWidth()
        .background(MqColor.fill, MqShape.md)
        .border(1.dp, MqColor.line, MqShape.md)
        .padding(vertical = MqSpace.sp5)
        .semantics { contentDescription = "Code ${code.toList().joinToString(" ")}" },
)

@Composable
private fun PersonTile(name: String, enabled: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier, face: @Composable () -> Unit) {
    Pressable(onClick = { if (enabled) onClick() }, label = name, shape = MqShape.md, modifier = modifier.width(TILE)) {
        Column(Modifier.fillMaxWidth().clearAndSetSemantics {}, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
            face()
            Text(name, color = MqColor.text2, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** Someone's picture, or their first letter. */
@Composable
private fun Avatar(server: String, user: PublicUser, busy: Boolean = false) {
    val auth = LocalApp.current.graph.auth
    val px = with(LocalDensity.current) { FACE.roundToPx() }
    val art = remember(server, user, px) { auth.userImage(server, user, px) }
    Box(Modifier.size(FACE), contentAlignment = Alignment.Center) {
        Box(Modifier.fillMaxSize().alpha(if (busy) 0.35f else 1f).clip(MqShape.full), contentAlignment = Alignment.Center) {
            if (art != null) Artwork(art, Modifier.fillMaxSize(), shape = null)
            else {
                Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(MqColor.accent, MqColor.accent2))))
                Text(user.name.take(1).uppercase(), color = MqColor.onAccent, fontSize = MqType.xl3, fontWeight = FontWeight.SemiBold)
            }
        }
        if (busy) MqSpinner()
    }
}
