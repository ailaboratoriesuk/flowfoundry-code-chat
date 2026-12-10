"use strict";
const vscode = require("vscode");
const crypto = require("node:crypto"), fs = require("node:fs"), path = require("node:path");
const { Local, holdsKeys, setsGoing, shellOf } = require("./local.js");
const remote = require("./remote.js"), diff = require("./diff.js");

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
const PLACES = new Set(["notes", "agenda", "policies", "tracing", "watching", "memory", "menu"]);

class Chat {
  constructor(context) {
    this.context = context;
    this.view = null;
    this.thread = context.globalState.get("flowfoundry.thread") || "";
    this.coder = "";
    this.busy = false;
    this.window = crypto.randomUUID();
    this.run = "";
    this.standing = { change: "", command: "" };
    this.kept = [];
    this.cards = new Map();
    this.asking = 0;
    this.orders = new Set();
    this.texts = new Map();
    this.file = null;
    this.hand = null;
  }

  root() {
    const here = this.context.extension.extensionKind === vscode.ExtensionKind.Workspace || !vscode.env.remoteName;
    const f = (vscode.workspace.workspaceFolders || []).find((w) => ["file", "vscode-remote"].includes(w.uri.scheme));
    return here && f ? f : null;
  }

  place() {
    const f = this.root(), can = !!f && vscode.workspace.isTrusted, chosen = this.context.workspaceState.get("flowfoundry.mode");
    const mode = can && chosen !== "remote" ? "local" : "remote";
    const ours = remote.projectOf(this.context, f);
    return { mode, name: mode === "local" ? (ours ? ours.name : f.name) : "Your FlowFoundry", word: mode === "remote" || ours ? "Remote" : E.FF_PLATFORM_URL || E.FF_EDITOR_BACK ? "This project" : "Local" };
  }

  async pick() {
    const f = this.root(), ours = remote.projectOf(this.context, f), items = [];
    if (f) items.push({ label: `$(folder-opened) ${ours ? "Remote" : E.FF_PLATFORM_URL || E.FF_EDITOR_BACK ? "This project" : "Local"}: ${ours ? ours.name : f.name}`, description: vscode.workspace.isTrusted ? "the folder open in this window" : "not trusted yet: the Coder reads nothing here", what: "local" });
    items.push({ label: "$(cloud) Remote: your FlowFoundry", description: "new apps, and all you ask in your FlowFoundry chat", what: "remote" },
      { label: "$(repo) Remote: one of your projects…", description: "opened in a window of its own", what: "project" });
    const got = await vscode.window.showQuickPick(items, { title: "Where does your Coder work?", placeHolder: f ? "" : "Open a folder to have it work on this computer" });
    if (!got) return;
    if (got.what === "project") {
      const c = await this.connection();
      if (!c) { await this.connect(); return; }
      await remote.open(this.context, c, { json, note: (text) => this.post({ type: "note", text }), again: (b) => this.again(b) });
      return;
    }
    if (got.what === "local" && !vscode.workspace.isTrusted) { await vscode.commands.executeCommand("workbench.trust.manage"); return; }
    await this.context.workspaceState.update("flowfoundry.mode", got.what);
    await this.say();
  }

  editor() {
    const f = this.root(), out = { mode: "local", id: this.window, folder: f.name, system: { win32: "windows", darwin: "macos" }[process.platform] || "linux", shell: path.basename(shellOf()), trusted: vscode.workspace.isTrusted };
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

  hands() {
    const root = this.root().uri.fsPath;
    if (!this.hand || this.hand.root !== path.resolve(root)) this.hand = new Local(root, {
      shown: (full) => { const d = vscode.workspace.textDocuments.find((x) => x.isDirty && x.uri.fsPath === full); return d ? d.getText() : null; },
      save: (full, text) => this.save(full, text),
      print: (t) => { this.out = this.out || vscode.window.createOutputChannel("FlowFoundry Coder"); this.out.append(t); },
      change: (c) => this.change(c),
      command: (c) => this.command(c),
      keys: (c) => this.card({ icon: "key", title: `Read ${c.path}`, warn: "This file holds keys or passwords. What your Coder reads is sent to the model of your AI tier.", scopes: ["turn"] }).then((a) => a.answer === "yes"),
    });
    return this.hand;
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

  card(c) {
    const id = crypto.randomUUID(), { see, ...shown } = c;
    this.post({ type: "card", id, ...shown, see: !!see });
    void vscode.commands.executeCommand("flowfoundry.chat.focus").then(undefined, () => {});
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
    this.texts.set(`${BEFORE}:${key}`, c.before);
    this.texts.set(`${AFTER}:${key}`, c.after);
    const see = () => vscode.commands.executeCommand("vscode.diff", side(BEFORE), side(AFTER), `${path.posix.basename(c.path)}: your Coder's change`, { preview: true, preserveFocus: true });
    void see().then(undefined, () => {});
    const a = await this.card({ icon: c.isNew ? "write" : "edit", title: `${c.isNew ? "Make" : "Change"} ${c.path}`, plus: d.plus, minus: d.minus, diff: d.rows, see,
      warn: setsGoing(c.path) ? "Look at it twice: this file tells your editor or git what to run by itself." : c.unsaved ? "You have changes in this file you have not saved. Approving saves them with it." : "", scopes: alone ? ["turn"] : ["turn", "session"] });
    for (const g of vscode.window.tabGroups.all) for (const t of g.tabs) if (t.input instanceof vscode.TabInputTextDiff && t.input.original.scheme === BEFORE && t.input.original.query === key) void vscode.window.tabGroups.close(t, true).then(undefined, () => {});
    this.texts.delete(`${BEFORE}:${key}`);
    this.texts.delete(`${AFTER}:${key}`);
    if (a.long === "session" && a.answer) { this.standing.change = a.answer; this.sayGrants(); }
    return a.answer === "yes";
  }

  async command(c) {
    const keys = c.command.split(/[\s'"`=;|&<>(){},]+/).some((w) => w && holdsKeys(w)), alone = c.risky || keys;
    if (this.standing.command === "no") return false;
    if (this.standing.command === "yes" && !alone) return true;
    const a = await this.card({ icon: "terminal", title: "Run a command on this computer", code: c.command, why: c.why, warn: c.risky ? `Look at it twice: ${c.risky}.` : keys ? "Look at it twice: it names a file that holds keys or passwords, and what it prints is sent to your Coder." : "", scopes: alone ? ["turn"] : ["turn", "session"] });
    if (a.long === "session" && a.answer) { this.standing.command = a.answer; this.sayGrants(); }
    return a.answer === "yes";
  }

  sayGrants() {
    const f = this.root(), at = f ? ` in ${f.name}` : "";
    const here = [["change", `Change files${at}`], ["command", `Run commands${at}`]].filter(([k]) => this.standing[k]).map(([key, name]) => ({ key, name, effect: this.standing[key] === "no" ? "deny" : "allow" }));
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

  async order(c, H, f) {
    if (f.editor_id !== this.window || this.orders.has(f.order_id)) return;
    this.orders.add(f.order_id);
    const tell = (b) => json(`${c.origin}/x/${c.slug}/orders/${f.order_id}`, { method: "POST", headers: H, body: JSON.stringify({ editor_id: this.window, ...b }) });
    const took = await tell({ taken: true });
    if (!took.ok || !took.body.ok) return;
    const alive = setInterval(() => void tell({ alive: true }).catch(() => {}), 20_000);
    let answer;
    try { answer = !this.root() ? { error: "no folder is open in the editor any more" } : !vscode.workspace.isTrusted ? { error: "the person has not told their editor to trust this folder, so nothing in it is read or changed" } : await this.hands().order(f); } finally { clearInterval(alive); }
    await tell({ answer }).catch(() => {});
  }

  async asked(c, H, f) {
    if (f.scope_key === "file_lock") { this.post({ type: "elsewhere", title: `${String(f.summary || "A file opens with its password")}: its password is typed in FlowFoundry` }); return; }
    const a = await this.card({ ask: String(f.id), ...asksFor(f), scopes: (f.scopes || ["turn"]).filter((x) => ["turn", "session", "days", "always"].includes(x)) });
    if (!a.answer) return;
    const r = await json(`${c.origin}/x/${c.slug}/cards/${encodeURIComponent(f.thread_id)}`, { method: "POST", headers: H, body: JSON.stringify({ id: f.id, decision: a.answer === "no" ? "deny" : "approve", duration: a.long }) });
    if (!r.ok) this.post({ type: "note", icon: "warn", text: "That could not be answered from here. Open the conversation in FlowFoundry to answer it." });
    else if (a.long !== "turn") await this.grants();
  }

  decided(f) { for (const k of [...this.cards.values()]) if (k.ask && k.ask === String(f.id)) k.ok(""); }

  async waiting() {
    const c = await this.connection();
    if (!c || !this.thread || this.busy) return;
    const H = { Authorization: `Bearer ${c.token}` }, r = await json(`${c.origin}/x/${c.slug}/cards/${encodeURIComponent(this.thread)}`, { headers: H }).catch(() => ({ ok: false }));
    if (!r.ok || !r.body.card || this.busy) return;
    this.busy = true;
    this.post({ type: "going" });
    void this.asked(c, H, r.body.card).catch(() => {});
    try { await this.stream(c, H, r.body.since); } finally { this.busy = false; this.withdraw(); this.post({ type: "idle" }); }
  }

  async stop() {
    const c = await this.connection();
    if (!c || !this.run) return;
    if (this.hand) this.hand.stop();
    this.withdraw();
    await json(`${c.origin}/x/${c.slug}/stop/${encodeURIComponent(this.run)}`, { method: "POST", headers: { Authorization: `Bearer ${c.token}` } }).catch(() => {});
  }

  async again(body) {
    if (!(body && body.detail && body.detail.code === "connect_again")) return false;
    await this.context.secrets.delete(KEY);
    this.kept = [];
    this.post({ type: "note", text: "Working on your own folders and projects is new, and your platform asks you to allow it. Press Connect." });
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

  post(m) { if (this.view) this.view.webview.postMessage(m); }

  async say() {
    const c = await this.connection();
    const p = this.place(), at = p.mode === "local" ? this.front(this.root()) : null;
    this.post({ type: "state", connected: !!c, platform: c ? c.origin : platform(), asking: !!this.asking, where: `${p.word}: ${p.name}`, name: p.name, local: p.mode === "local", front: at ? at.rel + (at.text ? `:${at.from}${at.to > at.from ? `-${at.to}` : ""}` : "") : "" });
  }

  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.file(MEDIA)] };
    view.webview.html = page(view.webview);
    const does = { send: (m) => this.send(String(m.text || ""), m), revert: (m) => this.revert(String(m.id || "")), again: (m) => this.askAgain(String(m.id || "")), connect: () => this.connect(), new: () => this.fresh(), open: (m) => this.open(String(m.at || "")), change: () => this.choose(), pick: () => this.pick(), stop: () => this.stop(),
      answer: (m) => { const k = this.cards.get(m.id); if (k) k.ok(String(m.answer || ""), String(m.long || "")); }, see: (m) => { const k = this.cards.get(m.id); if (k && k.see) return k.see(); },
      grants: () => this.grants(), "grant-here": (m) => { if (m.key in this.standing) { this.standing[m.key] = ""; this.sayGrants(); } }, "grant-long": (m) => this.grants(String(m.id), { duration: m.long === "always" ? "always" : "days" }), "grant-end": (m) => this.grants(String(m.id), { end: true }),
      ready: () => this.say().then(() => this.hello()).then(() => this.said()).then(() => this.waiting()) };
    view.webview.onDidReceiveMessage((m) => { if (m && Object.hasOwn(does, m.type)) void Promise.resolve(does[m.type](m)).catch((e) => this.post({ type: "note", icon: "warn", text: e.message })); });
  }

  async connect() {
    const origin = platform(), mine = crypto.randomUUID(), over = (icon, text) => { if (this.asking === mine) this.asking = 0; if (text) this.post({ type: "note", icon, text }); return this.say(); };
    this.asking = mine;
    let asked;
    try {
      asked = await json(`${origin}/api/connect-codes`, { method: "POST", body: JSON.stringify({ label: vscode.env.appName === "Visual Studio Code" ? "VS Code" : "FlowFoundry Code" }) });
    } catch (e) { await over("warn", `${bare(origin)} could not be reached: ${e.message}. Check it is your platform, or change it above.`); return; }
    if (!asked.ok) { await over("warn", `${bare(origin)} did not give a code (${asked.status}): ${String(asked.body.error || asked.body.detail || "try again in a moment, or change the platform above if yours is another")}`); return; }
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
      if (this.asking === mine) await over("denied", st === "declined" ? "Declined on your platform: nothing was given to this editor." : "The code was not allowed in time. Press Connect again.");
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
    const pick = await vscode.window.showQuickPick(items, { title: "Your FlowFoundry platform", placeHolder: "Which platform does this editor talk to?" });
    if (!pick) return;
    let origin = pick.origin;
    if (!origin) {
      const typed = await vscode.window.showInputBox({ title: "Your FlowFoundry platform", prompt: "Its web address, the one you sign in at", value: "https://",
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
      this.thread = "";
      await this.context.globalState.update("flowfoundry.thread", "");
      this.post({ type: "cleared" });
      this.kept = [];
      this.sayGrants();
      this.post({ type: "note", text: `This editor's connection to ${bare(c.origin)} is forgotten here. End it on that platform's Signed-in devices page if you no longer need it.` });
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

  async fresh() {
    this.withdraw();
    if (this.hand) this.hand.stop();
    this.standing = { change: "", command: "" };
    this.sayGrants();
    this.thread = "";
    await this.context.globalState.update("flowfoundry.thread", "");
    this.post({ type: "cleared" });
    await this.say();
  }

  async open(at) {
    const c = await this.connection();
    const origin = c ? c.origin : platform();
    const its = `agent=${encodeURIComponent(this.coder || "coder")}${PLACES.has(at) ? `&open=${at}` : ""}`;
    await vscode.env.openExternal(vscode.Uri.parse(this.thread ? `${origin}/?thread=${encodeURIComponent(this.thread)}&${its}` : `${origin}/?${its}`));
  }

  async said() {
    const c = await this.connection();
    if (!c || !this.thread || this.busy) return;
    const r = await json(`${c.origin}/x/${c.slug}/history/${encodeURIComponent(this.thread)}`, { headers: { Authorization: `Bearer ${c.token}` } }).catch(() => ({ ok: false }));
    if (r.ok && Array.isArray(r.body.messages) && !this.busy) this.post({ type: "history", messages: recorded(r.body.messages) });
  }

  async rewind(id) {
    const c = await this.connection();
    if (!c || !this.thread || this.busy) return null;
    const r = await json(`${c.origin}/x/${c.slug}/revert/${encodeURIComponent(this.thread)}`, { method: "POST", headers: { Authorization: `Bearer ${c.token}` }, body: JSON.stringify({ message_id: id }) }).catch((e) => ({ ok: false, body: { detail: e.message } }));
    if (!r.ok) { if (!(await this.again(r.body))) this.post({ type: "note", icon: "warn", text: `That could not be reverted: ${String(r.body.detail || "try again in a moment")}` }); return null; }
    this.post({ type: "reverted", id });
    return r.body.question || {};
  }

  async revert(id) { await this.rewind(id); }

  async askAgain(id) { const q = await this.rewind(id); if (q && q.message) await this.send(q.message); }

  async send(text, more = {}) {
    text = text.trim();
    if (!text || this.busy) return;
    const c = await this.connection();
    if (!c) { await this.connect(); return; }
    const H = { Authorization: `Bearer ${c.token}` };
    const quotes = (Array.isArray(more.quotes) ? more.quotes : []).slice(0, 8), card = more.card && typeof more.card === "object" ? more.card : null;
    this.busy = true;
    this.post(card ? { type: "going", fresh: true } : { type: "mine", text, quotes: quotes.map(({ entry, kind, title }) => ({ entry, kind, title })) });
    try {
      if (!this.coder) {
        const got = await this.who(c, H);
        if (got === null) { if (await this.connection()) this.post({ type: "note", icon: "warn", text: `${bare(c.origin)} is not answering just now. Try again in a moment.` }); return; }
        if (!got) { this.post({ type: "note", text: "Your platform has no Coder for you." }); return; }
      }
      const here = this.place().mode === "local";
      if (here) await this.tellWhere(c, H);
      const sent = await json(`${c.origin}/x/${c.slug}/chat`, { method: "POST", headers: H, body: JSON.stringify({ message: text, agent_id: this.coder, thread_id: this.thread || undefined, client_type: "code", ...(quotes.length ? { quotes } : {}), ...(card ? { question_answers: card } : {}), ...(here ? { editor: this.editor() } : { question_card: true }) }) });
      if (sent.status === 401) { await this.ended(); return; }
      if (await this.again(sent.body)) return;
      if (!sent.ok) { this.post({ type: "note", text: String(sent.body.detail || sent.body.error || "Your message was not taken. Try again in a moment.") }); return; }
      this.thread = sent.body.thread_id;
      await this.context.globalState.update("flowfoundry.thread", this.thread);
      this.run = sent.body.run_id || "";
      await this.stream(c, H, sent.body.since);
    } catch (e) {
      this.post({ type: "note", text: `Your platform could not be reached: ${e.message}` });
    } finally {
      this.busy = false;
      this.run = "";
      this.withdraw();
      this.post({ type: "idle" });
    }
  }

  async stream(c, H, since) {
    const read = follow((m) => this.post(m));
    let cursor = "", heard = Date.now(), missed = 0;
    while (Date.now() - heard < 240_000) {
      let moved = false;
      try {
        const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : since ? `?since=${since}` : "";
        const r = await fetch(`${c.origin}/x/${c.slug}/stream/${encodeURIComponent(this.thread)}${q}`, { headers: { ...H, Accept: "text/event-stream" } });
        if (r.status === 401) { await this.ended(); return; }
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
              if (f.type === "editor_order") { void this.order(c, H, f).catch((e) => this.post({ type: "note", text: `Your platform could not be answered: ${e.message}` })); continue; }
              if (f.type === "editor_order_over") { if (f.editor_id === this.window) { this.withdraw(); } continue; }
              if (f.type === "approval_request") { void this.asked(c, H, f).catch(() => {}); continue; }
              if (f.type === "approval_decided") { this.decided(f); continue; }
              if (read(f)) { try { await reader.cancel(); } catch {  } return; }
            }
          }
        }
      } catch {  }
      missed = moved ? 1 : missed + 1;
      if (missed === 3) this.post({ type: "note", text: "Your platform is not answering just now. Waiting for it…" });
      await new Promise((ok) => setTimeout(ok, 1000 * Math.min(missed, 5)));
    }
    this.post({ type: "note", text: "The Coder's answer could not be followed to its end. Open the conversation in FlowFoundry." });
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

function stepKind(f) {
  let a = {};
  try { a = typeof f.arguments === "string" ? JSON.parse(f.arguments) : (f.arguments || {}); } catch { a = {}; }
  const name = String((a && typeof a.tool === "string" && a.tool) || f.name);
  return name === "read" && a && a.find ? "find" : name;
}

function didNot(result) {
  try { const r = JSON.parse(String(result || "")); return !!r && typeof r === "object" && (!!r.error || !!r.not_done || r.ok === false || (r.exit_code !== undefined && String(r.exit_code) !== "0")); } catch { return false; }
}

function follow(say) {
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
    tool_result: (f) => { if (f.name) say({ type: "done", id: String(f.id || ""), bad: didNot(f.result), result: pretty(f.result) }); },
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

function page(webview) {
  const nonce = crypto.randomBytes(16).toString("hex"), said = { source: webview.cspSource, nonce, media: String(webview.asWebviewUri(vscode.Uri.file(MEDIA))) };
  return fs.readFileSync(path.join(MEDIA, "panel.html"), "utf8").replace(/\{\{(\w+)\}\}/g, (_, k) => said[k]);
}

function activate(context) {
  const chat = new Chat(context);
  setTimeout(() => void once(context).catch(() => {}), 1500);
  let soon = null;
  const front = (ed) => { if (ed) chat.file = ed; clearTimeout(soon); soon = setTimeout(() => void chat.say(), 200); };
  const side = (scheme) => ({ provideTextDocumentContent: (uri) => chat.texts.get(`${scheme}:${uri.query}`) ?? "" });
  chat.file = vscode.window.activeTextEditor || null;
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(front),
    vscode.window.onDidChangeTextEditorSelection((e) => front(e.textEditor)),
    vscode.workspace.onDidChangeWorkspaceFolders(() => void chat.say()),
    vscode.workspace.onDidGrantWorkspaceTrust(() => void chat.say()),
    vscode.workspace.registerTextDocumentContentProvider(BEFORE, side(BEFORE)),
    vscode.workspace.registerTextDocumentContentProvider(AFTER, side(AFTER)),
    { dispose: () => { if (chat.hand) chat.hand.stop(); } },
    vscode.window.registerWebviewViewProvider("flowfoundry.chat", chat, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand("flowfoundry.connect", () => chat.connect()),
    vscode.commands.registerCommand("flowfoundry.newConversation", () => chat.fresh()),
    vscode.commands.registerCommand("flowfoundry.openInPlatform", () => chat.open()),
    vscode.commands.registerCommand("flowfoundry.forget", () => chat.ended()),
    vscode.commands.registerCommand("flowfoundry.choosePlatform", () => chat.choose()),
    vscode.commands.registerCommand("flowfoundry.where", () => chat.pick()),
  );
}

async function once(context) {
  if (context.globalState.get("flowfoundry.shown")) return;
  await vscode.commands.executeCommand("flowfoundry.chat.focus");
  await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
  setTimeout(() => void context.globalState.update("flowfoundry.shown", true), 75_000).unref();
}

function deactivate() {}

module.exports = { activate, deactivate, follow, recorded, platform, addressOf };
