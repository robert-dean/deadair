// A URL that arrived as data becomes a link only when it is absolute http(s). Anything else draws as
// text, so a feed or an upstream that writes `javascript:` or `data:` cannot hand the console a link
// that runs or renders something.

import { describe, expect, it } from 'vitest';

import { externalHref } from '../../../src/components/shared/external.href';

describe('externalHref', () => {
    it.each(['https://example.com/story', 'http://example.com/a?b=c#d', ' https://example.com/padded '])('keeps %s', url => {
        expect(externalHref(url)).toBe(new URL(url.trim()).href);
    });

    it.each([
        'javascript:alert(1)',
        'JavaScript:alert(1)',
        ' javascript:alert(1)',
        'java\tscript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'vbscript:msgbox(1)',
        'file:///etc/passwd',
        '/settings',
        '//example.com/protocol-relative',
        'example.com',
        '',
    ])('refuses %s', url => {
        expect(externalHref(url)).toBeUndefined();
    });

    it('answers nothing for nothing', () => {
        expect(externalHref(undefined)).toBeUndefined();
    });
});
