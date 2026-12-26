import type {CardBlock,CardGlyphs,CardLayout} from "./card-content.ts";
import {jsonBlock,jsonTokens,type JsonNode,type JsonTable,type JsonView} from "./json-document.ts";
import {textRows} from "./text-layout.ts";

export type JsonBranch={x:number;y:number;size:number;offset:number;collapsed:boolean};
export type JsonControls={start:number;mode:JsonView;table:boolean;branches:JsonBranch[]};
export const jsonHeaderHeight=40;
type Band=CardLayout["bands"][number];
type Piece={text:string;at:number;color?:string};
const key="#20569e",string="#146448",number="#904609",literal="#793d99",muted="#58677a";
export const darkJsonInk:Readonly<Record<string,string>>={
  [key]:"#9bc6ff",[string]:"#91dfba",[number]:"#ffc788",[literal]:"#e3b3ff",[muted]:"#c1c8d4"
};
const syntax=(s:string)=>s[0]==='"'?string:/^[-\d]/.test(s)?number:/^(true|false|null)$/.test(s)?literal:undefined;

/** All three views are canvas glyphs with source positions. The DOM owns only
 * the buttons. This keeps zoom, printing, clipping and offline exports in sync. */
export function layoutJsonBlock(label:string,block:CardBlock,box:{x:number;y:number;width:number},
  font:string,size:number,measure:(s:string)=>number,glyphs:CardGlyphs[],bands:Band[]){
  const parsed=jsonBlock(label,block);
  if(!parsed)return;
  const {root,tables,mode,folded}=parsed;
  const controls:JsonControls={start:block.start,mode,table:!!tables.length,branches:[]};
  const line=Math.ceil(size*1.55),padding=Math.min(14,box.width*.06);
  const left=box.x+padding,room=Math.max(1,box.width-2*padding);
  let y=box.y+jsonHeaderHeight;
  function rule(x:number,top:number,width:number,height=.65){
    bands.push({kind:"rule",x,y:top,width,height});
  }
  function draw(text:string,at:number,x:number,baseline:number,color?:string,marker=false){
    const width=measure(text);
    glyphs.push({text,at,x,baseline,width,font,size,...(color&&{color}),...(marker&&{marker:true})});
    return width;
  }
  // Wrap on grapheme boundaries before splitting a line by token color.
  function row(parts:Piece[],x:number,top:number,width:number){
    const whole=parts.map(p=>p.text).join("");
    const lines=measure(whole)<=width?[whole]:textRows(whole,width,size,{measure});
    let index=0,from=0;
    for(const text of lines){
      let px=x,length=text.length;
      while(length>0){
        const part=parts[index],piece=part.text.slice(from,from+length);
        px+=draw(piece,part.at+from,px,top+line*.73,part.color);
        length-=piece.length;from+=piece.length;
        if(from===part.text.length){index++;from=0;}
      }
      top+=line;
    }
    return top;
  }
  function code(){
    const lines=label.slice(block.bodyStart,block.bodyEnd).split("\n");
    const gutter=room>size*10?measure(String(lines.length))+size:0;
    let at=block.bodyStart;
    for(const [i,lineText] of lines.entries()){
      const text=lineText.replaceAll("\t"," "),parts:Piece[]=[];
      if(gutter){
        const n=String(i+1);
        draw(n,at,left+gutter-size-measure(n),y+line*.73,muted,true);
      }
      let last=0;
      for(const match of jsonTokens(text)){
        const word=match[0],start=match.index;
        if(start>last)parts.push({text:text.slice(last,start),at:at+last});
        last=start+word.length;
        const color=word[0]==='"'&&/^\s*:/.test(text.slice(last))?key:syntax(word);
        parts.push({text:word,at:at+start,color});
      }
      y=row(parts,left+gutter,y,room-gutter);
      at+=lineText.length+1;
    }
  }
  function branch(node:JsonNode,depth:number,i:number){
    const {children,at,raw}=node,offset=at-block.bodyStart,collapsed=folded.has(offset);
    const indent=Math.min(depth*size*1.45,room*.52),x=left+indent;
    const gutter=Math.min(line,room*.24);
    const parts:Piece[]=[{text:node.key??(depth?"["+i+"]":"$"),at:node.keyAt??at,color:key}];
    if(children){
      parts.push({text:raw==="["?"  ["+children.length+"]":"  {"+children.length+"}",at,color:muted});
      if(children.length){
        const arrow=collapsed?"▸":"▾";
        draw(arrow,at,x+(gutter-measure(arrow))/2,y+line*.73,muted,true);
        controls.branches.push({x,y,size:gutter,offset,collapsed});
      }
    }else parts.push({text:": ",at},{text:raw,at,color:syntax(raw)});
    y=row(parts,x+gutter,y,room-indent-gutter);
    if(!children?.length||collapsed)return;
    const top=y;
    children.forEach((child,index)=>branch(child,depth+1,index));
    if(indent<room*.52)rule(x+gutter/2,top,.55,y-top);
  }
  function table({path,columns,rows,at}:JsonTable){
    // Split wide tables into column groups. Repeat the index so corresponding
    // records can be followed without squeezing text into single-character cells.
    const indexWidth=Math.min(room*.24,measure(String(rows.length))+size);
    const count=Math.max(1,Math.floor((room-indexWidth)/(size*6.4)));
    for(let first=0;first<columns.length;first+=count){
      const names=columns.slice(first,first+count);
      const cellWidth=(room-indexWidth)/names.length,pad=Math.min(7,cellWidth/8);
      y=row([{text:path,at,color:muted}],left,y,room)+5;
      const top=y;
      rule(left,y,room);
      for(let i=-1;i<rows.length;i++){
        const values=rows[i],n=i<0?"#":String(i+1);
        draw(n,at,left+indexWidth-measure(n)-pad,y+5+line*.73,muted,true);
        let bottom=y;
        for(const [j,name] of names.entries()){
          const field=values?.get(name);
          let text=i<0?JSON.stringify(name).slice(1,-1)||'""':"—",color:string|undefined=i<0?key:muted;
          if(field){
            text=field.children?Array.from(jsonTokens(label.slice(field.at,field.end)),m=>m[0]).join(""):
              field.raw.startsWith('"')?field.raw.slice(1,-1)||'""':field.raw;
            color=syntax(field.raw);
          }
          const x=left+indexWidth+j*cellWidth+pad;
          bottom=Math.max(bottom,row([{text,at:field?.at??at,color}],x,y+5,cellWidth-2*pad));
        }
        y=bottom+5;rule(left,y,room);
      }
      for(let j=0;j<names.length;j++)rule(left+indexWidth+j*cellWidth,top,.6,y-top);
      y+=10;
    }
  }
  if(box.width>=300&&size<=24)draw("JSON",block.bodyStart,left,box.y+jsonHeaderHeight/2+size*.34,key,true);
  rule(left,y,room);y+=8;
  if(mode==="code")code();
  else if(mode==="tree")branch(root,0,0);
  else tables.forEach(table);
  y+=10;
  bands.push({...box,kind:"code",height:y-box.y,bodyStart:block.bodyStart,bodyEnd:block.bodyEnd,rightPadding:34,json:controls});
  return y;
}
