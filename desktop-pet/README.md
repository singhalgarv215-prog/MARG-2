# Marg desktop pet (Windows, first version)

Uses only what Windows already has. Nothing to install.

1. Copy this `desktop-pet` folder to a Windows 10 or 11 computer.
2. Double-click `Start Marg Pet.cmd`. If Windows warns about the file, choose "More info", then "Run anyway".
3. Choose a name. Then say "Hey <name>, open Paint", or double-click the pet and type.

Try: "open notepad", "start youtube and search lofi music", "go on google and search best laptops".

Right-click the pet to change its name or quit.

## Understanding other wordings (optional)

Put your own Gemini API key in a file called `.marg-pet-key.txt` in your user folder.
Commands the pet does not recognise are then sent to Google, with the names of your
installed apps, so it can work out what you meant. Do not share that file.

## What it does not do yet

It opens apps and websites and searches. It cannot click or type inside an app, so it
cannot draw in Paint. It does not send, delete or buy anything.

## Limits

- Speech uses the Windows recogniser. It can mishear, especially search words.
- The microphone is in use the whole time the pet is open.
