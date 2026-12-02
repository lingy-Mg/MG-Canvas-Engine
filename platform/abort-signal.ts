export function abortOnEither(first:AbortSignal,second:AbortSignal):AbortSignal{
  if(typeof AbortSignal.any==="function")return AbortSignal.any([first,second]);
  if(first.aborted)return first;
  if(second.aborted)return second;
  const controller=new AbortController();
  for(const signal of [first,second]){
    signal.addEventListener("abort",()=>controller.abort(signal.reason),{once:true,signal:controller.signal});
  }
  return controller.signal;
}
