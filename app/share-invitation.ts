import type {ShareView} from "./desktop-sharing.ts";

export function webAddresses({info,manual,mapping}:ShareView){
  if(!info?.webToken||mapping?.state==="starting"||mapping?.state==="stopping"||manual&&!manual.applied)return [];
  const external=manual?.applied?.forward.address??(mapping?.state==="active"?mapping.external.ip+":"+mapping.external.port:undefined);
  const lan=info.ips.filter(ip=>!/^fe[89ab][\da-f]:/i.test(ip))
    .map(ip=>(ip.includes(":")?"["+ip+"]":ip)+":"+info.port);
  return external?[external,...lan.filter(address=>address!==external)]:lan;
}

export function invitationLink(state:ShareView,web=false){
  const {manual,mapping,info,webAddress}=state;
  if(web){
    const addresses=webAddresses(state);
    const address=webAddress&&addresses.includes(webAddress)?webAddress:addresses[0];
    return address?"http://"+address+"/join#"+info!.webToken:undefined;
  }
  if(mapping?.state==="starting"||mapping?.state==="stopping")return;
  if(manual)return manual.applied?.link;
  return mapping?.state==="active"?mapping.link:info?.link;
}
