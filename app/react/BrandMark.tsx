import {HeaderGlyph} from "./HeaderCanvasActions.tsx";

// The offline build embeds the mark in the icon link. The desktop build serves it locally.
const icon=document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href;

export function BrandMark(){
  return <img className="brand-mark" src={icon} alt="" width={24} height={24}/>;
}

/** A short diagram for quiet spaces. Keep the interactive workbench free of decorative marks. */
export function BrandDiagram(){
  return <div className="brand-diagram" aria-hidden="true">
    <span><HeaderGlyph name="document"/></span><i/><BrandMark/><i/><span><HeaderGlyph name="mind"/></span>
  </div>;
}
