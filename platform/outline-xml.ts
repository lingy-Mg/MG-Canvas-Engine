export function decodeOutlineText(bytes:Uint8Array,xml=false){
  const [a,b]=bytes;
  const utf16le=a===0xff&&b===0xfe||xml&&a===0x3c&&b===0;
  const utf16be=a===0xfe&&b===0xff||xml&&a===0&&b===0x3c;
  const declaration=xml?new TextDecoder().decode(bytes.subarray(0,256)).match(/^\s*<\?xml\s[^?]*\bencoding\s*=\s*["']([^"']+)["']/i)?.[1]:undefined;
  try{return new TextDecoder(utf16le?"utf-16le":utf16be?"utf-16be":declaration??"utf-8",{fatal:true}).decode(bytes);}
  catch{throw new Error("文件的文字编码无效或不受支持。");}
}

export function parseOutlineXml(source:string):Element{
  if(/<!DOCTYPE\b/i.test(source))throw new Error("大纲文件中的 XML 不支持文档类型声明。");
  const parsed=new DOMParser().parseFromString(source,"application/xml"),root=parsed.documentElement;
  // Chromium can insert the error element into a partially parsed document.
  const error=Array.from(parsed.getElementsByTagNameNS("*","parsererror")).some(element=>
    element.namespaceURI==="http://www.w3.org/1999/xhtml"||element.namespaceURI==="http://www.mozilla.org/newlayout/xml/parsererror.xml");
  if(!root||root.localName==="parsererror"||error){
    throw new Error("大纲文件中的 XML 无法读取。");
  }
  return root;
}

export function xmlChildren(parent:Element|undefined,name:string){
  return Array.from(parent?.children??[]).filter(child=>child.namespaceURI===parent?.namespaceURI&&child.localName===name);
}

export function xmlChild(parent:Element|undefined,name:string){
  return xmlChildren(parent,name)[0];
}
