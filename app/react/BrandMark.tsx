import {HeaderGlyph} from "./HeaderCanvasActions.tsx";

// The offline build embeds the mark in the icon link. The desktop build serves it locally.
const icon=document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href;

export function BrandMark(){
  return <img className="brand-mark" src={icon} alt="" width={24} height={24}/>;
}

/** 图个明白. Align the small counters to the Windows toolbar's 1× pixel grid. */
export function BrandWordmark(){
  return <svg className="brand-wordmark" aria-hidden="true" width="73" height="19" viewBox="0 0 73 19"
    fill="currentColor" fillRule="evenodd">
    {/* 图 */}
    <path d="M2.5 2h11A2.5 2.5 0 0 1 16 4.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 0 15.5v-11A2.5 2.5 0 0 1 2.5 2ZM2.2 4v12h11.6V4Z"/>
    <path d="M6 3.7 8.2 4l-.8 1h5v1.5q-1 1.2-2.3 2 1.6.5 4 .7l-.9 1.7q-3.1-.4-5.2-1.4-2 1-5.2 1.5L2 9.3q2.4-.3 3.9-.9l-1.1-.9-1.2.8-1.3-1.4Q4.5 5.8 6 3.7ZM6.3 6.4 8 7.6l1.8-1.2Z"/>
    <path d="m5.4 10.6 5.9.7-.4 1.5-5.9-.8ZM4.2 13l8 .9-.4 1.6-8-1Z"/>
    {/* 个 */}
    <path d="M19 9.4Q23.8 7 26.5 3 29.2 7 34 9.4" fill="none" stroke="currentColor" strokeWidth="2.9" strokeLinecap="round" strokeLinejoin="round"/>
    <rect x="25" y="8.3" width="3" height="10" rx="1.5"/>
    {/* 明 */}
    <path d="M39 3h3q2 0 2 2v8.5q0 2-2 2h-3q-2 0-2-2V5q0-2 2-2Zm.2 2.2v3h2.6v-3Zm0 5.1v3h2.6v-3Z"/>
    <path d="M46.2 4q0-2 2-2H53q2 0 2 2v11.5q0 2.6-2.6 2.6h-2.2l-.7-2.4h2.2q.8 0 .8-.8V13h-4.2q-.6 3.1-2.7 5.6l-2.3-1.5q2.9-3 2.9-8.1Zm2.4.2v2.3h3.9V4.2Zm0 4.4-.1 2.3h4V8.6Z"/>
    {/* 白 */}
    <path fill="var(--brand)" d="M62.8 1a1.5 1.5 0 1 1 2.6 1.5l-1.7 3h-3.5Z"/>
    <path d="M59.5 4h11Q73 4 73 6.5v9q0 2.5-2.5 2.5h-11Q57 18 57 15.5v-9Q57 4 59.5 4Zm.1 2.3v3.5h10.8V6.3Zm0 5.8v3.6h10.8v-3.6Z"/>
  </svg>;
}

/** A short diagram for quiet spaces. Keep the interactive workbench free of decorative marks. */
export function BrandDiagram(){
  return <div className="brand-diagram" aria-hidden="true">
    <span><HeaderGlyph name="document"/></span><i/><BrandMark/><i/><span><HeaderGlyph name="mind"/></span>
  </div>;
}
