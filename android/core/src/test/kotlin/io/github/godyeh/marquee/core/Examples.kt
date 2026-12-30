package io.github.godyeh.marquee.core

import java.io.File

/** The examples of a rule that's written twice, here and for the desktop and the web: tests/examples, which their tests read too. */
internal inline fun <reified T> examples(name: String): T = MarqueeJson.decodeFromString(File("../../tests/examples/$name.json").readText())
