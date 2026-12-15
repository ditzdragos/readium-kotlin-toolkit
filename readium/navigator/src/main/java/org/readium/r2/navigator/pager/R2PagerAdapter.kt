/*
 * Module: r2-navigator-kotlin
 * Developers: Aferdita Muriqi, Clément Baumann
 *
 * Copyright (c) 2018. Readium Foundation. All rights reserved.
 * Use of this source code is governed by a BSD-style license which is detailed in the
 * LICENSE file present in the project repository where this source code is maintained.
 */

package org.readium.r2.navigator.pager

import android.os.Bundle
import android.os.Parcelable
import android.view.ViewGroup
import androidx.collection.LongSparseArray
import androidx.collection.forEach
import androidx.fragment.app.Fragment
import androidx.fragment.app.FragmentManager
import org.readium.r2.shared.publication.Link
import org.readium.r2.shared.publication.Locator
import org.readium.r2.shared.util.AbsoluteUrl
import org.readium.r2.shared.util.Url
import org.readium.r2.shared.util.toAbsoluteUrl
import org.readium.r2.shared.util.toUri
import timber.log.Timber

internal class R2PagerAdapter internal constructor(
    val fm: FragmentManager,
    private val resources: List<PageResource>,
) : R2FragmentPagerAdapter(fm) {

    internal interface Listener {
        fun onCreatePageFragment(fragment: Fragment) {}
    }

    internal var listener: Listener? = null

    internal sealed class PageResource {
        data class EpubReflowable(val link: Link, val url: AbsoluteUrl, val positionCount: Int) : PageResource()
        data class EpubFxl(
            val leftLink: Link? = null,
            val leftUrl: Url? = null,
            val rightLink: Link? = null,
            val rightUrl: Url? = null,
            /** Where a page alone in a two-page spread sits; null for a facing pair or single-page mode. */
            val loneSlot: FixedLayoutSpreads.Slot? = null,
        ) : PageResource()
        data class Cbz(val link: Link) : PageResource()
    }

    private var currentFragment: Fragment? = null
    private var previousFragment: Fragment? = null
    private var nextFragment: Fragment? = null

    fun getCurrentFragment(): Fragment? {
        return currentFragment
    }

    override fun setPrimaryItem(container: ViewGroup, position: Int, `object`: Any) {
        if (getCurrentFragment() !== `object`) {
            currentFragment = `object` as Fragment
            nextFragment = mFragments.get(getItemId(position + 1))
            previousFragment = mFragments.get(getItemId(position - 1))
        }
        super.setPrimaryItem(container, position, `object`)
    }

    internal fun getResource(position: Int): PageResource? =
        resources.getOrNull(position)

    override fun getItem(position: Int): Fragment {
        val locator = popPendingLocatorAt(getItemId(position))
        val fragment = when (val resource = resources[position]) {
            is PageResource.EpubReflowable -> {
                R2EpubPageFragment.newInstance(
                    resource.url,
                    resource.link,
                    initialLocator = locator,
                    positionCount = resource.positionCount
                )
            }
            is PageResource.EpubFxl -> {
                val leftUrl = resource.leftUrl?.toUri()?.toAbsoluteUrl()
                val rightUrl = resource.rightUrl?.toUri()?.toAbsoluteUrl()
                when {
                    leftUrl != null -> R2EpubPageFragment.newInstance(
                        leftUrl,
                        resource.leftLink,
                        initialLocator = locator,
                        fixedLayout = true,
                        rightUrl = rightUrl,
                        rightLink = resource.rightLink,
                        loneSlot = resource.loneSlot
                    )
                    else -> R2EpubPageFragment.newInstance(
                        checkNotNull(rightUrl) { "A fixed-layout spread needs at least one page" },
                        resource.rightLink,
                        initialLocator = locator,
                        fixedLayout = true,
                        loneSlot = resource.loneSlot
                    )
                }
            }
            is PageResource.Cbz -> {
                fm.fragmentFactory
                    .instantiate(
                        ClassLoader.getSystemClassLoader(),
                        R2CbzPageFragment::class.java.name
                    )
                    .also {
                        it.arguments = Bundle().apply {
                            putParcelable("link", resource.link)
                        }
                    }
            }
        }
        listener?.onCreatePageFragment(fragment)
        return fragment
    }

    override fun getCount(): Int {
        return resources.size
    }

    override fun restoreState(state: Parcelable?, loader: ClassLoader?) {
        super.restoreState(state, loader)

        pendingLocators.forEach { i, locator ->
            (mFragments.get(i) as? R2EpubPageFragment)?.loadLocator(locator)
        }
        pendingLocators.clear()
    }

    private val pendingLocators = LongSparseArray<Locator>()

    /**
     * Loads the given [Locator] in the page fragment at the given position. If not loaded, it
     * will be used when the fragment will be created.
     */
    internal fun loadLocatorAt(position: Int, locator: Locator) {
        val id = getItemId(position)
        val fragment = fragmentAt(position)
        if (fragment == null) {
            pendingLocators.put(id, locator)
        } else {
            (fragment as? R2EpubPageFragment)?.loadLocator(locator)
        }
    }

    private fun popPendingLocatorAt(id: Long): Locator? =
        pendingLocators.get(id)
            .also { pendingLocators.remove(id) }

    /**
     * Cleanup all fragments and resources held by this adapter.
     * This should be called when the adapter is no longer needed to prevent memory leaks.
     */
    internal fun cleanup() {
        Timber.d("R2PagerAdapter: cleaning up ${mFragments.size()} fragments")

        // Clean up all WebViews in fragments
        mFragments.forEach { _, fragment ->
            try {
                if (fragment is R2EpubPageFragment) {
                    Timber.d("R2PagerAdapter: cleaning up WebViews for fragment")
                    fragment.webView?.removeAllViews()
                    fragment.webView?.destroy()
                    fragment.webViewRight?.removeAllViews()
                    fragment.webViewRight?.destroy()
                }
            } catch (e: Exception) {
                Timber.e(e, "Error cleaning up fragment WebViews")
            }
        }

        // Clear collections
        pendingLocators.clear()
        mFragments.clear()
        discardPending()

        currentFragment = null
        previousFragment = null
        nextFragment = null
    }
}
