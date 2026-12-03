/*
 * Copyright 2022 Readium Foundation. All rights reserved.
 * Use of this source code is governed by the BSD-style license
 * available in the top-level LICENSE file of the project.
 */

package org.readium.r2.navigator.epub

import org.readium.r2.navigator.epub.css.ReadiumCss
import org.readium.r2.navigator.util.ReadiumTrace
import org.readium.r2.shared.ExperimentalReadiumApi
import org.readium.r2.shared.publication.Publication
import org.readium.r2.shared.publication.epub.EpubLayout
import org.readium.r2.shared.publication.presentation.presentation
import org.readium.r2.shared.publication.services.isProtected
import org.readium.r2.shared.util.AbsoluteUrl
import org.readium.r2.shared.util.Try
import org.readium.r2.shared.util.Url
import org.readium.r2.shared.util.data.ReadError
import org.readium.r2.shared.util.mediatype.MediaType
import org.readium.r2.shared.util.resource.Resource
import org.readium.r2.shared.util.resource.TransformingResource
import timber.log.Timber

/**
 * Injects the Readium CSS files and scripts in the HTML [Resource] receiver.
 *
 * @param baseHref Base URL where the Readium CSS and scripts are served.
 */
@OptIn(ExperimentalReadiumApi::class)
internal fun Resource.injectHtml(
    publication: Publication,
    mediaType: MediaType,
    css: ReadiumCss,
    baseHref: AbsoluteUrl,
    disableSelectionWhenProtected: Boolean,
): Resource =
    TransformingResource(this) { bytes ->
        ReadiumTrace.section(ReadiumTrace.INJECT_HTML) {
            if (!mediaType.isHtml) {
                return@section Try.success(bytes)
            }

            var content = bytes.toString(mediaType.charset ?: Charsets.UTF_8).trim()
            val injectables = mutableListOf<String>()

            if (publication.metadata.presentation.layout == EpubLayout.FIXED) {
                injectables.add(
                    script(baseHref.resolve(Url("readium/scripts/readium-fixed.js")!!))
                )
                // RR-6369: Many fixed-layout pages (e.g. graphic novels) bake their text
                // into the page image with a Times-metric typeface and lay an invisible
                // text overlay on top to anchor read-aloud highlights. Those pages declare
                // no font-family, so the overlay falls back to the WebView default. The
                // Android WebView default is sans-serif (Roboto), ~8% wider per character
                // than the baked text, so the overlay — and the underline anchored to it —
                // drifts rightward and accumulates across each line. Default the unstyled
                // text to a bundled Times-metric serif so the overlay tracks the artwork.
                // The font is preloaded so its metrics are settled before any decoration
                // is measured.
                injectables.add(
                    preloadFont(
                        baseHref.resolve(
                            Url("readium/fonts/fxl-default-serif/NimbusRoman.woff2")!!
                        )
                    )
                )
                injectables.add(
                    stylesheet(
                        baseHref.resolve(
                            Url("readium/fonts/fxl-default-serif/fxl-default-serif.css")!!
                        )
                    )
                )
                injectables.add(style(FIXED_LAYOUT_SELECTION_CSS))
            } else {
                content = try {
                    css.injectHtml(content)
                } catch (e: Exception) {
                    return@section Try.failure(ReadError.Decoding(e))
                }

                injectables.add(
                    script(
                        baseHref.resolve(Url("readium/scripts/readium-reflowable.js")!!)
                    )
                )
            }

            // Disable the text selection if the publication is protected.
            // FIXME: This is a hack until proper LCP copy is implemented, see https://github.com/readium/kotlin-toolkit/issues/221
            if (disableSelectionWhenProtected && publication.isProtected) {
                injectables.add(
                    style(
                        "*:not(input):not(textarea) { user-select: none; -webkit-user-select: none; }"
                    )
                )
            }

            val injectableContent = "\n" + injectables.joinToString("\n") + "\n"
            content = content.injectReadiumContent(injectableContent, sourceUrl)
            content = injectFontDisplaySwap(content)

            Try.success(content.toByteArray())
        }
    }

// Force `font-display: swap` onto publisher @font-face rules so multi-MB embedded fonts render
// via the fallback first instead of blocking first paint / page-range layout.
internal fun Resource.injectFontDisplay(): Resource =
    TransformingResource(this) { bytes ->
        val css = bytes.toString(Charsets.UTF_8)
        Try.success(injectFontDisplaySwap(css).toByteArray())
    }

private val fontFaceRegex = Regex("""@font-face\s*[{]([^{}]*)[}]""", RegexOption.IGNORE_CASE)

internal fun injectFontDisplaySwap(css: String): String =
    fontFaceRegex.replace(css) { match ->
        val body = match.groupValues[1]
        if (body.contains("font-display", ignoreCase = true)) {
            match.value
        } else {
            "@font-face{font-display:swap;$body}"
        }
    }

// RR-5834: a fixed-layout text layer hidden with a transparent colour shows in black once selected.
// Layered so any ::selection rule of the publication's own still wins.
private const val FIXED_LAYOUT_SELECTION_CSS: String =
    "@layer readium-fixed { ::selection { color: inherit; background-color: Highlight; } }"

private fun style(css: String): String =
    "<style>$css</style>"

private fun script(src: Url): String =
    """<script type="text/javascript" src="$src"></script>"""

private fun stylesheet(href: Url): String =
    """<link rel="stylesheet" type="text/css" href="$href"/>"""

private fun preloadFont(href: Url): String =
    // FXL pages are XHTML, parsed as strict XML — a bare boolean `crossorigin`
    // attribute is invalid and fails the whole document parse, so give it a value.
    """<link rel="preload" as="font" type="font/woff2" href="$href" crossorigin="anonymous"/>"""

internal fun String.injectReadiumContent(
    injectableContent: String,
    sourceUrl: AbsoluteUrl?,
): String {
    val headEndIndex = indexOf("</head>", 0, true)
    if (headEndIndex != -1) {
        return StringBuilder(length + injectableContent.length)
            .append(this, 0, headEndIndex)
            .append(injectableContent)
            .append(this, headEndIndex, length)
            .toString()
    }

    // Some EPUB resources (especially fixed-layout pages) can omit a closing </head>.
    // In that case, create a head block so Readium scripts are still injected.
    val headBlock = "<head>$injectableContent</head>"

    val htmlOpenIndex = indexOf("<html", 0, true)
    if (htmlOpenIndex != -1) {
        val htmlOpenEndIndex = indexOf(">", htmlOpenIndex)
        if (htmlOpenEndIndex != -1) {
            val insertionPoint = htmlOpenEndIndex + 1
            return StringBuilder(length + headBlock.length + 1)
                .append(this, 0, insertionPoint)
                .append('\n')
                .append(headBlock)
                .append(this, insertionPoint, length)
                .toString()
        }
    }

    val bodyOpenIndex = indexOf("<body", 0, true)
    if (bodyOpenIndex != -1) {
        return StringBuilder(length + headBlock.length + 1)
            .append(this, 0, bodyOpenIndex)
            .append(headBlock)
            .append('\n')
            .append(this, bodyOpenIndex, length)
            .toString()
    }

    Timber.e(
        "</head> closing tag not found in resource with href: $sourceUrl. Injecting scripts at document start."
    )
    return injectableContent + this
}
