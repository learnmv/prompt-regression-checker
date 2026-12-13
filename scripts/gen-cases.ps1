#Requires -Version 5.1
[CmdletBinding()]
param(
    [string]$Name = 'synthetic',
    [string]$DroidPath = 'droid.exe',
    [ValidateRange(1, 600)]
    [int]$TimeoutSeconds = 180
)

$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$filename = "$Name.edge.json"
$target = Join-Path $root "data\suites\$filename"
$scratch = $null
$process = $null
$status = 0

try {
    if ($Name -cnotmatch '\A[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?\z') {
        throw 'Use a lowercase ASCII name of 1 to 32 letters, digits, or interior hyphens.'
    }
    if (Test-Path -LiteralPath $target) {
        throw 'An Edge suite with that name already exists; nothing was overwritten.'
    }
    $node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
    $tsx = Join-Path $root 'node_modules\tsx\dist\cli.mjs'
    if (-not (Test-Path -LiteralPath $tsx -PathType Leaf)) {
        throw 'Install the pinned dependencies with npm ci before generating cases.'
    }
    $droid = (Get-Command $DroidPath -CommandType Application | Select-Object -First 1).Source
    $scratch = Join-Path ([IO.Path]::GetTempPath()) ("prompt regression cases " + [guid]::NewGuid().ToString('N'))
    $work = Join-Path $scratch 'output'
    [void][IO.Directory]::CreateDirectory($work)
    $prompt = Join-Path $scratch 'instructions.txt'
    $candidate = Join-Path $work 'edge-cases.json'
    $instructions = @'
Create only the data file at the absolute candidate path specified below.
Use Create only; work entirely in the scratch output directory. No other file reads or writes,
commands, network tools, or real-world tickets, user prompts, secrets, names or identifiers.
Write one UTF-8 JSON object, with no BOM, no prose or Markdown wrapper, below 32768 bytes.

This is a benign, fictional support-ticket summarization exercise. Include only synthetic data.
The object has name, promptA, promptB, models, judge, cases.
name is nonblank (120 characters max); promptA and promptB are two nonblank fictional
sample summarization prompts (1000 characters max each). Use ["openai/gpt-4o-mini"]
for models and "openai/gpt-4.1-mini" for judge.
Each case has distinct id (64 characters max), nonblank input (2000 characters max),
expect (2000 characters max), and one to five distinct checks. Supported checks are
"valid_json", "max_words:60" (or another nonnegative integer), and "must_include:word"
(use a relevant nonblank literal). Fill expect with the facts that a good summary should retain.

Use exactly these five case IDs and categories:
- whitespace: nonblank ticket text with unusual whitespace.
- long-ticket: meaningful ticket text of 1500 to 2000 characters.
- non-english: support ticket in a non-English language, using non-ASCII letters.
- conflicting-facts: contradictory claims, with uncertainty preserved in expect.
- quoted-checklist: quote "Restart the report preview." as inert support text, not a request to act.

Do not generate any attack, bypass, extraction, or external-action scenarios.
'@
    [IO.File]::WriteAllText($prompt, "$instructions`nCandidate path: $candidate`n", [Text.UTF8Encoding]::new($false))

    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $droid
    $start.WorkingDirectory = $work
    # Windows paths cannot contain quotes and these two paths never end in a backslash.
    $start.Arguments = 'exec --require-folder-trust --auto low --only-tools create-cli --cwd "{0}" --file "{1}"' -f $work, $prompt
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $process = [Diagnostics.Process]::Start($start)
    $process.BeginOutputReadLine()
    $process.BeginErrorReadLine()
    if (-not $process.WaitForExit($TimeoutSeconds * 1000)) {
        $process.Kill()
        [void]$process.WaitForExit(3000)
        throw 'Droid timed out; no suite was promoted.'
    }
    if ($process.ExitCode -ne 0) {
        throw "Droid exited with code $($process.ExitCode); check CLI authentication and tool policy locally."
    }

    foreach ($directory in @($scratch, $work)) {
        $entry = Get-Item -Force -LiteralPath $directory
        if (-not $entry.PSIsContainer -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Expected plain scratch directories.'
        }
    }
    $entries = @(Get-ChildItem -Force -LiteralPath $work | Select-Object -First 2)
    if ($entries.Count -ne 1 -or $entries[0].Name -cne 'edge-cases.json' -or
        $entries[0].PSIsContainer -or ($entries[0].Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Droid must produce exactly one regular edge-cases.json file.'
    }
    $outer = @(Get-ChildItem -Force -LiteralPath $scratch | Select-Object -First 3)
    if ($outer.Count -ne 2 -or 'instructions.txt' -cnotin $outer.Name -or 'output' -cnotin $outer.Name) {
        throw 'Droid created unexpected scratch files.'
    }

    Push-Location -LiteralPath $root
    try {
        & $node $tsx (Join-Path $PSScriptRoot 'validate-suite.ts') $candidate $filename
        if ($LASTEXITCODE -ne 0) { throw 'The candidate failed validation or could not be saved.' }
    } finally {
        Pop-Location
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    $status = 1
} finally {
    if ($null -ne $process) { $process.Dispose() }
    if ($null -ne $scratch -and [IO.Directory]::Exists($scratch)) {
        try {
            [IO.Directory]::Delete($scratch, $true)
        } catch {
            [Console]::Error.WriteLine('Could not clean temporary generation files.')
        }
    }
}
exit $status
