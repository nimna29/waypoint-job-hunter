# Real page count for a .docx, measured by Word itself.
#
# The CV has a hard two-page limit. Estimating pages from character counts
# is guesswork - fonts, spacing and widow control all move the boundary - so
# this asks the renderer that actually decides. Word is installed on this
# machine; if it ever is not, the caller treats a non-zero exit as "unknown"
# rather than as a failure.
#
#   powershell -File scripts/page-count.ps1 -Path <file.docx>

param(
    [Parameter(Mandatory = $true)][string]$Path,
    # Print the paragraph that starts each page, so it is obvious what is
    # spilling over and therefore what is worth cutting.
    [switch]$Detail
)

$ErrorActionPreference = 'Stop'
$full = (Resolve-Path -LiteralPath $Path).Path

# WHY THE CLEANUP AT THE BOTTOM IS AS THOROUGH AS IT IS.
#
# Every reference Word hands out keeps WINWORD.EXE alive, and Quit() sits inside a
# catch, so a failed shutdown was silent. On 2026-08-30 nineteen invisible Word
# processes had built up across sessions. They broke the measurement outright - the
# build started reporting "Word not available" and page counts could not be trusted -
# and the user saw a machine full of Word instances they had not opened.
#
# Releasing each Paragraph and Range as the loops go was tried and REVERTED: Word
# returns the same wrapper identity for a given paragraph, so releasing it
# disconnects the cached RCW and the next Item() fails with "Index was outside the
# bounds of the array", and the fill measurement silently degrades to -1. The loops
# below are therefore left exactly as they were. The GC pass and the process
# backstop in the finally block are what actually close Word.

# The PIDs of any Word the USER already had open. Only processes started after this
# line are ever eligible to be cleaned up, so a document they are working on is never
# touched no matter how badly this script fails.
$preexisting = @(Get-Process WINWORD -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty Id)

$word = $null
$doc = $null
try {
    $word = New-Object -ComObject Word.Application
    $word.Visible = $false
    $word.DisplayAlerts = 0

    # Open read-only, without adding to the recent-files list.
    $doc = $word.Documents.Open($full, $false, $true, $false)

    # Repaginate before asking, or the count can come back as 1 on a fresh open.
    $doc.Repaginate()
    $pages = $doc.ComputeStatistics(2)   # 2 = wdStatisticPages
    $words = $doc.ComputeStatistics(0)   # 0 = wdStatisticWords

    # How far down the LAST page the content actually reaches.
    #
    # Page count alone is not enough: a CV can be two pages and still stop a
    # third of the way down page two, which reads as unfinished. Word can say
    # where the final paragraph sits, so the fill is measurable rather than a
    # matter of squinting at the preview.
    $fill = -1
    try {
        $last = $null
        for ($i = $doc.Paragraphs.Count; $i -ge 1; $i--) {
            $p = $doc.Paragraphs.Item($i)
            if (($p.Range.Text -replace "[\r\a\x07\s]", "")) { $last = $p; break }
        }
        if ($last) {
            $top = $doc.PageSetup.TopMargin
            $usable = $doc.PageSetup.PageHeight - $top - $doc.PageSetup.BottomMargin
            # 6 = wdVerticalPositionRelativeToPage, in points from the page top
            $y = $last.Range.Information(6)
            $fill = [math]::Round(100 * ($y - $top) / $usable)
            if ($fill -lt 0) { $fill = 0 }
            if ($fill -gt 100) { $fill = 100 }
        }
    }
    catch { $fill = -1 }

    Write-Output "pages=$pages words=$words fill=$fill"

    if ($Detail) {
        # Deliberately NOT calling ReleaseComObject per paragraph here. Word hands
        # back the same wrapper identity for a given Paragraph, and releasing it
        # disconnects the cached RCW, so the next Item() fails with "Index was
        # outside the bounds of the array". The GC pass and the process backstop in
        # the finally block below are what actually close Word, and they do it
        # without corrupting the object model mid-run.
        $seen = @{}
        $n = $doc.Paragraphs.Count
        for ($i = 1; $i -le $n; $i++) {
            $p = $doc.Paragraphs.Item($i)
            $text = ($p.Range.Text -replace "[\r\a\x07]", "").Trim()
            if (-not $text) { continue }
            # 3 = wdActiveEndPageNumber
            $page = $p.Range.Information(3)
            if (-not $seen.ContainsKey($page)) {
                $seen[$page] = $true
                $snippet = if ($text.Length -gt 70) { $text.Substring(0, 70) } else { $text }
                Write-Output ("page {0} starts: {1}" -f $page, $snippet)
            }
        }
    }
}
finally {
    if ($doc) { try { $doc.Close(0) } catch {} }
    if ($word) { try { $word.Quit(0) } catch {} }
    foreach ($o in @($doc, $word)) {
        if ($o) { try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($o) } catch {} }
    }
    $doc = $null
    $word = $null

    # Runtime Callable Wrappers are only dropped when the finalisers run, and Word
    # stays alive until then. Twice, because the first pass queues the finalisers
    # and the second collects what they released.
    [GC]::Collect(); [GC]::WaitForPendingFinalizers()
    [GC]::Collect(); [GC]::WaitForPendingFinalizers()

    # Backstop. If Quit() failed silently - which is exactly how nineteen invisible
    # Word processes accumulated - end the one this script started, and only that
    # one. Anything in $preexisting was open before this script ran and is left
    # completely alone, so a document the user is editing is never at risk.
    Start-Sleep -Milliseconds 300
    $leaked = @(Get-Process WINWORD -ErrorAction SilentlyContinue |
        Where-Object { $preexisting -notcontains $_.Id -and -not $_.MainWindowTitle })
    foreach ($proc in $leaked) {
        try { $proc.CloseMainWindow() | Out-Null } catch {}
        try {
            if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction Stop }
        }
        catch {}
    }
}
