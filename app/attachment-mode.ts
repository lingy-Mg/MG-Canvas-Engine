const key="mgcanvas.attachment-mode";
let session=false;
export function referenceMode(){
  try{return localStorage.getItem(key)==="link";}catch{return session;}
}
export function setReferenceMode(link:boolean){
  session=link;
  try{localStorage.setItem(key,link?"link":"embed");}catch{}
  window.dispatchEvent(new Event(key));
}
export function subscribeAttachmentMode(refresh:()=>void){
  window.addEventListener("storage",refresh);
  window.addEventListener(key,refresh);
  return ()=>{
    window.removeEventListener("storage",refresh);
    window.removeEventListener(key,refresh);
  };
}
