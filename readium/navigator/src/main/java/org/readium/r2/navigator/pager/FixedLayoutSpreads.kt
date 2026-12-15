package org.readium.r2.navigator.pager

import org.readium.r2.navigator.preferences.ReadingProgression
import org.readium.r2.shared.publication.presentation.Presentation

/**
 * Pairs fixed-layout pages into two-page spreads the way a printed book opens: the cover alone on
 * the far side of the spine, then facing pairs (RR-6309).
 */
internal object FixedLayoutSpreads {

    /** A page's half of the spread in reading order: [START] is the left half of a left-to-right book. */
    enum class Slot { START, END, CENTER }

    sealed interface Spread<T> {
        data class Facing<T>(val start: T, val end: T) : Spread<T>

        data class Lone<T>(val page: T, val slot: Slot) : Spread<T>
    }

    fun slotOf(page: Presentation.Page?, progression: ReadingProgression): Slot? = when (page) {
        Presentation.Page.CENTER -> Slot.CENTER
        Presentation.Page.LEFT -> if (progression == ReadingProgression.RTL) Slot.END else Slot.START
        Presentation.Page.RIGHT -> if (progression == ReadingProgression.RTL) Slot.START else Slot.END
        null -> null
    }

    /** A page that declares no side takes the one after its predecessor's; the first page opens alone on the END side. */
    fun <T> pair(pages: List<T>, declaredSlot: (T) -> Slot?): List<Spread<T>> {
        val slots = mutableListOf<Slot>()
        for (page in pages) {
            slots += declaredSlot(page) ?: when (slots.lastOrNull()) {
                null, Slot.START -> Slot.END
                Slot.END, Slot.CENTER -> Slot.START
            }
        }

        val spreads = mutableListOf<Spread<T>>()
        var index = 0
        while (index < pages.size) {
            if (slots[index] == Slot.START && slots.getOrNull(index + 1) == Slot.END) {
                spreads += Spread.Facing(pages[index], pages[index + 1])
                index += 2
            } else {
                spreads += Spread.Lone(pages[index], slots[index])
                index += 1
            }
        }
        return spreads
    }
}
