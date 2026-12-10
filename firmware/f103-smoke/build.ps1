param([string]$CompilerBin = 'D:\Keil_v5\ARM\ARMCC\bin')
$ErrorActionPreference = 'Stop'
$buildDir = Join-Path $PSScriptRoot 'build'
New-Item -ItemType Directory -Force -Path $buildDir | Out-Null
function Invoke-ArmTool([string]$Name, [string[]]$Arguments) {
    & (Join-Path $CompilerBin $Name) @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Name failed ($LASTEXITCODE)" }
}
Push-Location $buildDir
try {
    Invoke-ArmTool 'armcc.exe' @('--cpu','Cortex-M3','--c99','--library_type=microlib','-O1','--debug','--strict','-c',(Join-Path $PSScriptRoot 'main.c'),'-o','main.o')
    Invoke-ArmTool 'armasm.exe' @('--cpu','Cortex-M3','--debug',(Join-Path $PSScriptRoot 'startup.s'),'-o','startup.o')
    Invoke-ArmTool 'armlink.exe' @('--cpu','Cortex-M3','--library_type=microlib','--scatter',(Join-Path $PSScriptRoot 'memory.sct'),'--entry','Reset_Handler','--map','--symbols','--info','sizes','--list','firmware.map','startup.o','main.o','-o','firmware.axf')
    Invoke-ArmTool 'fromelf.exe' @('--bin','--output','firmware.bin','firmware.axf')
    Invoke-ArmTool 'fromelf.exe' @('--i32','--output','firmware.hex','firmware.axf')
    Get-FileHash firmware.bin -Algorithm SHA256
} finally { Pop-Location }
