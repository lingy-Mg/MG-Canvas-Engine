import {MAX_CARD_TITLE} from "../core/card.ts";
import {MIN_TIER_IMAGE_SIZE,MAX_TIER_IMAGE_SIZE,MAX_TIERS,MAX_TIER_ITEMS,MAX_TIER_NAME,MAX_TIER_TEXT,type TierList,type TierEntry} from "../core/tier-list.ts";
import {commitTierList,type Resource} from "../features/card-resources.ts";
import type {LargeAssetImports} from "./picture-imports.ts";
import type {AssetVault} from "../features/image-assets.ts";
import {imageFileTypes} from "./picture-target.ts";
import {readTierImages,tierImageIssue} from "./tier-images.ts";
import {changeTierItems,removeTier,tierColors,tierPreset,tierRows,withRanking,type TierAction,type TierCard,type TierSlot} from "../features/tier-list.ts";
import {btn,dialog,el,input,labelled,type Host} from "./interaction-ui.ts";
import {panelGlyph} from "./component-glyphs.ts";
import {tr} from "./i18n.ts";

type TierHost=Pick<Host,"editor"|"canvas"|"signal">&{vault:AssetVault;largeImports:LargeAssetImports;reveal:(card:TierCard,slot:TierSlot)=>void};
type PanelAction=Exclude<TierAction,{kind:"images"}>;
type Panel=ReturnType<typeof dialog>;
type Save=(ranking:TierList,title?:string,files?:Resource[],target?:TierSlot)=>void;

export function tierEditor(host:TierHost,card:TierCard,action:PanelAction,initial?:string){
  const title=action.kind==="settings"?tr("分档设置"):action.kind==="add"?tr("添加项目"):tr("编辑项目");
  const panel=dialog(host,title,"tier-editor");
  const list=card.content.ranking;
  const save:Save=async(ranking,label=card.label,files=[],target)=>{
    if(!panel.panel.open||host.signal.aborted)return;
    if(label===card.label&&!files.length&&JSON.stringify(ranking)===JSON.stringify(list))return panel.close();
    const next={...withRanking(card,ranking),label};
    try{
      const applied=await host.largeImports.run(()=>panel.panel.open&&!host.signal.aborted,
        ()=>commitTierList(host.editor,host.vault,card,next,files,tr("编辑分档榜单")));
      if(applied===undefined)return;
      if(applied){
        panel.close();
        if(target)host.reveal(next,target);
      }else panel.error(tr("画板未更新，请检查输入、锁定或隐藏状态"));
    }catch(error){panel.error(error);}
  };
  if(action.kind==="settings")settings(panel,card,save,action.row);
  else entries(panel,card,save,action,host.vault,initial);
}

function iconButton(mark:"up"|"down"|"trash"|"close",label:string,run:()=>void){
  const control=btn("",run,"tier-icon");
  control.title=label;control.setAttribute("aria-label",label);control.append(panelGlyph(mark));
  return control;
}
function imageSizeControl(label:string,value:number,defaultSize=100,preview?:(size:number)=>void){
  const range=input("","range"),amount=el("strong"),box=el("div","","tier-scale");
  range.min=String(MIN_TIER_IMAGE_SIZE);range.max=String(MAX_TIER_IMAGE_SIZE);
  const reset=btn(tr("恢复默认"),()=>show(defaultSize));
  function show(size:number){
    range.value=String(size);
    amount.textContent=size+"%";
    range.setAttribute("aria-valuetext",amount.textContent);
    reset.disabled=size===defaultSize;
    preview?.(size);
  }
  range.oninput=()=>show(range.valueAsNumber);
  box.append(labelled(label,range,amount),reset);
  show(value);
  return {box,value:()=>range.valueAsNumber};
}
function settings(panel:Panel,card:TierCard,save:Save,selected?:number){
  const title=input(card.label),list=el("div","","tier-rows"),presets=el("div","","tier-presets");
  title.maxLength=MAX_CARD_TITLE;
  let draft=card.content.ranking;
  const size=imageSizeControl(tr("默认图片大小"),draft.imageSize??100);
  const preset=(letters:boolean)=>{
    draft=tierPreset(letters,draft);
    if(title.value===tr("从夯到拉")||title.value===tr("分档榜单"))title.value=letters?tr("分档榜单"):tr("从夯到拉");
    redraw();
  };
  presets.append(el("strong",tr("分档模板")),btn(tr("夯和拉"),()=>preset(false)),btn("S – D",()=>preset(true)));
  const append=btn(tr("添加分档"),()=>{
    const index=draft.tiers.length;
    draft={...draft,tiers:[...draft.tiers,{name:tr("新分档"),color:tierColors[index%tierColors.length],items:[]}]};
    redraw(index);
  },"tier-append");
  append.prepend(panelGlyph("add"));
  panel.body.append(labelled(tr("榜单标题"),title),size.box,presets,list,append,el("p",tr("删除分档或切换模板时，多出的项目会回到待排区。")));
  function redraw(focus?:number){
    list.replaceChildren();
    append.disabled=draft.tiers.length>=MAX_TIERS;
    draft.tiers.forEach((tier,i)=>{
      const row=el("div","","tier-row"),color=input(tier.color,"color"),name=input(tier.name);
      const update=()=>{
        draft={...draft,tiers:draft.tiers.map((t,j)=>j===i?{...t,name:name.value,color:color.value}:t)};
      };
      const move=(offset:number)=>{
        const tiers=draft.tiers.slice();
        tiers.splice(i+offset,0,...tiers.splice(i,1));
        draft={...draft,tiers};redraw(i+offset);
      };
      name.maxLength=MAX_TIER_NAME;
      name.setAttribute("aria-label",tr("档名")+" "+(i+1));
      color.setAttribute("aria-label",tr("分档颜色")+" "+(i+1));
      color.title=tr("分档颜色");
      name.oninput=color.oninput=update;
      const up=iconButton("up",tr("上移"),()=>move(-1)),down=iconButton("down",tr("下移"),()=>move(1));
      const remove=iconButton("trash",tr("删除分档"),()=>{
        draft=removeTier(draft,i);redraw(Math.min(i,draft.tiers.length-1));
      });
      up.disabled=i===0;down.disabled=i===draft.tiers.length-1;remove.disabled=draft.tiers.length===1;
      row.append(color,name,up,down,remove);list.append(row);
    });
    if(focus!==undefined){
      const field=list.children[focus].querySelector<HTMLInputElement>('input[type="text"]')!;
      field.focus();field.select();
    }
  }
  function submit(){
    const tiers=draft.tiers.map(t=>({...t,name:t.name.trim()}));
    const empty=tiers.findIndex(t=>!t.name);
    if(empty>=0){redraw(empty);return panel.error(tr("请填写档名"));}
    const ranking={...draft,tiers};
    if(size.value()===100)delete ranking.imageSize;else ranking.imageSize=size.value();
    save(ranking,title.value.trim()||tr("分档榜单"));
  }
  panel.foot.append(btn(tr("取消"),panel.close),btn(tr("保存"),submit,"primary"));
  panel.body.onkeydown=event=>{
    if(event.key==="Enter"&&!event.isComposing&&event.target instanceof HTMLInputElement&&event.target.type==="text"){
      event.preventDefault();submit();
    }
  };
  redraw(selected);
  if(selected===undefined){title.focus();title.select();}
}

function entries(panel:Panel,card:TierCard,save:Save,action:Exclude<PanelAction,{kind:"settings"}>,vault:AssetVault,initial?:string){
  const list=card.content.ranking,rows=tierRows(list),count=rows.reduce((n,row)=>n+row.length,0);
  const from=action.kind==="edit"?action.slot:undefined;
  const entry=from&&rows[from.row][from.index];
  const target=el("select"),field=entry?input(entry.text):el("textarea");
  let size:ReturnType<typeof imageSizeControl>|undefined;
  const files:File[]=[],previews=el("div","","tier-images"),picker=input("","file");
  const submit=btn(entry?tr("保存"):tr("添加"),()=>void apply(),"primary");
  for(const tier of list.tiers)target.add(new Option(tier.name));
  target.add(new Option(tr("待排")));
  target.selectedIndex=action.kind==="edit"?action.slot.row:action.row;
  const urls=new Set<string>();
  panel.signal.addEventListener("abort",()=>{for(const url of urls)URL.revokeObjectURL(url);});
  function preview(blob:Blob,name:string,remove?:()=>void){
    const tile=el("div"),img=el("img"),url=URL.createObjectURL(blob);
    urls.add(url);img.src=url;img.alt=name;tile.title=name;tile.append(img);
    if(remove)tile.append(iconButton("close",tr("移除")+" "+name,()=>{
      remove();tile.remove();urls.delete(url);URL.revokeObjectURL(url);
    }));
    previews.append(tile);
  }
  if(entry){
    field.maxLength=MAX_TIER_TEXT;
    if(entry.image){
      const defaultSize=list.imageSize??100;
      previews.classList.add("tier-single");
      size=imageSizeControl(tr("图片大小"),entry.size??defaultSize,defaultSize,
        value=>previews.style.setProperty("--picture-side",.72*value+"px"));
      panel.body.append(size.box);
      const image=card.content.media?.find(m=>m.path===entry.image),asset=image&&vault.get(image.assetId);
      if(asset&&image)preview(new Blob([asset.bytes.slice()],{type:asset.meta.mime}),image.name);
    }
    panel.foot.append(btn(tr("删除项目"),()=>save(changeTierItems(list,from!,[],from)),"tier-delete"));
  }else{
    field.placeholder=tr("每行一个项目，可一次粘贴多行");
    picker.accept=imageFileTypes;picker.hidden=true;picker.multiple=true;
    const select=btn(tr("选择图片"),()=>picker.click(),"tier-choose");
    select.prepend(panelGlyph("picture"));
    function stage(incoming:FileList){
      if(submit.disabled)return;
      const added=Array.from(incoming);
      const issue=tierImageIssue([...files,...added],count);
      if(issue)return panel.error(issue);
      for(const file of added){
        files.push(file);
        preview(file,file.name,()=>files.splice(files.indexOf(file),1));
      }
      panel.error("");
    }
    picker.onchange=()=>{if(picker.files)stage(picker.files);picker.value="";};
    panel.panel.onpaste=e=>{
      if(e.clipboardData?.files.length){e.preventDefault();stage(e.clipboardData.files);}
    };
    panel.panel.ondragover=e=>{if(e.dataTransfer?.types.includes("Files"))e.preventDefault();};
    panel.panel.ondrop=e=>{
      if(e.dataTransfer?.files.length){e.preventDefault();stage(e.dataTransfer.files);}
    };
    if(initial)field.value=initial;
    panel.body.append(picker,select,el("p",tr("也可以拖入或粘贴图片。每张图片单独排名。")));
  }
  const label=entry?.image?tr("图片说明（可选）"):entry?tr("项目名称"):tr("文字项目");
  panel.body.prepend(labelled(tr("放入分档"),target),labelled(label,field));
  panel.body.append(previews);
  async function apply(){
    if(submit.disabled)return;
    const row=target.selectedIndex;
    if(entry&&from){
      const text=field.value.trim();
      if(!text&&!entry.image)return panel.error(tr("请填写项目名称"));
      const to=row===from.row?from:{row,index:rows[row].length};
      const edited={...entry,text};
      if(size){
        if(size.value()===(list.imageSize??100))delete edited.size;else edited.size=size.value();
      }
      save(changeTierItems(list,to,[edited],from),card.label,[],to);return;
    }
    const items:TierEntry[]=field.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(text=>({text}));
    if(!items.length&&!files.length)return panel.error(tr("请填写文字或选择图片"));
    if(items.some(item=>item.text.length>MAX_TIER_TEXT))return panel.error(tr("每个项目最多 80 个字符"));
    if(count+items.length+files.length>MAX_TIER_ITEMS)return panel.error(tr("每张榜单最多添加 256 个项目"));
    submit.disabled=true;panel.body.inert=true;
    try{
      const resources=await readTierImages(files);
      for(const file of resources)items.push({text:"",image:file.path});
      const to={row,index:rows[row].length};
      save(changeTierItems(list,to,items),card.label,resources,to);
    }catch(error){panel.error(error);}
    finally{submit.disabled=false;panel.body.inert=false;}
  }
  panel.foot.append(btn(tr("取消"),panel.close),submit);
  field.onkeydown=e=>{
    if(!e.isComposing&&e.key==="Enter"&&(entry||e.ctrlKey||e.metaKey)){e.preventDefault();void apply();}
  };
  field.focus();field.select();
}
