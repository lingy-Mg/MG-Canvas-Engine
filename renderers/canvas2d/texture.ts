import {contrastInk,mixHexColor,type WorkspaceTheme} from "../../platform/theme.ts";

export const textureKinds=["paper","watercolor","kraft","linen","sand"] as const;
export type TextureKind=typeof textureKinds[number];
export type CanvasTexture=Readonly<{id:string;tile:HTMLCanvasElement;scale:number;opacity:number;average?:string;alpha?:number}>;
export type CanvasSurface=Readonly<{color?:string;texture?:CanvasTexture}>;

// Averages are sampled once on image import. Transparent areas reveal the chosen paper.
export function surfaceTone(color:string,texture?:CanvasTexture){
  return texture?.average?mixHexColor(color,texture.average,texture.opacity*(texture.alpha??1)):color;
}
export function surfaceTheme(workspace:WorkspaceTheme,surface?:CanvasSurface):WorkspaceTheme{
  if(!surface?.color)return workspace;
  return contrastInk(surfaceTone(surface.color,surface.texture))==="#fff"?"dark":"light";
}
export function surfaceGrid(tone:string){
  const ink=contrastInk(tone);
  return mixHexColor(tone,ink,ink==="#000" ? .16 : .18);
}

const side=256;
const tiles=new Map<TextureKind,HTMLCanvasElement>();

// Seeded, periodic height fields. Every octave and embossing sample wraps at
// the same boundary, so the edges meet even when the tile is enlarged.
export function texturePixels(kind:TextureKind){
  let seed=4517;
  const noise=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/2147483648-1;
  const field=Float32Array.from({length:side*side},noise);
  const sample=(x:number,y:number)=>field[(y&(side-1))*side+(x&(side-1))];
  const smooth=(v:number)=>v*v*(3-2*v);
  function layer(x:number,y:number,w:number,h=w){
    const left=Math.floor(x/w)*w,top=Math.floor(y/h)*h;
    const u=smooth((x-left)/w),v=smooth((y-top)/h);
    return (sample(left,top)*(1-u)+sample(left+w,top)*u)*(1-v)+
      (sample(left,top+h)*(1-u)+sample(left+w,top+h)*u)*v;
  }
  const grain=(x:number,y:number)=>layer(x,y,4)*.65+layer(x,y,2)*.35;
  const data=new Uint8ClampedArray(side*side*4);
  for(let y=0;y<side;y++)for(let x=0;x<side;x++){
    const n=sample(x,y),i=(y*side+x)*4;
    let value:number;
    switch(kind){
      case "paper":
        value=26*n+16*layer(x,y,16,2)+10*layer(x,y,8)+7*layer(x,y,32);
        break;
      case "watercolor":{
        const relief=grain(x+1,y+1)-grain(x-1,y-1);
        value=relief*56+15*n+14*layer(x,y,16);
        break;
      }
      case "kraft":{
        const pulp=layer(x,y,8,2);
        value=34*n+22*pulp+18*layer(x,y,32)-(pulp<-.7?48:0);
        break;
      }
      case "linen":{
        const warp=(x&3)-1.5,weft=(y&3)-1.5,over=((x^y)&4)===0;
        value=(over?warp:weft)*24+(over?weft:warp)*9+12*n+12*layer(x,y,2,32);
        break;
      }
      case "sand":
        value=n*48+(n>.88?52:n<-.88?-52:0)+8*layer(x,y,4);
        break;
    }
    // Both light and dark fibres are useful on arbitrary paper colors.
    const light=value>0;
    data[i]=light?255:kind==="kraft"?86:22;
    data[i+1]=light?255:kind==="kraft"?43:23;
    data[i+2]=light?(kind==="kraft"?202:255):kind==="kraft"?12:26;
    data[i+3]=Math.abs(value);
  }
  return data;
}

export function textureTile(kind:TextureKind){
  const cached=tiles.get(kind);
  if(cached)return cached;
  const tile=document.createElement("canvas");
  tile.width=tile.height=side;
  const ctx=tile.getContext("2d")!;
  ctx.putImageData(new ImageData(texturePixels(kind),side,side),0,0);
  tiles.set(kind,tile);
  return tile;
}
