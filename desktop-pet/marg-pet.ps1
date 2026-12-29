# The Marg desktop pet. Start it with "Start Marg Pet.cmd". ASCII only.
param([switch]$SmokeTest, [switch]$SelfTest)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Speech, Microsoft.VisualBasic
. (Join-Path $PSScriptRoot 'pet-brain.ps1')

[xml]$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Marg Pet" Width="260" Height="270" WindowStyle="None" AllowsTransparency="True"
        Background="Transparent" Topmost="True" ResizeMode="NoResize">
  <StackPanel VerticalAlignment="Bottom">
    <Border Background="#1C2A1E" CornerRadius="12" Padding="10,7" Margin="8" HorizontalAlignment="Center">
      <TextBlock x:Name="Bubble" Foreground="#FAF5E4" FontSize="13" TextWrapping="Wrap" MaxWidth="220" TextAlignment="Center"/>
    </Border>
    <TextBox x:Name="Typed" Margin="20,0,20,8" Padding="6" FontSize="13" Visibility="Collapsed"/>
    <Grid x:Name="Face" Width="130" Height="124" Margin="0,0,0,8" Cursor="Hand">
      <Border Background="#1C2A1E" CornerRadius="42" Margin="8,8,0,0"/>
      <Border Background="#FAE596" BorderBrush="#1C2A1E" BorderThickness="2" CornerRadius="42" Margin="0,0,8,8">
        <StackPanel Orientation="Horizontal" HorizontalAlignment="Center" VerticalAlignment="Center">
          <Border x:Name="LeftEye" Width="13" Height="28" CornerRadius="6" Background="#1C2A1E" Margin="0,0,20,0"/>
          <Border x:Name="RightEye" Width="13" Height="28" CornerRadius="6" Background="#1C2A1E" Margin="20,0,0,0"/>
        </StackPanel>
      </Border>
    </Grid>
  </StackPanel>
</Window>
'@
$window = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $xaml))
$bubble = $window.FindName('Bubble'); $typed = $window.FindName('Typed'); $face = $window.FindName('Face')
$eyes = @($window.FindName('LeftEye'), $window.FindName('RightEye'))
if ($SmokeTest) { Write-Host 'window loaded'; exit 0 }

try {
  $folder = Join-Path $env:APPDATA 'MargPet'
  if (-not (Test-Path $folder)) { New-Item -ItemType Directory $folder | Out-Null }
  $nameFile = Join-Path $folder 'name.txt'
  function Read-PetName($Current) {
    $answer = [Microsoft.VisualBasic.Interaction]::InputBox('What do you want to call me?', 'Marg Pet', $Current)
    if ($answer.Trim()) { $answer.Trim() } else { $Current }
  }
  if ($SelfTest) { $script:name = 'Marg' }
  elseif (Test-Path $nameFile) { $script:name = (Get-Content $nameFile -Raw).Trim() }
  else { $script:name = Read-PetName 'Marg'; Set-Content $nameFile $script:name }

  $script:appIds = @{}
  Get-StartApps | ForEach-Object { $script:appIds[$_.Name] = $_.AppID }
  $script:apps = [string[]]@($script:appIds.Keys)

  # Optional. With a Gemini key in this file, Marg also understands other wordings.
  $keyFile = Join-Path $env:USERPROFILE '.marg-pet-key.txt'
  $script:key = if (-not $SelfTest -and (Test-Path $keyFile)) { (Get-Content $keyFile -Raw).Trim() } else { '' }

  $voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
  function Show-Pet($Text) { $bubble.Text = $Text }

  function Invoke-PetAi($Command) {
    $prompt = "You control a Windows desktop helper. Reply with JSON only: {""action"":""app|url|youtube|google|say"",""target"":""...""}. " +
      "app = exact name from the installed list. url = a full https address. youtube or google = the search words. " +
      "say = a short sentence, used when the job needs anything else; say you cannot do it yet.`nInstalled: " +
      ($script:apps -join '; ') + "`nRequest: $Command"
    $body = @{ contents = @(@{ role = 'user'; parts = @(@{ text = $prompt }) }) } | ConvertTo-Json -Depth 6
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $r = Invoke-RestMethod -Method Post -TimeoutSec 15 -ContentType 'application/json; charset=utf-8' `
      -Uri 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent' `
      -Headers @{ 'x-goog-api-key' = $script:key } -Body ([Text.Encoding]::UTF8.GetBytes($body))
    ConvertFrom-PetAiReply (($r.candidates[0].content.parts | ForEach-Object { $_.text }) -join '') $script:apps
  }

  function Invoke-PetCommand($Command) {
    try {
      $action = Get-PetAction -Text $Command -Name $script:name -Apps $script:apps
      if ($action.Type -eq 'unknown' -and $script:key) { Show-Pet 'Thinking...'; $action = Invoke-PetAi $action.Target }
      if ($action.Type -eq 'listen') { Start-PetListening; return }
      Show-Pet $action.Say
      $voice.SpeakAsyncCancelAll(); [void]$voice.SpeakAsync($action.Say)
      if ($action.Type -eq 'app') { Start-Process "shell:AppsFolder\$($script:appIds[$action.Target])" }
      elseif ($action.Type -eq 'url') { Start-Process $action.Target }
    } catch { Show-Pet "That did not work: $($_.Exception.Message)" }
  }

  # After a bare "hey <name>", the next sentence is taken as the command.
  function Start-PetListening {
    Show-Pet 'Yes?'
    if ($script:dictation) { $script:dictation.Enabled = $true; $sleepTimer.Stop(); $sleepTimer.Start() }
    $eyes | ForEach-Object { $_.Height = 36 }
  }
  function Stop-PetListening {
    $sleepTimer.Stop()
    if ($script:dictation) { $script:dictation.Enabled = $false }
    $eyes | ForEach-Object { $_.Height = 28 }
  }
  $sleepTimer = New-Object Windows.Threading.DispatcherTimer
  $sleepTimer.Interval = [TimeSpan]::FromSeconds(8)
  $sleepTimer.Add_Tick({ Stop-PetListening; Show-Pet "Say ""Hey $($script:name)""" })

  function Add-PetGrammars($ears, $culture) {
    function New-Builder { $b = New-Object System.Speech.Recognition.GrammarBuilder; $b.Culture = $culture; $b }
    $wake = [string[]]@("hey $($script:name)", "ok $($script:name)")

    $alone = New-Builder; $alone.Append((New-Object System.Speech.Recognition.Choices(, $wake)))
    $free = New-Builder; $free.Append((New-Object System.Speech.Recognition.Choices(, $wake))); $free.AppendDictation()
    # Listing the app names makes "open <app>" far more accurate than free dictation.
    $known = [string[]]@(@($script:apps) + @($script:PetSites.Keys) | Where-Object { $_.Trim() })
    $open = New-Builder
    $open.Append((New-Object System.Speech.Recognition.Choices(, $wake)))
    $open.Append((New-Object System.Speech.Recognition.Choices(, [string[]]@('open', 'start'))))
    $open.Append((New-Object System.Speech.Recognition.Choices(, $known)))
    foreach ($b in @($alone, $free, $open)) { $ears.LoadGrammar((New-Object System.Speech.Recognition.Grammar($b))) }

    $script:dictation = New-Object System.Speech.Recognition.DictationGrammar
    $script:dictation.Name = 'command'
    $ears.LoadGrammar($script:dictation)
    $script:dictation.Enabled = $false
  }

  function Start-PetEars {
    $script:dictation = $null
    $found = @([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.Name -like 'en-*' })
    if (-not $found.Count) { Show-Pet 'No English speech pack found. Double-click me to type.'; return }
    $ears = New-Object System.Speech.Recognition.SpeechRecognitionEngine($found[0])
    $ears.SetInputToDefaultAudioDevice()
    Add-PetGrammars $ears $found[0].Culture

    $ears.add_SpeechRecognized({
      param($from, $heard)
      if ($heard.Result.Confidence -lt 0.4) { return }
      if ($heard.Result.Grammar.Name -eq 'command') { Stop-PetListening }
      Invoke-PetCommand $heard.Result.Text
    })
    $ears.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
    $script:ears = $ears
    Show-Pet "Say ""Hey $($script:name)"", or double-click me to type."
  }
  function Restart-PetEars {
    if ($script:ears) { $script:ears.RecognizeAsyncCancel(); $script:ears.Dispose(); $script:ears = $null }
    try { Start-PetEars } catch { Show-Pet "I cannot hear you: $($_.Exception.Message) Double-click me to type." }
  }

  $face.Add_MouseLeftButtonDown({
    param($from, $e)
    if ($e.ClickCount -ge 2) { $typed.Visibility = 'Visible'; [void]$typed.Focus() } else { $window.DragMove() }
  })
  $typed.Add_KeyDown({
    param($from, $e)
    if ($e.Key -eq 'Escape') { $typed.Visibility = 'Collapsed' }
    if ($e.Key -eq 'Return' -and $typed.Text.Trim()) { $text = $typed.Text; $typed.Clear(); $typed.Visibility = 'Collapsed'; Invoke-PetCommand $text }
  })
  $menu = New-Object Windows.Controls.ContextMenu
  $rename = New-Object Windows.Controls.MenuItem; $rename.Header = 'Change my name'
  $rename.Add_Click({ $script:name = Read-PetName $script:name; Set-Content $nameFile $script:name; Restart-PetEars })
  $quit = New-Object Windows.Controls.MenuItem; $quit.Header = 'Quit'
  $quit.Add_Click({ $window.Close() })
  [void]$menu.Items.Add($rename); [void]$menu.Items.Add($quit)
  $face.ContextMenu = $menu

  $window.Left = [Windows.SystemParameters]::WorkArea.Right - 280
  $window.Top = [Windows.SystemParameters]::WorkArea.Bottom - 290
  $window.Add_Loaded({ Restart-PetEars })
  if ($SelfTest) {
    $window.Add_ContentRendered({
      Write-Host "PASS window shown. $($script:apps.Count) installed apps found."
      Write-Host "INFO bubble: $($bubble.Text)"
      # Opens a real app the same way a spoken command does.
      Invoke-PetCommand 'open notepad'
      Start-Sleep -Seconds 6
      if (Get-Process -Name notepad -ErrorAction SilentlyContinue) { Write-Host 'PASS "open notepad" opened Notepad' }
      else { Write-Host "FAIL Notepad did not open. Bubble: $($bubble.Text)"; $script:selfFailed = $true }

      $found = @([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.Name -like 'en-*' })
      if (-not $found.Count) { Write-Host 'NOT TESTED voice: this machine has no English speech recogniser' }
      else {
        try {
          $wave = Join-Path $env:TEMP 'marg-pet-test.wav'
          $voice.SetOutputToWaveFile($wave); $voice.Speak('Hey Marg, open Notepad'); $voice.SetOutputToNull()
          $test = New-Object System.Speech.Recognition.SpeechRecognitionEngine($found[0])
          Add-PetGrammars $test $found[0].Culture
          $test.SetInputToWaveFile($wave)
          $heard = $test.Recognize()
          if ($heard -and $heard.Text -match 'notepad') { Write-Host "PASS voice heard: $($heard.Text)" }
          else { Write-Host "FAIL voice heard: $($heard.Text)"; $script:selfFailed = $true }
        } catch { Write-Host "FAIL voice setup: $($_.Exception.Message)"; $script:selfFailed = $true }
      }
      $window.Close()
    })
  }
  [void]$window.ShowDialog()
  if ($SelfTest) { if ($script:selfFailed) { exit 1 }; exit 0 }
} catch {
  if ($SelfTest) { Write-Host "FAIL startup: $($_.Exception.Message)"; exit 1 }
  [void][Windows.MessageBox]::Show("Marg Pet could not start.`n$($_.Exception.Message)", 'Marg Pet')
}
