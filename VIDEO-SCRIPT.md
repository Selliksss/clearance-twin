# Demo video: script and shot list

ETHGlobal Agentic Markets. Hard limits, and each one is a rejection if broken:
2 to 4 minutes, live voice, no background music, at least 720p, uploaded to
ETHGlobal.com. The recording is booked for the morning of 6 December.

Target length: **3 minutes 15 seconds.** Comfortably inside the window, long
enough to show four real steps.

The rule to design against is "not rely entirely on AI". Nothing here is
narrated by a model and nothing is generated. Every number that appears is read
off a screen.

---

## Before recording

Have on screen, in this order, in separate tabs or windows:

1. Basescan, the agent registered in ERC-8004, its `agentWallet` set.
2. A terminal, the payment client, ready to run.
3. The verdict log, open in an editor, showing both lines.
4. The verifier, ready to run.

Close everything else. Notifications off. Nothing on screen that is not in the
script.

---

## The script

### 0:00 to 0:25. The problem, in one breath

**Say:** "An agent with a wallet is trusted because someone gave it a key once. That key keeps working after the reason it was issued is gone. This is a payment endpoint that checks something better, and a log that lets you check the check."

**On screen:** the endpoint URL, then the 402 response body.

Do not explain the whole design. Name the gap and move.

### 0:25 to 1:10. The first payment, and the refusal

**Say:** "The agent asks for a resource. Without payment it gets a 402 naming the price, the network and the asset. It signs an authorization, and this time it pays."

**Do:** run the client. Show the 200 and the transaction hash.

**Say:** "Then the wallet is cleared. This is the withdrawal path in ERC-8004: there is no revoke call and no status byte, the address is simply unset."

**Do:** run the clear, show the block number.

**Say:** "The same request again."

**Do:** run the client again. Show the refusal, and read the block number off the log line.

### 1:10 to 1:55. The check is on-chain, not in the server

This is the beat that matters most, and the one a viewer can verify.

**Say:** "Everything so far could be a server deciding not to answer. So here is the same call with the server out of the picture: the contract, called directly."

**Do:** call the gate contract from the command line, bypassing the endpoint entirely. Show it refusing.

**Say:** "The contract reads the registry itself and pays the address the registry names, never one the caller supplies. Bypassing my server does not bypass the gate."

### 1:55 to 2:40. The log, and why it is the point

**Say:** "Two attempts, two lines. One paid, one refused. Each carries the registry state at a named block: the wallet address as it was read, and the block it was read at."

**Do:** show both lines in the editor. Point at `block`, `agent_wallet`, `wallet_state`, `decision`.

**Say:** "A log of successful payments would prove nothing. The refused line is the evidence. And the block number is what makes it checkable by someone who was not here."

**Do:** run the verifier. Show it re-reading the registry at those blocks and reproducing both verdicts.

**Say:** "That ran against the chain alone. It never spoke to my server."

### 2:40 to 3:15. What it means, and what it does not

**Say:** "This is live at [URL]. The code is public, the registry is the standard one on Base, and the verifier is in the repository. What it does not do: it does not tell you who the agent is. The registry records a wallet, and that is all this checks."

**On screen:** the live URL.

**Say:** "An API key proves a caller was trusted once. A registry entry can be withdrawn by someone else at any time. This endpoint checks the second thing."

Stop talking. Let the last frame sit for a second before cutting.

---

## What not to do

Do not open with your name or the project name. Do not say "I am excited". Do not
list technologies before showing one working thing. Do not claim the endpoint
proves anything about identity, because it does not, and a judge who knows the
standard will catch it.

Do not speed the video up. It is verified manually and that is an instant
rejection.

## Checklist before upload

- [ ] Between 2:00 and 4:00 on the clock
- [ ] Voice audible, no music anywhere
- [ ] At least 720p
- [ ] The transaction hash is legible
- [ ] The direct contract call, with the server bypassed, is in the video
- [ ] Both log lines, and the verifier run, are in the video
- [ ] The live URL is on screen at the end
