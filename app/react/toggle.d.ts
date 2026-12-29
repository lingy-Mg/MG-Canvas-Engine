import "react";

// React dispatches the capture phase for native popover toggle events.
declare module "react" {
  interface DOMAttributes<T> {
    onToggleCapture?: ToggleEventHandler<T>;
  }
}
