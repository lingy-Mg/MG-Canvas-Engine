import type {BoardSnapshot as Snapshot} from "../../platform/obsidian/protocol.ts";

/**
 * Closing a leaf can remove its iframe before FileView.onUnloadFile completes.
 * Keep a recent archive in the parent, reusing it for the next autosave.
 * Never run two encoders for one pane, even while typing or drawing rapidly.
 */
export class BoardSnapshots {
  private readonly capture: (flush: boolean, saved?:Snapshot) => Promise<Snapshot>;
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<Snapshot>;
  private latest?: Snapshot;
  private baseline = 0;
  private runningBase = 0;
  private latestBase = 0;
  private current = 0;
  private durable = 0;
  private closing = false;

  constructor(capture: (flush: boolean, saved?:Snapshot) => Promise<Snapshot>) {
    this.capture = capture;
  }

  get dirty() { return this.current !== this.durable; }
  get cached() { return this.latest; }
  get currentBackup() {
    return this.latestBase===this.baseline && this.latest?.revision===this.current ? this.latest : undefined;
  }

  change(revision: number) {
    this.current = revision;
    if (!this.running && !this.timer && !this.closing && this.dirty) this.prime();
  }

  saved(revision: number) {
    if(this.durable!==revision)this.baseline++;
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

  async read(flush: boolean, savedBytes?:ArrayBuffer): Promise<Snapshot> {
    // Keep an older speculative capture for emergency use after a detach.
    // A normal write must encode against the latest successful receipt so
    // its embedded history includes that revision, even with a slow vault.
    while (this.running) {
      if (!flush && this.runningBase===this.baseline) return this.running;
      await this.running.catch(() => {});
    }
    if (!flush && this.latestBase===this.baseline && this.latest?.revision === this.current) return this.latest;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.runningBase=this.baseline;
    // A clean close still asks the editor to commit the active input. Only a
    // save can offer the durable bytes. Exports always request a fresh snapshot.
    const saved=flush && !this.dirty && savedBytes ? {revision:this.durable,data:savedBytes} : undefined;
    this.running = this.capture(flush,saved).then(snapshot => {
      this.latestBase=this.runningBase;
      this.latest = snapshot;
      if (!this.closing) {
        this.timer = setTimeout(() => {
          this.timer = undefined;
          if (this.dirty && (this.latestBase!==this.baseline || this.latest?.revision !== this.current)) this.prime();
        }, 500);
      }
      return snapshot;
    }).finally(() => { this.running = undefined; });
    return this.running;
  }
}
