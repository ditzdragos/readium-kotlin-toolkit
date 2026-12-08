/*
 * Module: r2-navigator-kotlin
 * Developers: Aferdita Muriqi, Clément Baumann
 *
 * Copyright (c) 2018. Readium Foundation. All rights reserved.
 * Use of this source code is governed by a BSD-style license which is detailed in the
 * LICENSE file present in the project repository where this source code is maintained.
 */

@file:Suppress("DEPRECATION")

package org.readium.r2.navigator

import android.content.Context
import android.graphics.Rect
import android.os.Build
import android.util.AttributeSet
import android.view.FocusFinder
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.SoundEffectConstants
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.animation.Interpolator
import android.widget.EdgeEffect
import android.widget.Scroller
import androidx.annotation.CallSuper
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.readium.r2.navigator.BuildConfig.DEBUG
import timber.log.Timber

/**
 * Created by Aferdita Muriqi on 12/2/17.
 */

internal class R2WebView(context: Context, attrs: AttributeSet) : R2BasicWebView(context, attrs) {

    init {
        // Defer initialization to reduce UI thread blocking
        post {
            initWebPager()
        }
    }

    private val uiScope = CoroutineScope(Dispatchers.Main)

    override fun scrollRight(animated: Boolean) {
        super.scrollRight(animated)
        uiScope.launch {
            if (mCurItem < numPages - 1) {
                mCurItem++
                url?.let {
                    listener?.onPageChanged(mCurItem + 1, numPages, it)
                }
            }
        }
    }

    override fun scrollLeft(animated: Boolean) {
        super.scrollLeft(animated)
        uiScope.launch {
            if (mCurItem > 0) {
                mCurItem--
                url?.let {
                    listener?.onPageChanged(mCurItem + 1, numPages, it)
                }
            }
        }
    }

    private val MAX_SETTLE_DURATION = 600 // ms
    private val MIN_DISTANCE_FOR_FLING = 25 // dips
    private val MIN_FLING_VELOCITY = 400 // dips

    override fun getContentHeight(): Int {
        return this.computeVerticalScrollRange() // working after load of page
    }

    internal class ItemInfo {
        var position: Int = 0
        var widthFactor: Float = 0.toFloat()
        var offset: Float = 0.toFloat()
    }

    private val sInterpolator = Interpolator { t1 ->
        var t = t1
        t -= 1.0f
        t * t * t * t * t + 1.0f
    }

    private val mTempItem = ItemInfo()

    private val mTempRect = Rect()

    internal var mCurItem: Int = 0 // Index of currently displayed page.

    // Lazy-initialize Scroller to avoid creating it during inflation
    private var mScroller: Scroller? = null
        get() {
            if (field == null) {
                field = Scroller(context, sInterpolator)
            }
            return field
        }

    private var mIsScrollStarted: Boolean = false

    private var mPageMargin: Int = 0

    private var mTopPageBounds: Int = 0
    private var mBottomPageBounds: Int = 0

    // Offsets of the first and last items, if known.
    // Set during population, used to determine if we are at the beginning
    // or end of the pager data set during touch scrolling.
    private val mFirstOffset = -java.lang.Float.MAX_VALUE
    private val mLastOffset = java.lang.Float.MAX_VALUE

    private var mIsBeingDragged: Boolean = false
    private var mGutterSize: Int = 30
    private var mTouchSlop: Int = 0

    /**
     * Position of the last motion event.
     */
    private var mLastMotionX: Float = 0.toFloat()
    private var mInitialMotionX: Float = 0.toFloat()
    private var mInitialMotionY: Float = 0.toFloat()
    private var mInitialOverscroll: OverscrollMode = OverscrollMode.NONE

    /**
     * Sentinel value for no current active pointer.
     * Used by [.mActivePointerId].
     */
    private val INVALID_POINTER = -1

    /**
     * ID of the active pointer. This is used to retain consistency during
     * drags/flings if multiple pointers are used.
     */
    private var mActivePointerId = INVALID_POINTER

    /**
     * Determines speed during touch scrolling
     */
    private var mVelocityTracker: VelocityTracker? = null

    /** Initial velocity of the current movement. */
    private var mInitialVelocity: Int? = null
    private var mMinimumVelocity: Int = 0
    private var mMaximumVelocity: Int = 0
    private var mFlingDistance: Int = 0
    private var mCloseEnough: Int = 0
    private var mHasAbortedScroller: Boolean = false

    /**
     * Returns the current velocity of the active pointer.
     */
    private fun getCurrentXVelocity(): Int? {
        val tracker = mVelocityTracker ?: return null
        tracker.computeCurrentVelocity(1000, mMaximumVelocity.toFloat())
        return tracker.getXVelocity(mActivePointerId).toInt()
    }

    // If the pager is at least this close to its final position, complete the scroll
    // on touch down and let the user interact with the content inside instead of
    // "catching" the flinging pager.
    private val CLOSE_ENOUGH = 2 // dp

    // Lazy-initialize EdgeEffects - they are rarely used and expensive to create
    private var mLeftEdge: EdgeEffect? = null
        get() {
            if (field == null) {
                field = EdgeEffect(context)
            }
            return field
        }

    private var mRightEdge: EdgeEffect? = null
        get() {
            if (field == null) {
                field = EdgeEffect(context)
            }
            return field
        }

    private var mFirstLayout = true

    private var mCalledSuper: Boolean = false
    private var mDecorChildCount: Int = 0

    /**
     * Indicates that the pager is in an idle, settled state. The current page
     * is fully in view and no animation is in progress.
     */
    private val SCROLL_STATE_IDLE = 0

    /**
     * Indicates that the pager is currently being dragged by the user.
     */
    private val SCROLL_STATE_DRAGGING = 1

    /**
     * Indicates that the pager is in the process of settling to a final position.
     */
    private val SCROLL_STATE_SETTLING = 2

    private val mEndScrollRunnable = Runnable { setScrollState(SCROLL_STATE_IDLE) }

    private var mScrollState = SCROLL_STATE_IDLE

    private fun initWebPager() {
        setWillNotDraw(false)
        // FOCUS_AFTER_DESCENDANTS would make ViewRootImpl.leaveTouchMode() swallow the first
        // navigation key (Space, arrows) pressed after a tap, to move focus instead.
        descendantFocusability = FOCUS_BEFORE_DESCENDANTS

        // Disable the focus overlay appearing when interacting with the keyboard.
        // https://developer.android.com/about/versions/oreo/android-8.0-changes#ian
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            defaultFocusHighlightEnabled = false
        }

        val configuration = ViewConfiguration.get(context)
        val density = context.resources.displayMetrics.density

        mTouchSlop = configuration.scaledPagingTouchSlop
        mMinimumVelocity = (MIN_FLING_VELOCITY * density).toInt()
        mMaximumVelocity = configuration.scaledMaximumFlingVelocity
        // EdgeEffects are now lazy-initialized when first accessed

        mFlingDistance = (MIN_DISTANCE_FOR_FLING * density).toInt()
        mCloseEnough = (CLOSE_ENOUGH * density).toInt()

        if (ViewCompat.getImportantForAccessibility(this) == ViewCompat.IMPORTANT_FOR_ACCESSIBILITY_AUTO) {
            ViewCompat.setImportantForAccessibility(
                this,
                ViewCompat.IMPORTANT_FOR_ACCESSIBILITY_YES
            )
        }

        // Simplified WindowInsets listener - only create the temp rect when needed
        ViewCompat.setOnApplyWindowInsetsListener(this) { v, originalInsets ->
            val count = childCount
            if (count == 0) {
                // If no children, just return standard insets (or let WebView consume logic if not blocked)
                return@setOnApplyWindowInsetsListener originalInsets
            }

            val tempRect = Rect()
            val insets = originalInsets.getInsets(WindowInsetsCompat.Type.systemBars())
            tempRect.set(insets.left, insets.top, insets.right, insets.bottom)

            // Dispatch to children manually (your existing logic)
            for (i in 0 until count) {
                val childInsets = ViewCompat
                    .dispatchApplyWindowInsets(getChildAt(i), originalInsets) // Pass original, not 'applied'
                    .getInsets(WindowInsetsCompat.Type.systemBars())

                tempRect.left = min(childInsets.left, tempRect.left)
                tempRect.top = min(childInsets.top, tempRect.top)
                tempRect.right = min(childInsets.right, tempRect.right)
                tempRect.bottom = min(childInsets.bottom, tempRect.bottom)
            }

            // Return the combined result
            WindowInsetsCompat.Builder(originalInsets)
                .setInsets(
                    WindowInsetsCompat.Type.systemBars(),
                    Insets.of(tempRect.left, tempRect.top, tempRect.right, tempRect.bottom)
                )
                .build()
        }
    }

    override fun onDetachedFromWindow() {
        removeCallbacks(mEndScrollRunnable)
        // To be on the safe side, abort the scroller
        if (mScroller != null && !mScroller!!.isFinished) {
            mScroller!!.abortAnimation()
        }
        super.onDetachedFromWindow()
    }

    private fun setScrollState(newState: Int) {
        if (mScrollState == newState) {
            return
        }
        mScrollState = newState
    }

    /**
     * @return: Int - Returns the horizontal scrolling value to be scrolled by the webview.
     * Does not return the device width minus the padding because the value returned by [getContentWidth]
     * is sometimes NOT a multiple of '[getMeasuredWidth] - [getPaddingLeft] - [getPaddingRight]'
     * (the value is not consistent across devices).
     *
     * It will instead add a portion of the remaining pixels to the value returned, so that columns will not be
     * misaligned.
     */
    private fun getClientWidth(): Int? =
        computeHorizontalScrollExtent()
            // The client width is used in divisions, so it's only valid when above 0.
            .takeIf { it > 0 }

    internal fun updateCurrentItem() {
        mCurItem = pageIndexAtScroll()
    }

    internal fun pageIndexAtScroll(): Int {
        val clientWidth = getClientWidth()
        if (scrollMode || mIsBeingDragged || clientWidth == null) {
            return mCurItem
        }
        // Sometimes scrollX is not exactly a multiple of clientWidth, so we need to round the result.
        return (scrollX.toDouble() / clientWidth.toDouble()).roundToInt()
    }

    /**
     * Set the currently selected page.
     *
     * @param item Item index to select
     * @param smoothScroll True to smoothly scroll to the new item, false to transition immediately
     */
    fun setCurrentItem(item: Int, smoothScroll: Boolean) {
        setCurrentItemInternal(item, smoothScroll)
    }

    private fun setCurrentItemInternal(item: Int, smoothScroll: Boolean) {
        setCurrentItemInternal(item, smoothScroll, 0)
    }

    private fun setCurrentItemInternal(item: Int, smoothScroll: Boolean, velocity: Int) {
        if (mFirstLayout) {
            // We don't have any idea how big we are yet and shouldn't have any pages either.
            // Just set things up and let the pending layout handle things.
            mCurItem = item
            requestLayout()
        } else {
            mCurItem = item
            scrollToItem(item, smoothScroll, velocity, true)
        }
    }

    private fun scrollToItem(item: Int, smoothScroll: Boolean, velocity: Int, post: Boolean) {
        val width = getClientWidth() ?: return

        val destX = (width * item)
        if (smoothScroll) {
            smoothScrollTo(destX, 0, velocity)
        } else {
            completeScroll(false)
            scrollTo(destX, 0)
            pageScrolled(destX)
        }

        if (post) {
            url?.let {
                listener?.onPageChanged(item + 1, numPages, it)
            }
        }
    }

    // We want the duration of the page snap animation to be influenced by the distance that
    // the screen has to travel, however, we don't want this duration to be effected in a
    // purely linear fashion. Instead, we use this method to moderate the effect that the distance
    // of travel has on the overall snap duration.
    private fun distanceInfluenceForSnapDuration(f: Float): Float {
        var float = f
        float -= 0.5f // center the values about 0.
        float *= 0.3f * Math.PI.toFloat() / 2.0f
        return sin(float.toDouble()).toFloat()
    }

    /**
     * Like [View.scrollBy], but scroll smoothly instead of immediately.
     *
     * @param x the number of pixels to scroll by on the X axis
     * @param y the number of pixels to scroll by on the Y axis
     * @param velocity the velocity associated with a fling, if applicable. (0 otherwise)
     */
    private fun smoothScrollTo(x: Int, y: Int, velocity: Int) {
        val width = getClientWidth() ?: return
        val scroller = mScroller ?: return // Ensure scroller is initialized

        var v = velocity
        val sx: Int
        val wasScrolling = !scroller.isFinished
        if (wasScrolling) {
            // We're in the middle of a previously initiated scrolling. Check to see
            // whether that scrolling has actually started (if we always call getStartX
            // we can get a stale value from the scroller if it hadn't yet had its first
            // computeScrollOffset call) to decide what is the current scrolling position.
            sx = if (mIsScrollStarted) scroller.currX else scroller.startX
            // And abort the current scrolling.
            scroller.abortAnimation()
        } else {
            sx = scrollX
        }
        val sy = scrollY
        val dx = x - sx
        val dy = y - sy
        if (dx == 0 && dy == 0) {
            completeScroll(false)
            setScrollState(SCROLL_STATE_IDLE)
            return
        }

        setScrollState(SCROLL_STATE_SETTLING)

        val halfWidth = width / 2
        val distanceRatio = min(1f, 1.0f * abs(dx) / width)
        val distance = halfWidth + halfWidth * distanceInfluenceForSnapDuration(distanceRatio)

        var duration: Int
        v = abs(v)
        duration = if (v > 0) {
            4 * (1000 * abs(distance / v)).roundToInt()
        } else {
            //            final float pageWidth = width * mAdapter.getPageWidth(mCurItem);
            val pageDelta = abs(dx).toFloat() / (width + mPageMargin)
            ((pageDelta + 1) * 100).toInt()
        }
        duration = min(duration, MAX_SETTLE_DURATION)

        // Reset the "scroll started" flag. It will be flipped to true in all places
        // where we call computeScrollOffset().
        mIsScrollStarted = false
        scroller.startScroll(sx, sy, dx, dy, duration)
        ViewCompat.postInvalidateOnAnimation(this)
    }

    private fun infoForPosition(position: Int): ItemInfo {
        val ii = ItemInfo()
        ii.position = position
        ii.offset = (position * (1 / numPages)).toFloat()

        return ii
    }

    /** Restates a fixed-layout page's fit for a width; runs before Chromium hears of a new size. */
    internal var fitToWidth: ((width: Int) -> Unit)? = null

    internal fun refit() {
        if (width > 0) fitToWidth?.invoke(width)
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        if (w != oldw) fitToWidth?.invoke(w)
        super.onSizeChanged(w, h, oldw, oldh)

        // Make sure scroll position is set correctly.
        if (w != oldw) {
            recomputeScrollPosition(w, oldw, mPageMargin, mPageMargin)
        }
    }

    /**
     * Chromium keeps the old CSS view size after a density-only change, as the pixel size is unchanged.
     * Calls WebView's `onSizeChanged` directly: the width is unchanged, so this class's scroll recompute is skipped.
     */
    internal fun resyncViewSizeAfterDensityChange() {
        if (width <= 0 || height <= 0) return
        refit()
        super.onSizeChanged(width, height, width, height)
    }

    private fun recomputeScrollPosition(width: Int, oldWidth: Int, margin: Int, oldMargin: Int) {
        val clientWidth = getClientWidth() ?: return
        val scroller = mScroller

        if (oldWidth > 0 /*&& !mItems.isEmpty()*/) {
            if (scroller != null && !scroller.isFinished) {
                val currentPage = (scrollX / clientWidth.toDouble()).roundToInt()

                scroller.finalX = (currentPage * clientWidth)
            } else {
                val widthWithMargin = width - paddingLeft - paddingRight + margin
                val oldWidthWithMargin = oldWidth - paddingLeft - paddingRight + oldMargin
                val xpos = scrollX
                val pageOffset = xpos.toFloat() / oldWidthWithMargin
                val newOffsetPixels = (pageOffset * widthWithMargin).toInt()

                scrollTo(newOffsetPixels, scrollY)
            }
        } else {
            val ii = infoForPosition(mCurItem)
            val scrollOffset: Float = min(ii.offset, mLastOffset)
            val scrollPos = (scrollOffset * (width - paddingLeft - paddingRight)).toInt()
            if (scrollPos != scrollX) {
                completeScroll(false)
                scrollTo(scrollPos, scrollY)
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
        val count = childCount
        val width = r - l
        val height = b - t
        var paddingLeft = paddingLeft
        var paddingTop = paddingTop
        var paddingRight = paddingRight
        var paddingBottom = paddingBottom
        val scrollX = scrollX

        var decorCount = 0

        // First pass - decor views. We need to do this in two passes so that
        // we have the proper offsets for non-decor views later.
        for (i in 0 until count) {
            val child = getChildAt(i)
            if (child.visibility != GONE) {
                val lp = child.layoutParams as? LayoutParams ?: continue
                var childLeft: Int
                var childTop: Int
                if (lp.isDecor) {
                    val hgrav = lp.gravity and Gravity.HORIZONTAL_GRAVITY_MASK
                    val vgrav = lp.gravity and Gravity.VERTICAL_GRAVITY_MASK
                    when (hgrav) {
                        Gravity.START -> {
                            childLeft = paddingLeft
                            paddingLeft += child.measuredWidth
                        }

                        Gravity.CENTER_HORIZONTAL -> childLeft = max(
                            (width - child.measuredWidth) / 2,
                            paddingLeft
                        )

                        Gravity.END -> {
                            childLeft = width - paddingRight - child.measuredWidth
                            paddingRight += child.measuredWidth
                        }

                        else -> childLeft = paddingLeft
                    }
                    when (vgrav) {
                        Gravity.TOP -> {
                            childTop = paddingTop
                            paddingTop += child.measuredHeight
                        }

                        Gravity.CENTER_VERTICAL -> childTop = max(
                            (height - child.measuredHeight) / 2,
                            paddingTop
                        )

                        Gravity.BOTTOM -> {
                            childTop = height - paddingBottom - child.measuredHeight
                            paddingBottom += child.measuredHeight
                        }

                        else -> childTop = paddingTop
                    }
                    childLeft += scrollX
                    child.layout(
                        childLeft,
                        childTop,
                        childLeft + child.measuredWidth,
                        childTop + child.measuredHeight
                    )
                    decorCount++
                }
            }
        }

        mTopPageBounds = paddingTop
        mBottomPageBounds = height - paddingBottom
        mDecorChildCount = decorCount

        if (mFirstLayout) {
            scrollToItem(mCurItem, false, 0, false)
        }
        mFirstLayout = false
    }

    override fun computeScroll() {
        if (scrollMode) {
            return super.computeScroll()
        }

        val scroller = mScroller ?: return // Exit early if scroller not initialized

        mIsScrollStarted = true
        if (!scroller.isFinished && scroller.computeScrollOffset()) {
            val oldX = scrollX
            val oldY = scrollY
            val x = scroller.currX
            val y = scroller.currY

            if (oldX != x || oldY != y) {
                scrollTo(x, y)
                if (!pageScrolled(x)) {
                    scroller.abortAnimation()
                    scrollTo(0, y)
                }
            }

            // Keep on drawing until the animation has finished.
            ViewCompat.postInvalidateOnAnimation(this)
            return
        }

        // Done with scroll, clean up state.
        completeScroll(true)
    }

    private fun pageScrolled(xpos: Int): Boolean {
        val width = getClientWidth() ?: return false

        val ii = infoForCurrentScrollPosition()
        val widthWithMargin = width + mPageMargin
        val marginOffset = mPageMargin.toFloat() / width
        val currentPage = ii!!.position
        val pageOffset = (xpos.toFloat() / width - ii.offset) / (ii.widthFactor + marginOffset)
        val offsetPixels = (pageOffset * widthWithMargin).toInt()

        mCalledSuper = false
        onPageScrolled(currentPage, pageOffset, offsetPixels)
        if (!mCalledSuper) {
            throw IllegalStateException(
                "onPageScrolled did not call superclass implementation"
            )
        }
        return true
    }

    /**
     * This method will be invoked when the current page is scrolled, either as part
     * of a programmatically initiated smooth scroll or a user initiated touch scroll.
     * If you override this method you must call through to the superclass implementation
     * (e.g. super.onPageScrolled(position, offset, offsetPixels)) before onPageScrolled
     * returns.
     *
     * @param position Position index of the first page currently being displayed.
     * Page position+1 will be visible if positionOffset is nonzero.
     * @param offset Value from [0, 1) indicating the offset from the page at position.
     * @param offsetPixels Value in pixels indicating the offset from position.
     */
    @CallSuper
    @Suppress("UNUSED_PARAMETER")
    private fun onPageScrolled(position: Int, offset: Float, offsetPixels: Int) {
        // Offset any decor views if needed - keep them on-screen at all times.
        if (mDecorChildCount > 0) {
            val scrollX = scrollX
            var paddingLeft = paddingLeft
            var paddingRight = paddingRight
            val width = width
            val childCount = childCount
            for (i in 0 until childCount) {
                val child = getChildAt(i)
                val lp = child.layoutParams as LayoutParams
                if (!lp.isDecor) continue

                val hgrav = lp.gravity and Gravity.HORIZONTAL_GRAVITY_MASK
                var childLeft: Int
                when (hgrav) {
                    Gravity.START -> {
                        childLeft = paddingLeft
                        paddingLeft += child.width
                    }

                    Gravity.CENTER_HORIZONTAL -> childLeft = max(
                        (width - child.measuredWidth) / 2,
                        paddingLeft
                    )

                    Gravity.END -> {
                        childLeft = width - paddingRight - child.measuredWidth
                        paddingRight += child.measuredWidth
                    }

                    else -> childLeft = paddingLeft
                }
                childLeft += scrollX

                val childOffset = childLeft - child.left
                if (childOffset != 0) {
                    child.offsetLeftAndRight(childOffset)
                }
            }
        }

        mCalledSuper = true
    }

    private fun completeScroll(postEvents: Boolean) {
        val needPopulate = mScrollState == SCROLL_STATE_SETTLING
        if (needPopulate) {
            val scroller = mScroller
            val wasScrolling = scroller != null && !scroller.isFinished
            if (wasScrolling) {
                scroller?.abortAnimation()
                val oldX = scrollX
                val oldY = scrollY
                val x = scroller?.currX ?: scrollX
                val y = scroller?.currY ?: scrollY
                if (oldX != x || oldY != y) {
                    scrollTo(x, y)
                    if (x != oldX) {
                        pageScrolled(x)
                    }
                }
            }
        }
        if (needPopulate) {
            if (postEvents) {
                ViewCompat.postOnAnimation(this, mEndScrollRunnable)
            } else {
                mEndScrollRunnable.run()
            }
        }
    }

    override fun onTouchEvent(ev: MotionEvent): Boolean {
        if (mVelocityTracker == null) {
            mVelocityTracker = VelocityTracker.obtain()
        }
        mVelocityTracker?.addMovement(ev)

        val action = ev.action
        when (action and MotionEvent.ACTION_MASK) {
            MotionEvent.ACTION_DOWN -> {
                mScroller?.let { scroller ->
                    mHasAbortedScroller = !scroller.isFinished
                    scroller.abortAnimation()
                }

                // Remember where the motion event started
                mInitialMotionX = ev.x
                mLastMotionX = mInitialMotionX
                mInitialMotionY = ev.y
                mInitialOverscroll = getOverscrollMode()
                mActivePointerId = ev.getPointerId(0)
            }

            MotionEvent.ACTION_MOVE -> {
                if ((mLastMotionX > (width - mGutterSize)) || (mLastMotionX < mGutterSize)) {
                    requestDisallowInterceptTouchEvent(true)
                    return false
                }

                if (!mIsBeingDragged) {
                    mInitialVelocity = getCurrentXVelocity()
                    val pointerIndex = ev.findPointerIndex(mActivePointerId)
                    val x = ev.safeGetX(pointerIndex)
                    val xDiff = abs(x - mLastMotionX)

                    if (xDiff > mTouchSlop) {
                        if (DEBUG) Timber.v("Starting drag!")
                        mIsBeingDragged = true
                        mLastMotionX = if (x - mInitialMotionX > 0) {
                            mInitialMotionX + mTouchSlop
                        } else {
                            mInitialMotionX - mTouchSlop
                        }
                        setScrollState(SCROLL_STATE_DRAGGING)
                    }
                }
            }

            MotionEvent.ACTION_UP -> when {
                mIsBeingDragged -> {
                    mIsBeingDragged = false
                    mHasAbortedScroller = false

                    val activePointerIndex = ev.findPointerIndex(mActivePointerId)
                    val x = ev.safeGetX(activePointerIndex)
                    val y = ev.safeGetY(activePointerIndex)

                    if (scrollMode) {
                        val totalDelta = (y - mInitialMotionY).toInt()
                        if (abs(totalDelta) < 200) {
                            if (mInitialOverscroll == OverscrollMode.BOTH) {
                                if (mInitialMotionX < x) {
                                    scrollLeft(animated = true)
                                } else if (mInitialMotionX > x) {
                                    scrollRight(animated = true)
                                }
                            } else if (mInitialMotionX < x && mInitialOverscroll == OverscrollMode.LEFT) {
                                scrollLeft(animated = true)
                            } else if (mInitialMotionX > x && mInitialOverscroll == OverscrollMode.RIGHT) {
                                scrollRight(animated = true)
                            }
                        }
                    } else {
                        val velocity = getCurrentXVelocity() ?: 0
                        val totalDelta = (x - mInitialMotionX).toInt()
                        val targetPage = determineTargetPage(
                            currentPage = mCurItem,
                            initialVelocity = mInitialVelocity ?: 0,
                            currentVelocity = velocity,
                            deltaX = totalDelta
                        )

                        when {
                            targetPage < 0 -> {
                                scrollLeft(animated = true)
                            }

                            targetPage >= numPages -> {
                                scrollRight(animated = true)
                            }

                            else -> {
                                setCurrentItemInternal(targetPage, true, velocity)
                            }
                        }
                    }
                }
                // The gesture was made while a smooth scrolling was animating. If no dragging
                // occurred, we continue the smooth scrolling where we left off.
                mHasAbortedScroller -> {
                    mHasAbortedScroller = false
                    val velocity = getCurrentXVelocity() ?: 0
                    setCurrentItemInternal(mCurItem, true, velocity)
                }
            }

            MotionEvent.ACTION_CANCEL -> if (mIsBeingDragged) {
                mIsBeingDragged = false
                scrollToItem(mCurItem, true, 0, false)
            }

            MotionEvent.ACTION_POINTER_DOWN -> {
                val index = ev.actionIndex
                val x = ev.safeGetX(index)
                mLastMotionX = x
                mActivePointerId = ev.getPointerId(index)
            }

            MotionEvent.ACTION_POINTER_UP -> {
                onSecondaryPointerUp(ev)
                mLastMotionX = ev.safeGetX(ev.findPointerIndex(mActivePointerId))
            }
        }

        return super.onTouchEvent(ev)
    }

    /**
     * @return Info about the page at the current scroll position.
     * This can be synthetic for a missing middle page; the 'object' field can be null.
     */
    private fun infoForCurrentScrollPosition(): ItemInfo? {
        val width = getClientWidth() ?: return null

        val scrollOffset: Float = if (width > 0) scrollX.toFloat() / width else 0F
        val marginOffset: Float = if (width > 0) mPageMargin.toFloat() / width else 0F
        var lastPos = -1
        var lastOffset = 0f
        var lastWidth = 0f
        var first = true

        var lastItem: ItemInfo? = null
        var i = 0
        while (i < numPages/*mItems.size()*/) {
            //            ItemInfo ii = mItems.get(i);
            var ii = ItemInfo()
            //            ii.position = i;
            //            ii.offset = i * (1 / numPages);
            val offset: Float
            if (!first && ii.position != lastPos + 1) {
                // Create a synthetic item for a missing page.
                ii = mTempItem
                ii.offset = lastOffset + lastWidth + marginOffset
                ii.position = lastPos + 1
                ii.widthFactor = width.toFloat()/*mAdapter.getPageWidth(ii.position)*/
                i--
            }
            offset = ii.offset

            val rightBound = offset + ii.widthFactor + marginOffset
            if (first || scrollOffset >= offset) {
                if (scrollOffset < rightBound || i == numPages/*mItems.size()*/ - 1) {
                    return ii
                }
            } else {
                return lastItem
            }
            first = false
            lastPos = ii.position
            lastOffset = offset
            lastWidth = ii.widthFactor
            lastItem = ii
            i++
        }

        return lastItem
    }

    private fun determineTargetPage(
        currentPage: Int,
        initialVelocity: Int,
        currentVelocity: Int,
        deltaX: Int,
    ): Int {
        // If the initialVelocity and currentVelocity don't have the same sign, it means the user
        // reversed the drag direction. In which case we consider this as a cancellation.
        val isCancelled = (initialVelocity * currentVelocity) <= 0

        return if (!isCancelled && abs(deltaX) > mFlingDistance && abs(currentVelocity) > mMinimumVelocity) {
            if (currentVelocity >= 0) {
                currentPage - 1
            } else {
                currentPage + 1
            }
        } else {
            currentPage
        }
    }

    private fun onSecondaryPointerUp(ev: MotionEvent) {
        val pointerIndex = ev.actionIndex
        val pointerId = ev.getPointerId(pointerIndex)
        if (pointerId == mActivePointerId) {
            // This was our active pointer going up. Choose a new
            // active pointer and adjust accordingly.
            val newPointerIndex = if (pointerIndex == 0) 1 else 0
            mLastMotionX = ev.safeGetX(newPointerIndex)
            mActivePointerId = ev.getPointerId(newPointerIndex)
            mVelocityTracker?.clear()
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        // Let the focused view and/or our descendants get the key first
        return super.dispatchKeyEvent(event) || executeKeyEvent(event)
    }

    /**
     * You can call this function yourself to have the scroll view perform
     * scrolling from a key event, just as if the event had been dispatched to
     * it by the view hierarchy.
     *
     * @param event The key event to execute.
     * @return Return true if the event was handled, else false.
     */
    private fun executeKeyEvent(event: KeyEvent): Boolean {
        var handled = false
        if (event.action == KeyEvent.ACTION_DOWN) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_DPAD_LEFT -> handled = if (event.hasModifiers(KeyEvent.META_ALT_ON)) {
                    pageLeft()
                } else {
                    arrowScroll(FOCUS_LEFT)
                }

                KeyEvent.KEYCODE_DPAD_RIGHT -> handled = if (event.hasModifiers(
                        KeyEvent.META_ALT_ON
                    )
                ) {
                    pageRight()
                } else {
                    arrowScroll(FOCUS_RIGHT)
                }

                KeyEvent.KEYCODE_TAB -> if (event.hasNoModifiers()) {
                    handled = arrowScroll(FOCUS_FORWARD)
                } else if (event.hasModifiers(KeyEvent.META_SHIFT_ON)) {
                    handled = arrowScroll(FOCUS_BACKWARD)
                }
            }
        }
        return handled
    }

    /**
     * Handle scrolling in response to a left or right arrow click.
     *
     * @param direction The direction corresponding to the arrow key that was pressed. It should be
     * either [View.FOCUS_LEFT] or [View.FOCUS_RIGHT].
     * @return Whether the scrolling was handled successfully.
     */
    private fun arrowScroll(direction: Int): Boolean {
        var currentFocused: View? = findFocus()
        if (currentFocused === this) {
            currentFocused = null
        } else if (currentFocused != null) {
            var isChild = false
            run {
                var parent = currentFocused!!.parent
                while (parent is ViewGroup) {
                    if (parent === this) {
                        isChild = true
                        break
                    }
                    parent = parent.parent
                }
            }
            if (!isChild) {
                // This would cause the focus search down below to fail in fun ways.
                val sb = StringBuilder()
                sb.append(currentFocused.javaClass.simpleName)
                var parent = currentFocused.parent
                while (parent is ViewGroup) {
                    sb.append(" => ").append(parent.javaClass.simpleName)
                    parent = parent.parent
                }
                if (DEBUG) {
                    Timber.e(
                        "arrowScroll tried to find focus based on non-child current focused view %s",
                        sb.toString()
                    )
                }
                currentFocused = null
            }
        }

        var handled = false

        val nextFocused = FocusFinder.getInstance().findNextFocus(
            this,
            currentFocused,
            direction
        )
        if (nextFocused != null && nextFocused !== currentFocused) {
            if (direction == FOCUS_LEFT) {
                // If there is nothing to the left, or this is causing us to
                // jump to the right, then what we really want to do is page left.
                val nextLeft = getChildRectInPagerCoordinates(mTempRect, nextFocused).left
                val currLeft = getChildRectInPagerCoordinates(mTempRect, currentFocused).left
                handled = if (currentFocused != null && nextLeft >= currLeft) {
                    pageLeft()
                } else {
                    nextFocused.requestFocus()
                }
            } else if (direction == FOCUS_RIGHT) {
                // If there is nothing to the right, or this is causing us to
                // jump to the left, then what we really want to do is page right.
                val nextLeft = getChildRectInPagerCoordinates(mTempRect, nextFocused).left
                val currLeft = getChildRectInPagerCoordinates(mTempRect, currentFocused).left
                handled = if (currentFocused != null && nextLeft <= currLeft) {
                    pageRight()
                } else {
                    nextFocused.requestFocus()
                }
            }
        } else if (direction == FOCUS_LEFT || direction == FOCUS_BACKWARD) {
            // Trying to move left and nothing there; try to page.
            handled = pageLeft()
        } else if (direction == FOCUS_RIGHT || direction == FOCUS_FORWARD) {
            // Trying to move right and nothing there; try to page.
            handled = pageRight()
        }
        if (handled) {
            playSoundEffect(SoundEffectConstants.getContantForFocusDirection(direction))
        }
        return handled
    }

    private fun getChildRectInPagerCoordinates(outRect1: Rect?, child: View?): Rect {
        var outRect = outRect1
        if (outRect == null) {
            outRect = Rect()
        }
        if (child == null) {
            outRect.set(0, 0, 0, 0)
            return outRect
        }
        outRect.left = child.left
        outRect.right = child.right
        outRect.top = child.top
        outRect.bottom = child.bottom

        var parent = child.parent
        while (parent is ViewGroup && parent !== this) {
            val group = parent
            outRect.left += group.left
            outRect.right += group.right
            outRect.top += group.top
            outRect.bottom += group.bottom

            parent = group.parent
        }
        return outRect
    }

    private fun pageLeft(): Boolean {
        if (mCurItem > 0) {
            setCurrentItem(mCurItem - 1, true)
            return true
        }
        return false
    }

    private fun pageRight(): Boolean {
        if (mCurItem < numPages) {
            setCurrentItem(mCurItem + 1, true)
            return true
        }
        return false
    }

    private fun getOverscrollMode(): OverscrollMode {
        val clientWidth = getClientWidth() ?: return OverscrollMode.NONE
        val right = scrollX >= computeHorizontalScrollRange() - clientWidth
        val left = scrollX <= 0
        if (left && right) {
            return OverscrollMode.BOTH
        } else if (left) {
            return OverscrollMode.LEFT
        } else if (right) {
            return OverscrollMode.RIGHT
        } else {
            return OverscrollMode.NONE
        }
    }

    internal val numPages: Int
        get() =
            getClientWidth()
                ?.let { clientWidth -> (computeHorizontalScrollRange() / clientWidth.toDouble()).roundToInt() }
                ?.coerceAtLeast(1)
                ?: 1

    enum class OverscrollMode {
        NONE,
        LEFT,
        RIGHT,
        BOTH,
    }

    /**
     * Layout parameters that should be supplied for views added to a
     * ViewPager.
     */
    class LayoutParams : ViewGroup.LayoutParams {
        /**
         * true if this view is a decoration on the pager itself and not
         * a view supplied by the adapter.
         */
        var isDecor: Boolean = false

        private val LAYOUT_ATTRS = intArrayOf(android.R.attr.layout_gravity)

        /**
         * Gravity setting for use on decor views only:
         * Where to position the view page within the overall ViewPager
         * container; constants are defined in [android.view.Gravity].
         */
        var gravity: Int = 0

        /**
         * Adapter position this view is for if !isDecor
         */
        internal var position: Int = 0

        constructor() : super(MATCH_PARENT, MATCH_PARENT)

        constructor(context: Context, attrs: AttributeSet) : super(context, attrs) {

            val a = context.obtainStyledAttributes(attrs, LAYOUT_ATTRS)
            gravity = a.getInteger(0, Gravity.TOP)
            a.recycle()
        }
    }
}

/**
 * May crash with java.lang.IllegalArgumentException: pointerIndex out of range
 */
private fun MotionEvent.safeGetX(pointerIndex: Int): Float =
    try {
        getX(pointerIndex)
    } catch (e: IllegalArgumentException) {
        0F
    }

/**
 * May crash with java.lang.IllegalArgumentException: pointerIndex out of range
 */
private fun MotionEvent.safeGetY(pointerIndex: Int): Float =
    try {
        getY(pointerIndex)
    } catch (e: IllegalArgumentException) {
        0F
    }
