// The offline build embeds the mark in the icon link. The desktop build serves it locally.
const icon=document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href;

export function BrandMark(){
  return <img className="brand-mark" src={icon} alt="" width={24} height={24}/>;
}
