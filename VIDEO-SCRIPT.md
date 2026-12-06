# Demo video: script and shot list

ETHGlobal Agentic Markets. Every limit below is a rejection if broken:

- **2 to 4 minutes.** Under or over fails at upload.
- **Live voice.** No text to speech, no AI voiceover. Also no music with text instead of
  talking - both substitutes are banned by name.
- **720p minimum.** Upload fails below it.
- No speed-up. Not recorded on a phone.

The old script here was for the x402 gate and opened on a live server URL. **That server
was never deployed**, so that script could not be recorded. This one is built on the part
that is finished and that no one else has: the probes, and what they find in code whose
bugs are already public.

Target: **3 minutes 10 seconds.**

---

## What the video has to make a judge believe

One sentence, and everything below serves it:

> This tool finds a class of defect that the standard analyzer cannot see, and it finds
> it in code where the defects are famous.

The proof is three beats and none of them need a server, a wallet or a network.

---

## Before recording

Two terminals, one browser.

1. **Terminal A**, in the repository, `npm install` already done.
2. **Terminal B**, for the clone and for Slither.
3. **Browser**, on the Slither finding count if you want a visual - optional.

Font size up. Window full width. Notifications off. Close everything else.

The corpus is cloned live on camera. That is deliberate: the viewer needs to see that the
code is not ours.

---

## The script

Read it as written. Short sentences, plain words. If a line is hard to say, cut it rather
than reword it - the clock is the risk, not the wording.

### 0:00 - 0:20. The defect, and no warm-up

**Say:**

> "Every guard is supposed to stop something. I built a tool that asks one question about
> every guard in a contract: can this guard ever refuse? And a second question: does the
> function that moves the money apply the same guard as the function that does not."

> "That second question is the one nobody else asks. Let me show you why it matters."

**On screen:** Terminal A, the repository, nothing running yet.

Do not say your name. Do not say the project name. Do not say "I'm excited".

### 0:20 - 1:10. A bug worth 150 million dollars, found on camera

**Say:**

> "This is the Parity wallet library. The multisig that lost about a hundred and fifty
> million dollars. I am cloning it now, from the public repository, so you can see the
> code is not mine."

**Do (Terminal B):**

```bash
git clone --depth 1 https://github.com/crytic/not-so-smart-contracts.git
```

**Say:**

> "Now I point the tool at one file in it."

**Do (Terminal A):**

```bash
node --experimental-strip-types src/cli.ts \
  /tmp/not-so-smart-contracts/unprotected_function/WalletLibrary_source_code/WalletLibrary.sol
```

Wait for the row. Then read the finding off the screen - do not paraphrase it.

**Say:**

> "Line 108. `initMultiowned` writes `m_required`. And line 233 reads `m_required` as a
> spending limit. Any caller can rewrite the limit that is supposed to constrain them."

> "The tool does not guess this. It reports the line that writes it and the line that
> reads it, and you can check both."

**On screen:** the two lines of the finding, and then `WalletLibrary.sol` lines 108 and
233 side by side. That side-by-side is the beat - give it two full seconds.

### 1:10 - 1:50. The standard analyzer cannot read that file

This is the beat that separates the video from every other security demo.

**Say:**

> "The usual tool for this is Slither. It is excellent, and it is what an audit firm
> uses. So let me run it on the same file."

**Do (Terminal B):**

```bash
slither /tmp/not-so-smart-contracts/unprotected_function/WalletLibrary_source_code/WalletLibrary.sol
```

**Say (while the error appears):**

> "It cannot compile the file. The source predates a change in the language, and no
> current compiler will accept it. Slither has nothing to say about the Parity bug,
> because Slither never read it."

> "My tool never calls a compiler. It reads the source directly. That is why it can read
> code that is ten years old, and it is why it works when you clone it with no toolchain
> installed."

Do not claim this makes the tool better than Slither. It does not, and a judge who knows
the field will hear the difference. Say what it is: a different reading of the same file.

### 1:50 - 2:30. The same tool on code that is correct

**Say:**

> "Finding something famous is easy to fake. Here is the check that it is not faking."

**Do (Terminal A):**

```bash
node --experimental-strip-types src/cli.ts \
  ~/.hermes/cache/scratch/targets/safe-global-safe-smart-account
```

Replace the path with any clean repository you cloned beforehand. Prepare this before
recording.

**Say:**

> "This is Safe, the multisig used by most of Ethereum. One hundred and fifty one rows of
> output, and one finding. Three hundred and twenty one rows across three audited
> repositories, and one finding total."

> "The number that matters is not how many it finds. It is that it finds fifteen in code
> with known defects and one in code that is already right. A tool that fires on both is
> useless, and so is a tool that fires on neither."

**On screen:** the two counts. Have them in a text file, not in your head.

### 2:30 - 3:10. What it is, and what it is not

**Say:**

> "Everything here is in the repository. The probes, the tests, and the numbers with the
> runs behind them. There is a file called METHODOLOGY that runs the same corpus through
> Slither and shows where the two tools agree and where they do not."

> "What it does not do: it finds one class of defect. It is not a replacement for an
> audit, and I am not claiming it is. Slither reports three hundred and seventy nine
> findings on the part of that corpus it could read. I report fifteen of one thing."

> "The claim is narrow and it is checkable. Clone it and run it."

Stop talking. Let the last frame sit for one second.

---

## What not to do

- Do not open with your name or the project name.
- Do not list technologies before showing one working thing.
- Do not say "I am excited", "revolutionary", or "game-changing".
- Do not claim it replaces Slither, or finds bugs in general. It finds one class.
- Do not speed the video up. It is checked by hand.
- Do not read a number off a slide you did not verify. Every number above was measured;
  if you change one, measure it again.

---

## Checklist before upload

- [ ] Between 2:00 and 4:00 on the clock
- [ ] Your voice throughout, no synthesised speech anywhere, no music
- [ ] 720p or better
- [ ] The clone is visible on camera
- [ ] The Parity finding is legible, with lines 108 and 233
- [ ] The Slither compile error is in the video
- [ ] The two counts - fifteen and one - are on screen
- [ ] The repository URL is visible at the end

---

## The commands, in one block

Copy these before recording so nothing is typed live.

```bash
# Terminal B - once
git clone --depth 1 https://github.com/crytic/not-so-smart-contracts.git /tmp/not-so-smart-contracts

# Terminal A - beat 2
node --experimental-strip-types src/cli.ts \
  /tmp/not-so-smart-contracts/unprotected_function/WalletLibrary_source_code/WalletLibrary.sol

# Terminal B - beat 3
slither /tmp/not-so-smart-contracts/unprotected_function/WalletLibrary_source_code/WalletLibrary.sol

# Terminal A - beat 4
node --experimental-strip-types src/cli.ts /path/to/a/clean/repository
```
