// One new workbench per paint, at most two waiting for their first render.
// The lease limits the startup burst only. An editor that takes longer can
// still finish, and its own one-minute progress/retry UI remains in charge.
export class StartupQueue {
  private readonly nextFrame: NextFrame;
  private readonly waiting = new Set<Task>();
  private active = 0;
  private scheduled = false;

  constructor(nextFrame: NextFrame) {
    this.nextFrame = nextFrame;
  }

  enqueue(priority: () => number, launch: (release: () => void) => void) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const release = () => {
      if (this.waiting.delete(task) || timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      this.active--;
      this.wake();
    };
    const task: Task = {
      priority,
      start: () => {
        this.active++;
        timer = setTimeout(release, 12000);
        try { launch(release); }
        catch (error) { release(); throw error; }
      },
    };
    this.waiting.add(task);
    this.wake();
    return release;
  }

  // Recheck at dispatch: switching leaves can hide a previously visible tab.
  // Zero-priority tasks sleep until a resize or visibility event wakes them.
  wake() {
    if (this.scheduled || this.active >= 2 || !this.waiting.size) return;
    this.scheduled = true;
    this.nextFrame(() => {
      this.scheduled = false;
      let selected: Task | undefined, best = 0;
      for (const task of this.waiting) {
        const score = task.priority();
        if (score > best) { selected = task; best = score; }
      }
      if (!selected) return;
      this.waiting.delete(selected);
      selected.start();
      this.wake();
    });
  }
}

type Task = {priority: () => number; start: () => void};
type NextFrame = (callback: () => void) => void;

const queues = new WeakMap<Document, StartupQueue>();
export function editorStartups(doc: Document) {
  let queue = queues.get(doc);
  if (!queue) {
    queue = new StartupQueue(callback => doc.defaultView!.requestAnimationFrame(callback));
    queues.set(doc, queue);
  }
  return queue;
}
