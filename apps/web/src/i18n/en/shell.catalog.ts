/**
 * The shell's words: the header's tabs, the phone's bar and menu, the command palette, the header's corner
 * and the names of the console's themes.
 */
export const shell = {
    operatorMfa: {
        title: 'Your account is protected by a password alone',
        body: 'You run this station, so anybody who learns your password can too. Add an authenticator app, a passkey or a linked sign-in in <settings>Settings, Sign-in and security</settings>.',
    },
    destination: {
        desk: 'Desk',
        programme: 'Programme',
        library: 'Library',
        voice: 'Voice',
        checkup: 'Check-up',
        settings: 'Settings',
        plugins: 'Plugins',
        plugin: 'Plugin',
        record: 'Record',
    },
    navItem: {
        attention_one: '{{label}}, {{count}} thing needs attention',
        attention_other: '{{label}}, {{count}} things need attention',
        withHint: '{{label}}. {{hint}}',
    },
    headerNav: {
        label: 'Destinations',
        key: 'Press {{key}}',
    },
    onAir: {
        tag: 'On air',
        label: 'On air: {{title}}, {{remaining}} left. Open the desk.',
        labelNoTime: 'On air: {{title}}. Open the desk.',
    },
    logout: 'Logout',
    phoneMenu: {
        label: 'More',
    },
    phoneTabs: {
        label: 'Destinations',
    },
    clock: {
        label: 'Station clock',
        stationLabel: 'The time where the station is',
        station: 'station {{time}}',
        stationZone: 'The time where the station is ({{zone}}). The schedule and everything a presenter says about the time run on this clock.',
    },
    update: {
        title: 'deadair {{version}} is out. See what changed.',
        isOut: '<version>{{version}}</version> is out',
    },
    jumpTo: {
        group: {
            destinations: 'Destinations',
            records: 'Records',
            artists: 'Artists',
            characters: 'Characters',
        },
        deskDescription: 'What is going out, what needs you, and what is next',
        artist: 'Artist',
        caller: 'Caller',
        guest: 'Guest',
        host: 'Host',
        searching: 'Searching…',
        nothingFound: 'No page, record or character by that name.',
        placeholder: 'Jump to anything',
    },
    theme: {
        carbon: {
            name: 'Carbon',
            blurb: 'The studio at night. Phosphor green on carbon.',
        },
        white: {
            name: 'Studio White',
            blurb: 'Daylight and paper. Rules instead of fills.',
        },
        neon: {
            name: 'Neon Transmitter',
            blurb: 'Neon yellow on teal-black, lit cyan and magenta. Loudest of the three.',
        },
    },
} as const;
