package org.readium.r2.navigator.pager

import kotlin.test.assertEquals
import org.junit.Test
import org.readium.r2.navigator.pager.FixedLayoutSpreads.Slot
import org.readium.r2.navigator.pager.FixedLayoutSpreads.Spread.Facing
import org.readium.r2.navigator.pager.FixedLayoutSpreads.Spread.Lone
import org.readium.r2.navigator.preferences.ReadingProgression
import org.readium.r2.shared.publication.presentation.Presentation

class FixedLayoutSpreadsTest {

    private fun pair(pages: List<Int>, declared: Map<Int, Slot> = emptyMap()) =
        FixedLayoutSpreads.pair(pages) { declared[it] }

    @Test
    fun `the cover opens alone on the end side and the pages after it face each other`() {
        assertEquals(
            listOf(Lone(1, Slot.END), Facing(2, 3), Facing(4, 5)),
            pair(listOf(1, 2, 3, 4, 5))
        )
    }

    @Test
    fun `a last page with no facing page stays alone on the start side`() {
        assertEquals(
            listOf(Lone(1, Slot.END), Facing(2, 3), Lone(4, Slot.START)),
            pair(listOf(1, 2, 3, 4))
        )
    }

    @Test
    fun `a first page declared on the start side faces the second`() {
        assertEquals(
            listOf(Facing(1, 2), Facing(3, 4)),
            pair(listOf(1, 2, 3, 4), declared = mapOf(1 to Slot.START))
        )
    }

    @Test
    fun `a centred page stands alone and the next page starts a new spread`() {
        assertEquals(
            listOf(Lone(1, Slot.END), Lone(2, Slot.CENTER), Facing(3, 4)),
            pair(listOf(1, 2, 3, 4), declared = mapOf(2 to Slot.CENTER))
        )
    }

    @Test
    fun `two start pages in a row each stand alone`() {
        assertEquals(
            listOf(Lone(1, Slot.END), Lone(2, Slot.START), Facing(3, 4)),
            pair(listOf(1, 2, 3, 4), declared = mapOf(3 to Slot.START))
        )
    }

    @Test
    fun `page-spread-left is the start side of a left-to-right book and the end side of a right-to-left one`() {
        assertEquals(Slot.START, FixedLayoutSpreads.slotOf(Presentation.Page.LEFT, ReadingProgression.LTR))
        assertEquals(Slot.END, FixedLayoutSpreads.slotOf(Presentation.Page.LEFT, ReadingProgression.RTL))
        assertEquals(Slot.END, FixedLayoutSpreads.slotOf(Presentation.Page.RIGHT, ReadingProgression.LTR))
        assertEquals(Slot.START, FixedLayoutSpreads.slotOf(Presentation.Page.RIGHT, ReadingProgression.RTL))
    }
}
