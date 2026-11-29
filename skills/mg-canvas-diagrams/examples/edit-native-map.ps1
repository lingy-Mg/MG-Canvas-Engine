param(
    [Parameter(Mandatory=$true)][string]$Cli,
    [Parameter(Mandatory=$true)][string]$BoardId,
    [Parameter(Mandatory=$true)][string]$ExpectedRevision,
    [Parameter(Mandatory=$true)][string]$MapId,
    [string]$OutputDir
)
$ErrorActionPreference = 'Stop'
$script:CliPath = (Get-Item -LiteralPath $Cli).FullName
. "$PSScriptRoot/common.ps1"

$readArgs = @{ids=@($MapId); detail='full'}
$before = Read-MgTarget $ExpectedRevision $readArgs
$row = $before.objects[0]
if ($row.kind -ne 'mindmap' -or $row.locked -or $row.hidden) { throw 'Expected an editable native mind map.' }
$map = $row.object
$topics = @{}
foreach ($property in $map.topics.PSObject.Properties) { $topics[$property.Name] = $property.Value }
$root = $topics[$map.rootId]
if ($root.text -cne '交付准备') { throw 'Unexpected mind map root.' }
$review = @($root.childIds | ForEach-Object { $topics[$_] } | Where-Object { $_.text -ceq '安排评审' })
$obsolete = @($root.childIds | ForEach-Object { $topics[$_] } | Where-Object { $_.text -ceq '旧版清单' })
if ($review.Count -ne 1 -or $obsolete.Count -ne 1 -or $obsolete[0].childIds.Count -ne 0) {
    throw 'Expected the review topic and an obsolete leaf from the example.'
}
$reviewId = $review[0].id
$obsoleteId = $obsolete[0].id
$addedId = 'topic-' + [guid]::NewGuid().ToString()
$review[0].text = '准备交付评审'
$review[0].childIds = @($review[0].childIds) + @($addedId)
$topics[$addedId] = @{id=$addedId; text='准备演示稿'; childIds=@(); collapsed=$false}
$root.childIds = @($root.childIds | Where-Object { $_ -cne $obsoleteId })
$topics.Remove($obsoleteId)

$OutputDir = New-MgExampleOutput $OutputDir
$operation = @{op='update'; id=$MapId; fields=@{topics=$topics}}
if ($row.group) { $operation.group = $row.group }
$edit = Invoke-MgTool canvas_edit @{
    baseRevision=$before.revision; operationId=[guid]::NewGuid().ToString()
    operations=@($operation)
} -Write
$readback = Read-MgTarget $edit.revision $readArgs
$updated = $readback.objects[0].object
$updatedRoot = $updated.topics.($updated.rootId)
$updatedReview = $updated.topics.$reviewId
if ($updated.rootId -cne $map.rootId -or $updatedRoot.childIds -cnotcontains $reviewId -or
    $updatedRoot.childIds -ccontains $obsoleteId -or $updated.topics.$obsoleteId -or
    $updatedReview.text -cne '准备交付评审' -or $updatedReview.childIds -cnotcontains $addedId -or
    $updated.topics.$addedId.text -cne '准备演示稿') {
    throw 'Mind map structure did not match the requested edit.'
}
$fit = Invoke-MgTool canvas_view @{action='fit'; ids=@($MapId); measureIds=@($MapId)}
if ($fit.revision -cne $edit.revision) { throw 'Unexpected viewport revision.' }
$files = Export-MgExample $edit.revision
@{board=$readback.board; revision=$edit.revision; mapId=$MapId; rootId=$updated.rootId; parentId=$reviewId; addedTopicId=$addedId; deletedTopicId=$obsoleteId; fit=$fit; files=$files} |
    ConvertTo-Json -Depth 20
