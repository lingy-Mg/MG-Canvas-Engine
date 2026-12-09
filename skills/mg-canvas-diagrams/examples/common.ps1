function Invoke-MgCommand {
    param([string[]]$CommandArgs)
    $response = & $script:CliPath @CommandArgs
    $exitCode = $LASTEXITCODE
    $result = $response | ConvertFrom-Json
    if ($exitCode -ne 0 -or !$result.ok) {
        throw "Map It Out exit $exitCode. $response"
    }
    $result
}

function Invoke-MgTool {
    param([string]$Name, [hashtable]$Arguments, [switch]$Write)
    $path = Join-Path $env:TEMP ('mg-args-' + [guid]::NewGuid() + '.json')
    $Arguments | ConvertTo-Json -Depth 100 | Set-Content -LiteralPath $path -Encoding UTF8
    try {
        Invoke-MgCommand -CommandArgs @('call', $Name, '--args-file', $path)
        Remove-Item -LiteralPath $path
    } catch {
        if ($Write) { Write-Warning "Read back the target before retrying. Original request saved at $path" }
        else { Remove-Item -LiteralPath $path }
        throw
    }
}

function Read-MgTarget {
    param([string]$Revision, [hashtable]$Arguments = @{limit=1})
    $state = Invoke-MgTool canvas_read $Arguments
    if ($state.board.id -cne $BoardId -or $state.revision -cne $Revision) {
        throw "Wrong board or revision. Active board is $($state.board.id) at $($state.revision)."
    }
    if ($state.busy) { throw "Workbench is busy. $($state.blockingReasons -join ', ')" }
    $state
}

function Export-MgExample {
    param([string]$Revision)
    $null = Read-MgTarget $Revision
    $project = Join-Path $OutputDir 'board.mgcanvas'
    $export = Invoke-MgCommand -CommandArgs @('export', '--out', $project)
    if ($export.revision -cne $Revision) { throw 'Unexpected export revision.' }
    $active = Invoke-MgCommand -CommandArgs @('png', '--active', '--out', (Join-Path $OutputDir 'active.png'))
    if ($active.revision -cne $Revision) { throw 'Unexpected active PNG revision.' }
    $file = Invoke-MgCommand -CommandArgs @('png', '--file', $project, '--out', (Join-Path $OutputDir 'file.png'))
    $sha256 = [Security.Cryptography.SHA256]::Create()
    try {
        foreach ($output in @($export, $active, $file)) {
            $stream = [IO.File]::OpenRead($output.path)
            try {
                $actualHash = [BitConverter]::ToString($sha256.ComputeHash($stream)).Replace('-', '')
                if ($stream.Length -ne $output.bytes -or $actualHash -ne $output.sha256) {
                    throw "File verification failed. $($output.path)"
                }
            } finally { $stream.Dispose() }
        }
    } finally { $sha256.Dispose() }
    @{project=$export; activePng=$active; filePng=$file}
}

function New-MgExampleOutput {
    param([string]$Path)
    if (!$Path) { $Path = Join-Path $env:TEMP ('mg-example-' + [guid]::NewGuid()) }
    (New-Item -ItemType Directory -Path $Path).FullName
}
