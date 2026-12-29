# Decides what a spoken or typed command means. Nothing here touches the computer.
# Keep this file ASCII only: Windows PowerShell 5.1 misreads other characters.

$script:PetSites = @{
  'youtube' = 'https://www.youtube.com'; 'google' = 'https://www.google.com'
  'gmail' = 'https://mail.google.com'; 'whatsapp' = 'https://web.whatsapp.com'
  'instagram' = 'https://www.instagram.com'; 'facebook' = 'https://www.facebook.com'
  'marg' = 'https://www.trymarg.com'; 'maps' = 'https://maps.google.com'
}

function New-PetAction($Type, $Target, $Say) { @{ Type = $Type; Target = $Target; Say = $Say } }

function New-PetSearch($Where, $Query) {
  $q = [Uri]::EscapeDataString($Query)
  if ($Where -eq 'youtube') { return New-PetAction 'url' "https://www.youtube.com/results?search_query=$q" "Searching YouTube for $Query" }
  New-PetAction 'url' "https://www.google.com/search?q=$q" "Searching Google for $Query"
}

function Find-PetApp($Wanted, [string[]]$Apps) {
  $exact = @($Apps | Where-Object { $_ -eq $Wanted })
  if ($exact.Count) { return $exact[0] }
  if ($Wanted.Length -lt 3) { return $null }
  # Whole words only, so "paint" finds "Paint 3D" but "art" does not find "Start".
  $word = '\b' + [regex]::Escape($Wanted) + '\b'
  $close = @($Apps | Where-Object { $_ -match $word } | Sort-Object Length)
  if ($close.Count) { return $close[0] }
  $null
}

function Get-PetOpen($Wanted, [string[]]$Apps) {
  $app = Find-PetApp $Wanted $Apps
  if ($app -and $app -eq $Wanted) { return New-PetAction 'app' $app "Opening $app" }
  if ($script:PetSites.ContainsKey($Wanted)) { return New-PetAction 'url' $script:PetSites[$Wanted] "Opening $Wanted" }
  if ($app) { return New-PetAction 'app' $app "Opening $app" }
  if ($Wanted -match '^[a-z0-9-]+(\.[a-z0-9-]+)+(/\S*)?$') { return New-PetAction 'url' "https://$Wanted" "Opening $Wanted" }
  $null
}

function Get-PetAction {
  param([string]$Text, [string]$Name = 'Marg', [string[]]$Apps = @())
  $t = ($Text -replace '\s+', ' ').Trim().TrimEnd('.', '?', '!', ',')
  $t = $t -replace ('^(?:(?:hey|hi|ok|okay)\s+)?' + [regex]::Escape($Name) + '\b[\s,]*'), ''
  $t = $t -replace '^(?:(?:please|can you|could you|will you)\s+)+', ''
  $t = $t -replace '\s+(?:please|for me)$', ''
  if (-not $t) { return New-PetAction 'listen' '' 'Yes?' }

  if ($t -match '^(?:(?:open|start|launch|go (?:to|on))\s+)?youtube\s+(?:and\s+)?(?:search|play|find)(?:\s+for)?\s+(.+)$') { return New-PetSearch 'youtube' $Matches[1] }
  if ($t -match '^(?:search|play|find)(?:\s+for)?\s+(.+?)\s+on\s+youtube$') { return New-PetSearch 'youtube' $Matches[1] }
  if ($t -match '^search\s+youtube\s+for\s+(.+)$') { return New-PetSearch 'youtube' $Matches[1] }
  if ($t -match '^(?:(?:open|start|go (?:to|on))\s+)?google\s+(?:and\s+)?(?:open|start)\s+(?:the\s+)?(?:website\s+)?(.+)$') {
    $wanted = $Matches[1]
    $open = Get-PetOpen $wanted @()
    if ($open) { return $open }
    return New-PetSearch 'google' $wanted
  }
  if ($t -match '^(?:(?:open|start|go (?:to|on))\s+)?google\s+(?:and\s+)?(?:search|find)(?:\s+for)?\s+(.+)$') { return New-PetSearch 'google' $Matches[1] }
  if ($t -match '^(?:search google for|search for|search|google|look up)\s+(.+?)(?:\s+on google)?$') { return New-PetSearch 'google' $Matches[1] }
  if ($t -match '^(?:open|start|launch|run|go to|go on)\s+(?:(?:the|my)\s+)?(?:(?:app|website)\s+)?(.+?)(?:\s+(?:app|website))?$') {
    $open = Get-PetOpen $Matches[1] $Apps
    if ($open) { return $open }
  }
  New-PetAction 'unknown' $t "I can't do that one yet"
}

# The AI may only choose from this short list. Its words are never run as a command.
function ConvertFrom-PetAiReply {
  param([string]$Reply, [string[]]$Apps = @())
  $no = New-PetAction 'unknown' '' "I can't do that one yet"
  try { $a = ($Reply -replace '(?s)^[^{]*', '' -replace '(?s)[^}]*$', '') | ConvertFrom-Json } catch { return $no }
  if (-not $a -or -not $a.target) { return $no }
  $target = [string]$a.target
  switch ([string]$a.action) {
    'app' { $app = Find-PetApp $target $Apps; if ($app) { return New-PetAction 'app' $app "Opening $app" }; return $no }
    'url' { if ($target -match '^https?://\S+$') { return New-PetAction 'url' $target "Opening it" }; return $no }
    'youtube' { return New-PetSearch 'youtube' $target }
    'google' { return New-PetSearch 'google' $target }
    'say' { return New-PetAction 'say' '' $target }
    'do' { return New-PetAction 'task' $target "Working on it" }
  }
  $no
}

# One step inside an app. Positions are 0 to 1000 across and down the screen.
# Anything that is not exactly one of these steps ends the job.
function ConvertTo-PetKeys([string]$Text) {
  # SendKeys treats + ^ % ~ ( ) { } [ ] as commands unless they are wrapped.
  $safe = [regex]::Replace($Text, '[+^%~(){}\[\]]', '{$0}')
  $safe -replace "`r?`n", '{ENTER}'
}

function ConvertFrom-PetStep([string]$Reply) {
  $bad = @{ Do = 'stop'; Why = 'I did not understand the next step' }
  try { $s = ($Reply -replace '(?s)^[^{]*', '' -replace '(?s)[^}]*$', '') | ConvertFrom-Json } catch { return $bad }
  if (-not $s) { return $bad }
  $why = [string]$s.why
  switch ([string]$s.do) {
    { $_ -in 'click', 'double', 'drag' } {
      $names = if ($_ -eq 'drag') { 'x', 'y', 'x2', 'y2' } else { 'x', 'y' }
      $step = @{ Do = [string]$s.do; Why = $why }
      foreach ($n in $names) {
        $v = 0.0
        if ($null -eq $s.$n -or -not [double]::TryParse([string]$s.$n, [ref]$v) -or $v -lt 0 -or $v -gt 1000) { return $bad }
        $step[$n] = $v
      }
      return $step
    }
    'type' { if (-not $s.text) { return $bad }; return @{ Do = 'type'; Why = $why; Keys = (ConvertTo-PetKeys ([string]$s.text)); Text = [string]$s.text } }
    'key' {
      $keys = @{ 'enter' = '{ENTER}'; 'tab' = '{TAB}'; 'esc' = '{ESC}'; 'backspace' = '{BACKSPACE}'; 'ctrl+a' = '^a'; 'ctrl+c' = '^c'; 'ctrl+v' = '^v'; 'ctrl+s' = '^s'; 'ctrl+n' = '^n'; 'ctrl+z' = '^z' }
      $k = ([string]$s.key).ToLower()
      if (-not $keys.ContainsKey($k)) { return $bad }
      return @{ Do = 'key'; Why = $why; Keys = $keys[$k]; Text = $k }
    }
    'done' { return @{ Do = 'done'; Why = $why } }
    'stop' { return @{ Do = 'stop'; Why = $why } }
  }
  $bad
}
