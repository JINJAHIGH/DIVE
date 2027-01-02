// Office・比較・検索で使うパス、履歴、出力操作。
// 仮想スクロール表の先頭・末尾を実際の表示位置から調べる。
function officeViewport(table){
  const rows=table.querySelector("tbody")?.rows;
  if(!rows?.length||!table.clientHeight)return [0,0];
  const box=table.getBoundingClientRect(),header=table.querySelector("thead").offsetHeight;
  const lookup=top=>{
    let l=0,r=rows.length;
    while(l<r){
      const i=(l+r)>>1;
      if(rows[i].getBoundingClientRect().bottom<=top)l=i+1;else r=i
    }
    return +rows[Math.min(l,rows.length-1)].dataset.row
  };
  return [lookup(box.top+header),lookup(box.bottom-2)]
}
function officeResize(handle,el,prop,reverse=true,max=165){
  handle.onpointerdown=e=>{
    const start=e.clientX,width=el.getBoundingClientRect().width;
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove=p=>{
      const next=Math.min(max,Math.max(34,width+(p.clientX-start)*(reverse?-1:1)));
      el.style.setProperty(prop,next+"px")
    }
  };
  handle.onlostpointercapture=()=>handle.onpointermove=null
}
function officeMap(container,table,rows,notes,indexes,side=null,next=null){
  const canvas=el("canvas","diffMap"),frame=el("div","mapWindow"),grip=el("div","mapGrip");
  const box=el("div","mapBox"+(side===0?" oldMap":""),canvas,frame,grip);
  canvas.width=98;canvas.height=680;canvas.tabIndex=0;
  canvas.dataset.hint="赤は削除、緑は追加、黄色はコメント。クリック、ドラッグ、またはキーで移動";
  canvas.setAttribute("aria-label","差分のミニマップ");
  grip.dataset.hint="ドラッグして幅を変更";
  officeResize(grip,box,"--mapSize",side!==0);
  const ctx=canvas.getContext("2d"),length=indexes.length,step=canvas.height/Math.max(length,1);
  const marks=new Set();
  for(const {pos} of notes)if(pos.side!=="file"){
    for(let i=pos.line;i<=Math.min(rows.length,pos.end_line||pos.line);i++)marks.add(pos.side+i)
  }
  indexes.forEach((index,i)=>{
    if(index==null)return;
    const [state,l,r,text]=rows[index],top=i*step,height=Math.max(1,step-.4);
    const indent=text.length-text.trimStart().length,x=5+Math.min(indent,30)*.7;
    ctx.fillStyle="#9aa4b4";
    ctx.fillRect(x,top,Math.min(92-x,(text.length-indent)*.85),height);
    if(state!=="同一"){
      ctx.fillStyle=state==="追加"?"#42ce94ac":state==="削除"?"#fa8595af":"#548ddaaf";
      const half=side==null&&state!=="項目";ctx.fillRect(half&&state==="追加"?49:0,top,half?49:98,height)
    }
    if(marks.has("old"+l)||marks.has("new"+r)||marks.has("diff"+(index+1))){
      ctx.fillStyle="#dca021";ctx.fillRect(79,top,19,5)
    }
  });
  let anchor=0,pending=false;
  function update(){
    pending=false;
    if(!table.isConnected||!table.clientHeight)return;
    const [a,b]=officeViewport(table);
    frame.style.height=Math.min(100,(b-a+1)*100/length)+"%";
    frame.style.top=(a*100/length)+"%";anchor=Math.round((a+b)/2)
  }
  function move(i){if(length)table.reveal(anchor=Math.min(length-1,Math.max(0,i)))}
  function seek(e){move(Math.floor(Math.max(0,e.offsetY)/Math.max(1,canvas.clientHeight)*length))}
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);seek(e)};
  canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId))seek(e)};
  canvas.onkeydown=e=>{
    const [a,b]=officeViewport(table),size=Math.max(1,b-a);
    const key={Home:0,End:length-1,ArrowUp:anchor-3,ArrowDown:anchor+3,PageUp:anchor-size,PageDown:anchor+size};
    if(Object.hasOwn(key,e.key)){e.preventDefault();move(key[e.key])}
    if(e.key==="Enter")next?.()
  };
  table.addEventListener("scroll",()=>{if(!pending){pending=true;requestAnimationFrame(update)}});
  new ResizeObserver(update).observe(table);requestAnimationFrame(update);
  if(side===0)container.prepend(box);else container.append(box)
}
function officeCopy(rows,groups,spans,layout,range=null){
  const table=el("table"),plain=[],dark=body.classList.contains("dark");
  for(const group of groups){
    const tr=el("tr"),line=[];
    group.forEach((n,j)=>{
      if(n==null){tr.append(el("td"),el("td"));line.push("");return}
      const [state,l,r,text]=rows[n],chars=Array.from(text);
      const lo=n+1===range?.line?range.start_column:0,hi=n+1===range?.end_line?range.end_column:chars.length;
      const raw=chars.slice(lo,hi).join("");
      line.push(raw);
      const background=state==="追加"?(dark?"#124333":"#daf6e6"):state==="削除"?(dark?"#592831":"#fce7eb"):dark?"#242424":"#fff";
      const style="background-color:"+background+";color:"+(dark?"#eee":"#202124")+";white-space:pre;font-family:Consolas,monospace";
      if(!range||group.length>1||range.line!==range.end_line||(!lo&&hi===chars.length)){
        for(const value of group.length>1?[j?r:l]:[l,r]){
          const td=el("td","",String(value||""));td.style.cssText=style+";text-align:right";tr.append(td)
        }
      }
      function slice(parts=[]){
        return parts.filter(([a,b])=>b>lo&&a<hi).map(([a,b,...rest])=>[Math.max(0,a-lo),Math.min(b,hi)-lo,...rest])
      }
      const td=el("td");td.style.cssText=style;td.setAttribute("x:str",raw);
      officePaint(td,raw,slice(spans[n]),slice(layout?.highlights[n]));
      const walker=document.createTreeWalker(td,NodeFilter.SHOW_TEXT);
      while(walker.nextNode())walker.currentNode.data=walker.currentNode.data.replaceAll(" ","\xa0").replaceAll("\t","\xa0".repeat(4));
      for(const part of td.children){
        if(part.classList.contains("token"))part.style.color=part.style.getPropertyValue(dark?"--dark":"--light");
        if(part.classList.contains("changedPart")){
          part.style.backgroundColor=state==="追加"?"#42ce94":"#fa8595";part.style.fontWeight="bold"
        }
      }
      tr.append(td)
    });
    plain.push(line.join("\t"));table.append(tr)
  }
  return call("clipboard",{text:plain.join("\n"),html:table.outerHTML})
}
function officeNotesArea(panel,notes,memory){
  const handle=el("div","notesSizer"),summary=panel.firstChild;
  handle.dataset.hint="ドラッグしてコメント一覧の幅を変更";
  panel.append(handle);panel.open=!!memory.open;
  panel.style.width=(memory.width||490)+"px";
  handle.onpointerdown=e=>{
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove=event=>{
      const box=panel.getBoundingClientRect();
      memory.width=Math.min(panel.parentElement.clientWidth,Math.max(210,event.clientX-box.left));
      panel.style.width=memory.width+"px"
    }
  };
  handle.onlostpointercapture=()=>handle.onpointermove=null;
  summary.onclick=e=>{
    e.preventDefault();
    const show=memory.open=!memory.open;
    const start=panel.open?notes.getBoundingClientRect().height:0;
    panel.open=true;
    notes.getAnimations().forEach(a=>a.cancel());
    if(!motion()){panel.open=show;return}
    const target=show?notes.getBoundingClientRect().height:0;
    const animation=notes.animate([{height:start+"px",opacity:show?0:1},{height:target+"px",opacity:show?1:0}],
      {duration:210,easing:"cubic-bezier(.18,.78,.18,1)"});
    animation.onfinish=()=>panel.open=memory.open
  }
}
function officePaths(text){
  return text.split(/\r?\n/).map(line=>{
    const path=line.trim().replace(/^"|"$/g,"");
    if(/^file:\/\//i.test(path))try{
      const url=new URL(path);
      return (url.host?"\\\\"+url.host:"")+decodeURIComponent(url.pathname).replace(/^\/(?=[a-z]:)/i,"").replaceAll("/","\\")
    }catch{return path}
    return path
  }).filter(path=>path&&!path.startsWith("#"))
}
async function officeDropPaths(event){
  event.preventDefault();event.stopPropagation();
  const files=Array.from(event.dataTransfer.files);
  const raw=files.length?await call("drop",{},files):event.dataTransfer.getData("text/uri-list")||event.dataTransfer.getData("text/plain");
  return officePaths(raw)
}
function officePathInput(field,multi=false,kind="folder"){
  const wrapped=field.tagName==="TEXTAREA"&&!multi;
  if(wrapped){
    field.rows=kind==="folder"?3:2;field.style.resize="none";field.style.overflowWrap="anywhere";
    field.addEventListener("keydown",e=>{if(!e.isComposing&&e.key==="Enter"&&!e.ctrlKey)e.preventDefault()})
  }
  if(kind==="folder"){
    field.ondragover=e=>e.preventDefault();
    field.ondrop=async e=>add(await officeDropPaths(e),true)
  }
  async function add(paths,drop=false){
    if(!paths?.length)return;
    if(!multi&&paths.length>1){toast("ファイルかフォルダを1件だけ指定してください。");return}
    if(!multi&&drop){
      const url=paths[0],actual=await call("pathLocation",{text:url});
      if(!actual)return toast("指定したファイルまたはフォルダが見つかりません。");
      const clean=s=>s.replaceAll("/","\\").toLowerCase().replace(/\\+$/,"");
      if(clean(actual)!==clean(url)){
        if(kind==="folder")return toast("フォルダをドロップしてください。");
        if(kind==="html"&&!/\.html?$/i.test(url))return toast("HTMLまたは結果フォルダをドロップしてください。")
      }
    }
    field.value=[multi?field.value.trim():"",...paths].filter(Boolean).join("\n");
    field.dispatchEvent(new Event("input",{bubbles:true}))
  }
  field.addEventListener("paste",e=>{
    const files=Array.from(e.clipboardData.files||[]);
    if(files.length){e.preventDefault();call("drop",{},files).then(v=>add(officePaths(v),true)).catch(fail)}
    else if(e.clipboardData.getData("text/plain")){
      const raw=e.clipboardData.getData("text/plain");
      if(/^\s*["']?(?:file:\/\/|[a-z]:[\\/]|\\\\)/i.test(raw)){
        e.preventDefault();
        const paths=officePaths(raw);
        add(paths,true).catch(fail)
      }
    }else{
      e.preventDefault();call("clipboardFiles").then(v=>add(v,true)).catch(fail)
    }
  });
  return add
}
function officeKey(nodes,action){
  for(const field of nodes)field.addEventListener("keydown",e=>{
    if(e.isComposing||e.repeat||!e.ctrlKey||e.shiftKey||e.altKey||e.key!=="Enter")return;
    e.preventDefault();e.stopPropagation();Promise.resolve(action()).catch(fail)
  })
}
document.addEventListener("click",async e=>{
  const target=e.target.closest("#status,.logText");
  if(!e.ctrlKey||!target)return;
  let text=target.dataset.hint||target.textContent,position;
  if(target.matches(".logText")){
    const range=document.caretRangeFromPoint(e.clientX,e.clientY);
    if(!range||!target.contains(range.startContainer))return;
    const index=range.startOffset,all=range.startContainer.textContent;
    const start=all.lastIndexOf("\n",index-1)+1;
    text=all.slice(start).split("\n")[0];position=Array.from(all.slice(start,index)).length
  }
  const path=await call("pathLocation",{text,position});
  if(path)await call("folder",{path})
});
function officeOutputOptions(group,log){
  return [withHelp(group,"「VBAまとめ」に標準モジュール、クラスモジュール、ドキュメントモジュール、フォームの種類別にコードを保存します。"),
    withHelp(log,"抽出結果の「ログ」に「実行ログ.txt」を保存します。")]
}
function outputButton(label,show,main=false){
  const b=btn(label,()=>show(),main?"primary":"");
  b.ondragover=e=>{e.preventDefault();b.classList.add("drop")};
  b.ondragleave=()=>b.classList.remove("drop");
  b.ondrop=async e=>{
    e.preventDefault();e.stopPropagation();b.ondragleave();
    const paths=await officeDropPaths(e);
    if(paths.length!==1)return toast("出力先フォルダを1件だけ指定してください。");
    const path=paths[0],folder=await call("pathLocation",{text:path});
    const normal=value=>String(value).toLowerCase().replaceAll("/","\\").replace(/\\+$/,"");
    if(!folder||normal(folder)!==normal(path))return toast("フォルダをドロップしてください。");
    return show(path)
  };
  return b
}
function officeExport(label,save,{html=false,office=false,folder="",name="",asFile=false,visible=0,filterActive=false,drop="",full=true}={}){
  const dir=input("出力先フォルダ",drop||prefs.保存先||folder,true);
  const group=check("モジュール別テキストファイル生成"),log=check("詳細ログを保存する");
  const key=html?"HTMLを開く":"比較フォルダを開く";
  const open=check(html?"出力完了後にファイルを開く":"出力完了後にフォルダを開く",(html||full)&&prefs[key]);
  const also=check("出力完了後に出力先フォルダを開く",true);
  const filtered=check("絞り込みを適用する");filtered.box.disabled=!filterActive;

  let dialog;
  async function perform(){
    let output=dir.value.trim().replace(/^"|"$/g,""),destination;
    if(asFile&&!drop){
      destination=await call("officeSavePath",{folder:output,name});
      if(!destination)return;
      output=destination.slice(0,destination.lastIndexOf("\\")+1)
    }
    if(!output)return;
    if((html||full)&&prefs[key]!==open.box.checked){
      const updated=await call("settings",{settings:{[key]:open.box.checked}});
      prefs[key]=updated[key]
    }
    return run("保存",async()=>{
      const result=await save({output,split:group.box.checked,log:log.box.checked,filtered:filtered.box.checked,destination});
      if(!result)return "出力をキャンセルしました。";
      dialog?.close();
      if(open.box.checked){
        if(full||html)await call("openSaved",{path:result});else await call("folder",{path:output})
      }
      if(destination&&also.box.checked)await call("folder",{path:output});
      toast("出力しました。 "+result)
    })
  }
  if(drop)return perform();
  const submit=primary("出力",perform);
  dir.oninput=()=>submit.disabled=!asFile&&!dir.value.trim();dir.oninput();
  officeKey([dir],()=>submit.click());officePathInput(dir);
  dir.classList.add("officePath");
  const choose=btn("参照…",async()=>{dir.value=await call("pick",{mode:"folder"})||dir.value;dir.oninput()});
  dialog=modal(label,stack(!asFile&&row(dir,choose),
    name&&muted((html?"ファイル名の例　":"フォルダ名の例　")+name),
    !html&&office&&row(...officeOutputOptions(group,log)),asFile&&visible!==null&&stack(filtered,muted("ファイル一覧に表示されている "+visible+" 件の差分のみを出力します。")),
    open,asFile&&also),[btn("キャンセル",()=>dialog.close()),submit]);
  return dialog
}
function recordTime(){const d=new Date();return new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,19)}
async function withHistory(key,mode,options,work,summary){
  const time=recordTime();
  let result;
  try{result=await work()}
  catch(error){await remember(key,mode,options,"—","失敗",time);throw error}
  const [count,state]=summary(result);
  await remember(key,mode,options,count,state,time);return result
}
function historyState(states){
  return [states.length,!states.length||states.every(s=>s==="失敗")?"失敗":states.every(s=>s==="成功")?"成功":"一部成功"]
}
function restoredOptions(reset){
  const message=muted("履歴の設定を使用中です。"),bar=row(message,btn("現在の設定に戻す",()=>bar.reset()));
  bar.hidden=true;bar.reset=()=>{bar.hidden=true;reset()};
  return bar
}
function chooseFolders(direct,nested){
  return new Promise(resolve=>{
    const dlg=modal("抽出の確認",stack("サブフォルダにもOfficeファイルが含まれています。","抽出対象にサブフォルダも含みますか？",
      muted("直下のみ　"+direct+"ファイル"),muted("サブフォルダ含む　"+(direct+nested)+"ファイル")),
      [btn("キャンセル",()=>dlg.close()),btn("はい",()=>dlg.close("all")),primary("いいえ",()=>dlg.close("direct"))]);
    dlg.addEventListener("close",()=>resolve(dlg.returnValue?dlg.returnValue==="all":null))
  })
}
function extractFind(files,context,jump){
  const hint="抽出結果を横断検索",project=el("div","projectSlot");
  const trigger=ib("magnifying-glass",hint+" (Ctrl+F)",open);
  const box=el("div","extractFind",project,trigger),dlg=el("dialog","extractSearch");
  const query=input("検索する文字列"),history=el("datalist"),status=muted(""),results=el("div","findResults");
  const scope=select(["現在の抽出対象",...(files.length>1?["すべての抽出対象"]:[]),"表示中のデータ"]);
  const target=select(["すべて","VBAソース","値","数式"]),order=select(["行","列"]);
  const exact=check("大文字と小文字を区別"),width=check("半角と全角を区別");
  const whole=check("行全体が一致"),word=check("単語単位"),wildcard=check("ワイルドカード（*、?）",true);
  const options=el("details","findSettings",el("summary","","検索オプション"),
    el("div","findGrid",stack(el("label","","検索場所",scope),el("label","","検索対象",target),el("label","","検索方向",order)),
      stack(exact,whole,width,word,wildcard)));
  const close=()=>dlg.close();
  const heading=row(icon("magnifying-glass"),title(hint),space(),ib("xmark","閉じる",close));
  heading.classList.add("findTitle");
  options.open=true;
  history.id="extractTerms";query.setAttribute("list",history.id);query.autofocus=true;
  query.autocomplete="off";
  const all=btn("すべて検索",()=>seek(0)),prev=btn("前を検索",()=>seek(-1)),next=primary("次を検索",()=>seek(1));
  dlg.setAttribute("aria-label",hint);status.setAttribute("role","status");
  dlg.append(stack(heading,row(query,history),options,row(status,space(),all,prev,next,btn("閉じる",close)),results));
  let hits=null,index=-1,version=0,list;
  function place(x,y){
    dlg.style.margin="0";
    dlg.style.left=Math.max(0,Math.min(innerWidth-dlg.offsetWidth,x))+"px";
    dlg.style.top=Math.max(0,Math.min(innerHeight-dlg.offsetHeight,y))+"px"
  }
  const fit=new ResizeObserver(()=>{
    if(dlg.open&&dlg.style.left)place(parseFloat(dlg.style.left),parseFloat(dlg.style.top))
  });
  dlg.onclose=()=>{
    if(dlg.open)return;
    version++;fit.disconnect();dlg.remove();
    if(!hits)status.textContent=""
  };
  function reset(){
    version++;hits=null;index=-1;status.textContent="";results.replaceChildren();list=null;
    const sheet=scope.selectedIndex>=filesScopeCount;
    target.options[1].disabled=sheet;
    if(sheet&&target.value==="VBAソース")target.selectedIndex=0;
    const cells=sheet||["値","数式"].includes(target.value);
    order.disabled=!cells;setHint(order,cells?"":"値・数式またはシートを選択すると変更できます");
    whole.lastChild.textContent=cells?"セル内容が完全に一致":"行全体が一致";
    all.disabled=prev.disabled=next.disabled=!query.value
  }
  const filesScopeCount=scope.options.length;
  function open(){
    if(!dlg.open){
      const {sheetsInfo:sheets,current}=context(),old=scope.value;
      scope.options.length=filesScopeCount;
      for(const sheet of sheets)scope.add(new Option("シート　"+sheet.シート名,sheet.保存先));
      scope.options[filesScopeCount-1].disabled=!(current>=0&&current!=null);
      scope.value=old;
      if(scope.selectedIndex<0||scope.selectedOptions[0].disabled)scope.selectedIndex=0;
      if(old!==scope.value||scope.value==="表示中のデータ")reset();
      body.append(dlg);dlg.showModal();fit.observe(dlg);fit.observe(body)
    }
    query.focus({preventScroll:true});query.select()
  }
  function excerpt(text,a,b){
    const chars=Array.from(text);
    return el("span","",a>40?"…":"",chars.slice(Math.max(0,a-40),a).join(""),
      el("mark","",chars.slice(a,b).join("")),chars.slice(b,b+80).join(""),chars.length>b+80?"…":"")
  }
  function showList(){
    if(list)return;
    list=columns(["ファイル","場所","行・セル","内容"],hits,([ [i,,path],n,text,a,b,kind ],k)=>{
      return [files[i].name,kind?path.split("/").at(-2)+" ・ "+kind:path,btn(String(n),()=>move(k)),excerpt(text,a,b)]
    });
    list.onclick=e=>{
      const tr=e.target.closest("tr[data-row]");
      if(tr&&!e.target.closest("button"))move(+tr.dataset.row).catch(fail)
    };
    results.replaceChildren(list)
  }
  async function move(k){
    index=(k+hits.length)%hits.length;
    status.textContent=(index+1)+" / "+hits.length+" 件";
    if(list){
      list.reveal(index);
      for(const tr of list.querySelectorAll("tbody tr"))tr.classList.toggle("selected",+tr.dataset.row===index)
    }else{
      const [[i,,path],n,text,a,b,kind]=hits[index];
      const place=kind?path.split("/").at(-2)+" ・ "+kind+" ・ "+n:path+" ・ "+n+" 行";
      results.replaceChildren(el("div","findMatch",muted(files[i].name+"　"+place),excerpt(text,a,b)))
    }
    await jump(...hits[index])
  }
  async function seek(direction){
    if(!query.value)return;
    if(!hits){
      const ticket=++version,app=context(),sheet=scope.selectedIndex>=filesScopeCount;
      const args={query:query.value,positions:true,word:word.box.checked,whole:whole.box.checked,
        caseSensitive:exact.box.checked,ignoreWidth:!width.box.checked,wildcard:wildcard.box.checked,
        byColumn:order.selectedIndex===1,target:sheet&&target.value==="すべて"?"セル":target.value};
      if(scope.value!=="すべての抽出対象")args.item=app.item;
      if(scope.value==="表示中のデータ")args.index=app.current;
      if(sheet)args.index=app.paths.indexOf(scope.value+"/セル.jsonl");
      const terms=[query.value,...Array.from(history.options,o=>o.value).filter(t=>t!==query.value)].slice(0,12);
      history.replaceChildren(...terms.map(t=>new Option(t,t)));
      status.textContent="検索中…";
      let data;
      try{data=await call("findExtract",args)}
      catch(error){if(ticket===version)status.textContent=error.message;return}
      if(ticket!==version)return;
      hits=data
    }
    if(!hits.length){status.textContent="一致なし";return}
    if(!direction){showList();status.textContent=hits.length+" 件";return}
    await move(index<0?(direction>0?0:-1):index+direction)
  }
  dlg.addEventListener("input",reset);
  dlg.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.ctrlKey&&e.key.toLowerCase()==="f"){e.preventDefault();e.stopPropagation();open()}
    if(e.key==="Enter"&&e.target===query){e.preventDefault();seek(e.shiftKey?-1:1).catch(fail)}
  };
  heading.onpointerdown=e=>{
    if(e.button||e.target.closest("button"))return;
    const rect=dlg.getBoundingClientRect(),dx=e.clientX-rect.left,dy=e.clientY-rect.top;
    heading.setPointerCapture(e.pointerId);
    heading.onpointermove=p=>place(p.clientX-dx,p.clientY-dy)
  };
  heading.onlostpointercapture=()=>heading.onpointermove=null;
  dlg.onclick=e=>{
    if(e.target!==dlg)return;
    const r=dlg.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()
  };
  box.project=project;box.reset=reset;box.openSearch=open;
  return box
}
function officeFind(hint,compare,search,jump){
  const query=input(hint),wildcard=check("ワイルドカード（*、?）",true),word=check("単語単位"),exact=check("大文字と小文字を区別");
  const scope=select(["現在のファイル","全ファイル"],"全ファイル"),side=select(["すべて","変更前","変更後"]);
  const hits=stack(),counter=muted(""),detail=el("details","",el("summary","","詳細モード"),row(compare&&side,wildcard,word,exact));
  let found=null,current=-1,stamp=0;
  const reset=()=>{found=null;current=-1;counter.textContent="";hits.replaceChildren();stamp++};
  const move=i=>{
    current=(i+found.length)%found.length;counter.textContent=(current+1)+" / "+found.length;
    return jump(...found[current],found)
  };
  async function seek(direction){
    if(!query.value.trim())return;
    if(!found){
      const ticket=++stamp;
      const result=await search({query:query.value,word:word.box.checked,wildcard:wildcard.box.checked,
        caseSensitive:exact.box.checked,positions:true,side:["all","old","new"][side.selectedIndex]},scope.selectedIndex===0);
      if(ticket!==stamp)return;
      found=result;
      hits.replaceChildren(el("details","",el("summary","","検索結果一覧"),columns(["行","内容"],found.map(([,n,s],i)=>[btn(String(n),()=>move(i)),s]))))
    }
    if(found.length)return move(current<0?(direction===1?0:-1):current+direction);
    counter.textContent="一致なし"
  }
  const controls=row(query,scope,counter,btn("前を検索",()=>seek(-1)),btn("検索",()=>seek(1)));
  const box=el("details","officeFind",el("summary","",hint),controls,detail,hits);
  box.reset=reset;box.addEventListener("input",reset);
  query.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();seek(e.shiftKey?-1:1).catch(fail)}};
  return box
}
// 構文色・行内差分・コメント・検索の各範囲を同じ座標で描く。
function officePaint(cell,text,tokens=[],changes=[],notes=[],hits=[]){
  if(!tokens.length&&!changes.length&&!notes.length&&!hits.length){cell.textContent=text;return}
  const chars=Array.from(text),events=new Map();
  function point(i,kind,diff){
    const n=Math.max(0,Math.min(i,chars.length));
    if(!events.has(n))events.set(n,[]);
    events.get(n).push([kind,diff])
  }
  for(const [a,b,k] of tokens){point(a,k,1);point(b,k,-1)}
  for(const [set,key] of [[changes,"changedPart"],[notes,"annotated"],[hits,"hit"]]){
    for(const [a,b] of set){point(a,key,1);point(b,key,-1)}
  }
  let start=0;
  const active=new Map();
  events.set(chars.length,[]);
  for(const [end,edits] of [...events].sort((a,b)=>a[0]-b[0])){
    if(end>start){
      const part=el("span","",chars.slice(start,end).join(""));
      for(const [key,n] of active)if(n>0){
        if(init.light[key]){
          part.classList.add("token");
          part.style.setProperty("--light",init.light[key]);part.style.setProperty("--dark",init.dark[key])
        }else if(["annotated","changedPart","hit"].includes(key))part.classList.add(key)
      }
      if(active.has("annotated"))part.dataset.noteColumn=start;
      cell.append(part)
    }
    for(const [k,d] of edits){const count=(active.get(k)||0)+d;if(count)active.set(k,count);else active.delete(k)}
    start=end
  }
  if(!chars.length&&notes.length)cell.append(el("mark",""," "))
}
function compareSheet(rows,grid,edit,entries){
  let key=null;
  const data=[];
  for(const [i,[state,,,text]] of rows.entries()){
    if(state==="項目"){
      const cut=text.indexOf(" / ");
      key={address:cut<0?text:text.slice(0,cut),kind:cut<0?"":text.slice(cut+3),old:[],new:[],line:i+1,cut,changed:false};
      data.push(key)
    }else if(key){
      if(state!=="同一")key.changed=true;
      if(state!=="削除")key.new.push(i+1);
      if(state!=="追加")key.old.push(i+1)
    }
  }
  const filter=select(["すべて",...new Set(data.map(x=>x.kind).filter(Boolean))]);
  const changes=check("差分のみ",prefs.表の差分のみ),area=stack(),details=el("div","rv officePreview"),languages=new Map();
  function draw(){
    const records=data.filter(r=>(!changes.box.checked||r.changed)&&(!filter.selectedIndex||filter.value===r.kind));
    const values=records.map(r=>[r.address,r.kind,!r.changed?"同一":!r.old.length?"追加":!r.new.length?"削除":"変更",
      ...[r.old,r.new].map(lines=>lines.map(n=>rows[n-1][3]).join("\n"))]);
    const table=columns(["番地・範囲","項目","状態","基準","比較対象"],records,r=>{
      const i=records.indexOf(r);
      return values[i].map((v,j)=>{
        const lines=(j===3?r.old:j===4?r.new:null);
        const line=lines?.[0]||r.line,end=lines?.at(-1)||r.line;
        const a=j===1&&r.cut>=0?r.cut+3:0,b=j===0&&r.cut>=0?r.cut:Array.from(rows[end-1][3]).length;
        const pos={side:"diff",line,...(line!==end||b>a?{start_column:a,end_line:end,end_column:b}:{})};
        const notes=entries.filter(e=>e.pos.side==="diff"&&e.pos.line===line&&e.pos.start_column===pos.start_column&&e.pos.end_column===pos.end_column);
        const cell=el("span",notes.length?"sheetValue annotated":"sheetValue",v);
        cell.tabIndex=0;cell.dataset.hint=notes.map(e=>e.note.text).join("\n")||"右クリックでコメント";
        cell.onclick=()=>{
          const raw=j<3?JSON.stringify({番地:r.address,項目:r.kind,状態:values[i][2],基準:values[i][3],比較対象:values[i][4]},null,2):v;
          ReportUI.preview(details,raw,"",j<3?"json":"");
          officePreview(details,{[r.kind]:raw},languages)
        };
        cell.oncontextmenu=e=>{e.preventDefault();edit(pos)};
        cell.onkeydown=e=>{if(e.ctrlKey&&e.code==="Space"){e.preventDefault();edit(pos)}};
        return cell
      })
    });
    const copy=btn("表をコピー",()=>copyTable([["番地・範囲","項目","状態","基準","比較対象"],...values]));
    details.replaceChildren();area.replaceChildren(row(filter,changes,copy),table,details)
  }
  filter.onchange=changes.box.onchange=draw;
  draw();return area
}
function commentLabel({note}){return note.user_id+"　"+note.text}
function chooseComment(matches,edit){
  const dlg=modal("コメントを選択",stack(...matches.map(entry=>btn(commentLabel(entry),()=>{
    dlg.close();return edit(entry.pos)
  }))))
}
function officeSide(rows,layout,edit,entries,hide,grid){
  if(!layout)return muted("表示できる差分がありません。");
  const choices=languageSelect(["自動",...init.languages],grid.language.value),filter=input("左右の内容を検索");
  const controls=check("差分のみ",grid.changes.checked),area=stack(),view=stack(),button=btn("選択範囲にコメント",()=>{
    const sel=getSelection();
    if(!sel.rangeCount||sel.isCollapsed)return;
    const range=sel.getRangeAt(0);
    function point(node,offset){
      const cell=(node.nodeType===1?node:node.parentElement).closest(".sideCode");
      if(!cell)return;
      const prefix=document.createRange();prefix.selectNodeContents(cell);prefix.setEnd(node,offset);
      return [cell.dataset.side,+cell.dataset.line,Array.from(prefix.toString()).length]
    }
    const a=point(range.startContainer,range.startOffset),b=point(range.endContainer,range.endOffset);
    if(a&&b&&a[0]===b[0]&&a[1]&&b[1])return edit({side:a[0],line:a[1],start_column:a[2],end_line:b[1],end_column:b[2]});
    toast("片側だけで選択してください。")
  });
  let selected=0,activePairs=[];
  const draw=()=>{
    const text=filter.value.toLowerCase();
    const pairs=layout.pairs.filter(pair=>(!controls.box.checked||pair.some(n=>n!=null&&rows[n][0]!=="同一"))&&
      (!text||pair.some(n=>n!=null&&String(rows[n][3]).toLowerCase().includes(text))));
    const table=columns(["変更前","変更後"],pairs,pair=>pair.map((n,i)=>{
      if(n==null)return el("div","blankSide");
      const r=rows[n],side=i?"new":"old",line=r[i+1],cell=el("span","sideCode"),wrap=el("div",r[0]==="削除"?"minus":r[0]==="追加"?"plus":"",el("small","",String(line)+"　"),cell);
      cell.dataset.side=side;cell.dataset.line=line;
      const notes=hide?[]:entries.filter(e=>e.pos.side===side&&line&&line>=e.pos.line&&line<=(e.pos.end_line||e.pos.line));
      const ranges=notes.map(({pos})=>[line===pos.line?pos.start_column??0:0,line===pos.end_line?pos.end_column:Infinity]);
      officePaint(cell,r[3],grid.syntax()[n],layout.highlights[n],ranges);
      const pointed=grid.bindNotes(cell,notes,ranges);
      cell.tabIndex=0;
      const add=e=>{
        e.preventDefault();
        if(!getSelection().isCollapsed)return button.click();
        if(!line)return;
        const matches=pointed.candidates?.(e)||[];
        if(matches.length>1)return chooseComment(matches,edit);
        edit(pointed(e)?.pos||{side,line})
      };
      cell.oncontextmenu=add;cell.onkeydown=e=>{if(e.ctrlKey&&e.code==="Space")add(e)};
      return wrap
    }));
    table.classList.add("officeSide");view.replaceChildren(table);activePairs=pairs;
    area.current=()=>selected;
    const update=()=>{
      const [first]=officeViewport(table);
      const n=pairs[first]?.find(i=>i!=null);
      if(n!=null)selected=n+1
    };
    table.addEventListener("scroll",update);
    if(pairs.length){
      view.classList.add("mapPair");
      for(const k of [0,1])officeMap(view,table,rows,hide?[]:entries,pairs.map(pair=>pair[k]),k)
    }else view.classList.remove("mapPair");
    table.oncopy=e=>{
      const selection=getSelection();if(!selection.rangeCount||selection.isCollapsed)return;
      const range=selection.getRangeAt(0);
      const point=(node,offset)=>{
        const cell=(node.nodeType===1?node:node.parentElement).closest(".sideCode");
        if(!cell)return;
        const prefix=document.createRange();prefix.selectNodeContents(cell);prefix.setEnd(node,offset);
        const i=+cell.closest("tr").dataset.row,j=cell.dataset.side==="old"?0:1;
        return [i,j,Array.from(prefix.toString()).length]
      };
      const a=point(range.startContainer,range.startOffset),b=point(range.endContainer,range.endOffset);
      if(!a||!b)return;
      e.preventDefault();
      const slice=pairs.slice(a[0],b[0]+1),same=a[1]===b[1];
      const subset=same?slice.map(pair=>[pair[a[1]]]).filter(([n])=>n!=null):slice;
      officeCopy(rows,subset,grid.syntax(),layout,{line:pairs[a[0]][a[1]]+1,end_line:pairs[b[0]][b[1]]+1,start_column:a[2],end_column:b[2]}).catch(fail)
    };
    area.jump=n=>{const i=pairs.findIndex(pair=>pair.includes(n-1));if(i>=0)table.reveal(i)}
  };
  controls.box.onchange=()=>{grid.changes.checked=controls.box.checked;grid.changes.onchange();draw()};
  choices.onchange=()=>{grid.language.value=choices.value;grid.language.onchange()};
  filter.oninput=draw;
  grid.refreshSide=value=>{if(typeof value==="boolean")controls.box.checked=value;draw();if(selected)area.jump(selected)};
  draw();
  area.append(row(filter,choices),row(controls,button,ib("copy","左右を表でコピー",()=>officeCopy(rows,activePairs,grid.syntax(),layout))),view);return area
}
function previewTop(code,pre){
  const top=ib("arrow-up","先頭へ戻る",()=>{
    const y=pre.scrollTop;tween(410,t=>pre.scrollTop=y*(1-t)**3)
  });
  top.classList.add("backTop");top.hidden=true;code.append(top);
  pre.addEventListener("scroll",()=>top.hidden=pre.scrollTop<pre.clientHeight/2);
}
// 抽出結果では検索ダイアログを使い、コードの操作はスクロール領域の外に固定する。
function extractCode(parent,content,{name,languages,match,offset=0,fullText}){
  const code=ReportUI.codeView(parent,content);
  if(!code)return;
  const {view,pre,text,rows:lines,drawMap}=code;
  const frame=el("div","codeFrame"),language=languageSelect(["自動",...init.languages]);
  const copy=ib("copy","全文コピー",async()=>{
    const value=fullText?await fullText():text;
    await call("clipboard",{text:value},undefined,copy)
  });
  copy.classList.add("codeCopy");
  language.classList.add("codeLanguage");
  language.value=languages.get(name)||"自動";
  view.prepend(frame);frame.append(pre,copy,language);
  previewTop(frame,pre);
  if(fullText)view.after(muted("表示上限に達しました。全文はコピーできます。"));
  pre.textContent=text;
  let revision=0;
  async function paint(){
    const ticket=++revision,lang=language.value,auto=!language.selectedIndex;
    languages.set(name,lang);
    const data=await call("syntax",{name,rows:lines.map(s=>["同一","","",s]),language:auto?"":lang});
    if(ticket!==revision||!view.isConnected)return;
    if(auto)language.options[0].text=data.language+"（自動）";
    setHint(language,language.selectedOptions[0].text);
    const frag=document.createDocumentFragment();
    lines.forEach((s,i)=>{
      const number=i+1+offset,part=el("span");
      if(match?.line===number){
        const chars=Array.from(s);
        part.append(chars.slice(0,match.a).join(""),el("mark","",chars.slice(match.a,match.b).join("")),chars.slice(match.b).join(""))
      }else officePaint(part,s,data.spans[i]);
      frag.append(el("span","ln",String(number)),part,"\n")
    });
    pre.replaceChildren(frag);
    requestAnimationFrame(()=>{
      drawMap();
      if(ticket===1)pre.querySelector("mark")?.scrollIntoView({block:"center",inline:"nearest"})
    })
  }
  language.onchange=()=>paint().catch(fail);
  language.onchange()
}
function officePreview(view,files,remembered=new Map()){
  view.previewObserver?.disconnect();
  function prepare(pre){
    if(pre.dataset.ready)return;
    pre.dataset.ready="1";
    const code=pre.parentElement,bar=code.previousElementSibling;
    previewTop(code,pre);
    const language=languageSelect(["自動",...init.languages]),field=bar.querySelector("input");
    const current=view.querySelector(".bar button.active")?.textContent;
    const name=Object.keys(files).find(key=>files[key]&&pre.textContent.includes(files[key].slice(0,60)))||current||"";
    language.value=remembered.get(name)||"自動";
    const lines=[...pre.querySelectorAll(".ln")].map(label=>{
      let text="";
      for(let node=label.nextSibling;node&&!node.classList?.contains("ln");node=node.nextSibling)text+=node.textContent;
      return text.replace(/\n$/,"")
    });
    async function paint(){
      if(!lines.length||field.value)return;
      const lang=language.value;remembered.set(name,lang);
      const data=await call("syntax",{name,rows:lines.map(s=>["同一","","",s]),language:language.selectedIndex?lang:""});
      if(field.value||lang!==language.value)return;
      const frag=document.createDocumentFragment();
      lines.forEach((s,i)=>{
        const part=el("span");officePaint(part,s,data.spans[i]);
        frag.append(el("span","ln",String(i+1)),part,"\n")
      });
      pre.replaceChildren(frag);language.dataset.hint=data.language
    }
    language.onchange=paint;bar.append(language);
    field.addEventListener("input",()=>{if(!field.value)paint().catch(fail)});
    if(language.selectedIndex)paint().catch(fail)
  }
  const update=()=>view.querySelectorAll(".rv-code pre:not([data-ready])").forEach(prepare);
  view.previewObserver=new MutationObserver(update);
  view.previewObserver.observe(view,{childList:true,subtree:true});update()
}
function officeTree(items,details,chosen,collapsed,onpick,context){
  const list=el("div","officeTree"),filter=input("絞り込み");
  const buttons=new Map();
  function draw(){
    buttons.clear();list.replaceChildren();
    const groups=new Map();
    for(const {index,name,state,notes} of items){
      if(!name.toLowerCase().includes(filter.value.toLowerCase()))continue;
      const path=name.split(/[\\/]/);let parent=list,prefix="";
      for(const folder of path.slice(0,-1)){
        prefix+=folder+"/";
        if(!groups.has(prefix)){
          const content=el("div"),group=el("details","",el("summary","",folder),content),key=prefix;
          group.open=!collapsed.has(key)||!!filter.value;
          group.ontoggle=()=>{if(!filter.value)group.open?collapsed.delete(key):collapsed.add(key)};
          parent.append(group);groups.set(key,content)
        }
        parent=groups.get(prefix)
      }
      const info=details[index],[label,color]=info.label,tag=el("span","fileTag",label||icon("file-code"));
      if(color)tag.style.color=color;
      const button=btn(tag,()=>onpick(index),"ghost");
      button.append(info.title||path.at(-1),"　"+state,notes.length?"　●":"");
      button.dataset.hint=[name,state,...notes.map(({note})=>note.text)].join("\n");
      button.classList.toggle("active",index===chosen);
      button.oncontextmenu=e=>{e.preventDefault();context(index)};
      buttons.set(index,button);parent.append(button)
    }
  }
  filter.oninput=draw;draw();
  const root=stack(filter,list);
  root.select=i=>{
    chosen=i;
    for(const [index,b] of buttons)b.classList.toggle("active",index===i);
    const button=buttons.get(i);
    if(button){for(let node=button.parentElement;node!==list;node=node.parentElement)if(node.tagName==="DETAILS")node.open=true}
  };
  return root
}
function officeSources(sources,enabled,change){
  const slider=el("div","sourceSlider"),groups=el("div","sourceChoices",slider),options=el("div","sourceOptions"),box=el("details","officeSources",el("summary","","絞り込み"),el("div","",groups,options));
  let timer;
  for(const [kind,name] of ["通常ファイル","Officeファイル"].entries()){
    const files=[...new Set(sources.filter(r=>r[3]===kind).map(r=>r[0]))];
    if(!files.length)continue;
    const all=check(name+"　›",true);all.classList.add("sourceGroup");
    function refresh(){
      const n=files.filter(f=>enabled.has(f)).length;
      all.box.checked=n===files.length;all.box.indeterminate=n>0&&n<files.length
    }
    function render(){
      slider.style.translate="0 "+all.offsetTop+"px";slider.style.height=all.offsetHeight+"px";
      const previous=options.offsetWidth;
      options.replaceChildren(...files.map(f=>{
        const one=check(f,enabled.has(f));one.dataset.hint=f;
        one.box.onchange=()=>{one.box.checked?enabled.add(f):enabled.delete(f);refresh();change()};
        return one
      }));
      const width=options.offsetWidth;
      options.getAnimations().forEach(a=>a.cancel());
      if(!motion())return;
      options.animate([{width:previous+"px"},{width:width+"px"}],{duration:155,easing:"ease-out"});
      options.animate([{opacity:0},{opacity:1}],{duration:170,easing:"ease-out"})
    }
    all.onpointerenter=()=>{
      slider.style.translate="0 "+all.offsetTop+"px";slider.style.height=all.offsetHeight+"px";
      clearTimeout(timer);timer=setTimeout(render,260)
    };
    all.onpointerleave=()=>clearTimeout(timer);all.box.onfocus=render;
    all.box.onchange=()=>{for(const f of files)all.box.checked?enabled.add(f):enabled.delete(f);refresh();render();change()};
    groups.append(all);refresh()
  }
  box.addEventListener("focusout",e=>{if(e.relatedTarget&&!box.contains(e.relatedTarget))box.open=false});
  return box
}
function officeSplit(list,content){
  const grip=el("div","officeSizer"),layout=el("div","officeSplit",list,grip,content);
  grip.dataset.hint="ドラッグして一覧の幅を調整";
  grip.onpointerdown=e=>{
    grip.setPointerCapture(e.pointerId);
    grip.onpointermove=p=>{
      const r=layout.getBoundingClientRect();
      layout.style.setProperty("--list",Math.round(Math.max(130,Math.min(r.width*.55,p.clientX-r.left)))+"px")
    }
  };
  grip.onlostpointercapture=()=>grip.onpointermove=null;return layout
}
function officeSheet(host,index,kind,read,table,root,cell){
  const sheets=index.シート一覧||[],box=select(["すべてのシート",...sheets.map(s=>s.シート名)]),address=input("セル番地"),info=muted("");
  const page=el("div"),jumpData=code("");
  box.selectedIndex=+root.dataset.sheet||0;
  box.setAttribute("aria-label","シート");box.className="officeSheetSelector";
  const move=btn("移動",jump),bar=row(box,address,move,info);
  bar.classList.add("officeActions");host.append(bar,jumpData,page);jumpData.hidden=true;
  function parse(value){
    const match=/^([A-Z]+)([1-9]\d*)$/.exec(value);
    return match&&[Array.from(match[1]).reduce((n,c)=>26*n+c.charCodeAt(0)-64,0),Number(match[2])]
  }
  function contains(range,target){
    const p=parse(target);if(!p)return false;
    return String(range).replaceAll("$","").toUpperCase().split(/[\s,]+/).some(v=>{
      const [a,b]=v.split(":"),l=parse(a),r=parse(b||a);
      return l&&r&&p.every((n,i)=>n>=l[i]&&n<=r[i])
    })
  }
  function load(sheet,name){
    return (read(String(sheet.保存先).replaceAll("\\","/")+"/"+name+".jsonl")||"").split("\n").filter(s=>s.trim()).map(s=>JSON.parse(s))
  }
  let records=[],result;
  const display=v=>v?.型==="真偽値"?(v.値==="1"?"TRUE":"FALSE"):v?.値;
  function render(){
    root.dataset.sheet=String(box.selectedIndex);
    while(page.nextSibling)page.nextSibling.remove();
    const all=!box.selectedIndex,selected=all?sheets:[sheets[box.selectedIndex-1]];
    const cells=kind==="値"||kind==="数式",details=kind==="保護";
    info.textContent=all?selected.length+"シート":selected[0].表示状態+" ・ "+selected[0].取得状態;
    records=[];jumpData.hidden=true;
    address.disabled=move.disabled=details;
    if(details&&index.ブックの保護)records.push({sheet:"—",values:["ブック",index.ブックの保護],data:index.ブックの保護});
    for(const sheet of selected){
      const name=sheet.シート名,ranges=load(sheet,"範囲");
      if(details){
        if(sheet.保護)records.push({sheet:name,values:["シート",sheet.保護],data:sheet.保護});
      }else if(cells){
        for(const x of load(sheet,"セル")){
          if(!(kind in x)&&!(kind==="値"&&!("数式" in x)))continue;
          const text=kind==="数式"?x.数式?.式??x.数式:display(x.値);
          records.push({sheet:name,values:[x.番地,text,["メモ","コメント","リンク"].filter(k=>k in x).join("、")],data:x,ranges})
        }
      }else{
        for(const x of ranges)if(x.項目===kind){
          const values=kind==="条件付き書式"?[x.範囲,x.設定?.length,x.設定?.map(r=>r.ルール?.type||"不明").join("、")]:[x.範囲,x.設定];
          records.push({sheet:name,values,data:x})
        }
      }
    }
    const headers=cells?["セル番地",kind,"付加情報"]:details?["対象","設定"]:kind==="条件付き書式"?["適用範囲","ルール数","ルールの種類"]:["範囲","設定"];
    if(all)headers.unshift("シート");
    result=table(headers,records.map(r=>all?[r.sheet,...r.values]:r.values),i=>{
      const {data,ranges}=records[i];
      return ranges?{...data,適用範囲:ranges.filter(r=>contains(r.範囲,data.番地))}:data
    },(i,j)=>kind==="数式"&&j===(all?2:1)?display(records[i].data.計算結果):null);
    result.field.placeholder="番地・内容を検索"
  }
  function jump(){
    const target=address.value.trim().replaceAll("$","").toUpperCase();
    if(!parse(target))return;
    const hit=records.find(r=>contains(r.values[0],target));
    jumpData.hidden=!!hit;
    if(hit){result.find(hit.values[0]);return}
    const ranges=box.selectedIndex?load(sheets[box.selectedIndex-1],"範囲").filter(r=>contains(r.範囲,target)):[];
    jumpData.textContent=target+" に該当する表示行がありません。"+(ranges.length?"\n"+JSON.stringify({適用範囲:ranges},null,2):"")
  }
  box.onchange=render;officeKey([address],jump);render();
  if(cell){
    address.value=cell;
    result.reveal(records.findIndex(r=>r.data.番地===cell),1)
  }
}
// 同じ行高・余白の下地に色を描き、入力・選択・IME は textarea に任せる。
function officeEditor(field,label){
  const canvas=el("pre","editorPaint"),margin=el("pre","editorNumbers"),frame=el("div","officeEditor",canvas,margin,field);
  margin.setAttribute("aria-hidden","true");
  let renderLines=()=>{};
  frame.goTo=(line,hit)=>{
    const lines=field.value.split("\n"),text=lines[line-1]||"";
    if(!line)return;
    const start=lines.slice(0,line-1).join("\n").length+(line>1?1:0);
    const offset=col=>Array.from(text).slice(0,col).join("").length;
    field.focus();
    field.setSelectionRange(start+offset(hit?.[0]||0),start+(hit?offset(hit[1]):text.length));
    field.scrollTop=Math.max(0,(line-1)*parseFloat(getComputedStyle(field).lineHeight)-field.clientHeight/2)
  };
  canvas.setAttribute("aria-hidden","true");field.spellcheck=false;field.wrap="off";
  function sync(){
    renderLines();canvas.scrollTop=field.scrollTop;canvas.scrollLeft=field.scrollLeft;
    margin.scrollTop=field.scrollTop
  }
  field.addEventListener("scroll",sync);
  frame.reset=()=>{
    frame.classList.remove("painted");canvas.replaceChildren();margin.replaceChildren();renderLines=()=>{}
  };
  field.addEventListener("input",frame.reset);
  field.addEventListener("compositionstart",()=>frame.classList.remove("painted"));
  frame.paint=(rows,layout,tokens,side,notes,hits={})=>{
    const key=side==="old"?1:2,lines=field.value.split("\n"),indices=[];
    rows.forEach((r,i)=>{if(r[key])indices[r[key]-1]=i});
    if(field.composing||lines.some((text,i)=>text&&text!==rows[indices[i]]?.[3]))return;
    const height=parseFloat(getComputedStyle(field).lineHeight)||20;
    let last=-1;
    renderLines=()=>{
      const first=Math.max(0,Math.floor(field.scrollTop/height/100)*100-100);
      if(last===first)return;
      last=first;
      const frag=document.createDocumentFragment(),numbers=document.createDocumentFragment();
      for(let i=first;i<Math.min(lines.length,first+350);i++){
      const text=lines[i];
      const n=indices[i],state=rows[n]?.[0],line=el("span","editorLine "+(state==="追加"?"plus":state==="削除"?"minus":""));
      const marks=notes.filter(({pos})=>pos.side===side&&i+1>=pos.line&&i+1<=(pos.end_line||pos.line))
        .map(({pos})=>[i+1===pos.line?pos.start_column??0:0,i+1===pos.end_line?pos.end_column:Infinity]);
      officePaint(line,text,tokens[n],layout.highlights[n],marks,hits[n+1]);
      if(!text)line.append("\u200b");
      frag.append(line);numbers.append(el("span","editorLine",String(i+1)))
      }
      margin.replaceChildren(numbers);canvas.replaceChildren(frag);
      for(const node of [canvas,margin]){
        node.style.paddingTop=9+first*height+"px";
        node.style.paddingBottom=9+Math.max(0,lines.length-first-350)*height+"px"
      }
    };
    frame.classList.add("painted");sync()
  };
  field.onkeydown=e=>{
    if(e.ctrlKey&&e.code==="Space"&&!e.isComposing){
      e.preventDefault();frame.edit?.()
    }
  };
  const add=ib("comment","選択範囲または現在行にコメント",()=>frame.edit?.());
  return Object.assign(stack(row(title(label),space(),add),frame),{frame})
}
function textPosition(field,side){
  const point=i=>{
    const lines=field.value.slice(0,i).split("\n");
    return [lines.length,Array.from(lines.at(-1)).length]
  };
  const [line,start_column]=point(field.selectionStart),[end_line,end_column]=point(field.selectionEnd);
  return {side,line,...(field.selectionStart===field.selectionEnd?{}:{start_column,end_line,end_column})}
}
