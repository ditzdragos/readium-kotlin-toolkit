/*
 * Copyright 2026 Readium Foundation. All rights reserved.
 * Use of this source code is governed by a BSD-style license
 * available in the top-level LICENSE file of the project.
 */

package org.readium.r2.navigator.epub

import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import org.junit.Test
import org.junit.runner.RunWith
import org.readium.r2.navigator.epub.css.ReadiumCss
import org.readium.r2.shared.ExperimentalReadiumApi
import org.readium.r2.shared.publication.LocalizedString
import org.readium.r2.shared.publication.Manifest
import org.readium.r2.shared.publication.Metadata
import org.readium.r2.shared.publication.Publication
import org.readium.r2.shared.util.AbsoluteUrl
import org.readium.r2.shared.util.checkSuccess
import org.readium.r2.shared.util.mediatype.MediaType
import org.readium.r2.shared.util.resource.StringResource
import org.robolectric.RobolectricTestRunner

@OptIn(ExperimentalReadiumApi::class)
@RunWith(RobolectricTestRunner::class)
class HtmlInjectorTest {

    private val injectable = "\n<script src=\"test.js\"></script>\n"

    @Test
    fun `Injectable is inserted before closing head when present`() {
        val html = "<html><head><title>t</title></head><body>body</body></html>"

        val result = html.injectReadiumContent(injectable, sourceUrl = null)

        assertTrue(result.contains("<script src=\"test.js\"></script>"))
        assertTrue(result.indexOf("<script src=\"test.js\"></script>") < result.indexOf("</head>"))
    }

    @Test
    fun `Missing closing head injects synthetic head after html tag`() {
        val html = "<html><head/><body>body</body></html>"

        val result = html.injectReadiumContent(injectable, sourceUrl = null)

        assertTrue(result.contains("<head>"))
        assertTrue(result.contains("<script src=\"test.js\"></script>"))
        assertTrue(result.indexOf("<head>") < result.indexOf("<body>"))
    }

    @Test
    fun `Missing html tag injects synthetic head before body`() {
        val html = "<body>body</body>"

        val result = html.injectReadiumContent(injectable, sourceUrl = null)

        assertTrue(result.contains("<head>"))
        assertTrue(result.contains("<script src=\"test.js\"></script>"))
        assertTrue(result.indexOf("<head>") < result.indexOf("<body>"))
    }

    @Test
    fun `Fixed-layout pages keep the text colour of a selection`() {
        val html = injectInto(layout = "fixed")

        assertTrue(
            html.contains(
                "<style>@layer readium-fixed { ::selection { color: inherit; background-color: Highlight; } }</style>"
            )
        )
    }

    @Test
    fun `Reflowable pages leave the selection colour to ReadiumCSS`() {
        val html = injectInto(layout = "reflowable")

        assertFalse(html.contains("::selection"))
    }

    private fun injectInto(layout: String): String = runBlocking {
        val publication = Publication(
            manifest = Manifest(
                metadata = Metadata(
                    localizedTitle = LocalizedString("Book"),
                    otherMetadata = mapOf("presentation" to mapOf("layout" to layout))
                )
            )
        )
        StringResource("<html><head></head><body>loved</body></html>")
            .injectHtml(
                publication,
                mediaType = MediaType.XHTML,
                css = ReadiumCss(assetsBaseHref = baseHref),
                baseHref = baseHref,
                disableSelectionWhenProtected = false
            )
            .read()
            .checkSuccess()
            .decodeToString()
    }

    private val baseHref = checkNotNull(AbsoluteUrl("https://readium/assets/"))
}
