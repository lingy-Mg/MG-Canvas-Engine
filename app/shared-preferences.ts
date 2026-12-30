// Only the active workspace's registered preferences cross the collaboration
// channel. Never enumerate localStorage, preset libraries or native paths.
type Binding={read:()=>string;apply:(value:string)=>void};
export type PreferenceValues=Record<string,string>;

export class SharedPreferences{
  private bindings=new Map<string,Binding>();
  private listeners=new Set<()=>void>();
  bind(key:string,read:Binding["read"],apply:Binding["apply"]){
    this.bindings.set(key,{read,apply});
  }
  changed=()=>{for(const listener of this.listeners)listener();};
  snapshot(){
    return Object.fromEntries(Array.from(this.bindings,([key,{read}])=>[key,read()]));
  }
  // Coalesce slider input and send only changed fields, especially when the
  // current background includes a flattened texture.
  follow(send:(changes:PreferenceValues)=>void){
    const previous=this.snapshot();
    send({...previous});
    let timer:ReturnType<typeof setTimeout>|undefined;
    const flush=()=>{
      timer=undefined;
      const changes:PreferenceValues={};
      for(const [key,{read}] of this.bindings){
        const value=read();
        if(previous[key]!==value)changes[key]=previous[key]=value;
      }
      if(Object.keys(changes).length)send(changes);
    };
    const schedule=()=>{timer??=setTimeout(flush,60);};
    this.listeners.add(schedule);
    return ()=>{clearTimeout(timer);this.listeners.delete(schedule);};
  }
  receive(values:unknown){
    if(!values||typeof values!=="object"||Array.isArray(values))throw Error("Invalid preferences");
    for(const [key,binding] of this.bindings){
      if(!Object.hasOwn(values,key))continue;
      const value=Reflect.get(values,key);
      if(typeof value!=="string"||value.length>(key==="texture"?1_600_000:262144))throw Error("Invalid preference");
      binding.apply(value);
    }
  }
}
