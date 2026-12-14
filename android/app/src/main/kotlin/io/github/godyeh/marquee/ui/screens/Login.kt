package io.github.godyeh.marquee.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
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
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.godyeh.marquee.core.ApiException
import io.github.godyeh.marquee.core.normalizeServer
import io.github.godyeh.marquee.ui.LocalApp
import io.github.godyeh.marquee.ui.Relogin
import io.github.godyeh.marquee.ui.components.ButtonKind
import io.github.godyeh.marquee.ui.components.MqButton
import io.github.godyeh.marquee.ui.components.MqTextField
import io.github.godyeh.marquee.ui.theme.MqColor
import io.github.godyeh.marquee.ui.theme.MqShape
import io.github.godyeh.marquee.ui.theme.MqSpace
import io.github.godyeh.marquee.ui.theme.MqType
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private enum class Step { Server, User, Quick }

/** Sign-in (§3 screens): server address → username and password, or Quick Connect. Same words as desktop. */
@Composable
fun LoginScreen(relogin: Relogin?) {
    val app = LocalApp.current
    val auth = app.graph.auth
    val scope = rememberCoroutineScope()
    val lastServer = remember { app.graph.sessions.lastServer }
    val lastUser = remember { app.graph.sessions.lastUser }

    var step by rememberSaveable { mutableStateOf(if (relogin != null) Step.User else Step.Server) }
    var server by rememberSaveable { mutableStateOf(relogin?.server ?: lastServer.orEmpty()) }
    var serverName by rememberSaveable { mutableStateOf(relogin?.serverName.orEmpty()) }
    var user by rememberSaveable { mutableStateOf(relogin?.userName ?: lastUser.orEmpty()) }
    var pw by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf("") }
    var quickOn by remember { mutableStateOf(false) }
    var code by remember { mutableStateOf<Pair<String, String>?>(null) } // code to secret

    fun connect() {
        if (busy || server.isBlank()) return
        err = ""
        busy = true
        val url = normalizeServer(server)
        scope.launch {
            try {
                val info = auth.publicInfo(url)
                server = url
                serverName = info.serverName
                step = Step.User
            } catch (e: Exception) {
                err = "Couldn't reach a Jellyfin server at $url. Check the address and port (usually :8096)."
            } finally {
                busy = false
            }
        }
    }

    fun signIn() {
        if (busy || user.isEmpty()) return
        err = ""
        busy = true
        scope.launch {
            try {
                val s = auth.login(server, user, pw)
                app.signedIn(s.copy(serverName = serverName.ifEmpty { null }))
            } catch (e: Exception) {
                err = e.message ?: "Sign-in failed."
            } finally {
                busy = false
            }
        }
    }

    fun startQuick() {
        err = ""
        busy = true
        scope.launch {
            try {
                val r = auth.quickConnectStart(server)
                code = r.code to r.secret
                step = Step.Quick
            } catch (e: ApiException) {
                err = if (e.status == 401) "Quick Connect is turned off on this server." else e.message ?: "Couldn't start Quick Connect."
            } finally {
                busy = false
            }
        }
    }

    // Offer Quick Connect only when the server has it turned on.
    LaunchedEffect(step, server) {
        if (step == Step.User && server.isNotEmpty()) quickOn = auth.quickConnectEnabled(server)
    }

    // While a code shows, ask the server every 3 s whether it was approved.
    LaunchedEffect(step, code) {
        val c = code ?: return@LaunchedEffect
        if (step != Step.Quick) return@LaunchedEffect
        while (true) {
            delay(3_000)
            val approved = try {
                auth.quickConnectApproved(server, c.second)
            } catch (e: ApiException) {
                if (e.status == 404) {
                    code = null
                    err = "That code has expired."
                    return@LaunchedEffect
                }
                false // a network blip: keep waiting
            }
            if (approved) {
                try {
                    val s = auth.quickConnectLogin(server, c.second)
                    app.signedIn(s.copy(serverName = serverName.ifEmpty { null }))
                } catch (e: Exception) {
                    code = null
                    err = e.message ?: "Quick Connect sign-in failed."
                }
                return@LaunchedEffect
            }
        }
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(Brush.radialGradient(listOf(MqColor.accent.copy(alpha = 0.10f), MqColor.bg), radius = 1400f)),
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .windowInsetsPadding(WindowInsets.safeDrawing)
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(MqSpace.sp6),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Column(
                Modifier
                    .widthIn(max = 420.dp)
                    .fillMaxWidth()
                    .clip(MqShape.lg)
                    .background(MqColor.panel)
                    .border(1.dp, MqColor.line, MqShape.lg)
                    .padding(MqSpace.sp8),
                verticalArrangement = Arrangement.spacedBy(MqSpace.sp4),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.clearAndSetSemantics { contentDescription = "Marquee" }) {
                    Box(Modifier.size(12.dp).clip(MqShape.full).background(MqColor.accent))
                    Spacer(Modifier.width(MqSpace.sp2))
                    Text("Marquee", color = MqColor.text, fontSize = MqType.xl, fontWeight = FontWeight.Bold)
                }
                val where = listOf(serverName, server).filter { it.isNotEmpty() }.joinToString(" · ")
                when (step) {
                    Step.Server -> {
                        val focus = remember { FocusRequester() }
                        LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
                        Title("Connect to Jellyfin")
                        // The desktop placeholder holds both examples; a phone-wide field cuts it off, so the hint carries them.
                        Muted("Enter your server address, like 192.168.1.10:8096 or https://jellyfin.example.com.")
                        MqTextField(
                            server, { server = it }, "Server address",
                            placeholder = "192.168.1.10:8096",
                            keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, onIme = ::connect,
                            modifier = Modifier.fillMaxWidth().focusRequester(focus),
                        )
                        FormError(err)
                        MqButton(if (busy) "Connecting…" else "Continue", ::connect, Modifier.fillMaxWidth(), kind = ButtonKind.Primary, enabled = !busy && server.isNotBlank())
                    }
                    Step.User -> {
                        Title("Sign in")
                        if (where.isNotEmpty()) Muted(where)
                        if (relogin != null) Notice("You were signed out by the server. Sign in again to continue.")
                        MqTextField(user, { user = it }, "Username", modifier = Modifier.fillMaxWidth())
                        MqTextField(pw, { pw = it }, "Password", password = true, imeAction = ImeAction.Done, onIme = ::signIn, modifier = Modifier.fillMaxWidth())
                        FormError(err)
                        MqButton(if (busy) "Signing in…" else "Sign In", ::signIn, Modifier.fillMaxWidth(), kind = ButtonKind.Primary, enabled = !busy && user.isNotEmpty())
                        if (quickOn) MqButton("Use Quick Connect", ::startQuick, Modifier.fillMaxWidth(), enabled = !busy)
                        MqButton("Change server", { err = ""; quickOn = false; step = Step.Server }, Modifier.align(Alignment.CenterHorizontally), kind = ButtonKind.Link)
                    }
                    Step.Quick -> {
                        Title("Quick Connect")
                        if (where.isNotEmpty()) Muted(where)
                        Text(
                            buildAnnotatedString {
                                append("On a phone or computer where you're signed in to Jellyfin, open your user settings, choose ")
                                withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("Quick Connect") }
                                append(" and enter this code:")
                            },
                            color = MqColor.text2,
                            style = MaterialTheme.typography.bodyLarge,
                        )
                        val c = code
                        if (c != null) {
                            val shown = if (c.first.length == 6) "${c.first.take(3)} ${c.first.drop(3)}" else c.first
                            Text(
                                shown,
                                color = MqColor.text,
                                fontSize = 40.sp,
                                fontWeight = FontWeight.Bold,
                                letterSpacing = 4.sp,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Code ${c.first.toList().joinToString(" ")}" },
                            )
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MqSpace.sp2), modifier = Modifier.align(Alignment.CenterHorizontally)) {
                                CircularProgressIndicator(Modifier.size(16.dp), color = MqColor.muted, strokeWidth = 2.dp)
                                Text("Waiting for approval…", color = MqColor.muted, style = MaterialTheme.typography.bodyMedium)
                            }
                        } else {
                            MqButton(if (busy) "Getting a code…" else "Get a new code", ::startQuick, Modifier.fillMaxWidth(), kind = ButtonKind.Primary, enabled = !busy)
                        }
                        FormError(err)
                        MqButton("Use a password instead", { code = null; err = ""; step = Step.User }, Modifier.align(Alignment.CenterHorizontally), kind = ButtonKind.Link)
                    }
                }
            }
        }
    }
}

@Composable
private fun Title(text: String) {
    Text(text, style = MaterialTheme.typography.headlineMedium, color = MqColor.text, modifier = Modifier.semantics { heading() })
}

@Composable
private fun Muted(text: String) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MqColor.muted)
}

@Composable
private fun Notice(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.bodyMedium,
        color = MqColor.text,
        modifier = Modifier.fillMaxWidth().clip(MqShape.sm).background(MqColor.accent.copy(alpha = 0.12f)).padding(MqSpace.sp3),
    )
}

@Composable
private fun FormError(err: String) {
    if (err.isEmpty()) return
    Text(
        err,
        color = MqColor.danger,
        style = MaterialTheme.typography.bodyMedium,
        modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Assertive },
    )
}

