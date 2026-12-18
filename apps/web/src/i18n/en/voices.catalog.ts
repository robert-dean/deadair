/** Voices: what the station can sound like, who speaks in each voice, and where the mapping is set. */
export const voices = {
    title: 'Voices',
    spokenBy: 'Spoken by <anchor>{{plugin}}</anchor>, where what each of these maps to is set.',
    description: 'What the station can sound like.',
    error: {
        title: 'Voices could not be loaded',
        fallback: 'The voice list is unavailable.',
    },
    empty: {
        title: 'The station has no voice yet',
        fallback: 'No plugin is available to speak.',
    },
    row: {
        news: 'the news',
        firstTime: 'Speaking it for the first time, which takes a moment. After that it is cached.',
        play: 'Play a sample of {{label}}',
        pause: 'Pause the sample of {{label}}',
        playFailed: 'That voice could not be previewed.',
    },
    making: {
        title: 'Make a voice',
        description:
            'Give the speech server a new voice, from a recording or a blend of voices it already has. It is made on the server, and the station speaks in it once a voice above is mapped onto it. A name a voice above already uses is replaced where the server allows it, and that voice sounds different from its next break.',
        where: 'Made on',
        mode: {
            clip: 'From a recording',
            blend: 'A blend',
        },
        name: {
            label: 'Name',
            description: 'What the server will call it: letters, digits, dashes and underscores.',
            invalid: 'Start with a letter or digit, then use only letters, digits, dashes and underscores, up to 64 characters.',
        },
        label: {
            label: 'Label',
            description: 'How it reads in lists, if the server keeps one.',
        },
        clip: {
            drop: 'Drop a recording here, or click to choose one',
            hint: 'Takes {{formats}}, up to 25 MB. A clean 10 to 20 seconds of one speaker works best.',
            transcript: {
                label: 'What is said in it',
                description: 'Optional. Some engines copy a voice more closely when they know the words.',
            },
        },
        blend: {
            voice: 'Voice',
            weight: 'Weight',
            voiceFor: 'Voice {{position}} of the blend',
            weightFor: 'Weight of voice {{position}}',
            remove: 'Take voice {{position}} out of the blend',
            add: 'Add a voice',
            named: 'The server keeps the blend under its name.',
            expression: 'A blend here is a recipe: the voice table holds it as written, and nothing is saved on the server.',
        },
        make: 'Make it',
        error: 'The voice could not be made',
    },
    made: {
        title: 'Made',
        what: 'The server now answers to this name:',
        engine: 'On the {{engine}} engine.',
        line: {
            label: 'Hear it say',
            placeholder: 'A line of your own, or leave empty for the usual one',
        },
        play: 'Hear the new voice',
        pause: 'Pause the new voice',
        playFailed: 'The new voice could not be heard.',
        mapIt: "To put it on the air, map a station voice onto it in <anchor>{{plugin}}'s voice table</anchor>.",
    },
    wrongVoice: "A voice that sounds wrong is a mapping to change: <anchor>edit the voice table in {{plugin}}'s settings</anchor>.",
} as const;
