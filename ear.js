"use strict";
const crypto = require("node:crypto");

class Ear {
  constructor(commands, tell) { this.commands = commands; this.tell = tell; this.id = ""; this.there = false; }

  register() { return this.commands.registerCommand("flowfoundry.voice.heard", (m) => this.heard(m || {})); }

  async look() { this.there = !!(await Promise.resolve(this.commands.executeCommand("flowfoundry.voice.about")).catch(() => null)); return this.there; }

  async turn(on) {
    const was = this.id;
    this.id = "";
    if (was) void Promise.resolve(this.commands.executeCommand("flowfoundry.voice.stop", { id: was })).catch(() => {});
    if (!on) return;
    const id = this.id = crypto.randomUUID();
    const r = await Promise.resolve(this.commands.executeCommand("flowfoundry.voice.start", { id })).catch((e) => ({ ok: false, code: "missing", why: `FlowFoundry Voice did not answer on your computer: ${e.message}` }));
    if (this.id !== id) return;
    if (!r || !r.ok) this.id = "";
    this.tell({ type: "mic", ...(r || { ok: false, code: "missing", why: "FlowFoundry Voice did not answer on your computer." }) });
  }

  heard(m) {
    if (!this.id || m.id !== this.id) return false;
    if (m.over !== undefined) this.id = "";
    return this.tell({ type: "heard", n: m.n, pcm: m.pcm, silent: m.silent, over: m.over }) !== false;
  }
}

module.exports = { Ear };
