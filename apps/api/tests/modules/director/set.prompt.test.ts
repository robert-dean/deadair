// Two pure functions, so the decisions worth testing are all about what the model must not do and
// what the station will not accept back. The prompt half is shaped around one failure -- a real
// record shown as context being read as a record offered -- and the parsing half around the fact
// that a local model told to answer in JSON often answers in a list instead.

import { describe, expect, it } from 'vitest';

import { NEVER_ECHO, readPicks, setPrompt } from '../../../src/modules/director/set.prompt.js';

const systemOf = (messages: ReturnType<typeof setPrompt>) => messages.find(message => message.role === 'system')?.content ?? '';
const userOf = (messages: ReturnType<typeof setPrompt>) => messages.find(message => message.role === 'user')?.content ?? '';

describe('setPrompt', () => {
    it('tells the model to search a style by tags only when the search can take them', () => {
        expect(systemOf(setPrompt({ count: 5, avoid: [] }))).not.toMatch(/takes tags/);
        expect(systemOf(setPrompt({ count: 5, avoid: [] }, { tagSearch: true }))).toMatch(/takes tags/);
    });

    it('opens with one system turn and one user turn', () => {
        const messages = setPrompt({ count: 5, avoid: [] });

        expect(messages.map(message => message.role)).toEqual(['system', 'user']);
    });

    it('lets memory name a record and never overrule a search', () => {
        // The grounding rule after `PickResolver` grew its lookup rung. A remembered record is no
        // longer unplayable, and the absolute version cost real hours: told a style could not be
        // searched for and forbidden to name what it knew, a model answered with nothing at all.
        // What survives is the half that keeps the station honest — a search result is spelled the
        // way the lookup will look it up, so it wins wherever the two disagree.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }));

        expect(system).toMatch(/Use the search_music tool to find records/);
        expect(system).toMatch(/You may also name a record you know of that no search returned/);
        expect(system).toMatch(/Never correct a search result from memory/);
        expect(system).not.toMatch(/Never name a record from your own knowledge/);
    });

    it('states what owned MEANS rather than an order to search things in', () => {
        // Both air, so the preference is about cost rather than permission — and the host now reads
        // both stores in one answer, so the preference is a field on the row and not a decision.
        // The rule this replaced ("search the library FIRST") is the one that cost briefed hours: a
        // model told to reach past the library only when it could not fill the ask kept asking the
        // library for artists it had already been told the station does not hold.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }));

        expect(system).toMatch(/Each record says whether the station already owns it/);
        expect(system).toMatch(/both are safe to name/);
        expect(system).not.toMatch(/Search the library FIRST/);
    });

    it('says a brief is a style to expand rather than a query to run', () => {
        // A search is text against titles and artist names, so passing the operator's words straight
        // through returns records with those words in the title: "jazz club hits" found five obscure
        // records literally titled "Jazz Club". Expanding the brief is what the model's own
        // knowledge is for here: knowing that a brief implies Bill Evans is the step no search can
        // take, and searching for HIM by name is the step it is good at.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }));

        expect(system).toMatch(/A brief describes a STYLE, not a search term/);
        expect(system).toMatch(/search for THEM by name, one at a time/);
        // The axis the search actually offers. A style filter was advertised here for as long as
        // the tool carried one, and it went with it: sent to the provider it narrowed nothing.
        expect(system).toMatch(/yearFrom and yearTo/);
        // Still no PARAMETER called genre, which is what the line above went with. The vocabulary
        // block is a different thing and asserted below: it names words to put in the query rather
        // than an argument to pass beside it.
        expect(system).not.toMatch(/genre/);
    });

    it('points at the station’s own vocabulary rather than leaving the style word to a guess', () => {
        // The other half of "a brief is a style, not a search term", and the half that was missing.
        // Told its words were wrong and never told which words were right, a model searched `heavy
        // metal hits` over a library holding 240 metal records and read the empty answer as an
        // empty library.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }, { styles: { shown: ['heavy metal (240)', 'thrash metal (95)'], total: 2 } }));

        expect(system).toMatch(/The commonest styles this library holds are listed at the end/);
        expect(system).toMatch(/The commonest styles in the library, with how many records each has/);
        expect(system).toMatch(/heavy metal \(240\), thrash metal \(95\)/);
    });

    it('keeps the vocabulary on one line, since it is a vocabulary and not a list to work through', () => {
        // Forty styles as forty bullets is forty lines of a prompt whose scarcest resource is room
        // to think, and the counts are what make it judgeable: the spine of a library reads
        // differently from a tag two records happen to carry.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }, { styles: { shown: ['rock (558)', 'hard rock (284)', 'pop (243)'], total: 3 } }));

        expect(system).toMatch(/rock \(558\), hard rock \(284\), pop \(243\)/);
    });

    it('says the list is truncated, because a model reads a bare list as the whole vocabulary', () => {
        // The failure this exists to stop, in full. Shown forty styles with no jazz among them and
        // nothing saying there were more, a model briefed `jazz club bangers` answered "No style
        // listed. Probably none in library. So cannot find", named nothing and made no tool call at
        // all -- over a library holding 30 jazz records under a style ranked 49th of 762.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }, { styles: { shown: ['rock (558)', 'pop (243)'], total: 762 } }));

        expect(system).toMatch(/The library holds 760 more styles than these, too small to list/);
        // A count alone reads as trivia, so it carries the instruction with it.
        expect(system).toMatch(/If the brief is not above, search for it anyway/);
        expect(system).toMatch(/A style missing from it is not a style the station lacks/);
        expect(system).toMatch(/There is no brief for which the answer is nothing/);
    });

    it('says nothing about a remainder when the list IS the whole vocabulary', () => {
        // A small library where forty covers everything. Claiming "0 more styles" would be noise,
        // and claiming any other number would be false.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }, { styles: { shown: ['rock (558)', 'pop (243)'], total: 2 } }));

        expect(system).not.toMatch(/more styles than these/);
    });

    it('says a reply is a tool call or an answer, never a plan to search', () => {
        // The hole between the other stopping rules. Briefed `classic banjo` over a library holding
        // none, the model found real records at a provider, reached 12 of the 24 asked for, and was
        // caught between "keep searching until you have as many DIFFERENT records" and "name fewer".
        // It did neither and replied "Use more searches with other decades" -- a plan, unreadable,
        // and the twelve records it had already found went with it.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }));

        expect(system).toMatch(/Every reply must be either a tool call or the final JSON array/);
        expect(system).toMatch(/if you have run out of searches worth trying, ANSWER with what you have/);
        // The reason, in the terms the model is deciding in: a partial answer is genuinely kept,
        // because the chain tops up from the floor rather than discarding a short set.
        expect(system).toMatch(/a plan to find more is nothing/);
    });

    it('never answers empty without looking, which is what "name fewer" was read as permission for', () => {
        // "If you cannot find enough, name fewer" was read as licence to name none: a model decided
        // the station had nothing and answered `[]` in two seconds with no tool call. Naming nothing
        // is not a short answer, and it is the one outcome indistinguishable from a broken binding.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }));

        expect(system).toMatch(/Never answer with an empty list before you have searched/);
    });

    it('says nothing about styles, and promises none, when the library has no vocabulary', () => {
        // An ordinary state — a catalog nothing has enriched — rather than a fault. The rule and the
        // block go together: pointing at a list that is not there is worse than saying nothing.
        for (const styles of [undefined, { shown: [], total: 0 }, { shown: ['', '  '], total: 2 }]) {
            const system = systemOf(setPrompt({ count: 5, avoid: [] }, { ...(styles === undefined ? {} : { styles }) }));

            expect(system).not.toMatch(/The commonest styles in the library/);
            expect(system).not.toMatch(/listed at the end of this message/);
            expect(system).not.toMatch(/more styles than these/);
        }
    });

    it('names the two tools that know things the model does not', () => {
        // The station offers four and told the model about two, so a briefed refill had exactly one
        // way to get from a style to a set of artists: whatever it remembered. Measured on the run
        // that prompted this, `heavy metal hits` produced Lamb of God, Megadeth and Metallica --
        // the first three entries of the operator's own likes list, not a fact about metal -- and
        // four refills made no call to either tool.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }));

        expect(system).toMatch(/similar_artists turns ONE artist into a dozen more/);
        expect(system).toMatch(/browse_charts is what a word like "hits" or "popular" actually means/);
    });

    it('says how to reach a chart, because guessing its name gets nothing back', () => {
        // The two-call shape is repeated from the tool's own description on purpose: this is where
        // the model decides how to spend a step, and a step is the scarce thing. A model that
        // guesses a chart name where an id is wanted reads the empty answer as a station with no
        // charts and does not ask again.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }));

        expect(system).toMatch(/once with no chartId/);
        expect(system).toMatch(/then again with the one you want/);
    });

    it("says browse_charts can read the world's chart for a style, not only a named one", () => {
        // `tag.getTopTracks` was wired into Last.fm's fetchChart from the start, and unreachable
        // because the menu never lists a style chart -- one exists for every word anybody has
        // tagged, so enumerating them is impossible. A model could only ever ask for an id it had
        // already been shown. This is the naming step: pass a style and skip the menu entirely.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }));

        expect(system).toMatch(/browse_charts also takes a style directly/);
        expect(system).toMatch(/reads the world's chart for that style/);
        // Framed as a fallback for the search, not a replacement for it: the world's chart is what
        // to reach for once the station's own vocabulary comes up short.
        expect(system).toMatch(/Use this for a brief the search comes up short on/);
    });

    it('offers the tools as a method rather than as an inventory', () => {
        // A model reads "these tools exist" as a description and "this is how you get from one act
        // to a dozen" as a method, and only the second changes what it does. So both lines say what
        // the tool is FOR, and the fall-back-to-memory rule stays behind them rather than in front.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }));

        expect(system.indexOf('Work out for yourself')).toBeLessThan(system.indexOf('similar_artists'));
        expect(system).toMatch(/every name it gives you is somewhere new to search/);
        expect(system).toMatch(/A chart position is a published fact rather than a memory/);
    });

    it('bounds the searching by what it is for rather than by a number of searches', () => {
        // Two live runs pulled this in opposite directions. "Search several times" with no ceiling
        // had the model spend every round searching and never answer; "three or four times, then
        // ANSWER" then had it stop with twelve records in front of it when asked to name two dozen.
        // Stating the condition satisfies both, and it has to remain a STOPPING rule.
        const system = systemOf(setPrompt({ count: 24, avoid: [] }));

        expect(system).toMatch(/Keep searching until you have found at least as many DIFFERENT records/);
        expect(system).toMatch(/As soon as you have enough to choose from, ANSWER/);
    });

    it('says a repeated record does not fill the request', () => {
        // The failure is invisible from the answer, which looks complete: `SetGeneratorChain`
        // discards the duplicate and the deterministic floor fills the gap, so a model padding to
        // length silently costs the operator the brief they asked for.
        const system = systemOf(setPrompt({ count: 24, avoid: [] }));

        expect(system).toMatch(/Name each record ONCE/);
        expect(system).toMatch(/name fewer/);
    });

    it('asks for the answer in a shape something can read back', () => {
        expect(systemOf(setPrompt({ count: 5, avoid: [] }))).toMatch(/JSON array/);
    });

    it('names the station when it has a name and says nothing when it does not', () => {
        expect(systemOf(setPrompt({ count: 5, avoid: [] }, { station: 'Dead Air' }))).toMatch(/called Dead Air/);
        expect(systemOf(setPrompt({ count: 5, avoid: [] }))).not.toMatch(/called/);
    });

    it('carries what the operator likes and dislikes, as steering', () => {
        const system = systemOf(
            setPrompt(
                { count: 5, avoid: [] },
                { taste: { likedArtists: ['Sleep'], dislikedArtists: ['Nickelback'], dislikedTracks: ['"Photograph" by Nickelback'] } },
            ),
        );

        expect(system).toMatch(/LIKES these artists/);
        expect(system).toMatch(/Sleep/);
        expect(system).toMatch(/DISLIKES these artists/);
        expect(system).toMatch(/Photograph/);
    });

    it('tells the model the dislikes are enforced whatever it does', () => {
        // A model told a list is advisory spends picks testing it. It is not advisory: PickResolver
        // drops a disliked record whatever named it.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }, { taste: { dislikedArtists: ['Nickelback'] } }));

        expect(system).toMatch(/drops them anyway/);
    });

    it('words the liked records as something to search for rather than something to name', () => {
        // These are real, well-formed records that no tool returned, which is the NEVER_ECHO hazard
        // exactly. The grounding rule stands: only a search result may be named.
        const system = systemOf(setPrompt({ count: 5, avoid: [] }, { taste: { likedTracks: ['"Dopesmoker" by Sleep'] } }));

        expect(system).toMatch(/Search for them/);
    });

    it('says how many likes it did not show, so a long list does not read as a short one', () => {
        const many = Array.from({ length: 25 }, (_, index) => `Artist ${index}`);
        const system = systemOf(setPrompt({ count: 5, avoid: [] }, { taste: { likedArtists: many } }));

        expect(system).toMatch(/and 5 more/);
    });

    it('words what the operator plays elsewhere as less than a rating, and below the brief', () => {
        const system = systemOf(
            setPrompt(
                { count: 5, avoid: [] },
                {
                    taste: {
                        likedArtists: ['Sleep'],
                        dislikedArtists: ['Nickelback'],
                        recentArtists: ['Sleep'],
                        listeningArtists: ['Kyuss'],
                        listeningStyles: ['stoner rock'],
                    },
                },
            ),
        );

        expect(system).toMatch(/listening to these artists elsewhere\. Where they suit the brief[^\n]*\n- Kyuss/);
        expect(system).toMatch(/played these artists elsewhere in the last few days\. Where they suit the brief[^\n]*\n- Sleep/);
        expect(system.indexOf('in the last few days')).toBeLessThan(system.indexOf('listening to these artists'));
        expect(system).toMatch(/listening to these styles elsewhere[^\n]*\n- stoner rock/);
        expect(system.indexOf('LIKES')).toBeLessThan(system.indexOf('Kyuss'));
        expect(system.indexOf('Kyuss')).toBeLessThan(system.indexOf('DISLIKES'));
    });

    it('says nothing about taste when the operator has rated nothing', () => {
        expect(systemOf(setPrompt({ count: 5, avoid: [] }, { taste: {} }))).not.toMatch(/LIKES/);
        expect(systemOf(setPrompt({ count: 5, avoid: [] }))).not.toMatch(/DISLIKES/);
    });

    it('asks for the count it was given', () => {
        expect(userOf(setPrompt({ count: 12, avoid: [] }))).toMatch(/Choose 12 records/);
    });

    it('names the artists the rules will refuse, once each and capped', () => {
        const held = Array.from({ length: 15 }, (_, index) => `act ${index}`);
        const user = userOf(setPrompt({ count: 5, avoid: [], heldArtists: ['act 0', ...held] }));

        expect(user).toMatch(/choose someone else unless nothing else fits: act 0; act 1;/);
        expect(user).toContain('(and 3 more)');
    });

    it('says nothing about held artists when there are none', () => {
        expect(userOf(setPrompt({ count: 5, avoid: [], heldArtists: [] }))).not.toMatch(/choose someone else/);
        expect(userOf(setPrompt({ count: 5, avoid: [] }))).not.toMatch(/choose someone else/);
    });

    it('carries the operator’s brief in the turn about this refill', () => {
        // The user turn rather than the system one: the system turn is the standing job and this is
        // what tonight was asked for.
        const messages = setPrompt({ count: 5, avoid: [], brief: 'heavy metal hits' });

        expect(userOf(messages)).toMatch(/heavy metal hits/);
        expect(systemOf(messages)).not.toMatch(/heavy metal hits/);
    });

    it('sends one system turn whatever the refill is, briefed or not', () => {
        // What this replaces is the rule it used to pin: the system turn carried a persona's own
        // description of the station's music and had to WITHHOLD it whenever the operator had
        // briefed the broadcast, because a local model handed "ambient and nothing else" AND "heavy
        // metal hits" splits the difference. A persona no longer says what the station plays, so
        // there is nothing to weigh against a brief and nothing to withhold, and the standing job
        // stops changing shape with the particular refill.
        const settings = { station: 'Dead Air' };
        const briefed = setPrompt({ count: 5, avoid: [], brief: 'heavy metal hits' }, settings);
        const bare = setPrompt({ count: 5, avoid: [] }, settings);

        expect(systemOf(briefed)).toBe(systemOf(bare));
        expect(userOf(briefed)).toMatch(/heavy metal hits/);
        expect(systemOf(briefed)).not.toMatch(/heavy metal hits/);
    });

    it('states a period as numbers, and names the parameters that carry it', () => {
        // The whole reason a period is a field rather than words in the brief: the model is told
        // elsewhere never to write "80s" in a query, so the instruction has to say what to pass
        // instead or it is a rule with no action attached.
        const user = userOf(setPrompt({ count: 5, avoid: [], era: { from: 1970, to: 1979 } }));

        expect(user).toMatch(/between 1970 and 1979/);
        expect(user).toMatch(/yearFrom and yearTo/);
    });

    it('takes either end of a period alone, rather than leaving a sentence half-written', () => {
        expect(userOf(setPrompt({ count: 5, avoid: [], era: { from: 1990 } }))).toMatch(/in 1990 or later/);
        expect(userOf(setPrompt({ count: 5, avoid: [], era: { to: 1989 } }))).toMatch(/in 1989 or earlier/);
    });

    it('tells the model an undated record is still fine, so it agrees with the search', () => {
        // The station has decided an unknown year is eligible for any period, and the search behaves
        // that way. A prompt saying "only records from the seventies" would have the model drop the
        // undated rows it is handed, or announce that the library has nothing.
        expect(userOf(setPrompt({ count: 5, avoid: [], era: { from: 1970, to: 1979 } }))).toMatch(/no year at all is fine/);
    });

    it('sends a period beside a brief rather than instead of it', () => {
        // Unlike the persona `music` line this replaces, which had to be WITHHELD from a briefed
        // refill because two prose descriptions made a local model split the difference. A range and
        // a style are not competing claims: "power ballads, 1980 to 1989" is one instruction.
        const user = userOf(setPrompt({ count: 5, avoid: [], brief: 'power ballads', era: { from: 1980, to: 1989 } }));

        expect(user).toMatch(/power ballads/);
        expect(user).toMatch(/between 1980 and 1989/);
    });

    it('says nothing about a period the broadcast does not have', () => {
        expect(userOf(setPrompt({ count: 5, avoid: [] }))).not.toMatch(/yearFrom/);
        expect(userOf(setPrompt({ count: 5, avoid: [], era: {} }))).not.toMatch(/yearFrom/);
    });

    it('says nothing about a brief that is absent or blank', () => {
        expect(userOf(setPrompt({ count: 5, avoid: [] }))).not.toMatch(/operator has asked/i);
        expect(userOf(setPrompt({ count: 5, avoid: [], brief: '   ' }))).not.toMatch(/operator has asked/i);
    });

    it('states the do-not-echo rule beside the records it governs', () => {
        // The one hazard in this prompt: a real, well-formed record that no tool returned. A rule
        // fifteen lines above the thing it governs is a rule about something else.
        const user = userOf(setPrompt({ count: 5, avoid: ['"Windowlicker" by Aphex Twin'] }));

        expect(user).toContain(NEVER_ECHO);
        expect(user).toMatch(/Windowlicker/);
    });

    it('is worded about provenance rather than invention', () => {
        // "Never invent an id" is satisfied by echoing something real, which is the exact failure.
        expect(NEVER_ECHO).toMatch(/not suggestions/i);
        expect(NEVER_ECHO).not.toMatch(/invent/i);
    });

    it('says nothing about avoiding anything when there is nothing to avoid', () => {
        expect(userOf(setPrompt({ count: 5, avoid: [] }))).not.toMatch(/do NOT choose/);
    });

    it('caps how much of a long running order it shows, and says it capped it', () => {
        const avoid = Array.from({ length: 60 }, (_, index) => `"Song ${index}" by Artist ${index}`);

        const user = userOf(setPrompt({ count: 5, avoid }));

        expect(user).toMatch(/and 48 more already queued/);
        expect(user).not.toMatch(/Song 45/);
    });

    it('keeps the avoid list on one line, since it is a set to check against and not a list to work through', () => {
        // The same call `styleLines` makes one section up, made here for the same reason: every
        // entry is room the model then does not have to think in, and a bullet each reads as work
        // to do. Measured only as a correlation — four refills carrying fifteen bulleted entries
        // finished on `length` with no tool call, and the one with an empty list answered in full —
        // so this is a hypothesis the reasoning figures on the log line are there to settle.
        const user = userOf(setPrompt({ count: 5, avoid: ['"Windowlicker" by Aphex Twin', '"Rooster" by Alice In Chains'] }));

        expect(user).toContain('"Windowlicker" by Aphex Twin; "Rooster" by Alice In Chains');
        expect(user).not.toMatch(/^- /m);
    });

    it('warns the picker off records with no clean version, but only under the hard rule', () => {
        // Advice rather than a prohibition, and phrased as what will HAPPEN: the policy is enforced
        // in `PickResolver` whatever the model does, so the only thing this buys is picks not spent
        // on records that will be dropped. `search_catalog` reaches records `search_library` has
        // already excluded, which is why saying it at all is worth a line.
        expect(systemOf(setPrompt({ count: 5, avoid: [] }, { cleanOnly: true }))).toMatch(/clean version/i);
        expect(systemOf(setPrompt({ count: 5, avoid: [] }))).not.toMatch(/clean version/i);
    });

    it('tells the picker the per-artist cap, because it is arithmetic it can do for itself', () => {
        // Measured on a briefed refill that WORKED: the model named 22 records and spent twelve on
        // one artist, `capPerArtist` kept two, and ordinary rotation filled in for the ten it
        // dropped — a brief served correctly and then diluted. Nothing in the prompt had ever said
        // there was a cap; the adjacency rule was the only thing that sounded like it.
        const system = systemOf(setPrompt({ count: 24, avoid: [] }, { maxPerArtist: 2 }));

        expect(system).toMatch(/At most 2 records by any one artist will be used/);
        // Phrased as what will happen and pointed at the way out, like the clean rule above: a model
        // told only what it may not do spends the slot on nothing.
        expect(system).toMatch(/costs you a slot/);
        expect(system).toMatch(/similar_artists is how you find one/);
    });

    it('says nothing when there is no cap, because zero is how the rule spells "no cap"', () => {
        // A sentence saying at most 0 records may be used would be false in the most damaging
        // direction there is: the model would have nothing it could legally name.
        expect(systemOf(setPrompt({ count: 5, avoid: [] }, { maxPerArtist: 0 }))).not.toMatch(/by any one artist will be used/);
        expect(systemOf(setPrompt({ count: 5, avoid: [] }))).not.toMatch(/by any one artist will be used/);
    });

    it("tells the picker the show's mix flow limits, beside the cap, and nothing when there are none", () => {
        const rule = '- No more records (main genre black metal) this hour. Any you name are dropped and something else plays.';
        expect(systemOf(setPrompt({ count: 5, avoid: [] }, { mixRules: [rule] }))).toContain(rule);
        expect(systemOf(setPrompt({ count: 5, avoid: [] }, { mixRules: [] }))).not.toMatch(/main genre/);
    });

    it('says one RECORD rather than one records', () => {
        expect(systemOf(setPrompt({ count: 5, avoid: [] }, { maxPerArtist: 1 }))).toMatch(/At most 1 record by any one artist/);
    });

    it('says nothing about it for a mere preference, which is settled after the pick', () => {
        // A preference chooses between two COPIES of a work the model already named, long after this
        // prompt. There is nothing here for it to act on, so sending it would be spending context on
        // a rule that cannot change the answer.
        expect(systemOf(setPrompt({ count: 5, avoid: [] }, { cleanOnly: false }))).not.toMatch(/clean version/i);
    });
});

describe('readPicks', () => {
    it('reads a plain JSON array', () => {
        const answer = '[{"title": "Windowlicker", "artist": "Aphex Twin"}, {"title": "Xtal", "artist": "Aphex Twin"}]';

        expect(readPicks(answer, 10)).toEqual([
            { title: 'Windowlicker', artist: 'Aphex Twin' },
            { title: 'Xtal', artist: 'Aphex Twin' },
        ]);
    });

    it('reads an array a model wrapped in prose', () => {
        // A perfectly good array that JSON.parse will not touch, which is why the brackets are
        // located rather than the whole answer parsed.
        const answer = 'Here you go:\n[{"title": "A", "artist": "One"}]\nHope that works!';

        expect(readPicks(answer, 10)).toEqual([{ title: 'A', artist: 'One' }]);
    });

    it('reads an array a reasoning model thought out loud before', () => {
        const answer = '<think>I should search first, then pick.</think>[{"title": "A", "artist": "One"}]';

        expect(readPicks(answer, 10)).toEqual([{ title: 'A', artist: 'One' }]);
    });

    it('drops an entry missing a title or an artist rather than repairing it', () => {
        // A half-named record resolves to the wrong one or to nothing, and both are worse than a
        // shorter set that the floor will finish.
        const answer = '[{"title": "A"}, {"artist": "Two"}, {"title": "C", "artist": "Three"}, {"title": "  ", "artist": "Four"}]';

        expect(readPicks(answer, 10)).toEqual([{ title: 'C', artist: 'Three' }]);
    });

    it('trims what it keeps', () => {
        expect(readPicks('[{"title": "  A  ", "artist": " One "}]', 10)).toEqual([{ title: 'A', artist: 'One' }]);
    });

    it('falls back to a numbered list, which is what a local model actually sends', () => {
        const answer = '1. "Windowlicker" by Aphex Twin\n2. Teardrop by Massive Attack';

        expect(readPicks(answer, 10)).toEqual([
            { title: 'Windowlicker', artist: 'Aphex Twin' },
            { title: 'Teardrop', artist: 'Massive Attack' },
        ]);
    });

    it('reads a dashed list with either dash', () => {
        const answer = '- Windowlicker — Aphex Twin\n- Teardrop - Massive Attack';

        expect(readPicks(answer, 10)).toEqual([
            { title: 'Windowlicker', artist: 'Aphex Twin' },
            { title: 'Teardrop', artist: 'Massive Attack' },
        ]);
    });

    it('skips a list line it cannot split rather than guessing', () => {
        const answer = '1. "Windowlicker" by Aphex Twin\n2. something with no separator at all';

        expect(readPicks(answer, 10)).toEqual([{ title: 'Windowlicker', artist: 'Aphex Twin' }]);
    });

    it('never returns more than was asked for', () => {
        const answer = '[{"title": "A", "artist": "One"}, {"title": "B", "artist": "Two"}, {"title": "C", "artist": "Three"}]';

        expect(readPicks(answer, 2)).toHaveLength(2);
    });

    it('answers with nothing for an answer that holds no picks at all', () => {
        expect(readPicks('I could not find anything suitable.', 10)).toEqual([]);
        expect(readPicks('', 10)).toEqual([]);
    });

    it('keeps every complete record when the model ran out of room mid-array', () => {
        // The failure that cost a live run its whole answer. `JSON.parse` over the span from the
        // first bracket to the last cannot read a truncated array at all, so the parse threw, the
        // line reader got the raw JSON, and a real pick came out as
        // `Single Version","artist":"Louis Armstrong"}, — {"title":"A Kiss To Build A Dream On`.
        // Reading objects one at a time makes truncation cost the one record it interrupted.
        const answer =
            '[{"title": "A Kiss To Build A Dream On - Single Version", "artist": "Louis Armstrong"}, ' +
            '{"title": "Alone Together", "artist": "Kenny Dorham"}, ' +
            '{"title": "So What", "arti';

        expect(readPicks(answer, 10)).toEqual([
            { title: 'A Kiss To Build A Dream On - Single Version', artist: 'Louis Armstrong' },
            { title: 'Alone Together', artist: 'Kenny Dorham' },
        ]);
    });

    it('never hands JSON to the line reader, however little of it survived', () => {
        // The other half of the same bug: scraping JSON as prose does not fail, it invents records,
        // and each invention then costs a provider lookup.
        expect(readPicks('[{"title": "So What - Alt', 10)).toEqual([]);
    });

    it('reads a title containing a brace or an escaped quote', () => {
        // Why this scans rather than matching a regex: both are legal inside a JSON string and both
        // appear in real titles.
        const answer = '[{"title": "Say \\"Hello\\" {Reprise}", "artist": "One"}, {"title": "B", "artist": "Two"}]';

        expect(readPicks(answer, 10)).toEqual([
            { title: 'Say "Hello" {Reprise}', artist: 'One' },
            { title: 'B', artist: 'Two' },
        ]);
    });

    it('does not read an empty array as a reason to try the line reader', () => {
        // An array of nothing usable is the model saying nothing, not an invitation to scrape
        // whatever prose surrounds it.
        expect(readPicks('[]', 10)).toEqual([]);
    });

    it('reads a reason beside a record, tidied to one line, and keeps a record whose reason is broken', () => {
        const answer = '[{"title": "A", "artist": "One", "why": "  Opens\\nthe hour  "}, {"title": "B", "artist": "Two", "why": 4}]';

        expect(readPicks(answer, 10)).toEqual([
            { title: 'A', artist: 'One', pickedBecause: 'Opens the hour' },
            { title: 'B', artist: 'Two' },
        ]);
    });
});

describe('asking for reasons in the set prompt', () => {
    it('asks for a reason only when told to, and is unchanged when not', () => {
        expect(systemOf(setPrompt({ count: 5, avoid: [] }))).not.toContain('"why"');
        expect(systemOf(setPrompt({ count: 5, avoid: [] }, { reasons: true }))).toContain('{"title": "...", "artist": "...", "why": "..."}');
    });
});

describe('a genre steer in the set prompt', () => {
    it('asks for mostly the steered genres, and still allows the rest', () => {
        const user = setPrompt({ count: 10, avoid: [], lean: ['Soul', 'Funk'] }, {}).find(message => message.role === 'user')?.content ?? '';

        expect(user).toContain('leaning toward Soul, Funk');
        expect(user).toMatch(/still choose something else/);
    });

    it('says nothing about a lean when there is none', () => {
        const user = setPrompt({ count: 10, avoid: [] }, {}).find(message => message.role === 'user')?.content ?? '';

        expect(user).not.toContain('leaning toward');
    });
});

// Measured on the live station, 2026-10-11: a brief naming twenty-four acts was searched from the top
// three refills running, and the six acts at the end of it never once.
describe("the brief's own acts in the set prompt", () => {
    it('lists them in the order given, saying when each last aired, and says to search in that order', () => {
        const user = userOf(
            setPrompt({
                count: 5,
                avoid: [],
                brief: 'Thrash: Metallica, Kreator, Slayer',
                namedArtists: [{ name: 'Kreator' }, { name: 'Slayer', daysAgo: 3 }, { name: 'Metallica', daysAgo: 0 }],
            }),
        );

        expect(user).toContain('Kreator (not played lately); Slayer (played 3 days ago); Metallica (played today)');
        expect(user).toMatch(/in THIS order/);
    });

    it('says yesterday rather than one day ago', () => {
        expect(userOf(setPrompt({ count: 5, avoid: [], namedArtists: [{ name: 'Dio', daysAgo: 1 }] }))).toContain('Dio (played yesterday)');
    });

    it('says nothing when the brief names nobody', () => {
        expect(userOf(setPrompt({ count: 5, avoid: [], brief: 'loud', namedArtists: [] }))).not.toMatch(/brief names these artists/);
        expect(userOf(setPrompt({ count: 5, avoid: [], brief: 'loud' }))).not.toMatch(/brief names these artists/);
    });

    it("does not say the brief names the acts when the show's artist lists do", () => {
        const user = userOf(setPrompt({ count: 5, avoid: [], fromLists: true, namedArtists: [{ name: 'Kreator' }] }));
        expect(user).toContain('These are the artists this show is for, in the order the station wants them');
        expect(user).not.toMatch(/brief names these artists/);
    });
});

describe('setPrompt, for a refill leaning to an energy stage', () => {
    it("says the stretch's stage, what a search row's energy means, and that it is a preference", () => {
        const user = userOf(setPrompt({ count: 5, avoid: [], energy: 'low' }));

        expect(user).toContain('leans toward its calmer records');
        expect(user).toContain('"energy": low, medium or high against the rest of the station\'s library');
        expect(user).toContain('prefer energy low');
    });

    it('says nothing about energy for a show with no stage', () => {
        expect(userOf(setPrompt({ count: 5, avoid: [] }))).not.toMatch(/energy/i);
    });
});
