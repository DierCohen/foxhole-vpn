// How the user's bridges are (bridge.ts), as each was last asked: whether its Worker needs newer code (worker.ts), and
// why it doesn't work, where it doesn't. For the window, the phone and the TUI alike: asked as Foxhole starts, as a
// newer Worker's code comes in, and when the user asks. Each time is one of the Worker's requests for the day.
import { askBridge, bridgeVersion, type BridgeAnswer, type BridgeFault } from "./bridge.js";
import { needOf, type Need } from "./worker.js";
import { reach } from "./proxy.js";

export class BridgeWatch {
  readonly #links: () => readonly string[];
  readonly #changed: () => void;
  #faults = new Map<string, { fault: BridgeFault; why: string }>(); // by link: those that didn't answer as a bridge
  #told = new Set<string>(); // the links said to need an update now (urgent)

  /** `links`: the user's bridges, in their order; `changed`: what's known of one has changed. */
  constructor(links: () => readonly string[], changed: () => void) {
    this.#links = links;
    this.#changed = changed;
  }

  /** What `link`'s Worker needs (worker.ts needOf); null: nothing, or its version isn't known yet. */
  need(link: string): Need | null {
    return needOf(bridgeVersion(link));
  }

  /** Why `link` doesn't work, in words to show; null: it does, for all that's known. */
  fault(link: string): string | null {
    return this.#faults.get(link)?.why ?? null;
  }

  /** Whether `link`'s Worker is to have its code pasted at Cloudflare: newer code (need), or the same again, as it fails there. */
  paste(link: string): boolean {
    return this.need(link) !== null || this.#faults.get(link)?.fault === "code";
  }

  /** What `link` answered as it was asked (askBridge). A day that's spent is no fault: the counts say so (usage.ts). */
  heard(link: string, a: BridgeAnswer): void {
    if (a.ok || a.fault === "spent") this.#faults.delete(link);
    else this.#faults.set(link, { fault: a.fault, why: a.why });
    this.#changed();
  }

  /** The bridges no longer kept are forgotten. */
  forget(): void {
    const kept = this.#links();
    for (const l of this.#faults.keys()) if (!kept.includes(l)) this.#faults.delete(l);
  }

  /**
   * Each bridge asked: all of them (`again`), or those not known to work yet. One that doesn't answer is no fault of
   * its own where this device has no internet. In the background: it never throws.
   */
  async look(again = false): Promise<void> {
    await this.#ask(this.#links().filter((l) => again || bridgeVersion(l) === null || this.#faults.has(l)));
  }

  /**
   * The bridges whose Workers must be updated now (urgent) asked again, as one's updated at Cloudflare, where Foxhole
   * doesn't hear of it: those found updated. For what runs on with nobody to press Check again (cli.ts); it never throws.
   */
  async updated(): Promise<string[]> {
    const was = this.urgent();
    await this.#ask(was);
    const now = this.urgent();
    return this.#links().filter((l) => was.includes(l) && !now.includes(l));
  }

  /** look's, of the bridges `ask`. */
  async #ask(ask: readonly string[]): Promise<void> {
    const answers = await Promise.all(ask.map((l) => askBridge(l)));
    const silent = answers.some((a) => !a.ok && a.fault === "silent") && (await reach().catch(() => null)) === "offline";
    ask.forEach((l, i) => {
      const a = answers[i];
      if (this.#links().includes(l) && !(silent && !a.ok && a.fault === "silent")) this.heard(l, a);
    });
  }

  /** The bridges whose Workers must be updated now (urgent, or not used till then), in the user's order. */
  urgent(): string[] {
    return this.#links().filter((l) => ["urgent", "stop"].includes(this.need(l) ?? ""));
  }

  /** Of those, the ones not told of yet this run: told of now. */
  news(): string[] {
    const fresh = this.urgent().filter((l) => !this.#told.has(`${l} ${this.need(l)}`));
    for (const l of fresh) this.#told.add(`${l} ${this.need(l)}`);
    return fresh;
  }
}
