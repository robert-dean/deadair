import { useState } from 'react';
import {
    ActionIcon,
    Alert,
    Anchor,
    Button,
    Card,
    Group,
    NumberInput,
    SegmentedControl,
    Select,
    Stack,
    Text,
    TextInput,
    Textarea,
} from '@mantine/core';
import { IconMicrophone, IconPlayerPauseFilled, IconPlayerPlayFilled, IconPlus, IconTrash } from '@tabler/icons-react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { VoiceMade, VoiceMakingEngine, VoiceMakingPlugin } from '@deadair/sdk';
import { Trans, useTranslation } from 'react-i18next';

import { fetchEngineAudition, useBlendVoices, useUploadVoiceClip, voiceMakingOptions } from '../../api/voices.queries';
import { CopyableCode } from '../shared/copyable.code';
import { ErrorAlert } from '../shared/error.alert';
import { Eyebrow } from '../shared/eyebrow';
import { severityColor } from '../shared/status';
import { UploadDropzone } from '../shared/upload.dropzone';
import { useVoicePreview } from './voice.preview';

/**
 * Making a voice on the speech server, from the console: a clip it is given, or a blend of voices it
 * already holds.
 *
 * ## What this makes is an ENGINE voice, and the card says so
 *
 * The station speaks in station voices, and what each one maps to is a row in the speech plugin's
 * own voice table, which only the plugin's settings form edits. So a voice made here is not on the
 * air and is not in the list above: it is a name the engine now answers to. The card shows that name
 * with a copy button, lets the operator hear it, and links to where a station voice is pointed at it.
 * Writing the plugin's table from here would be a second writer of a plugin's config, which the host
 * deliberately does not have.
 *
 * ## Only what the plugins offer is offered
 *
 * Each plugin says, per engine, which file types it takes and which voices it can blend, and the
 * card draws exactly that. An engine that can do neither is not listed, and with none at all the card
 * draws nothing: a station whose speech server cannot make voices has nothing to be told here.
 */
export function VoiceMakingCard() {
    const { t } = useTranslation('voices');
    const making = useQuery(voiceMakingOptions);
    const [where, setWhere] = useState<string | undefined>(undefined);
    const [made, setMade] = useState<VoiceMade | undefined>(undefined);

    const places = placesOf(making.data?.plugins ?? []);
    if (places.length === 0) return undefined;

    const chosen = places.find(place => place.key === where) ?? places[0]!;

    return (
        <Card>
            <Stack gap="sm">
                <Eyebrow>{t('making.title')}</Eyebrow>
                <Text c="dimmed" size="sm">
                    {t('making.description')}
                </Text>

                {places.length > 1 ? (
                    <Select
                        label={t('making.where')}
                        data={places.map(place => ({ value: place.key, label: place.label }))}
                        value={chosen.key}
                        onChange={value => {
                            setWhere(value ?? undefined);
                            setMade(undefined);
                        }}
                        allowDeselect={false}
                        style={{ maxWidth: '24rem' }}
                    />
                ) : undefined}

                <VoiceMakingForm key={chosen.key} place={chosen} onMade={setMade} />

                {made === undefined ? undefined : <MadeVoice made={made} pluginName={chosen.plugin.name} />}
            </Stack>
        </Card>
    );
}

/** One engine of one plugin that can make something, and what the picker calls it. */
interface Place {
    key: string;
    label: string;
    plugin: VoiceMakingPlugin;
    engine: VoiceMakingEngine;
}

/**
 * Every engine that can make something, the plugin the station speaks with first.
 *
 * The plugin's name leads the label only when there is more than one plugin, because a single
 * plugin's name in front of every row is a word the operator has to read past each time.
 */
export function placesOf(plugins: VoiceMakingPlugin[]): Place[] {
    const ordered = [...plugins].sort((a, b) => Number(b.speaking) - Number(a.speaking));
    const several = ordered.length > 1;

    return ordered.flatMap(plugin =>
        plugin.engines
            .filter(engine => engine.clips !== undefined || engine.blends !== undefined)
            .map(engine => ({
                key: `${plugin.pluginId}/${engine.engine ?? ''}`,
                label: several ? `${plugin.name}: ${engine.label}` : engine.label,
                plugin,
                engine,
            })),
    );
}

/** The engine-voice name the API accepts: `isSpeechVoiceName` in the plugin SDK, kept in step by hand. */
const VOICE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** `MAX_VOICE_CLIP_BYTES`, which the server enforces. Here so an obvious mistake is not a round trip. */
const MAX_CLIP_BYTES = 25 * 1024 * 1024;

/** `VoiceBlendRequest.parts`' ceiling in the contract. */
const MAX_BLEND_PARTS = 8;

/** A row of the blend as it is being typed: an emptied weight is `''` until a number goes back in. */
interface BlendRow {
    voice: string;
    weight: number | string;
}

function VoiceMakingForm({ place, onMade }: { place: Place; onMade: (made: VoiceMade) => void }) {
    const { t } = useTranslation('voices');
    const upload = useUploadVoiceClip();
    const blend = useBlendVoices();

    const { clips, blends } = place.engine;
    const [mode, setMode] = useState<'clip' | 'blend'>(clips === undefined ? 'blend' : 'clip');
    const [name, setName] = useState('');
    const [label, setLabel] = useState('');
    const [transcript, setTranscript] = useState('');
    const [file, setFile] = useState<File | undefined>(undefined);
    const [rows, setRows] = useState<BlendRow[]>([
        { voice: '', weight: 1 },
        { voice: '', weight: 1 },
    ]);

    const nameProblem = name.trim() !== '' && !VOICE_NAME.test(name.trim()) ? t('making.name.invalid') : undefined;
    const pending = upload.isPending || blend.isPending;
    const failure = mode === 'clip' ? upload.error : blend.error;

    const filled = rows.map(row => ({ voice: row.voice, weight: Number(row.weight) })).filter(row => row.voice !== '' && row.weight > 0);
    const ready = name.trim() !== '' && nameProblem === undefined && (mode === 'clip' ? file !== undefined : filled.length > 0);

    const send = async () => {
        const engine = place.engine.engine;
        if (mode === 'clip') {
            if (file === undefined) return;
            const body = new FormData();
            body.append('pluginId', place.plugin.pluginId);
            if (engine !== undefined) body.append('engine', engine);
            body.append('name', name.trim());
            if (label.trim() !== '') body.append('label', label.trim());
            if (transcript.trim() !== '') body.append('transcript', transcript.trim());
            body.append('file', file);

            onMade(await upload.mutateAsync(body));
        } else {
            onMade(
                await blend.mutateAsync({
                    pluginId: place.plugin.pluginId,
                    ...(engine === undefined ? {} : { engine }),
                    name: name.trim(),
                    ...(label.trim() === '' ? {} : { label: label.trim() }),
                    parts: filled,
                }),
            );
        }
    };

    return (
        <Stack gap="sm">
            {clips !== undefined && blends !== undefined ? (
                <SegmentedControl
                    value={mode}
                    onChange={value => setMode(value as 'clip' | 'blend')}
                    data={[
                        { value: 'clip', label: t('making.mode.clip') },
                        { value: 'blend', label: t('making.mode.blend') },
                    ]}
                    style={{ alignSelf: 'flex-start' }}
                />
            ) : undefined}

            {failure ? <ErrorAlert title={t('making.error')} error={failure} /> : undefined}

            <Group align="flex-start" gap="sm" grow>
                <TextInput
                    label={t('making.name.label')}
                    description={t('making.name.description')}
                    value={name}
                    onChange={event => setName(event.currentTarget.value)}
                    error={nameProblem}
                    required
                />
                <TextInput
                    label={t('making.label.label')}
                    description={t('making.label.description')}
                    value={label}
                    onChange={event => setLabel(event.currentTarget.value)}
                />
            </Group>

            {mode === 'clip' && clips !== undefined ? (
                <>
                    <UploadDropzone
                        icon={IconMicrophone}
                        prompt={file === undefined ? t('making.clip.drop') : file.name}
                        hint={t('making.clip.hint', { formats: clips.formats.join(', ') })}
                        onDrop={files => setFile(files[0])}
                        accept={acceptFor(clips.formats)}
                        maxSize={MAX_CLIP_BYTES}
                        maxFiles={1}
                        multiple={false}
                        loading={upload.isPending}
                    />
                    <Textarea
                        label={t('making.clip.transcript.label')}
                        description={t('making.clip.transcript.description')}
                        value={transcript}
                        onChange={event => setTranscript(event.currentTarget.value)}
                        autosize
                        minRows={2}
                    />
                </>
            ) : undefined}

            {mode === 'blend' && blends !== undefined ? (
                <Stack gap="xs">
                    {rows.map((row, index) => (
                        <Group key={index} gap="xs" align="flex-end" wrap="nowrap">
                            <Select
                                label={index === 0 ? t('making.blend.voice') : undefined}
                                aria-label={t('making.blend.voiceFor', { position: index + 1 })}
                                data={blends.voices}
                                value={row.voice === '' ? null : row.voice}
                                onChange={value => setRows(held => held.map((one, at) => (at === index ? { ...one, voice: value ?? '' } : one)))}
                                searchable
                                style={{ flex: 1 }}
                            />
                            <NumberInput
                                label={index === 0 ? t('making.blend.weight') : undefined}
                                aria-label={t('making.blend.weightFor', { position: index + 1 })}
                                value={row.weight}
                                min={0.01}
                                max={100}
                                step={0.5}
                                decimalScale={2}
                                onChange={value => setRows(held => held.map((one, at) => (at === index ? { ...one, weight: value } : one)))}
                                style={{ width: '7rem' }}
                            />
                            <ActionIcon
                                variant="subtle"
                                color="red"
                                size="lg"
                                aria-label={t('making.blend.remove', { position: index + 1 })}
                                disabled={rows.length === 1}
                                onClick={() => setRows(held => held.filter((_, at) => at !== index))}
                            >
                                <IconTrash size={16} />
                            </ActionIcon>
                        </Group>
                    ))}
                    <Group justify="space-between">
                        <Button
                            variant="subtle"
                            size="xs"
                            leftSection={<IconPlus size={14} />}
                            disabled={rows.length >= MAX_BLEND_PARTS}
                            onClick={() => setRows(held => [...held, { voice: '', weight: 1 }])}
                        >
                            {t('making.blend.add')}
                        </Button>
                        <Text size="xs" c="dimmed">
                            {blends.named ? t('making.blend.named') : t('making.blend.expression')}
                        </Text>
                    </Group>
                </Stack>
            ) : undefined}

            <Group justify="flex-end">
                <Button loading={pending} disabled={!ready} onClick={() => void send().catch(() => undefined)}>
                    {t('making.make')}
                </Button>
            </Group>
        </Stack>
    );
}

/**
 * What the dropzone filters on, from the engine's bare extensions.
 *
 * Extensions rather than MIME types, because a voicepack (`.pt`, `.npy`) has no MIME type a browser
 * will report, and the server checks the extension anyway.
 */
function acceptFor(formats: string[]): Record<string, string[]> {
    return { 'application/octet-stream': formats.map(format => `.${format}`), 'audio/*': formats.map(format => `.${format}`) };
}

/** The voice that was just made: its name to copy, a way to hear it, and where to put it to use. */
function MadeVoice({ made, pluginName }: { made: VoiceMade; pluginName: string }) {
    const { t } = useTranslation('voices');
    const preview = useVoicePreview();
    const [line, setLine] = useState('');
    const key = `${made.voice.engine ?? ''}/${made.voice.voice}`;

    return (
        <Alert variant="light" color="teal" title={t('made.title')}>
            <Stack gap="xs">
                <Text size="sm">{t('made.what')}</Text>
                <CopyableCode value={made.voice.voice} />
                {made.voice.engine === undefined ? undefined : (
                    <Text size="xs" c="dimmed">
                        {t('made.engine', { engine: made.voice.engine })}
                    </Text>
                )}
                {made.note === undefined ? undefined : <Text size="xs">{made.note}</Text>}

                <Group gap="xs" wrap="nowrap" align="flex-end">
                    <TextInput
                        label={t('made.line.label')}
                        placeholder={t('made.line.placeholder')}
                        value={line}
                        onChange={event => setLine(event.currentTarget.value)}
                        maxLength={500}
                        style={{ flex: 1 }}
                    />
                    <ActionIcon
                        variant="default"
                        size="lg"
                        loading={preview.isLoading(key)}
                        aria-label={preview.isPlaying(key) ? t('made.pause') : t('made.play')}
                        onClick={() => preview.play(key, () => fetchEngineAudition(made.pluginId, made.voice, line), t('made.playFailed'))}
                    >
                        {preview.isPlaying(key) ? <IconPlayerPauseFilled size={14} /> : <IconPlayerPlayFilled size={14} />}
                    </ActionIcon>
                </Group>
                {preview.failureFor(key) ? (
                    <Text size="xs" c={severityColor.failure}>
                        {preview.failureFor(key)}
                    </Text>
                ) : undefined}

                <Text size="xs">
                    <Trans
                        t={t}
                        i18nKey="made.mapIt"
                        values={{ plugin: pluginName }}
                        components={{
                            anchor: (
                                <Anchor
                                    size="xs"
                                    renderRoot={(props: object) => <Link to="/plugins/$id" params={{ id: made.pluginId }} {...props} />}
                                />
                            ),
                        }}
                    />
                </Text>
            </Stack>
        </Alert>
    );
}
