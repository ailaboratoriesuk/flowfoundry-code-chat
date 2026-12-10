"use strict";
window.FlowFoundryMicrophone = ({ tell, playing = () => false, says = () => {}, over = () => {} }) => {
  const RATE = 16000, LEAD = 0.08, MOST = 0.3, LATE = 0.15, QUIET = -50, AFTER_MS = 700;
  const TAPS = 16;
  let ctx = null, to = null, past = new Float32Array(TAPS), place = TAPS / 2, next = 0, lead = LEAD, wait = null, echo = true, spoke = -Infinity, count = { pieces: 0, gaps: 0, skipped: 0, held: 0 };
  const wrong = (why) => Object.assign(new Error(why), { name: "MicrophoneError" });

  function samples(base64) {
    const b = atob(base64), n = b.length >> 1, out = new Float32Array(n);
    let sum = 0;
    for (let i = 0; i < n; i += 1) { const v = ((b.charCodeAt(2 * i) | (b.charCodeAt(2 * i + 1) << 8)) << 16) >> 16; out[i] = v / 32768; sum += out[i] * out[i]; }
    return { out, db: sum ? 10 * Math.log10(sum / n) : -100 };
  }

  function at_its_rate(piece) {
    const step = RATE / ctx.sampleRate, all = new Float32Array(past.length + piece.length), out = new Float32Array(Math.ceil(piece.length / step) + 1);
    if (step === 1) return piece;
    all.set(past); all.set(piece, past.length);
    let n = 0;
    for (; place + TAPS / 2 < all.length; place += step) {
      const mid = Math.floor(place), far = place - mid;
      let sum = 0, weight = 0;
      for (let i = 1 - TAPS / 2; i <= TAPS / 2; i += 1) { const x = i - far, w = Math.cos((Math.PI * x) / (TAPS + 1)), k = (Math.abs(x) < 1e-6 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * w * w; sum += k * all[mid + i]; weight += k; }
      out[n++] = sum / weight;
    }
    const gone = Math.floor(place) - TAPS;
    past = all.slice(gone);
    place -= gone;
    return out.subarray(0, n);
  }

  function play({ out, db }) {
    const at = ctx.currentTime;
    count.pieces += 1;
    if (!echo) { if (playing()) spoke = performance.now(); if (performance.now() - spoke < AFTER_MS) { out.fill(0); db = -100; count.held += 1; } }
    if (next < at) { if (next) { count.gaps += 1; lead = Math.min(MOST, lead * 1.5); } next = at + lead; }
    else if (next - at > lead + LATE && db < QUIET) { count.skipped += 1; return; }
    const now = at_its_rate(out);
    if (!now.length) return;
    const s = ctx.createBufferSource(), b = ctx.createBuffer(1, now.length, ctx.sampleRate);
    b.copyToChannel(now, 0);
    s.buffer = b;
    s.connect(to);
    s.start(next);
    next += b.duration;
  }

  function close() {
    const w = wait;
    if (!w && !ctx) return;
    wait = ctx = null;
    if (to) to.stream.getTracks().forEach((t) => t.stop());
    to = null;
    console.debug(`[microphone] closed: ${count.pieces} pieces, ${count.gaps} late, ${count.skipped} left out to be on time, ${count.held} held while the Coder spoke`);
    tell("mic", { on: false });
    if (w) w.no(wrong("The microphone was closed."));
  }

  return {
    async open(its) {
      close();
      ctx = its;
      to = new MediaStreamAudioDestinationNode(ctx, { channelCount: 1 });
      past = new Float32Array(TAPS); place = TAPS / 2;
      next = 0; lead = LEAD; echo = true; spoke = -Infinity; count = { pieces: 0, gaps: 0, skipped: 0, held: 0 };
      const stream = to.stream, asked = new Promise((ok, no) => { wait = { ok, no }; });
      tell("mic", { on: true });
      await asked;
      return stream;
    },
    close,
    took(m) {
      if (m.type === "mic") {
        const w = wait;
        wait = null;
        if (!w) return;
        if (m.ok) { echo = m.echo !== false; w.ok(); return; }
        ctx = to = null;
        w.no(wrong(m.why || "The microphone could not be opened."));
      } else if (m.over !== undefined) { if (ctx) { close(); over(m.over); } }
      else if (m.silent !== undefined) says(m.silent ? "Your microphone gives no sound at all. Is it switched off?" : "");
      else if (ctx && m.pcm) play(samples(m.pcm));
    },
    get echo() { return echo; },
    get open_now() { return !!ctx; },
    get count() { return { ...count, behind: ctx ? Math.max(0, next - ctx.currentTime) : 0 }; },
  };
};
