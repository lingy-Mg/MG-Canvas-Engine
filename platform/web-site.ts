import {parse,type AnyNode,type Identifier} from "acorn";
import {encodeBase64} from "./project.ts";
import {htmlPath} from "../core/web.ts";

export const webRoot="https://web.invalid/";
export function projectURL(path:string){
  return webRoot+path.split("/").map(encodeURIComponent).join("/");
}
export function projectPath(address:string){
  try{
    const url=new URL(address);
    if(url.origin+"/"!==webRoot)return;
    const path=decodeURIComponent(url.pathname.slice(1));
    return path.endsWith("/")||!path?path+"index.html":path;
  }catch{return;}
}

const mimeTypes:Record<string,string>={
  jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",gif:"image/gif",svg:"image/svg+xml",webp:"image/webp",avif:"image/avif",
  ico:"image/x-icon",bmp:"image/bmp",woff:"font/woff",woff2:"font/woff2",ttf:"font/ttf",otf:"font/otf",
  mp4:"video/mp4",webm:"video/webm",mp3:"audio/mpeg",wav:"audio/wav",ogg:"audio/ogg",wasm:"application/wasm",
  js:"text/javascript",mjs:"text/javascript",css:"text/css",json:"application/json",txt:"text/plain",csv:"text/csv",
  html:"text/html",htm:"text/html",xml:"application/xml"
};
function data(mime:string,bytes:Uint8Array){
  return "data:"+mime+";base64,"+encodeBase64(bytes);
}
function absolute(value:string,base:string){
  try{return new URL(value,base).href;}catch{return value;}
}

// Data modules have no hierarchical base. Preserve the source module's own
// URL for imports, including cycles and new URL("./data", import.meta.url).
export function moduleSource(source:string,base:string){
  if(!/\b(import|export|location)\b/.test(source))return source;
  const edits:{start:number;end:number;text:string}[]=[];
  // The iframe location itself is about:srcdoc or the native frame address.
  // Only translate references to the browser's location, never object keys,
  // comments, strings or a project-defined local named "location".
  let shadowed=false;
  const locations:{start:number;end:number;text:string}[]=[];
  function noteLocation(node:Identifier,parent?:AnyNode){
    if(!parent)return;
    if(parent.type==="MemberExpression"&&parent.property===node&&!parent.computed)return;
    if(parent.type==="Property"&&parent.key===node&&!parent.computed&&!parent.shorthand)return;
    if("id" in parent&&parent.id===node||"params" in parent&&parent.params.includes(node)||
       "local" in parent&&parent.local===node||"shorthand" in parent&&parent.shorthand||
       parent.type==="AssignmentPattern"||parent.type==="RestElement"){shadowed=true;return;}
    if(parent.type==="MemberExpression"&&parent.object===node||parent.type==="AssignmentExpression"||
       parent.type==="NewExpression"||parent.type==="CallExpression")
      locations.push({start:node.start,end:node.end,text:"globalThis.__mgWebLocation"});
  }
  function walk(node:any,parent?:any){
    if(!node||typeof node!=="object")return;
    if(node.type==="MemberExpression"&&!node.computed&&node.property.name==="location"&&
      node.object.type==="Identifier"&&["window","document","self","globalThis"].includes(node.object.name)){
      edits.push({start:node.start,end:node.end,text:"globalThis.__mgWebLocation"});
      return;
    }
    if(node.type==="Identifier"&&node.name==="location"){noteLocation(node,parent);return;}
    if(node.type==="MemberExpression"&&node.object?.type==="MetaProperty"&&node.object.meta.name==="import"&&node.property.name==="url"){
      edits.push({start:node.start,end:node.end,text:JSON.stringify(base)});
      return;
    }
    if(node.source&&["ImportDeclaration","ImportExpression","ExportNamedDeclaration","ExportAllDeclaration"].includes(node.type)){
      const spec=node.source.value;
      if(typeof spec==="string"&&/^\.{0,2}\//.test(spec)){
        edits.push({start:node.source.start,end:node.source.end,text:JSON.stringify(absolute(spec,base))});
      }
    }
    for(const value of Object.values(node)){
      if(Array.isArray(value))value.forEach(child=>walk(child,node));
      else if(value&&typeof value==="object"&&"type" in value)walk(value,node);
    }
  }
  try{walk(parse(source,{sourceType:"module",ecmaVersion:"latest",allowHashBang:true,allowReturnOutsideFunction:true}));}catch{return source;}
  if(!shadowed)edits.push(...locations);
  for(const edit of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,edit.start)+edit.text+source.slice(edit.end);
  return source;
}

// Serialized into the sandbox. No references to parent globals or app APIs.
function guest(files:Record<string,string>,address:string,redirect:string,delay:number,token:string){
  const current=new URL(address),root=current.origin;
  // This function is serialized into the sandbox. Only the guest end of a
  // fresh port survives here. There is no reference to the editor or its DOM.
  if(token){
    const channel=new MessageChannel(),port=channel.port1;
    type Listener=(data:unknown)=>void;
    const listeners=new Map<string,Set<Listener>>();
    function publish(type:string,name:string,data:unknown){
      if(typeof name!=="string"||!name.trim()||name.length>128)throw Error("Invalid event name");
      const packet=JSON.stringify({type,name,data});
      if(packet.length>65536)throw Error("Message too large");
      port.postMessage(packet);
    }
    Object.defineProperty(window,"mgCanvas",{value:Object.freeze({
      emit(name:string,data:unknown=null){publish("message",name,data);},
      postMessage(data:unknown){publish("message","message",data);},
      on(name:string,listener:Listener){
        const handlers=listeners.get(name)??new Set<Listener>();
        listeners.set(name,handlers);handlers.add(listener);
        return ()=>{handlers.delete(listener);if(!handlers.size)listeners.delete(name);};
      }
    })});
    port.onmessage=e=>{
      const {name,data}=JSON.parse(e.data);
      for(const listener of [...listeners.get(name)??[]])listener(data);
    };
    addEventListener("DOMContentLoaded",()=>parent.postMessage({webConnect:token},"*",[channel.port2]),{once:true});
    addEventListener("click",e=>{
      if(!e.isTrusted||!(e.target instanceof Element))return;
      const el=e.target.closest("[data-mg-event],button,a,input[type=button],input[type=submit]");
      if(!el||el instanceof HTMLInputElement&&["password","file","hidden"].includes(el.type))return;
      const name=el.getAttribute("data-mg-event")||el.id||el.getAttribute("name")||el.localName;
      if(name.length<=128)publish("click",name,el.getAttribute("value")??null);
    },true);
    addEventListener("change",e=>{
      const el=e.target;
      if(!e.isTrusted||!(el instanceof HTMLInputElement||el instanceof HTMLSelectElement||el instanceof HTMLTextAreaElement))return;
      if(el instanceof HTMLInputElement&&["password","file","hidden"].includes(el.type))return;
      const name=el.getAttribute("data-mg-event")||el.id||el.name;
      const value=el instanceof HTMLInputElement&&el.type==="checkbox"?el.checked:
        el instanceof HTMLSelectElement&&el.multiple?Array.from(el.selectedOptions,o=>o.value):el.value;
      if(name.trim()&&name.length<=128&&JSON.stringify(value).length<=64000)publish("change",name,value);
    },true);
  }
  function resolve(input:string){
    const url=new URL(input,document.baseURI);
    if(url.origin!==root)return;
    const path=decodeURIComponent(url.pathname.slice(1));
    return Object.hasOwn(files,path)?files[path]:undefined;
  }
  function go(input:string,replace=false){
    const url=new URL(input,document.baseURI);
    if(url.origin!==root)return;
    if(url.hash&&url.href.split("#")[0]===address.split("#")[0]){
      const oldURL=current.href;
      current.hash=url.hash;
      document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView();
      if(oldURL!==current.href)dispatchEvent(new HashChangeEvent("hashchange",{oldURL,newURL:current.href}));
      return;
    }
    parent.postMessage({webPage:url.href,webReplace:replace},"*");
  }
  const virtual=new Proxy(current,{
    get(url,key){
      if(key==="assign")return (value:string)=>go(value);
      if(key==="replace")return (value:string)=>go(value,true);
      if(key==="reload")return ()=>go(address,true);
      const value=Reflect.get(url,key);
      return typeof value==="function"?value.bind(url):value;
    },
    set(url,key,value){
      if(key==="href")go(value);
      else{
        const next=new URL(url.href);
        Reflect.set(next,key,value);go(next.href);
      }
      return true;
    }
  });
  Object.defineProperty(window,"__mgWebLocation",{get:()=>virtual,set:value=>go(value)});
  addEventListener("click",event=>{
    const link=event.target instanceof Element&&event.target.closest("a[href],area[href]");
    if(!link||event.defaultPrevented)return;
    event.preventDefault();go(link.getAttribute("href")!);
  });
  addEventListener("submit",event=>{
    if(!(event.target instanceof HTMLFormElement)||event.defaultPrevented)return;
    event.preventDefault();
    if(event.target.method==="get"){
      const url=new URL(event.target.getAttribute("action")||address,document.baseURI);
      for(const [key,value] of new FormData(event.target))if(typeof value==="string")url.searchParams.set(key,value);
      go(url.href);
    }
  });
  addEventListener("keydown",event=>{
    if(event.key==="Escape"&&!event.isComposing&&!event.defaultPrevented)parent.postMessage({webExit:true},"*");
  });
  addEventListener("DOMContentLoaded",()=>{
    const hash=new URL(address).hash;
    if(hash)document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
    if(redirect)setTimeout(()=>go(redirect,true),delay);
  });
  const nativeFetch=window.fetch.bind(window);
  window.fetch=(input,options)=>{
    const raw=input instanceof Request?input.url:String(input);
    const resource=resolve(raw);
    if(resource)return nativeFetch(resource,options);
    if(new URL(raw,document.baseURI).origin===root)return Promise.resolve(new Response(null,{status:404}));
    return nativeFetch(input,options);
  };
  const open=XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open=function(method:string,url:string|URL,async:boolean=true,user?:string,password?:string){
    open.call(this,method,resolve(String(url))??url,async,user,password);
  };
  for(const proto of [HTMLImageElement.prototype,HTMLMediaElement.prototype,HTMLSourceElement.prototype,HTMLScriptElement.prototype]){
    const descriptor=Object.getOwnPropertyDescriptor(proto,"src");
    if(descriptor?.set)Object.defineProperty(proto,"src",{...descriptor,set(value){descriptor.set!.call(this,resolve(value)??value);}});
  }
}

// Without a live session token, show local markup and resources only. The
// original bytes stay in the vault for an explicit "Load page" action.
export function sitePage(files:ReadonlyMap<string,Uint8Array>,address:string,missing?:(path:string)=>void,token?:string){
  const path=projectPath(address),page=path&&files.get(path);
  if(!path||!htmlPath(path)||!page)throw new Error("未找到网页文件 · "+(path||""));
  const doc=document.implementation.createHTMLDocument("");
  doc.documentElement.innerHTML=new TextDecoder().decode(page);
  const base=absolute(doc.querySelector("base[href]")?.getAttribute("href")??address,address);
  const redirect=doc.querySelector('meta[http-equiv="refresh" i]')?.getAttribute("content")?.match(/^\s*([\d.]+)\s*;\s*url\s*=\s*['"]?([^"']+)/i);
  doc.querySelectorAll('base,meta[http-equiv="refresh" i],meta[http-equiv="content-security-policy" i]').forEach(node=>node.remove());
  if(!token)doc.querySelectorAll("script").forEach(node=>node.remove());
  const encoded:Record<string,string>=Object.create(null),imports:Record<string,string>=Object.create(null);
  const encoder=new TextEncoder(),decoder=new TextDecoder();
  for(const [name,bytes] of files){
    const mime=mimeTypes[name.split(".").pop()!.toLowerCase()]||"application/octet-stream";
    encoded[name]=data(mime,bytes);
    if(token&&mime==="text/javascript"){
      const url=projectURL(name);
      imports[url]=data(mime,encoder.encode(moduleSource(decoder.decode(bytes),url)));
    }
  }
  const cssStack=new Set<string>(),cssCache=new Map<string,string>();
  let expanded=0;
  function embed(content:string){
    // Put a bound on repeated inclusions from cyclic or highly nested styles.
    expanded+=content.length;
    if(expanded>160*1024*1024)throw new Error("网页引用的资源过多。");
    return content;
  }
  function asset(ref:string,from:string){
    if(!ref||ref.startsWith("#"))return ref;
    const url=absolute(ref,from),key=projectPath(url);
    if(!key)return ref;
    if(!files.has(key)){
      missing?.(key);
      return "data:"+(mimeTypes[key.split(".").pop()!.toLowerCase()]||"application/octet-stream")+",";
    }
    if(/\.css$/i.test(key)){
      const cached=cssCache.get(key);
      if(cached)return embed(cached);
      if(cssStack.has(key)||cssStack.size>=24)return "";
      cssStack.add(key);
      const body=stylesheet(decoder.decode(files.get(key)),url);
      cssStack.delete(key);
      const css=data("text/css",encoder.encode(body));
      cssCache.set(key,css);
      return embed(css);
    }
    return embed((imports[projectURL(key)]??encoded[key])+new URL(url).hash);
  }
  function stylesheet(css:string,from:string):string{
    return css.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)|@import\s+["']([^"']+)["']/gi,
      (_match,a,b,c,d)=> (d?"@import ":"")+"url("+JSON.stringify(asset((a??b??c??d).trim(),from))+")");
  }
  function rewriteElement(node:Element){
    for(const attr of node.getAttributeNames())if(attr.startsWith("on")){
      if(token)node.setAttribute(attr,moduleSource(node.getAttribute(attr)!,base));
      else node.removeAttribute(attr);
    }
    for(const attr of ["src","poster",...(node.localName==="object"?["data"]:[]),
      ...(["link","image","use"].includes(node.localName)?["href","xlink:href"]:[])]){
      const value=node.getAttribute(attr);
      if(value){node.setAttribute(attr,asset(value,base));node.removeAttribute("integrity");}
    }
    if(node.hasAttribute("style"))node.setAttribute("style",stylesheet(node.getAttribute("style")!,base));
    if(node.localName==="style")node.textContent=stylesheet(node.textContent??"",base);
    if(node.hasAttribute("srcset")&&!node.getAttribute("srcset")!.includes("data:"))
      node.setAttribute("srcset",node.getAttribute("srcset")!.split(",").map(v=>v.trim().replace(/^\S+/,s=>asset(s,base))).join(", "));
    if(node.localName==="script"&&!node.hasAttribute("src")&&/^(?:module|(?:text|application)\/(?:java|ecma)script)?$/i.test(node.getAttribute("type")??""))
      node.textContent=moduleSource(node.textContent??"",base);
  }
  for(const node of doc.querySelectorAll("*"))rewriteElement(node);
  const policy=doc.createElement("meta");
  policy.httpEquiv="Content-Security-Policy";
  const scripts=token?"'unsafe-inline' data: blob:":"'none'";
  policy.content="default-src 'none'; base-uri https://web.invalid; script-src "+scripts+"; style-src 'unsafe-inline' data:; img-src data: blob:; media-src data: blob:; connect-src data: blob:; font-src data:; form-action 'none'";
  const baseElement=doc.createElement("base");baseElement.href=base;
  if(token){
    const map=doc.createElement("script");map.type="importmap";map.textContent=JSON.stringify({imports}).replaceAll("<","\\u003c");
    const startup=doc.createElement("script");
    const args=JSON.stringify([encoded,address,redirect?.[2]??"",Number(redirect?.[1]??0)*1000,token]).replaceAll("<","\\u003c");
    startup.textContent="("+guest.toString()+")(..."+args+")";
    doc.head.prepend(map,startup);
  }
  // Assemble the base element only in the serialized guest. Even an inert
  // document constructed by the native workbench inherits its base-uri policy.
  doc.head.prepend(policy);
  return "<!doctype html>"+doc.documentElement.outerHTML.replace(policy.outerHTML,()=>policy.outerHTML+baseElement.outerHTML);
}
