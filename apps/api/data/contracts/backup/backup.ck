options {
    keys: {
        area: backup
    }
    services: {
        BackupService: "#src/modules/backup/backup.service.js"
    }
    security: {
        # Every route here is the manage floor and none overrides it downward. The export is a read, but
        # it leaves the station as a file, and from the settings part on it names which secrets are set
        # and carries every plugin's configuration, which is `PluginLog`'s bar and for the same reason.
        policy: platform.manage
    }
}

# None of the three is an MCP tool. An export is a file for a person to keep, and an import writes a
# whole station's worth of configuration in one call, which is not something to hand to a model.

operation /backup/export: {
    get: { # Everything an operator wrote on this station, as one file
        name: Export station backup
        mcp: exclude
        service: BackupService.exportBackup
        query: {
            include?: array(BackupSection) # The parts to carry. Absent carries every part
        }
        response: {
            200: {
                application/json: StationBackup
                headers: {
                    Content-Disposition?: string
                }
            }
        }
    }
}

operation /backup/import/preview: {
    post: { # Reads a backup and reports what importing it would add, change, skip and leave out. Keeps nothing
        name: Preview station backup import
        mcp: exclude
        service: BackupService.previewImport
        query: {
            include?: array(BackupSection) # The parts of the file to take. Absent takes every part it carries
        }
        request: {
            application/json: StationBackup
        }
        response: {
            200: {
                application/json: BackupImportReport
            }
        }
    }
}

operation /backup/import: {
    post: { # Merges a backup into this station: adds what is new, leaves what is here alone, and answers with what it did. All or nothing
        name: Import station backup
        mcp: exclude
        service: BackupService.importBackup
        query: {
            include?: array(BackupSection) # The parts of the file to take. Absent takes every part it carries
        }
        request: {
            application/json: StationBackup
        }
        response: {
            200: {
                application/json: BackupImportReport
            }
        }
    }
}
