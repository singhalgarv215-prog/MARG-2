# Run on Windows: powershell -ExecutionPolicy Bypass -File pet-brain.tests.ps1
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'pet-brain.ps1')
$apps = @('Paint', 'Paint 3D', 'Notepad', 'Calculator', 'Google Chrome', 'WhatsApp', 'Get Started')
$script:failed = 0
$script:total = 0
function Check($Label, $Actual, $Expected) {
  $script:total++
  if ($Actual -ne $Expected) { $script:failed++; Write-Host "FAIL $Label : got '$Actual', wanted '$Expected'" }
}
function Act($Text) { Get-PetAction -Text $Text -Name 'Marg' -Apps $apps }

Check 'open app' (Act 'hey marg open paint').Target 'Paint'
Check 'open app type' (Act 'Open Notepad.').Type 'app'
Check 'polite' (Act 'Marg, can you open calculator please').Target 'Calculator'
Check 'installed app beats website' (Act 'open whatsapp').Type 'app'
Check 'website' (Act 'start youtube').Target 'https://www.youtube.com'
Check 'domain' (Act 'go to wikipedia.org').Target 'https://wikipedia.org'
Check 'youtube search' (Act 'start youtube and search lofi music').Target 'https://www.youtube.com/results?search_query=lofi%20music'
Check 'play on youtube' (Act 'hey marg play kesariya on youtube').Target 'https://www.youtube.com/results?search_query=kesariya'
Check 'google search' (Act 'go on google and search best laptops').Target 'https://www.google.com/search?q=best%20laptops'
Check 'google then site' (Act 'go on google and start the website instagram').Target 'https://www.instagram.com'
Check 'plain search' (Act 'search weather in pune').Target 'https://www.google.com/search?q=weather%20in%20pune'
Check 'symbols stay in the query' (Act 'search a&b').Target 'https://www.google.com/search?q=a%26b'
Check 'wake only' (Act 'hey marg').Type 'listen'
Check 'does not half do a job' (Act 'open paint and draw a house').Type 'unknown'
Check 'part of a word is not an app' (Act 'open art').Type 'unknown'
Check 'own name' (Get-PetAction -Text 'hey bablu open paint' -Name 'Bablu' -Apps $apps).Target 'Paint'

Check 'ai app' (ConvertFrom-PetAiReply '{"action":"app","target":"Paint"}' $apps).Target 'Paint'
Check 'ai fenced' (ConvertFrom-PetAiReply "``````json`n{`"action`":`"google`",`"target`":`"x`"}`n``````" $apps).Type 'url'
Check 'ai missing app' (ConvertFrom-PetAiReply '{"action":"app","target":"PowerThing"}' $apps).Type 'unknown'
Check 'ai file url refused' (ConvertFrom-PetAiReply '{"action":"url","target":"file:///C:/x.exe"}' $apps).Type 'unknown'
Check 'ai command refused' (ConvertFrom-PetAiReply '{"action":"run","target":"del *"}' $apps).Type 'unknown'
Check 'ai junk' (ConvertFrom-PetAiReply 'sorry' $apps).Type 'unknown'

Check 'ai task' (ConvertFrom-PetAiReply '{"action":"do","target":"draw a house"}' $apps).Type 'task'
Check 'step click' (ConvertFrom-PetStep '{"do":"click","x":500,"y":250,"why":"brush"}').x 500
Check 'step drag' (ConvertFrom-PetStep '{"do":"drag","x":1,"y":2,"x2":3,"y2":4}').y2 4
Check 'step off screen' (ConvertFrom-PetStep '{"do":"click","x":5000,"y":1}').Do 'stop'
Check 'step missing point' (ConvertFrom-PetStep '{"do":"drag","x":1,"y":2}').Do 'stop'
Check 'step unknown' (ConvertFrom-PetStep '{"do":"delete_all"}').Do 'stop'
Check 'step bad key' (ConvertFrom-PetStep '{"do":"key","key":"alt+f4"}').Do 'stop'
Check 'step key' (ConvertFrom-PetStep '{"do":"key","key":"Ctrl+S"}').Keys '^s'
Check 'typed symbols' (ConvertTo-PetKeys '50% (a+b)') '50{%} {(}a{+}b{)}'

Write-Host "$($script:total - $script:failed) of $($script:total) checks passed"
if ($script:failed) { exit 1 }
