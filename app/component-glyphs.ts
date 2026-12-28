import type {InsertKind} from "../features/components.ts";
import {el} from "./interaction-ui.ts";

const icons:Record<InsertKind,string>={
  button:"M2 5h20v14H2z M7 12h10",checkbox:"M3 3h18v18H3z M7 12l3 3 7-7",
  switch:"M8 6h8a6 6 0 0 1 0 12H8A6 6 0 1 1 8 6M15 9a3 3 0 1 1 0 6 3 3 0 1 1 0-6",
  select:"M2 5h20v14H2z M6 12h5 M15 11l2 2 2-2",
  radio:"M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6",
  multi:"M2 6l2 2 4-4 M2 16l2 2 4-4 M12 7h10 M12 17h10",
  text:"M4 7V4h16v3 M12 4v16 M8 20h8",textarea:"M3 5h18M3 10h14M3 15h18M3 20h11",
  number:"M10 3L6 21M18 3l-4 18M4 9h17M3 15h17",
  range:"M2 12h10M18 12h4M15 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6",
  date:"M3 5h18v16H3zM3 10h18M8 3v4M16 3v4M8 15h2",dates:"M2 5h20v16H2zM2 10h20M7 3v4M17 3v4M7 15h10M15 13l2 2-2 2",
  task:"M7 5H4v16h16V5h-3M8 3h8v4H8zM8 14l3 3 5-6",
  progress:"M3 8h18v8H3zM6 11v2M9 11v2M12 11v2",display:"M2 4h20v13H2zM8 21h8M12 17v4M7 10h10",
  form:"M5 3h14v18H5zM8 7h8M8 11h8M8 16h4"
};
const styleIcon:Record<string,string>={
  todo:"M3 6l2 2 4-4M13 6h8M3 14h6v6H3zM13 17h8",
  rating:"m12 2 3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1Z",
  color:"M12 2Q4 11 4 14a8 8 0 0 0 16 0Q20 11 12 2ZM8 14q0 3 3 4",
  time:"M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0M12 6v6l4 2",datetime:"M3 5h18v8M3 5v16h9M3 10h12M8 3v4M16 3v4M22 17a5 5 0 1 0-10 0 5 5 0 0 0 10 0M17 14v3l2 1",
  month:"M3 5h18v16H3zM3 10h18M8 3v4M16 3v4M7 14h2m3 0h2m3 0h1M7 17h2m3 0h2",
  week:"M3 5h18v16H3zM3 10h18M8 3v4M16 3v4M6 14h12v3H6z",
  otp:"M2 7h5v10H2ZM10 7h4v10h-4ZM17 7h5v10h-5Z",tags:"M3 3h9l9 9-9 9-9-9ZM8 7v1",
  tree:"M4 4h5v5H4ZM14 10h6v4h-6Zm0 8h6v4h-6ZM6 9v11h8M6 12h8",
  transfer:"M2 4h5v16H2ZM17 4h5v16h-5ZM9 9h6l-2-2m2 8H9l2 2",
  tabs:"M3 18h18M4 14V6h7v8m3 0V8h6v6",breadcrumb:"m3 9 3 3-3 3M10 9l3 3-3 3m7-6 3 3-3 3",
  steps:"M7 12a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0Zm10 0a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0ZM7 12h10",
  pagination:"m6 9-3 3 3 3M18 9l3 3-3 3M9 7h6v10H9Z",collapse:"M3 4h18v16H3zM3 12h18M6 8h5M15 7l2 2 2-2M6 16h10",
  timeline:"M5 4v16M3 6h4M3 12h4M3 18h4M11 6h9m-9 6h6m-6 6h9",
  spinner:"M12 3a9 9 0 1 0 9 9",divider:"M2 12h6m8 0h6m-10-5v10"
};

const marks={
  up:"m6 15 6-6 6 6",down:"m6 9 6 6 6-6",
  picture:"M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M16 8h.1",
  browser:"M2 4h20v16H2zM2 10h20M5 7h.1M8 7h.1M12 7h7",
  phone:"M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2M11 5h2M10 19h4",
  windows:"M2 4h20v16H2zM2 10h20M10 7h1M14 7h1M18 7h.1",
  web:"M2 4h20v16H2zM2 8h20M5 6h.1M8 6h.1M9 11l-3 3 3 3M15 11l3 3-3 3M13 11l-2 6",
  left:"M3 4h18v16H3zM9 4v16",
  bottom:"M3 4h18v16H3zM3 14h18",
  more:"M5 12h.1M12 12h.1M19 12h.1",
  assets:"m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5",
  controls:"M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 18h7m-3.5-3.5v7",
  search:"M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0Zm-2 5 5 5",
  trash:"M3 6h18M9 6V3h6v3M6 6l1 14h10l1-14M10 10v6m4-6v6",
  close:"M6 6l12 12M18 6 6 18",
  add:"M12 4v16M4 12h16",
  pencil:"M4 16L17 3l4 4L8 20l-5 1z M14 6l4 4",
  filter:"M3 5h18M6 12h12M10 19h4",
  code:"m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"
};
function glyph(d:string){
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d",d);
  svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.append(path);
  return svg;
}

export function controlGlyph(kind:InsertKind|"variable"|"hotspot",variant=""){
  return glyph(styleIcon[variant]??(kind==="variable"||kind==="hotspot"?icons.display:icons[kind]));
}
export function panelGlyph(mark:keyof typeof marks){return glyph(marks[mark]);}
export function panelSearch(input:HTMLInputElement){
  const field=el("div","","mc-panel-search");
  field.append(panelGlyph("search"),input);return field;
}
