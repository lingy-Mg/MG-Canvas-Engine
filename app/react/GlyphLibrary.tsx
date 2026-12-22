
export function HeaderGlyph({name}:{name:string}){
  return <svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href={"#glyph-"+name}/></svg>;
}
