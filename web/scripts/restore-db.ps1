# Restore the Waypoint database from a backup in the backup folder (Settings > Storage & folders).
#
#   cd web
#   npm run db:restore                          # restore the newest backup
#   npm run db:restore -- -File jobhunter-2026-08-22-0329.dump
#   npm run db:restore -- -Test                 # restore into a scratch database and verify
#   npm run db:restore -- -Test -Keep           # ...and leave it there to run the app against
#
# -Test is the one to run regularly. It restores into a throwaway database,
# counts what came back, and drops it again - so you find out that the backups
# work BEFORE the day you need them, without touching live data.
#
# A real restore is destructive: it drops and recreates the live database, so it
# asks for confirmation unless -Force is given.

param(
    [string]$File,
    [switch]$Test,
    [switch]$Force,
    [switch]$Keep,
    [string]$BackupDir
)

# The folder chosen in Settings > Storage & folders (job-hunter.config.json in
# the data folder), else BACKUP_DIR, else data/backups - the same order as
# web/src/lib/paths.ts.
if (-not $BackupDir) {
    $dataRoot = if ($env:JOBHUNTER_HOME) { $env:JOBHUNTER_HOME } else { Split-Path (Split-Path $PSScriptRoot -Parent) -Parent }
    $cfgFile = Join-Path $dataRoot 'job-hunter.config.json'
    $cfg = if (Test-Path $cfgFile) { Get-Content $cfgFile -Raw | ConvertFrom-Json } else { $null }
    $BackupDir = if ($cfg -and $cfg.backupDir) { $cfg.backupDir } elseif ($env:BACKUP_DIR) { $env:BACKUP_DIR } else { Join-Path $dataRoot 'data\backups' }
    if (-not [System.IO.Path]::IsPathRooted($BackupDir)) { $BackupDir = Join-Path $dataRoot $BackupDir }
}

$ErrorActionPreference = 'Stop'
# The database container from docker-compose.yml (waypoint-db since 2026-11-22).
$Container = if ($env:JOBHUNTER_DB_CONTAINER) { $env:JOBHUNTER_DB_CONTAINER } else { 'waypoint-db' }
$User = 'jobhunter'
$Live = 'jobhunter'
$Scratch = 'jobhunter_restore_test'

function Fail($msg) { Write-Error $msg; exit 1 }

if ((docker inspect -f '{{.State.Running}}' $Container 2>$null) -ne 'true') {
    Fail "The $Container container is not running. Start it with: docker compose up -d postgres"
}

if ($File) {
    $dump = Join-Path $BackupDir $File
} else {
    $newest = Get-ChildItem $BackupDir -Filter 'jobhunter-*.dump' -ErrorAction SilentlyContinue |
        Sort-Object Name -Descending | Select-Object -First 1
    if (-not $newest) { Fail "No backups found in $BackupDir" }
    $dump = $newest.FullName
}
if (-not (Test-Path $dump)) { Fail "Backup not found: $dump" }

$sizeMb = [math]::Round((Get-Item $dump).Length / 1MB, 2)
Write-Output "Backup:  $(Split-Path -Leaf $dump)  ($sizeMb MB)"

$target = if ($Test) { $Scratch } else { $Live }

if ($Test) {
    Write-Output "Mode:    TEST - restoring into '$Scratch', live data untouched"
} else {
    Write-Output "Mode:    LIVE RESTORE - this DROPS the current '$Live' database"
    if (-not $Force) {
        $answer = Read-Host "Type RESTORE to confirm"
        if ($answer -ne 'RESTORE') { Write-Output "Cancelled."; exit 0 }
    }
}

# Recreate the target. Existing connections must go first or the drop blocks.
docker exec $Container psql -U $User -d postgres -c `
    "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$target' and pid <> pg_backend_pid();" | Out-Null
docker exec $Container psql -U $User -d postgres -c "drop database if exists $target;" | Out-Null
docker exec $Container psql -U $User -d postgres -c "create database $target;" | Out-Null

Write-Output "Restoring..."
# Copy the dump into the container rather than piping it in. Windows PowerShell
# 5.1 has no safe way to push binary through the pipeline - it re-encodes the
# bytes and corrupts the dump - so the file goes across intact via docker cp.
$inside = '/tmp/jobhunter-restore.dump'
docker cp $dump "${Container}:$inside"
if ($LASTEXITCODE -ne 0) { Fail "docker cp failed" }

# --no-owner keeps it working if the role names ever differ.
docker exec $Container pg_restore -U $User -d $target --no-owner --exit-on-error $inside
$restoreCode = $LASTEXITCODE
docker exec $Container rm -f $inside | Out-Null
if ($restoreCode -ne 0) { Fail "pg_restore failed with exit code $restoreCode" }

$sql = @"
select 'jobs='       || (select count(*) from "Job") ||
       ' attachments='|| (select count(*) from "Attachment") ||
       ' withBytes=' || (select count(*) from "Attachment" where data is not null) ||
       ' bytesOk='   || (select count(*) from "Attachment" where data is not null and octet_length(data) = size) ||
       ' documents=' || (select count(*) from "Document") ||
       ' activities='|| (select count(*) from "Activity")
"@
# Feed the query in on stdin: passing it as -c loses the double quotes that
# PostgreSQL needs for the CamelCase table names, and it silently looks for a
# table called "job" instead of "Job".
$counts = $sql | docker exec -i $Container psql -U $User -d $target -t -A -f -

Write-Output ""
Write-Output "Restored: $($counts.Trim())"
Write-Output ""

# The harvest archive. The main dump carries its tables empty (backup-db.ts
# leaves the data out), so the newest harvest-archive-*.dump is loaded on top,
# and its counts are checked against what was recorded when it was written.
$archiveOk = $true
$hasArchiveTable = ("select to_regclass('public.""HarvestAdvert""') is not null" | docker exec -i $Container psql -U $User -d $target -t -A -f -).Trim()
$archiveDump = Get-ChildItem $BackupDir -Filter 'harvest-archive-*.dump' -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
if ($hasArchiveTable -eq 't' -and $archiveDump) {
    Push-Location (Join-Path $PSScriptRoot '..')
    try {
        npx tsx scripts/harvest-archive.ts --restore $archiveDump.Name --database $target --dir $BackupDir
        if ($LASTEXITCODE -ne 0) { $archiveOk = $false }
    } finally {
        Pop-Location
    }
} elseif ($hasArchiveTable -eq 't') {
    Write-Output "Harvest archive: no harvest-archive-*.dump yet - rebuild it from data/sources with: npm run harvest:archive"
} else {
    Write-Output "Harvest archive: this backup predates it - skipped."
}
Write-Output ""
if (-not $archiveOk -and -not $Test) {
    Write-Output "WARNING: the harvest archive did not restore. It can be rebuilt from the files: npm run harvest:archive"
}

if ($Test) {
    # The vault gate (docs/storage-migration-plan.md, phase 5). Counts and byte
    # lengths prove little; this re-hashes every attachment, every vault file and
    # every revision FROM THE RESTORED COPY, compares each file against the one
    # on disk, then writes the whole tree out of the restored copy into a temp
    # folder and verifies that too. Any mismatch fails the test.
    $vaultOk = $true
    $docs = ('select count(*) from "Doc"' | docker exec -i $Container psql -U $User -d $target -t -A -f -).Trim()
    if ([int]$docs -gt 0) {
        $envLine = Get-Content (Join-Path $PSScriptRoot '..\.env') | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
        $liveUrl = ($envLine -replace '^DATABASE_URL=', '').Trim('"')
        $env:DATABASE_URL = $liveUrl -replace "/$Live(\?|$)", "/$Scratch`$1"
        $tree = Join-Path $env:TEMP "jobhunter-restore-tree"
        if (Test-Path $tree) { Remove-Item -Recurse -Force $tree }
        New-Item -ItemType Directory -Force $tree | Out-Null
        Push-Location (Join-Path $PSScriptRoot '..')
        try {
            Write-Output "Vault: re-hashing everything in the restored copy against the repo..."
            npx tsx scripts/vault.ts verify --deep
            if ($LASTEXITCODE -ne 0) { $vaultOk = $false }
            Write-Output ""
            Write-Output "Vault: writing every file out of the restored copy, then verifying that tree..."
            npx tsx scripts/vault.ts pull --root $tree | Select-Object -Last 1
            if ($LASTEXITCODE -ne 0) { $vaultOk = $false }
            npx tsx scripts/vault.ts verify --root $tree | Select-Object -Last 1
            if ($LASTEXITCODE -ne 0) { $vaultOk = $false }
        } finally {
            Pop-Location
            Remove-Item Env:DATABASE_URL
            Remove-Item -Recurse -Force $tree -ErrorAction SilentlyContinue
        }
    } else {
        Write-Output "Vault: this backup predates the vault (no Doc rows) - skipped."
    }

    if (-not $Keep) {
        docker exec $Container psql -U $User -d postgres -c "drop database if exists $Scratch;" | Out-Null
    }
    Write-Output ""
    if (-not $vaultOk) { Fail "The restored copy FAILED the vault check - see above. Do not rely on this backup." }
    if (-not $archiveOk) { Fail "The harvest archive dump FAILED to restore - see above. The main backup is fine; rebuild the archive with: npm run harvest:archive" }
    if ($Keep) {
        Write-Output "Scratch database KEPT as '$Scratch'. The backup restores cleanly."
        Write-Output "Run the app against it (PowerShell, in web/, with your normal server stopped):"
        Write-Output "    `$env:DATABASE_URL = '<your DATABASE_URL with /$Live replaced by /$Scratch>'; npm run dev"
        Write-Output "Close that terminal afterwards so the variable goes with it, and drop the copy with:"
        Write-Output "    docker exec $Container psql -U $User -d postgres -c 'drop database $Scratch;'"
    } else {
        Write-Output "Scratch database dropped. The backup restores cleanly."
    }
    Write-Output "'bytesOk' equal to 'withBytes' means every uploaded PDF came back byte-for-byte."
} else {
    Write-Output "Live database restored."
    Write-Output "Now put the PDFs back on disk:  npm run files:sync -- --pull"
}
