package io.github.godyeh.marquee.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.EaseInOut
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.snap
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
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
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.layout.layout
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
import androidx.compose.ui.text.style.TextIndent
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.offset
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import io.github.godyeh.marquee.R
import io.github.godyeh.marquee.core.ApiException
import io.github.godyeh.marquee.core.NearbyServer
import io.github.godyeh.marquee.core.PublicUser
import io.github.godyeh.marquee.core.QuickConnectStart
import io.github.godyeh.marquee.core.Session
import io.github.godyeh.marquee.core.nearbyServers
import io.github.godyeh.marquee.ui.BehindGlass
import io.github.godyeh.marquee.ui.Brand
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.Relogin
import io.github.godyeh.marquee.ui.components.Avatar
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.GroupRow
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqIconButton
import io.github.godyeh.marquee.ui.components.MqSpinner
import io.github.godyeh.marquee.ui.components.MqTextField
import io.github.godyeh.marquee.ui.components.Pressable
import io.github.godyeh.marquee.ui.components.Rows
import io.github.godyeh.marquee.ui.components.SkeletonBox
import io.github.godyeh.marquee.ui.drift
import io.github.godyeh.marquee.ui.glassy
import io.github.godyeh.marquee.ui.theme.LocalMqLayout
import io.github.godyeh.marquee.ui.theme.LocalReducedMotion
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqMotion
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import io.github.godyeh.marquee.ui.theme.even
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

private const val SEARCH_AGAIN_MS = 4_000L

/**
 * Sign-in (§7): the server, found on the network or by its address, then who's watching, then their
 * password or Quick Connect. The same steps and words as on the desktop. On a TV nobody has to type:
 * Quick Connect comes right after the server, where that has it turned on. After signing out it starts
 * with who's watching, on the same server; when the server ended the session, with that person's password.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LoginScreen(given: Relogin?) {
    val app = LocalApp.current
    val auth = app.graph.auth
    val sessions = app.graph.sessions
    val device = thisDevice()
    val tv = LocalMqLayout.current.tv
    val lifecycle = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()
    // Kept as it was: it's gone the moment signing in works, while this page is still on its way out.
    val relogin = remember { given }

    val first = remember { if (relogin != null) Step.User else if (sessions.lastServer != null) Step.Who else Step.Server }
    var step by rememberSaveable { mutableStateOf(first) }
    var server by rememberSaveable { mutableStateOf(relogin?.server ?: sessions.lastServer.orEmpty()) }
    var serverName by rememberSaveable { mutableStateOf((if (relogin != null) relogin.serverName else sessions.lastServerName).orEmpty()) }
    var user by rememberSaveable { mutableStateOf(relogin?.userName ?: sessions.lastUser.orEmpty()) }
    /** The servers that answered on this network, in the order they did. */
    var nearby by remember { mutableStateOf<List<NearbyServer>>(emptyList()) }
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

    /** To the server at [address], typed or picked; [what] is where that shows. */
    fun connect(address: String, what: String = SERVER) {
        val asked = address.trim()
        if (asked.isEmpty()) return
        work(what, "") {
            val found = try {
                auth.findServer(asked)
            } catch (e: ApiException) {
                throw ApiException(
                    e.status,
                    if (e.status != 0) "${e.message} Check the address and port."
                    else "Couldn’t reach a Jellyfin server at $asked. Check the address, and that $device is on the same network.",
                )
            }
            val users = runCatching { auth.publicUsers(found.server) }.getOrDefault(emptyList())
            server = found.server
            serverName = found.info.serverName
            people = users
            who = null
            user = ""
            pw = ""
            // On a TV a code comes before any typing. When there's none to be had, it goes on as everywhere else.
            val code = if (!tv || !auth.quickConnectEnabled(found.server)) null else try {
                auth.quickConnectStart(found.server)
            } catch (e: ApiException) {
                null
            }
            quick = code
            show(if (code != null) Step.Quick else if (users.isEmpty()) Step.User else Step.Who)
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

    // Who is there is only looked for while a server is asked for, and picking one is up to the person.
    LaunchedEffect(step == Step.Server) {
        if (step != Step.Server) return@LaunchedEffect
        // Again and again: the server may be starting, or this device's network.
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                nearbyServers().collect { s -> if (nearby.none { it.id == s.id }) nearby = nearby + s }
                delay(SEARCH_AGAIN_MS)
            }
        }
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
    Box(Modifier.fillMaxSize()) {
        BehindGlass(Modifier.fillMaxSize().background(MqColor.bg)) { Glow() }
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
                    .widthIn(max = if (tv) 560.dp else 420.dp)
                    .fillMaxWidth()
                    .glassy(MqShape.sheet, thick = true)
                    .padding(horizontal = if (compact) MqSpace.sp6 else MqSpace.sp10, vertical = if (compact) MqSpace.sp8 else MqSpace.sp10),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                    Brand(Modifier.semantics { contentDescription = "Marquee" }, large = true)
                    if (before != null && !(tv && step == Step.Quick)) MqIconButton(R.drawable.ic_back, before.second, ::back, Modifier.align(Alignment.CenterStart).offset(x = (-8).dp), iconSize = 22.dp)
                }
                Spacer(Modifier.height(MqSpace.sp6))
                AnimatedContent(step, Modifier.fillMaxWidth(), transitionSpec = stepping(), contentAlignment = Alignment.TopCenter, label = "sign-in step") { at ->
                    // Each server that's found makes room for itself; those that are here already are simply there.
                    val opening = remember { mutableStateMapOf<String, MutableTransitionState<Boolean>>().apply { nearby.forEach { put(it.id, MutableTransitionState(true)) } } }
                    Column(
                        Modifier.fillMaxWidth().grows(byItself = opening.values.any { !it.isIdle }),
                        verticalArrangement = Arrangement.spacedBy(MqSpace.sp3), horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        val where = listOf(serverName, server.replace(Regex("^https?://"), "")).filter { it.isNotEmpty() }.joinToString(" · ")
                        when (at) {
                            Step.Server -> {
                                val focus = remember { FocusRequester() }
                                val firstServer = remember { FocusRequester() }
                                // A TV's keyboard would cover half of the screen, so it waits until the field is pressed.
                                val typing = remember { mutableStateOf(false) }
                                var onField by remember { mutableStateOf(false) }
                                LaunchedEffect(Unit) { runCatching { (if (tv && nearby.isNotEmpty()) firstServer else focus).requestFocus() } }
                                // Found while nobody has done anything yet: whoever has gone on to something else isn't interrupted.
                                LaunchedEffect(nearby.isNotEmpty()) { if (tv && nearby.isNotEmpty() && onField && !typing.value) runCatching { firstServer.requestFocus() } }
                                Title("Connect to Jellyfin", if (nearby.isEmpty()) "Enter your server’s address." else "Choose your server, or enter its address.")
                                Column {
                                    val enter = fadeIn(MqMotion.arriving(MqMotion.base, MqMotion.gap)) + expandVertically(MqMotion.moving())
                                    if (nearby.isNotEmpty()) Rows {
                                        nearby.forEachIndexed { i, s ->
                                            key(s.id) {
                                                AnimatedVisibility(opening.getOrPut(s.id) { MutableTransitionState(false) }.apply { targetState = true }, enter = enter) {
                                                    GroupRow(
                                                        s.name, if (i == 0) Modifier.focusRequester(firstServer) else Modifier,
                                                        sub = s.address.replace(Regex("^https?://"), ""), onClick = { connect(s.address, s.id) },
                                                    ) {
                                                        if (busy == s.id) MqSpinner(size = 18.dp)
                                                        else Icon(painterResource(R.drawable.ic_chevron_right), contentDescription = null, tint = MqColor.muted, modifier = Modifier.size(18.dp))
                                                    }
                                                }
                                            }
                                        }
                                    }
                                    AnimatedVisibility(nearby.isNotEmpty(), enter = enter) { Spacer(Modifier.height(MqSpace.sp3)) }
                                    MqTextField(
                                        server, { server = it }, "Server address", placeholder = "192.168.1.10 or jellyfin.example.com",
                                        keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, onIme = { connect(server) },
                                        modifier = Modifier.fillMaxWidth().focusRequester(focus).onFocusChanged { onField = it.hasFocus },
                                        typing = if (tv) typing else null,
                                    )
                                }
                                FormError(err)
                                MqButton("Continue", { connect(server) }, Modifier.fillMaxWidth(), kind = ButtonKind.Primary, enabled = server.isNotBlank() && (busy == null || busy == SERVER), busy = busy == SERVER)
                            }
                            Step.Who -> {
                                // With a keyboard or a remote, the first person is ready to be chosen.
                                val firstPerson = remember { FocusRequester() }
                                val keys = LocalInputModeManager.current.inputMode == InputMode.Keyboard
                                LaunchedEffect(people != null, keys) { if (keys) runCatching { firstPerson.requestFocus() } }
                                Title("Who’s Watching?", where)
                                FlowRow(
                                    Modifier.pastMargins(if (compact) MqSpace.sp3 else MqSpace.sp4).heightIn(max = 340.dp).verticalScroll(rememberScrollState()).padding(top = MqSpace.sp2, bottom = MqSpace.sp3),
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
                                        Column(Modifier.width(tileWidth()).clearAndSetSemantics {}, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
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
                                            Icon(painterResource(R.drawable.ic_person), contentDescription = null, tint = MqColor.text2, modifier = Modifier.size(32.dp))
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
                                Title(picked?.name ?: "Sign In", where)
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
                                val c = quick
                                val focus = LocalFocusManager.current
                                val button = remember { FocusRequester() }
                                LaunchedEffect(tv && c == null) {
                                    if (!tv) focus.clearFocus()
                                    // On its way out it has no code either, and the focus belongs to the next step.
                                    else if (step == Step.Quick) runCatching { button.requestFocus() }
                                }
                                Title("Quick Connect", where)
                                if (tv) Text(
                                    "In Jellyfin on your phone, open Settings, then Quick Connect.",
                                    color = MqColor.text2, style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Normal).even(), textAlign = TextAlign.Center,
                                    modifier = Modifier.padding(bottom = MqSpace.sp2),
                                ) else Text(
                                    buildAnnotatedString {
                                        append("On a phone or computer where you’re signed in to Jellyfin, open your user settings, choose ")
                                        withStyle(SpanStyle(color = MqColor.text, fontWeight = FontWeight.SemiBold)) { append("Quick Connect") }
                                        append(" and enter this code:")
                                    },
                                    color = MqColor.text2, style = MaterialTheme.typography.bodyLarge.even(), textAlign = TextAlign.Center, modifier = Modifier.padding(bottom = MqSpace.sp2),
                                )
                                if (c != null) {
                                    Code(c.code)
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp3)) {
                                        MqSpinner(size = 18.dp)
                                        Text("Waiting for approval…", color = MqColor.muted, style = MaterialTheme.typography.bodySmall)
                                    }
                                } else {
                                    MqButton("Get a New Code", ::startQuick, Modifier.fillMaxWidth().focusRequester(button), kind = ButtonKind.Primary, busy = busy == QUICK)
                                }
                                FormError(err)
                                // A remote finds a button sooner than the arrow, which only says this once it's reached.
                                if (tv) MqButton("Use a Password", ::back, Modifier.fillMaxWidth().then(if (c != null) Modifier.focusRequester(button) else Modifier))
                            }
                        }
                    }
                }
            }
        }
    }
}

private val FACE = 84.dp

/** How much room each person has: three beside each other on most phones. */
@Composable
private fun tileWidth(): Dp = if (LocalMqLayout.current.compact) 100.dp else 108.dp

/**
 * What's in it changes its height smoothly. animateContentSize cuts off what's outside its content, so it
 * gets a little more room all round: the rings around the fields and buttons are there. While what's in it
 * moves [byItself] this only keeps up.
 */
private fun Modifier.grows(byItself: Boolean) = layout { inside, space ->
    val o = RING_ROOM.roundToPx()
    val p = inside.measure(space.offset(2 * o, 2 * o))
    layout(p.width - 2 * o, p.height - 2 * o) { p.place(-o, -o) }
}.animateContentSize(if (byItself) snap() else MqMotion.arriving(MqMotion.base)).padding(RING_ROOM)

/** A TV's ring is wide, and the button with it grows. */
private val RING_ROOM = 12.dp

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
            durationMillis = 300
            0f at 0 using MqMotion.easeMove
            -7f at 60 using MqMotion.easeMove
            7f at 120 using MqMotion.easeMove
            -7f at 180 using MqMotion.easeMove
            7f at 240 using MqMotion.easeMove
        })
    }
    return x.asState()
}

/** The lights of the marquee, above the card, drifting a little. */
@Composable
private fun Glow() {
    val at = remember { mutableFloatStateOf(0f) }
    if (!LocalReducedMotion.current) {
        LaunchedEffect(Unit) {
            while (true) {
                drift(0f, 1f, 9_000, EaseInOut) { at.floatValue = it }
                drift(1f, 0f, 9_000, EaseInOut) { at.floatValue = it }
            }
        }
    }
    val lights = remember { listOf(Color(0xFFFFBE6E) to 0.2f, Color(0xFFFF783C) to 0.15f).map { (c, a) -> Brush.radialGradient(listOf(c.copy(alpha = a), c.copy(alpha = 0f)), center = Offset.Zero, radius = 1000f) } }
    Spacer(
        Modifier
            .fillMaxSize()
            .graphicsLayer {
                translationY = size.height * 0.028f * at.floatValue
                val s = 1f + 0.08f * at.floatValue
                scaleX = s
                scaleY = s
                alpha = 1f - 0.2f * at.floatValue
                compositingStrategy = CompositingStrategy.ModulateAlpha
            }
            .drawBehind {
                // Ovals as wide and high as the window asks for: circles, stretched. Not narrower than they'd be
                // in one of 733 dp, or they'd be a column on a phone.
                val width = maxOf(size.width, 733.dp.toPx())
                fun light(brush: Brush, y: Float, wide: Float, high: Float) = withTransform({
                    translate(size.width / 2, size.height * y)
                    scale(width * wide / 1000f, size.height * high / 1000f, Offset.Zero)
                }) { drawCircle(brush, 1000f, Offset.Zero) }
                light(lights[0], -0.032f, 0.294f, 0.403f)
                light(lights[1], -0.088f, 0.55f, 0.6f)
            },
    )
}

/** What this step asks, and under it where or how. */
@Composable
private fun Title(text: String, under: String) = Column(
    Modifier.padding(bottom = MqSpace.sp2), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(MqSpace.sp1),
) {
    Text(text, style = MaterialTheme.typography.displaySmall, color = MqColor.text, textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })
    if (under.isNotEmpty()) Text(under, style = MaterialTheme.typography.bodyLarge.even(), color = MqColor.muted, textAlign = TextAlign.Center)
}

@Composable
private fun Notice(text: String) = Text(
    text, style = MaterialTheme.typography.bodySmall.copy(lineHeight = 1.45.em).even(), color = MqColor.text, textAlign = TextAlign.Center,
    modifier = Modifier
        .fillMaxWidth()
        .background(MqColor.accentSoft, MqShape.art)
        .padding(horizontal = MqSpace.sp4, vertical = MqSpace.sp3),
)

@Composable
private fun FormError(err: String) {
    if (err.isEmpty()) return
    Text(
        err, color = MqColor.danger, style = MaterialTheme.typography.bodySmall.copy(lineHeight = 1.45.em).even(), textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Assertive },
    )
}

/** Quick Connect's code, "123 456", read out one digit at a time. */
@Composable
private fun Code(code: String) = Text(
    if (code.length == 6) "${code.take(3)} ${code.drop(3)}" else code,
    color = MqColor.text, fontSize = if (LocalMqLayout.current.tv) MqType.tvCode else MqType.xl4, fontWeight = FontWeight.Bold, letterSpacing = 0.1.em, textAlign = TextAlign.Center, maxLines = 1,
    // As much before the first figure as after the last.
    style = LocalTextStyle.current.merge(textIndent = TextIndent(firstLine = 0.1.em), fontFeatureSettings = "tnum"),
    modifier = Modifier
        .fillMaxWidth()
        .background(MqColor.fill, MqShape.box)
        .padding(vertical = MqSpace.sp5)
        .semantics { contentDescription = "Code ${code.toList().joinToString(" ")}" },
)

@Composable
private fun PersonTile(name: String, enabled: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier, face: @Composable () -> Unit) {
    Pressable(onClick = { if (enabled) onClick() }, label = name, shape = MqShape.box, modifier = modifier.width(tileWidth())) {
        Column(Modifier.fillMaxWidth().clearAndSetSemantics {}, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(MqSpace.sp2)) {
            face()
            Text(name, color = MqColor.text2, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

