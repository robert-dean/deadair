// What a turn is asked for, and the two things that are different about somebody who phoned in: they
// arrive in the middle of the programme and greet somebody, and they may say what they THINK.
//
// The rules underneath are the ones a station cannot afford to get wrong in the other direction, so
// the negative cases carry as much weight as the positive ones: a host must never be handed the
// caller's licence, and a caller with no rung must be held to the ordinary grounding rules.

import { describe, expect, it } from 'vitest';

import { beatPrompt, outlinePrompt } from '../../../src/modules/productions/production.prompt.js';
import { languageRule } from '../../../src/modules/shared/language.name.js';
import { callSubjectOf, type CastMember } from '../../../src/modules/productions/production.cast.js';
import type { Persona } from '../../../src/modules/personas/persona.js';

const host: CastMember = { role: 'host', personaId: 'h1', personaKey: 'classic', name: 'Ray', voice: 'classic' };
const dale: CastMember = { role: 'caller', personaId: 'c1', personaKey: 'skeptic', name: 'Dale', voice: 'skeptic' };

const sheet = (over: Partial<Persona> = {}): Persona => ({
    id: 'c1',
    key: 'skeptic',
    kinds: ['caller'],
    label: 'Caller who wants proof',
    style: 'a listener who wants to believe it and cannot get there without proof',
    defaultHost: false,
    ...over,
});

const turn = (over: Parameters<typeof beatPrompt>[0]) => beatPrompt(over);
const systemOf = (messages: ReturnType<typeof beatPrompt>) => String(messages[0]?.content);
const userOf = (messages: ReturnType<typeof beatPrompt>) => String(messages[1]?.content);

const base = { kind: 'callin', title: 'Phone-in', ordinal: 2, words: 70 } as const;
const mira: CastMember = { role: 'guest', personaId: 'g1', personaKey: 'guitarist', name: 'Mira', voice: 'guitarist' };
const visit = { kind: 'visit', title: 'In the studio', ordinal: 2, words: 70 } as const;
const lemmy: CastMember = { role: 'cohost', personaId: 'l1', personaKey: 'lemmy', name: 'Lemmy', voice: 'lemmy' };
const banter = { kind: 'banter', title: 'Banter', ordinal: 2, words: 40, coHosts: [lemmy] } as const;

describe('a turn in a banter', () => {
    it('has the lead open by bringing the co-hosts in by name', () => {
        const system = systemOf(turn({ ...banter, ordinal: 0, speaker: host }));

        expect(system).toContain('You are presenting with Lemmy');
        expect(system).not.toContain("you're on the air");
    });

    // Every banter on 2026-10-21 opened with the chant Wayne's sheet keeps for the start of the show.
    it('tells the opening beat the show is already under way', () => {
        expect(systemOf(turn({ ...banter, ordinal: 0, speaker: host }))).toContain('this is a chat partway through it, not the start of it');
        expect(systemOf(turn({ ...banter, speaker: lemmy, previousSpeaker: host }))).not.toContain('not the start of it');
    });

    it('frames a co-host as presenting, never as a caller or a guest', () => {
        const messages = turn({ ...banter, speaker: lemmy, previousSpeaker: host });

        expect(systemOf(messages)).toContain('You co-present a banter');
        expect(systemOf(messages)).not.toContain('phoned in');
        expect(userOf(messages)).toContain('Ray is presenting this with you');
    });

    it('has the lead close it and hand back to the music, with no caller to see off', () => {
        const system = systemOf(turn({ ...banter, speaker: host, previousSpeaker: lemmy, lastTurn: true }));

        expect(system).toContain('Wrap the chat up');
        expect(system).not.toContain('Your caller may say');
    });
});

describe('a turn in a studio visit', () => {
    it('tells the guest they are in the studio, not on a telephone', () => {
        const system = systemOf(turn({ ...visit, speaker: mira, previousSpeaker: host }));

        expect(system).toContain('You are a guest who has dropped by the studio');
        expect(system).not.toContain('phoned in');
        expect(system).toContain('You are already in the conversation');
    });

    it('has the guest say hello on their first turn, without welcoming anybody to a show that is not theirs', () => {
        const system = systemOf(turn({ ...visit, speaker: mira, previousSpeaker: host, firstTurn: true }));

        expect(system).toContain('The presenter has just welcomed you on air');
        expect(system).toContain('Do not welcome the listener to the show');
        expect(system).not.toContain('YOU rang THEM');
    });

    it('has the host welcome the guest into the studio rather than put them on the line', () => {
        const system = systemOf(turn({ ...visit, ordinal: 0, speaker: host, guest: mira }));

        expect(system).toContain('Mira has dropped by the studio');
        expect(system).toContain('joining me in the studio is Mira');
        expect(system).not.toContain("you're on the air");
    });

    it('has the host thank the guest for dropping by at the end', () => {
        const system = systemOf(turn({ ...visit, speaker: host, previousSpeaker: mira, guest: mira, lastTurn: true }));

        expect(system).toContain('where the visit ENDS');
        expect(system).toContain('Thank Mira for dropping by');
    });

    it('tells the host the guest is in the room, and that a guest may say things nobody can check', () => {
        const messages = turn({ ...visit, speaker: host, previousSpeaker: mira, guest: mira });

        expect(userOf(messages)).toContain('Mira is here in the studio with you');
        expect(systemOf(messages)).toContain('Your guest may say things you cannot check');
    });
});

describe('a turn written by a caller', () => {
    it('is told it is a listener on the phone rather than the person writing the programme', () => {
        const system = systemOf(turn({ ...base, speaker: dale, previousSpeaker: host }));

        expect(system).toContain('You are a listener who has phoned in');
        expect(system).not.toContain('You write one beat of');
    });

    it('greets somebody on its FIRST turn, which is the one place mid-programme that is right', () => {
        const system = systemOf(turn({ ...base, speaker: dale, previousSpeaker: host, firstTurn: true }));

        expect(system).toContain('You have just been put on air');
        // Measured on the first live call-in: the caller opened with "Hi, thanks for calling",
        // which is the presenter's line. Saying which way round the call went is the fix.
        expect(system).toContain('YOU rang THEM');
        // And is not simultaneously told not to greet anybody, which is the rule it replaces.
        expect(system).not.toContain('Do not greet anybody');
        expect(system).not.toContain('You have already introduced yourself');
    });

    it('does not say hello twice', () => {
        const system = systemOf(turn({ ...base, speaker: dale, previousSpeaker: host }));

        expect(system).toContain('You are already on the call');
        expect(system).toContain('Do not say hello again');
    });

    it('may say what it thinks, once its sheet has been given room', () => {
        const system = systemOf(turn({ ...base, speaker: dale, previousSpeaker: host, persona: sheet({ latitude: 'loose' }) }));

        expect(system).toContain('You may say what you THINK');
        // The licence REPLACES the ordinary rule rather than sitting beside it. Two rules that
        // disagree in one prompt produce neither.
        expect(system).not.toContain('Never invent a place, a date, a price');
    });

    it('keeps it theirs, and off anybody real', () => {
        const system = systemOf(turn({ ...base, speaker: dale, previousSpeaker: host, persona: sheet({ latitude: 'loose' }) }));

        expect(system).toContain('Never say a real, named person did something');
        expect(system).toContain('It stays yours');
    });

    it('is held to the ordinary rules when its sheet asked for no room', () => {
        // The rung is what asks for the licence. A caller who never asked for one is somebody on the
        // phone who talks like everybody else.
        const system = systemOf(turn({ ...base, speaker: dale, previousSpeaker: host, persona: sheet() }));

        expect(system).toContain('Never invent a place, a date, a price');
        expect(system).not.toContain('You may say what you THINK');
    });
});

describe('a turn written by the host', () => {
    it('never gets the licence, however loose the character it is answering', () => {
        const system = systemOf(turn({ ...base, speaker: host, previousSpeaker: dale, persona: sheet({ id: 'h1', latitude: 'unleashed' }) }));

        expect(system).not.toContain('You may say what you THINK');
        expect(system).toContain('Never invent a place, a date, a price');
    });

    it('is told not to confirm what the caller said, which is what makes the licence safe', () => {
        const system = systemOf(turn({ ...base, speaker: host, previousSpeaker: dale }));

        expect(system).toContain('Do not confirm one');
        expect(system).toContain('move the programme on');
    });

    it('is not told that when it is following its own turn', () => {
        const system = systemOf(turn({ ...base, speaker: host, previousSpeaker: host }));

        expect(system).not.toContain('Do not confirm one');
    });

    it('is given the caller by name, so somebody can actually be put on air', () => {
        const user = userOf(turn({ ...base, speaker: host, previousSpeaker: dale, runIn: 'and that is the thing about it' }));

        expect(user).toContain('Dale is on the line');
    });
});

// A conversation needs an opening and an ending and had neither. The opening beat was told to set
// the programme up and nothing about anybody being on the line, so the host wrote a plain music-hype
// monologue and the caller simply appeared in turn two, unintroduced. The last beat matched no case
// at all and fell through to "carry on from where the last beat left off", so the host closed the
// SHOW and left the caller holding. Both were true of every phone-in the station made.
describe('putting a caller on air and taking them off again', () => {
    it('tells the opening beat somebody is holding, and to bring them in by name', () => {
        const system = systemOf(turn({ ...base, ordinal: 0, speaker: host, guest: dale }));

        expect(system).toMatch(/Dale is holding on the line/);
        expect(system).toMatch(/say who it is, and put Dale on air/);
        expect(system).not.toMatch(/develop it/);
        // The other half of handing over: a host who asks and then answers has not handed over.
        expect(system).toMatch(/do not answer it yourself/i);
    });

    it('leaves a monologue opening exactly as it was', () => {
        const system = systemOf(turn({ ...base, ordinal: 0 }));

        expect(system).toMatch(/This is the OPENING beat\. Set the programme up and get into it\./);
        expect(system).not.toMatch(/holding on the line/);
    });

    it('tells the last beat the call ends there', () => {
        const system = systemOf(turn({ ...base, speaker: host, previousSpeaker: dale, guest: dale, lastTurn: true }));

        expect(system).toMatch(/this is where the call ENDS|it is where the call ENDS/);
        expect(system).toMatch(/Thank Dale/);
        expect(system).toMatch(/say goodbye to them/);
    });

    it('makes the opening turn the introduction, and nothing else', () => {
        // Told to set the programme up first, the host read out the title and the time and put the
        // caller on in three words: "Dale, hit us up".
        const system = systemOf(turn({ ...base, ordinal: 0, speaker: host, guest: dale }));

        expect(system).toMatch(/tell the listener you have somebody on the line/);
        expect(system).toContain("Dale, you're on the air");
        expect(system).toMatch(/do not read out the date, the time or the name of the programme/);
        expect(system).not.toMatch(/Set the programme up/);
    });

    it('does not leave the caller something to come back on in the last turn', () => {
        // The rule every answering turn gets, and the reason every live call ended on another
        // question with the caller still on the line.
        const system = systemOf(turn({ ...base, speaker: host, previousSpeaker: dale, guest: dale, lastTurn: true }));

        expect(system).not.toContain('leave the other person something to come back on');
        expect(system).toContain('Do not ask them anything');
    });

    it('says the call ends at the very end of the last turn, after the outline angle', () => {
        const user = userOf(
            turn({
                ...base,
                speaker: host,
                previousSpeaker: dale,
                guest: dale,
                lastTurn: true,
                beat: { title: 'One more question', angle: 'ask Dale what he would play next' },
            }),
        );

        expect(user.trimEnd().split('\n').at(-1)).toBe('This is where the call ends: thank Dale, say goodbye to them, and hand back to the music.');
    });

    it('does not tell a middle beat anything of the sort', () => {
        const system = systemOf(turn({ ...base, speaker: host, previousSpeaker: dale, guest: dale }));

        expect(system).toMatch(/in the MIDDLE of the programme/);
        expect(system).not.toMatch(/ENDS/);
    });

    it("says nothing about seeing anybody off on a CALLER's last turn", () => {
        // `speakerOrder` gives the host the last turn, so this should not arise — but a caller told
        // to thank themselves and hand back to the music is a bad enough failure to close off here
        // rather than rely on the arithmetic upstream staying true.
        const system = systemOf(turn({ ...base, speaker: dale, previousSpeaker: host, lastTurn: true }));

        expect(system).toMatch(/You are already on the call/);
        expect(system).not.toMatch(/hand back to the music/);
    });
});

describe('the run-in across a change of speaker', () => {
    it('is something to answer rather than a position to carry on from', () => {
        const user = userOf(turn({ ...base, speaker: dale, previousSpeaker: host, runIn: 'so what have you got for us' }));

        expect(user).toContain('Ray has just said this to you');
        expect(user).toContain('Answer them.');
    });

    it('stays a continuation between two turns of the same voice', () => {
        const user = userOf(turn({ ...base, speaker: host, previousSpeaker: host, runIn: 'and we will get to that' }));

        expect(user).toContain('The programme has just said this');
        expect(user).toContain('Start the next sentence after them');
    });
});

describe('a production with no cast', () => {
    it('is asked for exactly what it was asked for before any of this existed', () => {
        // The one case that must not have changed: a station that casts nobody gets the monologue
        // prompt, byte for byte.
        const system = systemOf(turn({ ...base }));

        expect(system).toContain('You write one beat of a callin for a radio station');
        expect(system).toContain('This beat is in the MIDDLE of the programme');
        expect(system).toContain('Make the beat about one thing and develop it');
        expect(system).not.toContain('Answer what was just said');
    });
});

describe('what a speaker may perform', () => {
    it('offers a caller the wider set, because a phone call is where a throat-clear belongs', () => {
        const system = systemOf(turn({ ...base, speaker: dale, previousSpeaker: host, reactions: ['cough', 'sniff'] }));

        expect(system).toContain('[cough], [sniff]');
        expect(system).toContain('You are on a telephone, not in a studio');
    });

    it('says nothing at all when the engine performs nothing', () => {
        // The same bargain the break prompt keeps: a model is told about the facility it has, and a
        // station whose engine only reads words gets a prompt with no notation in it.
        const system = systemOf(turn({ ...base, speaker: dale, previousSpeaker: host }));

        expect(system).not.toContain('square brackets');
    });
});

// The soundboard, which a production carries on the same terms a break does with one exception it
// does not: a caller is never offered one. That is a fact about the fiction rather than a limit —
// the board is the station's, in the studio, and somebody on a telephone is somewhere else.
describe('the soundboard in a beat', () => {
    it('offers a host the board, named exactly as a script has to write it', () => {
        const system = systemOf(turn({ ...base, speaker: host, pads: ['airhorn', 'rimshot'] }));

        expect(system).toContain('[sfx:airhorn], [sfx:rimshot]');
        // The failure this closes is a model NARRATING the drop, which reads as somebody describing
        // their own soundboard out loud.
        expect(system).toContain('do not describe it or say its name as words');
    });

    it('says it is in front of them, because a beat is one voice in a room', () => {
        const system = systemOf(turn({ ...base, speaker: host, pads: ['airhorn'] }));

        expect(system).toContain('There is a soundboard in front of you');
    });

    it('says beside a sound where it may go and when, as a talk break does', () => {
        const padUse = { guitarriff: { placements: ['middle' as const] } };
        const system = systemOf(turn({ ...base, speaker: host, pads: ['airhorn', 'guitarriff'], padUse }));

        expect(system).toContain('[sfx:airhorn], [sfx:guitarriff] (only between two of your words)');
        expect(system).toContain('keep to it: a sound put anywhere else is not played');
    });

    it('says nothing about a soundboard when there is none to reach for', () => {
        const system = systemOf(turn({ ...base, speaker: host }));

        expect(system).not.toContain('soundboard');
    });

    // The job is what refuses a caller, so this is the belt to that braces: a prompt handed pads for
    // somebody on the phone would still print them, and the reason it never is lives one file over.
    // What this pins is that the two rules are separate — the reaction rule still adapts to a caller
    // while the pad rule has no caller wording at all, because it is never shown to one.
    it('keeps the pad rule and the reaction rule as two different instructions', () => {
        const system = systemOf(turn({ ...base, speaker: dale, previousSpeaker: host, reactions: ['cough'] }));

        expect(system).toContain('You are on a telephone, not in a studio');
        expect(system).not.toContain('soundboard');
    });
});

// A caller who has rung before. Everything here comes out of `persona_notes` and `persona_stories`,
// which are keyed by a persona key and know nothing about breaks — so the only new thing a
// production needed was to write its own history down.
// A production had no clock of any kind: the outline never knew when it went out and neither did a
// beat, so a call-in written at five to one in the afternoon said "tonight" six times in seven turns
// and every check it passed was about something else.
describe('the half of the day a production goes out in', () => {
    it('tells every beat, because a beat is its own model call and knows nothing else', () => {
        const system = systemOf(turn({ ...base, dayPart: 'this afternoon' }));

        expect(system).toMatch(/It is this afternoon where your listener is/);
        // The negative half, which is the half it is actually guarding: a model told only what time
        // it is still reaches for the light and the weather to open on.
        expect(system).toMatch(/do not call it any other part of the day/i);
    });

    it('says nothing at all when the station could not work out when it airs', () => {
        expect(systemOf(turn(base))).not.toMatch(/where your listener is/);
    });

    it('tells the OUTLINE too, because a throughline is an instruction every beat then obeys', () => {
        // A plan about winding down at the end of a long day cannot be undone by a rule in the beat
        // prompt saying it is the morning: the beat has been given a brief and it will write to it.
        const messages = outlinePrompt({ kind: 'callin', title: 'Phone-in', beats: 7, wordsPerBeat: 70, dayPart: 'this morning' });

        expect(String(messages[1]?.content)).toMatch(/goes out this morning/);
    });
});

describe('what a character remembers', () => {
    it('puts what it has settled into beside the sheet, where who it IS belongs', () => {
        const system = systemOf(
            turn({
                ...base,
                speaker: dale,
                previousSpeaker: host,
                persona: sheet(),
                notebook: { trait: ['You never quite finish a sentence.'], said: [] },
            }),
        );

        expect(system).toContain('Things you have settled into on this station');
        expect(system).toContain('never quite finish a sentence');
    });

    it('puts what it has SAID beside the moment, where what it DID belongs', () => {
        const messages = turn({ ...base, speaker: dale, previousSpeaker: host, notebook: { trait: [], said: ['Rang in about the lights again.'] } });

        expect(userOf(messages)).toContain('Rang in about the lights again.');
        expect(systemOf(messages)).not.toContain('Rang in about the lights again.');
    });

    it('offers the sayings rather than asking for them', () => {
        // Measured on the break path and inherited whole: "work at most one of them in" reads as an
        // instruction to work one in.
        const user = userOf(turn({ ...base, speaker: dale, previousSpeaker: host, notebook: { trait: [], said: ['Rang in about the lights.'] } }));

        expect(user).toContain('You do not have to mention any of them');
    });

    it('offers a story with the fence that keeps it off the records', () => {
        const user = userOf(
            turn({
                ...base,
                speaker: dale,
                previousSpeaker: host,
                story: { title: 'The lights', story: 'Three lights over the desert, moving together.', details: [], timesTold: 0 },
            }),
        );

        expect(user).toContain('Three lights over the desert');
        expect(user).toContain('it happened to YOU');
        expect(user).toContain('not a fact about any record');
    });

    it('says a story has been told before, only once it has', () => {
        const told = (timesTold: number) =>
            userOf(
                turn({
                    ...base,
                    speaker: dale,
                    previousSpeaker: host,
                    story: { title: 'The lights', story: 'Three lights.', details: [], timesTold },
                }),
            );

        expect(told(2)).toContain('somebody tells a story twice');
        expect(told(0)).not.toContain('somebody tells a story twice');
    });

    it('carries nothing at all for a character with nothing, which is the byte-identical case', () => {
        const withNothing = turn({ ...base, speaker: dale, previousSpeaker: host, notebook: { trait: [], said: [] } });
        const withNone = turn({ ...base, speaker: dale, previousSpeaker: host });

        expect(withNothing).toEqual(withNone);
    });
});

// A production is written before the director places it, so no beat knows the record either side of
// it. Measured live on 2026-10-20: a banter co-host whose sheet says "name the record and who made it"
// announced "Blue Monday by New Order" as "this next song" in three turns, between two other records.
describe('the records around a programme', () => {
    const garth = sheet({ key: 'garth', kinds: ['host'], quirks: [{ text: 'Name the record and who made it, even if you mumble the rest' }] });

    it('tells a banter turn nothing is playing and to name no record at all', () => {
        const system = systemOf(turn({ ...banter, speaker: lemmy, previousSpeaker: host, persona: garth }));

        expect(system).toContain('Nothing plays under this');
        expect(system).toContain('Do not introduce a record ("here\'s", "this next song")');
        expect(system).toContain('back-announce one ("that was", "you just heard", "that\'s been")');
        expect(system).toContain('Name no record, song or artist at all.');
    });

    it("tells a speaker with a sheet that the sheet's record rules are for breaks", () => {
        expect(systemOf(turn({ ...banter, speaker: lemmy, persona: garth }))).toContain(
            'that is for the breaks between records, and this is not one',
        );
        expect(systemOf(turn({ ...banter, speaker: lemmy }))).not.toContain('that is for the breaks between records');
    });

    it('holds a call-in and a studio visit to the same rule', () => {
        expect(systemOf(turn({ ...base, speaker: dale, previousSpeaker: host }))).toContain('Name no record, song or artist at all.');
        expect(systemOf(turn({ ...visit, speaker: host, guest: mira }))).toContain('Name no record, song or artist at all.');
    });

    // A countdown host's call is about records it was handed, so naming those is the programme.
    it('lets a programme name the records it was handed, and only those', () => {
        const subject = { host: 'Dale', caller: 'Judith', records: [{ title: 'Holy Wars', artist: 'Megadeth' }] };
        const system = systemOf(turn({ ...base, subject }));

        expect(system).toContain('Nothing plays under this');
        expect(system).toContain('Name no record, song or artist you were not given here.');
        expect(system).not.toContain('at all.');
    });

    it('has the outline plan no turn that cues a record', () => {
        const system = String(outlinePrompt({ kind: 'banter', title: 'Banter', beats: 7, wordsPerBeat: 35 })[0]?.content);

        expect(system).toContain('plan no beat that introduces a record or says what just played');
    });
});

// A production with no source material was told the content was "yours to invent. Keep it to what
// you actually know" and nothing more — no counterpart to the break prompt's own rule against a
// real-sounding discography credit for a record the station was never handed. The other station's
// fabricated-feature bug, arriving through the one writer here that still had the soft instruction.
describe('grounding a production with nothing to go on', () => {
    it('forbids a discography credit when there is no material', () => {
        const messages = outlinePrompt({ kind: 'callin', title: 'Phone-in', beats: 3, wordsPerBeat: 70 });
        const user = String(messages[1]?.content);

        expect(user).toContain('no source material');
        expect(user).toContain('no dates, no labels, no pressings or catalogue numbers, no studios, no sessions');
        expect(user).toContain('no chart placings, no connection to any other record');
    });

    it('carries the clean rule', () => {
        const clean = systemOf(turn({ ...base, cleanLanguage: true }));
        const notClean = systemOf(turn({ ...base }));

        expect(clean).toContain('This station is broadcast-clean');
        expect(notClean).not.toContain('broadcast-clean');
    });
});

// A programme with no brief used to be planned around nothing, and an outline that invents a
// subject is a brief every turn then obeys. What it is planned around is the host's show, with the
// caller's own preoccupation as their way into it.
describe('a programme nobody briefed', () => {
    const subject = { host: 'Todd', show: 'what really came down at Roswell', caller: 'Dale', about: 'how far away it was' };
    const outlineUser = (over: Partial<Parameters<typeof outlinePrompt>[0]>) =>
        String(outlinePrompt({ kind: 'callin', title: 'Phone-in', beats: 7, wordsPerBeat: 70, ...over })[1]?.content);

    it("plans the outline around the host's show", () => {
        const user = outlineUser({ subject });

        expect(user).toContain("This is Todd's show, and the programme is about what Todd keeps coming back to: what really came down at Roswell.");
        expect(user).toMatch(/Plan every beat around that/);
    });

    // Two subjects stated side by side are two people each talking about their own thing.
    it("frames the caller's preoccupation as their angle on it rather than a second subject", () => {
        const user = outlineUser({ subject });

        expect(user).toContain('That is why Dale rang');
        expect(user).toContain('Dale comes at it through their own thing, which is how far away it was.');
        expect(user).toContain('not a change of subject');
    });

    it('tells every turn the same thing, since a turn is its own model call', () => {
        expect(userOf(turn({ ...base, subject }))).toContain("This is Todd's show");
        expect(userOf(turn({ ...base, subject }))).toContain('Dale comes at it through their own thing');
    });

    it("is the host's show alone when the caller brought nothing", () => {
        const user = outlineUser({ subject: { host: 'Todd', show: 'what really came down at Roswell' } });

        expect(user).toContain("This is Todd's show");
        expect(user).toContain('That is why the caller rang');
    });

    it('is why the caller rang when the host has nothing on their mind', () => {
        const user = outlineUser({ subject: { caller: 'Lonnie', about: 'the load he hauled once that nobody would name' } });

        expect(user).toContain('The programme is about why Lonnie rang: the load he hauled once that nobody would name.');
    });

    describe('on a show that is about the records', () => {
        const records = [
            { title: 'Enter Sandman', artist: 'Metallica', facts: ['It opened the album.'] },
            { title: 'Holy Wars', artist: 'Megadeth' },
        ];
        const countdown = { host: 'Dale', show: 'songs nobody rated until they did', records, caller: 'Judith', about: 'a year given wrongly' };

        it('plans the call around what the show just played, with what the station knows about each', () => {
            const user = outlineUser({ subject: countdown });

            expect(user).toContain("This is Dale's show, and the programme is about the records it has just played, newest first:");
            expect(user).toContain('- "Enter Sandman" by Metallica\n    - It opened the album.\n- "Holy Wars" by Megadeth');
            expect(user).toContain('Judith rang about one of those records');
            expect(user).toContain('which is a year given wrongly. That is their angle on the record');
            expect(user).toContain("Dale's own thing at the moment is songs nobody rated until they did, which they may bring to the records.");
        });

        // The records are the source material. Telling the outline it has none, and that the station
        // knows nothing about any record, would be two rules that disagree.
        it('holds the call to the notes rather than telling it the station knows nothing', () => {
            const user = outlineUser({ subject: countdown });

            expect(user).toContain('The notes under a record are everything the station knows about it.');
            expect(user).not.toContain('You have been given no source material');
        });

        it('tells every turn the same records', () => {
            expect(userOf(turn({ ...base, subject: countdown }))).toContain('- "Enter Sandman" by Metallica');
        });
    });

    // A brief is what somebody asked for, and a subject is only ever the stand-in for one.
    it('says nothing about either of them when somebody asked for something', () => {
        const brief = 'the time I saw a light over the lake';

        expect(outlineUser({ subject, brief })).not.toContain("Todd's show");
        expect(userOf(turn({ ...base, subject, brief }))).not.toContain("Todd's show");
    });
});

// Every banter on 2026-10-20 was planned around a caller nobody cast ("The Caller's Grievance") and
// aired "we have a caller on the line", because the subject passage said why "the caller" rang.
describe('a banter nobody briefed', () => {
    const subject = callSubjectOf(undefined, [{ ...host, preoccupation: 'the gig that went wrong in 1979' }, lemmy]);
    const speakers = [host, lemmy, host, lemmy, host].map((who, ordinal) => ({ ordinal, who }));
    const outline = outlinePrompt({ kind: 'banter', title: 'Banter', beats: 5, wordsPerBeat: 40, subject, speakers });
    // "called" is left out: the programme "is called" something, which is its name and not a phone call.
    const caller = /\bcall(?:er|ers|s|ing)?\b|\brang\b|\brings?\b|\bringing\b|\bphoned?\b/i;

    it("is the host's show, worded as what the presenters talk about", () => {
        expect(subject?.banter).toBe(true);
        expect(String(outline[1]?.content)).toContain('It is what the presenters talk about from start to finish.');
    });

    it('never tells the outline about a caller, a call or anybody ringing', () => {
        expect(String(outline[0]?.content)).not.toMatch(caller);
        expect(String(outline[1]?.content)).not.toMatch(caller);
    });

    it('never tells a beat about one either, whoever has it', () => {
        const beats = [
            turn({ ...banter, subject, ordinal: 0, speaker: host }),
            turn({ ...banter, subject, ordinal: 1, speaker: lemmy, previousSpeaker: host, firstTurn: true }),
            turn({ ...banter, subject, ordinal: 2, speaker: host, previousSpeaker: lemmy }),
            turn({ ...banter, subject, ordinal: 4, speaker: host, previousSpeaker: lemmy, lastTurn: true }),
        ];

        for (const messages of beats) {
            expect(systemOf(messages)).not.toMatch(caller);
            expect(userOf(messages)).not.toMatch(caller);
        }
    });

    it('talks about the records rather than a caller ringing about one, when the host brought them', () => {
        const records = [{ title: 'Enter Sandman', artist: 'Metallica' }];
        const user = String(
            outlinePrompt({ kind: 'banter', title: 'Banter', beats: 5, wordsPerBeat: 40, subject: { ...subject, records }, speakers })[1]?.content,
        );

        expect(user).toContain('Those records are what the presenters talk about from start to finish.');
        expect(user).not.toMatch(caller);
    });
});

describe('a production on a station that does not broadcast in English', () => {
    it('closes every beat on the language', () => {
        const system = systemOf(turn({ ...base, speaker: host, language: 'it' }));

        expect(system.trimEnd().endsWith(languageRule('it'))).toBe(true);
    });

    it('tells the plan who it is for without asking for a plan in that language', () => {
        const system = String(outlinePrompt({ kind: 'callin', title: 'Phone-in', beats: 3, wordsPerBeat: 70, language: 'it' })[0]?.content);

        expect(system).toContain('The programme goes out in Italian.');
        expect(system).not.toContain('Write every word you say in');
    });

    it('says nothing about language on an English station', () => {
        expect(systemOf(turn({ ...base, speaker: host }))).not.toContain('Write every word you say in');
    });
});

describe('the title', () => {
    it('is named when somebody named it', () => {
        expect(userOf(turn({ ...base }))).toContain('The programme is called "Phone-in".');
    });

    it('is left out when nobody did, so the label is never read out as the programme', () => {
        const { title: _, ...untitled } = base;
        const user = userOf(turn({ ...untitled }));

        expect(user).not.toContain('The programme is called');
        expect(user.startsWith('\n')).toBe(false);
    });

    it('leaves an untitled outline starting on its first real line', () => {
        const messages = outlinePrompt({ kind: 'callin', beats: 7, wordsPerBeat: 25, brief: 'the mall' });

        expect(String(messages[1]?.content).startsWith('What was asked for: the mall')).toBe(true);
    });
});

describe('the outline of a call', () => {
    it("plans the host's first turn as the introduction and the last as the goodbye", () => {
        const speakers = [host, dale, host].map((who, ordinal) => ({ ordinal, who }));
        const system = String(outlinePrompt({ kind: 'callin', title: 'Phone-in', beats: 3, wordsPerBeat: 25, speakers })[0]?.content);

        expect(system).toContain("The host's FIRST beat puts the caller on air");
        expect(system).toContain("The host's LAST beat is where the call ends");
    });
});

describe('where here is, in a production', () => {
    it('tells the host the station location is the only here', () => {
        const rules = systemOf(turn({ ...base, speaker: host, location: 'Atlanta, GA' }));

        expect(rules).toContain('The station broadcasts from Atlanta, GA, and that is the only place you may call here');
    });

    it('tells a guest in the studio too, since they are at the station', () => {
        expect(systemOf(turn({ ...visit, speaker: mira, location: 'Atlanta, GA' }))).toContain('The station broadcasts from Atlanta, GA');
    });

    it('tells a co-host too', () => {
        expect(systemOf(turn({ ...banter, speaker: lemmy, location: 'Atlanta, GA' }))).toContain('The station broadcasts from Atlanta, GA');
    });

    it('says no here at all for a station with no location', () => {
        expect(systemOf(turn({ ...base, speaker: host }))).toContain('You have not been told where the station is');
    });

    it('leaves a caller their own here, since they rang in from somewhere else', () => {
        const rules = systemOf(turn({ ...base, speaker: dale, location: 'Atlanta, GA' }));

        expect(rules).not.toContain('broadcasts from');
        expect(rules).not.toContain('You have not been told where the station is');
    });
});

// Notes are everything a grounded programme may state as fact, said the way a phone-in about the
// records is held to the notes under each record.
describe('a programme with notes', () => {
    const notes = ['The TR-808 came out in 1980.', 'Roland stopped making it in 1983.'];
    const podcast = { kind: 'podcast', title: 'The machine nobody wanted', ordinal: 1, words: 200 } as const;

    it('hands the outline the notes by index and holds it to them', () => {
        const user = String(outlinePrompt({ kind: 'podcast', beats: 3, wordsPerBeat: 200, items: notes })[1]?.content);

        expect(user).toContain('0. The TR-808 came out in 1980.');
        expect(user).toContain('Give every beat the notes it covers in "itemIndexes", and use every note somewhere.');
        expect(user).toContain('These notes are everything the station knows about this.');
    });

    // Two rules that disagree produce neither: a programme with notes has source material.
    it('does not tell an outline with notes that it has none', () => {
        const user = String(outlinePrompt({ kind: 'podcast', beats: 3, wordsPerBeat: 200, items: notes })[1]?.content);

        expect(user).not.toContain('You have been given no source material');
        expect(user).not.toContain('The station knows nothing about any record');
    });

    it('tells a beat its own notes and that they are all the station knows', () => {
        const user = userOf(turn({ ...podcast, items: [notes[0]!], grounded: true }));

        expect(user).toContain('What this beat covers:\n- The TR-808 came out in 1980.');
        expect(user).toContain('Say nothing else about it as fact');
        expect(user).not.toContain("covers none of the programme's notes");
    });

    it('tells a beat that carries none of the notes to state no facts at all', () => {
        const user = userOf(turn({ ...podcast, grounded: true }));

        expect(user).toContain("This beat covers none of the programme's notes, so state no facts in it");
        expect(user).not.toContain('What this beat covers');
    });

    it('says nothing about notes to a beat of a programme that was given none', () => {
        const user = userOf(turn(podcast));

        expect(user).not.toContain('notes');
    });
});

// A beat is written from the same sheet as a break, so the same rule holds: where the sheet is in another
// language than the programme, its own wording stays out and only what describes the character goes in.
describe('a beat for a sheet in another language than the programme', () => {
    const english = sheet({
        background: 'Has rung the show every week since it started.',
        samples: ['I want to believe it, I really do, but show me the paperwork.'],
        catchphrases: ['Show me the paperwork'],
    });

    it('leaves out the sheet’s own wording', () => {
        const system = systemOf(turn({ ...base, persona: english, language: 'de' }));

        expect(system).toContain('Has rung the show every week since it started.');
        expect(system).not.toContain('paperwork');
    });

    it('keeps it where the sheet is written in the programme’s language', () => {
        expect(systemOf(turn({ ...base, persona: { ...english, sheetLanguage: 'de' }, language: 'de' }))).toContain('paperwork');
    });
});
