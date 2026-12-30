import { parseMultiSelect, parseRows } from '@deadair/plugin-sdk';
import { addressInWords, oneLine } from '#modules/shared/credential.address.js';
import { parseSetting } from './setting.values.js';
import type { SettingDescriptor } from './settings.registry.js';

/** How much of a long value one line of a report shows. */
const SHOWN = 160;

/** How much is kept in front of the first difference, when a long value is shown from there. */
const LEAD_IN = 20;

/** What a byte count is divided by, so it is said in the gigabytes the settings page takes it in. */
const BYTES_PER_GB = 1024 ** 3;

/** An address inside a longer text, up to the next space or the next address in a comma-separated list. */
const ADDRESS_IN_TEXT = /[a-z][a-z\d+.-]*:\/\/(?:(?!,[a-z][a-z\d+.-]*:\/\/)\S)+/gi;

/** A value in words: `lead` is the station's own (a count of rows), `quoted` is what somebody typed. */
interface ValueWords {
    lead: string;
    text: string;
    quoted: boolean;
    /** Never cut: an address, already short but for its host, whose end is the part that says whose it is. */
    whole?: boolean;
}

/** Typed text as one line, with any sign-in or query inside an address left out. */
const typed = (text: string): string => oneLine(text.replace(ADDRESS_IN_TEXT, addressInWords));

const optionLabel = (options: readonly { value: string; label: string }[] | undefined, value: string): string | undefined =>
    options?.find(option => option.value === value)?.label;

/** A list's rows, by the columns it declares and never a credential's, whatever a file put in one. */
function rowsInWords(descriptor: SettingDescriptor, stored: string): ValueWords {
    const columns = (descriptor.columns ?? []).filter(column => column.type !== 'secret');
    const rows = parseRows(stored).map(row =>
        columns
            .flatMap(column => {
                const cell = row[column.key];
                if (cell === undefined) return [];
                return column.type === 'url' ? addressInWords(cell) : typed(optionLabel(column.options, cell) ?? cell);
            })
            .join(', '),
    );
    return { lead: rows.length === 0 ? '' : `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}: `, text: rows.join('; '), quoted: true };
}

function valueInWords(descriptor: SettingDescriptor, stored: string): ValueWords {
    const plain = (text: string): ValueWords => ({ lead: '', text, quoted: false });
    const quoted = (text: string): ValueWords => ({ lead: '', text, quoted: true });

    switch (descriptor.type) {
        case 'boolean':
            return plain(parseSetting(descriptor, stored) === true ? 'on' : 'off');
        case 'number': {
            const value = Number(parseSetting(descriptor, stored));
            if (descriptor.unit === 'fraction') return plain(`${Number((value * 100).toFixed(2))}%`);
            return plain(descriptor.unit === 'bytes' ? `${Number((value / BYTES_PER_GB).toFixed(2))} GB` : String(value));
        }
        case 'select': {
            const label = optionLabel(descriptor.options, stored);
            return label === undefined ? quoted(typed(stored)) : plain(label);
        }
        case 'multiselect':
            return quoted(
                parseMultiSelect(stored)
                    .map(value => typed(optionLabel(descriptor.options, value) ?? value))
                    .join(', '),
            );
        case 'list':
            return rowsInWords(descriptor, stored);
        case 'url':
            return { ...quoted(addressInWords(stored)), whole: true };
        default:
            return quoted(typed(stored));
    }
}

/** Where two texts part, as an index. */
function firstDifference(left: string, right: string): number {
    let index = 0;
    while (index < left.length && index < right.length && left[index] === right[index]) index += 1;
    return index;
}

/**
 * A value as it goes in the line. A long one is cut and says how long it is, and is cut around `from`
 * where that is past what would be shown, so a change at the end of a long text is still on the page.
 */
function shown({ lead, text, quoted, whole }: ValueWords, from = 0): string {
    if (text === '') return `${lead}empty`;
    if (!quoted) return `${lead}${text}`;

    // The line's own quotation marks are the only ones of their kind in it, so a value cannot close them.
    const quote = (words: string): string => `“${words.replace(/[“”]/g, '"')}”`;
    if (whole === true || text.length <= SHOWN) return `${lead}${quote(text)}`;

    const start = from > SHOWN - LEAD_IN ? Math.max(0, Math.min(from - LEAD_IN, text.length - SHOWN)) : 0;
    const end = start + SHOWN;
    // Half of a character left at either end by the cut is dropped.
    const part = text.slice(start, end).replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g, '');
    return `${lead}${quote(`${start > 0 ? '…' : ''}${part}${end < text.length ? '…' : ''}`)} (${text.length} characters in all)`;
}

/**
 * One line for a setting a file writes: its label, the value it becomes and, given `before`, the value
 * that replaces, both as they are stored.
 *
 * Shown to whoever is deciding on the import and kept in a report they may share, so it never holds a
 * credential: a secret setting is its label alone, a list's secret cells are not read, and a sign-in
 * or a query inside an address is left out. Where that leaves the two values reading the same, the
 * line says they differ in what is not shown rather than claiming a change from a value to itself.
 */
export function settingInWords(descriptor: SettingDescriptor, after: string, before?: string): string {
    if (descriptor.type === 'secret') return descriptor.label;

    const next = valueInWords(descriptor, after);
    if (before === undefined) return `${descriptor.label}: ${shown(next)}`;

    const previous = valueInWords(descriptor, before);
    if (previous.lead === next.lead && previous.text === next.text) {
        return `${descriptor.label}: ${shown(next)}, which differs from what is here only in a part not shown`;
    }
    const from = firstDifference(previous.text, next.text);
    return `${descriptor.label}: from ${shown(previous, from)} to ${shown(next, from)}`;
}
