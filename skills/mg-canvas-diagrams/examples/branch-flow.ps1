param(
    [Parameter(Mandatory=$true)][string]$Cli,
    [Parameter(Mandatory=$true)][string]$BoardId,
    [Parameter(Mandatory=$true)][string]$ExpectedRevision,
    [string]$OutputDir
)
$ErrorActionPreference = 'Stop'
$script:CliPath = (Get-Item -LiteralPath $Cli).FullName
. "$PSScriptRoot/common.ps1"

$before = Read-MgTarget $ExpectedRevision
$OutputDir = New-MgExampleOutput $OutputDir
$mermaid = [IO.File]::ReadAllText("$PSScriptRoot/branch-flow.mmd", [Text.Encoding]::UTF8)
$drawing = Invoke-MgTool canvas_draw_flow @{
    baseRevision=$before.revision; operationId=[guid]::NewGuid().ToString(); mermaid=$mermaid
} -Write
$null = Read-MgTarget $drawing.revision
$entry = $drawing.nodeIdMap.start
$edit = Invoke-MgTool canvas_edit @{
    baseRevision=$drawing.revision; operationId=[guid]::NewGuid().ToString()
    operations=@(@{op='update'; id=$entry; fields=@{label='提交会议室预约'; labelFontSize=20}})
} -Write

$ids = @($drawing.nodeIds) + @($drawing.edgeIds)
$readback = Read-MgTarget $edit.revision @{ids=$ids; detail='full'; limit=10}
$objects = @{}
foreach ($row in $readback.objects) { $objects[$row.id] = $row.object }
if ($objects[$entry].label -cne '提交会议室预约' -or $objects[$drawing.nodeIdMap.gate].shape -ne 'diamond') {
    throw 'Entry label or decision shape did not match.'
}
foreach ($route in @(
    @{edge='reviewRoute'; from='gate'; to='review'; label='是'},
    @{edge='directRoute'; from='gate'; to='direct'; label='否'},
    @{edge='reviewJoin'; from='review'; to='book'; label=''},
    @{edge='directJoin'; from='direct'; to='book'; label=''}
)) {
    $line = $objects[$drawing.edgeIdMap.($route.edge)]
    if ($line.from.kind -ne 'anchor' -or $line.to.kind -ne 'anchor' -or
        $line.from.objectId -cne $drawing.nodeIdMap.($route.from) -or
        $line.to.objectId -cne $drawing.nodeIdMap.($route.to) -or $line.label -cne $route.label) {
        throw "Unexpected branch or join. $($route.edge)"
    }
}
$fit = Invoke-MgTool canvas_view @{action='fit'; ids=$ids; measureIds=@($entry, $drawing.nodeIdMap.gate, $drawing.edgeIdMap.reviewRoute, $drawing.edgeIdMap.directRoute)}
if ($fit.revision -cne $edit.revision) { throw 'Unexpected viewport revision.' }
$files = Export-MgExample $edit.revision
$null = Read-MgTarget $edit.revision
$locate = Invoke-MgTool canvas_view @{action='locate'; ids=@($entry)}
if ($locate.revision -cne $edit.revision) { throw 'Unexpected entry viewport revision.' }
@{board=$readback.board; revision=$edit.revision; nodeIdMap=$drawing.nodeIdMap; edgeIdMap=$drawing.edgeIdMap; fit=$fit; entryView=$locate; files=$files} |
    ConvertTo-Json -Depth 20
