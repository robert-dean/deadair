import { Injectable } from 'injectkit';
import { httpError } from '@maroonedsoftware/errors';
import { normalizeKey } from '#modules/catalog/catalog.keys.js';
import { NamedRecordsRepository } from '#modules/catalog/named.records.repository.js';
import {
    PronunciationRepository,
    type PronunciationDraft,
    type PronunciationEntry,
    type PronunciationSubjectKind,
} from './pronunciation.repository.js';
import type { LexiconFile, LexiconFileEntry, LexiconFileSubject } from './types/render.types.js';

/** What says, in the file itself, what this is. The contract refuses anything else before this is reached. */
export const LEXICON_FILE_FORMAT = 'deadair.lexicon';

/** The version of the document's shape. It moves only when the shape does, never with the station. */
export const LEXICON_FILE_VERSION = 1;

/** What a lexicon file did to this station, by each entry's written form. */
export interface LexiconFileReading {
    adding: string[];
    skipped: string[];
    notices: string[];
}

/**
 * The station's lexicon as a file, and that file back in.
 *
 * What travels is what somebody DECIDED: every entry an operator wrote, and every proposal one
 * accepted or turned down. A proposal nobody has decided on stays, since the mining pass will propose
 * it again on any station that reads the same article. A turned-down entry travels for the same
 * reason the state exists: dropped, the same article proposes it again forever.
 *
 * The record an article was about travels by name, because its id means nothing on another install,
 * and is dropped where this library does not hold it: an entry is just as useful without it.
 *
 * An import never changes an entry this station holds for the same written form, because a match is
 * not consent, and what it adds that would be SAID arrives as a proposal, so a file changes nothing
 * the station says until an operator accepts it. Through the repository, as the console's own create
 * is: the lexicon is read on every render, so there is no reload to defer.
 */
@Injectable()
export class LexiconFileService {
    constructor(
        private readonly pronunciations: PronunciationRepository,
        private readonly records: NamedRecordsRepository,
    ) {}

    /** Every decided entry, with its record named rather than numbered. */
    async exportFile(): Promise<LexiconFile> {
        const decided = (await this.pronunciations.list()).filter(entry => entry.state !== 'suggested');
        const names = await this.subjectNames(decided);

        return {
            format: LEXICON_FILE_FORMAT,
            version: LEXICON_FILE_VERSION,
            entries: decided.map(entry => {
                const subject =
                    entry.subjectKind === undefined || entry.subjectId === undefined
                        ? undefined
                        : names.get(`${entry.subjectKind}:${entry.subjectId}`);
                return {
                    written: entry.written,
                    spoken: entry.spoken,
                    state: entry.state === 'active' ? 'active' : 'rejected',
                    origin: entry.origin,
                    ...(entry.sourceUrl === undefined ? {} : { sourceUrl: entry.sourceUrl }),
                    ...(entry.sourceQuote === undefined ? {} : { sourceQuote: entry.sourceQuote }),
                    ...(subject === undefined ? {} : { subject }),
                };
            }),
        };
    }

    /** Adds what is new, as a proposal where it would be said, and leaves every written form this station holds alone. */
    async importFile(file: LexiconFile): Promise<LexiconFileReading> {
        if (file.version > LEXICON_FILE_VERSION) {
            throw httpError(400).withDetails({
                message: `this station reads version ${LEXICON_FILE_VERSION} of a lexicon, and this file is version ${file.version}`,
            });
        }

        const reading: LexiconFileReading = { adding: [], skipped: [], notices: [] };
        // One read, one lookup per kind of record and a few inserts, however long the file is. An
        // entry at a time was quadratic: each one written read the whole lexicon back.
        const forms = file.entries.map(entry => entry.written.trim());
        const held = await this.pronunciations.heldAmong(forms);
        // Two entries are the same form if either side's lower-casing says so. Postgres's is the one
        // the unique index holds, and the two differ on a few letters.
        const seen = new Set<string>();
        const seenHere = new Set<string>();
        const taking: LexiconFileEntry[] = [];
        let proposed = 0;

        for (const [index, entry] of file.entries.entries()) {
            const written = forms[index]!;
            const here = held[index]!;
            if (written === '' || here.held || seen.has(written.toLowerCase()) || seenHere.has(here.identity)) {
                reading.skipped.push(entry.written);
                continue;
            }
            seen.add(written.toLowerCase());
            seenHere.add(here.identity);

            taking.push(entry);
            reading.adding.push(written);
            if (entry.state === 'active') proposed += 1;
        }
        const subjects = await this.subjectsHere(taking);
        await this.pronunciations.addEach(taking.map(entry => draftOf(entry, subjects)));

        if (proposed > 0) {
            reading.notices.push(
                `${proposed} ${proposed === 1 ? 'entry arrives' : 'entries arrive'} as proposals: the station says nothing differently until each is accepted under Pronunciations`,
            );
        }
        return reading;
    }

    /** The id of every record these entries name, in this library, by the resolver's own keys. The first row found under a name is the one kept. */
    private async subjectsHere(entries: readonly LexiconFileEntry[]): Promise<Map<string, string>> {
        const ids = new Map<string, string>();
        for (const kind of ['artist', 'album', 'track'] as const satisfies readonly PronunciationSubjectKind[]) {
            const artistKeys = entries.flatMap(({ subject }) => (subject?.kind === kind ? [normalizeKey(subject.artist)] : []));
            if (artistKeys.length === 0) continue;
            const rows =
                kind === 'artist'
                    ? await this.records.artists(artistKeys)
                    : kind === 'album'
                      ? await this.records.albums(artistKeys)
                      : await this.records.tracks(artistKeys);
            for (const row of rows) {
                const key = recordKey(kind, row.artistKey, row.key);
                if (!ids.has(key)) ids.set(key, row.id);
            }
        }
        return ids;
    }

    /** The names of every record these entries point at, keyed `kind:id`. */
    private async subjectNames(entries: readonly PronunciationEntry[]): Promise<Map<string, LexiconFileSubject>> {
        const names = new Map<string, LexiconFileSubject>();
        for (const kind of ['artist', 'album', 'track'] as const satisfies readonly PronunciationSubjectKind[]) {
            const ids = entries.filter(entry => entry.subjectKind === kind && entry.subjectId !== undefined).map(entry => entry.subjectId!);
            if (ids.length === 0) continue;
            for (const [id, named] of await this.records.namesOf(kind, ids)) {
                names.set(`${kind}:${id}`, { kind, artist: named.artist, ...(named.name === undefined ? {} : { name: named.name }) });
            }
        }
        return names;
    }
}

/** One entry as the row it becomes here, pointed at its record where this library holds one. */
function draftOf(entry: LexiconFileEntry, subjects: ReadonlyMap<string, string>): PronunciationDraft {
    const subjectId = entry.subject === undefined ? undefined : subjects.get(subjectKey(entry.subject));
    return {
        written: entry.written,
        spoken: entry.spoken,
        state: entry.state === 'active' ? 'suggested' : 'rejected',
        origin: entry.origin,
        ...(entry.sourceUrl === undefined ? {} : { sourceUrl: entry.sourceUrl }),
        ...(entry.sourceQuote === undefined ? {} : { sourceQuote: entry.sourceQuote }),
        ...(subjectId === undefined ? {} : { subjectKind: entry.subject!.kind, subjectId }),
    };
}

/** An album or a song named without its title finds nothing: every row of either has a key of its own. */
const subjectKey = ({ kind, artist, name }: LexiconFileSubject): string =>
    recordKey(kind, normalizeKey(artist), kind === 'artist' || name === undefined ? undefined : normalizeKey(name));

const recordKey = (kind: PronunciationSubjectKind, artistKey: string, key: string | undefined): string => JSON.stringify([kind, artistKey, key]);
