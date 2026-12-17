import { createFileRoute } from '@tanstack/react-router';

import { SettingsSectionPage } from '../../components/settings/settings.page';
import { SettingsShell } from '../../components/settings/settings.shell';

export const Route = createFileRoute('/settings/backup')({ component: BackupSettingsRoute });

/** Backup: the station as one file, taken out and merged back in. */
function BackupSettingsRoute() {
    return (
        <SettingsShell active="backup">
            <SettingsSectionPage section="backup" />
        </SettingsShell>
    );
}
