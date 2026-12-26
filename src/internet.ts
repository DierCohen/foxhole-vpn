// Whether the internet's there while the VPN's off, for the dot under the big status (gui/controller.js, tui.ts): the
// network's looked at (proxy.ts reach) every few seconds while that's on screen, and not otherwise. Connected, the VPN's
// own connections tell (proxy.ts onNetState); a connect waiting for the internet has looks of its own (watchReach).
import { reach, type Reach } from "./proxy.js";

const EVERY_MS = 10_000;
const AGAIN_MS = 2000; // while it's missing, or a look has just found it so

export class Internet {
  /** What's known: "online", "cut" (only the country's own sites open) or "offline"; null: not looked yet, or it can't be told (reach). */
  is: Reach | null = null;
  #on = false;
  #looking = false;
  #soon = false; // asked for during a look: another, right after it
  #doubt = false; // the last look found it missing, the one before didn't
  #timer: NodeJS.Timeout | undefined;

  /** `changed`: told when `is` has. `look`, `every`, `again`: the tests' own. */
  constructor(private changed: () => void, private look: () => Promise<Reach | null> = () => reach(undefined, false), private every = EVERY_MS, private again = AGAIN_MS) {}

  /** Looks from now on, or no more: what was known is forgotten then. */
  follow(on: boolean): void {
    if (on === this.#on) return;
    this.#on = on;
    clearTimeout(this.#timer);
    if (on) void this.#look();
    else this.forget();
  }

  /** Not known any more: nothing looks at it from now on, and it's old by the time something does. */
  forget(): void {
    this.is = null;
    this.#doubt = false;
  }

  /** A look at once (another network), if it's looking at all. */
  now(): void {
    if (this.#on) void this.#look();
  }

  /** What another look found (a connect's, or those while it waits). */
  saw(r: Reach | null): void {
    this.#doubt = false;
    if (r === this.is) return;
    this.is = r;
    this.changed();
  }

  async #look(): Promise<void> {
    clearTimeout(this.#timer);
    if (this.#looking) return void (this.#soon = true);
    this.#looking = true;
    const r = await this.look().catch(() => null);
    this.#looking = false;
    const stale = this.#soon;
    this.#soon = false;
    if (!this.#on) return;
    if (stale) return void this.#look();
    const missing = r === "offline" || r === "cut";
    // one look that finds nothing may be a slow network's: said once a second one agrees
    if (missing && r !== this.is && !this.#doubt) this.#doubt = true;
    else this.saw(r);
    // changed() may have ended it, or asked for a look
    if (!this.#on || this.#looking) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#look(), missing ? this.again : this.every);
    this.#timer.unref(); // it keeps nothing running by itself
  }
}
