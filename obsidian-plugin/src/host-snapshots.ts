import type {BoardSnapshot as Snapshot} from "../../platform/obsidian/protocol.ts";

/**
 * Closing a leaf can remove its iframe before FileView.onUnloadFile completes.
 * Keep a recent archive in the parent, reusing it for the next autosave.
 * Never run two encoders for one pane, even while typing or drawing rapidly.
 */
export class BoardSnapshots {
  private readonly capture: (flush: boolean) => Promise<Snapshot>;
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<Snapshot>;
  private latest?: Snapshot;
  private current = 0;
  private durable = 0;
  private closing = false;

  constructor(capture: (flush: boolean) => Promise<Snapshot>) {
    this.capture = capture;
  }

  get dirty() { return this.current !== this.durable; }
  get cached() { return this.latest; }

  change(revision: number) {
    this.current = revision;
    if (!this.running && !this.timer && !this.closing && this.dirty) this.prime();
  }

  saved(revision: number) {
    this.durable = revision;
    if (this.latest?.revision === revision) this.latest = undefined;
  }

  stop() {
    this.closing = true;
    clearTimeout(this.timer);
  }

  private prime() {
    // A failed speculative capture is retried by the regular save path.
    void this.read(false).catch(() => {});
  }

  async read(flush: boolean): Promise<Snapshot> {
    if (!flush && this.latest?.revision === this.current) return this.latest;
    if (this.running) {
      if (!flush) return this.running;
      await this.running.catch(() => {});
    }
    clearTimeout(this.timer);
    this.timer = undefined;
    this.running = this.capture(flush).then(snapshot => {
      this.latest = snapshot;
      if (!this.closing) {
        this.timer = setTimeout(() => {
          this.timer = undefined;
          if (this.dirty && this.latest?.revision !== this.current) this.prime();
        }, 500);
      }
      return snapshot;
    }).finally(() => { this.running = undefined; });
    return this.running;
  }
}
