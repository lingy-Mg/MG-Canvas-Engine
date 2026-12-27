import {useLayoutEffect,useRef} from "react";
import {commandOf,dockCommands,dockRows,phoneTools,placeDockCommand,type DockLayout} from "../dock-preferences.ts";
import {toolOrganizer} from "../tool-organizer.ts";
import {language} from "../i18n.ts";
import {useWorkspace} from "./Controls.tsx";

export function DockPreview({layout,change}:{layout:DockLayout;change:(layout:DockLayout)=>void}){
  const root=useRef<HTMLDivElement>(null),organizer=useRef<ReturnType<typeof toolOrganizer>>(null);
  const {android,dockStyle}=useWorkspace(),english=language()==="en";
  const current=useRef({layout,change});
  useLayoutEffect(()=>{current.current={layout,change};});
  useLayoutEffect(()=>{
    const view=toolOrganizer({items:dockCommands,english,dockStyle,
      fixed:["tool-select","tool-hand","tool-multi","tool-element-notes","undo","redo"],
      move(id,drop){const state=current.current;state.change(placeDockCommand(state.layout,id,drop));},
    });
    organizer.current=view;root.current!.append(view.root);
    return ()=>{view.dispose();organizer.current=null;};
  },[english,dockStyle]);
  useLayoutEffect(()=>{
    const rows=dockRows(layout);
    if(!android&&!matchMedia("(any-pointer: coarse)").matches)rows.rail=rows.rail.filter(id=>id!=="tool-multi");
    organizer.current?.update(rows,android?phoneTools(layout).map(commandOf):[]);
  },[layout,english,android]);
  return <div className="dock-preview" ref={root}/>;
}
