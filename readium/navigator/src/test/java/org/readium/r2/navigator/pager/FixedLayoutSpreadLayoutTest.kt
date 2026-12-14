package org.readium.r2.navigator.pager

import android.app.Activity
import android.content.Context
import android.util.AttributeSet
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.constraintlayout.widget.ConstraintLayout
import kotlin.test.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.readium.r2.navigator.R
import org.readium.r2.navigator.R2WebView
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class FixedLayoutSpreadLayoutTest {

    @Test
    fun `a spread of pages narrower than half the screen meets at the spine (RR-6309)`() {
        val spread = layOutSpread(width = 2400, height = 1080, pageRatio = "600:800")

        assertEquals(1200, spread.left.right)
        assertEquals(1200, spread.right.left)
        assertEquals(spread.left.width, spread.right.width)
    }

    @Test
    fun `a spread of pages wider than half the screen still splits it at the spine`() {
        val spread = layOutSpread(width = 1600, height = 1080, pageRatio = "1000:600")

        assertEquals(800, spread.left.width)
        assertEquals(800, spread.left.right)
        assertEquals(800, spread.right.left)
    }

    private class Spread(val left: View, val right: View)

    /** Robolectric's web view never lays out, so a plain view stands in with the same attributes. */
    private object WebViewStandIn : LayoutInflater.Factory2 {
        override fun onCreateView(parent: View?, name: String, context: Context, attrs: AttributeSet): View? =
            if (name == R2WebView::class.java.name) View(context, attrs) else null

        override fun onCreateView(name: String, context: Context, attrs: AttributeSet): View? =
            onCreateView(null, name, context, attrs)
    }

    private fun layOutSpread(width: Int, height: Int, pageRatio: String): Spread {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val inflater = LayoutInflater.from(activity).cloneInContext(activity).apply {
            factory2 = WebViewStandIn
        }
        val root = inflater.inflate(R.layout.readium_navigator_viewpager_fragment_epub_double, null)
            as ViewGroup
        val left = root.findViewById<View>(R.id.webView)
        val right = root.findViewById<View>(R.id.webViewRight)
        listOf(left, right).forEach { page ->
            page.layoutParams = (page.layoutParams as ConstraintLayout.LayoutParams)
                .apply { dimensionRatio = pageRatio }
        }
        root.measure(
            View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY)
        )
        root.layout(0, 0, width, height)
        return Spread(left, right)
    }
}
