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
        const seen = new Set<string>();
        let proposed = 0;

        for (const entry of file.entries) {
            const written = entry.written.trim();
            const identity = written.toLowerCase();
            if (written === '' || seen.has(identity) || (await this.pronunciations.holds(written))) {
                reading.skipped.push(entry.written);
                continue;
            }
            seen.add(identity);

            await this.pronunciations.add(await this.draftOf(entry));
            reading.adding.push(written);
            if (entry.state === 'active') proposed += 1;
        }

        if (proposed > 0) {
            reading.notices.push(
                `${proposed} ${proposed === 1 ? 'entry arrives' : 'entries arrive'} as proposals: the station says nothing differently until each is accepted under Pronunciations`,
            );
        }
        return reading;
    }

    private async draftOf(entry: LexiconFileEntry): Promise<PronunciationDraft> {
        const subject = entry.subject === undefined ? undefined : await this.subjectHere(entry.subject);
        return {
            written: entry.written,
            spoken: entry.spoken,
            state: entry.state === 'active' ? 'suggested' : 'rejected',
            origin: entry.origin,
            ...(entry.sourceUrl === undefined ? {} : { sourceUrl: entry.sourceUrl }),
            ...(entry.sourceQuote === undefined ? {} : { sourceQuote: entry.sourceQuote }),
            ...(subject === undefined ? {} : { subjectKind: entry.subject!.kind, subjectId: subject }),
        };
    }

    /** The id of the record a file names, in this library, by the resolver's own keys. */
    private async subjectHere(subject: LexiconFileSubject): Promise<string | undefined> {
        const artistKey = normalizeKey(subject.artist);
        if (subject.kind === 'artist') return (await this.records.artists([artistKey]))[0]?.id;
        if (subject.name === undefined) return undefined;

        const key = normalizeKey(subject.name);
        const rows = subject.kind === 'album' ? await this.records.albums([artistKey]) : await this.records.tracks([artistKey]);
        return rows.find(row => row.key === key)?.id;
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
