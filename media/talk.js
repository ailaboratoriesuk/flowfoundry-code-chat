"use strict";
const nonceOf = document.currentScript.nonce, mediaOf = document.currentScript.src.replace(/[^/]*$/, "");
window.CoderTalk = ({ $, el, icon, named, tell, about, busy, send, note, by }) => {
  let engine = null, undraw = null, loaded = null, last = 0, later = "", changed = false, told = false, level = "normal", said = "", does = "", up = false, opening = false, stage = "off", since = 0, going = false, shut = false;
  const out = new Map(), WORDS = { starting: "Opening the microphone", listening: "Listening", thinking: "Thinking", speaking: "Speaking" };

  const ask = (what, body, signal) => new Promise((ok, no) => {
    const id = `v${++last}`;
    out.set(id, ok);
    if (signal) signal.addEventListener("abort", () => { if (out.delete(id)) no(new DOMException("stopped", "AbortError")); }, { once: true });
    tell("voice", { id, what, body });
  });
  const base64 = async (blob) => { const b = new Uint8Array(await blob.arrayBuffer()); let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
  const within = (p, ms) => Promise.race([p, new Promise((ok) => setTimeout(() => ok({ ok: false, json: {} }), ms))]).catch(() => ({ ok: false, json: {} }));
  function words(text) { said = text; draw(); }

  const mic = window.FlowFoundryMicrophone({ tell, playing: () => !!engine && (engine.state === "speaking" || engine.meter().agent > 0), says: words, over: (why) => { void stop(); if (why) note(why); } });

  const hooks = {
    get microphone() { return by() === "computer" ? mic.open : undefined; },
    onStatus: (s, why) => {
      if (why) note(why);
      const on = s !== "off" && s !== "refused", was = up;
      up = on; opening = false; document.body.classList.toggle("talking", on);
      if (on && !undraw) undraw = window.FlowFoundryVoice.drawLines($("lines"), engine, { person: "", agent: "its", noise: "faint", quiet: "faint" });
      if (!on && undraw) { undraw(); undraw = null; }
      if (!on) { mic.close(); shut = false; }
      if (on !== was) { tell("voice-on", { on, again: changed }); if (!on) { later = ""; changed = false; said = ""; } }
      if (s === "thinking" && stage !== "thinking") since = Date.now();
      stage = s;
      if (s !== "listening") said = "";
      else if (!told && !mic.echo && by() === "computer") { told = true; said = "Speak when I have finished: this computer cannot tell my voice from yours."; }
      draw();
    },
    onHeard: () => {}, onKept: () => {}, onSpokenCost: () => {},
    onSend: (text) => { if (busy()) later = text; else send(text); },
    onInterrupt: (run_id, heard) => { changed = true; void within(ask("interrupted", { run_id, heard }), 20000); },
    onSentenceFailed: (_run, why) => words(`Could not be spoken: ${why}`),
    onHeardFailed: (why) => words(`Could not be heard: ${why}`),
    listen: async (wav) => {
      const r = await ask("listen", { audio_b64: await base64(wav) });
      if (!r.ok) throw new Error(r.why || "FlowFoundry did not answer");
      return { text: String(r.json.text || ""), heard: !!r.json.heard };
    },
    spokenOver: async (text, heard, run_id) => { const r = await within(ask("spoken-over", { text, heard, run_id }), 5000); return r.ok && ["stop", "keep", "nothing"].includes(r.json.word) ? r.json.word : null; },
    speak: async (text, signal, as, run_id) => {
      const r = await ask("speak", { text, ...(as || {}), run_id }, signal);
      if (!r.ok || !r.bytes) return new Response(JSON.stringify({ detail: r.why || "FlowFoundry did not answer" }), { status: r.ok ? 502 : Math.min(599, Math.max(400, r.status || 502)) });
      return new Response(r.bytes, { headers: { "Content-Type": r.kind || "audio/mpeg", "X-Charged-Micro": r.micro || "0", "X-Model": r.model || "" } });
    },
    agentName: () => about.name,
    onEar: (open) => { shut = !open; draw(); },
  };

  const whole = async (b) => new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const at = (b) => URL.createObjectURL(new Blob([b], { type: "text/javascript" }));
  const load = () => (loaded = loaded || (async () => {
    const script = new Promise((ok, no) => { const s = document.createElement("script"); s.nonce = nonceOf; s.src = `${mediaOf}voice/voice.js`; s.onload = ok; s.onerror = () => no(new Error("The voice could not be opened here.")); document.head.append(s); });
    const id = `v${++last}`, got = new Promise((ok) => out.set(id, ok));
    tell("voice-files", { id });
    const [r] = await Promise.all([got, script]);
    if (!r.ok || !r.files) throw new Error(r.why || "The voice could not be opened here.");
    const [model, worklet, runtime, wasm] = await Promise.all(["model", "worklet", "runtime", "wasm"].map((k) => whole(r.files[k])));
    window.FlowFoundryVoice.model = model;
    return { worklet: at(worklet), runtime: at(runtime), wasm };
  })().catch((e) => { loaded = null; throw e; }));

  const voiceWords = (text) => { const t = /^Using /.test(text) ? `${about.name} is working on it` : text; return t.length > 40 ? `${t.slice(0, 39).trimEnd()}…` : t; };
  function draw() {
    const s = engine ? engine.state : "off"; named($("mic"), !opening && (s === "off" || s === "refused") ? "Voice conversation" : "End the voice conversation");
    const tag = $("talk-tag"), doing = $("talk-doing"), name = el("span", "name"), side = about.side;
    name.append(el("b", "", about.name.toUpperCase()));
    if (side && side.provider) { const l = el("span", "lane"); l.append(icon(side.provider === "local" ? "device" : "cloud", 20)); name.append(l); }
    tag.replaceChildren(name, ...(about.role ? [el("span", "role", about.role)] : []));
    $("talk-tap").hidden = !(shut && s === "thinking");
    const working = (s === "thinking" || (going && s === "speaking")) && !said;
    if (!said && !working && (opening || s === "starting" || s === "listening" || s === "speaking")) {
      const dots = el("span", "dots still"); dots.append(el("i"), el("i"), el("i")); dots.setAttribute("aria-hidden", "true");
      doing.replaceChildren(el("span", "", "\u00a0"), dots);
      return;
    }
    doing.replaceChildren(el("span", said ? "warn" : "", said || (working && voiceWords(does || `${about.name} is thinking`)) || WORDS[s] || ""));
    if (working) {
      const dots = el("span", "dots"); dots.append(el("i"), el("i"), el("i")); dots.setAttribute("aria-hidden", "true");
      const clock = el("small", "clock"); clock.setAttribute("aria-hidden", "true");
      doing.append(dots, clock); tick();
    }
  }
  function tick() { const at = $("talk-doing").querySelector(".clock"), n = Math.floor((Date.now() - since) / 1000); if (at) at.textContent = n >= 3 ? `${n}s` : ""; }
  setInterval(tick, 1000);

  async function start() {
    if (opening) return;
    let files;
    opening = true; document.body.classList.add("talking"); draw();
    try { files = await load(); } catch (e) { opening = false; document.body.classList.remove("talking"); draw(); note(e.message); return; }
    if (!opening) return;
    if (!engine) engine = new window.FlowFoundryVoice.VoiceConversation(hooks, files);
    engine.setQuietLevel(window.FlowFoundryVoice.QUIET_LEVELS.find((q) => q.id === level).db);
    await engine.start();
  }
  const stop = () => { if (opening && !(engine && engine.isOn)) { opening = false; document.body.classList.remove("talking"); draw(); } return engine && engine.isOn ? engine.stop() : Promise.resolve(); };

  const ROOMS = [["quiet", "Quiet room"], ["normal", "Normal room"], ["noisy", "Noisy room"], ["loud", "Very noisy room"]];
  $("mic").prepend(icon("talk", 18)); $("mic").onclick = () => void (opening || (engine && engine.isOn) ? stop() : start());
  $("round").onclick = () => { if (engine) engine.tap(); };

  draw();
  return {
    start, stop, draw,
    get quiet() { return ROOMS.find((r) => r[0] === level)[1]; },
    louder() { level = ROOMS[(ROOMS.findIndex((r) => r[0] === level) + 1) % ROOMS.length][0]; if (engine) engine.setQuietLevel(window.FlowFoundryVoice.QUIET_LEVELS.find((q) => q.id === level).db); },
    get on() { return !!engine && engine.isOn; },
    took: (m) => mic.took(m),
    answered(m) { const ok = out.get(m.id); out.delete(m.id); if (ok) ok({ json: {}, ...m }); },
    turn(m) {
      if (!engine || !engine.isOn) return;
      if (m.kind === "run_started") { going = true; engine.runStarted(m.run); draw(); }
      else if (m.kind === "content") engine.feed(m.run, m.text);
      else if (m.kind === "content_snapshot") engine.feed(m.run, m.text, true);
      else if (m.kind === "pass" && !m.answering) engine.passDone(m.run);
      else if (m.kind === "message_complete") { if (m.dropped) changed = true; if (m.dropped === "changed" && m.again) later = m.again; }
      else if (m.kind === "run_done") { going = false; engine.flush(m.run); draw(); }
    },
    doing(text) { does = text; draw(); },
    idle() { does = ""; going = false; draw(); if (later) { const t = later; later = ""; send(t); } },
  };
};
