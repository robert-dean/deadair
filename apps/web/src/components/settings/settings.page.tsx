import { useState, type ReactNode } from 'react';
import { Card, Stack } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { ConfigFieldDescriptor, StationSettingDescriptor, StationSettings } from '@deadair/sdk';

import { useSettings, useUpdateSettings } from '../../api/settings.queries';
import { EmptyState } from '../shared/empty.state';
import { ErrorAlert } from '../shared/error.alert';
import { Eyebrow } from '../shared/eyebrow';
import { PageSkeleton } from '../shared/page.skeleton';
import { QueryView } from '../shared/query.view';
import { SectionHeading } from '../shared/section.heading';
import { AppearanceCard } from './appearance.card';
import { LanguagesCard } from './languages.card';
import { ConfigFieldsForm } from './config.fields.form';
import { InvitationsCard } from './invitations.card';
import { BackupCard } from './backup.card';
import { EventDestinationsCard } from './event.destinations.card';
import { PeopleCard } from './people.card';
import { PluginGrantsCard } from './plugin.grants.card';
import { ProvidersCard } from './providers.card';
import { SecurityCard } from './security.card';
import { SignedInDevicesCard } from './signed.in.devices.card';
import { ApiKeysCard } from './api.keys.card';
import { ChatAccountsCard } from './chat.accounts.card';
import { SETTINGS_SECTIONS, type SettingsSection, type SettingsSectionId } from './settings.shell';
import { UnsavedGuard } from './unsaved.guard';
import { BreakArtCard } from './break.art.card';
import { StorageCard } from './storage.card';
import { ConnectedAppsCard } from './connected.apps.card';
import { OAuthClientsCard } from './oauth.clients.card';
import { SigninCheckCard } from './signin.check.card';
import { InvitationPreviewCard } from './invitation.preview.card';

/**
 * One section of Settings, as its own page.
 *
 * It was the whole page: nine cards in one scroll with a list of anchors beside them. What that
 * cost was not layout — an operator who came to change the mount read four sections they did not
 * want on the way, and the lit entry in the list came from a scroll spy that could disagree with
 * the address bar. A section is a place, so it is a route, and the URL is the only state.
 *
 * Still one form per section and one save with it, which is what it always was: the API write is
 * partial, so a section knows nothing about the others and cannot clear them. That was already true
 * when they shared a page; now nothing about the page suggests otherwise.
 */
export function SettingsSectionPage({ section: id }: SettingsSectionPageProps) {
    const { t } = useTranslation('settings');
    const section = SETTINGS_SECTIONS.find(candidate => candidate.id === id);

    // Unreachable from a route file, which names its section as a literal the union checks. Here
    // for the hand-edited URL and for the reader: `find` answers `undefined` and this says what
    // that would mean rather than letting it fall through as an empty page.
    if (section === undefined) return <ErrorAlert title={t('page.noSection.title')} fallback={t('page.noSection.body', { id })} />;

    // The three that answer to nothing in the registry do not need the settings read at all, so
    // they do not wait on it. Split into its own component rather than branched inside one, because
    // the difference between them IS whether a hook runs.
    if (section.group === undefined) return <StandaloneSection section={section} />;

    // Sign-in and security is two halves on one page, and the heading over each is what says so. The
    // person signed in owns the first: their factors, keys and the apps they approved, whatever their
    // role. The station owns the second: the form is the providers, the allowlist and whether apps may
    // connect, the card under it says whether those providers answer, and the last lists the apps
    // that have registered. The form carries a title of its own rather than the section's, because it
    // saves the station half only, and a button reading "Save sign-in and security" would promise the
    // other half as well.
    if (section.id === 'security')
        return (
            <Stack gap="xl">
                <Stack gap="xs">
                    <Eyebrow>{t('page.security.account')}</Eyebrow>
                    <Stack gap="lg">
                        <SecurityCard />
                        <SignedInDevicesCard />
                        <ApiKeysCard />
                        <ChatAccountsCard />
                        <ConnectedAppsCard />
                    </Stack>
                </Stack>
                <Stack gap="xs">
                    <Eyebrow>{t('page.security.station')}</Eyebrow>
                    <Stack gap="lg">
                        <SettingsGroupPage
                            group={section.group}
                            label={t('page.security.everyone')}
                            header={<SectionHeader title={t('page.security.everyone')} blurb={section.blurb} />}
                        />
                        <SigninCheckCard />
                        <OAuthClientsCard />
                    </Stack>
                </Stack>
            </Stack>
        );

    // Mail is the server and the invitation's wording, so the invitation as it would be sent sits
    // under the form, the way the sign-in check sits under the providers.
    if (section.id === 'mail')
        return (
            <Stack gap="lg">
                <SettingsGroupPage
                    group={section.group}
                    label={section.label}
                    header={<SectionHeader title={section.label} blurb={section.blurb} />}
                />
                <InvitationPreviewCard />
            </Stack>
        );

    return <SettingsGroupPage group={section.group} label={section.label} header={<SectionHeader title={section.label} blurb={section.blurb} />} />;
}

/** The title and the sentence that open a section's form. */
function SectionHeader({ title, blurb }: { title: string; blurb?: string }) {
    return <SectionHeading title={title} description={blurb} />;
}

export interface SettingsSectionPageProps {
    /** Which section this page is. Every settings route names its own. */
    section: SettingsSectionId;
}

/**
 * A section whose contents are a card of its own rather than declared settings.
 *
 * Appearance writes to this browser, Storage is read-only, Grants is somebody else's question,
 * and Artwork is pictures rather than settings — every layer of `AppConfig` holds text, so an
 * image was never going to be one.
 * None of them reads `GET /settings`, so none of them shows a skeleton waiting for it.
 */
function StandaloneSection({ section }: { section: SettingsSection }) {
    const { t } = useTranslation('settings');
    if (section.id === 'appearance') return <AppearanceCard />;
    if (section.id === 'languages') return <LanguagesCard />;
    if (section.id === 'artwork') return <BreakArtCard />;
    // Invite first: it is the way in, and the people list below is what an invitation becomes.
    if (section.id === 'people')
        return (
            <Stack gap="lg">
                <InvitationsCard />
                <PeopleCard />
            </Stack>
        );
    if (section.id === 'events') return <EventDestinationsCard />;
    if (section.id === 'backup') return <BackupCard />;
    if (section.id === 'storage') return <StorageCard />;
    if (section.id === 'grants') return <PluginGrantsCard />;
    // Its settings ARE declared, unlike the others here, and it still draws its own card: the
    // question is which plugin does a job, and a form of text fields holding plugin ids is the
    // shape that made the question hard to answer in the first place.
    if (section.id === 'providers') return <ProvidersCard />;
    // A section with no group and no card of its own is a list entry nobody finished. Said out
    // loud rather than rendered as a blank page.
    return <EmptyState title={t('page.unfinished.title')}>{t('page.unfinished.body')}</EmptyState>;
}

/**
 * One declared group of settings, drawn as a form with its own save.
 *
 * Exported because not every group is a section of this page. `phrasings` is drawn by the Voice
 * page's Phrasings tab, beside everything else about what the station says, and it is the same
 * form: the rendering is `ConfigFieldsForm` and the write is partial, so a group knows nothing about
 * the others wherever it is drawn. A tab that wrote its own copy of this would be a second place
 * for the skeleton, the empty state and the unsaved guard to drift.
 */
export function SettingsGroupPage({ group, label, header }: SettingsGroupPageProps) {
    const { t } = useTranslation('settings');
    const settings = useSettings();

    // One flag rather than the set this held while every section shared a page: there is one form
    // here now, so there is nothing to aggregate.
    const [unsaved, setUnsaved] = useState(false);

    const fieldsOf = (data: StationSettings) => data.descriptors.filter(descriptor => descriptor.group === group);

    // The width matters as much as the shape: this is a card inside `maw={720}`, and a full-width
    // placeholder is a different page than the one that replaces it. A failed refetch keeps the
    // form under the alert, where blanking it would throw away whatever was being typed.
    return (
        <Stack gap="lg">
            <QueryView
                query={settings}
                skeleton={<PageSkeleton variant="rows" count={4} />}
                errorTitle={t('page.unavailable.title')}
                errorFallback={t('page.unavailable.fallback')}
                // A group with nothing in it is not an empty card: it is a group whose settings have
                // not been built yet, and drawing a heading over nothing invites the operator to look
                // for them. The section list leaves it out for the same reason, so this is only
                // reachable by typing the URL.
                isEmpty={data => fieldsOf(data).length === 0}
                empty={<EmptyState title={t('page.emptyGroup.title', { name: label.toLowerCase() })}>{t('page.emptyGroup.body')}</EmptyState>}
            >
                {data => (
                    <>
                        <UnsavedGuard dirty={unsaved} />
                        <SettingsGroupCard label={label} header={header} fields={fieldsOf(data)} settings={data} onDirtyChange={setUnsaved} />
                    </>
                )}
            </QueryView>
        </Stack>
    );
}

export interface SettingsGroupPageProps {
    /** The declared group to draw. */
    group: StationSettingDescriptor['group'];
    /** What the group is called, for the save button and the empty state. */
    label: string;
    /**
     * What opens the card. The settings page names the section in it; a tab body leaves it out,
     * because its own header and the selected tab already say what this is.
     */
    header?: ReactNode;
}

interface SettingsGroupCardProps {
    label: string;
    header?: ReactNode;
    /** This group's declared fields, already filtered by the caller that checked there are any. */
    fields: readonly ConfigFieldDescriptor[];
    settings: StationSettings;
    onDirtyChange: (dirty: boolean) => void;
}

function SettingsGroupCard({ label, header, fields, settings, onDirtyChange }: SettingsGroupCardProps) {
    // A mutation per section, so a save in one does not put another section's button into a
    // pending state or show it somebody else's error. It reads oddly now that a section is a page
    // on its own, and it is still the right shape: the write is partial, and this is what says so.
    const { t } = useTranslation('settings');
    const save = useUpdateSettings();

    return (
        // No anchor and no `scrollMarginTop`: the section list used to jump to this card, and it
        // navigates to this page instead.
        // `overflow` visible, against the Card default, so the form's save bar can stick to the
        // bottom of the page: a sticky element cannot escape an ancestor that clips.
        <Card padding="lg" style={{ overflow: 'visible' }}>
            <Stack gap="md">
                {header}

                <ConfigFieldsForm
                    fields={fields}
                    stored={settings.values}
                    secretsConfigured={settings.configured}
                    // What the three "leave empty to …" settings fall back to. Worked out by the
                    // station rather than the console, because two of them come from the environment
                    // it was deployed with and one from the server's own clock.
                    derived={settings.derived}
                    onSubmit={submission => save.mutateAsync(submission)}
                    pending={save.isPending}
                    succeeded={save.isSuccess}
                    error={save.error}
                    submitLabel={t('page.save.label', { name: label.toLowerCase() })}
                    failureTitle={t('page.save.failureTitle')}
                    failureMessage={t('page.save.failureMessage')}
                    onDirtyChange={onDirtyChange}
                    saveBar
                />
            </Stack>
        </Card>
    );
}
