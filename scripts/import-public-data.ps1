param(
    [Parameter(Mandatory)][string]$PopulationCsv,
    [Parameter(Mandatory)][string]$FacilitiesCsv
)
$ErrorActionPreference = 'Stop'
$population = @(Import-Csv -Encoding utf8 -LiteralPath $PopulationCsv)
$facilities = @(Import-Csv -Encoding utf8 -LiteralPath $FacilitiesCsv)
$groups = @($population | Where-Object { $_.행정기관 -match '^성산구\s+\S+' } | Group-Object 행정기관 | Sort-Object Name)
if ($groups.Count -ne 8) { throw "성산구 행정동 8개가 필요합니다." }
$dongs = foreach ($group in $groups) {
    $total = 0; $older = 0
    $ages = [System.Collections.Generic.HashSet[int]]::new()
    foreach ($row in $group.Group) {
        if ($row.'연령(만)' -notmatch '^\s*(\d+)세(?:\s*이상)?\s*$') { throw "연령열 확인 필요: $($row.'연령(만)')" }
        $age = [int]$Matches[1]
        if (!$ages.Add($age)) { throw "연령 중복: $($group.Name) $age" }
        $n = [int]$row.합계
        if ($n -ne ([int]$row.남 + [int]$row.여)) { throw "인구 합계 불일치" }
        $total += $n
        if ($age -ge 65) { $older += $n }
    }
    if ($ages.Count -ne 101) { throw "연령 집계 범위를 확인하세요." }
    @{ name=($group.Name -replace '^성산구\s+',''); total=$total; older=$older }
}
$siteRows = @($facilities | Where-Object { $_.구청명.Trim() -eq '성산구' } | ForEach-Object {
    $address = $_.도로명주소.Trim() -replace '\s+',' '
    @{ id=$_.연번.Trim(); dong=$_.읍면동명.Trim(); name=$_.경로당명.Trim(); address=$address; locationKey=$address }
})
if ($siteRows.Count -ne 117 -or @($siteRows | Where-Object { $_.dong -notin $dongs.name -or !$_.address }).Count) {
    throw "경로당 117행, 주소, 행정동 매핑 확인 필요."
}
$path = Join-Path $PSScriptRoot '../src/public-regions.json'
[ordered]@{
    district='성산구'
    populationSource=@{ url='https://www.data.go.kr/data/15004972/fileData.do'; date='2025-05-31'; name='창원시 읍면동 행정동별 인구(1세 단위)'; sha256=(Get-FileHash -LiteralPath $PopulationCsv -Algorithm SHA256).Hash }
    facilitySource=@{ url='https://www.data.go.kr/data/3077748/fileData.do'; date='2026-02-02'; name='창원시 경로당 현황'; sha256=(Get-FileHash -LiteralPath $FacilitiesCsv -Algorithm SHA256).Hash }
    dongs=@($dongs)
    facilities=$siteRows
} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $path -Encoding utf8NoBOM
