export const shareNameLimit=24;

/** Validate both the local draft and names supplied by other participants. */
export function shareName(value:unknown):string|undefined{
  if(typeof value!=="string"||value.length>shareNameLimit*2)return;
  const name=value.trim();
  if(!/[^\s\p{Default_Ignorable_Code_Point}\p{M}]/u.test(name)||
    /[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(name)||Array.from(name).length>shareNameLimit)return;
  return name;
}
