---
title: Give a show a list of artists
description: Keep a show's artists in lists of their own instead of in its brief, share them between shows, and hear less repetition on a show that is on every night.
---

# Give a show a list of artists

By the end of this page a nightly metal show plays from three lists of artists, one for each style, and
its brief is down to a line or two about how it should sound.

A brief that names its acts works, and [Two recurring shows](./recurring-shows.md) sets one up that way.
It stops working as well when the show is on often. Thirty acts sound like plenty until the same thirty
come round six nights a week, and a brief naming two hundred is hard to read and harder to change. An
**artist list** holds the names instead: up to 300 to a list, up to eight lists to a show, and any
number of shows playing from the same list.

**You need** a station on air with music, a show on the timetable that the station fills itself
([Make a show](./make-a-show.md)), and a plugin that can list an artist's top tracks: Deezer works with
no key at all, Last.fm does with a key on a Pro account, and MusicBrainz does with a ListenBrainz
token. To hear artists your library does not hold, leave **Play records the station does not own yet**
on under **Settings → Rotation**.

## 1. Make the lists

Open **Programme → Artist lists**. Under **Add an artist list**, give it a **Name** and paste the
**Artists** in, one per line. For this example, make three:

| Name | Artists |
| --- | --- |
| `Classic metal` | Black Sabbath, Judas Priest, Iron Maiden, Motörhead, Dio, Saxon, Accept, Mercyful Fate |
| `Thrash` | Metallica, Megadeth, Slayer, Testament, Exodus, Overkill, Anthrax, Kreator, Sodom, Destruction |
| `Doom and prog` | Type O Negative, Tool, Gojira, Mastodon, Dream Theater, Candlemass, Electric Wizard, Opeth |

Put each name on a line of its own; the commas above are only to fit the table. Capitals do not
matter, and a name listed twice counts once. The name of a list is for you, and is never said on air.

Each list then shows how many artists are on it, which shows use it, and any it says are **not in your
library**. Those are not a mistake to fix. The station asks your music providers for their records as
the show needs them. Do check the spelling of any you were sure you had.

### Let the station suggest the rest

You need not think of everybody. Put five or six artists on a list, then press **Suggest artists** under
the box. The station looks up who sounds like them and offers up to forty others, starting with whoever
the most of your artists lead to. Each says who it is like, and the ones you own records by are marked
**In your library**.

Tick the ones that belong and press **Add**. They join the box, and nothing is saved until you save the
list. Press **Suggest artists** again to go on from the longer list. Leave off a name that only half
fits, because every artist you add changes who is suggested next.

## 2. Choose them on the show

Open the show from **Programme → Timetable** and go to **Music**. Under **Artist lists**, choose all
three. The box beside the form now says **Plays from 3 artist lists**. A show on at different times on
different nights is several blocks, so choose them on each.

A block playing a playlist or a chart airs that first. The lists come in only if it runs out and the
block is set to keep going.

## 3. Shorten the brief

With the names in lists, **Asked to play** is free to say what a list cannot:

> All heavy metal, loud. Mix eras and styles across the hour, riffs first. No ballads, no Ghost.

- **Names in the brief still count.** An artist named there joins the ones on the lists.
- **"No" in the brief wins over a list.** An artist the brief rules out is not taken from a list on this
  show, so two shows can share a list and disagree about one name on it. The brief cannot fence your
  library in, though: to keep an artist off for certain,
  [dislike them](./house-rules.md).

Save. The show uses the lists the next time it comes round; **Save and apply now** uses them on a show
already on air.

## 4. Listen

The artists from every list and from the brief go into one pool. Each time the show needs more records
it starts with whoever it has gone longest without, so an artist who played last night waits behind the
ones who did not. Your dislikes, never-play rules and the station's cooldowns still apply.

The lists are not balanced against each other. A list of forty artists is heard about twice as often as
a list of twenty, so if one style takes over, shorten its list.

**How much of each batch comes from a show's own artists** under **Settings → Rotation** sets the share
the station takes straight from this pool. With a model choosing records, the numbered list it picks
from is built around the same artists, so the show is usually more theirs than that share alone.

## Change a list later

Press the pencil beside a list, edit the names and save. Every show that uses it picks the change up,
one that is on air included, the next time it needs more records. Removing a list tells you which shows
lose it first; they keep their brief and their other lists.

## With Claude

With Claude connected and allowed to **Read and manage**
([how](./connect-a-model.md#connect-claude-if-you-want-it-too)):

> Look at the artists named in The Boneyard's brief. Sort them into artist lists by style, suggest ten
> more for each that my library already has records by, and show me the lists. Once I confirm, make
> them, choose them on every Boneyard block, and shorten the brief to what the lists do not say.

## If it goes wrong

- **A list will not save.** Another list has that name, or it holds more than 300 artists. Split a long
  one in two and choose both.
- **Suggest artists finds nobody.** No similarity plugin is on, or the ones that are have never heard of
  the artists on the list. Deezer needs no key. If it says some artists have not been looked up yet,
  there was not time or a plugin could not be reached, so wait a minute and press it again.
- **An artist never plays.** The brief rules them out, you have disliked them, or no plugin could find
  their records. If your library has nothing by them, **Play records the station does not own yet** has
  to be on. Check the spelling on the list too.
- **The lists make no difference.** No plugin that lists an artist's top tracks is switched on. Add
  Deezer, which needs no key.
- **The show still repeats itself.** Count the artists. At fourteen records an hour, a five-hour show
  gets through seventy, so a pool of thirty has to repeat. Add more, or raise **Artist rest** under
  **Repeat rules** once the pool is big enough to allow it.
- **The show plays other artists too.** It is meant to. Raise the setting in step 4, or to play
  nothing else, make [a playlist](../features/programme.md#the-timetable) and have the show play that.

## Next

- [Two recurring shows](./recurring-shows.md), for the rest of the nightly metal show.
- [A show for a festival](./festival-show.md), where the artists come from a festival's bill.
- [Keep records off the air](./house-rules.md), for an artist no show should play.
