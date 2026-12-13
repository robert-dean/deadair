package com.maroonedsoftware.deadair.ui

import com.maroonedsoftware.deadair.nowplaying.AirState
import com.maroonedsoftware.deadair.sdk.models.NowPlayingShow
import com.maroonedsoftware.deadair.sdk.models.NowPlayingTrack
import com.maroonedsoftware.deadair.sdk.models.NowPlayingTrackKind
import com.maroonedsoftware.deadair.ui.nowplaying.NowPlayingUiState
import com.maroonedsoftware.deadair.ui.text.Message
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Test

/**
 * What the screen says.
 *
 * Asserted as `Message` values rather than sentences: the sentences live in the string resources, where
 * they can be translated, and what this guards is that the right one is chosen. One choice in
 * particular has to land right: "off air" is the RESTING state of an audience-gated station, so it
 * must not be the fault message.
 */
class NowPlayingUiStateTest {
    private fun state(air: AirState, stale: Boolean = false, show: NowPlayingShow? = null, playing: Boolean = false, buffering: Boolean = false) =
        NowPlayingUiState(
            air = air,
            playing = playing,
            buffering = buffering,
            stale = stale,
            show = show,
        )

    /** The station talking between records, as `/nowplaying` reports it: its own label, no artist. */
    private val spoken = NowPlayingTrack(kind = NowPlayingTrackKind.BREAK, title = "Top of the hour", artist = "", startedAt = 1)

    private val track = NowPlayingTrack(title = "Windowlicker", artist = "Aphex Twin", album = "Windowlicker", startedAt = 1)

    @Test
    fun `names the record, the artist and the album when one is playing`() {
        val ui = state(AirState.OnAir(track))

        assertEquals(Message.Text("Windowlicker"), ui.title)
        assertEquals(Message.Text("Aphex Twin"), ui.subtitle)
        assertEquals("Windowlicker", ui.album)
    }

    @Test
    fun `says off air plainly, and says what the play button is for`() {
        // The surprising fact about an audience-gated station is that pressing play is what puts
        // it on air. A status line over the play button has to say that, or the button looks
        // pointless — which is what "nobody is listening" made it look like.
        val ui = state(AirState.OffAir)

        assertEquals(Message.OffAir, ui.title)
        assertEquals(Message.QuietUntilSomeoneTunesIn, ui.subtitle)
    }

    @Test
    fun `says the station is coming on air rather than showing a stuck spinner`() {
        val ui = state(AirState.WarmingUp)

        assertEquals(Message.WarmingUp, ui.title)
        assertEquals(Message.ComingOnAir, ui.subtitle)
    }

    @Test
    fun `admits that what is on screen is stale when the station stops answering`() {
        assertEquals(Message.CantReachStation, state(AirState.Unreachable, stale = true).title)
        assertEquals(Message.ShowingLastSaid, state(AirState.Unreachable, stale = true).subtitle)
        assertNull(state(AirState.Unreachable, stale = false).subtitle)
    }

    @Test
    fun `scrolls a credit and wraps a sentence`() {
        // The marquee is for a long artist line. Scrolled, the off-air sentence lost its first word.
        assertEquals(true, state(AirState.OnAir(track)).subtitleScrolls)
        assertEquals(false, state(AirState.OffAir).subtitleScrolls)
        assertEquals(false, state(AirState.WarmingUp).subtitleScrolls)
    }

    @Test
    fun `has no artist line for a record credited to nobody`() {
        val anonymous = NowPlayingTrack(title = "Untitled", artist = "", startedAt = 1)

        assertNull(state(AirState.OnAir(anonymous)).subtitle)
    }

    @Test
    fun `names the host under the record`() {
        val ui = state(AirState.OnAir(track), show = NowPlayingShow(name = "Late Static", host = "Cass"))

        assertEquals(Message.WithHost("Cass"), ui.hostLine)
    }

    @Test
    fun `never draws the show's name, which is the operator's label and may be the station's made-up one`() {
        assertNull(state(AirState.OnAir(track), show = NowPlayingShow(name = "From Spotify")).hostLine)
    }

    @Test
    fun `has no host line when nobody presents, or the station is not on air`() {
        assertNull(state(AirState.OnAir(track)).hostLine)
        assertNull(state(AirState.OnAir(track), show = NowPlayingShow(name = "Overnight", host = "")).hostLine)
        // A stale presenter over "can't reach the station" would name somebody nobody can hear.
        assertNull(state(AirState.Unreachable, stale = true, show = NowPlayingShow(name = "Late Static", host = "Cass")).hostLine)
    }

    @Test
    fun `has no host line during a break, whose title already says who is on the mic`() {
        assertNull(state(AirState.OnAir(spoken), show = NowPlayingShow(name = "Late Static", host = "Cass")).hostLine)
    }

    @Test
    fun `says what the show is, in the words the operator wrote for listeners`() {
        val show = NowPlayingShow(name = "Late Static", host = "Cass", description = "Soul for the small hours.")
        assertEquals("Soul for the small hours.", state(AirState.OnAir(track), show = show).showDescription)
    }

    @Test
    fun `describes nothing during a break, off air, or for a show with no description`() {
        val show = NowPlayingShow(name = "Late Static", host = "Cass", description = "Soul for the small hours.")
        assertNull(state(AirState.OnAir(spoken), show = show).showDescription)
        assertNull(state(AirState.Unreachable, stale = true, show = show).showDescription)
        assertNull(state(AirState.OnAir(track), show = NowPlayingShow(name = "Late Static", description = " ")).showDescription)
        assertNull(state(AirState.OnAir(track), show = NowPlayingShow(name = "Late Static")).showDescription)
    }

    @Test
    fun `puts the presenter's portrait beside the host line, and nowhere the line is not`() {
        val cass = NowPlayingShow(name = "Late Static", host = "Cass", hostArtUrl = "art/cass")

        assertEquals("art/cass", state(AirState.OnAir(track), show = cass).hostPortraitPath)
        // A portrait with no name beside it would be a stranger's face.
        assertNull(state(AirState.OnAir(track), show = cass.copy(host = null)).hostPortraitPath)
        // During a break the portrait is the cover, not a second copy under the title.
        assertNull(state(AirState.OnAir(spoken), show = cass).hostPortraitPath)
        assertNull(state(AirState.Unreachable, stale = true, show = cass).hostPortraitPath)
    }

    @Test
    fun `draws the host line alone when the persona has no picture`() {
        assertNull(state(AirState.OnAir(track), show = NowPlayingShow(name = "Late Static", host = "Cass")).hostPortraitPath)
        assertNull(state(AirState.OnAir(track), show = NowPlayingShow(name = "Late Static", host = "Cass", hostArtUrl = " ")).hostPortraitPath)
    }

    @Test
    fun `says the host is on the mic during a break, with the break's label under it`() {
        val ui = state(AirState.OnAir(spoken), show = NowPlayingShow(name = "Late Static", host = "Cass"))

        assertEquals(Message.OnTheMic("Cass"), ui.title)
        assertEquals(Message.Text("Top of the hour"), ui.subtitle)
        // A break has no album.
        assertNull(ui.album)
    }

    @Test
    fun `says the host is on the mic even when the station names nobody`() {
        assertEquals(Message.OnTheMic(null), state(AirState.OnAir(spoken)).title)
        assertEquals(Message.OnTheMic(null), state(AirState.OnAir(spoken), show = NowPlayingShow(name = "Overnight")).title)
    }

    @Test
    fun `treats a record from a station older than kind as a record`() {
        // The SDK's default: a station that predates the field sends no kind, and that is a record.
        val ui = state(AirState.OnAir(NowPlayingTrack(title = "Windowlicker", artist = "Aphex Twin", startedAt = 1)))

        assertEquals(Message.Text("Windowlicker"), ui.title)
    }

    @Test
    fun `rests only while a record is coming out of the phone`() {
        val record = NowPlayingTrack(title = "Carriageway", artist = "Pale Arcs", startedAt = 1)

        assertTrue(state(AirState.OnAir(record), playing = true).canRest)
        // Stopped, still warming up, or reading something that is no longer true: the words are the news.
        assertFalse(state(AirState.OnAir(record)).canRest)
        assertFalse(state(AirState.OnAir(record), playing = true, buffering = true).canRest)
        assertFalse(state(AirState.OnAir(record), playing = true, stale = true).canRest)
        assertFalse(state(AirState.WarmingUp, playing = true).canRest)
        assertFalse(state(AirState.OffAir, playing = true).canRest)
    }
}
