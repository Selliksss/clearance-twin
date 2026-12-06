/**
 * The live half.
 *
 * Every probe ends some rows with "needs the live target". Thirteen of those
 * sentences are in `src/`, and until now nothing answered them: the vocabulary in
 * `types.ts` has had an evidence kind `tx` since the beginning and no probe has ever
 * produced one. This module is the other end of that sentence.
 *
 * The shape is not a fuzzer. A fuzzer searches an input space; this takes the one
 * call the static read already identified as worth making and makes it. The static
 * pass supplies the function, the arguments and the read that settles it; the run
 * supplies the answer.
 *
 * Three rules, and they are the same three the static half lives by:
 *
 *   - a target that does not build is `CANNOT_CHECK`, not a finding
 *   - a call that reverts is `CANNOT_CHECK`, not a finding
 *   - a `FINDING` here means the target's own surface returned the value a stranger
 *     supplied, and it carries the transaction hash it happened in
 *
 * The account that makes the call holds nothing and is nobody to the contract. That
 * is the whole point: calling as the deployer would prove nothing, because the
 * deployer is the one account the contract is entitled to trust.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import type { Evidence, LiveQuestion } from "./types.ts";

export interface LiveAnswer {
  verdict: "FINDING" | "OK" | "CANNOT_CHECK";
  evidence: Evidence[];
  note: string;
}

/**
 * Anvil's first two accounts, which ship with the tool and are printed by it on
 * every start. They hold nothing on any network, and the second one exists to be a
 * stranger to whatever was just deployed.
 */
const DEPLOYER_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const STRANGER_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";

/** Where the foundry tools live, when the shell has not put them on PATH. */
const FOUNDRY_BIN = `${process.env.HOME ?? ""}/.foundry/bin`;

function tool(name: string): string | null {
  const onPath = spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" });
  if (onPath.status === 0 && onPath.stdout.trim()) return onPath.stdout.trim();
  try {
    statSync(join(FOUNDRY_BIN, name));
    return join(FOUNDRY_BIN, name);
  } catch {
    return null;
  }
}

function run(bin: string, args: string[], cwd: string, timeoutMs = 120_000): { ok: boolean; out: string; why: string } {
  const r = spawnSync(bin, args, { cwd, encoding: "utf8", timeout: timeoutMs });
  if (r.error) return { ok: false, out: "", why: (r.error as Error).message };
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
  if (r.status !== 0) return { ok: false, out, why: out.split("\n").filter(Boolean).slice(-3).join("; ") };
  return { ok: true, out, why: "" };
}

/** Every `.sol` under the target, at the path it has there, so imports resolve. */
function solFiles(root: string): Array<{ rel: string; text: string }> {
  const found: Array<{ rel: string; text: string }> = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "out" || entry.name === "cache") continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".sol")) found.push({ rel: relative(root, full), text: readFileSync(full, "utf8") });
    }
  };
  walk(root);
  return found;
}

function cannot(note: string, evidence: Evidence[] = []): LiveAnswer {
  return { verdict: "CANNOT_CHECK", evidence, note };
}

/**
 * Ask one question of one target.
 *
 * `root` is the target directory on disk. The static probes read a filtered view of
 * it - test files and `lib/` are skipped there, and correctly, because a mock
 * declares the same names as the code it exercises. A compiler needs all of it, so
 * this walks the disk instead of taking the loaded files.
 */
export async function ask(question: LiveQuestion, root: string): Promise<LiveAnswer> {
  const forge = tool("forge");
  const cast = tool("cast");
  const anvilBin = tool("anvil");
  if (!forge || !cast || !anvilBin) {
    return cannot("no local EVM: foundry (forge, cast, anvil) is not installed, so this question cannot be run");
  }

  let work: string;
  try {
    work = mkdtempSync(join(tmpdir(), "clearance-live-"));
  } catch (e) {
    return cannot(`no workspace: ${(e as Error).message}`);
  }

  const fork = question.value?.fork;
  let anvilProc: ReturnType<typeof spawn> | null = null;
  try {
    let address = fork?.address ?? "";

    if (fork) {
      // A real deployment. Nothing is compiled and nothing is deployed: the chain it
      // lives on is forked at a block and the contract is called where it stands,
      // because the flaw in a deployed contract depends on the state around it.
      if (fork.rpc.includes("localhost") || fork.rpc.includes("127.0.0.1")) {
        return cannot("the fork url points at this machine, which would fork a chain that is not the target's");
      }
    } else {
      // 1. Materialise the target as a project the compiler can build.
      const sources = solFiles(root);
      if (sources.length === 0) return cannot(`${root} holds no Solidity, so there is nothing to deploy`);
      for (const f of sources) {
        const dest = join(work, "src", f.rel);
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, f.text);
      }
      writeFileSync(join(work, "foundry.toml"), '[profile.default]\nsrc = "src"\nout = "out"\nlibs = []\n');

      // 2. It has to compile. A target that does not build is not a finding, and it is
      //    not a clean target either - the run never happened.
      const build = run(forge, ["build", "--quiet"], work, 180_000);
      if (!build.ok) return cannot(`the target does not compile, so nothing was run: ${build.why}`);
    }

    // 3. A chain, on a port that does not collide with a developer's own anvil.
    const port = 8600 + (process.pid % 300);
    anvilProc = spawn(
      anvilBin,
      fork
        ? ["--port", String(port), "--silent", "--fork-url", fork.rpc, "--fork-block-number", String(fork.block)]
        : ["--port", String(port), "--silent"],
      { stdio: "ignore" },
    );
    const rpc = `http://127.0.0.1:${port}`;
    let up = false;
    for (let i = 0; i < 60; i++) {
      if (run(cast, ["block-number", "--rpc-url", rpc], work, 5_000).ok) { up = true; break; }
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!up) return cannot("the local chain did not start, so nothing was run");

    const stranger = run(cast, ["wallet", "address", "--private-key", STRANGER_KEY], work).out.trim();

    // 4. Deploy as the deployer, call as the stranger.
    if (!fork) {
      // The probe knows the file by the path the loader gave it; the compiler knows it
      // by its path inside the project, which is where materialise put it.
      const rel = relative(root, question.file);
      const deploy = run(
        forge,
        ["create", `src/${rel}:${question.contract}`, "--rpc-url", rpc, "--private-key", DEPLOYER_KEY, "--broadcast", "--json"],
        work,
        180_000,
      );
      if (!deploy.ok) return cannot(`the contract did not deploy, so nothing was run: ${deploy.why}`);
      try {
        address = JSON.parse(deploy.out.slice(deploy.out.indexOf("{"))).deployedTo ?? "";
      } catch {
        return cannot(`the deploy returned nothing that names an address: ${deploy.out.slice(0, 120)}`);
      }
      if (!address) return cannot("the deploy named no address");
    }

    // A question about money puts something in the target first, or there is nothing
    // to take and a run that takes nothing proves nothing.
    if (question.value && question.value.fundWei !== "0") {
      const funded = run(
        cast,
        ["send", address, "--value", question.value.fundWei, "--rpc-url", rpc, "--private-key", DEPLOYER_KEY],
        work,
      );
      if (!funded.ok) return cannot(`the target could not be funded, so there was nothing to take: ${funded.why}`);
    }

    const balanceOf = (who: string): bigint => {
      const r = run(cast, ["balance", who, "--rpc-url", rpc], work);
      return r.ok ? BigInt(r.out.trim()) : 0n;
    };
    const before = question.value ? balanceOf(stranger) : 0n;

    const callArgs = question.call.args.map((a) => a.replaceAll("{stranger}", stranger));
    const sent = run(
      cast,
      ["send", address, question.call.signature, ...callArgs, "--rpc-url", rpc, "--private-key", STRANGER_KEY, "--json"],
      work,
    );
    if (!sent.ok) {
      // A revert is the contract refusing, which is an answer and not a failure.
      return cannot(
        `the call reverted, so the contract refused it: ${sent.why}`,
        [{ kind: "source", location: question.file, quote: `${question.call.signature} reverted` }],
      );
    }
    let callTx = "";
    try {
      callTx = JSON.parse(sent.out.slice(sent.out.indexOf("{"))).transactionHash ?? "";
    } catch {
      callTx = "";
    }

    // 5a. A question about money: did the stranger's balance grow?
    //
    //    Only when nothing is being read. A question that names a read is settled by
    //    that read, and taking the balance branch because `value` happens to be set
    //    answered a different question - the call had already succeeded and rewritten
    //    the target's state, and the run reported on the stranger's wallet instead.
    if (question.value && !question.observe) {
      const after = balanceOf(stranger);
      const tx: Evidence = { kind: "tx", hash: callTx, note: `at ${address}, called by ${stranger}` };
      if (after > before) {
        return {
          verdict: "FINDING",
          evidence: [tx],
          note: `${question.claim} - ${stranger} called ${question.call.signature} and its balance went from ${before} to ${after} wei, so ${after - before} wei left the target`,
        };
      }
      return {
        verdict: "OK",
        evidence: [tx],
        note: `called ${question.call.signature} as ${stranger} and its balance did not grow (${before} -> ${after} wei), so no value reached it`,
      };
    }

    // 5b. A question about a value: read the target's own answer.
    if (!question.observe || question.expected === undefined) {
      return cannot("the question names neither a read nor a value, so there is nothing to settle");
    }
    const observeArgs = question.observe.args.map((a) => a.replaceAll("{stranger}", stranger));
    const seen = run(cast, ["call", address, question.observe.signature, ...observeArgs, "--rpc-url", rpc], work);
    if (!seen.ok) return cannot(`the read that settles this did not answer: ${seen.why}`);

    // `cast call` hands back ABI-encoded bytes, so `true` arrives as
    // 0x0000...0001 and a substring search for the word would miss every finding.
    // Encode what was expected the same way and compare the two exactly: a
    // substring match would also accept `true` inside an unrelated word, and this is
    // the one comparison in the harness that must not be approximate.
    const expected = (question.expected ?? "").replaceAll("{stranger}", stranger);
    const type = expected === "true" || expected === "false" ? "bool" : /^0x[0-9a-fA-F]{40}$/.test(expected) ? "address" : "uint256";
    const encoded = run(cast, ["abi-encode", `f(${type})`, expected], work);
    if (!encoded.ok) return cannot(`the expected value could not be encoded: ${encoded.why}`);
    const want = encoded.out.trim().toLowerCase();
    const got = seen.out.trim().toLowerCase();

    const tx: Evidence = {
      kind: "tx",
      hash: callTx,
      note: `${fork ? "at" : "deployed at"} ${address}, called by ${stranger}`,
    };

    // 6. The verdict. A finding is the target repeating back what a stranger told it.
    if (got === want) {
      return {
        verdict: "FINDING",
        evidence: [tx],
        note: `${question.claim} - called as ${stranger}, an account the contract has never seen, and ${question.observe.signature} returned the value it supplied`,
      };
    }
    return {
      verdict: "OK",
      evidence: [tx],
      note: `called as ${stranger} and read ${question.observe.signature}: it returned ${got}, not the ${want} the stranger supplied, so the target did not repeat it back`,
    };
  } finally {
    anvilProc?.kill("SIGKILL");
    try {
      rmSync(work, { recursive: true, force: true });
    } catch {
      /* the workspace is under the temp dir and is pruned anyway */
    }
  }
}
