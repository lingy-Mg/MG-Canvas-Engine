import type {HostShortcut} from "./protocol.ts";

// Reserve just the host navigation chords. Never accept command IDs, key codes
// or arbitrary KeyboardEventInit payloads from a sandboxed document.
function allowed(key:unknown, meta:unknown, shift:unknown):key is HostShortcut["key"] {
  if (typeof meta !== "boolean" || typeof shift !== "boolean") return false;
  return key === "p" || (!shift && (key === "o" || key === "w")) || (!meta && key === "Tab");
}

export function hostShortcut(event:KeyboardEvent):HostShortcut|undefined {
  if (!event.isTrusted || event.defaultPrevented || event.altKey || event.metaKey === event.ctrlKey ||
      event.isComposing || event.keyCode === 229 || event.getModifierState("AltGraph")) return;
  const key = event.key === "Tab" ? "Tab" : event.key.toLowerCase();
  const {metaKey:meta,shiftKey:shift} = event;
  if (allowed(key,meta,shift)) return {type:"shortcut",key,meta,shift};
}

export function hostKeyInit({key,meta,shift}:HostShortcut):KeyboardEventInit|undefined {
  if (!allowed(key,meta,shift)) return;
  return {
    key:shift && key === "p" ? "P" : key, code:key === "Tab" ? key : "Key" + key.toUpperCase(),
    ctrlKey:!meta, metaKey:meta, shiftKey:shift, bubbles:true, cancelable:true,
  };
}
