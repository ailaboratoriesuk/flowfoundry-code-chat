"use strict";
const fs = require("node:fs"), fsp = require("node:fs/promises"), path = require("node:path"), crypto = require("node:crypto"), { spawn, execFile } = require("node:child_process");

const MOST = 1024 * 1024, LISTED = 400, FOUND = 80, LOOKED = 5000, KEPT = 400_000, BROUGHT = 2 * 1024 ** 3;
const SKIPS = new Set([".git", "node_modules", "dist", "build", ".next", ".nuxt", ".output", "target", "out", ".venv", "venv", "__pycache__", ".pytest_cache", ".mypy_cache", ".gradle", ".idea", "bin", "obj", "coverage", ".turbo", ".cache"]);
const sha = (t) => crypto.createHash("sha256").update(t, "utf8").digest("hex");

function holdsKeys(rel) {
  const p = rel.replace(/\\/g, "/").toLowerCase(), name = p.split("/").pop();
  if (/\.(example|sample|template|dist)$/.test(name)) return false;
  return /^\.env(\..+)?$|\.env$/.test(name) || /\.(pem|key|p12|pfx|keystore|jks|kdbx|ppk|ovpn)$/.test(name) || /^id_(rsa|dsa|ecdsa|ed25519)(_sk)?$/.test(name)
    || /^(\.npmrc|\.pypirc|\.netrc|_netrc|\.pgpass|\.git-credentials|\.htpasswd|credentials|credentials\.json|secrets?\.(json|ya?ml|toml|txt|md|env))$/.test(name) || /service[-_]?account.*\.json$/.test(name)
    || /(^|\/)(\.ssh|\.aws|\.gnupg|\.kube|secrets?)\//.test(p) || /(^|\/)\.git\/config$/.test(p);
}

const setsGoing = (rel) => /(^|\/)(\.vscode|\.devcontainer|\.husky|\.githooks|\.idea|\.cursor|\.claude)\//i.test(rel) || /(^|\/)(\.envrc|\.gitconfig|\.gitattributes|\.gitmodules|\.pre-commit-config\.yaml|lefthook\.ya?ml)$|\.code-workspace$/i.test(rel);

class Local {
  constructor(root, ui) { this.root = path.resolve(root); this.ui = ui; this.running = null; }

  async at(rel) {
    const asked = String(rel || "."), full = path.resolve(this.root, asked);
    const within = (p, r) => p === r || p.startsWith(r.endsWith(path.sep) ? r : r + path.sep);
    const out = new Error(`${asked} is outside the folder open in the editor. Only what is in that folder can be read or changed`);
    if (/\0/.test(asked) || !within(full, this.root)) throw out;
    const top = await fsp.realpath(this.root);
    for (let p = full; ; p = path.dirname(p)) {
      let real;
      try { real = await fsp.realpath(p); } catch (e) {
        if (e.code !== "ENOENT" && e.code !== "ENOTDIR") throw out;
        if (await fsp.lstat(p).then(() => true, () => false)) throw out;
        if (p === this.root) throw out;
        continue;
      }
      if (!within(real, top)) throw out;
      break;
    }
    return { full, rel: path.relative(this.root, full).split(path.sep).join("/") || "." };
  }

  async order(o) {
    try {
      if (o.do === "read") return await this.read(o);
      if (o.do === "find") return await this.find(o);
      if (o.do === "write") return await this.write(o);
      if (o.do === "terminal") return await this.terminal(o);
      if (o.do === "bring") return await this.bring(o);
      return { error: "this editor does not know how to do that: its FlowFoundry extension is an older one" };
    } catch (e) {
      return { error: e.code === "EACCES" || e.code === "EPERM" ? `this computer does not let the editor at ${o.path || "that"}` : e.message };
    }
  }

  async words(full, rel) {
    const plain = (t, unsaved) => ({ text: t.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n"), unsaved, crlf: (t.match(/\r\n/g) || []).length * 2 > (t.match(/\n/g) || []).length, bom: t.startsWith("\uFEFF") });
    const shown = this.ui.shown(full);
    if (typeof shown === "string") return plain(shown, true);
    const st = await fsp.stat(full);
    if (!st.isFile()) throw new Error(`${rel} is not a file`);
    if (st.size > MOST) throw new Error(`${rel} is ${(st.size / MOST).toFixed(1)} MB, too long to read whole: use \`read\` with \`find\`, or a command that shows a part of it`);
    const raw = await fsp.readFile(full);
    if (raw.subarray(0, 8192).includes(0)) throw new Error(`${rel} is not a text file`);
    return plain(raw.toString("utf8"), false);
  }

  async read(o) {
    const { full, rel } = await this.at(o.path);
    const st = await fsp.stat(full).catch(() => null);
    if (!st) throw new Error(`there is no ${rel} in the open folder`);
    if (st.isDirectory()) {
      const all = (await fsp.readdir(full, { withFileTypes: true })).sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name));
      return { entries: all.slice(0, LISTED).map((d) => d.name + (d.isDirectory() ? "/" : "")), ...(all.length > LISTED ? { more: `${all.length - LISTED} more are not shown` } : {}) };
    }
    if (holdsKeys(rel) && !(await this.ui.keys({ path: rel }))) return { error: `${rel} holds keys or passwords, and the person said no to it being read`, next: "go on without it, and say what you need from it in words" };
    const { text, unsaved } = await this.words(full, rel);
    return { content: text, unsaved };
  }

  async files(full) {
    const listed = await new Promise((ok) => execFile("git", ["-C", full, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { maxBuffer: 32 * MOST, timeout: 15000, windowsHide: true },
      (e, out) => ok(e ? null : out.split("\0").filter(Boolean).map((f) => path.join(full, f)))));
    if (listed) return listed;
    const out = [], walk = async (dir) => {
      for (const d of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
        if (out.length >= LOOKED) return;
        if (d.isDirectory()) { if (!SKIPS.has(d.name)) await walk(path.join(dir, d.name)); } else if (d.isFile()) out.push(path.join(dir, d.name));
      }
    };
    await walk(full);
    return out;
  }

  async find(o) {
    const { full, rel } = await this.at(o.path);
    const st = await fsp.stat(full).catch(() => null);
    if (!st) throw new Error(`there is no ${rel} in the open folder`);
    const all = st.isDirectory() ? await this.files(full) : [full], words = String(o.words || "");
    let kept = 0;
    const look = async (same) => {
      const lines = [], files = new Set();
      kept = 0;
      for (const f of all.slice(0, LOOKED)) {
        const r = path.relative(this.root, f).split(path.sep).join("/");
        if (holdsKeys(r)) { kept += 1; continue; }
        let text;
        try { await this.at(r); text = (await this.words(f, r)).text; } catch { continue; }
        const hay = same ? text : text.toLowerCase(), want = same ? words : words.toLowerCase();
        if (!hay.includes(want)) continue;
        const ls = text.split("\n");
        for (let i = 0; i < ls.length; i++) {
          if (!(same ? ls[i] : ls[i].toLowerCase()).includes(want)) continue;
          files.add(r);
          if (lines.length >= FOUND) return { lines, files, over: true };
          lines.push(`${r}:${i + 1}: ${ls[i].trim().slice(0, 240)}`);
        }
      }
      return { lines, files, over: all.length > LOOKED };
    };
    let got = await look(true);
    if (!got.lines.length) got = await look(false);
    const more = [got.over ? `only the first ${FOUND} lines are shown: look under a smaller \`path\`` : "", kept ? `${kept} file${kept > 1 ? "s" : ""} that hold${kept > 1 ? "" : "s"} keys or passwords ${kept > 1 ? "were" : "was"} not looked in` : ""].filter(Boolean).join("; ");
    return { lines: got.lines.join("\n"), files: got.files.size, ...(more ? { more } : {}) };
  }

  async write(o) {
    const { full, rel } = await this.at(o.path);
    if (rel === "." || /(^|\/)\.git(\/|$)/i.test(rel)) throw new Error(`${rel} is git's own, or no file: it is not written`);
    const st = await fsp.stat(full).catch(() => null);
    if (st && !st.isFile()) throw new Error(`${rel} is a folder`);
    const was = st ? await this.words(full, rel) : { text: "", unsaved: false, crlf: false, bom: false };
    if (o.base && (!st || sha(was.text) !== o.base)) return { error: `${rel} changed since it was read, so nothing was written`, next: "`read` it again, then make the change on what it holds now" };
    const after = String(o.content ?? "");
    if (st && after === was.text) return { error: `${rel} holds exactly that already, so there is nothing to change` };
    if (!(await this.ui.change({ path: rel, before: was.text, after, isNew: !st, unsaved: was.unsaved }))) return { refused: true };
    await this.at(rel);
    const now = (await fsp.stat(full).catch(() => null)) ? (await this.words(full, rel)).text : null;
    if (now !== (st ? was.text : null)) return { error: `${rel} changed while the person looked at it, so nothing was written`, next: "`read` it again, then make the change on what it holds now" };
    if (!(await this.ui.save(full, after))) { await fsp.mkdir(path.dirname(full), { recursive: true }); await fsp.writeFile(full, (was.bom ? "\uFEFF" : "") + (was.crlf ? after.replace(/\r?\n/g, "\r\n") : after), "utf8"); }
    return { ok: true, new: !st };
  }

  async bring(o) {
    if (!/^https:\/\//.test(String(o.url || ""))) throw new Error("that is no link of the platform's");
    const asked = String(o.path || "").split("/").pop().replace(/[\0-\x1f<>:"|?*\\]/g, "_") || "file", dot = asked.lastIndexOf("."), [stem, end] = dot > 0 ? [asked.slice(0, dot), asked.slice(dot)] : [asked, ""];
    let at = null;
    for (let n = 1; !at; n++) { const a = await this.at(`resources/${n > 1 ? `${stem}-${n}` : stem}${end}`); if (!(await fsp.lstat(a.full).catch(() => null))) at = a; }
    if (!(await this.ui.bring({ path: at.rel, bytes: Number(o.bytes) || 0 }))) return { refused: true };
    const part = `${at.full}.part`, got = await fetch(o.url);
    if (!got.ok || !got.body) throw new Error(`it could not be fetched (${got.status})`);
    if (Number(got.headers.get("content-length") || 0) > BROUGHT) throw new Error("it is more than 2 GB, too much to bring here");
    await fsp.mkdir(path.dirname(at.full), { recursive: true });
    await this.at(at.rel);
    let size = 0;
    const file = await fsp.open(part, "wx");
    try {
      for await (const b of got.body) { size += b.length; if (size > BROUGHT) throw new Error("it is more than 2 GB, too much to bring here"); await file.write(b); }
      await file.close();
      await fsp.copyFile(part, at.full, fs.constants.COPYFILE_EXCL);
    } finally { await file.close().catch(() => {}); await fsp.unlink(part).catch(() => {}); }
    return { path: at.rel, bytes: size };
  }

  async terminal(o) {
    const wait = Math.max(1, Math.min(Number(o.run_for) || 60, 540)) * 1000;
    if (o.how === "stop") {
      if (!this.running) return { error: "no command is running" };
      const r = this.running;
      this.stop();
      await Promise.race([r.over, new Promise((ok) => setTimeout(ok, 5000))]);
      return this.say(r, true);
    }
    if (o.how === "more") {
      if (!this.running) return { error: "no command is running" };
      const r = this.running;
      await Promise.race([r.over, new Promise((ok) => setTimeout(ok, wait))]);
      return this.say(r);
    }
    const command = String(o.command || "");
    if (this.running) return { error: `one is still running: ${this.running.command.slice(0, 120)}`, next: "`more: true` reads on, `stop: true` stops it" };
    if (!(await this.ui.command({ command, why: o.why || "", risky: o.risky || "" }))) return { refused: true };
    if (this.running) return { error: "another command began meanwhile", next: "`more: true` reads on, `stop: true` stops it" };
    const r = this.begin(command);
    await Promise.race([r.over, new Promise((ok) => setTimeout(ok, wait))]);
    return this.say(r);
  }

  begin(command) {
    const win = process.platform === "win32", env = { ...process.env };
    for (const k of Object.keys(env)) if (/^(FF_|VSCODE_|ELECTRON_|MCPA_KEY$)/.test(k)) delete env[k];
    const child = win ? spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${command}; exit $LASTEXITCODE`], { cwd: this.root, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
      : spawn(shellOf(), ["-c", command], { cwd: this.root, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    const r = { command, child, printed: "", told: 0, exit: null };
    this.running = r;
    this.ui.print(`\n> ${command}\n`);
    const take = (b) => { const t = b.toString("utf8"); r.printed += t; if (r.printed.length > KEPT) { const cut = r.printed.length - KEPT; r.printed = r.printed.slice(cut); r.told = Math.max(0, r.told - cut); } this.ui.print(t); };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    r.over = new Promise((ok) => {
      const end = (code, why) => { if (r.exit !== null) return; r.exit = code ?? why ?? "stopped"; if (this.running === r) this.running = null; this.ui.print(`\n(ended: ${r.exit})\n`); ok(); };
      child.on("error", (e) => { r.printed += e.message; end(null, "could not begin"); });
      child.on("close", (code, sig) => end(code, sig));
    });
    return r;
  }

  say(r, stopped) {
    const printed = r.printed.slice(r.told);
    r.told = r.printed.length;
    return r.exit === null ? { running: r.command, printed } : { exit: r.exit, printed, ...(stopped ? { stopped: true } : {}) };
  }

  stop() {
    const r = this.running;
    if (!r || !r.child.pid) return;
    if (process.platform === "win32") execFile("taskkill", ["/PID", String(r.child.pid), "/T", "/F"], { windowsHide: true }, () => {});
    else { try { process.kill(-r.child.pid, "SIGTERM"); } catch {  } setTimeout(() => { if (r.exit === null) { try { process.kill(-r.child.pid, "SIGKILL"); } catch {  } } }, 3000).unref(); }
  }
}

function shellOf() {
  if (process.platform === "win32") return "PowerShell";
  for (const s of [process.env.SHELL, "/bin/bash", "/bin/sh"]) if (s && /\/(ba|z|da)?sh$/.test(s) && fs.existsSync(s)) return s;
  return "/bin/sh";
}

module.exports = { Local, holdsKeys, setsGoing, shellOf, sha };
