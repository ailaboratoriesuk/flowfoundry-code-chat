"use strict";
(() => {
  const vs = acquireVsCodeApi(), $ = (id) => document.getElementById(id), tell = (type, more) => vs.postMessage({ type, ...more });
  const log = $("log"), input = $("in"), go = $("go");
  let connected = false, going = false, debug = false, live = null, steps = null, grants = { here: [], kept: [] }, about = { name: "Coder", role: "", side: null, how: "", super: false };
  const rows = new Map(), cards = new Map();

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function icon(name, size = 16) {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: size, height: size, "aria-hidden": "true" })) s.setAttribute(k, v);
    for (const [tag, at] of ICONS[name] || ICONS.tool) { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); s.appendChild(e); }
    return s;
  }
  function press(name, tip, does, size) { const b = el("button", "icon"); b.type = "button"; b.appendChild(icon(name, size)); named(b, tip); b.onclick = does; return b; }
  function named(e, tip) { e.dataset.tip = tip; e.setAttribute("aria-label", tip); return e; }
  const down = () => { log.scrollTop = log.scrollHeight; };
  function grow(does) { const at = log.scrollHeight - log.scrollTop - log.clientHeight < 60; document.body.classList.remove("empty"); does(); if (at) down(); }

  const tip = $("tip"); let soon = 0;
  function show(e) {
    clearTimeout(soon);
    soon = setTimeout(() => {
      if (!e.isConnected || !e.dataset.tip) return;
      tip.textContent = e.dataset.tip; tip.hidden = false;
      const r = e.getBoundingClientRect(), t = tip.getBoundingClientRect();
      tip.style.left = `${Math.max(6, Math.min(innerWidth - t.width - 6, r.left + r.width / 2 - t.width / 2))}px`;
      tip.style.top = `${r.top > t.height + 10 ? r.top - t.height - 6 : r.bottom + 6}px`;
    }, 350);
  }
  function hide() { clearTimeout(soon); tip.hidden = true; }
  document.addEventListener("mouseover", (ev) => { const e = ev.target.closest && ev.target.closest("[data-tip]"); if (e) show(e); else hide(); });
  document.addEventListener("focusin", (ev) => { const e = ev.target.closest("[data-tip]"); if (e && e.matches(":focus-visible")) show(e); });
  for (const w of ["mousedown", "focusout", "scroll", "keydown"]) document.addEventListener(w, hide, true);

  function inline(to, text) {
    const re = /(`+)([\s\S]+?)\1|\*\*([\s\S]+?)\*\*|__([^_]+?)__|\*([^*\s][^*]*?)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;
    let at = 0, m;
    while ((m = re.exec(text))) {
      to.append(text.slice(at, m.index)); at = m.index + m[0].length;
      if (m[2] !== undefined) to.append(el("code", "", m[2].trim()));
      else if (m[3] !== undefined || m[4] !== undefined) { const b = el("strong"); inline(b, m[3] ?? m[4]); to.append(b); } else if (m[5] !== undefined) { const i = el("em"); inline(i, m[5]); to.append(i); } else { const a = el("a", "", m[6] ?? m[8]); a.href = m[7] ?? m[8]; to.append(a); }
    }
    to.append(text.slice(at));
  }
  function written(text) {
    const out = document.createDocumentFragment(), ls = text.replace(/\r/g, "").split("\n"); let i = 0;
    const list = (depth) => {
      const first = /^(\s*)([-*+]|\d+[.)])\s+/.exec(ls[i]), box = el(/\d/.test(first[2]) ? "ol" : "ul"); let li = null;
      if (box.tagName === "OL") box.start = parseInt(first[2], 10);
      while (i < ls.length) {
        const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(ls[i]);
        if (m && m[1].length > first[1].length + 1 && li && depth < 4) { li.append(list(depth + 1)); continue; }
        if (m && m[1].length < first[1].length) break;
        if (m) { li = el("li"); inline(li, m[3]); box.append(li); i++; } else if (ls[i].trim() && /^\s{2,}/.test(ls[i]) && li) { li.append(" "); inline(li, ls[i].trim()); i++; } else if (!ls[i].trim() && /^\s*([-*+]|\d+[.)])\s+/.test(ls[i + 1] || "")) i++;
        else break;
      }
      return box;
    };
    while (i < ls.length) {
      const l = ls[i]; let m;
      if (!l.trim()) { i++; continue; }
      if ((m = /^\s*(```+|~~~+)\s*(\S*)/.exec(l))) {
        const body = []; i++;
        while (i < ls.length && !ls[i].trim().startsWith(m[1])) body.push(ls[i++]);
        i++;
        const b = el("div", "block"), p = el("pre"), c = el("code", "", body.join("\n")); p.append(c);
        const k = press("copy", "Copy", () => { void navigator.clipboard.writeText(c.textContent); k.replaceChildren(icon("check", 14)); named(k, "Copied"); setTimeout(() => { k.replaceChildren(icon("copy", 14)); named(k, "Copy"); }, 1500); }, 14);
        b.append(p, k); out.append(b); continue;
      }
      if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) { const h = el(`h${Math.min(4, m[1].length)}`); inline(h, m[2]); out.append(h); i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.append(el("hr")); i++; continue; }
      if (/^\s*>/.test(l)) { const q = []; while (i < ls.length && /^\s*>/.test(ls[i])) q.push(ls[i++].replace(/^\s*>\s?/, "")); const b = el("blockquote"); b.append(written(q.join("\n"))); out.append(b); continue; }
      if (/\|/.test(l) && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(ls[i + 1] || "")) {
        const cells = (x) => x.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|")), t = el("table"), row = (x, tag) => { const r = el("tr"); for (const c of cells(x)) { const d = el(tag); inline(d, c); r.append(d); } return r; };
        t.append(row(l, "th")); i += 2;
        while (i < ls.length && /\|/.test(ls[i])) t.append(row(ls[i++], "td"));
        out.append(t); continue;
      }
      if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) { out.append(list(0)); continue; }
      const p = [l]; i++;
      while (i < ls.length && ls[i].trim() && !/^\s*(```|~~~|#{1,6}\s|>|([-*+]|\d+[.)])\s)/.test(ls[i])) p.push(ls[i++]);
      const e = el("p"); p.forEach((x, n) => { if (n) e.append(el("br")); inline(e, x); }); out.append(e);
    }
    return out;
  }

  const all = []; let count = 0, turn = 0, last = null, plan = null;
  const two = (n) => String(n).padStart(2, "0");
  const when = (at) => { const d = new Date(at); return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} ${two(d.getHours())}.${two(d.getMinutes())}`; };
  const made = (x) => `Content was generated${x.model ? ` with ${x.model}` : ""} using ${x.provider === "local" ? "local" : "cloud"} AI model${x.provider === "local" ? (x.device ? ` running in ${x.device} device` : "") : x.served_by ? ` hosted by ${x.served_by}${x.zone ? ` in ${x.zone}` : ""}` : ""}`;
  function where(x, words) { const l = el("span", "lane"); l.append(icon(x.provider === "local" ? "device" : "cloud", 11)); return named(l, words); }
  function head(side, how) {
    const out = [el("b", "", about.name.toUpperCase())];
    if (about.role) out.push(el("span", "role", `(${about.role})`));
    if (side && side.provider) { out.push(where(side, made(side))); if (side.model) out.push(named(el("span", "model", side.model), made(side))); }
    if (how) { const h = el("span", "how", how); h.append(icon("brain", 10)); out.push(h); }
    return out;
  }
  function tagged(m) {
    if (!m.tagged) return;
    m.tagged.replaceChildren(...head(m.side, m.how));
    for (const [k, words, mark] of [["second", "Cerebellum", "second"], ["decision", "Decision Model", "shield"]]) {
      const x = m.stage && m.stage[k]; if (!x) continue;
      const h = el("span", "how", words); h.append(icon(mark, 10)); m.tagged.append(where(x, `${words}${x.model ? `: ${x.model}` : ""}${x.provider === "local" ? `, your own model${x.device ? ` on ${x.device}` : ""}` : `${x.served_by ? `, provider ${x.served_by}` : ""}, in the cloud`}`), h);
    }
  }
  function entry(who, kind, body, more) {
    const m = { id: `p-${++count}`, ids: new Set(), who, kind, text: "", title: "", at: Date.now(), side: about.side, how: about.how, turn, ...more };
    m.el = el("div", who === "person" ? "yours" : "said"); m.el.tabIndex = -1; m.foot = el("div", "foot");
    if (who === "coder") { m.tagged = el("div", "tag"); tagged(m); m.el.append(m.tagged); }
    m.el.append(body, m.foot); m.body = body; all.push(m); log.append(m.el); foot(m); return m;
  }
  function known(m, id) { if (!m || !id) return; m.id = id; m.ids.add(id); }
  const byId = (id) => all.find((m) => m.id === id || m.ids.has(id));
  function goTo(m) { if (!m || !m.el.isConnected) return; m.el.scrollIntoView({ behavior: "smooth", block: "center" }); m.el.classList.add("marked"); setTimeout(() => m.el.classList.remove("marked"), 2200); }

  const asked = () => { for (let i = all.length - 1; i >= 0; i--) if (all[i].who === "person" && all[i].starts) return all[i]; return null; };
  const answer = () => { const q = asked(); for (let i = all.length - 1; i >= 0 && all[i] !== q; i--) if (all[i].who === "coder" && all[i].kind === "words") return all[i]; return null; };
  function foot(m) {
    const acts = el("span", "acts"), q = asked(), can = !going && q && q.ids.size;
    if (can && m === q) acts.append(press("again", "Revert the conversation to before this message. Your files stay as they are", () => tell("revert", { id: q.id }), 13));
    if (can && m === answer()) acts.append(press("redo", "Answer this again", () => tell("again", { id: q.id }), 13));
    acts.append(press("quote", "Quote", () => quote(m), 13));
    if (m.kind === "words") { const k = press("copy", "Copy", () => { void navigator.clipboard.writeText(m.text); k.replaceChildren(icon("check", 13)); named(k, "Copied"); setTimeout(() => { k.replaceChildren(icon("copy", 13)); named(k, "Copy"); }, 1500); }, 13); acts.append(k); }
    m.foot.replaceChildren(el("span", "when", m.kind === "words" ? when(m.at) : ""), acts);
  }
  const feet = () => all.forEach(foot);

  let quotes = [];
  const titleOf = (m) => m.title || m.text.replace(/[`*#|]/g, "").replace(/\s+/g, " ").trim().slice(0, 60) || "a message";
  function chip(m, title, gone) {
    const c = el("span", "chip"), b = el("button"); b.type = "button"; b.append(icon(m && m.kind === "card" ? "tool" : "message", 12), el("span", "", title)); b.onclick = () => goTo(m); c.append(b);
    if (gone) c.append(press("close", `Stop quoting ${title}`, gone, 12));
    return c;
  }
  function quote(m) { if (!quotes.includes(m) && quotes.length < 8) quotes.push(m); drawQuotes(); input.focus(); }
  function drawQuotes() { const box = $("quotes"); box.hidden = !quotes.length; box.replaceChildren(icon("quote", 12), ...quotes.map((m) => chip(m, titleOf(m), () => { quotes = quotes.filter((x) => x !== m); drawQuotes(); }))); }
  const sentQuotes = () => quotes.map((m) => ({ entry: m.id, kind: m.kind === "card" ? "tool" : "words", who: m.who === "person" ? "the person" : about.name, at: when(m.at), title: titleOf(m), words: m.text.slice(0, 4000) }));

  function shown(m) {
    const refs = [], text = m.text.replace(/\[\[voice:[^\]]*\]\]\s*/gi, "").replace(/\[\[ref:([A-Za-z0-9_.:-]{1,160})\]\]/g, (_, id) => { const r = byId(id); if (r && !refs.includes(r)) refs.push(r); return ""; }).trimEnd(), out = written(text);
    if (refs.length) { const r = el("div", "refs"); r.append(el("small", "", "Refers to"), ...refs.map((x) => chip(x, titleOf(x)))); out.append(r); }
    return out;
  }
  function write(m) { if (m.due) return; m.due = requestAnimationFrame(() => { m.due = 0; grow(() => m.body.replaceChildren(shown(m))); }); }
  function settle(m) { if (m.due) { cancelAnimationFrame(m.due); m.due = 0; } m.body.replaceChildren(shown(m)); }
  function gone(m) { m.el.remove(); const i = all.indexOf(m); if (i >= 0) all.splice(i, 1); quotes = quotes.filter((x) => x !== m); }
  function closeLive() { if (!live) return; if (live.text.trim()) { settle(live); last = live; } else gone(live); live = null; }
  function says(m) {
    if (!live) { live = entry("coder", "words", el("div", "words"), m.at ? { at: m.at, side: m.side, how: m.how, stage: m.stage, turn: -1 } : {}); if (!m.at) does("writing", "Writing the answer", main); }
    live.text = m.type === "full" ? m.text : live.text + m.text; known(live, m.id);
    if (m.at) closeLive(); else write(live);
  }
  function mine(m) {
    closeLive(); steps = null; plan = null; last = null; turn += 1;
    const b = el("div", "mine"), q = (m.quotes || []).map((x) => ({ x, to: byId(x.entry) }));
    if (q.length) { const r = el("div", "refs"); r.append(...q.map(({ x, to }) => chip(to || { kind: x.kind === "words" ? "words" : "card", el: r }, x.title))); b.append(r); }
    b.append(el("div", "", m.text));
    const e = entry("person", "words", b, { text: m.text, starts: m.starts !== false, ...(m.at ? { at: m.at } : {}) }); known(e, m.id);
    if (!m.at) begun();
  }
  const DOES = { model: "brain", writing: "brain", executive: "agenda", knowledge: "find", file: "file", tool: "tool", judge: "policies", "evidence judge": "policies", policy: "shield", "keep going": "again", planner: "notes", "verification planner": "notes",
    "plan supervisor": "notes", foreman: "notes", image: "picture", video: "film", audio: "tune", speech: "voice" }, LEAST = 1100;
  const now = $("now"); let doing = null, next = [], put = 0, pump = 0, main = null, since = 0;
  function does(who, text, model) {
    if (who === "model" && model) main = model;
    next = [...next, { who, text, model }].slice(-3);
    if (!pump) (function turns() { pump = setTimeout(() => { pump = 0; const d = next.shift(); if (d && going) { doing = d; put = since = Date.now(); drawNow(); } if (next.length) turns(); }, Math.max(0, LEAST - (Date.now() - put))); })();
  }
  function rest() { clearTimeout(pump); pump = 0; next = []; doing = null; put = 0; since = Date.now(); }
  function drawNow() {
    if (!going || cards.size) { now.hidden = true; return; }
    const side = doing && doing.model, own = !side || side.lane === "main", t = el("div", "tag"), w = el("div", "words doing"), dots = el("span", "dots"), secs = el("small");
    t.append(...head(own ? side || about.side : null, about.how));
    if (!own) t.append(where(side, `${side.label}${side.model ? `: ${side.model}` : ""}`), el("span", "how", side.label));
    dots.append(el("i"), el("i"), el("i")); dots.setAttribute("aria-hidden", "true"); secs.setAttribute("aria-hidden", "true");
    w.append(icon((doing && DOES[doing.who]) || "skill", 15), el("span", "", doing ? doing.text : "Getting started"), dots, secs);
    const draw = () => { now.replaceChildren(t, w); now.hidden = false; clock(); };
    if (document.body.classList.contains("empty")) draw(); else grow(draw);
  }
  function clock() { const n = Math.floor((Date.now() - since) / 1000), at = now.querySelector("small"); if (at) at.textContent = n >= 3 ? `${n}s` : ""; }
  setInterval(() => { if (!now.hidden) clock(); }, 1000);

  const line = (name, text) => { const n = el("div", "note"); n.append(icon(name, 14), el("span", "", text)); return n; };

  const KIND = { read: "file", edit: "edit", write: "write", terminal: "terminal", web_search: "web", skills_catalog: "skill", find: "find" };
  const QUIET = new Set(["skills_catalog", "plan", "finish", "permissions", "ask_question"]);
  function step(m, over) {
    let r = rows.get(m.id);
    if (!r) {
      if (over) return;
      closeLive();
      if (!steps || !steps.isConnected || steps !== log.lastElementChild) { steps = el("div", "steps"); log.append(steps); }
      const e = el("div", "step going"), what = el("span", "what"), cut = m.text.indexOf(" "), mark = icon("loader", 13), open = icon("right", 13), more = el("div", "more"); mark.classList.add("mark"); open.classList.add("opens");
      what.append(el("b", "", cut > 0 ? m.text.slice(0, cut) : m.text), cut > 0 ? m.text.slice(cut) : ""); named(what, m.text);
      e.append(icon(KIND[m.kind] || "tool", 14), what, open, mark);
      more.append(el("small", "", "Request"), el("pre", "", m.args || "{}"), el("small", "", "Response"), el("pre", "", "…")); more.hidden = true;
      r = { e, more, quiet: QUIET.has(m.kind), all: steps }; e.hidden = r.quiet && !debug;
      const flip = () => { if (!debug) return; more.hidden = !more.hidden; e.setAttribute("aria-expanded", String(!more.hidden)); };
      e.onclick = flip; e.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); flip(); } }; pressable(r);
      steps.append(e, more); rows.set(m.id, r); every.add(r);
    } else if (over) {
      r.e.classList.remove("going"); r.e.classList.add(m.bad ? "failed" : "done");
      const k = icon(m.bad ? "close" : "check", 13); k.classList.add("mark"); r.e.lastElementChild.replaceWith(k);
      r.more.lastElementChild.textContent = m.result || "(nothing)";
    }
  }
  const every = new Set();
  function pressable(r) { if (debug) { r.e.tabIndex = 0; r.e.setAttribute("role", "button"); r.e.setAttribute("aria-expanded", String(!r.more.hidden)); } else { r.e.removeAttribute("tabindex"); r.e.removeAttribute("role"); r.e.removeAttribute("aria-expanded"); } }
  function debugging(on) { debug = on; document.body.classList.toggle("debug", on); for (const r of every) { r.e.hidden = r.quiet && !on; if (!on) r.more.hidden = true; pressable(r); } }
  function counted(m) { const r = [...rows.values()].reverse().find((x) => x.e.classList.contains("going")); if (r) r.e.insertBefore(numbers(m), r.e.lastElementChild); }
  function numbers(m) { const n = el("span", "end"); n.append(el("span", "plus", `+${m.plus}`), el("span", "minus", `−${m.minus}`)); return n; }

  const LONG = { turn: "once", session: "this session", days: "7 days", always: "permanent" };
  function frame(name, title, more) { closeLive(); steps = null; const c = el("div", "card"), h = el("header"), b = el("section"), f = el("footer"); h.append(icon(name, 16), el("span", "", title)); c.append(h, b, f); return { m: entry("coder", "card", c, { title, ...more }), c, head: h, body: b, foot: f }; }
  function card(m) {
    let k; grow(() => { k = frame(m.icon || "alert", m.title, m.old ? { side: m.side, how: m.how, turn: -1 } : {}); });
    const { c, head: top, body, foot: keys } = k;
    k.m.text = [m.title, m.plus !== undefined ? `+${m.plus} −${m.minus}` : "", m.summary, m.does, m.code, (m.diff || []).map(([t, , x]) => `${t === "~" ? "@" : t}${x}`).join("\n"), m.why].filter(Boolean).join("\n");
    if (m.plus !== undefined) { const n = numbers(m); if (m.see) n.append(press("sides", "Open side by side", () => tell("see", { id: m.id }), 14)); top.append(n); }
    if (m.summary) body.append(el("p", "", m.summary));
    if (m.does) { body.append(el("div", "label", "This tool performs the following action:"), el("p", "", m.does)); }
    if (m.diff) { const d = el("div", "diff"); for (const [t, n, x] of m.diff) { const r = el("div", { "+": "in", "-": "out", "~": "gap" }[t] || ""); r.append(el("i", "", n || ""), `${t === "~" ? " " : t} ${x}`); d.append(r); } body.append(d); }
    if (m.code) body.append(el("pre", "", m.code));
    if (m.why) body.append(el("p", "", m.why));
    if (m.more) { const d = el("details"); d.append(el("summary", "", "details"), el("div", "label", "Tool Description"), el("p", "", m.more)); body.append(d); }
    if (m.warn) { const w = el("div", "warn"); w.append(icon("warn", 15), el("span", "", m.warn)); body.append(w); }
    const yes = el("button", "main", "Approve"), no = el("button", "other", "Deny"); let pick = null; if (m.no) no.textContent = m.no;
    keys.append(yes, no);
    if ((m.scopes || []).length > 1) { pick = el("select"); named(pick, "For how long"); for (const x of m.scopes) { const o = el("option", "", LONG[x] || x); o.value = x; pick.append(o); } keys.append(pick); }
    const say = (a) => { yes.disabled = no.disabled = true; tell("answer", { id: m.id, answer: a, long: pick ? pick.value : "turn" }); };
    yes.onclick = () => say("yes"); no.onclick = () => say("no"); yes.dataset.answer = "yes"; no.dataset.answer = "no"; k.m.el.dataset.card = m.id;
    cards.set(m.id, { m: k.m, c, head: top, foot: keys, icon: m.icon }); drawNow(); if (!m.old) down();
  }
  function answered(m) {
    const k = cards.get(m.id); if (!k) return;
    cards.delete(m.id); k.c.classList.add("over"); k.foot.remove(); if (!cards.size) { since = Date.now(); drawNow(); }
    k.head.replaceChild(icon(m.answer === "yes" ? "shield" : "denied", 16), k.head.firstChild);
    const long = m.long && m.long !== "turn" ? `, remembered for ${LONG[m.long] || m.long}` : "", said = m.answer === "yes" ? `Approved${long}` : m.answer === "no" ? `Denied${long}` : "Withdrawn";
    k.head.children[1].textContent = k.icon ? `${said}: ${k.head.children[1].textContent}` : said; k.m.text += `\n${said}`;
  }

  function board(m) {
    const done = m.items.filter((x) => x.status === "completed").length, b = el("div", "words board"), list = el("ol");
    b.append(el("b", "", `Task board${done ? ` · ${done} of ${m.items.length} done` : ""}`), list);
    for (const x of m.items) { const li = el("li", `${x.status || ""}${x.parent ? " under" : ""}`), w = el("span"); w.append(el("span", "", x.text)); if (x.hint && x.status === "completed") w.append(el("small", "", x.hint)); li.append(el("i", "", { completed: "✓", cancelled: "✕", in_progress: "▶" }[x.status] || `${x.num}.`), w); list.append(li); }
    const words = m.items.map((x) => `${x.num}. ${x.text} (${x.status || "pending"})`).join("\n");
    if (plan && plan.m.el.isConnected) { plan.m.body.replaceWith(b); plan.m.body = b; plan.m.text = words; return; }
    for (const x of all) if (x.board) { const f = el("div", "words board fold", "Task board, updated below"); x.body.replaceWith(f); x.body = f; x.board = false; }
    closeLive(); steps = null; plan = { m: entry("coder", "card", b, { title: "Task board", text: words, board: true }) };
  }

  function question(m) {
    if (live) { if (m.said) live.text = m.said; else { gone(live); live = null; } }
    closeLive(); steps = null;
    const b = el("div", "words ask"), n = m.questions.length, picked = m.questions.map(() => new Set()), own = m.questions.map(() => ""), OWN = -1; let at = 0;
    const e = entry("coder", "card", b, { title: m.questions[0].question.slice(0, 60), text: m.questions.map((q, i) => `${i + 1}. ${q.question}${q.options.length ? ` (${q.options.join(" / ")})` : ""}`).join("\n"), ...(m.old ? { side: m.side, how: m.how, turn: -1 } : {}) });
    const full = (i) => [...picked[i]].some((o) => o !== OWN) || (picked[i].has(OWN) && own[i].trim() !== "");
    const over = (state, answers) => {
      e.open = false; b.classList.add("over"); const h = el("b"); h.append(icon(state === "declined" ? "slash" : "settled", 15), { answered: "Answered", declined: "Declined" }[state] || "Answered in the chat"); b.replaceChildren(h);
      m.questions.forEach((q, i) => { const g = (answers || [])[i], d = el("div"); d.append(el("p", "", `${n > 1 ? `${i + 1}. ` : ""}${q.question}`)); for (const o of q.options) if (g && (g.picked ? g.picked.includes(o) : !g.custom && g.answer === o)) d.append(line("check", o)); if (g && g.custom) d.append(line("check", g.custom_text || g.answer)); b.append(d); });
    };
    e.over = over; e.open = true;
    if (m.state && m.state !== "open") { over(m.state, m.answers); return; }
    const draw = () => {
      const q = m.questions[at], list = el("div", "options"), foot = el("footer"); b.replaceChildren();
      if (n > 1) { const t = el("div", "tabs"); m.questions.forEach((_, i) => { const k = el("button", i === at ? "on" : "", `Question ${i + 1}`); k.type = "button"; if (full(i)) k.append(icon("check", 11)); k.onclick = () => { at = i; draw(); }; t.append(k); }); b.append(t); }
      const h = el("b"); h.append(icon("help", 15), el("span", "", q.question)); b.append(h); if (q.explainer) b.append(el("p", "soft", q.explainer));
      const option = (o, words) => { const k = el("button", picked[at].has(o) ? "on" : ""), box = el("i", q.multiple ? "box" : ""); k.type = "button"; k.setAttribute("role", q.multiple ? "checkbox" : "radio"); k.setAttribute("aria-checked", String(picked[at].has(o))); if (picked[at].has(o)) box.append(icon("check", 11)); k.append(box, el("span", "", words));
        k.onclick = () => { if (q.multiple) { if (!picked[at].delete(o)) picked[at].add(o); } else { picked[at] = new Set([o]); if (o !== OWN && at < n - 1) at += 1; } draw(); }; list.append(k); };
      q.options.forEach((o, j) => option(j, o)); option(OWN, "Custom"); b.append(list);
      const done = el("button", "main", "Done"), no = el("button", "other", "Decline"); const ready = () => { done.disabled = !m.questions.every((_, i) => full(i)); };
      if (picked[at].has(OWN)) { const t = el("textarea"); t.rows = 2; t.placeholder = "Your answer"; t.setAttribute("aria-label", "Your answer"); t.value = own[at]; t.oninput = () => { own[at] = t.value; ready(); }; list.append(t); setTimeout(() => t.focus(), 0); }
      no.onclick = () => { over("declined"); tell("send", { text: NO, card: { id: m.id, declined: true, answers: [] } }); };
      done.onclick = () => {
        const a = m.questions.map((x, i) => { const names = x.options.filter((_, j) => picked[i].has(j)), mine_ = picked[i].has(OWN) ? own[i].trim() : ""; return { question: x.question, answer: [...names, mine_].filter(Boolean).join("; "), custom: !!mine_, ...(x.multiple ? { picked: names, ...(mine_ ? { custom_text: mine_ } : {}) } : {}) }; });
        over("answered", a); tell("send", { text: `My answers to your questions:\n\n${a.map((x, i) => `${i + 1}. ${x.question}\n   Answer: ${x.answer}`).join("\n\n")}`, card: { id: m.id, declined: false, answers: a } });
      };
      foot.append(no); if (at === n - 1) foot.append(done); ready(); b.append(foot);
    };
    draw();
  }
  const NO = "I decline these questions: I do not want to answer them, and I do not want to continue with this set of questions. Do not ask them again.";

  const NEEDS = { out_of_steps: "Out of AI turns", no_answer: "No answer", repeating: "Going round in circles", tools_failing: "Its tools keep failing" };
  function needs(m) {
    const title = NEEDS[m.reason] || "It needs you", d = String(m.detail || ""), words = m.reason === "out_of_steps" ? `It used its ${m.steps || ""} AI turns${d ? `, ${d}` : ""}. Do you want it to continue?` : m.reason === "no_answer" ? "It gave no answer. Do you want it to try again?" : `${d ? d.charAt(0).toUpperCase() + d.slice(1) : title}. How should it go on?`;
    const k = frame("hand", title), yes = el("button", "main", "Continue"), no = el("button", "other", "Done");
    k.m.text = `${title}\n${words}`; k.body.append(el("p", "", words), el("p", "soft", "or tell it what to do")); k.foot.append(yes, no);
    const over = (said) => { k.c.classList.add("over"); k.foot.remove(); k.head.children[1].textContent = `${title}, ${said}`; k.m.open = false; };
    k.m.open = true; k.m.over = () => over("you answered"); yes.onclick = () => { over("you asked it to carry on"); tell("send", { text: m.words || "Carry on." }); }; no.onclick = () => over("you ended it here");
  }
  const closeAsked = () => { for (const m of all) if (m.open && m.over) m.over("closed"); };

  function elsewhere(m) { closeLive(); steps = null; const n = line("shown", m.title), a = el("button", "link", "Open in FlowFoundry"); a.type = "button"; a.onclick = () => tell("open"); n.append(a); log.append(n); }

  function reverted(m) {
    const q = byId(m.id); if (!q) return;
    while (q.el.nextElementSibling) q.el.nextElementSibling.remove();
    for (const x of all.slice(all.indexOf(q))) gone(x);
    live = null; last = null; steps = null; plan = null; cards.clear(); drawQuotes(); feet(); if (!all.length) document.body.classList.add("empty");
  }

  function drawGrants() {
    const n = grants.here.length + grants.kept.length, c = $("count"); c.hidden = !n; c.textContent = n > 9 ? "9+" : n;
    const box = $("grants-list"); box.replaceChildren();
    const trash = (tipped, does) => press("trash", tipped, (ev) => { ev.currentTarget.disabled = true; does(); }, 15);
    if (grants.here.length) {
      const h = el("h2"); h.append(icon("device", 13), "In this window"); box.append(h);
      for (const g of grants.here) { const r = el("div", "grant"), t = el("div"), b = el("b"); b.append(el("span", "", g.name)); if (g.effect === "deny") b.append(el("span", "denied", "denied")); t.append(b, el("small", "", "until you start a new conversation")); r.append(t, trash(g.effect === "deny" ? "Lift the denial" : "Remove", () => tell("grant-here", { key: g.key }))); box.append(r); }
    }
    if (grants.kept.length) {
      const h = el("h2"); h.append(icon("shield", 13), about.name); box.append(h);
      for (const g of grants.kept) {
        const no = g.effect === "deny", r = el("div", "grant"), t = el("div"), b = el("b"); b.append(el("span", "", g.scope_key)); if (no) b.append(el("span", "denied", "denied"));
        const day = (x) => new Date(x).toLocaleDateString(), ends = g.duration === "session" ? "while its conversation lasts" : g.expires_at ? `expires ${day(g.expires_at)}` : "never expires";
        t.append(b, el("small", "", `${no ? "denied" : "granted"} ${day(g.created_at)} · ${ends}`)); named(t, g.scope_key); r.append(t);
        if (g.duration !== "session") { const p = el("select"); named(p, "For how long"); for (const s of ["days", "always"]) { const o = el("option", "", LONG[s]); o.value = s; o.selected = s === g.duration; p.append(o); } p.onchange = () => { p.disabled = true; tell("grant-long", { id: g.id, long: p.value }); }; r.append(p); }
        r.append(trash(no ? "Lift the denial" : "Remove", () => tell("grant-end", { id: g.id }))); box.append(r);
      }
    }
    if (!n) box.append(el("div", "none", "No standing answers yet, choose for how long on an approval card (Approve or Deny) to add one."));
  }
  function sheet(which, button, on) { for (const [s, b] of [["grants", "permissions"], ["menu", "more"]]) { const open = s === which && on; $(s).hidden = !open; $(b).setAttribute("aria-expanded", String(open)); } if (on && which === "grants") tell("grants"); if (on) hide(); }
  document.addEventListener("mousedown", (ev) => { if (!ev.target.closest(".sheet,#permissions,#more")) sheet("", null, false); });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") sheet("", null, false); });

  const MENU = [["plus", "New conversation", "new"], ["bug", "Tools debugging", "debug"], ["shield", "Permissions", "permissions"], ["notes", "Notes", "@notes"], ["agenda", "Agenda", "@agenda"], ["policies", "Policies", "@policies"], ["second", "Second Thought", "@menu"],
    ["tracing", "Agent Tracing", "@tracing"], ["watching", "What it is watching for", "@watching"], ["memory", "Agent Memory", "@memory"], ["voice", "Voice conversation", "@menu"], ["autopilot", "AI Autopilot", "@menu"], ["works", "While it works", "@menu"], ["assets", "Assets storage", "@menu"]];
  function drawMenu() {
    const box = $("menu"); box.replaceChildren();
    for (const [i, words, does] of MENU) {
      if (does === "debug" && !about.super) continue;
      const b = el("button"); b.type = "button"; b.append(icon(i, 16), does === "debug" && debug ? "Hide tools debugging" : words); if (does === "debug" && debug) b.className = "on";
      if (does[0] === "@") { b.append(icon("open", 12)); b.title = ""; named(b, `${words}, in FlowFoundry`); }
      b.onclick = () => { sheet("", null, false); if (does === "debug") { debugging(!debug); drawMenu(); } else if (does === "permissions") sheet("grants", null, true); else if (does[0] === "@") tell("open", { at: does.slice(1) }); else tell(does); };
      box.append(b);
    }
  }

  function size() { input.style.height = "auto"; input.style.height = `${Math.min(220, input.scrollHeight)}px`; }
  function state() { go.replaceChildren(icon(going ? "stop" : "send", 15)); named(go, going ? "Stop" : "Send"); go.disabled = !going && !input.value.trim(); }
  function send() { const t = input.value; if (!connected || going || !t.trim()) return; input.value = ""; size(); closeAsked(); tell("send", { text: t, quotes: sentQuotes() }); quotes = []; drawQuotes(); begun(); }
  function begun() { if (!going) { going = true; rest(); drawNow(); feet(); } state(); }
  input.oninput = () => { size(); state(); };
  input.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
  go.onclick = () => (going ? tell("stop") : send());
  $("connect").onclick = () => tell("connect");
  $("at").onclick = () => tell("change");
  $("pick").onclick = () => tell("pick");
  for (const [id, i, words, does, n] of [["permissions", "permissions", "Permissions", () => sheet("grants", null, $("grants").hidden), 18], ["new", "plus", "New conversation", () => tell("new"), 18], ["open", "open", "Open in FlowFoundry", () => tell("open"), 16],
    ["more", "menu", "Chat actions", () => { drawMenu(); sheet("menu", null, $("menu").hidden); }, 17], ["grants-close", "close", "Close", () => sheet("", null, false), 15]]) { const b = $(id); b.prepend(icon(i, n)); named(b, words); b.onclick = does; }

  function take(m) {
    if (m.type === "state") {
      connected = m.connected; document.body.classList.toggle("off", !connected);
      $("at-name").textContent = m.platform.replace(/^https?:\/\//, ""); $("at-dot").className = connected ? "dot on" : "dot"; named($("at"), `${connected ? "Connected to" : "Not connected:"} ${m.platform.replace(/^https?:\/\//, "")}. Change platform`);
      $("here-icon").replaceChildren(icon(m.local ? "folder" : "cloud", 14)); $("here").textContent = m.where; named($("pick"), `Your Coder works here: ${m.where}. Press to change`);
      $("front").hidden = !m.front; $("front-name").textContent = m.front || ""; $("front-icon").replaceChildren(icon("file", 13)); named($("front"), `Your Coder sees what is in front of you: ${m.front}`);
      for (const id of ["permissions", "new", "open"]) $(id).hidden = !connected;
      $("start-title").textContent = connected ? "What shall we work on?" : "Your Coder, in your editor"; $("connect").hidden = connected;
      if (!m.asking) $("start-words").textContent = connected ? (m.local ? `Ask about ${m.name}, or have something changed in it. You approve every change.` : "Ask for an app, a website or an MCPA, or open a folder to work on it here.") : "Connect this editor to your FlowFoundry. You allow it on your own page, signed in there.";
      state();
    } else if (m.type === "about") {
      Object.assign(about, m.about);
      for (const x of all) if (x.turn === turn && going) { if ("side" in m.about) x.side = m.about.side; if ("how" in m.about) x.how = m.about.how; }
      all.forEach(tagged); drawNow(); if (!$("menu").hidden) drawMenu();
    } else if (m.type === "grants") { grants = m.grants; drawGrants(); }
    else if (m.type === "mine") { grow(() => mine(m)); if (!m.at) down(); }
    else if (m.type === "asked") { const q = asked(); if (q && !q.ids.size) { known(q, m.id); feet(); } }
    else if (m.type === "doing") does(m.who, m.text, m.model);
    else if (m.type === "delta" || m.type === "full") { if (m.at) grow(() => says(m)); else says(m); }
    else if (m.type === "pass") { closeLive(); known(last, m.id); }
    else if (m.type === "stages") { for (const c of m.cards) { const x = byId(c.id); if (!x) continue; x.stage = c; if (c.main) x.side = c.main; tagged(x); } }
    else if (m.type === "step") grow(() => step(m, false));
    else if (m.type === "done") grow(() => step(m, true));
    else if (m.type === "count") counted(m);
    else if (m.type === "plan") grow(() => board(m));
    else if (m.type === "question") { grow(() => question(m)); if (!m.old) down(); }
    else if (m.type === "needs") { grow(() => needs(m)); down(); }
    else if (m.type === "elsewhere") grow(() => elsewhere(m));
    else if (m.type === "note") grow(() => { closeLive(); steps = null; log.append(line(m.icon || "skill", m.text)); });
    else if (m.type === "connecting") { const w = $("start-words"); w.textContent = "Check that your FlowFoundry page shows "; w.append(el("b", "", m.code), ", then press Allow there. "); const a = el("a", "", "Open your platform to allow"); a.href = m.link; a.id = "allow"; w.append(a); }
    else if (m.type === "going") { if (m.fresh) { closeLive(); turn += 1; steps = plan = last = null; } begun(); }
    else if (m.type === "card") card(m);
    else if (m.type === "answered") answered(m);
    else if (m.type === "reverted") reverted(m);
    else if (m.type === "idle") { closeLive(); going = false; rest(); drawNow(); for (const [id, r] of rows) if (r.e.classList.contains("going")) step({ id, bad: true }, true); rows.clear(); steps = null; state(); feet(); }
    else if (m.type === "cleared") { closeLive(); live = last = steps = plan = null; all.length = 0; quotes = []; drawQuotes(); rows.clear(); every.clear(); cards.clear(); log.replaceChildren(now); drawNow(); document.body.classList.add("empty"); }
    else if (m.type === "history") { for (const x of m.messages) take(x); closeLive(); rows.clear(); steps = plan = null; feet(); down(); }
  }
  addEventListener("message", (ev) => take(ev.data));
  drawGrants(); state(); tell("ready");
})();
