# Push or Perish

**Commit code. Keep the kitten alive.** A pixel game by **Ship Happens**.

Every new local Git commit feeds your kitten and refills its one-hour clock. At zero, the kitten becomes a ghost. Try the whole cycle in 25 seconds with **Demo Mode**.

## Quick Start for Judges

Install [Git](https://git-scm.com/downloads) and [Node.js 22 or later](https://nodejs.org/en/download). Open a terminal and run these three commands.

```sh
git clone https://github.com/lrnar/ship-pet.git
cd ship-pet
npm start
```

Open [Push or Perish](http://127.0.0.1:4173/) and keep the terminal open. No `npm install` or GitHub sign-in is needed. The app creates a separate toy Git repository in `data/demo-repo` for demo commits.

On Windows, you can also double-click **Open Push or Perish.cmd** in the cloned folder to launch the app.

On the home screen, start typing a commit message. The field moves into the center of the pixel workshop. Choose **Commit & feed** to make a Git commit with your message in the demo repo and see its hash appear in the diary. You can also make a commit in the demo repo from a terminal.

## Survival Lite · stage demo

With the server running, open the [kitten and meal diary](http://127.0.0.1:4173/#workbench) directly. Scroll below the kitten to see the last five meals. No dependency install is required.

1. Click **Demo Mode** in the upper-right of the scene, just below the repository name. The switch turns gold. A living kitten immediately gets a fresh **25 seconds**. Leave this off for the regular **one-hour** game.
2. Type **Fix login bug** and click **Commit & feed**, or run `npm run feed -- "Fix login bug"` in a second terminal in this folder. Either produces a real local Git commit in the toy repo. The button creates an empty commit. The terminal command also changes `snack.txt`.
3. One new commit refills the clock without stacking. Below 25% the kitten trembles. At zero the timer shows a skull. In Workshop, the kitten collapses and a pixel ghost shows the last meal and its time. Click **Adopt new kitten** for a fresh clock in the selected mode. A dead kitten stays dead through mode changes, commits and restarts.
4. Click **Demo Mode** again to turn it off. Normal mode uses the most recent meal or adoption time, including time with the laptop asleep or the server closed.

The clock and mode are shared by tabs using the same server. The server saves the pet in the same atomic JSON file as the diary and seen hashes. It checks new Git commits in committer-time order, including while catching up after a restart. A commit made before the deadline can keep the pet alive. One made at or after the deadline cannot. Adoption retains the diary and seen hashes.

## Work together on GitHub

Use one public GitHub repository under **Ship Happens** or either teammate’s account. The owner adds the other teammate as a collaborator with write access. Both teammates clone the same repository, and the `main` branch is the version you submit.

1. Pull the latest `main` and create a branch for your change. Use a name such as `james/pet-motion` or `partner/diary-copy`.
2. Edit and run `npm test`, then commit and push your branch. For a first push, run `git push -u origin HEAD`.
3. Open a pull request into `main`. **Files changed** compares your edit with the submission branch. Every push to the branch updates that pull request. The **Verify Push or Perish** check runs automatically.
4. Merge agreed changes and pull `main` on both laptops. [GitHub Flow guide](https://docs.github.com/en/get-started/using-github/github-flow)

For real-time co-editing, use Live Share from one teammate’s branch, then commit and push the agreed work to the shared GitHub repo. GitHub shares commits when you push them. Live Share shares edits while you type.

### Pair live in one workspace

One teammate hosts this folder in **VS Code Live Share**. Both teammates edit that same workspace and use the host’s running Push or Perish preview.

1. Open this folder in Visual Studio Code. Both teammates need the Microsoft **Live Share** extension and a signed-in account to edit.
2. On the host, select **Live Share** and send the invitation link privately to your partner. They open the invite, sign in, and join the session with edit access.
3. If Push or Perish is already open from the Windows launcher, use that server. Otherwise run `npm run dev` in the host’s VS Code terminal or choose **Push or Perish: Start shared preview** under **Terminal → Run Task**.
4. In Live Share, choose **Share a Server**, enter `4173`, and name it `Push or Perish`. Your partner opens it from **Shared Servers**. The host opens [Push or Perish](http://127.0.0.1:4173).
5. Save a change in `public/`. Both previews reload automatically. For side-by-side diffs, open **Source Control** in the host VS Code window and select a changed file, or run `git diff` in its terminal.

Work on separate files when you’re experimenting independently. The host can commit agreed changes from Source Control to keep a shared revision history. Keep the host’s editor and server open while pairing. [Microsoft’s Live Share guide](https://learn.microsoft.com/en-us/visualstudio/liveshare/quickstart/share) covers joining and edit access.

## What the terminal does

The terminal is where you type commands for your computer. The first terminal runs Push or Perish. A second terminal, opened in the same project folder, is where James makes the Git commit that feeds the pet.

To feed the pet from a terminal, run this after the pet shows it is watching the repo.

```powershell
npm run feed -- "Fix the start button"
```

That command changes `snack.txt` inside the toy project and makes a real Git commit. To show those steps directly in PowerShell, use these commands in place of the shortcut.

```powershell
Add-Content data/demo-repo/snack.txt "Fixed the start button"
git -C data/demo-repo add snack.txt
git -C data/demo-repo commit -m "Fix the start button"
```

`git add` prepares the file for the checkpoint. `git commit` saves the checkpoint with a message. Push or Perish reads the new commit from the toy repo every two seconds. The browser checks for meals once a second, so allow about three seconds for the chomp to start.

## Showcase

1. Put the second terminal on the left and the browser on the right. Start typing a message to enter the workshop and leave the kitten hungry.
2. Make one commit and keep both windows visible. Watch the chomp and point out the matching commit message and short hash in the diary.
3. Refresh the page. The meal remains in the diary exactly once and the clock keeps running.

James can edit [meal-lines.json](meal-lines.json) with his own lines. New meals use those lines in order and cycle back to the first.

## Repeat the test

```powershell
npm test
```

The check creates a separate temporary repo and verifies that the dashboard can make a demo commit, saved UI edits update the shared preview, new commits are fed once, reload and restart preserve meals, and the diary keeps the five most recent entries.

To watch another specific toy repo, pass its root explicitly.

```powershell
node server.mjs --repo "C:\path\to\toy-repo"
```

## Artwork and textures

The home portrait, pixel room, and kitten pose sheet are original ImageGen assets. The portrait prompt called for a ginger kitten in a blue bow tie on the right, warm editorial lighting, and dark space for the interface. The room prompt called for an amber-lit oak workshop with receding floor tiles and a separate foreground. The pose sheet prompt kept the ginger tabby and blue bow tie in four crisp, chunky pixel poses: hungry, waiting, eating, and happy.

The bottom bar refracts the scene beneath it. Tap a tab or drag the glass selection to switch views. The spring responds to release velocity, and reduced motion keeps direct dragging with immediate settling.

The Home panel is a local build of [Monaco Editor 0.55.1](https://github.com/microsoft/monaco-editor), the editor behind VS Code. It replays eight functions from `public/pet.js`. The editor bundle, worker, [MIT license](public/monaco/LICENSE.txt), and [third-party notices](public/monaco/ThirdPartyNotices.txt) are included for offline use.

The home backdrop and finished workshop button and panel surfaces incorporate the texture from the [UI Resources white paper listing](https://ui-resources.com/?search=paper), sourced from [Texturelabs Stone 159](https://texturelabs.org/textures/stone_159/). The home gradient is a flattened, color-graded WebP. The original texture file is not distributed with Push or Perish.

Bricolage Grotesque is included under its [SIL Open Font License](public/fonts/OFL.txt).
