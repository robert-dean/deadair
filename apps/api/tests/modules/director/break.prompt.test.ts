// What the station asks a model for, and what it will accept back. Everything here is about the one
// failure mode a model has that a listener hears as the station lying: naming a record that is not
// playing, or framing a real fact as a cue for one it was never given.
//
// Pure functions, so the rules can be pinned without a model. What they cannot pin is whether a
// given model obeys them — that is what `llm.captureWrites` and the script history are for.

import { describe, expect, it } from 'vitest';
import type { SpeechCue, SpeechDelivery } from '@deadair/plugin-sdk';

import {
    breakPrompt,
    DEFAULT_MAX_WORDS,
    maxWordsFor,
    offeredDeliveries,
    overusedWords,
    TALK_BREAK_SHAPE,
    type PromptSettings,
} from '../../../src/modules/director/break.prompt.js';
import {
    liftDelivery,
    namedRecordIn,
    permittedYears,
    readAnswer,
    shownWithoutRecent,
    saidIn,
    swappedCreditIn,
    writeDecline,
    writeTrim,
    yearsIn,
} from '../../../src/modules/director/break.answer.guard.js';
import type { BreakWriteRequest } from '../../../src/modules/director/break.writer.js';
import { dayPart } from '../../../src/modules/director/clock.words.js';
import { NEWS_SHAPE } from '../../../src/modules/director/model.news.break.writer.js';
import { WELCOME_SHAPE } from '../../../src/modules/director/model.welcome.writer.js';
import { WEATHER_SHAPE } from '../../../src/modules/director/model.weather.break.writer.js';
import { ALMANAC_SHAPE } from '../../../src/modules/director/model.almanac.break.writer.js';
import { CHANGEOVER_SHAPE } from '../../../src/modules/director/model.changeover.writer.js';
import { DEDICATION_SHAPE } from '../../../src/modules/director/model.dedication.writer.js';
import { STORY_SHAPE } from '../../../src/modules/director/story.break.writer.js';
import type { SpokenWeather } from '../../../src/modules/weather/weather.words.js';
import { languageRule } from '../../../src/modules/shared/language.name.js';
import { homeNames } from '../../../src/modules/shared/station.home.js';
import {
    LATITUDE_INSTRUCTIONS,
    LATITUDE_LICENCE,
    LATITUDE_MAX_WORDS,
    TRIVIA_INSTRUCTIONS,
    TRIVIA_MAX_WORDS,
} from '../../../src/modules/personas/persona.sheet.js';

const previous = { title: 'Solid Air', artist: 'John Martyn' };
const next = { title: 'Pink Moon', artist: 'Nick Drake' };

/**
 * The talk break's shape, since these cases are about the rules EVERY kind owes rather than about
 * what makes one kind different. A shape is named explicitly here for the same reason there is no
 * default in `breakPrompt` itself: a kind that forgot to bring one would silently be written as an
 * ordinary link between two records.
 */
const prompt = (request: BreakWriteRequest, settings: PromptSettings = {}) => breakPrompt(request, settings, TALK_BREAK_SHAPE);

const system = (messages: ReturnType<typeof prompt>) => messages.find(message => message.role === 'system')?.content ?? '';
const user = (messages: ReturnType<typeof prompt>) => messages.find(message => message.role === 'user')?.content ?? '';

describe('what a record is about, and its words', () => {
    const lyrics = ['Pink, pink, pink, pink moon', 'Saw it written and I saw it say', 'Pink moon is on its way'];

    it('shows the subject in the station’s own words, and asks for no quoting', () => {
        const words = user(prompt({ kind: 'talkbreak', previous, next: { ...next, about: 'Night falling on everyone alike.' } }));

        expect(words).toContain('- What it is about: Night falling on everyone alike.');
        expect(words).toContain('Never quote the words of a song');
    });

    it('says nothing about quoting when no subject was shown', () => {
        expect(user(prompt({ kind: 'talkbreak', previous, next }))).not.toContain('Never quote the words');
    });

    it('refuses a script that reads six words of a lyric aloud, in both readers', () => {
        const script = 'Nick Drake now: saw it written and I saw it say, here is Pink Moon.';

        expect(readAnswer(script, { lyrics })).toBeUndefined();
        expect(writeDecline(script, { lyrics })?.fault).toBe('quoted-lyric');
    });

    it('never puts the quoted words in the reason it stores', () => {
        const declined = writeDecline('Saw it written and I saw it say, that was Nick Drake.', { lyrics });

        expect(declined?.reason).not.toContain('saw it');
        expect(declined?.reason).not.toContain('Saw it');
    });

    it('lets a script name the record, whose title is a short line of its lyric', () => {
        expect(readAnswer('That was Pink Moon by Nick Drake, and here is something warmer.', { lyrics })).toBeDefined();
    });

    it('asks nothing when it was given no lyric', () => {
        expect(readAnswer('Saw it written and I saw it say, that was Nick Drake.', {})).toBeDefined();
    });

    describe('a title longer than the run, sung inside its own chorus', () => {
        const record = { title: 'Leave the Light On for Me Tonight', artist: 'The Harbour Lamps' };
        const chorus = ['Oh, leave the light on for me tonight, my darling', 'The river keeps on running past the door'];

        it('lets a script name it', () => {
            const script = 'That was Leave the Light On for Me Tonight by The Harbour Lamps, and here is something slower.';

            expect(readAnswer(script, { lyrics: chorus, names: [record] })).toBeDefined();
            expect(writeDecline(script, { lyrics: chorus, names: [record] })).toBeUndefined();
        });

        it('still refuses a script that carries on into the lyric past the title', () => {
            const script = 'Leave the Light On for Me Tonight, and the river keeps on running past the door. The Harbour Lamps.';

            expect(writeDecline(script, { lyrics: chorus, names: [record] })?.fault).toBe('quoted-lyric');
        });
    });
});

describe('the intro of the record coming up', () => {
    it('offers a word budget for talking over it, as an offer rather than a ceiling', () => {
        const words = user(prompt({ kind: 'talkbreak', previous, next, talkUp: { runwayMs: 15_400, words: 33 } }));

        expect(words).toContain('has an instrumental intro before the singing starts');
        expect(words).toContain('33 words or fewer');
        expect(words).toContain('which is fine too');
    });

    // A figure in seconds was read out on air ("Five seconds left!"), so the offer carries words alone.
    it('gives the writer no length in seconds to read out, and says the timing is not to be mentioned', () => {
        const words = user(prompt({ kind: 'talkbreak', previous, next, talkUp: { runwayMs: 15_400, words: 33 } }));

        expect(words).not.toMatch(/\b15 seconds\b/);
        expect(words).toContain('never mention how long an intro or an ending runs');
    });

    it('says nothing about an intro when it has not been told one', () => {
        expect(user(prompt({ kind: 'talkbreak', previous, next }))).not.toContain('instrumental intro');
    });

    it('leaves the ceiling where it was', () => {
        const told = system(prompt({ kind: 'talkbreak', previous, next, talkUp: { runwayMs: 15_000, words: 12 } }));
        expect(told).toContain(`Keep it under ${system(prompt({ kind: 'talkbreak', previous, next })).match(/Keep it under (\d+)/)![1]} words`);
    });
});

describe('the end of the record just finished', () => {
    it('offers a word budget for talking over it, as an offer rather than a ceiling', () => {
        const words = user(prompt({ kind: 'talkbreak', previous, next, talkOut: { tailMs: 10_400, words: 20 } }));

        expect(words).toContain('runs on after its last sung line');
        expect(words).toContain('20 words or fewer');
        expect(words).toContain('said after the record ends, which is fine too');
    });

    // "Nine seconds of that Judas Priest track is tailing off" opened a break written to this offer.
    it('gives the writer no length in seconds to read out, and says the timing is not to be mentioned', () => {
        const words = user(prompt({ kind: 'talkbreak', previous, next, talkOut: { tailMs: 10_400, words: 20 } }));

        expect(words).not.toMatch(/\b10 seconds\b/);
        expect(words).toContain('never mention how long an intro or an ending runs');
    });

    it('says nothing about an ending when it has not been told one', () => {
        expect(user(prompt({ kind: 'talkbreak', previous, next }))).not.toContain('after its last sung line');
    });
});

describe('breakPrompt', () => {
    it('is a system turn and a user turn, in that order', () => {
        const messages = prompt({ kind: 'talkbreak', previous });

        expect(messages.map(message => message.role)).toEqual(['system', 'user']);
    });

    it('bans naming any record it was not given, and asks for certainty separately', () => {
        // Two rules rather than one, because they fail independently: inventing a credit and
        // mis-cueing a real record are different mistakes and a single instruction gets neither.
        const rules = system(prompt({ kind: 'talkbreak', previous, next }));

        expect(rules).toMatch(/never name, cue, or allude to any other song/i);
        expect(rules).toMatch(/not certain/i);
    });

    it('shows the model a title as it is read, not as it is filed', () => {
        // A model shown the catalogue entry reads it out: an audition aired "Glycerine by Bush, 2014
        // remaster" beside a floor that said the clean title.
        const glycerine = { title: 'Glycerine - 2014 Remastered', artist: 'Bush', album: 'Sixteen Stone (Remastered)', year: 1994 };
        const messages = prompt({ kind: 'talkbreak', previous: glycerine, next: { title: 'Tornado Of Souls - 2004 Remix', artist: 'Megadeth' } });
        const shown = `${system(messages)}\n${user(messages)}`;

        expect(shown).toContain('- Title: Glycerine\n');
        expect(shown).toContain('- Title: Tornado Of Souls\n');
        expect(shown).not.toMatch(/remaster|remix/i);
    });

    it('asks for one point, and says what the words that buys are for', () => {
        // Both halves, because asking for less was only half a rule: every other instruction in this
        // prompt points downwards, and the captured breaks came in at half the ceiling with nothing
        // telling the model what the other half was for.
        const rules = system(prompt({ kind: 'talkbreak', previous, next }));

        expect(rules).toMatch(/Make one point/);
        expect(rules).toMatch(/yours to spend on saying it like yourself/);
    });

    // The delivery control every engine has, and still where most of a reading comes from: the marks
    // shape each sentence. A reading of the whole break can also be asked for, and a reaction at a
    // moment in one, but only some engines perform either. See the blocks below.
    describe('punctuating for the delivery', () => {
        it('asks for it, and names what each mark does', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous, next }));

            expect(rules).toMatch(/Punctuate for the delivery/i);
            expect(rules).toMatch(/question mark lifts the line/i);
        });

        // Both are refusals rather than preferences, and both are about code that already exists:
        // `sayInitialisms` spells out its list case-sensitively, and `tidyAnswer` strips a `*...*` as
        // a stage direction before the script is ever stored.
        //
        // It said "asterisks and brackets" until four bracketed spellings gained an engine behind
        // them. The narrowing is deliberate and the reaction rule carries the exception, so the two
        // sentences are true together — see the reaction cases below.
        it('rules out the two things a model reaches for instead', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous, next }));

            expect(rules).toMatch(/Capitals do not sound like anything/i);
            expect(rules).toMatch(/asterisks are stripped before the voice sees them/i);
        });

        // Shared rather than on a shape, which is the claim worth pinning: a bulletin is read aloud
        // by the same engine as a link, so the one kind whose shape overrides the most still owes it.
        it('is owed by every kind, including the bulletin and the welcome', () => {
            for (const shape of [TALK_BREAK_SHAPE, NEWS_SHAPE, WELCOME_SHAPE]) {
                const rules = system(breakPrompt({ kind: 'talkbreak', previous, next }, {}, shape));

                expect(rules, `${shape.job} was not asked to punctuate`).toMatch(/Punctuate for the delivery/i);
            }
        });
    });

    // How the whole break is read. The same two vetoes as a reaction, the shape's and the engine's,
    // and a rule that says where the mark goes, because the start is the only place it counts.
    describe('choosing how the whole break is read', () => {
        const both: SpeechDelivery[] = ['hushed', 'frantic'];

        it('offers the readings the engine performs, and says they go first', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous, next }, { deliveries: both }));

            expect(rules).toMatch(/\[hushed\] or \[frantic\]/);
            expect(rules).toMatch(/very first thing, before any words/i);
            expect(rules).toMatch(/Most breaks want neither/i);
        });

        it('names only what was offered', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous, next }, { deliveries: ['hushed'] }));

            expect(rules).toMatch(/\[hushed\]/);
            expect(rules).not.toMatch(/\[frantic\]/);
        });

        it('says nothing at all for an engine that performs none, which is the prompt as it always was', () => {
            const plain = system(prompt({ kind: 'talkbreak', previous, next }));

            expect(plain).not.toMatch(/how the whole break is read/i);
            expect(system(prompt({ kind: 'talkbreak', previous, next }, { deliveries: [] }))).toBe(plain);
        });

        it('is refused by a bulletin and a welcome however capable the engine is', () => {
            // A newsreader who reads a story hushed has editorialised it.
            const news = system(breakPrompt({ kind: 'news', stories: [{ headline: 'Bridge reopens.' }] }, { deliveries: both }, NEWS_SHAPE));
            const welcome = system(breakPrompt({ kind: 'welcome' }, { deliveries: both }, WELCOME_SHAPE));

            expect(news).not.toMatch(/\[hushed\]/);
            expect(welcome).not.toMatch(/\[hushed\]/);
            expect(offeredDeliveries({ deliveries: both }, NEWS_SHAPE)).toEqual([]);
        });
    });

    // Something the presenter DOES rather than says. Called reactions here because `AnswerGuard.cues`
    // already means the records either side of a break, which is what a radio presenter means by the
    // word.
    describe('the one thing that is not words', () => {
        const laughs: SpeechCue[] = ['laugh', 'sigh'];

        it('offers what the engine can perform, written the way it has to be written', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous, next }, { reactions: laughs }));

            expect(rules).toMatch(/\[laugh\], \[sigh\]/);
            expect(rules).toMatch(/square brackets/i);
        });

        it('asks for at most one, and says most breaks want none', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous, next }, { reactions: laughs }));

            expect(rules).toMatch(/At most one in a break/i);
            expect(rules).toMatch(/most breaks want none/i);
        });

        // A rule about a facility the model was never given is a line of prompt spent on nothing, and
        // the same reason a break with no stories says nothing about stories.
        it('says nothing at all when the engine can perform nothing', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous, next }));

            expect(rules).not.toMatch(/square brackets/i);
        });

        // The SHAPE has the veto and the engine only offers, which is `allowsLatitude`'s asymmetry
        // exactly. A newsreader who sighs over a story has editorialised it.
        it('is refused by a bulletin however capable the engine is', () => {
            const rules = system(breakPrompt({ kind: 'news', stories: [{ headline: 'Bridge reopens.' }] }, { reactions: laughs }, NEWS_SHAPE));

            expect(rules).not.toMatch(/square brackets/i);
        });

        it('is refused by a welcome too', () => {
            const rules = system(breakPrompt({ kind: 'welcome' }, { reactions: laughs }, WELCOME_SHAPE));

            expect(rules).not.toMatch(/square brackets/i);
        });

        // The punctuation rule shipped before any of this said brackets were stripped, which stopped
        // being true for exactly four spellings. A prompt that contradicts itself is worse than
        // either rule alone.
        it('offers the rack beside it, since the two are the same kind of instruction', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous, next }, { reactions: laughs, pads: ['airhorn', 'rimshot'] }));

            // Named exactly as a script has to write them: `padCue` is the only spelling `padsIn`
            // will find, so a model shown "air horn" and answering "(air horn)" has hit nothing.
            expect(rules).toMatch(/\[sfx:airhorn\], \[sfx:rimshot\]/);
            // The failure this closes is a model NARRATING the pad, which reads as somebody
            // describing their own soundboard out loud.
            expect(rules).toMatch(/do not describe it or say its name as words/i);
        });

        it('says beside a sound where it may go and when, and asks the model to keep to it', () => {
            const padUse = {
                guitarriff: { placements: ['middle' as const] },
                rimshot: { placements: ['start' as const, 'middle' as const, 'end' as const], cue: 'right after a punchline' },
            };
            const rules = system(
                prompt({ kind: 'talkbreak', previous, next }, { reactions: laughs, pads: ['honk', 'guitarriff', 'rimshot'], padUse }),
            );

            expect(rules).toContain('[sfx:honk], [sfx:guitarriff] (only between two of your words), [sfx:rimshot] (right after a punchline)');
            expect(rules).toMatch(/keep to it: a sound put anywhere else is not played/);
        });

        it('asks nothing new of a rack nobody has given notes', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous, next }, { reactions: laughs, pads: ['airhorn'] }));

            expect(rules).not.toMatch(/note in brackets/);
        });

        it('says nothing about a soundboard to a character with no rack', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous, next }, { reactions: laughs }));

            expect(rules).not.toMatch(/soundboard/i);
        });

        // Two separate flags rather than one "may perform": a cue is the presenter being a person
        // and a pad is the station's own noise. A bulletin refuses both, and a newsreader who hits
        // an air horn after a story has done something worse than sigh over it.
        it('is refused a rack by a bulletin, whatever the character has to hand', () => {
            const withPads = { reactions: laughs, pads: ['airhorn'] };
            const rules = system(breakPrompt({ kind: 'news', stories: [{ headline: 'Bridge reopens.' }] }, withPads, NEWS_SHAPE));

            expect(rules).not.toMatch(/soundboard/i);
        });

        // The subject a character has on its mind, which is offered by the caller and permitted by
        // the shape — the same division the rack above runs on.
        it('tells a talk break what the character has been chewing over', () => {
            const persona = { style: 'an overnight conspiracy host', quirks: [{ text: 'Never about a real person' }] };
            const rules = system(prompt({ kind: 'talkbreak', previous, next }, { persona, preoccupation: 'the pressing plant' }));

            expect(rules).toContain('the pressing plant');
        });

        // `showsFacts`' argument one source further out: a bulletin handed a standing subject of the
        // presenter's will work it into the news, and a subject that is not even trying to be true
        // today is worse in that voice than a discography note is.
        it('is refused one by a bulletin, whatever the character has on its mind', () => {
            const persona = { style: 'an overnight conspiracy host' };
            const withSubject = { persona, preoccupation: 'the pressing plant' };
            const rules = system(breakPrompt({ kind: 'news', stories: [{ headline: 'Bridge reopens.' }] }, withSubject, NEWS_SHAPE));

            expect(rules).not.toContain('the pressing plant');
        });

        // A quirk with a cadence on the preoccupation's terms: drawn by the caller, heard only where
        // the shape allows it, and nowhere at all on a break it did not come up for.
        it('tells a talk break the now-and-then quirk that came up', () => {
            const persona = { style: 'a ghost', quirks: [{ text: 'Yell for Sharon', cadence: 'rarely' as const }] };
            const rules = system(prompt({ kind: 'talkbreak', previous, next }, { persona, occasionalQuirk: 'Yell for Sharon' }));

            expect(rules).toContain('this break is one of those times, so do it once: Yell for Sharon.');
        });

        it('keeps a now-and-then quirk out of a bulletin, and out of a talk break it did not come up for', () => {
            const persona = { style: 'a ghost', quirks: [{ text: 'Yell for Sharon', cadence: 'rarely' as const }] };
            const bulletin = system(
                breakPrompt(
                    { kind: 'news', stories: [{ headline: 'Bridge reopens.' }] },
                    { persona, occasionalQuirk: 'Yell for Sharon' },
                    NEWS_SHAPE,
                ),
            );
            const ordinary = system(prompt({ kind: 'talkbreak', previous, next }, { persona }));

            expect(bulletin).not.toContain('Sharon');
            expect(ordinary).not.toContain('Sharon');
        });

        it('says nothing about one for a character with nothing on its mind', () => {
            const persona = { style: 'an overnight conspiracy host', quirks: [{ text: 'Never about a real person' }] };
            const rules = system(prompt({ kind: 'talkbreak', previous, next }, { persona }));

            expect(rules).not.toMatch(/on your mind/i);
        });

        it('does not still tell the model its brackets will be stripped', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous, next }, { reactions: laughs }));

            expect(rules).toMatch(/asterisks are stripped before the voice sees them/i);
            expect(rules).not.toMatch(/asterisks and brackets are stripped/i);
        });
    });

    it('shows the model both records it was given', () => {
        const said = user(prompt({ kind: 'talkbreak', previous, next }));

        expect(said).toContain('Solid Air');
        expect(said).toContain('John Martyn');
        expect(said).toContain('Pink Moon');
        expect(said).toContain('Nick Drake');
    });

    it('says outright that there is no next record when there is not', () => {
        // A model handed one record will reach for a second. The caller withheld the next one
        // because it could not be trusted, and silence about that is not the same as saying so.
        const said = user(prompt({ kind: 'talkbreak', previous }));

        expect(said).toMatch(/do not say what is coming up/i);
        expect(said).not.toContain('Pink Moon');
    });

    it('does not claim there is no next record when there is one', () => {
        const said = user(prompt({ kind: 'talkbreak', previous, next }));

        expect(said).not.toMatch(/do not say what is coming up/i);
    });

    it('names the station as the one the presenter is on, never as somebody to sign off to', () => {
        // The last line before the ask, which used to be the bare name and so was the nearest thing
        // to hand for a closing line: "Stay wired, Deadair."
        const said = user(prompt({ kind: 'talkbreak', previous }, { station: 'Deadair' }));

        expect(said).toContain('The station is called Deadair. You may say so, but you do not have to every time.');
        expect(said).toMatch(/never say a line to it by name/i);
        expect(said.trimEnd().endsWith('Write the link now.')).toBe(true);
    });

    it('says nothing about the station when it has no name', () => {
        expect(user(prompt({ kind: 'talkbreak', previous }))).not.toMatch(/never say a line to it/i);
    });

    it('gives the model something true to do when it has no records at all', () => {
        const said = user(prompt({ kind: 'talkbreak', station: 'Deadair' }));

        expect(said).toMatch(/not been given a record/i);
        expect(said).toMatch(/identifies the station and nothing more/i);
    });

    it('forbids a record from an earlier break when it was given none of its own', () => {
        // The observed failure and the reason this rule is keyed on the records rather than on the
        // prompt being otherwise empty: shown no record and a list of recent scripts, a model takes
        // the list as material. A welcome went out in front of one record talking about another,
        // lifted from the break above it.
        const said = user(prompt({ kind: 'talkbreak', recent: ['Agent Orange has a track about an AC-47.'] }));

        expect(said).toMatch(/not one that appears in anything you said earlier/i);
    });

    it('still says so when a shape opened the turn with something of its own', () => {
        // The bug itself: this used to be keyed on `parts` being empty, so any shape carrying an
        // `opening` — which is every welcome — silently skipped the one rule holding it to the
        // records it was actually given.
        const withOpening = breakPrompt({ kind: 'welcome' }, {}, { ...TALK_BREAK_SHAPE, opening: () => 'Somebody has just tuned in.' });

        expect(user(withOpening)).toMatch(/not been given a record/i);
    });

    it('does not tell a bulletin to say nothing but the station name', () => {
        // A bulletin has no records either and has stories to read: the identify-the-station half
        // would be telling it not to do its job.
        const said = user(prompt({ kind: 'news', stories: [{ headline: 'A thing happened' }] }));

        expect(said).toMatch(/not been given a record/i);
        expect(said).not.toMatch(/identifies the station and nothing more/i);
    });

    it('asks a bulletin to say who is reading it, only when the reader has a name', () => {
        // "This is Walter, here's the news." The role sentence gave the name and bulletins still went
        // out anonymous; asked of a reader with no name, a model would invent one.
        const bulletin = { kind: 'news', stories: [{ headline: 'Bridge reopens.' }] };

        expect(user(breakPrompt(bulletin, { dj: 'Walter' }, NEWS_SHAPE))).toMatch(/say who you are, by name/i);
        expect(user(breakPrompt(bulletin, {}, NEWS_SHAPE))).not.toMatch(/say who you are/i);
        expect(user(breakPrompt(bulletin, { dj: '  ' }, NEWS_SHAPE))).not.toMatch(/say who you are/i);
    });

    // A bulletin with a segment behind it rather than a record is shown no record and told not to
    // name one. Its rules also asked it to "hand back to the record coming up", and the only records
    // left in that prompt were in the earlier breaks it was shown.
    it('never asks a bulletin for a record coming up that it was not shown', () => {
        const bulletin = { kind: 'news', stories: [{ headline: 'Bridge reopens.' }], recent: ['Und jetzt: ABBA mit Gimme! Gimme! Gimme!'] };
        const messages = breakPrompt(bulletin, { language: 'de' }, NEWS_SHAPE);

        expect(system(messages)).not.toMatch(/record coming up/i);
        expect(user(messages)).not.toMatch(/record coming up/i);
        expect(user(messages)).toMatch(/You have not been given a record/);
    });

    it('passes the recent scripts through as an avoid-list', () => {
        const said = user(prompt({ kind: 'talkbreak', previous, recent: ['That was Solid Air.'] }));

        expect(said).toContain('That was Solid Air.');
        expect(said).toMatch(/do not reuse/i);
    });

    // "Do not reuse their opening" sat over the list above for as long as the list existed, and nine
    // consecutive breaks opened with the same word anyway. Naming them is the same move the spent
    // signatures make one block down, and the reason that one lands.
    describe('the openings the station has just used', () => {
        it('names them and asks for a different run-up', () => {
            const said = user(
                prompt({
                    kind: 'talkbreak',
                    previous,
                    recent: ['Yikes! Solid Air just landed.', 'Deadair’s next spin is Pink Moon.'],
                }),
            );

            expect(said).toContain('"Yikes"');
            expect(said).toContain('"Deadair’s next spin is"');
            expect(said).toMatch(/start this one somewhere else/i);
        });

        it('counts one habit once, however it was punctuated', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, recent: ['Yikes! One.', 'yikes, two.', 'Yikes — three.'] }));

            expect(said.match(/"Yikes"/g)).toHaveLength(1);
        });

        it('says nothing when there is nothing behind the station', () => {
            expect(user(prompt({ kind: 'talkbreak', previous }))).not.toMatch(/start this one somewhere else/i);
        });
    });

    // The opening rule one scale larger. Fixing the openings moved the repetition into the middle of
    // the sentence rather than removing it: over thirty-nine consecutive breaks under one persona,
    // every break opened differently and "groove" appeared in 26 of them, "friend" in 35, "signal"
    // in 17. The markers are not exempt, because the marker check is what rewards saying them.
    describe('the words the station has worn out', () => {
        const worn = [
            'Tonight the groove lands. Friend, a cue rises.',
            'Listen, friend. The groove cuts deep, and a signal hums under it.',
            'Friend, the groove of that record hides a quiet signal.',
            'That groove marks the same pressing, friend.',
        ];

        it('names a word the presenter has said in nearly every recent break', () => {
            expect(overusedWords(worn)).toContain('groove');
            expect(overusedWords(worn)).toContain('friend');
        });

        it('leaves a word that turned up once', () => {
            expect(overusedWords(worn)).not.toContain('pressing');
        });

        it('counts scripts rather than uses, so one repetitive sentence is not a habit', () => {
            // Four uses in one break is a rhythm problem inside that break. A habit is the same word
            // turning up again the next time, which is the only version a listener hears.
            const once = ['Groove, groove, groove and more groove.', 'That one still holds up.', 'A quiet record, quietly played.'];

            expect(overusedWords(once)).not.toContain('groove');
        });

        // Frank's talk breaks on 2026-11-07, trimmed. "Dig this" handed over in most of them and
        // "real gone" closed most of them, and neither was ever named: "dig" is under the word floor
        // and "this" is grammar.
        const frank = [
            "That Bird was blowin' real gone on that alto sax, daddy-o. Dig this Ella Fitzgerald, gate.",
            "That Basie groove was something special, gate. Dig this Blue Monk by Thelonious Monk, Jackson. It's got a heavy truth to it, real gone.",
            "Glenn Miller had the joint jumpin'. Dig this Moanin' by Art Blakey, where the skins are real gone.",
            "Clear skies in Atlanta. Dig this, cat, Charlie Parker blowin' A Night In Tunisia. The horn is real gone.",
        ];

        it('names a worn phrase built from short words, which the word count cannot see', () => {
            const named = overusedWords(frank);

            expect(named).toContain('dig this');
            expect(named).toContain('real gone');
        });

        it('names a phrase whole and does not name its words again beside it', () => {
            const named = overusedWords(frank);

            expect(named).not.toContain('real');
            expect(named).not.toContain('gone');
            // "it's real" would share a word with "real gone", and the more worn of the two is the habit.
            expect(named).not.toContain("it's real");
        });

        it('does not call two words of grammar side by side a phrase', () => {
            const plain = ['That was a fine record.', 'That was another fine one.', 'That was the last of them.'];

            expect(overusedWords(plain)).not.toContain('that was');
        });

        it('says nothing at all from too few breaks to see a habit in', () => {
            // Below three, every content word trivially clears the share and the station would open
            // every second break complaining about a word it had said once.
            expect(overusedWords(['The groove lands.', 'The groove lands again.'])).toEqual([]);
            expect(overusedWords(undefined)).toEqual([]);
        });

        it('leaves the grammar alone, since a sentence needs it', () => {
            const plain = ['That was a fine record.', 'That was another fine one.', 'That was the last of them.'];

            expect(overusedWords(plain)).not.toContain('that');
            expect(overusedWords(plain)).not.toContain('was');
        });

        it('asks rather than forbids, because the sheet genuinely wants its own vocabulary', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, next, recent: worn }));

            expect(said).toMatch(/you have leaned on/i);
            expect(said).toMatch(/reach past them this time/i);
            // And it is not phrased as a ban, which would refuse the character for being itself.
            expect(said).not.toMatch(/do not say "groove"/i);
        });

        it('says none of it for a station with nothing behind it', () => {
            expect(user(prompt({ kind: 'talkbreak', previous, next }))).not.toMatch(/you have leaned on/i);
        });

        // A habit belongs to whoever has it. On a show with co-hosts the station's list is mostly the
        // other presenter's banter, and Garth's "basement" (26 of his 99 talk breaks) was never named.
        it("reads the presenter's own breaks when it has them, rather than whoever spoke last", () => {
            const station = ['Party on, the record rules.', 'This is Deadair.', 'Excellent, here comes the guitar.'];
            const said = user(prompt({ kind: 'talkbreak', previous, next, recent: station, own: worn }));

            expect(said).toContain('"groove"');
            expect(said).toContain('"friend"');
        });

        it('judges the habit on the station list when the presenter has said nothing lately', () => {
            expect(user(prompt({ kind: 'talkbreak', previous, next, recent: worn }))).toContain('"groove"');
        });

        // Measured on 2026-11-07: two of Frank's own breaks behind him named nothing, and the station's
        // list (four of his breaks, "real gone" in all four) was never read.
        it("falls back to the station list when the presenter's own is too short to judge", () => {
            const said = user(prompt({ kind: 'talkbreak', previous, next, recent: worn, own: worn.slice(0, 2) }));

            expect(said).toContain('"groove"');
        });

        it('names a habit from the presenter alone, with nothing else behind the station', () => {
            expect(user(prompt({ kind: 'talkbreak', previous, next, own: worn }))).toMatch(/you have leaned on/i);
        });
    });

    // Measured on 2026-10-01: a bulletin about an execution and a dismissed prosecution ended
    // "Whatever. Life is pain." Both were things the sheet had invited. See `BreakPromptShape.voice`.
    describe('a bulletin, which carries the character as a lean', () => {
        const persona = {
            style: 'an emo kid',
            dictionMarkers: ['whatever', 'the void'],
            catchphrases: ['Life is pain'],
            diction: ['Flat, short sentences'],
        };
        const bulletin = (recent?: string[]) =>
            breakPrompt(
                { kind: 'news', stories: [{ headline: 'Bridge reopens.' }], ...(recent === undefined ? {} : { recent }) },
                { persona },
                NEWS_SHAPE,
            );

        it('still sends the sheet, so it sounds like the presenter', () => {
            const rules = system(bulletin());
            expect(rules).toContain('You are an emo kid');
            expect(rules).toContain('Flat, short sentences');
        });

        it('offers no signature phrases', () => {
            expect(system(bulletin())).not.toContain('Life is pain');
            expect(system(bulletin())).not.toMatch(/signature phrases/i);
        });

        it("allows the character's words rather than asking for them", () => {
            const rules = system(bulletin());
            expect(rules).toContain('whatever, the void');
            expect(rules).not.toMatch(/work at least/i);
        });

        it('sends no closing reminder to say every sentence in character', () => {
            expect(system(bulletin())).not.toContain('Write every sentence in your own speech');
            // The same sheet on a talk break does get it, so the check above is not vacuous.
            expect(system(prompt({ kind: 'talkbreak', previous }, { persona }))).toContain('Write every sentence in your own speech');
        });

        it('still says a spent signature is spent, without inviting a new sign-off', () => {
            const said = user(bulletin(['Life is pain.']));
            expect(said).toContain('You have already said "Life is pain" recently');
            expect(said).not.toMatch(/make up a new one/i);
        });

        it('keeps a claim with whoever the story says made it', () => {
            expect(user(bulletin())).toMatch(/keep it theirs: say that they said it/i);
        });

        it('leaves a talk break carrying the whole character', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous }, { persona }));
            expect(rules).toContain('"Life is pain"');
            expect(rules).toMatch(/work at least 1 of them/i);
        });
    });

    describe('a signature the station has already used', () => {
        const persona = { style: 'a pirate', catchphrases: ['Arrr, and there it goes', 'Make of that what you will'] };

        // The half of "at most one, and not every time" that had nothing behind it. It is in the
        // user turn because which signatures are spent is a fact about tonight, where the sheet is
        // who the station is — and `readAnswer` refuses a script that ignores it.
        it('names the spent one and asks for a new line rather than only forbidding the old', () => {
            const recent = ['Aye. Arrr, and there it goes.'];
            const said = user(prompt({ kind: 'talkbreak', previous, recent }, { persona }));

            expect(said).toContain('You have already said "Arrr, and there it goes" recently');
            expect(said).toMatch(/make up a new one of your own/i);
            // The one it has NOT spent stays available, and is not named here as though it were.
            expect(said).not.toContain('You have already said "Make of that what you will"');
        });

        it("asks for the new line not to be built on the station's name", () => {
            // "Party on, Garth!" spent, with Garth not in the room and the station's name in the
            // prompt: an invitation with nothing else said answered "Party on, Deadair!".
            const said = user(prompt({ kind: 'talkbreak', previous, recent: ['Aye. Arrr, and there it goes.'] }, { persona, station: 'Deadair' }));

            expect(said).toMatch(/make up a new one of your own in the same voice, and do not build it on the station's name/i);
        });

        // A signature the presenter said in their own last hour is spent as surely as one the station
        // list still holds, which is what the banter was flushing out of it.
        it('counts one the presenter said in their own last hour', () => {
            const said = user(
                prompt({ kind: 'talkbreak', previous, recent: ['This is Deadair.'], own: ['Aye. Arrr, and there it goes.'] }, { persona }),
            );

            expect(said).toContain('You have already said "Arrr, and there it goes" recently');
        });

        it('says nothing about signatures the station has not used, because that is a rule about nothing', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, recent: ['That was Solid Air.'] }, { persona }));

            expect(said).not.toMatch(/already said/i);
        });
    });

    // The room for a character is not at the end of the break, it is in what the break does not
    // have to say. Measured on this station: only 2 of 137 answers reached the word ceiling and the
    // median came in at 28, so the ceiling was never what bounded a break — what it spent those 28
    // words on was, and it spent them on both titles, both artists and a note read out.
    describe('leaving the character somewhere to live', () => {
        it('asks for one point rather than everything it was shown', () => {
            expect(system(prompt({ kind: 'talkbreak', previous, next }))).toMatch(/make one point/i);
        });

        // On the shape rather than in the shared list, because it is true of a link between two
        // records and false of a bulletin: a news writer reading "make one point" has been handed a
        // licence to drop two of its three stories.
        it('keeps a kind’s own rule off the kinds that do not owe it', () => {
            const bulletin = { job: 'You read the news.', showsPrevious: false };

            expect(system(breakPrompt({ kind: 'news', next }, {}, bulletin))).not.toMatch(/make one point/i);
        });

        // The other half of the same doctrine, pointed at the shape of the break rather than its
        // length. Measured over 45 captured breaks: almost every one was "X by Y drops next" with a
        // fact bolted on, which is the most correct thing a model can write when every instruction
        // it has describes a break in terms of the two records.
        it('asks for a reaction rather than an announcement', () => {
            const said = system(prompt({ kind: 'talkbreak', previous, next }));

            expect(said).toMatch(/talk, do not announce/i);
            expect(said).toMatch(/naming the record is not the break/i);
        });

        // The correction to the rule above, and the reason it needed one. "Naming them is the least
        // useful thing you can do" was the whole instruction, and a model reading it stopped naming
        // them: roughly three quarters of thirty-nine consecutive breaks named neither record.
        it('still asks for the record to be named, which the announcement rule once talked it out of', () => {
            const said = system(prompt({ kind: 'talkbreak', previous, next }));

            expect(said).toMatch(/name a record/i);
            expect(said).toMatch(/say its title, or who it is by/i);
            // And the ask comes before the caveat, so the caveat reads as qualifying it.
            expect(said.indexOf('Name a record')).toBeLessThan(said.indexOf('Talk, do not announce'));
        });

        it('keeps that off a kind that is not linking two records', () => {
            const bulletin = { job: 'You read the news.', showsPrevious: false };

            expect(system(breakPrompt({ kind: 'news', next }, {}, bulletin))).not.toMatch(/talk, do not announce/i);
        });

        it('lets a break hand over one record when it was shown two', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, next }));

            expect(said).toMatch(/do not have to mention both records/i);
        });

        it('says nothing of the sort when there is only one record to talk about', () => {
            // A rule about choosing between two records is noise when there is one, and the top of
            // an order is every station's first break.
            expect(user(prompt({ kind: 'talkbreak', next }))).not.toMatch(/both records/i);
            expect(user(prompt({ kind: 'talkbreak', previous }))).not.toMatch(/both records/i);
        });
    });

    it('states the length as words and as seconds', () => {
        // A model reasons about a spoken length better than about a count; the count is what can
        // actually be checked afterwards.
        const rules = system(prompt({ kind: 'talkbreak', previous }, { maxWords: 26 }));

        expect(rules).toContain('26 words');
        expect(rules).toMatch(/10 seconds/);
    });

    it('carries the station, the presenter and the persona when they are set', () => {
        const rules = system(
            prompt(
                { kind: 'talkbreak', previous },
                {
                    station: 'Deadair',
                    dj: 'Sam',
                    persona: { style: 'a dry crate-digger', quirks: [{ text: 'Never smug' }], catchphrases: ['Worth the dig'] },
                },
            ),
        );

        expect(rules).toContain('Deadair');
        expect(rules).toContain('Sam');
        expect(rules).toContain('a dry crate-digger');
        expect(rules).toContain('Never smug');
        expect(rules).toContain('Worth the dig');
    });

    it('replaces the station-voice role sentence rather than saying both', () => {
        // A model handed "you are the voice of a radio station" AND "you are a pirate captain"
        // hedges between them. The persona takes the slot; it does not queue behind it.
        const rules = system(prompt({ kind: 'talkbreak', previous }, { persona: { style: 'a pirate captain' } }));

        expect(rules).toContain('You are a pirate captain');
        expect(rules).not.toContain('You are the voice of a radio station');
    });

    it('restates the dialect AFTER the content rules, which is the whole reason it exists', () => {
        // The failure is caused by the rules: a host reads seven careful instructions about naming
        // records accurately and answers them in careful, plain English.
        const rules = system(prompt({ kind: 'talkbreak', previous }, { persona: { style: 'a pirate captain', diction: ['Ye for you'] } }));

        expect(rules.indexOf('Plain English is wrong here')).toBeGreaterThan(rules.indexOf('Only ever refer to the records listed below'));
    });

    it('says nothing about a presenter or a persona nobody has set', () => {
        const rules = system(prompt({ kind: 'talkbreak', previous }));

        expect(rules).not.toMatch(/your name is\s*[,.]/i);
        expect(rules).not.toMatch(/describes its presenter/i);
    });

    // The three the running order has always held and the writer never saw. A writer told a title
    // and a name has nothing specific to be specific about, which is what the station's invented
    // years and invented studios were: not a model being careless, a model being asked.
    // An episode of somebody else's programme beside a break. A model told "the record" introduces an
    // hour of a podcast as a song, and a record's `Artist` line has it say "a track from".
    describe('a programme beside the break', () => {
        const programme = {
            title: 'Episode 12: The night shift',
            artist: 'The Long Wave',
            durationMs: 3_723_000,
            programme: { summary: 'Who is awake at 3am, and why they listen.' },
        };

        it('calls it a programme, names the show and the episode, and says what it is about', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, next: programme }));

            expect(said).toContain('The programme coming up next:');
            expect(said).toContain('- Show: The Long Wave');
            expect(said).toContain('- Episode: Episode 12: The night shift');
            expect(said).toContain('- What the publisher says it is about: Who is awake at 3am, and why they listen.');
            expect(said).toContain('not a record');
            expect(said).not.toContain('- Artist: The Long Wave');
            // The record behind the break is still a record.
            expect(said).toContain('The record that has just finished:');
        });

        it('says an hour-long programme in hours and minutes, not in sixty-odd minutes', () => {
            const said = user(prompt({ kind: 'talkbreak', previous: programme }));

            expect(said).toContain('The programme that has just finished:');
            expect(said).toContain('- Length: 1 hour 2 minutes');
        });

        it('says a programme of whole hours without a zero', () => {
            const said = user(prompt({ kind: 'talkbreak', previous: { ...programme, durationMs: 7_200_000 } }));

            expect(said).toContain('- Length: 2 hours');
        });
    });

    describe('what the order knows about a record', () => {
        const known = { ...previous, year: 1973, album: 'Solid Air', durationMs: 401_000 };

        it('hands over the year, the album and the length', () => {
            const said = user(prompt({ kind: 'talkbreak', previous: known }));

            expect(said).toContain('- Year: 1973');
            expect(said).toContain('- Album: Solid Air');
            expect(said).toContain('- Length: 6 minutes 41 seconds');
        });

        it('says where a chart placed the record, as the reason it is on', () => {
            const said = user(prompt({ kind: 'talkbreak', next: { ...previous, chart: { rank: 7, name: 'Top 100', peak: 3, weeksOn: 11 } } }));

            expect(said).toContain(
                '- Chart: it is here because it is number 7 on Top 100; its highest position so far is number 3; it has been on the chart for 11 weeks.',
            );
            // The ban on chart placings is narrowed to the ones it was not shown, or the prompt
            // argues with itself about the line above.
            expect(said).not.toContain('no chart placings,');
        });

        it('says how a record moved from the positions alone, never the distance between them', () => {
            const placed = (rank: number, lastWeek: number) =>
                user(prompt({ kind: 'talkbreak', next: { ...previous, chart: { rank, name: 'Top 40', weeksOn: 4, lastWeek } } }));

            expect(placed(3, 12)).toContain('it has been on the chart for 4 weeks; it is up from number 12 on the chart before.');
            expect(placed(9, 2)).toContain('it is down from number 2 on the chart before.');
            expect(placed(5, 5)).toContain('it is at the same position as on the chart before.');
            expect(user(prompt({ kind: 'talkbreak', next: { ...previous, chart: { rank: 5, name: 'Top 40' } } }))).not.toContain('chart before');
        });

        it("says why the station's own chart placed a record, leaving out what is nothing", () => {
            const placed = (station: { plays: number; requests: number; liked: boolean }) =>
                user(prompt({ kind: 'talkbreak', next: { ...previous, chart: { rank: 4, name: 'deadair Top 40', station } } }));

            expect(placed({ plays: 9, requests: 3, liked: true })).toContain(
                '- Chart: it is here because it is number 4 on deadair Top 40; in the time this chart covers it aired 9 times on this station; ' +
                    'listeners asked for it 3 times; the station likes it.',
            );
            expect(placed({ plays: 1, requests: 1, liked: false })).toContain('it aired once on this station; listeners asked for it once.');
            expect(placed({ plays: 5, requests: 0, liked: false })).not.toContain('asked for it');
        });

        it('asks for the position of the record coming up on a chart show, and only that one', () => {
            const chart = { rank: 7, name: 'Top 100' };

            expect(user(prompt({ kind: 'talkbreak', next: { ...previous, chart } }))).toContain(
                'say its position as you bring it in, "at number 7", exactly that number and no other.',
            );
            // The record behind was announced on its way in; a countdown names the one to come.
            expect(user(prompt({ kind: 'talkbreak', previous: { ...previous, chart } }))).not.toContain('say its position');
            expect(user(prompt({ kind: 'talkbreak', next: previous }))).not.toContain('say its position');
        });

        it('says a deep cut is one, as the reason it is on, and says nothing for a record that is not', () => {
            expect(user(prompt({ kind: 'talkbreak', next: { ...previous, deepCut: true } }))).toContain(
                '- Deep cut: an album track this station has not played in months',
            );
            expect(user(prompt({ kind: 'talkbreak', previous: known }))).not.toContain('- Deep cut:');
        });

        it('says how a route connects two records, and lifts the ban on connections for that one', () => {
            const said = user(
                prompt({ kind: 'talkbreak', next: { ...previous, link: 'Gorillaz and Blur are both credited on "Shared Song" by Gorillaz' } }),
            );

            expect(said).toContain('- How it connects to the record before: Gorillaz and Blur are both credited on "Shared Song" by Gorillaz');
            expect(said).not.toContain('no connection to any other record. ');
        });

        it('says nothing about a chart for a record no chart named', () => {
            expect(user(prompt({ kind: 'talkbreak', previous: known }))).not.toContain('- Chart:');
        });

        it('leaves out what the order does not know rather than showing it blank', () => {
            // The weather describer's rule, and this follows it: a model given an empty field fills
            // it in. Absent is the honest shape and a blank is an invitation.
            const said = user(prompt({ kind: 'talkbreak', previous: { ...previous, year: 1973 } }));

            expect(said).toContain('- Year: 1973');
            expect(said).not.toContain('- Album:');
            expect(said).not.toContain('- Length:');
        });

        it('drops a field the order holds as empty rather than drawing it blank', () => {
            // An item with nothing in a text column carries the empty string, not `undefined`, which
            // is why the builder uses `||` on the artist. Guarding only on `undefined` drew
            // "- Album: " with nothing after it, and the station aired "Justin Timberlake's first
            // solo single from his album ."
            const said = user(prompt({ kind: 'talkbreak', previous: { ...previous, album: '', year: 0, durationMs: 0 } }));

            expect(said).not.toContain('- Album:');
            expect(said).not.toContain('- Year:');
            expect(said).not.toContain('- Length:');
        });

        it('drops an album that is nothing but whitespace', () => {
            const said = user(prompt({ kind: 'talkbreak', previous: { ...previous, album: '   ' } }));

            expect(said).not.toContain('- Album:');
        });

        it('says the length in minutes and seconds rather than in milliseconds', () => {
            // A model handed `401000` either reads it out or divides it, and one of those is worse.
            const said = user(prompt({ kind: 'talkbreak', previous: known }));

            expect(said).not.toContain('401000');
        });

        it('does not say zero seconds for a whole number of minutes', () => {
            const said = user(prompt({ kind: 'talkbreak', previous: { ...previous, durationMs: 180_000 } }));

            expect(said).toContain('- Length: 3 minutes');
            expect(said).not.toContain('0 seconds');
        });

        it('stops claiming the station knows only the title and the artist', () => {
            // The paragraph forbade dates on the same screen that now prints one, which is a prompt
            // arguing with itself. It names the listing now instead of enumerating it.
            const said = user(prompt({ kind: 'talkbreak', previous: known }));

            expect(said).toContain('beyond what is listed above');
            expect(said).not.toContain('beyond the title and who it is by');
        });

        it('still forbids every date when no year was listed', () => {
            // The narrowing has to leave the old rule exactly where it was for a record the order
            // knows nothing about, which is still the ordinary case.
            const said = user(prompt({ kind: 'talkbreak', previous }));

            expect(said).toContain('no dates beyond any year listed above');
            expect(said).not.toContain('- Year:');
        });
    });

    describe('the notes', () => {
        const withFacts = { ...previous, facts: ['John Martyn was born in New Malden in 1948.'] };

        it('puts a record’s notes under that record and nowhere else', () => {
            const said = user(prompt({ kind: 'talkbreak', previous: withFacts, next }));

            expect(said).toMatch(/Artist: John Martyn\n- Notes:\n {2}- John Martyn was born in New Malden in 1948\./);
            // The record with nothing known about it is shown exactly as it was before.
            expect(said).toMatch(/Artist: Nick Drake(\n\n|$)/);
        });

        it('says what the notes are for, so they are not read out as they stand', () => {
            // The second failure the notes bring: a model handed "Active as a recording artist from
            // 1948 to 2025" will say it, and that is a database entry rather than something a
            // person says. Never a licence to cue, either.
            const said = user(prompt({ kind: 'talkbreak', previous: withFacts }));

            expect(said).toMatch(/never read out as it stands/i);
            expect(said).toMatch(/never more than one/i);
            expect(said).toMatch(/never something to cue or play/i);
            // And it does NOT take back the cue the model is allowed to make: it was given the next
            // record precisely so it could name it, and the caller withholds it when it may not.
            expect(user(prompt({ kind: 'talkbreak', previous: withFacts, next }))).not.toMatch(/do not say what is coming up/i);
        });

        // "Work at most one of them in" was read as an instruction to work one in, and notes reached
        // 108 of 137 captured prompts: the answers recited dates and credits, which at 28 words is a
        // third of the break spent on the part no listener needed.
        it('offers the notes rather than asking for one', () => {
            const said = user(prompt({ kind: 'talkbreak', previous: withFacts }));

            expect(said).toMatch(/you do not have to use any of them/i);
            expect(said).toMatch(/most breaks are better without one/i);
        });

        it('says none of that for a station that knows nothing about either record', () => {
            // Every break on a fresh install. A rule about notes that do not exist is a rule about
            // nothing, and it costs the model tokens to read.
            const said = user(prompt({ kind: 'talkbreak', previous, next }));

            expect(said).not.toMatch(/notes/i);
            expect(said).not.toMatch(/raw material/i);
        });

        it('treats an empty list as nothing known, rather than as an empty heading', () => {
            const said = user(prompt({ kind: 'talkbreak', previous: { ...previous, facts: [] } }));

            expect(said).not.toMatch(/notes/i);
        });
    });

    // The silence the notes rule never covered. For as long as it existed the prompt only ever said
    // what to do WITH notes, so a record arriving with none left a character sheet asking for
    // specifics as the only instruction in the room. Measured over thirty-nine breaks under a
    // persona whose own quirks say "start from a note you were actually given": invented pressing
    // plants, a catalogue number shared with another record, "the year 1958", "a techno echo from
    // 1986". None of those records carried a single note.
    describe('a record the station knows nothing about', () => {
        const withFacts = { ...previous, facts: ['John Martyn was born in New Malden in 1948.'] };

        it('says so, and names the record it is talking about', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, next }));

            expect(said).toMatch(/knows nothing about "Solid Air" or "Pink Moon"/);
        });

        it('forbids the specifics a model reaches for, rather than only saying "be careful"', () => {
            const said = user(prompt({ kind: 'talkbreak', previous }));

            expect(said).toMatch(/no pressings or catalogue numbers/i);
            expect(said).toMatch(/no connection to any other record/i);
        });

        it('leaves the presenter their own opinion, which is the whole job', () => {
            expect(user(prompt({ kind: 'talkbreak', previous }))).toMatch(/what you think of it is yours to say/i);
        });

        // The dangerous case, and the reason this is per record rather than a blanket: told one true
        // note about the record behind it, a model will invent a matching one about the record in
        // front. A rule that only fired when BOTH were empty would never see that happen.
        it('names only the record with nothing known, when the other one has notes', () => {
            const said = user(prompt({ kind: 'talkbreak', previous: withFacts, next }));

            expect(said).toMatch(/knows nothing about "Pink Moon"/);
            expect(said).not.toMatch(/knows nothing about "Solid Air"/);
        });

        it('says none of it when both records came with notes', () => {
            const said = user(prompt({ kind: 'talkbreak', previous: withFacts, next: { ...next, facts: ['Recorded in two nights.'] } }));

            expect(said).not.toMatch(/knows nothing about/i);
        });

        it('says none of it for a break that was shown no record at all', () => {
            // A welcome. There is nothing to be silent about, and the prompt already has its own
            // sentence for that moment.
            expect(user(prompt({ kind: 'welcome' }))).not.toMatch(/knows nothing about/i);
        });
    });

    // The character's own history, which is the one thing in this prompt that is TRUE and is not
    // about the music. Every assertion here is on one of two lines: it has to be usable enough to be
    // worth having, and it must never become a claim about a record.
    describe("one of the character's own stories", () => {
        const story = {
            title: 'The Barstow lights',
            story: 'You saw three lights over the desert outside Barstow in ninety-seven. No sound at all, and gone before the tape was running.',
            details: [],
            timesTold: 0,
        };
        const withFacts = { ...previous, facts: ['John Martyn was born in New Malden in 1948.'] };
        // Both records carrying notes is the moment the default rung stays quiet in, so a persona is
        // named explicitly wherever the rung is the thing under test.
        const told = { ...withFacts, facts: ['Recorded in two nights.'] };

        it('is offered on a talk break, in the words the notes are offered in', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, next }, { story }));

            expect(said).toContain(story.story);
            expect(said).toMatch(/You do not have to mention it/i);
        });

        // The failure this feature can cause is worse than the one it fixes: an anecdote hung off a
        // discography is the station stating an invented fact about a real record, in the voice it
        // uses for true ones.
        it('says it is not a fact about either record', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, next }, { story }));

            expect(said).toMatch(/it happened to YOU/i);
            expect(said).toMatch(/not a fact about either record/i);
        });

        it('carries the details a story has picked up, as things the character also remembers', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, next }, { story: { ...story, details: ['The truck radio went to static.'] } }));

            expect(said).toMatch(/You also remember:/);
            expect(said).toContain('- The truck radio went to static.');
        });

        // A rule about a thing that has not happened is a rule about nothing, which is why the notes
        // rule is withheld from a prompt carrying no notes.
        it('says nothing about repeating itself until it has actually gone out', () => {
            expect(user(prompt({ kind: 'talkbreak', previous, next }, { story }))).not.toMatch(/told this on air before/i);
            expect(user(prompt({ kind: 'talkbreak', previous, next }, { story: { ...story, timesTold: 2 } }))).toMatch(/told this on air before/i);
        });

        // The character's own rung is NOT read here, and that is deliberate rather than missing:
        // whether there is a story to render is decided where the story is read, because that is
        // where it is also rested. A rung consulted here would spend a story's turn on a break that
        // never carried it. See `WriteBreakJob` for the rule itself.
        it('renders whatever it was handed, since the rung was applied before it got here', () => {
            const persona = { style: 'an overnight host', storytelling: 'never' as const };
            const said = user(prompt({ kind: 'talkbreak', previous: withFacts, next: told }, { story, persona }));

            expect(said).toContain(story.story);
        });

        // The shapes that carry no stories at all. A bulletin is the argued one: a model asked to
        // report the news and handed material reads the material out.
        it('reaches neither a bulletin nor a welcome', () => {
            const bulletin = breakPrompt({ kind: 'news', next, stories: [{ headline: 'A thing happened' }] }, { story }, NEWS_SHAPE);
            const welcome = breakPrompt({ kind: 'welcome' }, { story }, WELCOME_SHAPE);

            expect(user(bulletin)).not.toContain(story.story);
            expect(user(welcome)).not.toContain(story.story);
        });

        // A station with nothing written down reads exactly as it did before any of this existed,
        // which is the guarantee every optional block in this file keeps.
        it('leaves a prompt byte-identical to one built before stories existed', () => {
            const request: BreakWriteRequest = { kind: 'talkbreak', previous, next };
            const persona = { style: 'an overnight host' };

            expect(user(prompt(request, { persona }))).toEqual(user(prompt(request, { persona, story: undefined })));
        });
    });

    // The show behind the current record. Every assertion here is really about one risk: a list is
    // the one shape a model will simply read out, which is the failure "make one point" exists to
    // stop and the same one the notes rule above was rewritten for.
    describe('what the broadcast has already played', () => {
        const played = [
            { title: 'Yeah!', artist: 'USHER' },
            { title: 'One More Time', artist: 'Daft Punk' },
        ];

        it('shows them newest first, as title and lead artist', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, next, played }));

            expect(said).toMatch(/Earlier in the show you played these, most recent first:/);
            expect(said).toMatch(/- Yeah! by USHER\n- One More Time by Daft Punk/);
        });

        it('offers them rather than asking for one, and says what they are for', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, played }));

            expect(said).toMatch(/not a list to get through/i);
            expect(said).toMatch(/you do not have to mention any of them/i);
            // The positive half: without it a model is handed material and told only what not to do
            // with it, which is how the notes rule failed the first time.
            expect(said).toMatch(/only if you have something to say about it/i);
        });

        it('says nothing at all when the broadcast has played nothing yet', () => {
            // The first break of a show, and every break on a station whose history read failed.
            expect(user(prompt({ kind: 'talkbreak', previous, next }))).not.toMatch(/earlier in the show/i);
            expect(user(prompt({ kind: 'talkbreak', previous, played: [] }))).not.toMatch(/earlier in the show/i);
        });

        // A kind opts in, and the two that do not are the interesting half. A welcome is for somebody
        // who heard none of it — the same reason it withholds the record that just finished — and a
        // bulletin handed a list of records will find a way to read it out.
        it('is withheld from a kind whose shape did not ask for it', () => {
            const quiet = { ...TALK_BREAK_SHAPE, showsPlayed: false };
            const said = user(breakPrompt({ kind: 'welcome', previous, played }, {}, quiet));

            expect(said).not.toMatch(/earlier in the show/i);
        });
    });

    // What a KIND may change, and what it may not. The shared half is everything that keeps a break
    // truthful, and no shape can opt out of it.
    describe('the stories, for a break that reports', () => {
        const stories = [
            { headline: 'Bridge reopens after four years.', summary: 'It reopened this morning.' },
            { headline: 'Council votes and adjourns.' },
        ];

        it('lists them in the order they were given', () => {
            const said = user(prompt({ kind: 'news', stories }));

            expect(said).toContain('Bridge reopens after four years.');
            expect(said.indexOf('Bridge reopens')).toBeLessThan(said.indexOf('Council votes'));
        });

        // The second line of defence behind the seeded off-air category: whatever a station's words
        // miss, a show listing is still not something that happened.
        it('asks for a listing for a show, a puzzle or an episode to be left out', () => {
            expect(user(prompt({ kind: 'news', stories }))).toMatch(
                /a listing for a show, a puzzle or an episode rather than something that happened, leave it out/i,
            );
        });

        it("offers the publisher's words as the story rather than as a line to read out", () => {
            const said = user(prompt({ kind: 'news', stories }));

            expect(said).toContain('Story: It reopened this morning.');
            expect(said).toMatch(/not as lines to read out/i);
        });

        // The whole point of the article half: a bulletin written from headlines alone is a list of
        // titles, which is what it was.
        it('asks for what happened rather than only the headline', () => {
            const said = user(prompt({ kind: 'news', stories }));

            expect(said).toMatch(/what happened, to whom,\s+and where/i);
            expect(said).toMatch(/reads out headlines and nothing else has told the listener nothing/i);
        });

        // The other half, and the one that cost 42 of 104 aired bulletins: told to give each story a
        // sentence of what happened UNDER a headline it could read as it stood, a model reads the
        // headline and then says it again. The licence to reword is what stops that, and it has to
        // be stated as exactly the size of the rewording or it reads as a licence to invent.
        it('asks for the anchor’s own spoken words and says the facts are not theirs to choose', () => {
            const said = user(prompt({ kind: 'news', stories }));

            expect(said).toMatch(/in the words an anchor would use/i);
            expect(said).toMatch(/ordinary spoken English/i);
            expect(said).toMatch(/The wording is yours; the facts are not/i);
        });

        it('forbids reading a headline out and then restating it', () => {
            const said = user(prompt({ kind: 'news', stories }));

            expect(said).toMatch(/written to be seen/i);
            expect(said).toMatch(/rather than reading it out and then repeating yourself/i);
        });

        // They overlap almost entirely — a teaser is usually the article's own first sentence — and
        // showing a model one fact twice under two labels is how it gets read out as two stories.
        it('shows the article where there is one and the teaser otherwise, never both', () => {
            const said = user(
                prompt({
                    kind: 'news',
                    stories: [{ headline: 'Bridge reopens.', summary: 'A teaser nobody needs.', body: 'The council voted at dawn.' }],
                }),
            );

            expect(said).toContain('Story: The council voted at dawn.');
            expect(said).not.toContain('A teaser nobody needs.');
        });

        it('bans the ways a model gets news wrong: adding, explaining, predicting, merging', () => {
            const said = user(prompt({ kind: 'news', stories }));

            expect(said).toMatch(/do not add detail/i);
            expect(said).toMatch(/do not explain what it means/i);
            expect(said).toMatch(/do not say what will happen next/i);
            expect(said).toMatch(/do not merge two stories/i);
        });

        it('says nothing about stories for a break that has none, because a rule about nothing is noise', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, next }));

            expect(said).not.toMatch(/Read these as news/i);
        });

        it('does not offer the publisher as something to credit', () => {
            const said = user(prompt({ kind: 'news', stories: [{ headline: 'Bridge reopens.', source: 'World news' }] }));

            expect(said).not.toContain('World news');
        });

        it('says which story is an update, and on what the station read earlier', () => {
            const said = user(
                prompt({
                    kind: 'news',
                    stories: [
                        { headline: 'Bridge reopens.' },
                        {
                            headline: 'Death toll from Texas floods climbs to 104',
                            follows: { headline: 'At least 24 dead in Texas floods', readAt: '2026-12-16T09:00:00.000Z' },
                        },
                    ],
                }),
            );

            expect(said).toContain('An update: you read this story on air earlier, as "At least 24 dead in Texas floods"');
            // Only beside the story that is one, never beside the fresh news before it.
            expect(said.match(/An update:/g)).toHaveLength(1);
            expect(said.indexOf('An update:')).toBeGreaterThan(said.indexOf('Texas floods climbs'));
        });
    });

    describe('what half of the day it is', () => {
        const morning = { words: 'this morning', validFrom: 0, validUntil: 1 };

        it('says nothing when the moment did not know', () => {
            // Every break whose row carries no `airsAt`, which is an ordinary state rather than a
            // gap. A prompt that guessed would be guessing about the one thing it is here to pin.
            expect(user(prompt({ kind: 'talkbreak', previous }))).not.toMatch(/where your listener is/);
        });

        it('tells the presenter which half of the day it is', () => {
            // `clock` is twelve-hour with no am or pm on purpose, so this is the half a model does
            // not otherwise have. Twelve of thirty-nine breaks written on a morning opened "Tonight".
            const said = user(prompt({ kind: 'talkbreak', previous, dayPart: morning }));

            expect(said).toContain('It is this morning where your listener is');
        });

        it('forbids the other parts of the day rather than only naming this one', () => {
            // The negative half is the one that was missing. A model told only that it is morning
            // has been given a fact; told not to call it anything else, it has been given a rule.
            expect(user(prompt({ kind: 'talkbreak', previous, dayPart: morning }))).toMatch(/do not call it any other part of the day/i);
        });

        it('comes before the clock, so the coarse fact frames the exact one', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, dayPart: morning, clock: { ...morning, words: 'just after nine' } }));

            expect(said.indexOf('this morning')).toBeLessThan(said.indexOf('just after nine'));
        });
    });

    describe('what day of the week it is', () => {
        const sunday = { words: 'Sunday', validFrom: 0, validUntil: 1 };

        it('says nothing when the moment did not know', () => {
            expect(user(prompt({ kind: 'talkbreak', previous }))).not.toMatch(/Today is/);
        });

        it('tells the presenter the day and forbids calling today any other', () => {
            // Told nothing, a model borrowed a day from its persona sheet: on a Sunday, Satan, who
            // sees a therapist on Tuesdays, called the afternoon "a Tuesday afternoon".
            const said = user(prompt({ kind: 'talkbreak', previous, weekday: sunday }));

            expect(said).toContain('Today is Sunday where your listener is');
            expect(said).toMatch(/never call today any other day of the week/);
        });

        it('sits after the half of the day', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, weekday: sunday, dayPart: { ...sunday, words: 'this afternoon' } }));

            expect(said.indexOf('this afternoon')).toBeLessThan(said.indexOf('Today is Sunday'));
        });
    });

    describe('the mood of the stretch', () => {
        it('says nothing for a broadcast that leans into none', () => {
            expect(user(prompt({ kind: 'talkbreak', previous }))).not.toMatch(/leans toward/);
        });

        it('tells the presenter the mood as a lean, and never that a record is in it', () => {
            // The draw only makes a fitting record more likely, so the record beside this break may
            // be in another mood entirely. A presenter told otherwise says so over the wrong record.
            const said = user(prompt({ kind: 'talkbreak', previous, mood: 'loneliness' }));

            expect(said).toContain('This stretch of the show leans toward loneliness');
            expect(said).toMatch(/do not say that any record is in that mood/i);
        });

        it("leaves it out of a bulletin, which reports in nobody's mood", () => {
            const said = user(breakPrompt({ kind: 'news', mood: 'sadness', stories: [{ headline: 'Bridge reopens.' }] }, {}, NEWS_SHAPE));

            expect(said).not.toMatch(/leans toward/);
        });
    });

    describe('what the day is', () => {
        const occasion = { words: 'Halloween', validFrom: 0, validUntil: 1 };

        it('tells the presenter, and asks them to leave it alone most of the time', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, occasion }));

            expect(said).toContain('Today is Halloween where your listener is');
            expect(said).toMatch(/most breaks should not mention it/i);
        });

        it('says nothing on an ordinary day', () => {
            expect(user(prompt({ kind: 'talkbreak', previous }))).not.toMatch(/Today is/);
        });

        it('leaves it out of a bulletin', () => {
            const said = user(breakPrompt({ kind: 'news', occasion, stories: [{ headline: 'Bridge reopens.' }] }, {}, NEWS_SHAPE));

            expect(said).not.toContain('Halloween');
        });
    });

    describe('the festival a show is built around', () => {
        const festival = {
            name: 'Shaky Knees',
            startsOn: '2027-05-07',
            endsOn: '2027-05-09',
            dates: 'Friday, May 7 to Sunday, May 9',
            place: 'Piedmont Park, Atlanta',
            on: false,
            headliners: ['Foo Fighters'],
            acts: ['Foo Fighters', 'Wet Leg'],
        };

        it("tells the presenter the stored facts, and a record's place on the bill", () => {
            const said = user(
                prompt({ kind: 'talkbreak', previous: { ...previous, artist: 'Wet Leg', festival: { day: 'Saturday, May 8' } }, festival }),
            );

            expect(said).toContain('This show is built around a festival: Shaky Knees at Piedmont Park, Atlanta.');
            expect(said).toContain('It runs Friday, May 7 to Sunday, May 9.');
            expect(said).toContain('- On the bill at Shaky Knees: Wet Leg play it on Saturday, May 8');
        });

        it('says nothing on a show built around none', () => {
            expect(user(prompt({ kind: 'talkbreak', previous }))).not.toMatch(/festival/i);
        });

        it('leaves it out of a bulletin', () => {
            const said = user(breakPrompt({ kind: 'news', festival, stories: [{ headline: 'Bridge reopens.' }] }, {}, NEWS_SHAPE));

            expect(said).not.toContain('Shaky Knees');
        });
    });

    describe('a station that has to stay clean', () => {
        it('says nothing about language when the station has no such policy', () => {
            expect(system(prompt({ kind: 'talkbreak', previous }))).not.toMatch(/broadcast-clean/i);
        });

        it('tells the presenter both halves, since they fail independently', () => {
            // A model told only not to swear will still quote an explicit title or lyric back, which
            // is the same words arriving by a route the first half does not cover.
            const rules = system(prompt({ kind: 'talkbreak', previous }, { cleanLanguage: true }));

            expect(rules).toMatch(/broadcast-clean/i);
            expect(rules).toMatch(/profanity/i);
            expect(rules).toMatch(/explicit lyric or title/i);
        });

        it('keeps it among the standing rules rather than after the persona reminder', () => {
            // The diction reminder is last on purpose, because the failure it addresses is caused BY
            // the rules. A content rule appended after it would take that position away.
            const rules = system(
                prompt(
                    { kind: 'talkbreak', previous },
                    { cleanLanguage: true, persona: { style: 'a pirate captain', diction: ['nautical'], dictionMarkers: ['arr'] } },
                ),
            );

            expect(rules.indexOf('broadcast-clean')).toBeLessThan(rules.indexOf('Plain English is wrong here'));
        });
    });

    // A shape that has no use for the notes withholds them, rather than showing them and asking for
    // restraint — the same doctrine `showsPrevious` is on. The kind that does this is the bulletin,
    // and both of the false discography claims this station has aired arrived through its handover:
    // "released in May three thousand nine hundred thirty-three", "each playing half the album".
    describe('a kind that is not shown the notes', () => {
        const bulletin = { job: 'You read the news.', showsPrevious: false, showsFacts: false };
        const withFacts = { ...next, facts: ['Recorded over two nights in 1971.'] };

        it('shows the record and withholds what is known about it', () => {
            const said = user(breakPrompt({ kind: 'news', next: withFacts }, {}, bulletin));

            expect(said).toContain('Pink Moon');
            expect(said).not.toContain('two nights');
            expect(said).not.toMatch(/- Notes:/);
        });

        it('says nothing about how to use notes it cannot see', () => {
            const said = user(breakPrompt({ kind: 'news', next: withFacts }, {}, bulletin));

            expect(said).not.toMatch(/never read out as it stands/i);
        });

        it('still forbids inventing about that record, which is the risk that remains', () => {
            // True of the prompt the model can actually see: from inside a bulletin the station does
            // know nothing about the record it is handing back to.
            const said = user(breakPrompt({ kind: 'news', next: withFacts }, {}, bulletin));

            expect(said).toMatch(/knows nothing about "Pink Moon"/);
        });

        it('leaves the notes alone for every kind that did not ask', () => {
            expect(user(prompt({ kind: 'talkbreak', previous, next: withFacts }))).toContain('two nights');
        });
    });

    // The notebook is the half of a character that was not there when its sheet was written, and the
    // whole design is which TURN each half lands in: a trait is who the presenter is, a saying is
    // what the presenter did, and putting them in one place makes a fact about last Tuesday part of
    // the character or the character a detail of this hour.
    describe('what a character has accumulated', () => {
        const pirate = { style: 'a pirate captain who runs a radio station', diction: ['drop your Gs'] };
        const notebook = {
            trait: ['has taken to calling the listener a shipmate'],
            said: ['called Booker T. the tightest band alive'],
        };

        it('puts a trait in the system turn, with the sheet', () => {
            const messages = prompt({ kind: 'talkbreak', previous, next }, { persona: pirate, notebook });

            expect(system(messages)).toContain('has taken to calling the listener a shipmate');
            expect(user(messages)).not.toContain('shipmate');
        });

        it('puts a saying in the user turn, and says plainly that it is optional', () => {
            // The played list's own wording, and for the measured reason: handed a list, a model gets
            // through the list. What this is for is a break that CAN refer back, not one that must.
            const messages = prompt({ kind: 'talkbreak', previous, next }, { persona: pirate, notebook });

            expect(user(messages)).toContain('called Booker T. the tightest band alive');
            expect(user(messages)).toMatch(/do not have to mention any of them/i);
            expect(system(messages)).not.toContain('Booker T.');
        });

        it('leaves the prompt untouched for a character with an empty notebook', () => {
            // `personaLines`' own guarantee held one level up: a station that has accumulated nothing
            // must read exactly as it did before any of this existed.
            const bare = prompt({ kind: 'talkbreak', previous, next }, { persona: pirate });
            const empty = prompt({ kind: 'talkbreak', previous, next }, { persona: pirate, notebook: { trait: [], said: [] } });

            expect(empty).toEqual(bare);
        });

        it('says nothing at all for a station presenting as nobody', () => {
            // A note about a character no one is presenting has nothing to attach to, and the trait
            // line claims a history the station is not currently speaking from.
            const messages = prompt({ kind: 'talkbreak', previous, next }, { notebook });

            expect(system(messages)).not.toContain('shipmate');
        });

        it('withholds both halves from a bulletin', () => {
            // `showsFacts`' argument one source further out: a model reporting the news and handed a
            // list of the character's own past sayings will read one out, and it is worse than a
            // discography note because nothing about it is even trying to be true today.
            const bulletin = { job: 'You read the news.', showsPrevious: false, showsNotebook: false };
            const messages = breakPrompt({ kind: 'news', next }, { persona: pirate, notebook }, bulletin);

            expect(system(messages)).not.toContain('shipmate');
            expect(user(messages)).not.toContain('Booker T.');
            // The SHEET still goes, so a bulletin still sounds like this station's presenter. What is
            // withheld is the accumulation, not the character.
            expect(system(messages)).toContain('drop your Gs');
        });
    });

    describe('a kind bringing its own shape', () => {
        const greeting = {
            job: 'You greet somebody who has just tuned in.',
            showsPrevious: false,
            opening: () => 'Somebody has just started listening.',
        };

        it('says what this sort of break is, in place of the link sentence', () => {
            const rules = system(breakPrompt({ kind: 'welcome', previous, next }, {}, greeting));

            expect(rules).toContain('You greet somebody who has just tuned in.');
            expect(rules).not.toContain('one short spoken link between records');
        });

        it('withholds the record just finished rather than asking the model to ignore it', () => {
            // Shown and forbidden is an invitation: a model handed a record will find a way to cue
            // it, which for a greeting means cueing something the listener never heard.
            const said = user(breakPrompt({ kind: 'welcome', previous, next }, {}, greeting));

            expect(said).toContain('Somebody has just started listening.');
            expect(said).not.toContain(previous.title);
            expect(said).toContain(next.title);
        });

        it('keeps every rule a break owes whatever it is', () => {
            const rules = system(breakPrompt({ kind: 'welcome', next }, {}, greeting));

            expect(rules).toMatch(/Only ever refer to the records listed below/);
            expect(rules).toMatch(/Write only the words to be spoken/);
            expect(rules).toMatch(new RegExp(`under ${DEFAULT_MAX_WORDS} words`));
        });
    });

    // A character whose whole appeal is going somewhere, which the station had no way to express: the
    // 40-word ceiling and "make one point" are right for its ordinary voice and are exactly what a
    // shock jock is hired to ignore. What a rung buys is the station ASKING for more; every refusal
    // underneath still holds, which is what the `readAnswer` cases below pin.
    describe('a persona given room', () => {
        const pirate = { style: 'a pirate captain', diction: ['Ye for you'], dictionMarkers: ['arr'] };
        const loose = { ...pirate, latitude: 'loose' as const };
        const unleashed = { ...pirate, latitude: 'unleashed' as const };

        it('states the rung’s ceiling rather than the station’s', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous, next }, { persona: loose }));

            expect(rules).toMatch(new RegExp(`under ${LATITUDE_MAX_WORDS.loose} words`));
            expect(rules).not.toMatch(new RegExp(`under ${DEFAULT_MAX_WORDS} words`));
        });

        it('tells the character what the room is for', () => {
            expect(system(prompt({ kind: 'talkbreak', previous, next }, { persona: loose }))).toContain(LATITUDE_INSTRUCTIONS.loose);
        });

        it('stops asking for one point, since asking for both would only make it hedge', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous, next }, { persona: loose }));

            expect(rules).not.toMatch(/Make one point/);
            expect(rules).toMatch(/Take the thought as far as it goes/);
        });

        it('still demands a record be named, which is the rule the room does not touch', () => {
            // `mustNameRecord` refuses a break that names neither either way, so dropping the ask
            // from the prompt would be refusing a script for an instruction it never received.
            expect(system(prompt({ kind: 'talkbreak', previous, next }, { persona: unleashed }))).toMatch(/Name a record, and then say what/);
        });

        it('permits the language only at the top rung', () => {
            expect(system(prompt({ kind: 'talkbreak', previous }, { persona: unleashed }))).toContain(LATITUDE_LICENCE);
            expect(system(prompt({ kind: 'talkbreak', previous }, { persona: loose }))).not.toContain(LATITUDE_LICENCE);
        });

        it('loses that permission to the station’s own policy', () => {
            // The whole of "a persona narrows within station policy and never widens it". A station
            // that has said it is broadcast-clean is not talked out of it by whoever is presenting.
            const rules = system(prompt({ kind: 'talkbreak', previous }, { persona: unleashed, cleanLanguage: true }));

            expect(rules).not.toContain(LATITUDE_LICENCE);
            expect(rules).toMatch(/broadcast-clean/i);
        });

        it('is not offered by a kind that did not ask for it', () => {
            // The shape has the veto and the sheet only offers: a report's accuracy is not a
            // character choice, so a station whose character is unleashed still reads the news in
            // forty words. That is the half of the old line that survived the widening below.
            const bulletin = { job: 'You read the news.', showsPrevious: false };
            const rules = system(breakPrompt({ kind: 'news', next }, { persona: unleashed }, bulletin));

            expect(rules).toMatch(new RegExp(`under ${DEFAULT_MAX_WORDS} words`));
            expect(rules).not.toContain(LATITUDE_INSTRUCTIONS.unleashed);
            expect(rules).not.toContain(LATITUDE_LICENCE);
        });

        // The front door was refused a rung on the argument that a greeting is not a slot for a
        // monologue, which was an argument about LENGTH. What a character gains here is the register,
        // and a station whose links are unleashed and whose greeting is prim was two characters.
        it('is offered by a welcome, which is the station in its own voice', () => {
            const rules = system(breakPrompt({ kind: 'welcome', next }, { persona: unleashed }, WELCOME_SHAPE));

            expect(rules).toContain(LATITUDE_INSTRUCTIONS.unleashed);
            expect(rules).toContain(LATITUDE_LICENCE);
            expect(rules).toMatch(new RegExp(`under ${LATITUDE_MAX_WORDS.unleashed} words`));
        });

        // Swapped rather than appended, for the talk break's reason: "make one point" and "say the
        // whole of it" are the same slot said twice, and a model handed both hedges between them.
        it('swaps a welcome’s one-point rule for the room, and keeps the fact-list refusal', () => {
            const rules = system(breakPrompt({ kind: 'welcome', next }, { persona: unleashed }, WELCOME_SHAPE));

            expect(rules).not.toMatch(/A greeting is a single thought said well/);
            expect(rules).toMatch(/Say the whole of what you actually want to say/);
            expect(rules).toMatch(/must not turn into is a list of facts about the record coming up/);
        });

        it('reads a hand-edited row that names no rung as no room at all', () => {
            const rules = system(prompt({ kind: 'talkbreak', previous }, { persona: { ...pirate, latitude: 'feral' as never } }));

            expect(rules).toMatch(new RegExp(`under ${DEFAULT_MAX_WORDS} words`));
            expect(rules).toMatch(/Make one point/);
        });
    });

    // A presenter whose job is the story behind the record. The ordinary notes paragraph says most
    // breaks are better without a note, and the rung's line says the notes are the break: a prompt
    // carrying both is two rules that disagree, so the paragraph is SWAPPED and the grounding stays.
    describe('a persona keen on the story behind the record', () => {
        const host = { style: 'an earnest countdown host', dictionMarkers: ['the story behind'] };
        const keen = { ...host, trivia: 'keen' as const };
        const noted = {
            previous: { ...previous, facts: ['Solid Air was written for Nick Drake.', 'It was recorded at Island’s Basing Street studio.'] },
            next: { ...next, facts: ['Pink Moon was recorded in two late-night sessions.'] },
        };
        const OPTIONAL = /most breaks are better without one/;
        const MATERIAL = /they are what your break is made of/;

        it('tells the character what it is for, in the system turn', () => {
            expect(system(prompt({ kind: 'talkbreak', ...noted }, { persona: keen }))).toContain(TRIVIA_INSTRUCTIONS.keen);
        });

        it('states the rung’s ceiling rather than the station’s', () => {
            const rules = system(prompt({ kind: 'talkbreak', ...noted }, { persona: keen }));

            expect(rules).toMatch(new RegExp(`under ${TRIVIA_MAX_WORDS.keen} words`));
            expect(rules).not.toMatch(new RegExp(`under ${DEFAULT_MAX_WORDS} words`));
        });

        it('swaps the notes paragraph rather than adding to it, so the two cannot disagree', () => {
            const said = user(prompt({ kind: 'talkbreak', ...noted }, { persona: keen }));

            expect(said).toMatch(MATERIAL);
            expect(said).not.toMatch(OPTIONAL);
            // What the two paragraphs share is kept word for word.
            expect(said).toMatch(/Never read a note out as it stands/);
            expect(said).toMatch(/is background, never something to cue or play/);
        });

        it('keeps every grounding rule, since a keen presenter may still say only what a note says', () => {
            const rules = system(prompt({ kind: 'talkbreak', ...noted }, { persona: keen }));

            expect(rules).toMatch(/Say only what the notes below actually tell you/);
            expect(rules).toMatch(/Only ever refer to the records listed below/);
            // Still asked for plainly, since `mustNameRecord` refuses a break that never says.
            expect(rules).toMatch(/Make the story about a record a listener can name/);
        });

        it('lets the record land at the end of the story, rather than asking for it first', () => {
            // The sheet tells the story first and names the record last. "Name a record, and then say
            // what you make of it" is the same slot in the other order, and a model given both hedges.
            const rules = system(prompt({ kind: 'talkbreak', ...noted }, { persona: keen }));

            expect(rules).not.toMatch(/Name a record, and then say what/);
            expect(rules).not.toMatch(/Make one point/);
            expect(rules).toMatch(/at the end once the story has earned it/);
        });

        it('keeps its own rules when the character also has room, since one story is both at once', () => {
            const rules = system(prompt({ kind: 'talkbreak', ...noted }, { persona: { ...keen, latitude: 'loose' as const } }));

            expect(rules).toMatch(/Tell one story, and tell it all the way/);
            expect(rules).not.toMatch(/Take the thought as far as it goes/);
            expect(rules).toContain(LATITUDE_INSTRUCTIONS.loose);
        });

        it('still says the station knows nothing about a record that brought no notes', () => {
            const said = user(prompt({ kind: 'talkbreak', previous: noted.previous, next }, { persona: keen }));

            expect(said).toMatch(MATERIAL);
            expect(said).toMatch(/The station knows nothing about "Pink Moon"/);
        });

        it('says nothing about notes at all when neither record brought any', () => {
            const said = user(prompt({ kind: 'talkbreak', previous, next }, { persona: keen }));

            expect(said).not.toMatch(MATERIAL);
            expect(said).not.toMatch(OPTIONAL);
        });

        it('takes the larger ceiling when a character carries both rungs', () => {
            const rules = system(prompt({ kind: 'talkbreak', ...noted }, { persona: { ...keen, latitude: 'unleashed' as const } }));

            expect(rules).toMatch(new RegExp(`under ${Math.max(TRIVIA_MAX_WORDS.keen!, LATITUDE_MAX_WORDS.unleashed)} words`));
        });

        it('is not offered by a kind that did not ask for it', () => {
            // A welcome shows the next record's notes and never asked for the rung, so it keeps the
            // ordinary paragraph and the ordinary ceiling whoever is presenting.
            const messages = breakPrompt({ kind: 'welcome', next: noted.next }, { persona: keen }, WELCOME_SHAPE);

            expect(system(messages)).not.toContain(TRIVIA_INSTRUCTIONS.keen);
            expect(user(messages)).not.toMatch(MATERIAL);
        });

        it('leaves the prompt exactly as it was for a presenter without it', () => {
            const request = { kind: 'talkbreak', ...noted } as const;

            expect(prompt(request, { persona: { ...keen, trivia: 'obsessive' as never } })).toEqual(prompt(request, { persona: host }));
        });

        it('asks a presenter at "always" for the one note it was handed, beside its own patter', () => {
            const one = { previous, next: { ...next, facts: ['Pink Moon was recorded in two late-night sessions.'] } };
            const messages = prompt({ kind: 'talkbreak', ...one }, { persona: { ...host, trivia: 'always' as const } });

            expect(system(messages)).toContain(TRIVIA_INSTRUCTIONS.always);
            expect(system(messages)).toMatch(new RegExp(`under ${TRIVIA_MAX_WORDS.always} words`));
            // Not the story-first rules: this is a fact beside the patter, not a story instead of it.
            expect(system(messages)).not.toMatch(/at the end once the story has earned it/);
            expect(user(messages)).toMatch(/this link carries it/);
            expect(user(messages)).not.toMatch(OPTIONAL);
            expect(user(messages)).not.toMatch(MATERIAL);
            expect(user(messages)).toMatch(/Never read it out as it stands/);
            expect(user(messages)).toMatch(/The station knows nothing about "Solid Air"/);
        });

        it('asks a presenter at "sometimes" for the note exactly as "always" does, on a link that was handed one', () => {
            const one = { previous, next: { ...next, facts: ['Pink Moon was recorded in two late-night sessions.'] } };
            const messages = prompt({ kind: 'talkbreak', ...one }, { persona: { ...host, trivia: 'sometimes' as const } });

            expect(system(messages)).toContain(TRIVIA_INSTRUCTIONS.sometimes);
            expect(user(messages)).toMatch(/this link carries it/);
            expect(user(messages)).not.toMatch(OPTIONAL);
        });

        it('keeps the ordinary paragraph and ceiling for a rung that is not keen', () => {
            // `never` is withheld its notes before the prompt is built (`BreakRequestBuilder`), so
            // here it only has to ask for nothing keen's line asks for.
            const request = { kind: 'talkbreak', ...noted } as const;

            expect(prompt(request, { persona: { ...host, trivia: 'never' as const } })).toEqual(prompt(request, { persona: host }));
        });
    });
});

// The one number that exists in two files at two moments: what the model is told, and what the guard
// refuses at. They disagree silently, and a disagreement has no symptom other than a character that
// stopped sounding like itself — every break declined for doing exactly what it was asked.
describe('maxWordsFor', () => {
    const shape = TALK_BREAK_SHAPE;
    const unleashed = { style: 'a shock jock', latitude: 'unleashed' as const };

    it('is the station’s ceiling for a persona with no room', () => {
        expect(maxWordsFor({}, shape)).toBe(DEFAULT_MAX_WORDS);
        expect(maxWordsFor({ persona: { style: 'a warm host' } }, shape)).toBe(DEFAULT_MAX_WORDS);
    });

    it('is the rung’s ceiling for a persona with it', () => {
        expect(maxWordsFor({ persona: unleashed }, shape)).toBe(LATITUDE_MAX_WORDS.unleashed);
    });

    it('answers the caller’s own ceiling for a kind that does not offer the room', () => {
        expect(maxWordsFor({ persona: unleashed, maxWords: 55 }, { job: 'You read the news.', showsPrevious: false })).toBe(55);
    });

    it('never lowers a ceiling a kind set for itself', () => {
        // A rung is a floor under the kind's own answer rather than a correction to it.
        expect(maxWordsFor({ persona: unleashed, maxWords: 140 }, shape)).toBe(140);
    });
});

// The failure measured on air: thirty-nine consecutive model talk breaks under one persona, roughly
// three quarters of which named neither record. "Tonight the groove lands. Friend, a cue from Jerez
// rises. The pressing shows a twin mark" is one of them verbatim, and it is unmistakably the
// character speaking — which is exactly why every existing check passed it. The listener still has
// no idea what is playing.
describe('readAnswer, against the records it was shown', () => {
    it('declines a break that is about neither record', () => {
        const script = 'Tonight the groove lands. Friend, a cue rises. The pressing shows a twin mark.';

        expect(readAnswer(script, { names: [previous, next] })).toBeUndefined();
    });

    it('takes one that named the record just finished', () => {
        const script = 'Solid Air still sounds like the room it was recorded in.';

        expect(readAnswer(script, { names: [previous, next] })).toBe(script);
    });

    it('takes one that named the artist rather than the title', () => {
        // One of the two is plenty. A presenter who says "that was Nick Drake" has identified it.
        const script = 'Nick Drake never sounded like he was performing, and that is the whole trick.';

        expect(readAnswer(script, { names: [previous, next] })).toBe(script);
    });

    it('forgives a title said the way a presenter says it', () => {
        // Deliberately generous. The failure being caught is a break that mentions no record at all,
        // not one that dropped a parenthetical — and every refusal costs the station the model's
        // sentence, so a strict comparison here would be paid for in breaks nobody needed to lose.
        const reaper = { title: "(Don't Fear) The Reaper", artist: 'Blue Öyster Cult' };

        expect(readAnswer('The Reaper is a gentler record than anybody remembers.', { names: [reaper] })).toBeDefined();
    });

    it('takes a reissue named by its title as it is read', () => {
        // The title the model is SHOWN has its catalogue furniture off, so saying that title is naming
        // the record. Before this, "Tornado Of Souls" for "Tornado Of Souls - 2004 Remix" without the
        // artist was refused for naming neither.
        const tornado = { title: 'Tornado Of Souls - 2004 Remix', artist: 'Megadeth' };

        expect(readAnswer('Tornado Of Souls still sounds like a warning nobody took.', { names: [tornado] })).toBeDefined();
    });

    it('takes a record the model named in markdown italics', () => {
        // Verbatim off the live station, audition 36f56b7b ordinal 19, refused as `named-nothing`: the
        // tidying deleted every `*...*` run as a stage direction, so both titles were gone before
        // anything asked whether a record had been named.
        const tornado = { title: 'Tornado Of Souls - 2004 Remix', artist: 'Megadeth' };
        const eye = { title: 'Electric Eye', artist: 'Judas Priest' };
        const answer = 'The last beat that just spun off was *Tornado Of Souls* and next we hit *Electric Eye*.';

        expect(readAnswer(answer, { names: [tornado, eye] })).toBe(
            'The last beat that just spun off was Tornado Of Souls and next we hit Electric Eye.',
        );
        expect(writeDecline(answer, { names: [tornado, eye] })).toBeUndefined();
    });

    it('asks nothing of a break that was shown no records', () => {
        // Every welcome, and a link at the top of an order. A break cannot be refused for failing to
        // name something it was never given.
        expect(readAnswer('Good evening, and welcome in.', { names: [undefined, undefined] })).toBeDefined();
        expect(readAnswer('Good evening, and welcome in.', {})).toBeDefined();
    });

    it('says which fault it was, since this one is the prompt rather than the persona', () => {
        const declined = writeDecline('Tonight the groove lands, friend.', { names: [previous, next] });

        expect(declined?.fault).toBe('named-nothing');
        expect(declined?.reason).toMatch(/neither of the records/i);
    });

    it('reports naming nothing ahead of being out of character, because it is the more basic fault', () => {
        // Both are true of this script. Reporting it as out-of-character would send an operator to
        // the personas page for something the prompt caused.
        const declined = writeDecline('Tonight the groove lands.', { names: [previous, next], persona: { dictionMarkers: ['ye'] } });

        expect(declined?.fault).toBe('named-nothing');
    });

    // The largest cause of this refusal on the live station, and it was not a break's fault at all:
    // of 51 refused for naming neither record, 27 had named one in the possessive. `bareWords` keeps
    // the apostrophe, so a plain " iron maiden " search never matches "iron maiden's".
    describe('a possessive is how a presenter names a record', () => {
        const maiden = { title: 'Run to the Hills', artist: 'Iron Maiden' };
        const pumpkins = { title: 'Bullet with Butterfly Wings', artist: 'The Smashing Pumpkins' };

        it('accepts a record named with a singular possessive', () => {
            expect(readAnswer('Here comes Iron Maiden’s “Run to the Hills.”', { names: [maiden] })).toBeDefined();
        });

        it('accepts a record whose ARTIST alone is named possessively', () => {
            // Verbatim shapes off the live station, both refused before this. `namedRecordIn` is
            // deliberately generous about the artist, and the possessive was undoing that.
            expect(readAnswer('Next up, Bon Jovi’s debut single — “Runaway.”', { names: [{ title: 'Runaway', artist: 'Bon Jovi' }] })).toBeDefined();
        });

        it('accepts the bare apostrophe a plural band name takes', () => {
            // English has two endings and a roster of bands is full of the second.
            expect(readAnswer('Got the bite of The Smashing Pumpkins’ “Bullet with Butterfly Wings.”', { names: [pumpkins] })).toBeDefined();
        });

        it('still refuses a break that names a record it was never shown', () => {
            // The permission is about punctuation, not about which record. A model naming something
            // out of its own memory is the failure this check exists for and is untouched.
            expect(readAnswer('Here comes Megadeth’s “Hangar 18.”', { names: [maiden] })).toBeUndefined();
        });
    });

    // All three refused on air as naming neither record. A presenter drops "The" and calls a solo
    // artist by their surname, and the check wanted the whole name.
    describe('an artist named the way a presenter says it', () => {
        const stones = { title: 'Gimme Shelter', artist: 'The Rolling Stones' };
        const stripes = { title: 'Seven Nation Army', artist: 'The White Stripes' };
        const petty = { title: 'Free Fallin’', artist: 'Tom Petty' };

        it('accepts a band by the last word of its name', () => {
            expect(readAnswer('That Stones track still has the best opening on the radio.', { names: [stones] })).toBeDefined();
        });

        it('accepts a band without its leading "The"', () => {
            expect(readAnswer('White Stripes is up next, and that riff is two people pretending to be ten.', { names: [stripes] })).toBeDefined();
        });

        it('accepts a solo artist by surname, possessive included', () => {
            expect(readAnswer('That Petty track never once wasted a chorus.', { names: [petty] })).toBeDefined();
            expect(readAnswer('Petty’s voice was half sneer, half shrug.', { names: [petty] })).toBeDefined();
        });

        it('still refuses a short form said as an ordinary word', () => {
            // "Doors" names The Doors; "both doors open at eight" names nothing. The capital is what
            // tells the two apart.
            const doors = { title: 'Riders on the Storm', artist: 'The Doors' };
            expect(readAnswer('Tonight both doors open at eight, friend.', { names: [doors] })).toBeUndefined();
            expect(readAnswer('That Doors record sounds like rain on a windscreen.', { names: [doors] })).toBeDefined();
        });

        it('never counts a short form too slight to be a name', () => {
            // "The Who" shortens to "Who", and every question would name them.
            const who = { title: 'Baba O’Riley', artist: 'The Who' };
            expect(readAnswer('Who remembers the summer this came out?', { names: [who] })).toBeUndefined();
        });
    });

    // Measured on 15 October: 4 of 7 rehearsals of one persona were refused as naming neither record
    // for writing the first artist as it is said. `bareWords` drops the ampersand and splits "M.G.s"
    // into three words, so the record and the script never met.
    describe('a name written the way it is said', () => {
        const onions = { title: 'Green Onions', artist: 'Booker T. & the M.G.s' };
        const sunshine = { title: 'Ain’t No Sunshine', artist: 'Bill Withers' };
        const names = [onions, sunshine];

        it('accepts "and" for an ampersand and an abbreviation without its dots', () => {
            expect(readAnswer('That Booker T and the MGs groove was smooth.', { names })).toBeDefined();
            expect(readAnswer('Booker T. and the MGs, ya dig.', { names })).toBeDefined();
            expect(readAnswer('Booker T and the M.G.s, for real.', { names })).toBeDefined();
        });

        it('names the record those spellings belong to', () => {
            expect(namedRecordIn('That Booker T and the MGs groove was smooth.', names)).toBe(onions);
        });

        it('accepts an ampersand for an "and" the other way round', () => {
            // A title, so no short form of the artist can carry it.
            const zeppelin = { title: 'Rock and Roll', artist: 'Led Zeppelin' };
            expect(readAnswer('Here is Rock & roll, as loud as it gets.', { names: [zeppelin] })).toBeDefined();
        });

        it('accepts the name written as the record writes it, as before', () => {
            expect(readAnswer('Booker T. & the M.G.s, ya dig.', { names })).toBeDefined();
        });

        it('still refuses a break that only brushes past the name', () => {
            // A first name and an "and" are not the band: the spelling is what moved, not the bar.
            expect(readAnswer('Booker played it smooth and the gang loved it.', { names })).toBeUndefined();
        });
    });
});

// Measured on air on 19 August, segment `e26a93f0`, labelled `Talk break: Madhouse into Run to the
// Hills`: the script back-announced the record that had not played yet. It passed every check there
// was — in character, inside the ceiling, and naming a record it had genuinely been shown — because
// nothing asked which SIDE of the break that record was on.
describe('readAnswer, against the side of the break a record is on', () => {
    const madhouse = { title: 'Madhouse', artist: 'Anthrax' };
    const hills = { title: 'Run to the Hills', artist: 'Iron Maiden' };
    const between = { previous: madhouse, next: hills };

    it('declines a break that back-announces the record still to come', () => {
        const script = 'That was Iron Maiden’s “Run to the Hills,” the kind of title that sounds like a bargain bin headline.';

        expect(readAnswer(script, { cues: between })).toBeUndefined();
    });

    it('declines a break that cues the record already played as if it were coming', () => {
        expect(readAnswer('Coming up, Madhouse, and it never did settle down.', { cues: between })).toBeUndefined();
    });

    it('declines a forward cue that puts a noun between "next" and the record', () => {
        // Aired on 23 September as `Talk break: Laid to Rest into Scourge of Iron`, about the record
        // that had just finished.
        const cues = { previous: { title: 'Laid to Rest', artist: 'Lamb of God' }, next: { title: 'Scourge of Iron', artist: 'Cannibal Corpse' } };
        const script = 'Buckle up, my listeners, the next cut is “Laid to Rest” by Lamb of God from that 2004 Ashes of the Wake album, y’all.';

        expect(readAnswer(script, { cues })).toBeUndefined();
        expect(readAnswer('The next track is Scourge of Iron, and it does not ask permission.', { cues })).toBeDefined();
    });

    it('declines a back-announce of the record to come, when it is named by its title as it is read', () => {
        const reissues = {
            previous: { title: 'Glycerine - 2014 Remastered', artist: 'Bush' },
            next: { title: 'Tornado Of Souls - 2004 Remix', artist: 'Megadeth' },
        };

        expect(readAnswer('That was Tornado Of Souls, and the room is still shaking.', { cues: reissues })).toBeUndefined();
    });

    it('takes a back-announce of the record that actually finished', () => {
        const script = 'That was Madhouse, and it still sounds like a fight in a stairwell.';

        expect(readAnswer(script, { cues: between })).toBe(script);
    });

    it('takes a forward cue of the record actually coming up', () => {
        const script = 'Coming up, Run to the Hills, which has outlived everyone who sneered at it.';

        expect(readAnswer(script, { cues: between })).toBe(script);
    });

    it('leaves a correct double cue alone, since naming both is not naming one wrongly', () => {
        const script = 'That was Madhouse into Run to the Hills, and the join is half the fun.';

        expect(readAnswer(script, { cues: between })).toBe(script);
    });

    it('says nothing about a record mentioned with no cue attached to it', () => {
        // The check is on the FRAME, not on the noun. A break may perfectly well mention the record
        // coming up without claiming it played, which is most of what a link is for.
        const script = 'Madhouse still lands, and Iron Maiden are on the way to prove a point about stamina.';

        expect(readAnswer(script, { cues: between })).toBe(script);
    });

    it("does not refuse the station's own phrasing, which cues both records by design", () => {
        // The floor's real output from 19 August, verbatim. A check that refused what the
        // deterministic writer produces would be refusing the thing it falls through TO, and the
        // model would be held to a standard the station cannot meet itself.
        const cues = { previous: { title: 'Cemetery Gates', artist: 'Pantera' }, next: { title: 'Symphony Of Destruction', artist: 'Megadeth' } };
        const script = 'That was Cemetery Gates, from Pantera. Ambitious. Next, Megadeth with Symphony Of Destruction.';

        expect(readAnswer(script, { cues })).toBe(script);
    });

    it('does not refuse over an identifier the two records share', () => {
        // Two records by one artist cannot be told apart by the artist's name, so a match on it is
        // not evidence of anything and must not cost the station a break.
        const cues = { previous: { title: 'Peace Sells', artist: 'Megadeth' }, next: { title: 'Hangar 18', artist: 'Megadeth' } };

        expect(readAnswer('That was Megadeth, and they have not finished with you yet.', { cues })).toBeDefined();
    });

    it('judges the one side it was given, which is all a weather break or a bulletin has', () => {
        // Aired on 25 September as a weather break going into Lovefool, the only record it was shown.
        const lovefool = { title: 'Lovefool', artist: 'The Cardigans' };
        const weather = 'Overcast, seventy-four degrees. Lovefool just slid into the mix, The Cardigans making it feel like a hug?';

        expect(readAnswer(weather, { cues: { next: lovefool } })).toBeUndefined();
        expect(readAnswer('That was Run to the Hills.', { cues: { next: hills } })).toBeUndefined();
        expect(readAnswer('Coming up, Madhouse.', { cues: { previous: madhouse } })).toBeUndefined();
        // A record it was never given is not one it can have put on the wrong side.
        expect(readAnswer('That was Madhouse.', { cues: { next: hills } })).toBeDefined();
        expect(readAnswer('That was Run to the Hills.', {})).toBeDefined();
    });

    it('declines the name-first back-announce of the record still to come', () => {
        // Aired on 25 September as `Talk break: Thrasher into Mississippi Queen`, which never
        // mentioned Thrasher at all.
        const cues = { previous: { title: 'Thrasher', artist: 'Evile' }, next: { title: 'Mississippi Queen', artist: 'Mountain' } };
        const script = 'Wow, that ride was a total blast? Mississippi Queen just hit the speakers and omg, it is a classic road-trip anthem?';

        expect(readAnswer(script, { cues })).toBeUndefined();
        expect(readAnswer('Mississippi Queen has just finished, and Thrasher can wait.', { cues })).toBeUndefined();
        expect(readAnswer('Did you catch Mississippi Queen just now?', { cues })).toBeUndefined();
    });

    it('takes the name-first back-announce of the record that did finish', () => {
        // The 16:01 break the same afternoon, correctly about the record behind it.
        const cues = { previous: { title: 'Lovefool', artist: 'The Cardigans' }, next: { title: 'Straight Outta Compton', artist: 'N.W.A.' } };
        const script = 'Lovefool just dropped into the mix, and it is a sweet hug straight at your heart.';

        expect(readAnswer(script, { cues })).toBe(script);
    });

    it('declines the name-first forward cue of the record that already finished', () => {
        // Aired on 22 November, between Ghost and KISS, about the record that had just finished.
        const cues = {
            previous: { title: 'Dance Macabre - Carpenter Brut Remix', artist: 'Ghost' },
            next: { title: 'Mr. Speed - Eddie Kramer 2026 Mix', artist: 'KISS' },
        };
        const script =
            "That Ghost track was totally enchanting, you guys, honestly. It felt a little bit like the way Damien from Accounts looked at me during our second date at that little bistro near the Lake of Fire, right before he totally stopped replying on Thursday. [sigh] I'm working on me. Ghost is next, with Dance Macabre.";

        expect(readAnswer(script, { cues })).toBeUndefined();
        expect(readAnswer('Madhouse is up next, so hold on.', { cues: between })).toBeUndefined();
        expect(readAnswer("Madhouse's coming up, and it does not knock.", { cues: between })).toBeUndefined();
        expect(readAnswer('Anthrax are coming your way.', { cues: between })).toBeUndefined();
    });

    it('takes the name-first forward cue of the record actually coming up', () => {
        // The two correct breaks either side of it on 22 November, in the same word order.
        const reaper = {
            previous: { title: 'Over the Mountain', artist: 'Ozzy Osbourne' },
            next: { title: "(Don't Fear) The Reaper", artist: 'Blue Öyster Cult' },
        };

        expect(readAnswer('Blue Öyster Cult is next, and that lovely melody is playing right now.', { cues: reaper })).toBeDefined();
        expect(readAnswer('Iron Maiden is coming up next, and it is so flattering.', { cues: between })).toBeDefined();
    });

    it('does not read a possessive or "next to" as a forward cue', () => {
        expect(readAnswer("Anthrax's next record took them four years, and Iron Maiden never waited that long.", { cues: between })).toBeDefined();
        expect(readAnswer('Madhouse is next to nothing in this town for sheer nerve. Run to the Hills now.', { cues: between })).toBeDefined();
    });

    it('does not read "just" as a back-announce unless a past tense or "now" follows it', () => {
        const script = 'Run to the Hills, just the thing for a Friday, and Run to the Hills is just about to start.';

        expect(readAnswer(script, { cues: between })).toBe(script);
    });

    it('leaves the forward lines the live bulletins and weather actually said', () => {
        // Every one of these would have been refused once one-record kinds were judged, measured
        // against the station's script history on 25 September. None is a back-announce.
        expect(
            readAnswer('Rain later. Following that is Primus’ “Wynona’s Big Brown Beaver.”', {
                cues: { next: { title: 'Wynona’s Big Brown Beaver', artist: 'Primus' } },
            }),
        ).toBeDefined();
        expect(
            readAnswer('That is all for now. Next: Bring The Noise by Anthrax.', { cues: { next: { title: 'Bring The Noise', artist: 'Anthrax' } } }),
        ).toBeDefined();
        expect(
            readAnswer('Now, back with a track that’s sure to keep you moving, “I’m Broken” by Pantera.', {
                cues: { next: { title: 'I’m Broken', artist: 'Pantera' } },
            }),
        ).toBeDefined();
    });

    it('reads "that\'s" with a forward frame in the same breath as the forward cue it is', () => {
        const script = "That's Run to the Hills coming up next, and it has outlived every critic it ever had.";

        expect(readAnswer(script, { cues: between })).toBe(script);
        expect(readAnswer(script, { cues: { next: hills } })).toBe(script);
    });

    it('says which fault it was, and says it in terms of the listener', () => {
        const script = 'That was Iron Maiden’s “Run to the Hills,” and what a way to go out.';
        const declined = writeDecline(script, { cues: between });

        expect(declined?.fault).toBe('cued-wrong');
        expect(declined?.reason).toMatch(/wrong side of the break/i);
    });

    it('reports naming nothing ahead of cueing wrongly, because it is the more basic fault', () => {
        const declined = writeDecline('Tonight the groove lands, friend.', { names: [madhouse, hills], cues: between });

        expect(declined?.fault).toBe('named-nothing');
    });
});

// The prompt states the half of the day and mostly gets it, and the times it does not are all the
// same word. See `contradictsDayPart` for the count; this is the half that makes the station act on
// it, and the reason it declines rather than re-drafting is the one every guard here runs on — the
// floor speaks in the same character and gets there at once.
describe('readAnswer, against the half of the day it was told', () => {
    const at = (hour: number) => dayPart(Date.UTC(2026, 7, 13, hour, 30), 'UTC');

    it('asks nothing of a break that was never told what time it was', () => {
        // Which was every ordinary talk break until the planner started stamping `airsAt`, and is
        // still the state of a break planted past the end of the projection.
        const script = 'Tonight we are back to back, and it does not let up.';

        expect(readAnswer(script, {})).toBe(script);
    });

    it('declines a break that calls the afternoon tonight', () => {
        expect(readAnswer('Tonight we are back to back, and it does not let up.', { dayPart: at(14) })).toBeUndefined();
    });

    it('takes an evening called tonight, which is a presenter choosing their own words', () => {
        const script = 'Tonight we are back to back, and it does not let up.';

        expect(readAnswer(script, { dayPart: at(20) })).toBe(script);
    });

    it('says which fault it was, in terms of the listener who can see out of a window', () => {
        const declined = writeDecline('Tonight we are back to back.', { dayPart: at(9) });

        expect(declined?.fault).toBe('wrong-daypart');
        expect(declined?.reason).toMatch(/wrong half of the day/i);
    });

    // The sentence alone sent an operator to read raw answers one at a time to learn which of four
    // words did it, and only while `llm.captureWrites` happened to be on. `conspiracy` spent months
    // at a third of its breaks on the floor with this among the leaders and nothing in the record
    // said whether that was one habit or four.
    it('names the word it caught, so the row says which of the four it was', () => {
        const declined = writeDecline('Tonight we are back to back.', { dayPart: at(9) });

        expect(declined?.reason).toContain('it said "tonight"');
    });

    // The second ask reads the word back out of the sentence, so the sentence's shape is a contract
    // between the two and this is where it is held.
    it('gives the caught word back to whoever reads the reason', () => {
        const declined = writeDecline('Tonight we are back to back.', { dayPart: at(9) });

        expect(saidIn(declined?.reason ?? '')).toBe('tonight');
    });

    it('gives back nothing for a reason that caught no wording', () => {
        expect(saidIn(writeDecline('', {})?.reason ?? '')).toBeUndefined();
        expect(saidIn('')).toBeUndefined();
    });

    // A record's name is full of words that say what time it is, and back-announcing one says
    // nothing whatsoever about the moment. Refusing these would cost the station the model's
    // sentence for naming the record it was handed, which is the failure every guard in this file
    // is written to avoid.
    describe('with the names of the records it was shown taken out first', () => {
        const tonight = { title: 'Tonight, Tonight', artist: 'The Smashing Pumpkins' };
        const glory = { title: "(What's the Story) Morning Glory?", artist: 'Oasis' };
        const midnight = { title: 'Midnight Train to Georgia', artist: 'Gladys Knight & the Pips' };

        it('takes a morning break that back-announced a record called Tonight, Tonight', () => {
            const script = 'That was Tonight, Tonight, from The Smashing Pumpkins.';

            expect(readAnswer(script, { dayPart: at(9), names: [tonight] })).toBe(script);
        });

        it('takes an evening break that named Morning Glory', () => {
            const script = "Next, Oasis, with (What's the Story) Morning Glory?";

            expect(readAnswer(script, { dayPart: at(20), names: [glory] })).toBe(script);
        });

        // Already live before the daypart words were widened: `namesWrongTimeOfDay` matches
        // `midnight` as a bare word, so this break was refused for naming its own record.
        it('takes a midday break that named Midnight Train to Georgia', () => {
            const script = 'That was Midnight Train to Georgia, from Gladys Knight & the Pips.';

            expect(readAnswer(script, { moment: moment(12), names: [midnight] })).toBe(script);
        });

        it('still refuses the same break when the word was not the record it was shown', () => {
            expect(readAnswer('Tonight we are back to back, and it does not let up.', { dayPart: at(9), names: [glory] })).toBeUndefined();
        });

        it('asks the same question of a break shown no records at all', () => {
            // A welcome and a bulletin populate no names, so nothing about them changes.
            expect(readAnswer('Tonight we are back to back, and it does not let up.', { dayPart: at(9) })).toBeUndefined();
        });
    });

    it('names the word for the time-of-day half too, which is a different fix', () => {
        // A model reaching for `tonight` in the morning and one saying `midday` at half past four
        // are one fault to a listener and two different things to change.
        const declined = writeDecline('Welcome to your midday news blast.', { moment: moment(16) });

        expect(declined?.reason).toContain('it said "midday"');
    });

    // Of 50 breaks `conspiracy` lost to `out-of-character` in three days, 5 had written the character
    // and put it past the ceiling: the first marker at word 50, 64, 75, 98 and 163 of answers running
    // 82 to 173 words. Reported as out-of-character they send an operator to a sheet that is working.
    describe('when the ceiling is what took the character', () => {
        const sheet = { dictionMarkers: ['the greys'] };
        const short = { maxWords: 12, persona: sheet };
        // Eleven words of plain English, then the character. The trim keeps the first sentence, which
        // is inside the ceiling and over the share floor, and the marker goes with the rest.
        const CHARACTER_AT_THE_END = 'The record you just heard came out in a quiet week. Then the greys took me.';

        it('says the ceiling took it, not that the sheet is not being read', () => {
            const declined = writeDecline(CHARACTER_AT_THE_END, short);

            expect(declined?.fault).toBe('character-trimmed');
            expect(declined?.reason).toMatch(/past the word ceiling/i);
        });

        it('still says out-of-character when the answer never had any', () => {
            const answer = 'The record you just heard came out in a quiet week. Nobody made much of it at all.';

            expect(writeDecline(answer, short)?.fault).toBe('out-of-character');
        });

        it('still says out-of-character when nothing was trimmed at all', () => {
            expect(writeDecline('A tidy little line about a record.', { persona: sheet })?.fault).toBe('out-of-character');
        });

        // It is a change of what the row says and not of what airs: the character the listener would
        // have heard is still absent from the words that would have gone out.
        it('refuses the break either way', () => {
            expect(readAnswer(CHARACTER_AT_THE_END, short)).toBeUndefined();
        });
    });

    it('leaves every other fault’s sentence exactly as it was', () => {
        // The word is appended for the one fault whose sentence cannot be acted on without it. A
        // break that named no record already says where to look.
        const declined = writeDecline('A pleasant enough record, and that is all there is to say.', {
            names: [{ title: 'Solid Air', artist: 'John Martyn' }],
        });

        expect(declined?.fault).toBe('named-nothing');
        expect(declined?.reason).not.toContain('it said');
    });

    // The half a stretch cannot reach. "Midday" is the afternoon at ten past twelve and still the
    // afternoon at half past four, so the check above passes both — and the second one aired.
    const moment = (hour: number) => ({ at: Date.UTC(2026, 7, 13, hour, 30), zone: 'UTC' });

    it('declines a break that calls half past four midday', () => {
        expect(readAnswer('Welcome to your midday news blast.', { dayPart: at(16), moment: moment(16) })).toBeUndefined();
    });

    it('takes the same words in the middle of the day', () => {
        const script = 'Welcome to your midday news blast.';

        expect(readAnswer(script, { dayPart: at(12), moment: moment(12) })).toBe(script);
    });

    it('asks nothing of it without the moment, exactly as it asks nothing without the daypart', () => {
        const script = 'Welcome to your midday news blast.';

        expect(readAnswer(script, { dayPart: at(16) })).toBe(script);
    });

    it('calls it the same fault, because a listener hears one thing either way', () => {
        const declined = writeDecline('Welcome to your midday news blast.', { moment: moment(16) });

        expect(declined?.fault).toBe('wrong-daypart');
    });

    // The third question, which the audition at a quarter to four passed twice. See `namesWrongSky`.
    describe('when the sky is what said the time', () => {
        const glycerine = { title: 'Glycerine - 2014 Remastered', artist: 'Bush' };
        const nightMoves = { title: 'Night Moves', artist: 'Bob Seger' };

        it('declines night falling in the afternoon, and names the words', () => {
            const declined = writeDecline('Night falls, my listeners—Bush’s “Glycerine” rolls in.', { moment: moment(15), names: [glycerine] });

            expect(declined?.fault).toBe('wrong-daypart');
            expect(declined?.reason).toContain('it said "night falls"');
        });

        it('takes the same break in the evening', () => {
            const script = 'Night falls, my listeners—Bush’s “Glycerine” rolls in.';

            expect(readAnswer(script, { dayPart: at(20), moment: moment(20), names: [glycerine] })).toBe(script);
        });

        // The name comes out before the sky is read, as it does for every other clock word.
        it('takes a break that opens on a record it was shown called Night Moves', () => {
            const script = 'Night Moves, from Bob Seger. That one still stings.';

            expect(readAnswer(script, { moment: moment(15), names: [nightMoves] })).toBe(script);
            // And the name is the whole of why: unshown, the title reads as night moving now.
            expect(readAnswer(script, { moment: moment(15) })).toBeUndefined();
        });

        // The name stripping used to hand back bare words with every stop gone, and an opener cannot
        // be found in a script with no sentences left in it.
        it('still finds a sentence opening on the sky after a name was taken out in front of it', () => {
            const declined = writeDecline('That was Glycerine, from Bush. Sunrise bleeds through the static.', {
                moment: moment(15),
                names: [{ title: 'Glycerine', artist: 'Bush' }],
            });

            expect(declined?.reason).toContain('it said "sunrise bleeds"');
        });
    });

    it('reports naming nothing ahead of the daypart, because it is the more basic fault', () => {
        // The two orders in `readAnswer` and `writeDecline` have to stay one story, and this is the
        // assertion that holds them together at the position the new check was inserted at.
        const declined = writeDecline('Tonight the groove lands, friend.', {
            names: [{ title: 'Madhouse', artist: 'Anthrax' }],
            dayPart: at(9),
        });

        expect(declined?.fault).toBe('named-nothing');
    });
});

describe('readAnswer, against a persona', () => {
    const pirate = { dictionMarkers: ['ye', 'aye', 'matey', "in'", 'hearty'] };

    it('declines a good line that came back in plain English', () => {
        // The one failure a sheet's diction is asked for, and the one a model handed a page of
        // content rules actually makes. The floor underneath speaks in the same character, so
        // declining costs the station nothing.
        expect(readAnswer('That was Solid Air, from John Martyn.', { persona: pirate })).toBeUndefined();
    });

    it('takes one that stayed in dialect', () => {
        const script = "Aye, ye just heard Solid Air, and there be more comin'.";

        expect(readAnswer(script, { persona: pirate })).toBe(script);
    });

    it('accepts anything from a sheet that named no markers, which made no checkable claim', () => {
        expect(readAnswer('That was Solid Air.', { persona: { diction: ['Ye for you'] } })).toBe('That was Solid Air.');
    });

    // A pasted signature is the evidence the marker check counts, so a break that was plain English
    // plus a quoted sign-off passed every time. See `characterFault`.
    it('declines a signature the station has just used, and takes the same one when it has not', () => {
        const sheet = { ...pirate, catchphrases: ['Arrr, and there it goes'] };
        const script = 'Ye just heard Solid Air. Arrr, and there it goes.';

        expect(readAnswer(script, { persona: sheet, recent: ['Aye. Arrr, and there it goes.'] })).toBeUndefined();
        expect(readAnswer(script, { persona: sheet, recent: ['Aye, that were Pink Moon, matey.'] })).toBe(script);
    });

    it('declines a line lifted out of the sheet’s own examples', () => {
        const sheet = { ...pirate, samples: ['Aye, ye just heard the best thing on this ship all night.'] };

        expect(readAnswer('Aye, ye just heard the best thing on this ship all night.', { persona: sheet })).toBeUndefined();
    });

    it('declines wording the sheet forbids, which was sent on every prompt and read back on none', () => {
        const sheet = { ...pirate, avoid: ['buckle up'] };

        expect(readAnswer('Aye, matey — buckle up.', { persona: sheet })).toBeUndefined();
    });

    // Garth's sheet forbids "[sigh]" and six of his talk breaks aired sighing on 2026-10-21: the
    // character check read the words with the cues taken out, so a cue could never match.
    it('declines a cue the sheet forbids, and keeps the same cue under a sheet that allows it', () => {
        const script = 'Aye, that were Solid Air. [sigh] Ye know it, matey.';

        expect(readAnswer(script, { persona: { ...pirate, avoid: ['[sigh]'] } })).toBeUndefined();
        expect(readAnswer(script, { persona: pirate })).toBe(script);
    });
});

// Everything about what survives from a model's answer. The budget TRIMS rather than declines, which
// is `overusedWords`' argument: the words are fine and only the notation is excessive, so refusing
// would cost the station a good sentence over punctuation.
describe('readAnswer, against the one thing that is not words', () => {
    it('keeps a reaction the station performs', () => {
        expect(readAnswer('That was Solid Air. [laugh] Still no idea.')).toBe('That was Solid Air. [laugh] Still no idea.');
    });

    it('still strips a stage direction, which is what the sparing is carved out of', () => {
        // The failure that put the stripping there in the first place: `[warmly]` read out loud.
        // Only four spellings have an engine behind them.
        expect(readAnswer('[warmly] That was Solid Air.')).toBe('That was Solid Air.');
    });

    it('keeps only the first when the model got carried away', () => {
        // The engine's own demo scripts run about one per sentence. On a 28-word median break that
        // is a presenter performing continuously instead of talking.
        expect(readAnswer('[sigh] Well. [laugh] Anyway. [gasp] Look.')).toBe('[sigh] Well. Anyway. Look.');
    });

    it('normalises the case, since the engine is given one spelling', () => {
        expect(readAnswer('[LAUGH] That was Solid Air.')).toBe('[laugh] That was Solid Air.');
    });

    it('does not let a reaction spend one of the break’s words', () => {
        // Small until it is the word that tips a good script over, and a break refused for length it
        // did not have is exactly what the ceiling was measured to avoid.
        const atTheCeiling = Array.from({ length: DEFAULT_MAX_WORDS }, (_unused, index) => `word${index}`).join(' ');

        expect(readAnswer(`[laugh] ${atTheCeiling}`, { maxWords: DEFAULT_MAX_WORDS })).toBe(`[laugh] ${atTheCeiling}`);
    });

    it('does not let a reaction stand in for naming a record', () => {
        // `namedRecordIn` would otherwise be handed a token no record can ever match, which is
        // harmless here and would be a silent pass if the words were judged with notation in them.
        expect(readAnswer('[laugh] Anyway, that is the hour.', { names: [{ title: 'Solid Air', artist: 'John Martyn' }] })).toBeUndefined();
    });
});

// The mark comes off before anything reads the answer, and only when it is the first thing the model
// said and a word it was offered. Everything else is left for the tidying, which strips it: the worst
// a stray mark can do is be deleted, never be read out.
describe('liftDelivery', () => {
    const both: SpeechDelivery[] = ['hushed', 'frantic'];

    it('lifts an offered reading off the front, and hands back the words without it', () => {
        expect(liftDelivery('[hushed] Something is out there.', both)).toEqual({ text: 'Something is out there.', delivery: 'hushed' });
    });

    it('reads the mark whatever case it was written in', () => {
        expect(liftDelivery('[Frantic] Go, go, go.', both)).toEqual({ text: 'Go, go, go.', delivery: 'frantic' });
    });

    it('finds it after any reasoning the model put in front of it', () => {
        expect(liftDelivery('<think>A quiet one, I think.</think>\n[hushed] Still here.', both)).toEqual({ text: 'Still here.', delivery: 'hushed' });
    });

    it('leaves a reading it did not offer where it is, for the tidying to strip', () => {
        const lifted = liftDelivery('[frantic] Go.', ['hushed']);

        expect(lifted).toEqual({ text: '[frantic] Go.' });
        expect(readAnswer(lifted.text)).toBe('Go.');
    });

    it('offers nothing and lifts nothing for an engine that performs none', () => {
        expect(liftDelivery('[hushed] Still here.', [])).toEqual({ text: '[hushed] Still here.' });
        expect(readAnswer('[hushed] Still here.')).toBe('Still here.');
    });

    it('ignores a mark anywhere but the start, since a delivery is the whole break', () => {
        const lifted = liftDelivery('Still here. [hushed] Listening.', both);

        expect(lifted.delivery).toBeUndefined();
        expect(readAnswer(lifted.text)).toBe('Still here. Listening.');
    });

    it('is not fooled by a reaction or a word that is not a reading', () => {
        expect(liftDelivery('[laugh] That was Solid Air.', both)).toEqual({ text: '[laugh] That was Solid Air.' });
        expect(liftDelivery('[whispered] Still here.', both)).toEqual({ text: '[whispered] Still here.' });
    });

    it('leaves a reaction straight after the mark for the reaction rules to judge', () => {
        expect(liftDelivery('[hushed] [sigh] Still here.', both)).toEqual({ text: '[sigh] Still here.', delivery: 'hushed' });
    });
});

describe('readAnswer', () => {
    it('takes an ordinary answer as it is', () => {
        expect(readAnswer('That was Solid Air, from John Martyn.')).toBe('That was Solid Air, from John Martyn.');
    });

    it('refuses at the ceiling it was given, which is what a rung moves', () => {
        // The same fifty words either way. The persona did not make the answer acceptable; the
        // ceiling the writer built from `maxWordsFor` did, and if the two ever come apart this is
        // the case that fails rather than a station quietly falling to its phrasings.
        const rambling = Array.from({ length: 50 }, (_unused, index) => `word${index}`).join(' ');

        expect(readAnswer(rambling, { maxWords: DEFAULT_MAX_WORDS })).toBeUndefined();
        expect(readAnswer(rambling, { maxWords: maxWordsFor({ persona: { style: 'a shock jock', latitude: 'loose' } }, TALK_BREAK_SHAPE) })).toBe(
            rambling,
        );
    });

    it('unwraps a script the model put in quotation marks', () => {
        expect(readAnswer('"That was Solid Air."')).toBe('That was Solid Air.');
        expect(readAnswer('“That was Solid Air.”')).toBe('That was Solid Air.');
    });

    it('leaves a quotation INSIDE a script alone', () => {
        // The station quoting a lyric is a script; the model quoting itself is not. Only a pair
        // wrapping the whole thing is the second one.
        expect(readAnswer('He called it "the best thing I ever wrote".')).toBe('He called it "the best thing I ever wrote".');
    });

    it('drops a speaker label', () => {
        expect(readAnswer('DJ: That was Solid Air.')).toBe('That was Solid Air.');
        expect(readAnswer('Host: That was Solid Air.')).toBe('That was Solid Air.');
    });

    it('drops stage directions wherever they are', () => {
        expect(readAnswer('[warmly] That was Solid Air. *sighs*')).toBe('That was Solid Air.');
        expect(readAnswer('That was Solid Air. (laughs) Lovely.')).toBe('That was Solid Air. Lovely.');
    });

    it('keeps a parenthetical that is part of the sentence', () => {
        expect(readAnswer('That was Solid Air (the title track), from John Martyn.')).toBe('That was Solid Air (the title track), from John Martyn.');
    });

    it('takes what follows a reasoning model thinking out loud', () => {
        expect(readAnswer('<think>I should mention both records</think>That was Solid Air.')).toBe('That was Solid Air.');
    });

    it('declines an answer that is nothing but furniture', () => {
        expect(readAnswer('   ')).toBeUndefined();
        expect(readAnswer('[silence]')).toBeUndefined();
    });

    it('declines an answer that ran long with nothing whole to keep short of the ceiling', () => {
        // One unbroken sentence, which is the case the ceiling still refuses: the only cut available
        // is mid-clause, and that is a worse thing to air than the floor's correct line.
        const rambling = Array.from({ length: DEFAULT_MAX_WORDS + 5 }, () => 'word').join(' ');

        expect(readAnswer(rambling)).toBeUndefined();
    });

    it('accepts an answer right at the ceiling', () => {
        const exact = Array.from({ length: DEFAULT_MAX_WORDS }, () => 'word').join(' ');

        expect(readAnswer(exact)).toBe(exact);
    });
});

/**
 * The ceiling as a CUT, which is a reversal and was measured rather than reasoned: of the six answers
 * this station ever refused for length, every one had made its point and then padded, so what the old
 * rule threw away was the eighty good words in front of "make of that what you will".
 */
describe('readAnswer, past the ceiling', () => {
    /** One sentence of exactly `words` words, beginning with a capital so a boundary is findable. */
    const sentence = (index: number, words: number): string => `Sentence ${index} ${Array.from({ length: words - 3 }, () => 'word').join(' ')} here.`;

    const rambled = [1, 2, 3, 4, 5].map(index => sentence(index, 10)).join(' ');
    const kept = [1, 2, 3, 4].map(index => sentence(index, 10)).join(' ');

    it('cuts back to the last whole sentence that fits', () => {
        expect(readAnswer(rambled)).toBe(kept);
    });

    it('reports nothing refused about an answer it merely cut', () => {
        expect(writeDecline(rambled, {})).toBeUndefined();
    });

    it('cuts at the ceiling the writer built rather than the default', () => {
        expect(readAnswer(rambled, { maxWords: DEFAULT_MAX_WORDS * 2 })).toBe(rambled);
    });

    // A trim keeps the words in FRONT of the overrun, which only reads as the break the model wrote
    // while there is a break left. An opening clause is worth less than the floor's whole sentence.
    it('declines a trim so short it is no longer the break the model wrote', () => {
        const frontloaded = `${sentence(1, 5)} ${sentence(2, 60)}`;

        expect(readAnswer(frontloaded)).toBeUndefined();
        expect(writeDecline(frontloaded, {})?.fault).toBe('ran-long');
    });

    // An outro names the next record in its closing line, which is exactly the sentence a front-keeping
    // trim throws away. Measured on the live station: an 83-word break on an 80-word ceiling lost
    // "Walk by Pantera." and was then refused as having named nothing.
    describe('when the only record is named in the tail', () => {
        const madhouse = { title: 'Madhouse', artist: 'Anthrax' };
        const closing = 'That was Madhouse, from Anthrax.';
        const named = `${[1, 2, 3, 4].map(index => sentence(index, 10)).join(' ')} ${closing}`;

        it('cuts in front of the naming sentence instead, so the name airs', () => {
            expect(readAnswer(named, { names: [madhouse] })).toBe(`${[1, 2, 3].map(index => sentence(index, 10)).join(' ')} ${closing}`);
            expect(writeDecline(named, { names: [madhouse] })).toBeUndefined();
        });

        it('drops everything after the naming sentence, as the ordinary trim does', () => {
            const trailing = `${named} ${sentence(9, 10)}`;

            expect(readAnswer(trailing, { names: [madhouse] })).toBe(`${[1, 2, 3].map(index => sentence(index, 10)).join(' ')} ${closing}`);
        });

        it('says the cut was not at the end', () => {
            expect(writeTrim(named, { names: [madhouse] })?.reason).toMatch(/keep the one naming a record/);
        });

        // Still the words that air being judged: when no cut can keep the name, the break was too long
        // to say, and that is what the row should say rather than blaming the model for naming nothing.
        it('declines as too long when the name cannot be kept within the ceiling', () => {
            const longName = `${sentence(1, 30)} ${sentence(2, 10)} That was Madhouse, from Anthrax, ${Array.from({ length: 10 }, () => 'and').join(' ')} more.`;

            expect(readAnswer(longName, { names: [madhouse] })).toBeUndefined();
            expect(writeDecline(longName, { names: [madhouse] })?.fault).toBe('ran-long');
        });
    });

    // The same outro with the last record back-announced up front, so the front cut still names
    // something and the rescue above never fires. Measured on an audition: seven of ten breaks aired
    // introducing nothing, every one of them having named the next record in a closing line the cut
    // threw away.
    describe('when the next record is named only in the tail', () => {
        const sandman = { title: 'Enter Sandman', artist: 'Metallica' };
        const symphony = { title: 'Symphony Of Destruction', artist: 'Megadeth' };
        const guard = { names: [sandman, symphony], cues: { previous: sandman, next: symphony } };
        const opening = 'That was Enter Sandman, from Metallica.';
        const handOff = 'The next vintage from my cellar is Symphony Of Destruction by Megadeth.';
        const middle = (count: number): string => Array.from({ length: count }, (_, index) => sentence(index + 2, 10)).join(' ');
        const outro = `${opening} ${middle(4)} ${handOff}`;

        it('cuts in front of the hand-off instead, so the next record is introduced', () => {
            expect(readAnswer(outro, guard)).toBe(`${opening} ${middle(2)} ${handOff}`);
            expect(writeDecline(outro, guard)).toBeUndefined();
            expect(writeTrim(outro, guard)?.reason).toMatch(/keep the one naming a record/);
        });

        // Megadeth into Megadeth: the artist alone in the back-announce must not read as the next
        // record named, or the hand-off is dropped for a name it never said.
        it('tells two records by one artist apart by the title', () => {
            const hangar = { title: 'Hangar 18', artist: 'Megadeth' };
            const sameArtist = { names: [hangar, symphony], cues: { previous: hangar, next: symphony } };
            const back = 'That was Hangar 18, from Megadeth.';

            expect(readAnswer(`${back} ${middle(4)} ${handOff}`, sameArtist)).toBe(`${back} ${middle(2)} ${handOff}`);
        });

        // The front cut is a whole break that names a record, so it is not refused for a hand-off
        // that could never have fitted.
        it('keeps the ordinary cut when the hand-off cannot fit', () => {
            const longHandOff = `Next is Symphony Of Destruction by Megadeth, ${Array.from({ length: 40 }, () => 'and').join(' ')} more.`;

            expect(readAnswer(`${opening} ${middle(4)} ${longHandOff}`, guard)).toBe(`${opening} ${middle(3)}`);
        });

        it('leaves a kind that does not have to name its records to the ordinary cut', () => {
            const unnamed = { cues: guard.cues };

            expect(readAnswer(outro, unnamed)).toBe(`${opening} ${middle(3)}`);
        });
    });

    describe('writeTrim', () => {
        it('counts what was kept and what came off', () => {
            expect(writeTrim(rambled, {})).toMatchObject({ kept: 40, dropped: 10 });
            expect(writeTrim(rambled, {})?.reason).toMatch(/10 words past the word ceiling/);
        });

        it('says nothing about an answer that was left alone', () => {
            expect(writeTrim('That was Solid Air, from John Martyn.', {})).toBeUndefined();
        });

        // A decline is not a trim. That break never aired, and `writeDecline` has the whole story.
        it('says nothing about an answer that was refused', () => {
            expect(writeTrim(Array.from({ length: DEFAULT_MAX_WORDS + 5 }, () => 'word').join(' '), {})).toBeUndefined();
        });
    });
});

// The reason that reaches `script_history.reason` and the log beside it. It exists because the row
// could not tell a 203-word bulletin from a model that answered with nothing: both were reported as
// the writer having had nothing to say, and only one of them is about a ceiling.
describe('readAnswer, against a record credited to its own title', () => {
    const pigs = { title: 'War Pigs', artist: 'Black Sabbath' };
    const bible = { title: 'Bible Black', artist: 'Heaven & Hell' };
    const names = [pigs, bible];

    it('declines "Artist by Title", the break that aired on 10 October', () => {
        const script = 'The leaders are all bad news, baby! Black Sabbath by War Pigs.';

        expect(readAnswer(script, { names })).toBeUndefined();
        expect(writeDecline(script, { names })).toMatchObject({ fault: 'swapped-credit' });
        expect(saidIn(writeDecline(script, { names })?.reason ?? '')).toBe('black sabbath by war pigs');
    });

    it('takes the record the right way round, or with no "by" at all', () => {
        for (const script of [
            'That was War Pigs by Black Sabbath.',
            'Black Sabbath, War Pigs. Up next, Bible Black.',
            "Black Sabbath's War Pigs, still loud.",
        ]) {
            expect(readAnswer(script, { names }), script).toBe(script);
        }
    });

    it('catches either record, and a title as it is read', () => {
        const reissue = { title: 'Tornado Of Souls - 2004 Remix', artist: 'Megadeth' };

        expect(swappedCreditIn('Up next, Heaven & Hell by Bible Black.', names)).toBe('heaven hell by bible black');
        expect(swappedCreditIn('Megadeth by Tornado Of Souls, loud.', [reissue])).toBe('megadeth by tornado of souls');
    });

    it('leaves a self-titled record alone, since there is no wrong way round to say it', () => {
        const selfTitled = { title: 'Black Sabbath', artist: 'Black Sabbath' };

        expect(swappedCreditIn('Black Sabbath by Black Sabbath, where it all began.', [selfTitled])).toBeUndefined();
    });

    it('asks nothing outside English, where "by" is not the word', () => {
        const script = 'Black Sabbath by War Pigs.';

        expect(readAnswer(script, { names, language: 'de' })).toBe(script);
    });
});

describe('writeDecline', () => {
    const pirate = { dictionMarkers: ['ye', 'aye', 'matey'] };

    it('says nothing at all about an answer the station can say', () => {
        expect(writeDecline('Aye, that were Solid Air, matey.', { persona: pirate })).toBeUndefined();
    });

    it('tells an empty answer apart from one that ran long', () => {
        const rambling = Array.from({ length: DEFAULT_MAX_WORDS + 5 }, () => 'word').join(' ');

        expect(writeDecline('   ', {})?.fault).toBe('nothing-said');
        expect(writeDecline(rambling, {})?.fault).toBe('ran-long');
    });

    it('honours the caller’s own ceiling rather than the default', () => {
        const long = Array.from({ length: DEFAULT_MAX_WORDS + 5 }, () => 'word').join(' ');

        expect(writeDecline(long, { maxWords: DEFAULT_MAX_WORDS * 2 })).toBeUndefined();
    });

    // In `readAnswer`'s own order, so the reason is what actually happened: a script the station was
    // never going to say is not worth asking whether it was in character.
    it('reports the length before the character, for an answer that failed both', () => {
        const plain = Array.from({ length: DEFAULT_MAX_WORDS + 5 }, () => 'word').join(' ');

        expect(writeDecline(plain, { persona: pirate })?.fault).toBe('ran-long');
    });

    it('names which character fault it was, for one the station could otherwise have said', () => {
        expect(writeDecline('That was Solid Air, from John Martyn.', { persona: pirate })?.fault).toBe('out-of-character');
        expect(writeDecline('Aye, matey, buckle up.', { persona: { ...pirate, avoid: ['buckle up'] } })?.fault).toBe('avoided-wording');
    });

    describe('with subjects kept apart', () => {
        const believer = { ...pirate, exclusiveSubjects: ['bigfoot, sasquatch', 'moon, soundstage'] };

        it('names the two subjects a script mixed, so an operator knows which pair to read for', () => {
            const decline = writeDecline('Aye, bigfoot on a soundstage, matey.', { persona: believer });

            expect(decline?.fault).toBe('mixed-subjects');
            expect(decline?.reason).toMatch(/"bigfoot" and "moon"/);
        });

        // "Pink Moon" is the record, not the presenter bringing up the moon.
        it('does not count a subject word that is only there inside a record name', () => {
            expect(
                writeDecline('Aye, that were Pink Moon, matey, and bigfoot were humming it.', { persona: believer, names: [previous, next] }),
            ).toBeUndefined();
        });
    });

    it('carries a sentence an operator can read beside the fault', () => {
        expect(writeDecline('   ', {})?.reason).toMatch(/nothing/i);
        expect(writeDecline(Array.from({ length: 99 }, () => 'word').join(' '), {})?.reason).toMatch(/word ceiling/i);
    });
});

// The music path's answer to `inventedFigure`, and it exists because the prompt has been asking for
// this in words the whole time with nothing reading the reply. Every claim below is a shape this
// station actually aired: "formed in Hannover nineteen sixty-five", "The band born in Brooklyn,
// 1989", "born in Ho-Ho-Kus back in nineteen seventy-two", "launched in Los Angeles back in two
// thousand". All four are true in the world and none was in the notes, which is the point — the
// station cannot tell a model's good recall from its bad, and the same mechanism produced "a band
// born in Los Angeles in eight-twenty-three".
describe('readAnswer, against the years it was given', () => {
    const dated = { title: 'Solid Air', artist: 'John Martyn', year: 1973 };
    const pirate = { dictionMarkers: ['ye', 'aye', 'matey'] };

    it('asks nothing of a guard that names no permitted years, like every other field here', () => {
        const script = 'That was Solid Air, from John Martyn, recorded in 1965.';

        expect(readAnswer(script, {})).toBe(script);
    });

    it('keeps a year it was actually listed', () => {
        const script = 'That was Solid Air, from John Martyn. Nineteen seventy-three, and it has not aged a day.';

        expect(readAnswer(script, { years: [1973], names: [dated] })).toBe(script);
    });

    it('declines a year it was never given, in digits', () => {
        expect(readAnswer('That was Solid Air, from John Martyn, and the band formed in 1965.', { years: [1973], names: [dated] })).toBeUndefined();
    });

    // The half `inventedFigure` documents itself as doing without. Of the four dates this station
    // aired ungrounded, three were words and one was digits.
    it('declines a year it was never given, spoken as words', () => {
        const guard = { years: [1973], names: [dated] };

        expect(readAnswer('Solid Air there. They formed in Hannover nineteen sixty-five.', guard)).toBeUndefined();
        expect(readAnswer('Solid Air there, from a band that launched back in two thousand.', guard)).toBeUndefined();
        expect(readAnswer('Solid Air there. Born in Ho-Ho-Kus back in nineteen seventy-two.', guard)).toBeUndefined();
    });

    // An empty permitted set is the statement a factless break makes, and it is the sentence the
    // prompt already puts in front of the model: the station knows nothing about this record beyond
    // what is listed, so every year in the answer is one the model brought with it.
    it('refuses every year when the station was given none', () => {
        expect(readAnswer('That was Solid Air, from John Martyn, out in 1973.', { years: [], names: [dated] })).toBeUndefined();
    });

    // A record's name is full of digits for the same reason it is full of words about the time, and
    // `Miami Nights 1984` is an artist on this station rather than a hypothetical.
    it('takes the record names out first, so a title full of digits is not a claim about a date', () => {
        const nineteen = { title: '1979', artist: 'The Smashing Pumpkins' };
        const miami = { title: 'Early Summer', artist: 'Miami Nights 1984' };
        const script = 'That was 1979, from The Smashing Pumpkins. Next, Early Summer, from Miami Nights 1984.';

        expect(readAnswer(script, { years: [], names: [nineteen, miami] })).toBe(script);
    });

    // The album is on the prompt, so a break may repeat it, and refusing that would be the station
    // refusing its own note. Permitted rather than stripped: see `permittedYears`.
    it('keeps a year that was in the album it was shown', () => {
        const ozzy = { title: 'Crazy Train', artist: 'Ozzy Osbourne', album: 'Blizzard Of Ozz (40th Anniversary Expanded Edition)', year: 2020 };
        const script = 'Crazy Train there, from Ozzy Osbourne, off the Blizzard Of Ozz 40th Anniversary Expanded Edition.';

        expect(readAnswer(script, { years: permittedYears([ozzy]), names: [ozzy] })).toBe(script);
    });

    // Found by replaying the check over what this station has already aired: 5 of the 23 breaks it
    // refused were the paranormal host telling his own seeded story, which opens "Nineteen
    // ninety-seven. I was driving home". The prompt prints that story and the sheet asks him to
    // bring it up, so refusing the break is the station asking for something and then declining a
    // script for doing it.
    it('keeps a year the station itself put in the prompt, which is the persona telling its own story', () => {
        const story = 'Nineteen ninety-seven. I was driving home, past the last streetlight, and there were three of them over the road.';
        const script = 'Solid Air there. It takes me back to nineteen ninety-seven, my friends, and the four hours I never got back.';

        expect(readAnswer(script, { years: permittedYears([dated], undefined, [story]), names: [dated] })).toBe(script);
    });

    it('keeps a year a supplied fact carried, which is what makes this a bargain rather than a trick', () => {
        const withFact = { ...dated, facts: ['"Crazy Train" is the debut solo single by Ozzy Osbourne, released in 1980.'] };
        const script = 'Solid Air there. Nineteen eighty, and somebody was paid to have that idea.';

        expect(readAnswer(script, { years: permittedYears([withFact]), names: [withFact] })).toBe(script);
    });

    // A century word with nothing completing it is not a date, and a break is full of both of these.
    // The parser wants the second half before it calls anything a year.
    it('does not read an ordinary number as a year', () => {
        const guard = { years: [], names: [dated] };

        expect(readAnswer('Solid Air there. Twenty minutes of it, and nineteen records to go.', guard)).toBeDefined();
        expect(readAnswer('Solid Air there. Twenty two people have asked for this.', guard)).toBeDefined();
        expect(readAnswer('Solid Air there. Four minutes and three key changes.', guard)).toBeDefined();
    });

    it('says which fault it was and which year did it, so the row does not need a capture', () => {
        const declined = writeDecline('Solid Air there. They formed in Hannover nineteen sixty-five.', { years: [1973], names: [dated] });

        expect(declined?.fault).toBe('invented-year');
        expect(declined?.reason).toMatch(/never gave it/i);
        expect(declined?.reason).toContain('it said "1965"');
    });

    // In `writeDecline`'s own order: a break that dated the record wrongly is not worth asking
    // whether it did so in voice.
    it('reports the year before the character, for an answer that failed both', () => {
        const declined = writeDecline('Solid Air there. They formed in Hannover nineteen sixty-five.', {
            years: [1973],
            names: [dated],
            persona: pirate,
        });

        expect(declined?.fault).toBe('invented-year');
    });
});

describe('permittedYears', () => {
    it('reads the listing, the album and the facts, and says nothing twice', () => {
        const record = { title: 'Crazy Train', artist: 'Ozzy Osbourne', album: 'Blizzard Of Ozz (1980)', year: 1980, facts: ['Released in 1980.'] };

        expect(permittedYears([record])).toEqual([1980]);
    });

    it('permits a year named in a route link, which is the title of the record two artists share', () => {
        expect(permittedYears([{ title: 'Tender', artist: 'Blur', link: 'Gorillaz and Blur are both credited on "1999" by Gorillaz' }])).toEqual([
            1999,
        ]);
    });

    it('permits every year the prompt itself carried, rather than a list of the fields it came from', () => {
        expect(permittedYears([], undefined, ['You had six weeks on national radio in nineteen eighty-four.'])).toEqual([1984]);
    });

    it('permits the year the break airs in, which a presenter can state from the booth', () => {
        const years = permittedYears([{ title: 'Solid Air', artist: 'John Martyn' }], { at: Date.UTC(2026, 4, 1, 12), zone: 'UTC' });

        expect(years).toContain(2026);
    });

    it('answers nothing for records that carried no date at all', () => {
        expect(permittedYears([{ title: 'Solid Air', artist: 'John Martyn' }, undefined])).toEqual([]);
    });

    it('does not permit a year that appears only inside a quoted recent script, once that script is stripped', () => {
        const recent = ['The band formed in Seattle in nineteen ninety-two.'];
        const shown = shownWithoutRecent([{ content: `You said these recently:\n- ${recent[0]}` }], recent);

        expect(permittedYears([], undefined, shown)).toEqual([]);
    });

    it('still permits a year that is in the sheet itself rather than only in a quoted recent script', () => {
        const recent = ['The band formed in Seattle in nineteen ninety-two.'];
        const shown = shownWithoutRecent([{ content: `Background: you were born in 1965.\nYou said these recently:\n- ${recent[0]}` }], recent);

        expect(permittedYears([], undefined, shown)).toEqual([1965]);
    });
});

describe('yearsIn', () => {
    it('reads a year in digits and the same year in words', () => {
        expect(yearsIn('released in 1965')).toEqual([1965]);
        expect(yearsIn('released in nineteen sixty-five')).toEqual([1965]);
    });

    it('reads the spoken shapes a presenter actually uses', () => {
        expect(yearsIn('nineteen eighty')).toEqual([1980]);
        expect(yearsIn('nineteen oh five')).toEqual([1905]);
        expect(yearsIn('nineteen seventeen')).toEqual([1917]);
        expect(yearsIn('two thousand')).toEqual([2000]);
        expect(yearsIn('two thousand and four')).toEqual([2004]);
        expect(yearsIn('twenty twenty-three')).toEqual([2023]);
    });

    it('leaves a number that completes no year alone', () => {
        expect(yearsIn('twenty minutes')).toEqual([]);
        expect(yearsIn('nineteen records')).toEqual([]);
        expect(yearsIn('twenty two people')).toEqual([]);
        expect(yearsIn('503 downloads and 1750000 more')).toEqual([]);
    });

    // A bare decade is a year to a listener and is deliberately not read as one: catching it means
    // reading every two-digit number word as a date, which refuses "forty five seconds".
    it('does not reach for a decade with no century in front of it', () => {
        expect(yearsIn('back in seventy-two')).toEqual([]);
    });
});

// The second ask reaches the model as a third turn. Everything about WHICH refusals get one is in
// `break.retry.test.ts`; this is about the prompt carrying it faithfully once the registry has
// decided, since a nudge the model never sees is a generation paid for and wasted.
describe('breakPrompt on a second ask', () => {
    it('carries nothing extra on an ordinary ask, so the prompt is what it always was', () => {
        const messages = prompt({ kind: 'talkbreak', previous, next });

        expect(messages).toHaveLength(2);
        expect(messages.map(message => message.role)).toEqual(['system', 'user']);
    });

    it('adds one turn naming the rule that was broken', () => {
        const messages = prompt({
            kind: 'talkbreak',
            previous,
            next,
            retry: { fault: 'out-of-character', reason: 'the model wrote a line the station could say, but not in its own voice' },
        });

        expect(messages).toHaveLength(3);
        expect(messages[2]?.role).toBe('user');
        expect(messages[2]?.content).toMatch(/did not sound like you/i);
        // Asks for the SAME break rather than another one, which is what keeps the second answer
        // comparable: a model told only what it did wrong writes a different break and gets refused
        // for something new.
        expect(messages[2]?.content).toMatch(/say the same break again/i);
    });

    it('quotes back what was refused, so the model edits rather than starting over', () => {
        const messages = prompt({
            kind: 'talkbreak',
            previous,
            next,
            retry: { fault: 'avoided-wording', reason: 'the model used wording the persona forbids', refused: 'merely a spectacle' },
        });

        expect(messages[2]?.content).toContain('merely a spectacle');
    });

    it('leaves the system prompt and the break alone, since only the correction is new', () => {
        const ordinary = prompt({ kind: 'talkbreak', previous, next });
        const second = prompt({ kind: 'talkbreak', previous, next, retry: { fault: 'nothing-said', reason: 'nothing' } });

        expect(system(second)).toBe(system(ordinary));
        expect(user(second)).toBe(user(ordinary));
    });
});

// The two licences the same reading is handed under, which is the whole of `BreakPromptShape.weather`.
//
// One block used to render whenever the request carried a reading, with one set of rules on it. That
// was right while the weather break was the only kind that could be given one, and it made "nothing
// about how the weather makes anyone feel" a rule for a presenter linking two records — which
// forbids the sentence this feature exists for.
describe('the weather, under two licences', () => {
    const reading: SpokenWeather = {
        place: 'Atlanta',
        observedAt: '2026-08-29T09:00:00-04:00',
        units: 'metric',
        current: { condition: 'clear', words: 'clear', temperature: 26 },
    };

    const talk = () => user(breakPrompt({ kind: 'talkbreak', previous, next, weather: reading }, {}, TALK_BREAK_SHAPE));
    const forecast = () => user(breakPrompt({ kind: 'weather', next, weather: reading }, {}, WEATHER_SHAPE));

    it('shows the same figures to both', () => {
        for (const said of [talk(), forecast()]) {
            expect(said).toMatch(/Atlanta/);
            expect(said).toMatch(/Temperature now: 26/);
        }
    });

    it('tells a talk break it may leave the weather alone, and does not tell a forecast that', () => {
        // The wording the notes and the story block already use, and for their measured reason: a
        // labelled table of figures is the one shape a model will simply read out.
        expect(talk()).toMatch(/do not have to mention the weather/i);
        expect(forecast()).not.toMatch(/do not have to mention/i);
    });

    it('lets a talk break react to it and tells a forecast not to', () => {
        // The sentence this feature was asked for: "It's sunny today, get out there and tan."
        expect(forecast()).toMatch(/No advice about coats or umbrellas/);
        expect(forecast()).toMatch(/nothing about how the weather makes anyone feel/);
        expect(talk()).not.toMatch(/No advice about coats or umbrellas/);
        expect(talk()).not.toMatch(/nothing about how the weather makes anyone feel/);
    });

    it('holds both to the figures they were given, which is not a question about the kind of break', () => {
        for (const said of [talk(), forecast()]) {
            expect(said).toMatch(/do not round, do not convert/);
        }
    });

    it('says nothing at all about the weather to a kind whose shape does not carry it', () => {
        // A bulletin handed a reading — which nothing does — still gets no weather block, because
        // what the prompt says is a function of the KIND and not only of what the request holds.
        const bulletin = user(breakPrompt({ kind: 'news', next, weather: reading, stories: [{ headline: 'Bridge reopens.' }] }, {}, NEWS_SHAPE));

        expect(bulletin).not.toMatch(/Temperature: 26/);
    });

    it('says nothing about the weather to a talk break that was given no reading, which is the default', () => {
        expect(user(breakPrompt({ kind: 'talkbreak', previous, next }, {}, TALK_BREAK_SHAPE))).not.toMatch(/weather/i);
    });
});

// The two wordings threads added, and both exist because the ordinary story block would say the
// wrong thing. An arc is not optional — the station started it on air and a listener is owed the
// rest — and a bit's material is its own history rather than a telling.
describe('a story told in parts', () => {
    const arc = {
        title: 'The letter',
        story: 'It started with a letter.',
        details: [],
        timesTold: 1,
        kind: 'arc' as const,
        beat: { text: 'You read it twice.', leftAt: 'You opened it in the car park.', last: false },
    };

    it('asks for this part and tells the model to stop there', () => {
        const said = user(prompt({ kind: 'talkbreak', previous, next }, { story: arc }));

        // The load-bearing sentence: handed the shape of a story a model finishes it, and a break
        // that told parts two, three and four is not an arc.
        expect(said).toContain('You read it twice.');
        expect(said).toMatch(/only this piece|no more/);
    });

    it('says where the last part got to, in that part’s own words', () => {
        const said = user(prompt({ kind: 'talkbreak', previous, next }, { story: arc }));

        expect(said).toContain('You opened it in the car park.');
    });

    it('drops the optionality the offered story carries', () => {
        const said = user(prompt({ kind: 'talkbreak', previous, next }, { story: arc }));

        expect(said).not.toContain('most breaks are better without it');
    });

    it('still requires the record to be named', () => {
        const said = user(prompt({ kind: 'talkbreak', previous, next }, { story: arc }));

        // An arc is not a reason to reopen the failure measured over thirty-nine consecutive breaks.
        expect(said).toMatch(/what is playing/);
    });

    it('says so when it is the last part', () => {
        const said = user(prompt({ kind: 'talkbreak', previous, next }, { story: { ...arc, beat: { ...arc.beat, last: true } } }));

        expect(said).toMatch(/end of it/);
    });
});

describe('a running bit', () => {
    const bit = {
        title: 'The vending machine',
        story: 'The vending machine on the third floor has been broken since you started.',
        details: [],
        timesTold: 3,
        kind: 'bit' as const,
        said: ['Still nobody has fixed the vending machine.'],
    };

    it('shows where it has already been', () => {
        const said = user(prompt({ kind: 'talkbreak', previous, next }, { story: bit }));

        expect(said).toContain('Still nobody has fixed the vending machine.');
    });

    it('asks for it to have moved, which is what the guard then enforces', () => {
        const said = user(prompt({ kind: 'talkbreak', previous, next }, { story: bit }));

        // The prompt asks first and `retold-verbatim` refuses after, which is the bargain every
        // other refusal in this file is on: a script is only declined for an instruction it was given.
        expect(said).toMatch(/Do not say any of that again/);
    });

    it('says nothing about history for a bit nobody has heard yet', () => {
        const said = user(prompt({ kind: 'talkbreak', previous, next }, { story: { ...bit, said: [] } }));

        // A rule about a thing that has not happened is a rule about nothing, which is why the notes
        // rule is withheld from a prompt carrying no notes.
        expect(said).not.toMatch(/Do not say any of that again/);
    });
});

describe('breakPrompt on a station that does not broadcast in English', () => {
    const clock = { words: 'just after nine', validFrom: 0, validUntil: 1 };

    it('says nothing about language to an English station', () => {
        expect(system(prompt({ kind: 'talkbreak', previous }))).not.toContain('Write every word you say in');
    });

    it('ends the system turn on the language, after everything else', () => {
        const rules = system(prompt({ kind: 'talkbreak', previous }, { language: 'de' }));

        expect(rules.trimEnd().endsWith(languageRule('de'))).toBe(true);
    });

    it('puts the language after the persona reminder rather than before it', () => {
        const persona = {
            key: 'salt',
            label: 'Salt',
            kind: 'host',
            style: 'a sea captain',
            diction: ['Aye for yes'],
            defaultHost: false,
            sheetLanguage: 'de',
        } as const;
        const rules = system(prompt({ kind: 'talkbreak', previous }, { language: 'de', persona } as PromptSettings));

        expect(rules).toContain('Plain German is wrong here');
        expect(rules.indexOf('Plain German')).toBeLessThan(rules.indexOf('Write every word you say in German'));
    });

    it('hands over the English time as a phrase to say in the language rather than words to copy', () => {
        const said = user(prompt({ kind: 'talkbreak', previous, clock }, { language: 'fr' }));

        expect(said).toContain('in French');
        expect(said).not.toContain('using exactly the words');
    });

    it('still asks an English station for the time word for word', () => {
        expect(user(prompt({ kind: 'talkbreak', previous, clock }))).toContain('using exactly the words "just after nine"');
    });

    it('asks a bulletin for the news in the station language', () => {
        const said = user(breakPrompt({ kind: 'news', stories: [{ headline: 'Bridge reopens.' }] }, { language: 'es' }, NEWS_SHAPE));

        expect(said).toContain('ordinary spoken Spanish');
        expect(said).not.toContain('ordinary spoken English');
    });

    it('asks a welcome for the greeting in the language rather than the English words', () => {
        const greeting = { words: 'good morning', validFrom: 0, validUntil: 1 };

        expect(user(breakPrompt({ kind: 'welcome', greeting }, { language: 'de' }, WELCOME_SHAPE))).toContain(
            'Open with the German for "good morning".',
        );
        expect(user(breakPrompt({ kind: 'welcome', greeting }, {}, WELCOME_SHAPE))).toContain('Open with "good morning", in those words');
    });
});

// Outside English the checks built on English words stand down, and the ones that would refuse a
// good break for being in another language are loosened. Each case pairs the two stations, so the
// English behaviour is pinned beside the change.
describe('readAnswer on a station that does not broadcast in English', () => {
    const metallica = { title: 'Enter Sandman', artist: 'Metallica' };

    it('counts a record named in the German genitive, which takes no apostrophe', () => {
        const script = 'Metallicas bekanntester Song, und er klingt immer noch wie ein Güterzug.';

        expect(readAnswer(script, { names: [metallica] })).toBeUndefined();
        expect(readAnswer(script, { names: [metallica], language: 'de' })).toBe(script);
    });

    it('still refuses a break that names no record at all', () => {
        expect(readAnswer('Ein langer Abend, und die Nacht ist noch jung.', { names: [metallica], language: 'de' })).toBeUndefined();
    });

    it('stands the cue check down, since its frames are English phrases', () => {
        const between = { previous: { title: 'Madhouse', artist: 'Anthrax' }, next: { title: 'Run to the Hills', artist: 'Iron Maiden' } };
        const script = 'That was Run to the Hills, sagte man früher.';

        expect(readAnswer(script, { cues: between })).toBeUndefined();
        expect(readAnswer(script, { cues: between, language: 'de' })).toBe(script);
    });

    it('stands the daypart checks down, since they read English words', () => {
        const afternoon = dayPart(Date.UTC(2026, 7, 13, 14, 30), 'UTC');
        const script = 'Tonight we are back to back, heute ohne Pause.';

        expect(readAnswer(script, { dayPart: afternoon })).toBeUndefined();
        expect(readAnswer(script, { dayPart: afternoon, language: 'de' })).toBe(script);
    });

    it('checks digit years and leaves spoken ones alone', () => {
        expect(yearsIn('Neunzehnhundertvierundachtzig, oder 1984 und nineteen ninety', 'de')).toEqual([1984]);
        expect(yearsIn('1984, and then nineteen ninety')).toEqual([1984, 1990]);
    });
});

describe('the station in its own words', () => {
    const talk = { kind: 'talkbreak' as const, previous: { title: 'Move On Up', artist: 'Curtis Mayfield' } };

    it('tells the presenter who the station is, after its name and before its character', () => {
        const rules = system(prompt(talk, { station: 'Night Owl', stationIdentity: 'A soul station for people who stay up late.' }));

        expect(rules).toContain('About the station: A soul station for people who stay up late.');
        expect(rules.indexOf('called Night Owl')).toBeLessThan(rules.indexOf('About the station'));
    });

    it('tells a guest host whose show it is, under the role sentence', () => {
        const rules = system(prompt(talk, { station: 'deadair', sittingInFor: { name: "Ozzy's Ghost", show: 'The Boneyard' } }));

        expect(rules).toContain("Tonight you are sitting in for Ozzy's Ghost on The Boneyard");
        expect(rules).toContain('never call the show yours');
    });

    it('tells a co-host who else is on the show tonight', () => {
        const rules = system(prompt(talk, { station: 'deadair', coPresenters: ["Ozzy's Ghost", 'Dr. Rockzo'] }));

        expect(rules).toContain("You co-host this show with Ozzy's Ghost and Dr. Rockzo");
    });

    it('says nothing about sitting in on an ordinary night', () => {
        expect(system(prompt(talk, { station: 'deadair' }))).not.toContain('sitting in');
    });

    it('offers what is going on as something to know, not something to say every break', () => {
        const rules = system(prompt(talk, { stationContext: 'It is our tenth birthday this week.' }));

        expect(rules).toContain('It is our tenth birthday this week.');
        expect(rules).toMatch(/to know rather than to announce/);
        expect(rules).toMatch(/never in every break/);
    });

    it('says nothing about either when the station wrote neither', () => {
        const rules = system(prompt(talk, {}));

        expect(rules).not.toContain('About the station');
        expect(rules).not.toContain('true at the station right now');
    });
});

describe('weather from a break that was given no reading', () => {
    const sunny = { title: 'Sunny', artist: 'Bobby Hebb' };

    it('is refused, with the word it used', () => {
        const script = 'Sunny out there this afternoon, so keep the windows down for this one.';

        expect(readAnswer(script, {})).toBeUndefined();
        const declined = writeDecline(script, {});
        expect(declined?.fault).toBe('unoffered-weather');
        expect(declined?.reason).toMatch(/no reading/i);
        expect(declined?.reason).toContain('"Sunny"');
    });

    it('lets a record that is called the weather be named', () => {
        const script = 'That was Sunny by Bobby Hebb, and it still sounds like the summer.';

        expect(readAnswer(script, { names: [sunny] })).toBe(script);
        expect(writeDecline(script, { names: [sunny] })).toBeUndefined();
    });

    it('lets a record named after the wind be named, and still refuses the wind', () => {
        const windy = { title: 'Windy', artist: 'The Association' };
        const named = 'That was Windy by The Association, sunshine pop at its finest.';

        expect(readAnswer(named, { names: [windy] })).toBe(named);
        expect(writeDecline('Windy out there this morning, so wrap up.', {})?.reason).toContain('"Windy"');
    });

    it('lets Stormy Weather through, named or not', () => {
        const stormy = { title: 'Stormy Weather', artist: 'Lena Horne' };
        const script = 'Lena Horne there, with Stormy Weather.';

        expect(readAnswer(script, { names: [stormy] })).toBe(script);
        expect(readAnswer(script, {})).toBe(script);
    });

    it('asks nothing of a station that does not broadcast in English', () => {
        expect(readAnswer('Draußen ist es sonnig und warm.', { language: 'de' })).toBeDefined();
    });
});

describe('where here is', () => {
    const talk = { kind: 'talkbreak' as const, previous: { title: 'Move On Up', artist: 'Curtis Mayfield' } };
    const glaswegian = { style: 'a Glaswegian night owl who never left the Barras' } as PromptSettings['persona'];

    it('names the station location as the only here, whatever the persona says about home', () => {
        const rules = system(prompt(talk, { station: 'Night Owl', location: 'Atlanta, GA', persona: glaswegian }));

        expect(rules).toContain('You are a Glaswegian night owl');
        expect(rules).toContain('The station broadcasts from Atlanta, GA, and that is the only place you may call here');
        expect(rules).toMatch(/Where your character is from, and anything said about the station, never moves it/);
        // After the character, so the sheet's home town is not the last word on where the station is.
        expect(rules.indexOf('broadcasts from Atlanta')).toBeGreaterThan(rules.indexOf('Glaswegian'));
    });

    it('keeps a place the break was handed sayable as that place', () => {
        const rules = system(prompt(talk, { location: 'Atlanta, GA' }));

        expect(rules).toMatch(/a record's notes, the news, a weather reading or a listener's message is that place/);
    });

    it('claims no here at all when the station has no location', () => {
        const rules = system(prompt(talk, { persona: glaswegian, stationIdentity: 'Broadcasting from a shed in Govan.' }));

        expect(rules).toContain('You have not been told where the station is, so never say where "here" is');
        expect(rules).not.toContain('broadcasts from');
    });

    it('is said on every kind that writes the presenter speech', () => {
        for (const shape of [
            TALK_BREAK_SHAPE,
            WELCOME_SHAPE,
            NEWS_SHAPE,
            WEATHER_SHAPE,
            ALMANAC_SHAPE,
            CHANGEOVER_SHAPE,
            DEDICATION_SHAPE,
            STORY_SHAPE,
        ]) {
            const rules = system(breakPrompt(talk, { location: 'Atlanta, GA' }, shape));
            expect(rules, shape.job).toContain('The station broadcasts from Atlanta, GA');
        }
    });

    it('stays in English on a station that is not, with the place as the operator wrote it', () => {
        const rules = system(prompt(talk, { location: 'München', language: 'de' }));

        expect(rules).toContain('The station broadcasts from München');
        // The language rule is still the last word.
        expect(rules.trimEnd().endsWith(languageRule('de'))).toBe(true);
    });
});

// The scenario this exists for: a persona styled as a Glaswegian night owl on a station whose location
// is Atlanta, saying "here in Glasgow tonight". Only the explicit claim shapes, tested both ways.
describe('readAnswer, against where the station is', () => {
    const atlanta = { homes: homeNames('Atlanta, GA') };
    const nowhere = { homes: [] };
    const record = { title: 'Move On Up', artist: 'Curtis Mayfield' };

    it('asks nothing of a guard that names no homes, like every other field here', () => {
        const script = 'Here in Glasgow tonight, Move On Up from Curtis Mayfield.';

        expect(readAnswer(script, {})).toBe(script);
    });

    it('declines a presenter calling somewhere else here', () => {
        expect(readAnswer('Here in Glasgow tonight, Move On Up from Curtis Mayfield.', atlanta)).toBeUndefined();
        expect(readAnswer('Curtis Mayfield, Move On Up, for everybody in our city of Glasgow.', atlanta)).toBeUndefined();
        expect(readAnswer('Broadcasting from sunny Glasgow, that was Move On Up.', atlanta)).toBeUndefined();
        expect(readAnswer('Right here in sunny Glasgow, Move On Up.', atlanta)).toBeUndefined();
    });

    it('keeps the station location, whole or by its first part, however it is spelled', () => {
        for (const script of [
            'Here in Atlanta tonight, Move On Up from Curtis Mayfield.',
            'Move On Up, for everybody here in Atlanta, GA.',
            'Our city of Atlanta deserves Move On Up.',
            'Coming to you from Atlanta Georgia, that was Move On Up.',
        ]) {
            expect(readAnswer(script, atlanta), script).toBe(script);
        }
    });

    it('keeps a place named as itself rather than as here', () => {
        for (const script of [
            'Curtis Mayfield cut Move On Up in Chicago, and it still moves.',
            'My mum back home in Glasgow loved Move On Up.',
            'Move On Up, which Curtis Mayfield once played to a full house in Glasgow.',
            'Here in the studio, Move On Up from Curtis Mayfield.',
            'Here in December, Move On Up from Curtis Mayfield.',
            "Here in Ray's kitchen, Move On Up from Curtis Mayfield.",
        ]) {
            expect(readAnswer(script, atlanta), script).toBe(script);
        }
    });

    it('refuses any here at all from a station with no location', () => {
        expect(readAnswer('Here in Atlanta, Move On Up from Curtis Mayfield.', nowhere)).toBeUndefined();
        expect(readAnswer('Move On Up from Curtis Mayfield, out of Chicago.', nowhere)).toBe('Move On Up from Curtis Mayfield, out of Chicago.');
    });

    it('lets the station say its own name after the frame', () => {
        const script = 'Here in Deadair country, Move On Up from Curtis Mayfield.';

        expect(readAnswer(script, { homes: [...homeNames('Atlanta'), ...homeNames('Deadair')] })).toBe(script);
    });

    it('takes the record names out first, so a title is not a claim', () => {
        const titled = { title: 'Here In Paris', artist: 'Lumière' };
        const script = 'That was Here In Paris, and Atlanta is still awake.';

        expect(readAnswer(script, { ...atlanta, names: [titled] })).toBe(script);
    });

    it('stands down outside English', () => {
        const script = 'Hier in Glasgow, Move On Up von Curtis Mayfield.';

        expect(readAnswer(script, { ...atlanta, language: 'de', names: [record] })).toBe(script);
    });

    it('names the phrase it refused, so the second ask can show it', () => {
        const declined = writeDecline('Here in Glasgow tonight, Move On Up from Curtis Mayfield.', atlanta);

        expect(declined?.fault).toBe('invented-home');
        expect(saidIn(declined?.reason ?? '')).toBe('Here in Glasgow');
    });
});

// A catchphrase with the station's name on the end, "Party on, Deadair!", said to the station as
// though it were the listener. The idents that name it ("This is Deadair") have to keep airing.
describe('readAnswer, against a line said to the station', () => {
    const deadair = { station: 'Deadair' };

    it('refuses a sign-off addressed to the station', () => {
        for (const script of [
            'That was Move On Up from Curtis Mayfield. Party on, Deadair!',
            'Move On Up, Curtis Mayfield. Stay wired, Deadair.',
            'Curtis Mayfield, Move On Up. [laugh] Cheers, Deadair!',
            'Happy listening, deadair. That was Move On Up.',
        ]) {
            expect(readAnswer(script, deadair), script).toBeUndefined();
        }
    });

    it('keeps the station named as the station', () => {
        for (const script of [
            'That was Move On Up from Curtis Mayfield, and this is Deadair.',
            "You're listening to Deadair. Move On Up, Curtis Mayfield.",
            'Move On Up from Curtis Mayfield. Stay tuned to Deadair.',
            'It is just after ten on Deadair, and that was Move On Up.',
            'This station, Deadair, is bloody brilliant. That was Move On Up.',
        ]) {
            expect(readAnswer(script, deadair), script).toBe(script);
        }
    });

    it('asks nothing of a guard that names no station, like every other field here', () => {
        const script = 'That was Move On Up. Party on, Deadair!';

        expect(readAnswer(script)).toBe(script);
    });

    it('reads a station name of more than one word', () => {
        expect(readAnswer('That was Move On Up. Stay tuned, Far  Frequency.', { station: 'Far Frequency' })).toBeUndefined();
        expect(readAnswer('That was Move On Up on The Far Frequency.', { station: 'Far Frequency' })).toBe(
            'That was Move On Up on The Far Frequency.',
        );
    });

    it('names the sentence it refused, so the second ask can drop it', () => {
        const declined = writeDecline('That was Move On Up from Curtis Mayfield. Party on, Deadair!', deadair);

        expect(declined?.fault).toBe('station-sign-off');
        expect(saidIn(declined?.reason ?? '')).toBe('Party on, Deadair!');
    });
});

// A character written in English on a station broadcasting in German, which is every seeded character on
// a station that changed its language. Its own wording is in English, and a model handed it to reuse
// writes English, so only what describes the character is sent.
describe('breakPrompt, for a sheet in another language than the station', () => {
    const sheet = {
        key: 'classic',
        label: 'Classic host',
        kind: 'host',
        style: 'a warm, upbeat radio host',
        diction: ['Always contract: "you\'re", "that\'s"'],
        dictionMarkers: ['locked'],
        catchphrases: ["You're locked in"],
        samples: ["That's the sort of thing this station is for."],
        background: 'Has presented the breakfast show for ten years.',
        defaultHost: false,
    } as const;

    it('keeps who the character is', () => {
        const rules = system(prompt({ kind: 'talkbreak', previous }, { language: 'de', persona: sheet } as PromptSettings));

        expect(rules).toContain('You are a warm, upbeat radio host');
        expect(rules).toContain('Has presented the breakfast show for ten years.');
    });

    it('leaves out its own wording and the reminder that restates it', () => {
        const rules = system(prompt({ kind: 'talkbreak', previous }, { language: 'de', persona: sheet } as PromptSettings));

        expect(rules).not.toContain('locked');
        expect(rules).not.toContain('the sort of thing this station is for');
        expect(rules).not.toContain('Always contract');
        expect(rules).not.toContain('Plain German is wrong here');
    });

    it('sends the whole sheet where it is written in the station language', () => {
        const rules = system(
            prompt({ kind: 'talkbreak', previous }, { language: 'de', persona: { ...sheet, sheetLanguage: 'de' } } as PromptSettings),
        );

        expect(rules).toContain('the sort of thing this station is for');
        expect(rules).toContain('Plain German is wrong here');
    });

    it('sends the whole sheet on an English station, which is every seeded character', () => {
        expect(system(prompt({ kind: 'talkbreak', previous }, { persona: sheet } as PromptSettings))).toContain(
            'the sort of thing this station is for',
        );
    });
});
