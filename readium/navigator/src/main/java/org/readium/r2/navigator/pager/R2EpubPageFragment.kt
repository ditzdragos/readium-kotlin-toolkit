/*
 * Module: r2-navigator-kotlin
 * Developers: Aferdita Muriqi, Clément Baumann, Mostapha Idoubihi, Paul Stoica
 *
 * Copyright (c) 2018. Readium Foundation. All rights reserved.
 * Use of this source code is governed by a BSD-style license which is detailed in the
 * LICENSE file present in the project repository where this source code is maintained.
 */

@file:OptIn(InternalReadiumApi::class)

package org.readium.r2.navigator.pager

import android.annotation.SuppressLint
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.PointF
import android.graphics.RectF
import android.os.Bundle
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.constraintlayout.widget.ConstraintLayout
import androidx.core.os.BundleCompat
import androidx.core.view.doOnLayout
import androidx.core.view.doOnPreDraw
import androidx.core.view.postDelayed
import androidx.fragment.app.Fragment
import androidx.fragment.app.viewModels
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.flowWithLifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.webkit.WebResourceErrorCompat
import androidx.webkit.WebViewClientCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.util.Locale
import kotlin.coroutines.resume
import kotlin.coroutines.suspendCoroutine
import kotlin.math.roundToInt
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import org.json.JSONObject
import org.readium.r2.navigator.BuildConfig.DEBUG
import org.readium.r2.navigator.R
import org.readium.r2.navigator.R2BasicWebView
import org.readium.r2.navigator.R2WebView
import org.readium.r2.navigator.Selection
import org.readium.r2.navigator.epub.EpubNavigatorFragment
import org.readium.r2.navigator.epub.EpubNavigatorViewModel
import org.readium.r2.navigator.epub.FixedLayoutViewport
import org.readium.r2.navigator.epub.isJavascriptNullResult
import org.readium.r2.navigator.extensions.htmlId
import org.readium.r2.navigator.extensions.optRectF
import org.readium.r2.navigator.preferences.ReadingProgression
import org.readium.r2.navigator.util.ReadiumTrace
import org.readium.r2.shared.DelicateReadiumApi
import org.readium.r2.shared.ExperimentalReadiumApi
import org.readium.r2.shared.InternalReadiumApi
import org.readium.r2.shared.extensions.tryOrLog
import org.readium.r2.shared.publication.Link
import org.readium.r2.shared.publication.Locator
import org.readium.r2.shared.util.AbsoluteUrl
import org.readium.r2.shared.util.Url
import timber.log.Timber

@OptIn(ExperimentalReadiumApi::class, DelicateReadiumApi::class)
internal class R2EpubPageFragment : Fragment() {

    private val resourceUrl: AbsoluteUrl?
        get() = BundleCompat.getParcelable(requireArguments(), "url", AbsoluteUrl::class.java)

    private val rightResourceUrl: AbsoluteUrl?
        get() = BundleCompat.getParcelable(requireArguments(), "rightUrl", AbsoluteUrl::class.java)

    internal val link: Link?
        get() = BundleCompat.getParcelable(requireArguments(), "link", Link::class.java)

    internal val rightLink: Link?
        get() = BundleCompat.getParcelable(requireArguments(), "rightLink", Link::class.java)

    /** The half of a two-page spread a page shown alone sits in; null lays it out centred. */
    private val loneSlot: FixedLayoutSpreads.Slot?
        get() = requireArguments().getString("loneSlot")?.let(FixedLayoutSpreads.Slot::valueOf)

    private var pendingLocator: Locator? = null
    private var fixedLayout: Boolean = false

    var webView: R2WebView? = null
        private set

    var webViewRight: R2WebView? = null
        private set

    private lateinit var containerView: View
    private var viewDestroyed = false
    private var densityDpi = Configuration.DENSITY_DPI_UNDEFINED
    private val viewModel: EpubNavigatorViewModel by viewModels(
        ownerProducer = { requireParentFragment() }
    )

    private var isLoading: Boolean = false
    private var isLoadingRight: Boolean = false
    private val _isLoaded = MutableStateFlow(false)
    private val laidOutPages = LaidOutPages()
    private var deferredLoadPending = false

    // Sticky: the release can arrive while the page box is still being read.
    private var deferredLoadReleased = false

    private var webViewClient = object : WebViewClientCompat() {
        override fun shouldOverrideUrlLoading(
            view: WebView,
            request: WebResourceRequest,
        ): Boolean = (view as? R2BasicWebView)?.shouldOverrideUrlLoading(request) == true

        override fun shouldOverrideKeyEvent(view: WebView, event: KeyEvent): Boolean {
            // Do something with the event here
            return false
        }

        override fun onPageFinished(view: WebView?, url: String?) {
            super.onPageFinished(view, url)
            if (view == null) return
            ReadiumTrace.endAsync(ReadiumTrace.PAGE_LOAD, System.identityHashCode(view))
            view.evaluateJavascript(WebViewScripts.disableTextDragScript, null)
            if (fixedLayout) {
                view.evaluateJavascript(WebViewScripts.whiteCanvasScript, null)
                (view as? R2WebView)?.refit()
            }
            // Handle loading state based on which web view finished loading
            when (view) {
                webView -> {
                    isLoading = false
                    this@R2EpubPageFragment.onPageFinished() // Call the fragment's onPageFinished
                    link?.let {
                        webView?.listener?.onResourceLoaded(webView!!, it)
                    }
                    webView?.onContentReady {
                        Timber.d("Left page finished loading and made visible")

                        // Mark the fragment as loaded before notifying clients. Some callers
                        // apply decorations synchronously from onPageLoaded(), and those
                        // LoadedResource scripts are otherwise dropped because isLoaded is still
                        // false at that point.
                        laidOutPages.laidOut(LaidOutPages.Page.LEFT)
                        onLoadPage()

                        // Call onPageLoaded for left page
                        link?.let {
                            webView?.listener?.onPageLoaded(webView!!, it)
                        }
                    }
                }

                webViewRight -> {
                    isLoadingRight = false
                    rightLink?.let {
                        webViewRight?.listener?.onResourceLoaded(webViewRight!!, it)
                    }
                    webViewRight?.onContentReady {
                        Timber.d("Right page finished loading and made visible")

                        // Keep the same ordering as the left page for decoration consistency.
                        laidOutPages.laidOut(LaidOutPages.Page.RIGHT)
                        onLoadPage()

                        // Call onPageLoaded for right page
                        rightLink?.let {
                            webViewRight?.listener?.onPageLoaded(webViewRight!!, it)
                        }
                    }
                }
            }
        }

        @SuppressLint("RequiresFeature")
        override fun onReceivedError(
            view: WebView,
            request: WebResourceRequest,
            error: WebResourceErrorCompat,
        ) {
            super.onReceivedError(view, request, error)
            val errorDescription = error.description.toString()
            val webpageError = errorDescription == NET_ERROR
            Timber.d("Webpage error: $errorDescription")
            // Show error overlay for network errors
            if (webpageError) {
                Timber.d("Will override with blank page")
                val htmlData = "<html><head></head><body></body></html>"
                view.loadUrl("about:blank")
                view.loadDataWithBaseURL(null, htmlData, "text/html", "UTF-8", null)
                view.invalidate()
            }
        }

        override fun shouldInterceptRequest(
            view: WebView,
            request: WebResourceRequest,
        ): WebResourceResponse? = (view as? R2BasicWebView)?.shouldInterceptRequest(view, request)

        // On Chromebook (and other devices under memory pressure) the WebView renderer runs as a
        // separate sandboxed process and can be killed independently. Without this override the
        // default implementation returns false, which causes the framework to throw a
        // RuntimeException and kill the entire app. Returning true signals that we handled the
        // crash gracefully; we reload the page so the user stays in the reader.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            Timber.w("WebView renderer process gone (crashed=${detail.didCrash()}), reloading page")
            view.reload()
            return true
        }
    }

    internal fun setFontSize(fontSize: Double) {
        Timber.d("setFontSize: $fontSize")
        textZoom = (fontSize * 100).roundToInt()
    }

    private var textZoom: Int = 100
        set(value) {
            field = value
            Timber.d("Text zoom: $value")
            webView?.settings?.textZoom = value
            webViewRight?.settings?.textZoom = value
        }

    /**
     * Indicates whether the resource is fully loaded in the web view.
     */
    @InternalReadiumApi
    val isLoaded: StateFlow<Boolean>
        get() = _isLoaded.asStateFlow()

    /**
     * Waits for the page to be loaded.
     */
    @InternalReadiumApi
    suspend fun awaitLoaded() {
        isLoaded.first { it }
    }

    private val navigator: EpubNavigatorFragment?
        get() = parentFragment as? EpubNavigatorFragment

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        pendingLocator = BundleCompat.getParcelable(
            requireArguments(), "initialLocator", Locator::class.java
        )
        fixedLayout = requireArguments().getBoolean("fixedLayout")
    }

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    override fun onCreateView(
        inflater: LayoutInflater,
        container: ViewGroup?,
        savedInstanceState: Bundle?,
    ): View = ReadiumTrace.section(ReadiumTrace.PAGE_FRAGMENT_CREATE_VIEW) {
        Timber.d("onCreateView: $resourceUrl")

        // Check if WebView is available before proceeding
        val webViewError = R2BasicWebView.checkWebViewAvailability(requireContext())
        if (webViewError != null) {
            Timber.e("WebView not available: $webViewError")
            // Show error view instead of crashing
            val errorView = inflater.inflate(
                R.layout.readium_navigator_error_webview,
                container,
                false
            )
            errorView.findViewById<android.widget.TextView>(R.id.error_message)?.text = webViewError
            return@section errorView
        }

        val facing = fixedLayout && rightResourceUrl != null
        val halfSlot = loneSlot.takeIf { fixedLayout && !facing && it != FixedLayoutSpreads.Slot.CENTER }
        val layoutRes = when {
            facing -> R.layout.readium_navigator_viewpager_fragment_epub_double
            halfSlot != null -> R.layout.readium_navigator_viewpager_fragment_epub_lone
            else -> R.layout.readium_navigator_viewpager_fragment_epub
        }

        containerView = inflater.inflate(layoutRes, container, false)
        viewDestroyed = false
        densityDpi = resources.configuration.densityDpi

        this.webView = containerView.findViewById(R.id.webView)
        webViewRight = if (facing) containerView.findViewById(R.id.webViewRight) else null
        if (halfSlot == FixedLayoutSpreads.Slot.END) webView?.let(::moveToEndHalf)

        Timber.d("Web views initialized: left=${webView != null}, right=${webViewRight != null}")

        navigator?.webViewListener?.let { listener ->
            webView?.listener = listener
            webViewRight?.listener = listener

            link?.let { link ->
                // Setup custom Javascript interfaces.
                for ((name, obj) in listener.javascriptInterfacesForResource(link)) {
                    if (obj != null) {
                        webView?.addJavascriptInterface(obj, name)
                    }
                }
            }

            rightLink?.let { link ->
                // Setup custom Javascript interfaces for right page
                for ((name, obj) in listener.javascriptInterfacesForResource(link)) {
                    if (obj != null) {
                        webViewRight?.addJavascriptInterface(obj, name)
                    }
                }
            }
        }

        webView?.let { setupWebView(it, resourceUrl) }
        webViewRight?.let { setupWebView(it, rightResourceUrl) }

        if (fixedLayout) {
            deferredLoadReleased = false
            // Guard on the inflated view, not getView(): it is still null here, and a prewarmed
            // page never suspends, so this whole block runs before onCreateView returns.
            val spread = containerView
            lifecycleScope.launch {
                applyFixedLayoutAspectRatio()
                if (!viewDestroyed && containerView === spread) startLoadingResources()
            }
        } else {
            startLoadingResources()
        }

        // Forward a tap event when the web view is not ready to propagate the taps. This allows
        // to toggle a navigation UI while a page is loading, for example.
        containerView.setOnClickListenerWithPoint { _, point ->
            webView?.listener?.onTap(point)
        }

        containerView
    }

    private fun moveToEndHalf(webView: R2WebView) {
        val params = webView.layoutParams as ConstraintLayout.LayoutParams
        params.startToStart = ConstraintLayout.LayoutParams.UNSET
        params.endToStart = ConstraintLayout.LayoutParams.UNSET
        params.startToEnd = R.id.spine
        params.endToEnd = ConstraintLayout.LayoutParams.PARENT_ID
        params.horizontalBias = 0f
        webView.layoutParams = params
    }

    /**
     * Starts the spread's load, or defers it while a visible spread is still loading so cold open
     * doesn't decrypt and decode three spreads at once.
     */
    private fun startLoadingResources() {
        if (!deferredLoadReleased && navigator?.shouldDeferPageLoad(this) == true) {
            deferredLoadPending = true
            // The fallback delay guarantees neighbour preloading at cold open if the visible spread
            // never finishes. On memory-constrained hosts neighbours must stay deferred until swiped
            // to (onPageSelected triggers their load), so the fallback is skipped there.
            if (navigator?.shouldPersistDeferredLoad() != true) {
                containerView.postDelayed(DEFERRED_LOAD_FALLBACK_MS) { startDeferredLoadIfNeeded() }
            }
        } else {
            loadResources()
        }
    }

    /**
     * Sizes this spread's web view(s) to the aspect ratio of the page each one will show, which
     * turns `loadWithOverviewMode`'s width-only fit into a contain fit.
     */
    private suspend fun applyFixedLayoutAspectRatio() {
        webView?.let { view -> applyAspectRatio(view, resourceUrl?.let { fixedLayoutViewport(it) }) }
        webViewRight?.let { view ->
            applyAspectRatio(view, rightResourceUrl?.let { fixedLayoutViewport(it) })
        }
    }

    /** Null on failure: the box only decides the fit, so it must never block the load. */
    private suspend fun fixedLayoutViewport(url: AbsoluteUrl): FixedLayoutViewport? =
        try {
            navigator?.fixedLayoutViewport(url)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Timber.w(e, "Could not read the fixed-layout page box of $url")
            null
        }

    /** Leaves the web view filling its slot when the page declares no usable box. */
    private fun applyAspectRatio(webView: R2WebView, viewport: FixedLayoutViewport?) {
        webView.fitToWidth = null
        if (viewport == null) return
        val params = webView.layoutParams as? ConstraintLayout.LayoutParams ?: return
        params.dimensionRatio =
            String.format(Locale.ROOT, "%.5f:%.5f", viewport.width, viewport.height)
        webView.layoutParams = params
        webView.fitToWidth = { width -> applyFixedLayoutScale(webView, viewport, width) }
    }

    /**
     * Refits the page: `loadWithOverviewMode` resolves its fit once, at first layout, and Chromium
     * keeps that scale through every later resize. The web view already has the page's ratio, so
     * fitting width is a contain fit and the scale is one width over the other.
     */
    private fun applyFixedLayoutScale(webView: R2WebView, viewport: FixedLayoutViewport, width: Int) {
        val density = resources.displayMetrics.density
        if (width <= 0 || density <= 0f) return
        val scale = width / density / viewport.width
        webView.evaluateJavascript(
            WebViewScripts.getFixedLayoutScaleScript(viewport.width, viewport.height, scale),
            null
        )
    }

    /** A density change alone keeps the web views' pixel size, so no size change refits the page. */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (viewDestroyed || !fixedLayout || newConfig.densityDpi == densityDpi) return
        densityDpi = newConfig.densityDpi
        webView?.let(::resyncAfterLayout)
        webViewRight?.let(::resyncAfterLayout)
    }

    private fun resyncAfterLayout(webView: R2WebView) {
        webView.doOnPreDraw {
            if (!viewDestroyed) webView.resyncViewSizeAfterDensityChange()
        }
    }

    /**
     * Starts loading the spread's resource(s) in the web view(s). A fixed-layout page loaded into a
     * web view with no box yet gets Chromium's 980px fallback width and stays a corner-sized
     * fraction of itself, so wait out the layout the aspect-ratio constraint leaves pending.
     */
    private fun loadResources() {
        if (fixedLayout) {
            containerView.doOnLayout { if (!viewDestroyed) loadResourcesNow() }
        } else {
            loadResourcesNow()
        }
    }

    private fun loadResourcesNow() {
        // Load left page first.
        webView?.let {
            resourceUrl?.let { url ->
                isLoading = true
                _isLoaded.value = false
                laidOutPages.loading(LaidOutPages.Page.LEFT)
                Timber.d("Loading left page: $url")
                ReadiumTrace.beginAsync(ReadiumTrace.PAGE_LOAD, System.identityHashCode(it))
                it.loadUrl(url.toString())
            }
        }

        // Load right page in parallel with the left page. Previously this was deferred until
        // left's onContentReady, serialising two full LCP-decrypt + image-load cycles end-to-end.
        webViewRight?.let {
            rightResourceUrl?.let { url ->
                isLoadingRight = true
                laidOutPages.loading(LaidOutPages.Page.RIGHT)
                Timber.d("Loading right page in parallel: $url")
                ReadiumTrace.beginAsync(ReadiumTrace.PAGE_LOAD, System.identityHashCode(it))
                it.loadUrl(url.toString())
            }
        }
    }

    /**
     * Loads the spread now if its load was deferred (offscreen neighbour created while the
     * visible spread was still loading). Idempotent; no-op when the load already started.
     */
    internal fun startDeferredLoadIfNeeded() {
        // Recorded even with nothing pending: the load decision is made after the page box has been
        // read, which can land after this release, and deferring hosts have no fallback timer.
        deferredLoadReleased = true
        if (!deferredLoadPending) return
        deferredLoadPending = false
        if (view == null) return
        loadResources()
    }

    /** Blanks this spread's web view(s) and marks the load deferred; [startDeferredLoadIfNeeded] reloads on swipe-back. No-op if already deferred. */
    internal fun unloadSpread() {
        if (deferredLoadPending) return
        webView?.let { runCatching { it.loadUrl("about:blank") } }
        webViewRight?.let { runCatching { it.loadUrl("about:blank") } }
        isLoading = false
        isLoadingRight = false
        _isLoaded.value = false
        laidOutPages.clear()
        deferredLoadPending = true
    }

    /** Whether every page of this spread (left, and right when present) finished loading. */
    internal fun isSpreadLoaded(): Boolean =
        _isLoaded.value && !isLoadingRight

    /**
     * The web views whose page has laid out since it last started loading.
     *
     * [isLoaded] turns true with whichever page of a spread lays out first. Sent through
     * [runJavaScript] instead, a script waits for the left page and then also runs in the right
     * one, over the decorations it restored in the meantime (RR-6420).
     */
    internal fun laidOutWebViews(): List<R2WebView> = laidOutPages.select(webView, webViewRight)

    /** The web view showing [href], if its page has laid out. */
    internal fun laidOutWebView(href: Url): R2WebView? =
        getWebView(href)?.takeIf { it in laidOutWebViews() }

    fun setupWebView(webView: R2WebView, resourceUrl: AbsoluteUrl?) {
        webView.settings.javaScriptEnabled = true
        webView.isVerticalScrollBarEnabled = false
        webView.isHorizontalScrollBarEnabled = false
        webView.settings.useWideViewPort = true
        webView.settings.loadWithOverviewMode = true
        webView.settings.setSupportZoom(false)
        webView.settings.builtInZoomControls = false
        webView.settings.displayZoomControls = false
        webView.settings.offscreenPreRaster = navigator?.shouldPreRasterOffscreenPages() == true
        webView.resourceUrl = resourceUrl
        webView.setPadding(0, 0, 0, 0)
        webView.webViewClient = webViewClient
        webView.addJavascriptInterface(webView, "Android")
        if (fixedLayout) {
            webView.setBackgroundColor(Color.WHITE)
            webView.settings.textZoom = 100
            webView.overScrollMode = View.OVER_SCROLL_NEVER
        } else {
            webView.settings.textZoom = textZoom
        }
        webView.isHapticFeedbackEnabled = false
        webView.isLongClickable = true
    }

    private var isPageFinished = false
    private val pendingPageFinished = mutableListOf<PendingPageAction>()

    private class PendingPageAction(
        val action: () -> Unit,
        val onDiscarded: (() -> Unit)?,
    )

    /**
     * Will run the given [action] when the content of the [WebView] is loaded, or [onDiscarded] if
     * the fragment is torn down first — anything awaiting a result has to be told.
     */
    fun whenPageFinished(onDiscarded: (() -> Unit)? = null, action: () -> Unit) {
        if (isPageFinished) {
            action()
        } else {
            pendingPageFinished.add(PendingPageAction(action, onDiscarded))
        }
    }

    private fun onPageFinished() {
        isPageFinished = true
        val pending = pendingPageFinished.toList()
        pendingPageFinished.clear()
        pending.forEach { it.action() }
    }

    private fun discardPendingPageFinished() {
        val pending = pendingPageFinished.toList()
        pendingPageFinished.clear()
        pending.forEach { it.onDiscarded?.invoke() }
    }

    private inline fun withViewLifecycleOwner(action: (LifecycleOwner) -> Unit) {
        val lifecycleOwner = viewLifecycleOwnerLiveData.value
        if (lifecycleOwner == null) {
            Timber.d("Skipping fragment view action because the view lifecycle is unavailable")
            return
        }

        action(lifecycleOwner)
    }

    /**
     * Will run the given [action] when the content of the [WebView] is fully laid out.
     */
    private fun WebView.onContentReady(action: () -> Unit) {
        Timber.d("onContentReady $resourceUrl")
        if (WebViewFeature.isFeatureSupported(WebViewFeature.VISUAL_STATE_CALLBACK)) {
            WebViewCompat.postVisualStateCallback(this, 0) {
                action()
            }
        } else {
            // On older devices, there's no reliable way to guarantee the page is fully laid out.
            // As a workaround, we run a dummy JavaScript, then wait for a short delay before
            // assuming it's ready.
            evaluateJavascript("true") {
                postDelayed(500, action)
            }
        }
    }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)

        val lifecycleOwner = viewLifecycleOwner
        lifecycleOwner.lifecycleScope.launch {
            viewModel.isScrollEnabled.flowWithLifecycle(lifecycleOwner.lifecycle).collectLatest { enabled ->
                webView?.scrollModeFlow?.value = enabled
                webViewRight?.scrollModeFlow?.value = enabled
            }
        }
    }

    override fun onDestroyView() {
        viewDestroyed = true
        webView?.listener = null
        webViewRight?.listener = null

        super.onDestroyView()
    }

    override fun onDestroy() {
        super.onDestroy()
        destroyWebViews()
    }

    override fun onDetach() {
        super.onDetach()
        destroyWebViews()
        discardPendingPageFinished()
    }

    private fun destroyWebViews() {
        laidOutPages.clear()
        webView?.let { runCatching { destroyWebViewSilently(it) } }
        webView = null
        webViewRight?.let { runCatching { destroyWebViewSilently(it) } }
        webViewRight = null
    }

    private fun destroyWebViewSilently(webView: R2WebView?) {
        webView?.let { wv ->
            runCatching { wv.stopLoading() }
            runCatching { wv.loadUrl("about:blank") }
            runCatching { wv.clearHistory() }
            runCatching { (wv.parent as? ViewGroup)?.removeView(wv) }
            runCatching { wv.removeAllViews() }
            runCatching {
                wv.listener = null
                wv.webViewClient = object : WebViewClientCompat() {}
                wv.setOnLongClickListener(null)
                wv.setOnTouchListener(null)
            }
            runCatching { wv.destroy() }
        }
    }

    internal val paddingTop: Int get() = containerView.paddingTop
    internal val paddingBottom: Int get() = containerView.paddingBottom

    private fun onLoadPage() {
        Timber.d("onLoadPage: $resourceUrl $isLoading")
//        if (!isLoading) return
        _isLoaded.value = true
        if (view == null) return

        withViewLifecycleOwner { lifecycleOwner ->
            lifecycleOwner.lifecycleScope.launch {
                lifecycleOwner.repeatOnLifecycle(Lifecycle.State.CREATED) {
                    val webView = webView ?: return@repeatOnLifecycle

                    pendingLocator?.let { locator ->
                        loadLocator(
                            webView,
                            requireNotNull(navigator).overflow.value.readingProgression,
                            locator
                        )
                    }.also { pendingLocator = null }
                }
            }
        }
    }

    internal fun loadLocator(locator: Locator) {
        if (!isLoaded.value) {
            pendingLocator = locator
            return
        }

        withViewLifecycleOwner { lifecycleOwner ->
            lifecycleOwner.lifecycleScope.launch {
                lifecycleOwner.repeatOnLifecycle(Lifecycle.State.CREATED) {
                    val webView = getWebView(locator.href)
                        ?: this@R2EpubPageFragment.webView
                        ?: return@repeatOnLifecycle
                    val epubNavigator = requireNotNull(navigator)
                    loadLocator(webView, epubNavigator.overflow.value.readingProgression, locator)
                    webView.listener?.onProgressionChanged()
                }
            }
        }
    }

    private suspend fun loadLocator(
        webView: R2WebView,
        readingProgression: ReadingProgression,
        locator: Locator,
    ) {
        if (locator.text.highlight != null) {
            if (webView.scrollToLocator(locator)) {
                return
            }
        }

        val htmlId = locator.locations.htmlId
        if (htmlId != null && webView.scrollToId(htmlId)) {
            return
        }

        var progression = locator.locations.progression ?: 0.0

        Timber.d("Loading locator: $progression")
        Timber.d("Loading locator mode: $webView.scrollMode")

        // We need to reverse the progression with RTL because the Web View
        // always scrolls from left to right, no matter the reading direction.
        progression = if (webView.scrollMode || readingProgression == ReadingProgression.LTR) {
            progression
        } else {
            1 - progression
        }

        if (webView.scrollMode) {
            webView.scrollToPosition(progression)
        } else {
            // Figure out the target web view "page" from the requested
            // progression.
            var item = (progression * webView.numPages).roundToInt()
            if (readingProgression == ReadingProgression.RTL && item > 0) {
                item -= 1
            }
            webView.setCurrentItem(item, false)
        }
    }

    internal fun getWebView(href: Url?): R2WebView? {
        return if (href == rightLink?.url()) {
            webViewRight
        } else {
            webView
        }
    }

    /** Each page of a spread keeps its own selection, and [currentSelection] reads the left one first. */
    internal fun clearSelectionOutside(url: AbsoluteUrl) {
        listOfNotNull(webView, webViewRight)
            .filter { it.resourceUrl != url }
            .forEach { it.runJavaScript("window.getSelection().removeAllRanges();") }
    }

    /**
     * Gets the current text selection.
     */
    internal suspend fun currentSelection(currentLocator: Pair<Locator?, Locator?>): Selection? {
        // First try main webView
        val mainSelection = webView?.let { webView ->
            suspendCoroutine { continuation ->
                webView.runJavaScript("readium.getCurrentSelection();") { result ->
                    val json = result.takeIf { it != "null" }?.let { tryOrLog { JSONObject(it) } }

                    if (json == null) {
                        continuation.resume(null)
                        return@runJavaScript
                    }

                    val rect = json.optRectF("rect")?.run {
                        RectF(left, top + paddingTop, right, bottom + paddingTop)
                    }

                    Timber.d("currentSelection in main webView: $json")

                    val selection = currentLocator.first?.copy(
                        text = Locator.Text.fromJSON(json.optJSONObject("text"))
                    )?.let {
                        Selection(
                            locator = it,
                            rect = rect
                        )
                    }
                    continuation.resume(selection)
                }
            }
        }

        if (mainSelection != null) {
            return mainSelection
        }

        // Then try right webView if it exists
        return webViewRight?.let { webView ->
            suspendCoroutine { continuation ->
                webView.runJavaScript("readium.getCurrentSelection();") { result ->
                    val json = result.takeIf { it != "null" }?.let { tryOrLog { JSONObject(it) } }

                    if (json == null) {
                        continuation.resume(null)
                        return@runJavaScript
                    }

                    val rect = json.optRectF("rect")?.run {
                        RectF(left, top + paddingTop, right, bottom + paddingTop)
                    }

                    Timber.d("currentSelection in right webView: $json")

                    val selection = currentLocator.second?.copy(
                        text = Locator.Text.fromJSON(json.optJSONObject("text"))
                    )?.let {
                        Selection(
                            locator = it,
                            rect = rect
                        )
                    }
                    continuation.resume(selection)
                }
            }
        }
    }

    /**
     * Runs [script] in every [WebView] this fragment still holds, calling [onExhausted] when none
     * of them produced a result.
     */
    fun runJavaScript(
        script: String,
        callback: ((String) -> Unit)? = null,
        onExhausted: (() -> Unit)? = null,
    ) {
        whenPageFinished(onDiscarded = onExhausted) {
            val targets = listOfNotNull(webView, webViewRight)
            if (targets.isEmpty()) {
                onExhausted?.invoke()
                return@whenPageFinished
            }

            var outstanding = targets.size
            for (target in targets) {
                target.runJavaScript(script) { result ->
                    callback?.invoke(result)
                    outstanding--
                    if (outstanding == 0) {
                        onExhausted?.invoke()
                    }
                }
            }
        }
    }

    /**
     * Skips the "null" sentinel from the WebView of a spread that doesn't hold the resource, and
     * returns null once none is left to answer rather than suspending the caller forever.
     */
    suspend fun runJavaScriptSuspend(javascript: String): String? = suspendCoroutine { cont ->
        var isResumed = false
        fun resumeOnce(result: String?) {
            if (isResumed) return
            isResumed = true
            cont.resume(result)
        }

        runJavaScript(
            javascript,
            callback = { result ->
                if (!result.isJavascriptNullResult()) {
                    resumeOnce(result)
                }
            },
            onExhausted = { resumeOnce(null) }
        )
    }

    companion object {
        private const val NET_ERROR = "net::ERR_FAILED"
        private const val textZoomBundleKey = "textZoom"

        // Fallback before a deferred offscreen spread loads anyway, so neighbour preloading is
        // never lost if the visible spread errors out and never reports loaded.
        private const val DEFERRED_LOAD_FALLBACK_MS = 8_000L

        fun newInstance(
            url: AbsoluteUrl,
            link: Link? = null,
            initialLocator: Locator? = null,
            fixedLayout: Boolean = false,
            rightUrl: AbsoluteUrl? = null,
            rightLink: Link? = null,
            positionCount: Int = 0,
            loneSlot: FixedLayoutSpreads.Slot? = null,
        ): R2EpubPageFragment = R2EpubPageFragment().apply {
            arguments = Bundle().apply {
                putParcelable("url", url)
                putParcelable("link", link)
                putParcelable("initialLocator", initialLocator)
                putLong("positionCount", positionCount.toLong())
                putBoolean("fixedLayout", fixedLayout)
                putParcelable("rightUrl", rightUrl)
                putParcelable("rightLink", rightLink)
                putString("loneSlot", loneSlot?.name)
            }
        }
    }
}

/**
 * Same as setOnClickListener, but will also report the tap point in the view.
 */
private fun View.setOnClickListenerWithPoint(action: (View, PointF) -> Unit) {
    var point = PointF()

    setOnTouchListener { _, event ->
        if (event.action == MotionEvent.ACTION_DOWN) {
            point = PointF(event.x, event.y)
        }
        false
    }

    setOnClickListener {
        action(it, point)
    }
}
