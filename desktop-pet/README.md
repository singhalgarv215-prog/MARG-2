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

## Working inside apps

With the key, you can ask for jobs such as "draw a house in Paint". The pet shows each
step and waits for OK. Press Cancel to stop. Pictures of your whole screen are sent to
Google during the job, so close anything private. It stops after 15 steps.

It is told to stop before sending, deleting, paying or typing a password. That is an
instruction to the AI, not a lock, so read each step before you press OK.

## Limits

- Speech uses the Windows recogniser. It can mishear, especially search words.
- The microphone is in use the whole time the pet is open.
