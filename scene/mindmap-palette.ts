import {canvasThemes,mixHexColor,type WorkspaceTheme} from "../platform/theme.ts";

// Pair each light-canvas line with its brighter accent. The accent also
// carries the branch on dark canvases, keeping both themes in the same hue.
function palette(root:string,darkStroke:string,branches:readonly [line:string,accent:string][]){
  const surface=canvasThemes.dark.bg;
  return {
    light:{root:{fill:root,stroke:root},branches:branches.map(([line,accent])=>{
      const secondary=mixHexColor("#ffffff",accent,.22);
      return {line,detailInk:mixHexColor(line,"#000000",.36),
        primary:{fill:accent,stroke:accent},
        secondary:{fill:secondary,stroke:secondary}};
    })},
    dark:{root:{fill:mixHexColor(surface,darkStroke,.24),stroke:darkStroke},branches:branches.map(([,line])=>({
      line,detailInk:mixHexColor(line,"#ffffff",.48),
      primary:{fill:mixHexColor(surface,line,.19),stroke:mixHexColor(surface,line,.76)},
      secondary:{fill:mixHexColor(surface,line,.06),stroke:mixHexColor(surface,line,.58)},
    }))},
  };
}

const mindColors={
  spectrum:palette("#5244a6","#c0acea",[
    ["#df4646","#ff6d6d"],["#ce661f","#ffa169"],["#a77713","#f4ca65"],
    ["#15957d","#81dfcf"],["#1289bd","#6ccefa"],["#a153cd","#d88ae9"],
  ]),
  indigo:palette("#3657a0","#91afe8",[
    ["#4b70b3","#8bacf0"],["#7256a6","#b99ae9"],["#267b71","#67c9ba"],
    ["#a85173","#eb93b5"],["#8a622d","#e0b56f"],["#526e8f","#9cb5db"],
  ]),
  mint:palette("#14695e","#7cd1be",[
    ["#2c806d","#78cbb4"],["#3f789f","#8cc3e4"],["#8a732f","#dbc36f"],
    ["#56759f","#a0b9ea"],["#885a96","#d4a8da"],["#4b7955","#94c999"],
  ]),
  warm:palette("#994726","#ecb58f",[
    ["#a05c3c","#efae89"],["#8c6728","#dbb36b"],["#a05272","#e695b4"],
    ["#746b58","#beb29a"],["#81599b","#c9a4e8"],["#3f776e","#84c7bb"],
  ]),
};

export function mindPalette(theme?:string,workspace:WorkspaceTheme="light"){
  const colors=theme&&Object.hasOwn(mindColors,theme)?mindColors[theme as keyof typeof mindColors]:mindColors.indigo;
  return colors[workspace];
}
