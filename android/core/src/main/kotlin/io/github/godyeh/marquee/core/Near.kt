package io.github.godyeh.marquee.core

import java.text.Normalizer

/*
 * The server finds only titles that have what was typed in them, letter for letter. When it finds none, these are the
 * ones that were probably meant: written with other spaces or signs ("spiderman"), in another order, or with a slip
 * ("spidremen"). The web has the same rule (src/near.ts), and both are held to tests/examples/near.json.
 */

/** A title by what it's called, here and where it's from. */
data class Named(val id: String, val names: List<String>)

/** So many letters may be wrong, missing, too many, or the wrong way round. */
private fun slipsIn(word: String) = if (word.length < 4) 0 else if (word.length < 8) 1 else 2
private const val MOST = 20
private const val NOT_IT = Int.MAX_VALUE

private val MARKS = Regex("[\\p{M}'’]")
private val BETWEEN = Regex("[^\\p{L}\\p{N}]+")

private fun wordsOf(s: String): List<String> =
    Normalizer.normalize(s.lowercase(), Normalizer.Form.NFD).replace(MARKS, "").replace("&", " and ").split(BETWEEN).filter { it.isNotEmpty() }

/** How many slips [word] is from what [text] begins with. */
internal fun slips(word: String, text: String): Int {
    val n = minOf(text.length, word.length + 2)
    var before = IntArray(0)
    var last = IntArray(n + 1) { it }
    for (i in 1..word.length) {
        val now = IntArray(n + 1)
        now[0] = i
        for (j in 1..n) {
            now[j] = minOf(last[j] + 1, now[j - 1] + 1, last[j - 1] + if (word[i - 1] == text[j - 1]) 0 else 1)
            if (i > 1 && j > 1 && word[i - 1] == text[j - 2] && word[i - 2] == text[j - 1]) now[j] = minOf(now[j], before[j - 2] + 1)
        }
        before = last
        last = now
    }
    return last.min()
}

/** With a slip it may be anything: the first letter is right, unless there's much more to go by. */
private fun close(word: String, text: String): Int {
    val allowed = slipsIn(word)
    if (allowed == 0 || word[0] != text[0] && word.length < 6) return NOT_IT
    return slips(word, text).takeIf { it <= allowed } ?: NOT_IT
}

/** How far a name is from what was typed: less is nearer. */
private fun farFrom(typed: List<String>, name: List<String>): Int {
    if (name.isEmpty()) return NOT_IT
    val whole = typed.joinToString("")
    // The name from each of its words on, without spaces.
    val from = name.indices.map { name.drop(it).joinToString("") }
    val at = from.indexOfFirst { it.startsWith(whole) }
    if (at >= 0) return if (at > 0) 1 else 0
    val each = typed.map { w -> if (name.any { it.startsWith(w) }) 0 else name.minOf { close(w, it) } }
    if (each.all { it == 0 }) return 2
    val n = minOf(from.minOf { close(whole, it) }, if (NOT_IT in each) NOT_IT else each.sum())
    return if (n == NOT_IT) n else 2 + n
}

/** The titles that were probably meant, nearest first. */
fun nearest(typed: String, titles: List<Named>): List<String> {
    val words = wordsOf(typed)
    if (words.isEmpty()) return emptyList()
    val found = titles.map { it.id to (it.names.minOfOrNull { n -> farFrom(words, wordsOf(n)) } ?: NOT_IT) }.filter { it.second != NOT_IT }.sortedBy { it.second }
    // Next to one that's right, one with slips is only noise.
    val nearest = found.firstOrNull()?.second ?: return emptyList()
    val most = if (nearest <= 2) 2 else nearest + 1
    return found.filter { it.second <= most }.take(MOST).map { it.first }
}
