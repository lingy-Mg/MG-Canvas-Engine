export type DockStyle="icons"|"classic";
export type DockFlags={labels:boolean;keys:boolean};
export type DockAppearance={classic?:DockFlags};

const classicDefaults:DockFlags={labels:true,keys:true};

// The original visibility fields still belong to the two-tone toolbar.
// Only store a classic override when it differs from the preset, so switching
// styles alone never creates a custom layout or changes its revision.
export function classicOverride(value:unknown):DockFlags|undefined{
  if(!value||typeof value!=="object"||!("labels" in value)||!("keys" in value)||
    typeof value.labels!=="boolean"||typeof value.keys!=="boolean"||value.labels&&value.keys)return;
  return {labels:value.labels,keys:value.keys};
}

export function dockDisplay(layout:DockAppearance&(DockFlags|{hidden:readonly string[]}),style:DockStyle):DockFlags{
  if(style==="classic")return layout.classic??classicDefaults;
  if("labels" in layout)return {labels:layout.labels,keys:layout.keys};
  return {labels:!layout.hidden.includes("labels"),keys:!layout.hidden.includes("keys")};
}
