# Bible AI Projector

Put Bible verses on the church projector **the moment the preacher says them**.
It works on Windows and Mac laptops, entirely offline.

- **Say a reference:** "turn with me to John chapter three verse sixteen", "First Corinthians 13, verses 4 to 7" or "Psalm 23".
- **Or just read or quote the verse:** "the Lord is my shepherd, I shall not want" puts Psalm 23:1 on screen.
- **Follows along:** reading on through a passage moves to the next verse automatically, and "verse 19", "next verse" and "previous verse" work too.
- **Calm picture backgrounds:** 8 built-in scenes with a gentle slow drift, or add your church's own photos.
- **No internet needed during service.** Speech recognition runs on the laptop itself, and no audio ever leaves the computer. The only online feature is the optional update check, which runs when the app opens.
- **Updates itself:** Windows installs new versions when the app is closed; Macs get a download banner.
- Includes the **King James Version** (public domain).

![Projector screen](docs/projector.png)

![Operator screen](docs/operator.png)

---

## Install

Download the latest installer from the public downloads page:
**https://github.com/dukeof-tech/bible-ai-projector-releases/releases/latest**

### Windows
1. Run `Bible-AI-Projector-…-windows-setup.exe`.
2. If Windows SmartScreen says "Windows protected your PC", click **More info → Run anyway**. This appears because the app is not code-signed yet.

### Mac
1. Open the `.dmg` that matches your Mac: **arm64** for Apple Silicon (M1/M2/M3/M4), **x64** for Intel. If you're not sure, open  → About This Mac and look at "Chip" or "Processor".
2. Drag **Bible AI Projector** into Applications.
3. The first time, **right-click the app → Open → Open**, because the app is not notarised by Apple yet. If macOS still blocks it, go to System Settings → Privacy & Security and click **Open Anyway**.
4. Allow microphone access when asked.

### Updates

When the app opens and the laptop has internet, it checks the downloads page for a newer version. With no internet, as during most services, it skips the check quietly.
- **Windows:** the update downloads in the background and installs **the next time the app is closed**, so it never interrupts a service. A banner offers **Restart and update now** if you'd rather update immediately.
- **Mac:** a banner says a new version is available and offers **Download update**. Open the downloaded `.dmg` and drag the app into Applications again. This step is manual because Macs only allow self-updating for apps signed with an Apple Developer ID.
- **Check by hand:** go to **Settings → Check for updates**.

---

## Setting up on Sunday

1. **Connect the projector** and set it to *extend* the display, not mirror it:
   - Windows: press <kbd>Win</kbd>+<kbd>P</kbd> → **Extend**.
   - Mac: System Settings → Displays → choose **Extend**, not Mirror.
2. Open **Bible AI Projector**. Two windows appear:
   - the **operator screen** on your laptop
   - the **projector screen**, which goes full-screen on the second display automatically. To choose a different display, use **Settings → Projector screen**.
3. **Choose the microphone** from the drop-down at the top right. For the best accuracy, use the sound desk:
   - plug an **aux/record output from the mixer into a USB audio interface**, and choose that as the microphone; or
   - place a microphone near a speaker.

   The laptop's built-in microphone works, but it picks up room echo.
4. Click **Start listening** (or press <kbd>M</kbd>). The level meter should move when the preacher speaks.

### During the service

| Action | How |
|---|---|
| Start or stop listening | **Start listening** button or <kbd>M</kbd> |
| Next / previous verse | <kbd>→</kbd> / <kbd>←</kbd> (or **Next ▶ / ◀ Prev**) |
| Black screen | <kbd>B</kbd> |
| Hide the text, keep the picture | <kbd>C</kbd> |
| Find a verse by typing | <kbd>/</kbd>, then type `rom 8 28` or `lamp unto my feet`, then <kbd>Enter</kbd> |
| Show a range | Click a verse in the chapter list, then **Shift-click** the last verse |
| Text size | <kbd>+</kbd> / <kbd>−</kbd> |

- **Auto-project** (top bar): when this is on, detected verses go straight to the screen. Turn it off to see them as suggestions in the **Heard** panel and click to show them.
- **Match quotes**: recognises verses that are read or quoted without the reference being said. Turn it off if the preacher paraphrases a lot.
- The **Heard** panel shows everything the app understood, with a green mark wherever it changed the screen. The **History** tab lists every verse shown, and you can click one to bring it back.

### Backgrounds

**Settings → Background picture** offers 8 calm built-in scenes, **No picture** (a solid colour), or **+ Add your own picture…** for photos of your church or a sermon-series graphic. A soft darkening layer keeps the white text readable on any picture. Untick **Gentle slow movement** if you prefer a still image.

---

## How it works

```
microphone ─► pause detection ─► speech-to-text (Moonshine, on the laptop)
                                        │
                                        ▼
            reference parser ("John three sixteen", "verse 19", "next verse")
            quote matcher    (finds which of the 31,102 verses is being read)
                                        │
                                        ▼
                           projector window (auto-sized text)
```

- **Speech recognition:** [Moonshine](https://github.com/usefulsensors/moonshine) base via [transformers.js](https://github.com/huggingface/transformers.js), running in WebAssembly. On a 2-core Intel laptop it turns 5 seconds of speech into text in about 1 second.
- **Reference parser** (`src/core/reference-parser.js`): understands spoken numbers, all 66 book names, "First/Second/Third", ranges, and recogniser quirks like "John 316". It ignores everyday phrases like "Mark 2 people came" and "the numbers 3 and 4".
- **Quote matcher** (`src/core/quote-matcher.js`): indexes every verse by word pairs and treats KJV and modern wording as equal ("believeth" ≈ "believes", "thee" ≈ "you"). It projects only when a run of distinctive words matches a single verse, so normal sermon talk doesn't trigger it.

---

## For developers

Requires Node.js 22 or later.

```bash
npm install                  # also copies the speech runtime into src/renderer/vendor
npm run download-model       # one-time: downloads the speech model (~125 MB) into ./models
npm start                    # run the app
npm test                     # parser, quote matcher and detector tests
```

Build installers:

```bash
npm run dist:win   # dist/Bible-AI-Projector-<version>-windows-setup.exe
npm run dist:mac   # dist/Bible-AI-Projector-<version>-mac-x64.dmg and -arm64.dmg
```

### Releasing an update

1. Bump `"version"` in `package.json`, for example to `0.2.1`, and commit.
2. Push a matching tag:
   ```bash
   git tag v0.2.1 && git push origin main v0.2.1
   ```
3. The **Build installers** workflow builds the Windows and Mac installers and publishes them, with the `latest.yml` update files, to the public repo [`bible-ai-projector-releases`](https://github.com/dukeof-tech/bible-ai-projector-releases/releases). Installed apps pick the update up from there.

One-time setup for step 3: the workflow needs a repository secret named `RELEASES_TOKEN`, a fine-grained GitHub token with **Contents: Read and write** access to `bible-ai-projector-releases` only. Without it, the installers are still built and attached to the workflow run, but they aren't published.

To test the update banner without releasing, pretend to be an older version:
`BIBLE_AI_FAKE_VERSION=0.1.0 "dist/mac/Bible AI Projector.app/Contents/MacOS/Bible AI Projector"`

Other speech models: `npm run download-model -- moonshine-tiny` is faster for very old laptops, and `whisper-base` suits 4+ core laptops. Each one becomes the active model when downloaded.

**Developer self-test:** this feeds a recording through the whole pipeline and saves screenshots:

```bash
BIBLE_AI_SELFTEST=sermon.wav npx electron .
```

### Project layout

```
src/main.js               Electron main process: windows, settings, verse engine
src/core/                 Bible data access, reference parser, quote matcher, detector
src/renderer/operator.*   Operator console
src/renderer/projector.*  Projector window
src/renderer/slide.*      Verse slide rendering (shared by projector and preview)
src/renderer/speech*.js   Microphone capture, pause detection, speech worker
src/renderer/backgrounds  Built-in backgrounds (made by scripts/make-backgrounds.js)
data/kjv.json             King James Version text
```

## Licence

The code is MIT-licensed. The KJV text is in the public domain. The built-in backgrounds are original artwork generated by `scripts/make-backgrounds.js`. Moonshine models are MIT-licensed by Useful Sensors.
