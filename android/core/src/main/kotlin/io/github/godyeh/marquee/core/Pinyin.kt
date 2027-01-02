package io.github.godyeh.marquee.core

import java.text.Normalizer

/*
 * Finds titles in Chinese by how they're said, as on a keyboard without Chinese ("longzhu", "lz" for 龙珠), and in
 * simplified characters by the traditional ones, or the other way round. A server finds neither: at best "long zhu",
 * with the space. The web has the same rule (src/pinyin.ts), and both are held to tests/examples/pinyin.json.
 */

/** Chinese characters. Japanese names have them too, and can be found by how they're said in Chinese. */
private val HAN = '\u3400'..'\u9fff'
private val MARKS = Regex("\\p{M}")

/** A title in parts: a character, or a word in Latin letters or digits. Nobody can say here how another letter (kana, say) is typed. */
private val PARTS = Regex("[\\u3400-\\u9fff]|[a-z0-9]+|\\p{L}")
private val NOT_LETTERS = Regex("[^\\p{L}\\p{N}]+")
private val TYPED = Regex("[a-z0-9]{2,}")
private const val MOST = 20
private const val NOT_IT = Int.MAX_VALUE

/** A title, and for each of its names the letters in it, simplified, and how each part is typed. */
class Said internal constructor(val id: String, internal val names: List<Name>) {
    internal class Name(val letters: String, val parts: List<List<String>>)
}

private fun plain(s: String) = MARKS.replace(Normalizer.normalize(s, Normalizer.Form.NFKD), "").lowercase()

/** [list] is shared/pinyin.txt. */
class Chinese internal constructor(list: String) {
    private val said = HashMap<Char, MutableList<String>>()
    private val simpler = HashMap<Char, Char>()

    init {
        for (line in list.lineSequence()) {
            val syllable = line.substringBefore(' ')
            val all = line.substringAfter(' ', "")
            if (syllable == "=") for (i in 0 until all.length - 1 step 2) simpler[all[i]] = all[i + 1]
            else for (c in all) said.getOrPut(c) { ArrayList(1) } += syllable
        }
    }

    /** Null when nothing it's called is in Chinese. */
    fun named(id: String, names: List<String>): Said? {
        val chinese = names.filter { n -> n.any { it in HAN } }.ifEmpty { return null }
        return Said(
            id,
            chinese.map { name ->
                val parts = PARTS.findAll(simplified(plain(name))).map { said[it.value[0]] ?: if (it.value[0] in 'a'..'z' || it.value[0] in '0'..'9') listOf(it.value) else emptyList() }
                Said.Name(letters(name), parts.toList())
            },
        )
    }

    /** The titles that what was [typed] stands for, those that begin with it first. */
    fun find(typed: String, titles: List<Said>): List<String> {
        val q = letters(typed)
        val how: (Said.Name) -> Int = when {
            typed.any { it in HAN } -> { name -> name.letters.indexOf(q).let { if (it < 0) NOT_IT else minOf(it, 1) } }
            TYPED.matches(q) -> { name -> if (spells(q, 0, name.parts, 0)) 0 else if (within(q, name.parts)) 1 else if (begins(q, 0, name.parts, 0)) 2 else NOT_IT }
            else -> return emptyList()
        }
        val found = titles.map { it.id to it.names.minOf(how) }.filter { it.second != NOT_IT }.sortedBy { it.second }
        // First letters alone fit much: not next to one that's spelled out.
        val most = maxOf(found.firstOrNull()?.second ?: return emptyList(), 1)
        return found.filter { it.second <= most }.take(MOST).map { it.first }
    }

    private fun letters(s: String) = simplified(NOT_LETTERS.replace(plain(s), ""))
    private fun simplified(s: String) = String(CharArray(s.length) { simpler[s[it]] ?: s[it] })

    companion object {
        /** It takes a moment to read, and only who has titles in Chinese needs it. */
        val inUse: Chinese by lazy { Chinese(Chinese::class.java.getResourceAsStream("/pinyin.txt")!!.use { it.readBytes().decodeToString() }) }

        fun has(name: String) = name.any { it in HAN }
    }
}

/** Whether [q] from [at] on is how the parts from [n] on are said, the last of them as far as it was typed. */
private fun spells(q: String, at: Int, parts: List<List<String>>, n: Int): Boolean =
    at == q.length || n < parts.size && parts[n].any { q.startsWith(it, at) && spells(q, at + it.length, parts, n + 1) || it.startsWith(q.substring(at)) }

/** Further in it begins with a whole syllable: two letters would be in every other title. */
private fun within(q: String, parts: List<List<String>>): Boolean =
    (1 until parts.size).any { n -> parts[n].any { q.startsWith(it) && spells(q, it.length, parts, n + 1) } }

/** Whether it's the first letters of the parts, with some of them spelled out or not. Zh, ch and sh count as one. */
private fun begins(q: String, at: Int, parts: List<List<String>>, n: Int): Boolean {
    if (at == q.length) return true
    if (n == parts.size) return false
    fun on(by: Int) = begins(q, at + by, parts, n + 1)
    return parts[n].any {
        q[at] == it[0] && on(1) || it.getOrNull(1) == 'h' && q.startsWith(it.substring(0, 2), at) && on(2) || q.startsWith(it, at) && on(it.length) || it.startsWith(q.substring(at))
    }
}
