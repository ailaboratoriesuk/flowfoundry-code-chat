"use strict";
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), { execFile } = require("node:child_process");

const PLACES = "flowfoundry.remotes", SSH = "ms-vscode-remote.remote-ssh", US = "AILaboratories.flowfoundry-code-chat";
const KINDS = { app: ["$(window)", "app"], mcpa: ["$(plug)", "MCPA"], repository: ["$(repo)", "repository"] };
const PUBLIC = /^(ssh-ed25519|ecdsa-sha2-nistp(?:256|384|521)|ssh-rsa|sk-ssh-ed25519@openssh\.com|sk-ecdsa-sha2-nistp256@openssh\.com) [A-Za-z0-9+/]{40,1400}={0,3}$/;

function projectOf(context, folder) {
  const at = /^ssh-remote\+(.+)$/.exec((folder && folder.uri.authority) || "");
  return at ? (context.globalState.get(PLACES) || {})[decodeURIComponent(at[1])] || null : null;
}

function publicKey(home = os.homedir()) {
  for (const n of ["id_ed25519", "id_ecdsa", "id_rsa", "id_ed25519_sk", "id_ecdsa_sk"]) {
    try { const k = fs.readFileSync(path.join(home, ".ssh", `${n}.pub`), "utf8").trim().split(/\s+/).slice(0, 2).join(" "); if (PUBLIC.test(k) && fs.existsSync(path.join(home, ".ssh", n))) return k; } catch {  }
  }
  return "";
}

function makeKey(home = os.homedir()) {
  const dir = path.join(home, ".ssh"), at = path.join(dir, "id_ed25519");
  if (fs.existsSync(at)) return Promise.reject(new Error(`${at} is there, with no public key beside it`));
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return new Promise((ok, no) => execFile("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", at], { windowsHide: true }, (e, _o, said) => (e ? no(new Error(said.trim() || e.message)) : ok(publicKey(home)))));
}

const hostPort = (at) => { const m = /^(?:[a-z]+:\/\/)?([A-Za-z0-9][A-Za-z0-9.-]*):(\d{1,5})\/?$/.exec(String(at || "")); return m ? { host: m[1], port: Number(m[2]) } : null; };

function words(r) { let b = r.body || {}; try { if (typeof b.error === "string") b = { ...b, ...JSON.parse(b.error) }; } catch {  } return String((b.detail && b.detail.message) || (typeof b.detail === "string" && b.detail) || b.error || "try again in a moment"); }

async function make(context, c, its) {
  const vscode = require("vscode"), { json, note, again } = its, H = { Authorization: `Bearer ${c.token}` }, at = `${c.origin}/x/${c.slug}/projects`;
  const name = ((await vscode.window.showInputBox({ title: "New project", prompt: "Its name. You find it on FlowFoundry under Custom apps.", placeHolder: "My shop", validateInput: (v) => (v.trim().length > 80 ? "80 letters at the most" : "") })) || "").trim();
  if (!name) return;
  const shut = new vscode.CancellationTokenSource();
  const from = vscode.window.showQuickPick((async () => {
    const r = await json(`${at}/templates`, { headers: H }).catch((e) => ({ ok: false, body: { error: e.message } }));
    if (!r.ok) { if (!(await again(r.body))) note(`The templates could not be read: ${words(r)}`); shut.cancel(); return []; }
    const head = (label) => ({ label, kind: vscode.QuickPickItemKind.Separator }), one = (t) => ({ label: t.name, description: t.for, key: t.key }), kinds = [...new Set(r.body.templates.map((t) => t.kind))];
    return kinds.flatMap((k, i) => [head(k), ...r.body.templates.filter((t) => t.kind === k).map(one), ...(i === 0 && r.body.sets.length ? [head("Pages and backend, wired together"), ...r.body.sets.map(one)] : [])]);
  })(), { title: `New project: ${name}`, placeHolder: "What is it made from?", matchOnDescription: true, ignoreFocusOut: true }, shut.token);
  const t = await from;
  if (!t || !t.key) return;
  const r = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Making ${name}…` }, () => json(`${at}/new`, { method: "POST", headers: H, body: JSON.stringify({ name, made: t.key }) }));
  if (!r.ok) { if (!(await again(r.body))) note(`${name} was not made: ${words(r)}`); return; }
  await enter(context, c, its, r.body);
}

async function open(context, c, its) {
  const { json, note, again } = its;
  const vscode = require("vscode");
  const H = { Authorization: `Bearer ${c.token}` }, at = `${c.origin}/x/${c.slug}/projects`;
  const shut = new vscode.CancellationTokenSource();
  const got = vscode.window.showQuickPick((async () => {
    const r = await json(at, { headers: H }).catch(() => ({ ok: false, body: {} }));
    if (!r.ok) {
      let said = r.body;
      try { if (typeof said.error === "string") said = JSON.parse(said.error); } catch {  }
      if (!(await again(said))) note("Your projects could not be read just now. Try again in a moment.");
      shut.cancel();
      return [];
    }
    if ((r.body.silent || []).length) note(`Your ${r.body.silent.join(" and ")} could not be read just now, so they are not in the list.`);
    return (r.body.projects || []).sort((x, y) => Object.keys(KINDS).indexOf(x.kind) - Object.keys(KINDS).indexOf(y.kind) || x.name.localeCompare(y.name))
      .map((p) => ({ label: `${(KINDS[p.kind] || ["$(repo)"])[0]} ${p.name}`, description: [(KINDS[p.kind] || ["", p.kind])[1], p.device].filter(Boolean).join(", on "), p }));
  })(), { title: "Your projects on FlowFoundry", placeHolder: "Which one do you open?", matchOnDescription: true }, shut.token);
  const p = ((await got) || {}).p;
  if (p) await enter(context, c, its, p);
}

async function enter(context, c, { json, note, again }, p) {
  const vscode = require("vscode"), H = { Authorization: `Bearer ${c.token}` }, at = `${c.origin}/x/${c.slug}/projects`;
  if (vscode.env.uiKind === vscode.UIKind.Web && p.kind !== "repository") { await vscode.env.openExternal(vscode.Uri.parse(`${c.origin}/open-code/${p.kind === "mcpa" ? "mcpa/" : ""}${encodeURIComponent(p.id)}`)); return; }
  let key = "";
  if (p.kind !== "repository") {
    if (vscode.env.remoteName) {
      const a = await vscode.window.showInformationMessage(`${p.name} opens by SSH from VS Code on your own computer. This window is on another computer: open a window on your own computer and choose it there, or see its page.`, "Open its page");
      if (a) await vscode.env.openExternal(vscode.Uri.parse(`${c.origin}/${p.kind === "app" ? "app-catalog" : "tools-catalog"}/custom/${encodeURIComponent(p.id)}`));
      return;
    }
    key = publicKey();
    if (!key) {
      const a = await vscode.window.showInformationMessage("This computer has no SSH key yet. Make one? It stays here, and only its public half is given to your project.", { modal: true }, "Make one");
      if (!a) return;
      try { key = await makeKey(); } catch (e) { note(`A key could not be made: ${e.message}`); return; }
    }
    if (!vscode.extensions.getExtension(SSH)) {
      const a = await vscode.window.showInformationMessage("VS Code opens another computer with Microsoft's extension Remote - SSH. Install it?", { modal: true }, "Install");
      if (!a) return;
      await vscode.commands.executeCommand("workbench.extensions.installExtension", SSH);
    }
  }
  const done = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Opening ${p.name}…`, cancellable: true }, async (say, off) => {
    for (const until = Date.now() + 600_000; Date.now() < until && !off.isCancellationRequested;) {
      const r = await json(`${at}/open`, { method: "POST", headers: H, body: JSON.stringify({ kind: p.kind, id: p.id, key }) });
      if (!r.ok) { if (!(await again(r.body))) note(`${p.name} could not be opened: ${String((r.body.detail && r.body.detail.message) || r.body.detail || r.body.error || "try again in a moment")}`); return null; }
      if (!r.body.wait) return r.body;
      say.report({ message: r.body.wait });
      await new Promise((ok) => setTimeout(ok, 4000));
    }
    return null;
  });
  if (!done) return;
  if (done.url) { await vscode.env.openExternal(vscode.Uri.parse(done.url)); note(`${p.name} is opened in your FlowFoundry Code, in your browser.`); return; }
  const where = hostPort(done.ssh);
  if (!where) { note(`${p.name} has no address for VS Code just now. Try again in a moment.`); return; }
  const host = `root@${where.host}:${where.port}`;
  await context.globalState.update(PLACES, { ...(context.globalState.get(PLACES) || {}), [host]: { kind: p.kind, id: p.id, name: p.name } });
  const ssh = vscode.workspace.getConfiguration("remote.SSH"), mine = ssh.get("defaultExtensions") || [];
  if (!mine.some((x) => String(x).toLowerCase() === US.toLowerCase())) await ssh.update("defaultExtensions", [...mine, US], vscode.ConfigurationTarget.Global).then(undefined, () => {});
  await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.parse(`vscode-remote://ssh-remote+${encodeURIComponent(host)}${done.folder || "/app"}`), { forceNewWindow: true });
}

module.exports = { projectOf, open, make, publicKey, makeKey, hostPort, PLACES };
