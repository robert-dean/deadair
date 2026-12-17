import { Injectable } from 'injectkit';
import { httpError } from '@maroonedsoftware/errors';
import { PadRepository, type Pad } from './pad.repository.js';
import { PadSetRepository } from './pad.set.repository.js';
import type { SoundboardFile } from './types/render.types.js';

/** What says, in the file itself, what this is. The contract refuses anything else before this is reached. */
export const SOUNDBOARD_FILE_FORMAT = 'deadair.soundboards';

/** The version of the document's shape. It moves only when the shape does, never with the station. */
export const SOUNDBOARD_FILE_VERSION = 1;

/** What a soundboards file did to this station, by each rack's label. */
export interface SoundboardFileReading {
    adding: string[];
    skipped: string[];
    notices: string[];
}

/**
 * The soundboards' racks as a file, and that file back in.
 *
 * The surprise in the design's table, and the reason this is its own file: a pad ROW is derived from
 * an audio file in the pad library, and the boot scan rewrites the store from that directory, so a
 * pad travels with its file (the archive, which is not built) and never in JSON. The racks are the
 * opposite. Which sounds are on which rack is authored and cannot be read back off the directory at
 * all, which is what migration 0023 split `board` from `pad_sets` to make expressible. So a rack
 * travels here with its sounds named by `(board, name)`, and a sound the receiving library does not
 * hold is a reported miss rather than a refusal, on a playlist's terms.
 *
 * A rack this station already has under the same key is left exactly as it is, because a key match is
 * not consent and a rack's key is what a character is pointed at. A new rack is on the air only for a
 * character named to it, so it needs no off switch. Written through the repositories, as the console's
 * own rack edits are: nothing caches a rack.
 */
@Injectable()
export class SoundboardFileService {
    constructor(
        private readonly sets: PadSetRepository,
        private readonly pads: PadRepository,
    ) {}

    /** Every rack, in the operator's order, each with every sound on it. */
    async exportFile(): Promise<SoundboardFile> {
        const [sets, pads] = await Promise.all([this.sets.list(), this.pads.list()]);
        const onSets = await this.sets.setsFor(pads.map(pad => pad.id));

        return {
            format: SOUNDBOARD_FILE_FORMAT,
            version: SOUNDBOARD_FILE_VERSION,
            sets: sets.map(set => ({
                key: set.key,
                label: set.label,
                pads: pads.filter(pad => onSets.get(pad.id)?.includes(set.key) === true).map(pad => ({ board: pad.board, name: pad.name })),
            })),
        };
    }

    /** Adds every rack this station does not have, with whichever of its sounds this library holds. */
    async importFile(file: SoundboardFile): Promise<SoundboardFileReading> {
        if (file.version > SOUNDBOARD_FILE_VERSION) {
            throw httpError(400).withDetails({
                message: `this station reads version ${SOUNDBOARD_FILE_VERSION} of a soundboards file, and this file is version ${file.version}`,
            });
        }

        const reading: SoundboardFileReading = { adding: [], skipped: [], notices: [] };
        const library = await this.pads.list();
        const find = (board: string, name: string): Pad | undefined =>
            library.find(pad => pad.board === board && pad.name.toLowerCase() === name.trim().toLowerCase());

        for (const entry of file.sets) {
            if ((await this.sets.byKey(entry.key)) !== undefined) {
                reading.skipped.push(entry.label);
                continue;
            }

            const set = await this.sets.ensure({ key: entry.key, label: entry.label });
            reading.adding.push(entry.label);

            const missing: string[] = [];
            for (const member of entry.pads) {
                const pad = find(member.board, member.name);
                if (pad === undefined) {
                    missing.push(`${member.board}/${member.name}`);
                    continue;
                }
                const outcome = await this.sets.add(set.id, pad.id);
                if (outcome === 'name-taken')
                    reading.notices.push(
                        `${entry.label}: ${member.board}/${member.name} was left off, since the rack already has a sound called ${pad.name}`,
                    );
            }
            if (missing.length > 0) {
                reading.notices.push(
                    `${entry.label}: ${missing.length} of its sounds are not in this pad library (${missing.join(', ')}), so the rack arrives without them`,
                );
            }
        }

        return reading;
    }
}
