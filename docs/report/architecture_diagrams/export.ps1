# Regenerates all diagrams and exports PNG (for the report) and SVG (scalable) with portable draw.io on D:.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$drawio = 'D:\Awaaz\.tools\drawio\draw.io.exe'
python -I "$here\gen_diagrams.py"
Get-ChildItem $here -Filter *.drawio | ForEach-Object {
    $base = Join-Path $here $_.BaseName
    & $drawio --export --format png --scale 2 --border 16 --output "$base.png" $_.FullName 2>$null | Out-Null
    & $drawio --export --format svg --border 16 --output "$base.svg" $_.FullName 2>$null | Out-Null
    "{0,-28} png={1} svg={2}" -f $_.BaseName, (Test-Path "$base.png"), (Test-Path "$base.svg")
}
