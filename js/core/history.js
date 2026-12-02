export class History {
  #entries = [];

  push(entry) { this.#entries.push(entry); }

  undo() { return this.#entries.length ? this.#entries.pop() : null; }

  get size() { return this.#entries.length; }

  toJSON() { return [...this.#entries]; }

  static fromJSON(arr) {
    const h = new History();
    if (Array.isArray(arr)) for (const e of arr) h.push(e);
    return h;
  }
}
