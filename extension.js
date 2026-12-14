"use strict";
const vscode = require("vscode");
const crypto = require("node:crypto"), fs = require("node:fs"), path = require("node:path");
const { Local, holdsKeys, setsGoing, shellOf } = require("./local.js");
const remote = require("./remote.js"), diff = require("./diff.js"), { Ear } = require("./ear.js");

const KEY = "flowfoundry.connection";
const E = process.env;

const HOME = "https://flowfoundry.ai";
const bare = (origin) => String(origin).replace(/^https?:\/\//, "");

function platform() {
  const set = vscode.workspace.getConfiguration("flowfoundry").inspect("platform") || {};
  for (const v of [set.workspaceFolderValue, set.workspaceValue, set.globalValue]) { try { if (v) return new URL(String(v)).origin; } catch {  } }
  for (const v of [E.FF_EDITOR_BACK, E.FF_PLATFORM_URL, E.FF_ISSUER]) { try { if (v) return new URL(v).origin; } catch {  } }
  return HOME;
}

const addressIn = (words) => (/^- \*\*In development:\*\* (https:\/\/[a-z0-9.-]+)\s*$/m.exec(words) || [])[1] || "";
const siteOf = (words) => (/^# Where to see /.test(words) ? addressIn(words) : "");

function addressOf(typed) {
  try {
    const u = new URL(String(typed || "").trim());
    return u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname)) ? u.origin : null;
  } catch { return null; }
}

async function json(url, init) {
  const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...((init && init.headers) || {}) } });
  const body = await r.json().catch(() => ({}));
  return { status: r.status, ok: r.ok, body };
}

const BEFORE = "flowfoundry-before", AFTER = "flowfoundry-after", MEDIA = path.join(__dirname, "media");
const OF_THE_WINDOW = new Set(["state", "grants", "connecting", "talks", "shown", "counts", "around"]);
const PLACES = new Set(["notes", "agenda", "policies", "tracing", "watching", "memory", "menu"]);

class Talk {
  constructor(chat, thread = "") {
    this.chat = chat;
    this.key = crypto.randomUUID();
    this.thread = thread;
    this.title = "";
    this.at = Date.now();
    this.window = crypto.randomUUID();
    this.busy = false;
    this.run = "";
    this.standing = { change: "", command: "" };
    this.cards = new Map();
    this.orders = new Set();
    this.hand = null;
    this.shown = new Set();
    this.kept = [];
    this.unseen = false;
  }

  post(m) {
    const last = this.kept[this.kept.length - 1], n = { ...m, t: Date.now() };
    if (m.type === "delta" && last && last.type === "delta") last.text += m.text;
    else if (["doing", "full"].includes(m.type) && last && last.type === m.type && !m.at) this.kept[this.kept.length - 1] = n;
    else this.kept.push(n);
    this.at = n.t;
    if (this.chat.talk === this) this.chat.tell(m);
    else if (["card", "question", "needs", "idle"].includes(m.type)) this.unseen = true;
    if (["card", "answered", "mine", "going", "idle"].includes(m.type)) this.chat.sayTalks();
  }

  hands() {
    const root = this.chat.root().uri.fsPath, ours = this.chat.place().its;
    if (!this.hand || this.hand.root !== path.resolve(root)) this.hand = new Local(root, {
      shown: (full) => { const d = vscode.workspace.textDocuments.find((x) => x.isDirty && x.uri.fsPath === full); return d ? d.getText() : null; },
      save: (full, text) => this.chat.save(full, text),
      print: (t) => { this.chat.out = this.chat.out || vscode.window.createOutputChannel("FlowFoundry Coder"); this.chat.out.append(t); },
      change: (c) => this.change(c),
      command: (c) => this.command(c),
      bring: (c) => (ours ? Promise.resolve(true) : this.card({ icon: "folder", title: `Put ${c.path} into this folder`, summary: "A new file, from your Assets or just made for you. Nothing of yours is changed.", scopes: ["turn"] }).then((a) => a.answer === "yes")),
      keys: (c) => this.card({ icon: "key", title: `Read ${c.path}`, warn: "This file holds keys or passwords. What your Coder reads is sent to the model of your AI tier.", scopes: ["turn"] }).then((a) => a.answer === "yes"),
    });
    return this.hand;
  }

  card(c) {
    const id = crypto.randomUUID(), { see, ...shown } = c;
    this.post({ type: "card", id, ...shown, see: !!see });
    if (this.chat.talk === this) void vscode.commands.executeCommand("flowfoundry.chat.focus").then(undefined, () => {});
    return new Promise((ok) => this.cards.set(id, { ask: c.ask, see, ok: (answer, long) => {
      const said = { answer: answer === "yes" || answer === "no" ? answer : "", long: (c.scopes || []).includes(long) ? long : "turn" };
      this.cards.delete(id);
      this.post({ type: "answered", id, ...said });
      ok(said);
    } }));
  }

  withdraw() { for (const c of [...this.cards.values()]) c.ok(""); }

  async change(c) {
    const d = diff.change(c.before, c.after), alone = c.unsaved || setsGoing(c.path);
    if (this.standing.change === "no") return false;
    if (this.standing.change === "yes" && !alone) { this.post({ type: "count", plus: d.plus, minus: d.minus }); return true; }
    const key = crypto.randomUUID(), side = (scheme) => vscode.Uri.from({ scheme, path: `/${c.path}`, query: key });
    this.chat.texts.set(`${BEFORE}:${key}`, c.before);
    this.chat.texts.set(`${AFTER}:${key}`, c.after);
    const see = () => vscode.commands.executeCommand("vscode.diff", side(BEFORE), side(AFTER), `${path.posix.basename(c.path)}: your Coder's change`, { preview: true, preserveFocus: true });
    if (this.chat.talk === this) void see().then(undefined, () => {});
    const a = await this.card({ icon: c.isNew ? "write" : "edit", title: `${c.isNew ? "Make" : "Change"} ${c.path}`, plus: d.plus, minus: d.minus, diff: d.rows, see,
      warn: setsGoing(c.path) ? "Look at it twice: this file tells your editor or git what to run by itself." : c.unsaved ? "You have changes in this file you have not saved. Approving saves them with it." : "", scopes: alone ? ["turn"] : ["turn", "session"] });
    for (const g of vscode.window.tabGroups.all) for (const t of g.tabs) if (t.input instanceof vscode.TabInputTextDiff && t.input.original.scheme === BEFORE && t.input.original.query === key) void vscode.window.tabGroups.close(t, true).then(undefined, () => {});
    this.chat.texts.delete(`${BEFORE}:${key}`);
    this.chat.texts.delete(`${AFTER}:${key}`);
    if (a.long === "session" && a.answer) { this.standing.change = a.answer; this.chat.sayGrants(); }
    return a.answer === "yes";
  }

  async command(c) {
    const keys = c.command.split(/[\s'"`=;|&<>(){},]+/).some((w) => w && holdsKeys(w)), alone = c.risky || keys;
    if (this.standing.command === "no") return false;
    if (this.standing.command === "yes" && !alone) return true;
    const a = await this.card({ icon: "terminal", title: this.chat.place().its ? "Run a command in this project" : "Run a command on this computer", code: c.command, why: c.why, warn: c.risky ? `Look at it twice: ${c.risky}.` : keys ? "Look at it twice: it names a file that holds keys or passwords, and what it prints is sent to your Coder." : "", scopes: alone ? ["turn"] : ["turn", "session"] });
    if (a.long === "session" && a.answer) { this.standing.command = a.answer; this.chat.sayGrants(); }
    return a.answer === "yes";
  }

  async order(c, H, f) {
    if (f.editor_id !== this.window || this.orders.has(f.order_id)) return;
    this.orders.add(f.order_id);
    const tell = (b) => json(`${c.origin}/x/${c.slug}/orders/${f.order_id}`, { method: "POST", headers: H, body: JSON.stringify({ editor_id: this.window, ...b }) });
    const took = await tell({ taken: true });
    if (!took.ok || !took.body.ok) return;
    const alive = setInterval(() => void tell({ alive: true }).catch(() => {}), 20_000);
    let answer;
    try { answer = !this.chat.root() ? { error: "no folder is open in the editor any more" } : !vscode.workspace.isTrusted ? { error: "the person has not told their editor to trust this folder, so nothing in it is read or changed" } : await this.hands().order(f); } finally { clearInterval(alive); }
    await tell({ answer }).catch(() => {});
  }

  async asked(c, H, f) {
    if (f.scope_key === "file_lock") { this.post({ type: "elsewhere", title: `${String(f.summary || "A file opens with its password")}: its password is typed in FlowFoundry` }); return; }
    const a = await this.card({ ask: String(f.id), ...asksFor(f), scopes: (f.scopes || ["turn"]).filter((x) => ["turn", "session", "days", "always"].includes(x)) });
    if (!a.answer) return;
    const r = await json(`${c.origin}/x/${c.slug}/cards/${encodeURIComponent(f.thread_id)}`, { method: "POST", headers: H, body: JSON.stringify({ id: f.id, decision: a.answer === "no" ? "deny" : "approve", duration: a.long }) });
    if (!r.ok) this.post({ type: "note", icon: "warn", text: "That could not be answered from here. Open the conversation in FlowFoundry to answer it." });
    else if (a.long !== "turn") await this.chat.grants();
  }

  decided(f) { for (const k of [...this.cards.values()]) if (k.ask && k.ask === String(f.id)) k.ok(""); }

  async waiting() {
    const c = await this.chat.connection();
    if (!c || !this.thread || this.busy) return;
    const H = { Authorization: `Bearer ${c.token}` }, r = await json(`${c.origin}/x/${c.slug}/cards/${encodeURIComponent(this.thread)}`, { headers: H }).catch(() => ({ ok: false }));
    if (!r.ok || !r.body.card || this.busy) return;
    void this.follow(c, H, r.body.since);
    void this.asked(c, H, r.body.card).catch(() => {});
  }

  async stop() {
    const c = await this.chat.connection();
    if (!c || !this.run) return;
    if (this.hand) this.hand.stop();
    this.withdraw();
    await json(`${c.origin}/x/${c.slug}/stop/${encodeURIComponent(this.run)}`, { method: "POST", headers: { Authorization: `Bearer ${c.token}` } }).catch(() => {});
  }

  async open(at) {
    const c = await this.chat.connection();
    const origin = c ? c.origin : platform();
    const its = `agent=${encodeURIComponent(this.chat.coder || "coder")}${PLACES.has(at) ? `&open=${at}` : ""}`;
    await vscode.env.openExternal(vscode.Uri.parse(this.thread ? `${origin}/?thread=${encodeURIComponent(this.thread)}&${its}` : `${origin}/?${its}`));
  }

  async said() {
    const c = await this.chat.connection();
    if (!c || !this.thread || this.busy) return;
    const H = { Authorization: `Bearer ${c.token}` }, r = await json(`${c.origin}/x/${c.slug}/history/${encodeURIComponent(this.thread)}`, { headers: H }).catch(() => ({ ok: false }));
    if (!r.ok || !Array.isArray(r.body.messages) || this.busy) return;
    this.post({ type: "history", messages: r.body.messages.flatMap((m) => [...recorded([m]), ...(m.tool_call ? madeIn(m.tool_call) : []).map((at) => this.there(at)).filter(Boolean)]) });
    if (r.body.working) void this.follow(c, H, r.body.since);
  }

  async follow(c, H, since) {
    if (this.busy) return;
    this.busy = true;
    this.post({ type: "going" });
    try { await this.stream(c, H, since); } finally { this.busy = false; this.withdraw(); this.post({ type: "idle" }); }
  }

  async arrive(rel, most, step) {
    for (const until = Date.now() + most; Date.now() < until; await new Promise((ok) => setTimeout(ok, 2000))) {
      if (this.shown.has(rel)) return;
      const m = this.there(rel, step);
      if (m) { this.post(m); return; }
    }
  }

  there(rel, step) {
    const f = this.chat.root(), full = f ? path.resolve(f.uri.fsPath, rel) : "", kind = kindOf(rel);
    if (!f || !kind || this.shown.has(rel) || !full.startsWith(f.uri.fsPath + path.sep)) return null;
    try { if (!fs.statSync(full).size) return null; } catch { return null; }
    this.shown.add(rel);
    return { type: "made", step, path: rel, kind, src: this.chat.view ? String(this.chat.view.webview.asWebviewUri(f.uri.with({ path: vscode.Uri.file(full).path }))) : "" };
  }

  async rewind(id) {
    const c = await this.chat.connection();
    if (!c || !this.thread || this.busy) return null;
    const r = await json(`${c.origin}/x/${c.slug}/revert/${encodeURIComponent(this.thread)}`, { method: "POST", headers: { Authorization: `Bearer ${c.token}` }, body: JSON.stringify({ message_id: id }) }).catch((e) => ({ ok: false, body: { detail: e.message } }));
    if (!r.ok) { if (!(await this.chat.again(r.body))) this.post({ type: "note", icon: "warn", text: `That could not be reverted: ${String(r.body.detail || "try again in a moment")}` }); return null; }
    this.post({ type: "reverted", id });
    return r.body.question || {};
  }

  async revert(id) { await this.rewind(id); }

  async askAgain(id) { const q = await this.rewind(id); if (q && q.message) await this.send(q.message); }

  async send(text, more = {}) {
    text = text.trim();
    if (!text || this.busy) return;
    const c = await this.chat.connection();
    if (!c) { await this.chat.connect(); return; }
    if (!this.chat.place().open) return;
    this.title = this.title || text.slice(0, 80);
    const H = { Authorization: `Bearer ${c.token}` };
    const quotes = (Array.isArray(more.quotes) ? more.quotes : []).slice(0, 8), card = more.card && typeof more.card === "object" ? more.card : null;
    this.busy = true;
    this.post(card ? { type: "going", fresh: true } : { type: "mine", text, quotes: quotes.map(({ entry, kind, title }) => ({ entry, kind, title })) });
    try {
      if (!this.chat.coder) {
        const got = await this.chat.who(c, H);
        if (got === null) { if (await this.chat.connection()) this.post({ type: "note", icon: "warn", text: `${bare(c.origin)} is not answering just now. Try again in a moment.` }); return; }
        if (!got) { this.post({ type: "note", text: "FlowFoundry has no Coder for you." }); return; }
      }
      await this.chat.tellWhere(c, H);
      const sent = await json(`${c.origin}/x/${c.slug}/chat`, { method: "POST", headers: H, body: JSON.stringify({ message: text, agent_id: this.chat.coder, thread_id: this.thread || undefined, client_type: "code", ...(quotes.length ? { quotes } : {}), ...(card ? { question_answers: card } : {}), question_card: true, editor: this.chat.editor(this.window) }) });
      if (sent.status === 401) { await this.chat.ended(); return; }
      if (await this.chat.again(sent.body)) return;
      if (!sent.ok) { this.post({ type: "note", text: String(sent.body.detail || sent.body.error || "Your message was not taken. Try again in a moment.") }); return; }
      this.thread = sent.body.thread_id;
      if (this.chat.talk === this) await this.chat.context.workspaceState.update("flowfoundry.thread", this.thread);
      this.run = sent.body.run_id || "";
      await this.stream(c, H, sent.body.since);
    } catch (e) {
      this.post({ type: "note", text: `FlowFoundry could not be reached: ${e.message}` });
    } finally {
      this.busy = false;
      this.run = "";
      this.withdraw();
      this.post({ type: "idle" });
    }
  }

  async stream(c, H, since) {
    const read = follow((m) => this.post(m), (at, step) => void this.arrive(at, 20 * 60_000, step));
    let cursor = "", heard = Date.now(), missed = 0;
    while (Date.now() - heard < 240_000) {
      let moved = false;
      try {
        const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : since ? `?since=${since}` : "";
        const r = await fetch(`${c.origin}/x/${c.slug}/stream/${encodeURIComponent(this.thread)}${q}`, { headers: { ...H, Accept: "text/event-stream" } });
        if (r.status === 401) { await this.chat.ended(); return; }
        if (r.ok && r.body) {
          const reader = r.body.getReader(), dec = new TextDecoder();
          let buf = "";
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            heard = Date.now();
            buf += dec.decode(value, { stream: true });
            let i;
            while ((i = buf.indexOf("\n\n")) >= 0) {
              const data = buf.slice(0, i).split("\n").filter((l) => l.startsWith("data: ")).map((l) => l.slice(6)).join("\n");
              buf = buf.slice(i + 2);
              if (!data) continue;
              let f;
              try { f = JSON.parse(data); } catch { continue; }
              if (f.cursor) { cursor = f.cursor; moved = true; }
              if (f.type === "editor_order") { void this.order(c, H, f).catch((e) => this.post({ type: "note", text: `FlowFoundry could not be answered: ${e.message}` })); continue; }
              if (f.type === "editor_order_over") { if (f.editor_id === this.window) { this.withdraw(); } continue; }
              if (f.type === "approval_request") { void this.asked(c, H, f).catch(() => {}); continue; }
              if (f.type === "approval_decided") { this.decided(f); continue; }
              if (this.chat.talk === this) this.chat.hears(f);
              if (read(f)) { try { await reader.cancel(); } catch {  } return; }
            }
          }
        }
      } catch {  }
      missed = moved ? 1 : missed + 1;
      if (missed === 3) this.post({ type: "note", text: "FlowFoundry is not answering just now. Waiting for it…" });
      await new Promise((ok) => setTimeout(ok, 1000 * Math.min(missed, 5)));
    }
    this.post({ type: "note", text: "The Coder's answer could not be followed to its end. Open the conversation in FlowFoundry." });
  }
}

class Chat {
  constructor(context) {
    this.context = context;
    this.view = null;
    this.coder = "";
    this.kept = [];
    this.asking = 0;
    this.texts = new Map();
    this.file = null;
    this.rows = [];
    this.talk = new Talk(this, context.workspaceState.get("flowfoundry.thread") || "");
    this.talks = [this.talk];
    this.ear = new Ear(vscode.commands, (m) => { if (!this.view) return false; this.tell(m); return true; });
  }

  root() {
    const here = this.context.extension.extensionKind === vscode.ExtensionKind.Workspace || !vscode.env.remoteName;
    const f = (vscode.workspace.workspaceFolders || []).find((w) => ["file", "vscode-remote"].includes(w.uri.scheme));
    return here && f ? f : null;
  }

  place() {
    const f = this.root(), ours = remote.projectOf(this.context, f), at = this.address(), titled = /^# Where to (?:see|find) (.+)$/m.exec(at.words);
    return { open: !!f && vscode.workspace.isTrusted, why: !f ? "none" : vscode.workspace.isTrusted ? "" : "trust", name: titled ? titled[1] : ours ? ours.name : f ? f.name : "", its: !!at.address };
  }

  address() {
    const f = this.root();
    try { const words = f ? fs.readFileSync(path.join(f.uri.fsPath, "ADDRESS.md"), "utf8") : ""; return { words, address: addressIn(words) }; } catch { return { words: "", address: "" }; }
  }

  async pick() {
    const items = [{ label: "$(add) New project", description: "a name and a template: an app of yours, with its own address", does: "make" }, { label: "$(repo) Open a project", description: "one of yours on FlowFoundry", does: "project" }];
    const got = await vscode.window.showQuickPick(items, { title: this.place().name ? `Your Coder works on ${this.place().name}` : "What does your Coder work on?" });
    if (got) await this.begin(got.does);
  }

  async begin(what) {
    if (what === "trust") { await vscode.commands.executeCommand("workbench.trust.manage"); return; }
    if (E.FF_CODE_HOME === "1") { await vscode.commands.executeCommand(what === "make" ? "flowfoundry.new" : "flowfoundry.open"); return; }
    const c = await this.connection();
    if (!c) { await this.connect(); return; }
    await (what === "make" ? remote.make : remote.open)(this.context, c, { json, note: (text) => this.post({ type: "note", text }), again: (b) => this.again(b) });
  }

  site() { return siteOf(this.address().words); }

  mark() { const f = this.root(); return f ? crypto.createHash("sha256").update(`${E.FF_CODE_HOME === "1" ? "flowfoundry-code" : vscode.env.machineId}\0${f.uri.fsPath}`).digest("hex").slice(0, 32) : ""; }

  editor(window) {
    const f = this.root(), out = { mode: "local", site: this.site(), address: this.address().address, place: this.mark(), held: vscode.env.appName === "FlowFoundry Code" ? "code" : "vscode", id: window, folder: f.name, system: { win32: "windows", darwin: "macos" }[process.platform] || "linux", shell: path.basename(shellOf()), trusted: vscode.workspace.isTrusted };
    try { out.branch = (fs.readFileSync(path.join(f.uri.fsPath, ".git", "HEAD"), "utf8").match(/^ref: refs\/heads\/(.+)/) || [])[1] || ""; } catch {  }
    const at = this.front(f);
    if (at) {
      out.open = at.rel;
      if (at.text) out.selected = { from: at.from, to: at.to, text: at.text };
    }
    return out;
  }

  front(f) {
    const ed = this.file;
    if (!f || !ed || ed.document.isClosed || !["file", "vscode-remote"].includes(ed.document.uri.scheme)) return null;
    const rel = path.relative(f.uri.fsPath, ed.document.uri.fsPath).split(path.sep).join("/");
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
    const s = ed.selection, some = s && !s.isEmpty && !holdsKeys(rel);
    return { rel, ...(some ? { from: s.start.line + 1, to: s.end.line + 1, text: ed.document.getText(s).slice(0, 6000) } : {}) };
  }

  async save(full, text) {
    const uri = this.root().uri.with({ path: vscode.Uri.file(full).path }), edit = new vscode.WorkspaceEdit();
    const there = fs.existsSync(full);
    if (!there) { edit.createFile(uri, { ignoreIfExists: false }); edit.insert(uri, new vscode.Position(0, 0), text); } else {
      const d = await vscode.workspace.openTextDocument(uri);
      edit.replace(uri, new vscode.Range(0, 0, d.lineCount, 0), text);
    }
    if (!(await vscode.workspace.applyEdit(edit))) return false;
    return (await vscode.workspace.openTextDocument(uri)).save();
  }

  sayGrants() {
    const f = this.root(), at = f ? ` in ${f.name}` : "";
    const here = [["change", `Change files${at}`], ["command", `Run commands${at}`]].filter(([k]) => this.talk.standing[k]).map(([key, name]) => ({ key, name, effect: this.talk.standing[key] === "no" ? "deny" : "allow" }));
    this.post({ type: "grants", grants: { here, kept: this.kept } });
  }

  async grants(id, body) {
    const c = await this.connection();
    if (!c) { this.kept = []; this.sayGrants(); return; }
    const at = `${c.origin}/x/${c.slug}/grants`, H = { Authorization: `Bearer ${c.token}` };
    try {
      const r = await json(id ? `${at}/${encodeURIComponent(id)}` : at, { headers: H, ...(id ? { method: "POST", body: JSON.stringify(body) } : {}) });
      if (r.ok) this.kept = Array.isArray(r.body.grants) ? r.body.grants : [];
      else if (id && !(await this.again(r.body))) this.post({ type: "note", icon: "warn", text: "That permission could not be changed just now. Try again in a moment." });
    } catch {  }
    this.sayGrants();
  }

  async who(c, H) {
    const a = await json(`${c.origin}/x/${c.slug}/agents`, { headers: H });
    if (a.status === 401) { await this.ended(); return null; }
    if (!a.ok) return null;
    const list = Array.isArray(a.body) ? a.body : (a.body.agents || []);
    const one = list.find((x) => x.id === "coder") || list.find((x) => /coder/i.test(`${x.id} ${x.name}`));
    if (!one) return "";
    this.coder = one.id;
    this.post({ type: "about", about: { name: String(one.screen_name || one.name || "Coder"), role: String(one.title || "") } });
    return this.coder;
  }

  async hello() {
    const c = await this.connection();
    if (!c) return;
    const H = { Authorization: `Bearer ${c.token}` };
    try { if (await this.who(c, H)) { await this.goes(c, H); await this.grants(); } } catch {  }
  }

  async goes(c, H) {
    const r = await json(`${c.origin}/x/${c.slug}/model?agent_id=${encodeURIComponent(this.coder)}`, { headers: H });
    if (!r.ok) return null;
    this.post({ type: "about", about: { side: { provider: r.body.where === "device" ? "local" : "cloud", model: String(r.body.model || ""), device: String(r.body.device || ""), tier: String(r.body.tier || "") }, super: r.body.super === true } });
    return r.body;
  }

  async again(body) {
    if (!(body && body.detail && body.detail.code === "connect_again")) return false;
    await this.context.secrets.delete(KEY);
    this.kept = [];
    await this.say();
    return true;
  }

  async tellWhere(c, H) {
    const r = await this.goes(c, H);
    if (!r) return;
    const to = r.where === "device" ? `${r.model || "your own model"} on your own device${r.device ? ` (${r.device})` : ""}` : `${r.model ? `${r.model}, ` : ""}the cloud model of your AI tier`;
    const told = this.context.globalState.get("flowfoundry.told") || {};
    if (told[c.origin] === to) return;
    await this.context.globalState.update("flowfoundry.told", { ...told, [c.origin]: to });
    this.post({ type: "note", icon: "shield", text: `The files your Coder opens in this folder are sent, by way of ${bare(c.origin)}, to ${to}. It opens only what your question needs.` });
  }

  async connection() {
    const raw = await this.context.secrets.get(KEY);
    try { return raw ? JSON.parse(raw) : null; } catch { return null; }
  }

  post(m) { if (OF_THE_WINDOW.has(m.type)) this.tell(m); else this.talk.post(m); }

  tell(m) { if (this.view) this.view.webview.postMessage(m); }

  async show(talk) {
    this.talk = talk;
    talk.unseen = false;
    await this.context.workspaceState.update("flowfoundry.thread", talk.thread);
    this.tell({ type: "shown", talk: talk.key, kept: talk.kept });
    this.sayGrants();
    this.sayTalks();
    await this.say();
  }

  async fresh() {
    const empty = !this.talk.thread && !this.talk.busy && !this.talk.kept.length ? this.talk : new Talk(this);
    if (!this.talks.includes(empty)) this.talks = [...this.talks.filter((t) => t.busy || t.cards.size || t.unseen || t === this.talk).slice(-11), empty];
    await this.show(empty);
  }

  async go(thread) {
    let talk = this.talks.find((t) => t.thread === thread);
    if (!talk) { talk = new Talk(this, thread); this.talks.push(talk); await this.show(talk); await talk.said(); await talk.waiting(); } else await this.show(talk);
  }

  async list() {
    const c = await this.connection();
    if (!c || !this.place().open) { this.rows = []; this.sayTalks(); return; }
    const at = this.address().address, q = new URLSearchParams(at ? { address: at } : { place: this.mark() });
    const r = await json(`${c.origin}/x/${c.slug}/threads?${q}`, { headers: { Authorization: `Bearer ${c.token}` } }).catch(() => ({ ok: false, body: {} }));
    if (r.ok && Array.isArray(r.body.threads)) this.rows = r.body.threads;
    else if (!(await this.again(r.body))) this.tell({ type: "talks", failed: true, talks: [], waits: 0 });
    this.sayTalks();
  }

  async around(what, act, body) {
    const c = await this.connection();
    if (!c) return;
    const at = `${c.origin}/x/${c.slug}/around`, H = { Authorization: `Bearer ${c.token}` }, get = (p, init) => json(at + p, { headers: H, ...init }).catch(() => ({ ok: false, body: {} }));
    const words = (r) => { const d = r.body && (r.body.detail || r.body.error); return typeof d === "string" && d ? d : "That could not be done just now. Try again in a moment."; };
    if (act) {
      const r = await get(`/${what}/${act}`, { method: "POST", body: JSON.stringify(body) });
      if (!r.ok && (await this.again(r.body))) return;
      if (act === "seen") { void this.count(); return; }
      if (act === "one") { this.tell({ type: "around", what, ...(r.ok ? { one: r.body } : { said: words(r) }) }); void this.count(); return; }
      if (!r.ok) { this.tell({ type: "around", what, said: words(r) }); return; }
      if (what === "support" && act !== "open") { const t = await get("/support/one", { method: "POST", body: JSON.stringify({ id: body.id }) }); this.tell({ type: "around", what, ...(t.ok ? { one: t.body } : {}) }); return; }
    }
    const r = await get(`/${what}`);
    if (!r.ok && (await this.again(r.body))) return;
    const mine = this.address().address, ours = what === "sharing" && mine ? await json(`${c.origin}/x/${c.slug}/threads?${new URLSearchParams({ address: mine })}`, { headers: H }).catch(() => ({ ok: false })) : null;
    this.tell({ type: "around", what, ...(r.ok ? { data: { ...r.body, ...(ours && ours.ok && ours.body.project.kind === "app" ? { project: ours.body.project } : {}) } } : { said: words(r) }), opened: act === "open" });
    void this.count();
  }

  async count() {
    const c = await this.connection();
    if (!c || !this.view || !this.view.visible) return;
    const r = await json(`${c.origin}/x/${c.slug}/around`, { headers: { Authorization: `Bearer ${c.token}` } }).catch(() => ({ ok: false }));
    if (r.ok) this.tell({ type: "counts", ...r.body });
  }

  sayTalks() {
    const here = (id) => this.talks.find((t) => t.thread && t.thread === id), mine = this.talks.filter((t) => t.thread && !this.rows.some((r) => r.thread_id === t.thread)).map((t) => ({ thread_id: t.thread, title: t.title, at: new Date(t.at).toISOString(), held_in: "" }));
    const talks = [...mine, ...this.rows].map((r) => { const t = here(r.thread_id); return { id: r.thread_id, title: r.title || "New conversation", at: r.at, held: r.held_in || (vscode.env.appName === "FlowFoundry Code" ? "code" : "vscode"), here: t === this.talk, working: t ? t.busy : !!r.working, waits: !!t && t.cards.size > 0, unseen: !!t && t.unseen }; });
    this.tell({ type: "talks", talks, waits: this.talks.filter((t) => t !== this.talk && (t.cards.size || t.unseen)).length });
  }

  async say() {
    const c = await this.connection(), p = this.place(), at = p.open ? this.front(this.root()) : null;
    if (this.view) this.view.webview.options = panelMay(this.root());
    this.tell({ type: "state", connected: !!c, platform: c ? c.origin : platform(), asking: !!this.asking, open: p.open, why: p.why, name: p.name, its: p.its, desk: vscode.env.uiKind === vscode.UIKind.Desktop, hears: vscode.env.uiKind === vscode.UIKind.Web ? "panel" : this.ear.there ? "computer" : "", site: this.site(), front: at ? at.rel + (at.text ? `:${at.from}${at.to > at.from ? `-${at.to}` : ""}` : "") : "" });
  }

  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = panelMay(this.root());
    view.webview.html = page(view.webview);
    const card = (m) => this.talks.map((t) => t.cards.get(m.id)).find(Boolean);
    const does = { "voice-files": (m) => this.voiceFiles(String(m.id || "")), mic: (m) => this.ear.turn(!!m.on), voice: (m) => this.voiced(m), "voice-on": (m) => this.talks_aloud(!!m.on, !!m.again), send: (m) => this.talk.send(String(m.text || ""), m), revert: (m) => this.talk.revert(String(m.id || "")), again: (m) => this.talk.askAgain(String(m.id || "")), stop: () => this.talk.stop(), open: (m) => this.talk.open(String(m.at || "")),
      connect: () => this.connect(), change: () => this.choose(), pick: () => this.pick(), begin: (m) => this.begin(String(m.what || "")), new: () => this.fresh(), talks: () => this.list(), go: (m) => this.go(String(m.id || "")),
      site: () => { const at = this.site(); if (at) return vscode.env.openExternal(vscode.Uri.parse(at)); }, file: (m) => this.look(String(m.path || "")),
      around: (m) => this.around(String(m.what)), "around-do": (m) => this.around(String(m.what), String(m.act), m.body && typeof m.body === "object" ? m.body : {}), "around-open": async (m) => { const c = await this.connection(); if (c && /^\/open-code\//.test(m.at)) await vscode.env.openExternal(vscode.Uri.parse(c.origin + m.at)); },
      answer: (m) => { const k = card(m); if (k) k.ok(String(m.answer || ""), String(m.long || "")); }, see: (m) => { const k = card(m); if (k && k.see) return k.see(); },
      grants: () => this.grants(), "grant-here": (m) => { if (m.key in this.talk.standing) { this.talk.standing[m.key] = ""; this.sayGrants(); } }, "grant-long": (m) => this.grants(String(m.id), { duration: m.long === "always" ? "always" : "days" }), "grant-end": (m) => this.grants(String(m.id), { end: true }),
      ready: () => this.say().then(() => this.hello()).then(() => this.talk.said()).then(() => this.talk.waiting()).then(() => this.list()).then(() => this.count()) };
    clearInterval(this.counting);
    this.counting = setInterval(() => void this.count(), 30_000);
    view.onDidDispose(() => { clearInterval(this.counting); if (this.view === view) this.view = null; void this.ear.turn(false); });
    view.onDidChangeVisibility(() => void this.count());
    view.webview.onDidReceiveMessage((m) => { if (m && Object.hasOwn(does, m.type)) void Promise.resolve(does[m.type](m)).catch((e) => this.post({ type: "note", icon: "warn", text: e.message })); });
  }

  async voiced(m) {
    const c = await this.connection(), back = (b) => this.tell({ type: "voiced", id: String(m.id || ""), ...b });
    if (!c || !VOICE.has(m.what)) { back({ ok: false, status: 400, why: "This editor is not connected." }); return; }
    try {
      const r = await fetch(`${c.origin}/x/${c.slug}/voice/${m.what}`, { method: "POST", headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...(m.body && typeof m.body === "object" ? m.body : {}), agent_id: this.coder || "coder", thread_id: this.talk.thread || "" }) });
      if (r.status === 401) { back({ ok: false, status: 401, why: "This editor is not connected any more." }); await this.ended(); return; }
      const kind = r.headers.get("content-type") || "";
      if (r.ok && !kind.includes("json")) { back({ ok: true, status: r.status, kind, micro: r.headers.get("x-charged-micro") || "", model: r.headers.get("x-model") || "", bytes: new Uint8Array(await r.arrayBuffer()) }); return; }
      const said = await r.json().catch(() => ({}));
      back({ ok: r.ok, status: r.status, json: said, why: r.ok ? "" : typeof said.detail === "string" ? said.detail : String(said.error || "FlowFoundry did not take it. Try again in a moment.") });
      await this.again(said);
    } catch (e) { back({ ok: false, status: 502, why: `FlowFoundry could not be reached: ${e.message}` }); }
  }

  async voiceFiles(id) {
    const read = (n) => fs.promises.readFile(path.join(MEDIA, "voice", `${n}.gz`)).then((b) => new Uint8Array(b));
    try {
      const [model, worklet, runtime, wasm] = await Promise.all(["silero_vad_v5.onnx", "vad.worklet.bundle.min.js", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"].map(read));
      this.tell({ type: "voiced", id, ok: true, files: { model, worklet, runtime, wasm } });
    } catch (e) { this.tell({ type: "voiced", id, ok: false, why: `The voice's files are not here: ${e.message}` }); }
  }

  async talks_aloud(on, again) {
    this.aloud = on;
    const t = this.talk;
    if (on || !again || !t.thread) return;
    for (const until = Date.now() + 30_000; t.busy && Date.now() < until;) await new Promise((ok) => setTimeout(ok, 500));
    if (this.talk !== t || t.busy || this.aloud) return;
    t.kept = [];
    t.shown = new Set();
    this.tell({ type: "shown", talk: t.key, kept: [] });
    await t.said();
  }

  hears(f) {
    if (!this.aloud || !ALOUD.has(f.type)) return;
    if (f.type === "run_done" && ["paused", "held"].includes(String(f.status || ""))) return;
    this.tell({ type: "turn", kind: f.type, run: String(f.run_id || ""), text: String((f.type === "aside" ? f.text : f.content) || ""), verdict: ["deliver", "cancel", "changed"].includes(f.verdict) ? f.verdict : "", spoken: f.spoken === true, dropped: String(f.dropped || ""), again: String(f.interjection || ""), answering: f.answering === true });
  }

  async look(rel) {
    const f = this.root(), full = f ? path.resolve(f.uri.fsPath, rel) : "";
    if (f && full.startsWith(f.uri.fsPath + path.sep)) await vscode.commands.executeCommand("vscode.open", f.uri.with({ path: vscode.Uri.file(full).path }));
  }

  async connect() {
    const origin = platform(), mine = crypto.randomUUID(), over = (icon, text) => { if (this.asking === mine) this.asking = 0; if (text) this.post({ type: "note", icon, text }); return this.say(); };
    this.asking = mine;
    let asked;
    try {
      asked = await json(`${origin}/api/connect-codes`, { method: "POST", body: JSON.stringify({ label: vscode.env.appName === "Visual Studio Code" ? "VS Code" : "FlowFoundry Code" }) });
    } catch (e) { await over("warn", `${bare(origin)} could not be reached: ${e.message}. Check the address above, or change it.`); return; }
    if (!asked.ok) { await over("warn", `${bare(origin)} did not give a code (${asked.status}): ${String(asked.body.error || asked.body.detail || "try again in a moment, or change the address above if yours is another")}`); return; }
    const { code, poll, link, every = 2, lasts = 600 } = asked.body;
    this.post({ type: "connecting", code, link: `${origin}${link}` });
    void vscode.env.openExternal(vscode.Uri.parse(`${origin}${link}`));
    const until = Date.now() + lasts * 1000;
    while (Date.now() < until && this.asking === mine) {
      await new Promise((ok) => setTimeout(ok, every * 1000));
      let got;
      try { got = await json(`${origin}/api/connect-codes/take`, { method: "POST", body: JSON.stringify({ poll }) }); } catch { continue; }
      const st = got.body.state;
      if (st === "waiting") continue;
      if (st === "allowed" && got.body.token) {
        if (platform() !== origin) return;
        await this.context.secrets.store(KEY, JSON.stringify({ origin, slug: got.body.slug, token: got.body.token }));
        await over();
        void this.hello();
        return;
      }
      if (this.asking === mine) await over("denied", st === "declined" ? "Declined on FlowFoundry: nothing was given to this editor." : "The code was not allowed in time. Press Connect again.");
      return;
    }
    if (this.asking === mine) await over("wait", "The code was not allowed in time. Press Connect again.");
  }

  async choose() {
    const now = platform();
    const seen = (this.context.globalState.get("flowfoundry.platforms") || []).filter((o) => o && o !== now);
    const items = [{ label: bare(now), description: "now", origin: now },
      ...seen.map((o) => ({ label: bare(o), description: "used before", origin: o })),
      ...(now !== HOME && !seen.includes(HOME) ? [{ label: bare(HOME), origin: HOME }] : []),
      { label: "Another address…", origin: "" }];
    const pick = await vscode.window.showQuickPick(items, { title: "Your FlowFoundry address", placeHolder: "Which FlowFoundry does this editor talk to?" });
    if (!pick) return;
    let origin = pick.origin;
    if (!origin) {
      const typed = await vscode.window.showInputBox({ title: "Your FlowFoundry address", prompt: "The web address you sign in at", value: "https://",
        placeHolder: "https://your-platform.example", validateInput: (v) => (addressOf(v) ? null : "A web address starting https://, such as https://flowfoundry.ai") });
      origin = addressOf(typed);
      if (!origin) return;
    }
    if (origin === now) return;
    this.asking = 0;
    const c = await this.connection();
    if (c && c.origin !== origin) {
      await this.context.secrets.delete(KEY);
      this.coder = "";
      this.kept = [];
      this.rows = [];
      for (const t of this.talks) t.withdraw();
      this.talk = new Talk(this);
      this.talks = [this.talk];
      await this.show(this.talk);
      this.post({ type: "note", text: `This editor's connection to ${bare(c.origin)} is forgotten here. End it on its Signed-in devices page if you no longer need it.` });
    }
    await vscode.workspace.getConfiguration("flowfoundry").update("platform", origin, vscode.ConfigurationTarget.Global);
    await this.context.globalState.update("flowfoundry.platforms", [...new Set([origin, now, ...seen])].slice(0, 8));
    this.post({ type: "note", text: `This editor talks to ${bare(origin)} now. Press Connect.` });
    await this.say();
  }

  async ended() {
    await this.context.secrets.delete(KEY);
    this.coder = "";
    this.kept = [];
    this.sayGrants();
    this.post({ type: "note", text: "This editor no longer talks with your Coder (ended on your Signed-in devices page). Connect again to carry on." });
    await this.say();
  }
}

function stepWords(f) {
  let a = {};
  try { a = typeof f.arguments === "string" ? JSON.parse(f.arguments) : (f.arguments || {}); } catch { a = {}; }
  const one = (v) => String(v || "").split("\n")[0].trim().slice(0, 100), by = f.name === "read" && one(a.find) ? `Look for “${one(a.find)}”` : { read: "Read", edit: "Change", write: "Write" }[f.name];
  if (by && (one(a.path) || one(a.find))) return one(a.find) && f.name === "read" ? by : `${by} ${one(a.path) === "." ? "the folder" : one(a.path)}`;
  if (f.name === "terminal" && (one(a.command) || a.more || a.stop)) return a.stop ? "Stop the command" : a.more ? "Read on what it prints" : `Run ${one(a.command)}`;
  const words = String((a && typeof a.tool === "string" && a.tool) || f.name).replace(/[_-]+/g, " ").trim();
  if (a && (a.step === "list" || a.step === "options")) return `Looking up ${words}`;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const SEEN = { picture: /\.(png|jpe?g|webp|gif|avif|svg)$/i, film: /\.(mp4|webm|mov)$/i, sound: /\.(mp3|wav|ogg|m4a|flac)$/i };
const kindOf = (at) => Object.keys(SEEN).find((k) => SEEN[k].test(at)) || "";
function madeIn(f) {
  let r = {};
  try { r = typeof f.result === "string" ? JSON.parse(f.result) : f.result || {}; } catch { return []; }
  return r && typeof r === "object" ? [r.in_the_app, r.on_its_way_into_the_app, r.will_be_in_the_app, r.in_the_folder, r.brought].flat().filter((x) => typeof x === "string" && /^resources\/[^\0]+$/.test(x) && !x.includes("..")) : [];
}

function stepKind(f) {
  let a = {};
  try { a = typeof f.arguments === "string" ? JSON.parse(f.arguments) : (f.arguments || {}); } catch { a = {}; }
  const name = String((a && typeof a.tool === "string" && a.tool) || f.name);
  return name === "read" && a && a.find ? "find" : name;
}

function didNot(result) {
  try { const r = JSON.parse(String(result || "")); return !!r && typeof r === "object" && (!!r.error || !!r.not_done || r.ok === false || (r.exit_code !== undefined && String(r.exit_code) !== "0")); } catch { return false; }
}

function follow(say, made = () => {}) {
  let whole = "", closed = 0, last = "";
  const shown = new Set(), ev = (f) => (Number.isInteger(f.event_id) ? `ev-${f.event_id}` : "");
  const past = (id) => { if (whole.length > closed) { last = whole.slice(closed).trim(); closed = whole.length; say({ type: "pass", id }); } };
  const anew = () => { whole = ""; closed = 0; last = ""; };
  const reads = {
    run_started: (f) => { anew(); say({ type: "asked", id: ev(f) }); },
    activity: (f) => { if (f.text) say({ type: "doing", who: String(f.who || "model"), text: String(f.text), model: f.model && typeof f.model === "object" ? f.model : null }); },
    content: (f, words) => { if (words) { whole += words; say({ type: "delta", text: words }); } },
    content_snapshot: (f, words) => { if (!words) return; whole = words; const now = words.slice(closed).replace(/^\s+/, ""); if (now) say({ type: "full", text: now }); },
    pass: (f) => { if (!f.answering) past(ev(f)); },
    message_complete: (f, words) => { if (!words) return; if (words.trim() === last) say({ type: "pass", id: ev(f) }); else say({ type: "full", text: words, id: ev(f) }); },
    tool_call: (f) => { if (!f.name) return; past(""); say({ type: "step", id: String(f.id || ""), kind: stepKind(f), text: stepWords(f), args: pretty(f.arguments) }); },
    tool_result: (f) => { if (f.name) for (const at of madeIn(f)) made(at, String(f.id || "")); if (f.name) say({ type: "done", id: String(f.id || ""), bad: didNot(f.result), result: pretty(f.result) }); },
    brain: (f) => { if (f.brain) say({ type: "about", about: { how: String(f.brain_name || f.brain) } }); },
    model: (f) => { if (f.answered) say({ type: "about", about: { side: sideOf(f) } }); },
    stages: (f) => { if (Array.isArray(f.cards)) say({ type: "stages", cards: f.cards.map((c) => ({ id: `ev-${c.event_id}`, main: sideOf(c.main), second: sideOf(c.second), decision: sideOf(c.decision) })) }); },
    plan: (f) => { const items = planOf(f); if (items.length) say({ type: "plan", items }); },
    question: (f) => { const q = questionsOf(f.questions); if (q.length) say({ type: "question", id: String(f.id || ""), said: String(f.said || ""), questions: q }); },
    needs_you: (f) => say({ type: "needs", reason: String(f.reason || ""), steps: f.steps, detail: String(f.detail || ""), words: String(f.continue_text || "") }),
    stream_open: (f) => { const k = String(f.stream_id || ""); if (shown.has(k)) return; shown.add(k); say({ type: "elsewhere", title: titleOf(f) }); },
  };
  return (f) => {
    const t = String(f.type || "");
    if (Object.hasOwn(reads, t)) reads[t](f, typeof f.content === "string" ? f.content : "");
    if (t === "error" || t === "run_error") { say({ type: "note", icon: "warn", text: String(f.message || f.detail || f.error || "The Coder could not answer just now.") }); return true; }
    if (t === "run_done" && ["paused", "held"].includes(String(f.status || ""))) { anew(); return false; }
    return t === "run_done" || t === "done";
  };
}

const sideOf = (x) => (x && typeof x === "object" && (x.model || x.provider) ? Object.fromEntries(["provider", "model", "device", "served_by", "zone", "tier"].map((k) => [k, String(x[k] || "")])) : null);
const planOf = (f) => (Array.isArray(f.items) ? f.items : []).filter((x) => x && x.text).map((x) => ({ num: String(x.num || ""), text: String(x.text), status: String(x.status || "pending"), parent: String(x.parent || ""), hint: String(x.hint || "") }));
const questionsOf = (q) => (Array.isArray(q) ? q : []).filter((x) => x && x.question).map((x) => ({ question: String(x.question), explainer: String(x.explainer || ""), options: (Array.isArray(x.options) ? x.options : []).map(String), multiple: x.multiple === true }));
function titleOf(f) { const p = (f.ui && f.ui.payload) || {}; return String(p.title || p.name || p.repository || (Array.isArray(p.files) && p.files[0] && p.files[0].name) || "Your Coder put something in the conversation"); }

function recorded(messages) {
  const out = [];
  for (const m of messages) {
    const at = m.at || undefined, id = String(m.id || ""), side = sideOf(m.model), how = m.brain ? String(m.brain.name || m.brain.brain || "") : "", worn = { side, how, old: true, at };
    if (m.tool_call) {
      const f = { id: m.tool_call.id, name: m.tool_call.name, arguments: m.tool_call.args };
      out.push({ type: "step", id: String(f.id || id), kind: stepKind(f), text: stepWords(f), args: pretty(f.arguments) }, { type: "done", id: String(f.id || id), bad: didNot(m.tool_call.result), result: pretty(m.tool_call.result) });
    } else if (m.approval_card) {
      const k = m.approval_card;
      if (k.decided) out.push({ ...asksFor(k), ...worn, type: "card", id, scopes: ["turn"] }, { type: "answered", id, answer: k.decided === "approved" ? "yes" : "no", long: String(k.chosenDuration || "turn") });
    } else if (m.question_card) {
      const q = questionsOf(m.question_card.questions);
      if (q.length) out.push({ ...worn, type: "question", id: String(m.question_card.id || ""), questions: q, state: String(m.question_card.state || "closed"), answers: m.question_card.answers });
    } else if (m.role === "user" && m.content && !m.answers_card) out.push({ type: "mine", id, text: String(m.content), at: at || Date.now(), starts: m.starts_turn === true, quotes: m.quotes });
    else if (m.role === "assistant" && typeof m.content === "string" && m.content && !m.people_note) out.push({ type: "full", id, text: m.content, at: at || Date.now(), side, how, stage: m.stage ? { second: sideOf(m.stage.second), decision: sideOf(m.stage.decision) } : undefined });
  }
  return out;
}

function asksFor(f) {
  const on = f.args && typeof f.args === "object" ? f.args : {};
  return { title: "This action requires your approval", summary: String(f.summary || ""), does: String(f.tool_summary || ""), code: Object.keys(on).length ? JSON.stringify(on, null, 2).slice(0, 4000) : "", more: String(f.tool_description || ""), ...(f.scope_key === "plan_cancel" ? { no: "Keep the step" } : {}) };
}

function pretty(v) {
  let x = v;
  if (typeof v === "string") { try { x = JSON.parse(v); } catch { return v.slice(0, 6000); } }
  return x === undefined || x === null ? "" : (typeof x === "string" ? x : JSON.stringify(x, null, 2)).slice(0, 6000);
}

const VOICE = new Set(["listen", "speak", "spoken-over", "interrupted"]), ALOUD = new Set(["run_started", "content", "content_snapshot", "message_complete", "pass", "run_done"]);
const panelMay = (f) => ({ enableScripts: true, localResourceRoots: [vscode.Uri.file(MEDIA), ...(f ? [vscode.Uri.joinPath(f.uri, "resources")] : [])] });

function page(webview) {
  const nonce = crypto.randomBytes(16).toString("hex"), said = { source: webview.cspSource, nonce, media: String(webview.asWebviewUri(vscode.Uri.file(MEDIA))) };
  return fs.readFileSync(path.join(MEDIA, "panel.html"), "utf8").replace(/\{\{(\w+)\}\}/g, (_, k) => said[k]);
}

function addressed(does) {
  const f = (vscode.workspace.workspaceFolders || [])[0];
  if (!f) return [];
  const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(f, "ADDRESS.md"));
  return [w, w.onDidCreate(does), w.onDidChange(does), w.onDidDelete(does)];
}

function activate(context) {
  const chat = new Chat(context);
  setTimeout(() => void once(context).catch(() => {}), 1500);
  let soon = null;
  const front = (ed) => { if (ed) chat.file = ed; clearTimeout(soon); soon = setTimeout(() => void chat.say(), 200); };
  const side = (scheme) => ({ provideTextDocumentContent: (uri) => chat.texts.get(`${scheme}:${uri.query}`) ?? "" });
  chat.file = vscode.window.activeTextEditor || null;
  if (vscode.env.uiKind === vscode.UIKind.Desktop) void chat.ear.look().then((there) => { if (there) void chat.say(); });
  context.subscriptions.push(
    chat.ear.register(), { dispose: () => void chat.ear.turn(false) },
    vscode.window.onDidChangeActiveTextEditor(front),
    vscode.window.onDidChangeTextEditorSelection((e) => front(e.textEditor)),
    vscode.workspace.onDidChangeWorkspaceFolders(() => void chat.say().then(() => chat.list())),
    vscode.workspace.onDidGrantWorkspaceTrust(() => void chat.say().then(() => chat.list())),
    ...addressed(() => void chat.say()),
    vscode.workspace.registerTextDocumentContentProvider(BEFORE, side(BEFORE)),
    vscode.workspace.registerTextDocumentContentProvider(AFTER, side(AFTER)),
    { dispose: () => { for (const t of chat.talks) if (t.hand) t.hand.stop(); } },
    vscode.window.registerWebviewViewProvider("flowfoundry.chat", chat, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand("flowfoundry.connect", () => chat.connect()),
    vscode.commands.registerCommand("flowfoundry.newConversation", () => chat.fresh()),
    vscode.commands.registerCommand("flowfoundry.openInPlatform", () => chat.talk.open()),
    vscode.commands.registerCommand("flowfoundry.forget", () => chat.ended()),
    vscode.commands.registerCommand("flowfoundry.choosePlatform", () => chat.choose()),
    vscode.commands.registerCommand("flowfoundry.newProject", () => chat.begin("make")),
    vscode.commands.registerCommand("flowfoundry.openProject", () => chat.begin("project")),
  );
}

async function once(context) {
  if (context.globalState.get("flowfoundry.shown")) return;
  await vscode.commands.executeCommand("flowfoundry.chat.focus");
  await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
  setTimeout(() => void context.globalState.update("flowfoundry.shown", true), 75_000).unref();
}

function deactivate() {}

module.exports = { activate, deactivate, follow, recorded, platform, addressOf, addressIn, siteOf, madeIn, Talk };
