import {canvasThemes,mixHexColor,type WorkspaceTheme} from "../platform/theme.ts";

function lightPalette(fill:string,stroke:string,lines:readonly string[]){
  const surface=canvasThemes.light.bg;
  return {root:{fill,stroke},branches:lines.map(line=>{
    const primary=mixHexColor(surface,line,.26);
    const secondary=mixHexColor(surface,line,.105);
    return {line,primary:{fill:primary,stroke:mixHexColor(primary,line,.72)},
      secondary:{fill:secondary,stroke:mixHexColor(secondary,line,.5)}};
  })};
}

function darkPalette(stroke:string,lines:readonly string[]){
  const surface=canvasThemes.dark.bg;
  return {root:{fill:mixHexColor(surface,stroke,.07),stroke},branches:lines.map(line=>({
    line,primary:{fill:surface,stroke:mixHexColor(surface,line,.71)},
    secondary:{fill:surface,stroke:mixHexColor(surface,line,.56)},
  }))};
}

const mindColors={
  spectrum:{
    light:lightPalette("#c9bce9","#6b57a3",["#b84a5d","#aa612b","#8c7428","#287a65","#426fb3","#7255a8"]),
    dark:darkPalette("#c0acea",["#f092a0","#eda16c","#d9c570","#73c9ae","#8fb0f4","#bf9ff2"]),
  },
  indigo:{
    light:lightPalette("#aec5f2","#526faf",["#4b70b3","#7256a6","#267b71","#a85173","#8a622d","#526e8f"]),
    dark:darkPalette("#91afe8",["#8bacf0","#b99ae9","#67c9ba","#eb93b5","#e0b56f","#9cb5db"]),
  },
  mint:{
    light:lightPalette("#a8d9ce","#34796f",["#2c806d","#3f789f","#8a732f","#56759f","#885a96","#4b7955"]),
    dark:darkPalette("#7cd1be",["#78cbb4","#8cc3e4","#dbc36f","#a0b9ea","#d4a8da","#94c999"]),
  },
  warm:{
    light:lightPalette("#e9c6aa","#986442",["#a05c3c","#8c6728","#a05272","#746b58","#81599b","#3f776e"]),
    dark:darkPalette("#ecb58f",["#efae89","#dbb36b","#e695b4","#beb29a","#c9a4e8","#84c7bb"]),
  },
};

export function mindPalette(theme?:string,workspace:WorkspaceTheme="light"){
  const colors=theme&&Object.hasOwn(mindColors,theme)?mindColors[theme as keyof typeof mindColors]:mindColors.indigo;
  return colors[workspace];
}
