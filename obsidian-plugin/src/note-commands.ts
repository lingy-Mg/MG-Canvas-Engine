import {FuzzySuggestModal,Notice,type Editor,type MarkdownFileInfo,type Plugin,type TFile} from "obsidian";
import {blankBoard} from "../../platform/project-format.ts";
import {isId} from "../../core/id.ts";
import {createBoard} from "./storage.ts";
import {noteTarget} from "./notes-model.ts";
import {openBoard} from "./open-board.ts";

export function registerNoteCommands(plugin:Plugin){
  const {workspace,vault,fileManager}=plugin.app;
  function embed(editor:Editor,context:MarkdownFileInfo,create=false){
    const source=context.file;
    if(!source)return;
    const pos=editor.getCursor("to"),before=editor.getValue();
    const insert=(board:TFile)=>{
      if(source!==context.file||workspace.activeEditor?.editor!==editor||before!==editor.getValue()||
        vault.getFileByPath(board.path)!==board){
        new Notice("当前笔记或画板已变化，未插入嵌入语法。画板路径为 "+board.path);
        return;
      }
      const link=fileManager.generateMarkdownLink(board,source.path).replace(/^!/,"");
      const line=editor.getLine(pos.line);
      const prefix=pos.ch?"\n":"",suffix=pos.ch<line.length?"\n":"";
      editor.replaceRange(prefix+"!"+link+suffix,pos);
      editor.focus();
    };
    if(create){
      void createBoard(vault,source.parent?.path??"/","未命名画板",blankBoard)
        .then(insert).catch(error=>new Notice("新建或嵌入画板失败 · "+String(error)));
      return;
    }
    const files=vault.getFiles().filter(file=>file.extension==="mgcanvas");
    const picker=new class extends FuzzySuggestModal<TFile>{
      getItems(){return files;}
      getItemText(file:TFile){return file.path;}
      onChooseItem(file:TFile){insert(file);}
    }(plugin.app);
    picker.setPlaceholder("选择要嵌入「"+source.basename+"」的画板");
    picker.open();
  }
  plugin.addCommand({id:"embed-board",name:"在当前笔记嵌入已有画板",editorCallback:(editor,info)=>embed(editor,info)});
  plugin.addCommand({id:"create-embed-board",name:"新建画板并嵌入当前笔记",editorCallback:(editor,info)=>embed(editor,info,true)});
  plugin.registerEvent(workspace.on("editor-menu",(menu,editor,info)=>{
    if(info.file?.extension==="md")menu.addItem(item=>item.setTitle("嵌入图个明白画板")
      .setIcon("layout-dashboard").onClick(()=>embed(editor,info)));
  }));
  // URI handlers only open an existing native board. They never create,
  // overwrite or resolve a non-board file or command supplied by a URI.
  plugin.registerObsidianProtocolHandler("map-it-out",params=>{
    const {file,object}=params;
    if(params.vault&&params.vault!==vault.getName()||typeof file!=="string"||noteTarget(file)!==file||
      (object!==undefined&&!isId(object)))return;
    const board=vault.getFileByPath(file);
    if(board?.extension!=="mgcanvas"){new Notice("在当前库中找不到画板。");return;}
    void openBoard(plugin.app,board,object?"#^"+object:undefined,params.newtab==="true"||params.newtab==="1")
      .catch(error=>new Notice(String(error)));
  });
}
