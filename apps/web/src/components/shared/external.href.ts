/**
 * A link to somewhere outside the console, or nothing.
 *
 * For a URL that arrived as DATA: a feed item's page, the source a fact was read from, an episode's
 * page, a release on GitHub. Those come from whatever an upstream wrote, so only an absolute `http:`
 * or `https:` URL becomes a link; anything else (a `javascript:` or `data:` URL, a relative path that
 * would resolve against the console) answers `undefined`, and the anchor renders as plain text with
 * no target. React and the console's CSP each refuse a `javascript:` href already; this is the check
 * that does not depend on either.
 *
 * Not {@link safeHref}, which is for markdown this repository wrote and resolves a relative path into
 * the repository on purpose.
 */
export function externalHref(url: string | undefined): string | undefined {
    if (url === undefined) return undefined;
    let parsed: URL;
    try {
        parsed = new URL(url.trim());
    } catch {
        return undefined;
    }
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : undefined;
}
