function comparisonDetail(rows,index,name,request=call,opts={}){
  const panel=stack(),notes=stack(),choices=select(["ファイル全体","変更前の行","変更後の行","差分行"]),number=input("行番号","1");
  number.type="number";number.min=1;number.style.maxWidth="80px";number.disabled=true;
  choices.onchange=()=>number.disabled=!choices.selectedIndex;
  const sides=["file","old","new","diff"];
  let entries=opts.entries||[];
  const pin=check("すべて固定"),hide=check("印を隠す");
  const grid=diffTable(rows,name,pos=>edit(pos),{...opts,request,index});
  const tabsEl=tabs(opts.sheet?"JSON形式":"差分","左右に並べる","コメント",...(opts.sheet?["表形式"]:[]));
  tabsEl.panels[0].append(grid);
  function showNotes(data){
    entries=data;grid.notes(hide.box.checked?[]:data,pin.box.checked);
    notes.replaceChildren(...data.map(({pos,note})=>row(btn(choices.options[sides.indexOf(pos.side)]?.text+" "+pos.line+(pos.end_line?"–"+pos.end_line:""),()=>panel.jump(pos)),muted(note.user_id+"　"+note.created_at),btn(note.text,()=>edit(pos),"ghost"))));
    if(opts.sheet)tabsEl.panels[3].replaceChildren(compareSheet(rows,grid,edit,hide.box.checked?[]:entries));
    if(tabsEl.index===1)tabsEl.panels[1].onshow()
  }
  pin.box.onchange=hide.box.onchange=()=>showNotes(entries);
  async function edit(pos,windowId){
    const existing=entries.find(({pos:p})=>p.line===pos.line&&p.side===pos.side&&p.start_column==pos.start_column&&p.end_line==pos.end_line&&p.end_column==pos.end_column);
    if(windowId){
      const text=await call("editDetached",{syncId:windowId,title:name+"　"+choices.options[sides.indexOf(pos.side)].text+" "+pos.line,text:existing?.note.text||""});
      if(text==null||!panel.isConnected)return;
      const data=await request("annotate",{index,...pos,text});
      showNotes(data);opts.updateNotes?.(data);return
    }
    const field=input("コメントを入力",existing?.note.text||"",true);field.rows=6;
    const save=async value=>{
      const data=await request("annotate",{index,...pos,text:value});
      showNotes(data);opts.updateNotes?.(data);dlg.close()
    };
    const submit=primary(existing?"変更":"追加",()=>{if(field.value.trim())return save(field.value)});
    officeKey([field],()=>submit.click());
    const dlg=modal("コメント",stack(muted(name+"　"+choices.options[sides.indexOf(pos.side)].text+" "+pos.line),
      existing&&muted(existing.note.user_id+"　"+existing.note.updated_at),field,muted("Ctrl + Enter でコメントを送信")),
      [existing&&btn("削除",async()=>{if(await confirmAction("削除","このコメントを削除しますか？"))await save("")}),space(),btn("閉じる",()=>dlg.close()),submit]);
    field.focus()
  }
  let sideView;
  tabsEl.panels[0].onshow=()=>{
    const n=sideView?.current?.();
    if(n)grid.goTo(n)
  };
  tabsEl.panels[1].onshow=async()=>{
    const view=sideView=officeSide(rows,await grid.ready,edit,entries,hide.box.checked,grid);
    tabsEl.panels[1].replaceChildren(view);view.jump?.(grid.current())
  };
  tabsEl.panels[2].append(row(choices,number,btn("コメントを追加",()=>edit({side:sides[choices.selectedIndex],line:choices.selectedIndex?+number.value:1}))),notes);
  if(opts.entries)showNotes(entries);else request("annotations",{index}).then(showNotes).catch(fail);
  if(opts.sheet)tabsEl.show(3);
  panel.jump=(pos,hits)=>{tabsEl.show(0);grid.jump(pos,hits)};
  panel.syncChanges=value=>grid.changeView(value);
  panel.edit=edit;
  if(opts.editing)panel.append(grid,hide);
  else panel.append(tabsEl,row(pin,hide));
  return panel
}

function aboutEffects(page){
  const distances=[64,142,26,102,178];
  let bag=[],previous,sign=Math.random()<.5?-1:1,index=0;
  return logo=>{
    if(!bag.length){
      bag=Object.keys(init.about);
      for(let i=bag.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1));
        [bag[i],bag[j]]=[bag[j],bag[i]]
      }
      if(bag.at(-1)===previous)bag.reverse()
    }
    previous=bag.pop();
    const node=el("span","flying"),dx=sign*distances[index],cy=logo.offsetTop+34;
    sign*=-1;if(sign>0)index=(index+1)%distances.length;
    node.innerHTML='<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.15" stroke-linecap="round" stroke-linejoin="round">'+init.about[previous]+'</svg>';
    node.style.top=cy-16+"px";node.setAttribute("aria-hidden","true");page.append(node);
    const height=Math.min(cy-24,154-Math.abs(dx)*.39);
    function paint(t){
      const x=dx*(1-(1-t)**2),y=-height*(1-(1-1.55*t)**2);
      node.style.transform="translate("+x+"px,"+y+"px) rotate("+dx*.2*t+"deg) scale("+(1-(1-Math.min(t/.32,1))**3)+")";
      node.style.opacity=Math.min(1,t/.16,(1-t)/.32);
      if(t===1)node.remove()
    }
    if(motion()){paint(0);tween(680,paint)}
    else{paint(.55);setTimeout(()=>node.remove(),380)}
  }
}

function hubColors(input,choices,changed){
  const palette=row(),label=muted("");
  palette.classList.add("hubColors");
  const show=()=>{
    label.textContent=input.value.toUpperCase();
    palette.style.setProperty("--sample",input.value);
    for(const b of palette.querySelectorAll(".colorChoice"))b.setAttribute("aria-pressed",b.value===input.value);
    palette.classList.toggle("custom",!Object.values(choices).includes(input.value))
  };
  input.type="color";input.setAttribute("aria-label","カスタム");
  input.onchange=()=>{show();changed(input.value)};
  for(const [name,color] of Object.entries(choices)){
    const b=btn(icon("check"),()=>{input.value=color;input.onchange()},"colorChoice");
    const [r,g,blue]=color.slice(1).match(/../g).map(channel=>parseInt(channel,16));
    b.style.setProperty("--mark",Math.max(r,g,blue)+Math.min(r,g,blue)>320||g>190?"#181818":"white");
    b.style.background=color;b.value=color;b.dataset.hint=name+"  "+color;b.setAttribute("aria-label",name);palette.append(b)
  }
  palette.append(el("label","customColor",icon("circle-dot"),"カスタム…",input),label);
  show();return {palette,show}
}

function hubConnections(page,data,changed){
  const list=select([]),editor=stack();
  let index=0;
  list.setAttribute("aria-label","SQL接続先");
  const add=btn("新規追加",()=>{
    let n=1;
    while(data.servers.some(s=>s.接続名==="UserServer-"+n))n++;
    data.servers.push({接続名:"UserServer-"+n,表示名:"新しい接続 "+n,server:"",認証:"Windows",ユーザー:"",
      色:"",production:false,trust_server_certificate:false});
    changed();render(data.servers.length-1);
    const name=editor.querySelector("input");name.focus();name.select()
  });
  const remove=btn("削除",async()=>{
    if(data.servers.length<=1)return;
    const s=data.servers[index],auth=s.認証==="SQL"?"SQL Server 認証":"Windows 認証";
    const summary="表示名　"+s.表示名+"\nアドレス　"+s.server+"\n認証方法　"+auth+"\n本番サーバー　"+(s.production?"はい":"いいえ");
    if(!await confirmAction("削除する","この接続設定を削除しますか？\n\n"+summary))return;
    data.servers.splice(index,1);changed();render(Math.min(index,data.servers.length-1))
  });
  function render(i){
    index=i;
    const server=data.servers[i];
    function updateList(){
      serverOptions(list,data.servers.map(s=>({key:s.接続名,name:s.表示名,color:s.色,prod:s.production,address:s.server,auth:s.認証})),true);
      list.selectedIndex=i
    }
    updateList();remove.disabled=data.servers.length===1;
    function line(key,label){
      const field=input(label,server[key]||"");field.className="";field.dataset.commit="true";
      field.oninput=()=>{
        changed();server[key]=field.value;
        if(key==="表示名"||key==="server")updateList()
      };
      editor.append(el("label","field",label,field));return field
    }
    editor.replaceChildren();
    line("表示名","表示名");line("server","アドレス");
    const prod=check("本番サーバー",server.production),trust=check("サーバー証明書を信頼する",server.trust_server_certificate);
    prod.box.onchange=()=>{changed();server.production=prod.box.checked;updateColor()};
    trust.box.onchange=()=>{changed();server.trust_server_certificate=trust.box.checked};
    const auth=select([]);
    auth.add(new Option("Windows 認証","Windows"));auth.add(new Option("SQL Server 認証","SQL"));auth.value=server.認証;
    editor.append(row(prod,helpTip("本番サーバーと表示し、移行先の候補から除きます。\n\n権限設定では、試行時に確認します。\n変更の確定にはサーバーアドレスの入力が必要です。")),
      el("label","field","認証方法",auth));
    const user=line("ユーザー","User Name"),secret=line("password","Password");
    if(!user.value)user.value=data.suggestedAccount;
    secret.type="password";secret.autocomplete="new-password";
    secret.placeholder=server.hasPassword?"保存済み（変更時のみ入力）":"";
    const syncAuth=()=>{user.disabled=secret.disabled=auth.value!=="SQL"};
    auth.onchange=()=>{
      changed();server.認証=auth.value;syncAuth();updateList();
      if(auth.value==="SQL")server.ユーザー=user.value;
      else{server.password="";secret.value=""}
    };
    syncAuth();
    const color=input("色",serverColor(server.色,server.production));
    const {palette,show}=hubColors(color,{赤:"#ff2438",オレンジ:"#ff8714",黄:"#ffe600",緑:"#25f565",シアン:"#00ebff",青:"#234bff",紫:"#973aff",ピンク:"#ff33bf"},
      value=>{server.色=value;updateList();changed()});
    function updateColor(){
      color.value=serverColor(server.色,server.production);show();updateList()
    }
    palette.append(btn("自動",()=>{server.色="";changed();updateColor()},"ghost"))
    editor.append(el("div","field row","色",palette),trust)
  }
  remove.classList.add("deleteServer");list.onchange=()=>render(list.selectedIndex);
  page.replaceChildren(row(el("div","serverList",list),add,remove),editor);
  render(0);
  for(const [label,key,hint] of [["db.スキーマ候補","schemas","DB.スキーマを1行に1件入力（空欄で既定値）"],["権限ロール候補","roles","権限ロール名を1行に1件入力"]]){
    const box=input(hint,(data[key]||[]).join("\n"),true);box.dataset.commit="true";
    box.setAttribute("aria-label",label);
    box.oninput=()=>{changed();data[key]=box.value.split("\n")};
    page.append(el("h3","sub",label),box)
  }
}

// ロゴ付近と上下の横帯だけをずらす。現在の情報ページ以外は複製しない。
function hubGlitch(dialog,logo){
  const area=dialog.getBoundingClientRect(),center=logo.getBoundingClientRect().top+34-area.top;
  const bands=[[.12,7,-.7],[.25,18,.6],[.36,3,-1.4],[.54,12,-.8],[.65,26,.5],[.8,5,1.1],[.9,10,-.6],
    [(center-21)/area.height,21,1.25],[(center+4)/area.height,8,-.65]];
  const layer=el("div","hubGlitch");
  layer.inert=true;layer.setAttribute("aria-hidden","true");
  // RGBを赤・青緑の二つに分け、横位置をずらして合成する。
  const id="hubSplit"+(++seq);
  layer.innerHTML='<svg width="0" height="0"><defs><filter id="'+id+'" color-interpolation-filters="sRGB">'+
    '<feColorMatrix in="SourceGraphic" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"/>'+
    '<feOffset result="r"/><feColorMatrix in="SourceGraphic" values="0 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0"/>'+
    '<feOffset result="gb"/><feBlend in="r" in2="gb" mode="screen"/></filter></defs></svg>';
  const [red,cyan]=layer.querySelectorAll("feOffset");
  const strips=bands.map(([y,h,ratio])=>{
    const strip=el("div","hubStripe");
    const copy=el("div","hubFrame",dialog.querySelector(".rail").cloneNode(true),dialog.querySelector(".hubBody").cloneNode(true));
    copy.querySelectorAll("[id]").forEach(node=>node.removeAttribute("id"));
    copy.style.filter="url(#"+id+")";
    strip.append(copy);layer.append(strip);
    return {strip,top:Math.round(y*area.height),h,ratio}
  });
  dialog.append(layer);
  const offsets=[8,18,-11,-7,12,-6,-3,4,2,1,0];
  let last=-1;
  tween(420,t=>{
    const frame=Math.round(t*10);
    if(last===frame)return;
    last=frame;
    if(!dialog.open||!dialog.contains(logo)||!dialog.classList.contains("developer")||frame===10){layer.remove();return}
    const x=offsets[frame],shift=Math.max(1,Math.round(Math.abs(x)/3));
    red.setAttribute("dx",-shift);cyan.setAttribute("dx",shift);
    layer.style.setProperty("--scanAlpha",(100-frame*10)/255);
    for(const {strip,top,h,ratio} of strips){
      const y=top+Math.round(x*ratio*.6),dx=Math.round(x*ratio),pad=Math.abs(dx)+shift;
      const bottom=y+Math.max(1,Math.round(h*(1-frame/10)));
      strip.style.clipPath="inset("+y+"px "+pad+"px calc(100% - "+bottom+"px))";
      strip.firstChild.style.transform="translateX("+dx+"px)";
      strip.style.setProperty("--scanTop",y+"px")
    }
  })
}

let hubDate,hubUpdate,manualUpdate=false,manualRevision=0;
function checkUpdate(manual){
  if(manual){manualUpdate=true;manualRevision++}
  if(!hubUpdate)hubUpdate=call("update",{manual}).finally(()=>{hubUpdate=null;manualUpdate=false});
  return hubUpdate
}
function settings(log=false,background=null){
  const fields={},rail=el("div","rail"),navList=el("div","hubNav",el("i","track")),sheet=el("div","sheet"),heading=title("基本");
  const dialog=el("dialog","hub"),box=el("div","hubBody");
  const categories=[["基本","gear"],["外観","table-columns"],["SQL","database"],["出力","folder"],
    ["履歴","clock"],["ログ","file-lines"],["DIVE について","dive"],["開発","code"]];
  const pages=categories.map(()=>el("div","settingsPage")),menu=[];
  let selected=-1,connections,edited=false,startWas,closing=false,saving=false,connectionRequest=0;
  const scrollPositions=categories.map(()=>0),lifetime=new AbortController();
  function close(){
    if(closing||saving)return;
    closing=true;
    if(!motion())return dialog.close();
    dialog.classList.add("leaving");
    setTimeout(()=>{if(dialog.open)dialog.close()},220)
  }
  function interrupt(e){
    if(!dialog.open)return;
    if(closing){
      if(e.key==="Escape"){e.preventDefault();return}
      dialog.close();return
    }
    for(const animation of dialog.getAnimations())if(["settle","appear","veil"].includes(animation.animationName))animation.finish()
  }
  for(const type of ["pointerdown","keydown","wheel","resize"])window.addEventListener(type,interrupt,{capture:true,signal:lifetime.signal});
  const highlight=navList.firstChild;
  let drag,top=0,stopSlide=()=>{};
  function place(y){
    top=y;
    highlight.style.transform="translateY("+y+"px)";
    for(const b of menu){
      if(b.hidden){b.classList.remove("covered");continue}
      const dy=y-b.offsetTop;
      b.classList.toggle("covered",Math.abs(dy)<38);
      b.lastChild.style.clipPath="inset("+Math.max(0,dy)+"px 0 "+Math.max(0,-dy)+"px 0)"
    }
  }
  function align(instant=false){
    if(drag)return;
    stopSlide();
    const start=top,end=menu[selected].offsetTop;
    if(instant===true||start===end)place(end);
    else stopSlide=tween(170,t=>place(start+(end-start)*t),t=>1-(1-t)**3)
  }
  function choose(i){
    if(selected===i)return;
    const initial=selected<0;
    if(!initial){
      scrollPositions[selected]=sheet.scrollTop;
      menu[selected].removeAttribute("aria-current")
    }
    selected=i;menu[i].setAttribute("aria-current","page");
    heading.textContent=categories[i][0];
    sheet.replaceChildren(pages[i]);sheet.scrollTop=scrollPositions[i];
    align(initial);
    if(!initial&&motion()&&!dialog.getAnimations().some(a=>a.playState==="running"))pages[i].animate([{opacity:.72},{opacity:1}],{duration:135,easing:"ease-out"});
    menu[i].focus({preventScroll:true});
    reset.hidden=i>4;
    if(i===1)loadFonts().catch(report);
    if(i===2&&!connections)connectionEditor().catch(report);
    if(i===5)showLog();
    if(i===6)loadDate()
  }
  navList.onpointerdown=e=>{
    const source=e.target.closest("button");
    if(!source||!e.isPrimary||e.button!==0)return;
    // 開く動きを途中で止めても、押したボタンでクリックを受け取る。
    if(e.isTrusted)source.setPointerCapture(e.pointerId);
    if(source===menu[selected]){
      stopSlide();drag={source,id:e.pointerId,y:e.clientY,top}
    }
  };
  navList.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const dy=e.clientY-drag.y;
    if(Math.abs(dy)<4&&!navList.classList.contains("sliding"))return;
    navList.classList.add("sliding");
    const y=Math.max(0,Math.min(navList.offsetHeight-highlight.offsetHeight,drag.top+dy));
    place(y);
    drag.target?.classList.remove("candidate");
    drag.target=document.elementFromPoint(e.clientX,e.clientY)?.closest(".hubNav button");
    drag.target?.classList.add("candidate")
  };
  function finish(e){
    if(!drag||e.pointerId!==drag.id)return;
    const {source,target}=drag;drag=null;
    navList.classList.remove("sliding");target?.classList.remove("candidate");
    if(e.type==="pointerup"&&target&&target!==source){
      const suppress=click=>click.stopImmediatePropagation();
      source.addEventListener("click",suppress,{capture:true,once:true});
      setTimeout(()=>source.removeEventListener("click",suppress,true),0);
      target.click()
    }else align()
  }
  navList.onpointerup=navList.onpointercancel=navList.onlostpointercapture=finish;
  function group(i,name){
    const list=el("div","options");pages[i].append(el("h3","sub",name),list);
    return list
  }
  function option(list,ic,text,desc,control,tone="blue"){
    const tile=el("span","tile "+tone,icon(ic)),label=el("div","fill",el("b","",text),desc&&muted(desc));
    const line=el("label","option",tile,label,control);
    if(control.type==="checkbox")control.className="switch";
    control.setAttribute("aria-label",text);if(desc)control.setAttribute("aria-description",desc);
    list.append(line);return line
  }
  function field(key){
    const v=prefs[key],x=input(key,v);fields[key]=x;x.className="";
    if(typeof v==="boolean"){x.type="checkbox";x.checked=v}
    if(typeof v==="number"){x.type="number";x.min=1}
    return x
  }
  window.addEventListener("preferences",e=>{
    if(e.detail.自動更新確認!==prefs.自動更新確認)fields.自動更新確認.checked=prefs.自動更新確認
  },{signal:lifetime.signal});
  let imported=false,changes=Promise.resolve();
  const note=muted(""),instant=["サイドバー固定","外観","季節テーマ","アクセントカラー"],fontDefaults={};
  note.setAttribute("role","status");
  function report(error){
    const message=error.message||String(error);
    note.textContent=message;fail(error)
  }
  function applyNow(keys){
    const patch=Object.fromEntries(keys.map(k=>[k,read(fields[k])]));
    changes=changes.then(async()=>{
      if(keys.every(k=>prefs[k]===patch[k]))return;
      await persist(patch);note.textContent=""
    }).catch(error=>{
      for(const k of keys)write(fields[k],prefs[k]);
      showColor();report(error)
    })
  }
  function read(x){return x.type==="checkbox"?x.checked:x.type==="number"?Number(x.value):x.value}
  function write(x,v){
    if(x.type==="checkbox")x.checked=v;
    else if(x.dataset.font){
      const name=v||fontDefaults[x.dataset.font]||"";
      if(![...x.options].some(o=>o.value===name))x.add(new Option(name||"既定",name));
      x.value=name
    }else x.value=v
  }
  function draft(){
    const settings={};
    for(const [key,x] of Object.entries(fields)){
      if(!x.validity.valid){
        choose(pages.findIndex(p=>p.contains(x)));x.focus();x.reportValidity();
        throw Error(key+" の入力値を確認してください。")
      }
      settings[key]=read(x);
      if(x.dataset.font&&x.value===fontDefaults[key])settings[key]=""
    }
    const registration=startWas===undefined?{}:{startup:startup.checked,originalStartup:startWas};
    return {settings,imported,...registration,...(edited?{connections}:{})}
  }
  function validationError(error){
    const key=Object.keys(fields).find(k=>error.message.startsWith(k+"のタグ"));
    if(key){
      choose(3);fields[key].focus();
      error=Error(labels[key]+"のタグと波括弧を確認してください。")
    }else if(edited&&error.message.includes("SQL"))choose(2);
    report(error)
  }
  const general=group(0,"起動とアップデート"),startup=check("").box;
  startup.disabled=true;
  const startupReady=call("startup").then(v=>{startWas=v;startup.checked=v;startup.disabled=false}).catch(()=>{
    startup.dataset.hint="Windowsの自動起動設定を読み込めません。"
  });
  option(general,"arrows-rotate","アップデートの自動確認","バックグラウンドで定期的にアップデートを確認します。",field("自動更新確認"));
  option(general,"power-off","PC立ち上げ時に起動","Windowsへのサインイン時にDIVEを起動します。",startup,"green");
  const transfer=group(0,"個人設定の引き継ぎ"),withHistory=check("実行履歴（パス・検索語・SQLの実行条件）");
  transfer.append(row(btn("インポート",async()=>{
    const path=await call("pick",{mode:"json"});if(!path)return;
    try{
      await Promise.all([changes,startupReady]);
      const data=await call("settingsImport",{...draft(),path});
      if(!dialog.open){post("discardImport");return}
      imported=true;edited=false;connections=null;connectionRequest++;
      pages[2].replaceChildren();
      for(const [k,x] of Object.entries(fields))write(x,data.settings[k]);
      if(typeof data.startup==="boolean")startup.checked=data.startup;
      showColor();note.textContent=data.history?"「保存」で履歴を既存の履歴に統合します。":"読み込みました。設定を確認して「保存」を押してください。"
    }catch(error){validationError(error)}
  }),btn("エクスポート",async()=>{
    try{
      await Promise.all([changes,startupReady]);
      const data=draft(),name=await call("settingsExportName",data);
      const path=await call("officeSavePath",{folder:dir.value,name,ext:"json"});
      if(!path)return;
      await call("settingsExport",{...data,path,history:withHistory.box.checked});
      note.textContent="個人設定をエクスポートしました。"
    }catch(error){validationError(error)}
  })),muted("インポートした内容は「保存」で反映されます。"));
  group(0,"エクスポートに含める項目").append(withHistory);

  function toggle(list,key,text,switchStyle=false){
    const x=field(key);
    if(switchStyle)x.className="switch";
    const label=el("label","preference",x,text);list.append(label);return label
  }
  const appearance=group(1,"画面と配色");
  toggle(appearance,"サイドバー固定","サイドバーの展開を固定する",true);
  for(const [key,values] of [["外観",init.themes],["季節テーマ",init.seasons]]){
    const x=fields[key]=select([]);
    for(const [v,name] of Object.entries(values))x.add(new Option(name,v));
    x.value=prefs[key];appearance.append(el("label","field",key==="外観"?"テーマ":key,x))
  }
  const accent=field("アクセントカラー"),colors=hubColors(accent,
    {ブルー:"#0065ce",バイオレット:"#7952dc",ピンク:"#d33d91",レッド:"#ce3747",オレンジ:"#e07819",グリーン:"#16824d",ティール:"#00858c"},
    ()=>applyNow(["アクセントカラー"]));
  const showColor=colors.show;
  appearance.append(el("div","field row","アクセントカラー",colors.palette));
  toggle(appearance,"アニメーション","アニメーションを有効にする",true);
  toggle(appearance,"SQL接続先ヒント追従","SQL接続先のヒントをカーソルに追従させる",true);
  for(const k of instant)if(k!=="アクセントカラー")fields[k].onchange=()=>applyNow([k]);
  const fonts=group(1,"フォントとサイズ");
  let fontsReady;
  function loadFonts(){
    if(!fontsReady)fontsReady=call("fonts").then(all=>{
      const choices=[...new Set(all)].sort((a,b)=>a.localeCompare(b,"ja"));
      for(const [key,candidates] of [["画面フォント",["BIZ UDPゴシック","BIZ UDPGothic","Segoe UI"]],["コードフォント",["ＭＳ Ｐゴシック","MS PGothic","Consolas"]]]){
        const x=fields[key],current=x.value;
        fontDefaults[key]=candidates.find(f=>choices.includes(f))||"";
        x.replaceChildren(...[...new Set([current||fontDefaults[key],...choices])].map(f=>{
          const option=new Option(f||"既定",f);option.style.fontFamily=f;return option
        }));
        x.value=current||fontDefaults[key]
      }
    });
    return fontsReady
  }
  for(const [key,min,max] of [["画面",9,14],["コード",8,24]]){
    const k=key+"フォント",name=fields[k]=select([prefs[k]]),size=field(key+"サイズ");
    name.dataset.font=k;name.className="fill";name.setAttribute("aria-label",k);size.setAttribute("aria-label",key+"サイズ");
    Object.assign(size,{min,max,required:true});
    fonts.append(el("div","fontLine row",key,name,size,"pt"))
  }
  const filtered=group(1,"比較時に「差分のみ表示」をオンにする対象");
  toggle(filtered,"表の差分のみ","表データ（シート・JSON・CSV など）");
  toggle(filtered,"コードの差分のみ","コード（VBA・SQL など）");

  const dir=fields.保存先=input("保存先フォルダ",prefs.保存先,true);
  dir.className="fill";dir.setAttribute("aria-label","既定の出力先フォルダ");dir.dataset.commit="true";
  officePathInput(dir);
  const destination=group(3,"既定の出力先フォルダ");
  destination.previousSibling.append(helpTip("出力画面を開いたときに入力されるフォルダです。出力時にも変更できます。"));
  destination.append(row(dir,btn("参照…",async()=>dir.value=await call("pick",{mode:"folder"})||dir.value)));
  const patterns=group(3,"既定の出力フォルダ・ファイル名");
  patterns.previousSibling.append(helpTip("機能ごとに、固定の文字と日時などのタグを組み合わせて指定します。\n\n同じ名前がある場合は連番を付けます。"));
  const labels={
    "出力フォルダ名": "抽出・フォルダ",
    "抽出HTML名": "抽出・HTML",
    "比較フォルダ名": "比較・フォルダ",
    "比較HTML名": "比較・HTML",
    "検索フォルダ名": "検索・フォルダ",
    "GitHTML名": "Git・HTML",
    "テキスト変更前名": "テキスト比較・変更前",
    "テキスト変更後名": "テキスト比較・変更後",
    "テキストHTML名": "テキスト比較・HTML",
    "SQL定義フォルダ名": "SQL定義・フォルダ",
    "SQL定義HTML名": "SQL定義・HTML",
    "SQL比較フォルダ名": "SQL比較・フォルダ",
    "SQL比較HTML名": "SQL比較・HTML",
    "権限ログ名": "SQL権限・Markdown",
    "移行フォルダ名": "SQL移行・フォルダ",
    "移行Excel名": "SQL移行・Excel",
    "移行ひな形名": "SQL移行・ひな形",
    "実行ログ名": "実行ログ",
    "設定ファイル名": "個人設定・JSON"
  };
  for(const [key,label] of Object.entries(labels)){
    const x=field(key);x.placeholder=init.defaults[key];x.dataset.commit="true";
    if(key==="権限ログ名")x.dataset.hint="権限設定の証跡をMarkdown形式（.md）で保存します。";
    patterns.append(el("label","field",label,x))
  }
  patterns.append(muted("任意の文字に {filename} ファイル名、{stem} 拡張子なし、{ext} 拡張子、{user} ユーザー名、{YYYYMMDD} 日付、{HHmmss} 時刻を組み合わせます。空欄は既定名を使用します。"));
  const dest=group(3,"出力後の動作");
  function explained(list,key,label,tip){
    const control=toggle(list,key,label);
    list.append(row(control,helpTip(tip)))
  }
  explained(dest,"HTMLを開く","HTML出力完了後にファイルを開く","出力したHTMLを既定のブラウザーで開きます。");
  explained(dest,"比較フォルダを開く","全ファイル出力完了後にフォルダを開く","全ファイル出力の完了時に保存先を開きます。");
  const compare=group(3,"Officeファイルの解析");
  explained(compare,"シートを含む","Excelシートの内容を取得する","対応するExcelファイルからセルの値、数式、保護設定などを取得します。");
  explained(compare,"VBA保存差分を無視","ビルド毎に変わるVBA項目を無視する","VBAの保存やビルドで変化する項目を比較対象から除きます。");

  const history=group(4,"履歴の保存");
  toggle(history,"履歴を保存","履歴機能を有効にする",true);
  for(const [key,label,max,unit] of [["履歴日数","保存期間",365,"日"],["履歴件数","ページごとの上限",200,"件"]]){
    const x=field(key);x.max=max;x.required=true;x.dataset.commit="true";x.setAttribute("aria-label",label);history.append(el("label","preference",label,x,unit))
  }
  group(4,"履歴の管理").append(muted("履歴には入力パス・検索語・SQLの接続名やオブジェクト名が含まれます。保存をオフにしても既存の履歴は残ります。保存期間や件数を減らすと、保存時に上限を超えた履歴が削除されます。"),
    row(btn("すべての履歴を消去",async()=>{
      if(!await confirmAction("履歴を消去","抽出・比較・検索・SQL定義取得の履歴を今すぐすべて消去しますか？"))return;
      try{
        await call("clearHistory");
        note.textContent="すべての実行履歴を消去しました。"
      }catch(error){report(Error("一部の履歴を消去できませんでした。"+error.message))}
      finally{document.dispatchEvent(new Event("historyChanged"))}
    })));
  const all=check("すべて",true),filters=logCategories.map(name=>check(name,true)),logText=el("pre","logText");
  logText.setAttribute("aria-label","実行ログ");logText.tabIndex=0;
  let logRows=[];
  function refreshLog(reset=false){
    if(selected!==5)return;
    const follow=reset===true||logText.scrollTop+logText.clientHeight>=logText.scrollHeight-2;
    const enabled=logCategories.filter((_,i)=>filters[i].box.checked);
    const rows=sessionLog.filter(r=>enabled.includes(r.category));
    if(reset===true||!rows.length||rows[0]!==logRows[0]){
      logText.replaceChildren();logRows=[]
    }
    const lines=document.createDocumentFragment();
    for(let i=logRows.length;i<rows.length;i++){
      const r=rows[i],span=el("span","",r.line);span.dataset.level=r.level||"INFO";
      if(i)lines.append("\n");
      lines.append(span)
    }
    logText.append(lines);logRows=rows;
    if(follow)logText.scrollTop=logText.scrollHeight
  }
  all.box.onchange=()=>{for(const x of filters)x.box.checked=all.box.checked;refreshLog(true)};
  for(const x of filters)x.box.onchange=()=>{all.box.checked=filters.every(y=>y.box.checked);refreshLog(true)};
  document.addEventListener("logChanged",refreshLog,{signal:lifetime.signal});
  function showLog(){
    if(!pages[5].hasChildNodes())pages[5].append(el("div","logFilters row",all,...filters),logText,
      row(btn("TXTに書き出す…",async()=>{
        try{
          const name=await call("logName"),path=await call("officeSavePath",{folder:prefs.保存先,name,ext:"txt"});
          if(!path)return;
          await call("saveLog",{path,text:logText.textContent});note.textContent="ログを書き出しました。"
        }catch(error){report(error)}
      }),btn("ログをクリア",()=>{sessionLog.length=0;document.dispatchEvent(new Event("logChanged"))}),
        btn("別ウィンドウで表示",()=>openLogWindow())));
    refreshLog(true)
  }

  const about=pages[6],date=el("div"),result=row();
  about.classList.add("about");about.setAttribute("aria-label","DIVEについて");about.setAttribute("role","region");result.hidden=true;result.setAttribute("role","status");
  async function loadDate(){
    date.textContent="リリース日時  確認中…";
    if(!hubDate)hubDate=call("releaseDate").catch(()=>{hubDate=null;return "未確認"});
    date.textContent="リリース日時  "+await hubDate
  }
  const update=btn("アップデートを確認",async()=>{
    result.hidden=false;
    const warning=text=>result.replaceChildren(icon("circle-exclamation"),text);
    if(active)return warning("処理が完了してからアップデートを確認してください。");
    update.disabled=true;result.replaceChildren(icon("magnifying-glass"),"確認中…");
    try{
      const version=await checkUpdate(true);
      if(active)return warning("確認を中断しました。もう一度お試しください。");
      if(version)result.replaceChildren(icon("arrow-up"),"DIVE "+version+" を利用できます。",primary("再起動",()=>{
        if(active)return warning("処理が完了してから再起動してください。");
        close();post("restart")
      }));
      else result.replaceChildren(icon("circle-check"),"現在のバージョンは最新です。")
    }catch(error){warning(error.message)}
    finally{update.disabled=false}
  },"checkUpdate");
  let clicks=0;
  const fly=aboutEffects(about);
  const aboutLogo=btn(icon("dive"),async()=>{
    fly(aboutLogo);
    if(++clicks<(prefs.開発モード?5:10))return;
    clicks=0;await changes;await persist({開発モード:!prefs.開発モード});
    if(dialog.open&&selected===6&&motion()&&prefs.開発モード)hubGlitch(dialog,aboutLogo);
    menu[7].hidden=!prefs.開発モード;
    dialog.classList.toggle("developer",prefs.開発モード)
  },"aboutLogo");
  aboutLogo.setAttribute("aria-label","DIVE ロゴ");
  about.append(aboutLogo,el("strong","","DIVE"),el("div","","Development, Inspection & Versioning Environment"),
    muted("バージョン "+init.version),date,update,result);
  const replay=primary("起動アニメーションを再生",()=>{close();setTimeout(()=>anchor("replay"),230)});
  replay.dataset.hint="設定を保存せずに閉じて、起動アニメーションを1回再生します。ドラッグで移動、クリックかEscで終了できます。";
  pages[7].append(replay);
  option(group(7,"システム"),"window-restore","GPU 描画","変更は再起動後に反映されます。",field("GPU描画"));
  async function connectionEditor(defaults=false){
    const ticket=++connectionRequest;
    const data=await call("connections",{defaults,imported});
    if(ticket!==connectionRequest||!dialog.open)return;
    connections=data;
    if(defaults)edited=true;
    hubConnections(pages[2],data,()=>edited=true)
  }
  const done=primary("保存",async()=>{
    if(saving||closing)return;
    saving=true;done.disabled=true;
    try{
      await Promise.all([changes,startupReady]);
      const before=prefs;
      prefs=await call("settings",draft());
      window.dispatchEvent(new CustomEvent("preferences",{detail:before}))
    }catch(error){validationError(error);return}
    finally{saving=false;done.disabled=false}
    close();theme();toast("設定を保存しました。")
  });
  categories.forEach(([name,key],i)=>{
    if(i===2||i===5)navList.append(el("hr"));
    const mark=icon(key);mark.dataset.tab="true";draw(mark);
    const b=btn(mark,()=>choose(i),"ghost");
    const selectedInk=el("span","selectedInk",mark.cloneNode(true));
    selectedInk.dataset.label=name;selectedInk.setAttribute("aria-hidden","true");
    b.append(name,selectedInk);navList.append(b);menu[i]=b
  });
  menu[7].hidden=!prefs.開発モード;
  dialog.classList.toggle("developer",prefs.開発モード);
  rail.append(row(icon("dive"),title("DIVE")),navList,space());
  const reset=btn("既定値",async()=>{
    const caution=selected===1?" 固定、テーマ、季節テーマ、アクセントカラーはすぐに反映されます。":"";
    if(!await confirmAction("既定値に戻す","「"+categories[selected][0]+"」の設定を既定値に戻しますか？"+caution))return;
    note.textContent="";
    for(const [key,x] of Object.entries(fields))if(pages[selected].contains(x))write(x,init.defaults[key]);
    if(selected===0){startup.checked=false;withHistory.box.checked=false}
    if(selected===1){showColor();applyNow(instant)}
    if(selected===2)await connectionEditor(true)
  });
  reset.classList.add("resetDefaults");
  sheet.onkeydown=e=>{
    if(e.key==="Enter"&&e.ctrlKey&&!e.shiftKey&&!e.metaKey&&!e.altKey&&!e.isComposing&&e.target.dataset.commit){
      e.preventDefault();if(!e.repeat)done.click()
    }
  };
  box.append(row(heading,space(),ib("xmark","閉じる",close)),sheet,end(reset,note,space(),btn("キャンセル",close),done));
  dialog.append(rail,box);body.append(dialog);dialog.oncancel=e=>{e.preventDefault();if(drag)finish({pointerId:drag.id});else close()};
  dialog.onclose=()=>{lifetime.abort();if(imported)post("discardImport");if(dialog.querySelector("#toast"))body.append($("#toast"));dialog.remove()};
  dialog.onpointerdown=e=>{
    if(e.button||e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()
  };
  pages[2].classList.add("sqlSettings");pages[3].classList.add("outputSettings");
  pages[5].classList.add("logSettings");pages[7].classList.add("devSettings");
  dialog.openLog=()=>choose(5);
  if(background){
    const image=el("img","settingsBackground");
    image.alt="";image.inert=true;image.src="data:image/png;base64,"+background;
    const turn=document.getAnimations().find(a=>a.id==="gearTurn");
    if(turn){
      image.hidden=true;
      turn.finished.then(()=>image.hidden=false,()=>image.hidden=false)
    }
    dialog.before(image);
    const remove=()=>{image.remove();image.removeAttribute("src")};
    dialog.addEventListener("close",remove,{once:true});
    for(const type of ["resize","preferences"])window.addEventListener(type,remove,{once:true,signal:lifetime.signal})
  }
  dialog.showModal();choose(log==="appearance"?1:log==="sql"?2:log===true?5:0);
  const observer=new ResizeObserver(align);
  observer.observe(navList);
  dialog.addEventListener("close",()=>{stopSlide();observer.disconnect()},{once:true});
}
