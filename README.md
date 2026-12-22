# Ship Pet

A pocket-sized pixel pet by **Ship Happens**. Make a real Git commit and watch it chomp. Its diary keeps the last five meals.

## Start the demo

With Node.js 22 or later and Git installed, run this in the Ship Pet folder.

```powershell
npm start
```

Open [Ship Pet on your PC](http://127.0.0.1:4173). This command creates and watches a separate toy project in `data/demo-repo`. Keep the server terminal open while you use the app.

## What the terminal does

The terminal is where you type commands for your computer. The first terminal runs Ship Pet. A second terminal, opened in the same Ship Pet folder, is where James makes the Git commit that feeds the pet.

For the quickest demo, run this after the pet shows it is watching the repo.

```powershell
npm run feed -- "Fix the start button"
```

That command changes `snack.txt` inside the toy project and makes a real Git commit. To show those steps directly in PowerShell, use these commands in place of the shortcut.

```powershell
Add-Content data/demo-repo/snack.txt "Fixed the start button"
git -C data/demo-repo add snack.txt
git -C data/demo-repo commit -m "Fix the start button"
```

`git add` prepares the file for the checkpoint. `git commit` saves the checkpoint with a message. Ship Pet reads the new commit from the toy repo every two seconds. The browser checks for meals once a second, so allow about three seconds for the chomp to start.

## Showcase

1. Put the second terminal on the left and the browser on the right. Start with the pet visibly hungry.
2. Make one commit and keep both windows visible. Watch the chomp and point out the matching commit message and short hash in the diary.
3. Refresh the page. The diary keeps the meal and the pet stays hungry.

[Watch the 13-second backup clip](demo/ship-pet-demo.mp4).

James can edit [meal-lines.json](meal-lines.json) with his own lines. New meals use those lines in order and cycle back to the first.

## Repeat the test

```powershell
npm test
```

The check creates a separate temporary repo and verifies that existing commits are skipped, new commits are fed once, reload and restart preserve meals, and the diary keeps the five most recent entries.

To watch another specific toy repo, pass its root explicitly.

```powershell
node server.mjs --repo "C:\path\to\toy-repo"
```
